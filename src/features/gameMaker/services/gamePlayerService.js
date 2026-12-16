import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  setDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from "firebase/firestore";
import {
  get as rtdbGet,
  onValue as rtdbOnValue,
  ref as rtdbRef,
  runTransaction as rtdbRunTransaction,
  serverTimestamp as rtdbServerTimestamp,
  set as rtdbSet,
  update as rtdbUpdate,
} from "firebase/database";
import { preferredCar } from "../race/race.js";
import { formatStudentName } from "../../../utils/helpers.js";
import {
  encodeRtdbKey,
  hydrateRtdbActiveGame,
  hydrateRtdbSession,
  toArray,
  toMillis,
} from "../utils/rtdbAdapter.js";

const isFirestore = (engine) =>
  engine?.type === "firestore" ||
  engine?._delegate?.type === "firestore" ||
  typeof engine?.collection === "function" ||
  (typeof engine?.toJSON === "function" && "_databaseId" in engine);

export function enrolledTags(classes) {
  return [
    ...new Set(
      (Array.isArray(classes) ? classes : []).filter(
        (tag) => typeof tag === "string" && tag.includes("_") && !tag.includes("/") && tag.length <= 310,
      ),
    ),
  ].sort();
}

export function watchClassGames(engine, tags, update, fail) {
  if (!isFirestore(engine)) {
    const games = new Map();
    const stops = tags.map((tag) => {
      const key = encodeRtdbKey(tag);
      return rtdbOnValue(
        rtdbRef(engine, `activeGames/${key}`),
        (snap) => {
          const raw = snap.val();
          const hydrated = hydrateRtdbActiveGame(raw);
          if (hydrated && hydrated.classTag === tag && hydrated.expiresAt) {
            games.set(tag, hydrated);
          } else {
            games.delete(tag);
          }
          update([...games.values()]);
        },
        () => {
          games.delete(tag);
          update([...games.values()]);
          fail();
        },
      );
    });
    return () => stops.forEach((stop) => stop());
  }

  const db = engine;
  const games = new Map();
  const stops = [];
  for (let i = 0; i < tags.length; i += 10) {
    const chunk = tags.slice(i, i + 10);
    const scoped = query(collection(db, "activeGames"), where(documentId(), "in", chunk));
    stops.push(
      onSnapshot(
        scoped,
        { includeMetadataChanges: true },
        (snap) => {
          chunk.forEach((tag) => games.delete(tag));
          if (!snap.metadata.fromCache) {
            snap.forEach((d) => {
              const game = d.data();
              if (game.classTag === d.id && game.expiresAt) games.set(d.id, game);
            });
          }
          update([...games.values()]);
        },
        () => {
          chunk.forEach((tag) => games.delete(tag));
          update([...games.values()]);
          fail();
        },
      ),
    );
  }
  return () => stops.forEach((stop) => stop());
}

const expiry = (s) => Timestamp.fromMillis(toMillis(s.expiresAt) + 86400000);

export async function saveRide(engine, id, uid, vehicleId, paintId) {
  if (!isFirestore(engine)) {
    const playerRef = rtdbRef(engine, `liveSessions/${id}/players/${uid}`);
    const snap = await rtdbGet(playerRef);
    if (snap.val()?.state !== "joined") throw new Error("No longer joined.");
    await rtdbUpdate(playerRef, { vehicleId, paintId });
    return;
  }

  const db = engine;
  const ref = doc(db, "gameSessions", id, "players", uid);
  return runTransaction(db, async (tx) => {
    const current = await tx.get(ref);
    if (current.data()?.state !== "joined") throw Error("No longer joined.");
    tx.update(ref, { vehicleId, paintId });
  });
}

