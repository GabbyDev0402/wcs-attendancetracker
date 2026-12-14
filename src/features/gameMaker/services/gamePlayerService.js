import { collection, doc, documentId, getDocFromServer, setDoc, onSnapshot, query, runTransaction,
  serverTimestamp, Timestamp, where } from "firebase/firestore";
import { preferredCar } from "../race/race.js";
import { formatStudentName } from "../../../utils/helpers.js";

export function enrolledTags(classes) {
  return [...new Set((Array.isArray(classes) ? classes : []).filter(tag =>
    typeof tag === "string" && tag.includes("_") && !tag.includes("/") && tag.length <= 310))].sort();
}

export function watchClassGames(db, tags, update, fail) {
  const games = new Map();
  const stops = [];
  for (let i = 0; i < tags.length; i += 10) {
    const chunk = tags.slice(i, i + 10);
    const scoped = query(collection(db, "activeGames"), where(documentId(), "in", chunk));
    stops.push(onSnapshot(scoped, { includeMetadataChanges: true }, snap => {
      chunk.forEach(tag => games.delete(tag));
      if (!snap.metadata.fromCache) {
        snap.forEach(d => {
          const game = d.data();
          if (game.classTag === d.id && game.expiresAt) games.set(d.id, game);
        });
      }
      update([...games.values()]);
    }, () => {
      chunk.forEach(tag => games.delete(tag));
      update([...games.values()]);
      fail();
    }));
  }
  return () => stops.forEach(stop => stop());
}

const expiry = s => Timestamp.fromMillis(s.expiresAt.toMillis() + 86400000);

export function saveRide(db,id,uid,vehicleId,paintId){
  const ref=doc(db,"gameSessions",id,"players",uid);
  return runTransaction(db,async tx=>{
    const current=await tx.get(ref);
    if(current.data()?.state!=="joined") throw Error("No longer joined.");
    tx.update(ref,{vehicleId,paintId});
  });
}

export function joinSession(db, id, uid) {
  const ref = doc(db, "gameSessions", id);
  const player = doc(ref, "players", uid);
  return runTransaction(db, async tx => {
    const existing = (await tx.get(player)).data();
    if (existing?.state === "removed") throw new Error("Your teacher removed you from this game.");
    if (existing?.state === "joined") return existing;
    const s = (await tx.get(ref)).data();
    if (s?.status !== "active") throw new Error("This game has ended.");
    const profile = (await tx.get(doc(db, "users", uid))).data();
    if (profile?.role !== "student" || !enrolledTags(profile.enrolledClasses).includes(s.classTag))
      throw new Error("This game is only available to the enrolled class.");
    const identity = { studentId: uid, displayName: formatStudentName(profile),
      avatarUrl: profile.photoURL || profile.avatar || null, state: "joined" };
    if (s.mode==="speed_race"&&s.phase==="lobby"&&!s.raceStartAt)Object.assign(identity,preferredCar(uid));
    tx.set(player, { ...identity, joinedAt: serverTimestamp(), expiresAt: expiry(s) });
    return identity;
  });
}

export function selections(answer) {
  return answer ? answer.selectedIndices ?? [answer.selectedIndex] : [];
}

export function submitAnswer(db, id, uid, s, choices) {
  const q = s.activeQuestion;
  const multi = q?.type === "multi_select";
  if (s.status !== "active" || s.phase !== "question" || !s.acceptingAnswers ||
      !s.eligiblePlayerIds.includes(uid) || !q || !choices.length || (!multi && choices.length !== 1) ||
      new Set(choices).size !== choices.length || choices.some(i => !Number.isInteger(i) || i < 0 || i >= q.options.length))
    throw new Error("This selection is unavailable.");
  const ref = doc(db, "gameSessions", id, "answers", s.qIndex + "_" + uid);
  // Rules only permit creation. Read back the winner only on a collision.
  return setDoc(ref, {
      studentId: uid, qIndex: s.qIndex, submittedAt: serverTimestamp(), expiresAt: expiry(s),
      ...(multi ? { selectedIndices: choices } : { selectedIndex: choices[0] }),
  }).then(() => choices).catch(async err => {
    if (err.code !== "permission-denied" && err.code !== "already-exists") throw err;
    const existing = await getDocFromServer(ref);
    if (!existing.exists()) throw err;
    return selections(existing.data());
  });
}
