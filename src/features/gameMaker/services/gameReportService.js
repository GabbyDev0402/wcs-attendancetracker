import { collection, doc, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import { richTextToPlainPreview } from "../../../utils/richTextUtils.js";
import { getDocsWithCacheFallback, getDocWithCacheFallback, isQuotaError } from "../utils/firestoreFallback.js";
import { flushPendingReports, getPendingReport, listPendingReports } from "./gameReportOutbox.js";

export async function reportPage(db, uid, cursor) {
  if (!cursor) {
    await flushPendingReports(db, uid).catch(() => {});
  }
  const pendingRows = !cursor
    ? listPendingReports(uid).map((bundle) => ({ ...bundle.session, id: bundle.id, pendingSync: true }))
    : [];

  try {
    const snapshot = await getDocsWithCacheFallback(
      query(
        collection(db, "gameSessions"),
        where("hostId", "==", uid),
        where("status", "==", "finished"),
        orderBy("updatedAt", "desc"),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(25),
      ),
    );
    const firestoreRows = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
    const seen = new Set(pendingRows.map((r) => r.id));
    const rows = !cursor
      ? [...pendingRows, ...firestoreRows.filter((r) => !seen.has(r.id))]
      : firestoreRows;
    return {
      rows,
      next: snapshot.size === 25 ? snapshot.docs.at(-1) : null,
    };
  } catch (err) {
    if (isQuotaError(err) && !cursor && pendingRows.length > 0) {
      return { rows: pendingRows, next: null };
    }
    throw err;
  }
}

export function accuracy(rows) {
  const count = key => rows.reduce((sum, r) => sum + r[key], 0);
  const n = count("eligibleCount");
  return n ? Math.round(100 * count("correctCount") / n) : null;
}

export function summarize(session, players, questions) {
  const names = new Map(players.map(p => [p.studentId, p.displayName]));
  const students = session.standings.map(r => ({
    ...r, name: names.get(r.studentId) || "Player #" + r.rank,
    percent: r.attempts ? Math.round(100 * r.correctCount / r.attempts) : null,
    seconds: r.responses ? Number((r.answeredMs / r.responses / 1000).toFixed(2)) : null,
  }));
  const rounds = session.accuracy.map(a => {
    const q = questions[a.index];
    const plain = value => q.richText ? richTextToPlainPreview(value, 0) : value;
    const keys = q?.correctIndices ?? [q?.correctIndex];
    return { ...a, percent: accuracy([a]), wrong: a.answeredCount - a.correctCount,
      prompt: q ? plain(q.prompt) : "Question " + (a.index + 1),
      options: q?.options.map((value, i) => ({
        label: plain(value) || q.optionImages?.[i]?.alt, correct: keys.includes(i), votes: a.distribution?.[i],
      })) ?? [] };
  });
  return { session, questions, students, rounds };
}

export async function loadReport(db, uid, id) {
  const pending = getPendingReport(uid, id);
  if (pending) {
    return { ...summarize(pending.session, pending.players, pending.questions), pendingSync: true };
  }
  const ref = doc(db, "gameSessions", id);
  const session = (await getDocWithCacheFallback(ref)).data();
  if (session?.hostId !== uid || session.status !== "finished") throw new Error("This report is unavailable.");
  const quizSnap = await getDocWithCacheFallback(doc(ref, "private", "quiz"));
  const quizData = quizSnap.data() || {};
  const players = Array.isArray(quizData.players)
    ? quizData.players
    : (await getDocsWithCacheFallback(collection(ref, "players"))).docs.map((d) => d.data());
  return summarize(session, players, quizData.questions ?? []);
}

export function reviewMistakes({ rounds, questions }) {
  return rounds.filter(round => round.wrong > 0 && questions[round.index])
    .sort((a, b) => b.wrong - a.wrong);
}
