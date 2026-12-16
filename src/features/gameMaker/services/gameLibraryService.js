import {
  collection, doc, limit, orderBy, query, runTransaction,
  serverTimestamp, startAfter, where,
} from "firebase/firestore";
import { invalidateCache } from "../../../utils/firestoreCache.js";
import { normalizeGameTitle, validateQuiz } from "../utils/gameValidation.js";
import { GAME_LIMITS, GAME_SCHEMA_VERSION, GAME_TYPE } from "../constants.js";
import { getDocsWithCacheFallback, getDocWithCacheFallback, isQuotaError } from "../utils/firestoreFallback.js";

export async function loadQuiz(db, ownerId, id) {
  const ref = doc(db, "games", id);
  const extract = (metadata, content) => {
    if (metadata?.ownerId !== ownerId || metadata.gameType !== GAME_TYPE ||
        metadata.schemaVersion !== GAME_SCHEMA_VERSION) throw new Error("This quiz is unavailable.");
    if (content?.revision !== metadata.revision || content.schemaVersion !== GAME_SCHEMA_VERSION) {
      throw new Error("The saved questions are out of sync.");
    }
    const { title, subject, classTags, revision, state } = metadata;
    const quiz = { title, subject, classTags, questions: content.questions };
    const errors = validateQuiz(quiz);
    if (errors.length) throw new Error(errors[0]);
    return { quiz, revision, state };
  };
  try {
    return await runTransaction(db, async (tx) => {
      const metadata = (await tx.get(ref)).data();
      const content = (await tx.get(doc(ref, "content", "quiz"))).data();
      return extract(metadata, content);
    });
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    const [metaSnap, contentSnap] = await Promise.all([
      getDocWithCacheFallback(ref),
      getDocWithCacheFallback(doc(ref, "content", "quiz")),
    ]);
    return extract(metaSnap.data(), contentSnap.data());
  }
}

export async function saveQuiz(db, ownerId, id, expectedRevision, quiz, state) {
  const errors = validateQuiz(quiz, { ready: state === "ready" });
  if (errors.length) throw new Error(errors[0]);
  const ref = id ? doc(db, "games", id) : doc(collection(db, "games"));
  const revision = expectedRevision + 1;
  await runTransaction(db, async (tx) => {
    const previous = id ? (await tx.get(ref)).data() : null;
    if (id && (previous?.ownerId !== ownerId || previous.revision !== expectedRevision)) {
      throw new Error("Another tab saved this game. Save a copy to keep your edits, or discard them to reload.");
    }
    tx.set(ref, {
      ownerId, revision, state, gameType: GAME_TYPE, schemaVersion: GAME_SCHEMA_VERSION,
      title: quiz.title.trim(), titleNormalized: normalizeGameTitle(quiz.title),
      subject: quiz.subject.trim(), classTags: quiz.classTags, questionCount: quiz.questions.length,
      createdAt: previous?.createdAt ?? serverTimestamp(), updatedAt: serverTimestamp(),
    });
    tx.set(doc(ref, "content", "quiz"), { schemaVersion: GAME_SCHEMA_VERSION, revision, questions: quiz.questions });
  });
  invalidateCache("game-library:");
  return { id: ref.id, revision };
}

const pageSize = 20;


// Always read the current page from the server when returning from reports.
export async function fetchGames(db, ownerId, { search, subject, classTag }, cursor = null) {
  const prefix = normalizeGameTitle(search);
  const filters = [where("ownerId", "==", ownerId)];
  if (subject) filters.push(where("subject", "==", subject));
  if (classTag) filters.push(where("classTags", "array-contains", classTag));
  if (prefix) {
    // Increment the last Unicode scalar for an exclusive prefix boundary.
    const chars = Array.from(prefix);
    while (chars.at(-1)?.codePointAt(0) === 0x10ffff) chars.pop();
    filters.push(where("titleNormalized", ">=", prefix));
    if (chars.length) {
      const next = chars.pop().codePointAt(0) + 1;
      filters.push(where("titleNormalized", "<", chars.join("") + String.fromCodePoint(next === 0xd800 ? 0xe000 : next)));
    }
    filters.push(orderBy("titleNormalized"));
  } else {
    filters.push(orderBy("updatedAt", "desc"));
  }
  if (cursor) filters.push(startAfter(cursor));
  const snapshot = await getDocsWithCacheFallback(query(collection(db, "games"), ...filters, limit(pageSize + 1)));
  return {
    games: snapshot.docs.slice(0, pageSize).map((item) => ({ ...item.data(), id: item.id })),
    next: snapshot.size > pageSize ? snapshot.docs[pageSize - 1] : null,
  };
}

export async function changeLibraryGame(db, ownerId, game, action) {
  const source = doc(db, "games", game.id);
  const content = doc(source, "content", "quiz");
  const copy = doc(collection(db, "games"));
  await runTransaction(db, async (tx) => {
    const metadata = (await tx.get(source)).data();
    if (!metadata || metadata.ownerId !== ownerId || metadata.revision !== game.revision) {
      throw new Error("This game has changed. Refresh the library and try again.");
    }
    if (action === "delete") {
      tx.delete(content);
      tx.delete(source);
      return;
    }
    if (action !== "duplicate") throw new Error("Unknown library action.");
    const quiz = (await tx.get(content)).data();
    if (!quiz || quiz.revision !== metadata.revision) throw new Error("Quiz content is unavailable.");
    const title = Array.from(`Copy of ${metadata.title || "Untitled quiz"}`).slice(0, GAME_LIMITS.title).join("");
    tx.set(copy, {
      ...metadata, title, titleNormalized: normalizeGameTitle(title), revision: 1,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    tx.set(doc(copy, "content", "quiz"), { ...quiz, revision: 1 });
  });
  invalidateCache("game-library:");
}