export async function joinSession(engine, id, uid) {
  if (!isFirestore(engine)) {
    const stateRef = rtdbRef(engine, `liveSessions/${id}/state`);
    const rosterRef = rtdbRef(engine, `liveSessions/${id}/roster/${uid}`);
    const playerRef = rtdbRef(engine, `liveSessions/${id}/players/${uid}`);
    const [existingSnap, stateSnap, rosterSnap] = await Promise.all([
      rtdbGet(playerRef),
      rtdbGet(stateRef),
      rtdbGet(rosterRef),
    ]);
    const existing = existingSnap.val();
    if (existing?.state === "removed") throw new Error("Your teacher removed you from this game.");
    if (existing?.state === "joined") return existing;
    const s = hydrateRtdbSession(stateSnap.val(), id);
    if (!s || s.status !== "active") throw new Error("This game has ended.");
    const rosterEntry = rosterSnap.val();
    if (!rosterEntry) throw new Error("This game is only available to the enrolled class.");

    const identity = {
      studentId: uid,
      displayName: rosterEntry.displayName || "Student",
      avatarUrl: rosterEntry.avatarUrl ?? null,
      state: "joined",
    };
    if (s.mode === "speed_race" && s.phase === "lobby" && !s.raceStartAt) {
      Object.assign(identity, preferredCar(uid));
    }
    await rtdbSet(playerRef, {
      ...identity,
      joinedAt: rtdbServerTimestamp(),
      expiresAt: toMillis(s.expiresAt) + 86400000,
    });
    return identity;
  }

  const db = engine;
  const ref = doc(db, "gameSessions", id);
  const player = doc(ref, "players", uid);
  return runTransaction(db, async (tx) => {
    const existing = (await tx.get(player)).data();
    if (existing?.state === "removed") throw new Error("Your teacher removed you from this game.");
    if (existing?.state === "joined") return existing;
    const s = (await tx.get(ref)).data();
    if (s?.status !== "active") throw new Error("This game has ended.");
    const profile = (await tx.get(doc(db, "users", uid))).data();
    if (profile?.role !== "student" || !enrolledTags(profile.enrolledClasses).includes(s.classTag))
      throw new Error("This game is only available to the enrolled class.");
    const identity = {
      studentId: uid,
      displayName: formatStudentName(profile),
      avatarUrl: profile.photoURL || profile.avatar || null,
      state: "joined",
    };
    if (s.mode === "speed_race" && s.phase === "lobby" && !s.raceStartAt) Object.assign(identity, preferredCar(uid));
    tx.set(player, { ...identity, joinedAt: serverTimestamp(), expiresAt: expiry(s) });
    return identity;
  });
}

export function selections(answer) {
  if (!answer) return [];
  return answer.selectedIndices !== undefined ? toArray(answer.selectedIndices) : [answer.selectedIndex];
}

export async function getSavedAnswer(rtdb, id, qIndex, uid) {
  const snap = await rtdbGet(rtdbRef(rtdb, `liveSessions/${id}/answers/${qIndex}/${uid}`));
  return snap.exists() ? selections(snap.val()) : [];
}

export function submitAnswer(engine, id, uid, s, choices) {
  const q = s.activeQuestion;
  const multi = q?.type === "multi_select";
  if (
    s.status !== "active" ||
    s.phase !== "question" ||
    !s.acceptingAnswers ||
    !s.eligiblePlayerIds.includes(uid) ||
    !q ||
    !choices.length ||
    (!multi && choices.length !== 1) ||
    new Set(choices).size !== choices.length ||
    choices.some((i) => !Number.isInteger(i) || i < 0 || i >= q.options.length)
  ) {
    throw new Error("This selection is unavailable.");
  }

  if (!isFirestore(engine)) {
    return (async () => {
      const ansRef = rtdbRef(engine, `liveSessions/${id}/answers/${s.qIndex}/${uid}`);
      try {
        const txResult = await rtdbRunTransaction(ansRef, (current) => {
          if (current != null) return;
          return {
            studentId: uid,
            qIndex: s.qIndex,
            submittedAt: rtdbServerTimestamp(),
            ...(multi ? { selectedIndices: choices } : { selectedIndex: choices[0] }),
          };
        });
        if (txResult.committed) return choices;
        if (txResult.snapshot.exists()) return selections(txResult.snapshot.val());
        const existing = await rtdbGet(ansRef);
        if (existing.exists()) return selections(existing.val());
        throw new Error("Answer wasn’t accepted.");
      } catch (err) {
        const code = String(err?.code || err?.message || "");
        if (!code.includes("PERMISSION_DENIED") && err?.code !== "permission-denied") throw err;
        const existing = await rtdbGet(ansRef);
        if (existing.exists()) return selections(existing.val());
        throw Object.assign(new Error("Answer wasn’t accepted."), { code: "permission-denied" });
      }
    })();
  }

  const db = engine;
  const ref = doc(db, "gameSessions", id, "answers", s.qIndex + "_" + uid);
  return setDoc(ref, {
    studentId: uid,
    qIndex: s.qIndex,
    submittedAt: serverTimestamp(),
    expiresAt: expiry(s),
    ...(multi ? { selectedIndices: choices } : { selectedIndex: choices[0] }),
  })
    .then(() => choices)
    .catch(async (err) => {
      if (err.code !== "permission-denied" && err.code !== "already-exists") throw err;
      const existing = await getDocFromServer(ref);
      if (!existing.exists()) throw err;
      return selections(existing.data());
    });
}
