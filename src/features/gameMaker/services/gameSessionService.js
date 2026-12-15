import { collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction,
  serverTimestamp, setDoc, Timestamp, where } from "firebase/firestore";
import { invalidateCache } from "../../../utils/firestoreCache.js";
import { GAME_LIMITS, GAME_SCHEMA_VERSION, GAME_TYPE } from "../constants.js";
import { validateQuiz } from "../utils/gameValidation.js";
import { modeFields, balance, scoreMode, joinOrder } from "../utils/modes.js";
import { prepareQuestion, publicQuestion, scoreRound } from "../utils/liveQuiz.js";
import { getGameRoster } from "./gameRosterService.js";

const hour = 3600000;
export const currentAnswers = (ref, index) => query(collection(ref, "answers"), where("qIndex", "==", index));

export async function clockOffset(ref, uid) {
  const clock = doc(ref, "clock", uid);
  const start = Date.now();
  await setDoc(clock, { measuredAt: serverTimestamp() });
  const snap = await getDocFromServer(clock);
  return snap.data().measuredAt.toMillis() - (start + Date.now()) / 2;
}

export async function launchGame(db, hostId, gameId, classTag, settings, mode = "live_quiz", count = 2, trackId = "island", kingdoms) {
  const ref = doc(collection(db, "gameSessions"));
  const lock = doc(db, "activeGames", classTag);
  const game = doc(db, "games", gameId);
  return runTransaction(db, async tx => {
    async function read(target, message) {
      try {
        return (await tx.get(target)).data();
      } catch (err) {
        if (err.code === "permission-denied") throw new Error(message);
        throw err;
      }
    }
    const access = await read(doc(db, "gameClassAccess", classTag),
      "Class access is unavailable. Assignments sync automatically when an administrator opens the dashboard.");
    if (!access?.enabled || access.teacherId !== hostId || classTag !== hostId + "_" + access.classId)
      throw new Error("Class access is disabled or out of sync. Check for duplicate assignments.");
    const existing = await read(lock, "Class access verified. Firestore blocked the active game lookup. Check the published activeGames rules.");
    if (existing && existing.expiresAt.toMillis() > Date.now()) {
      throw new Error("This class already has a live game. Resume it from the library.");
    }
    const meta = await read(game, "This quiz is missing or cannot be read. Refresh the Game Library.");
    if (meta?.ownerId !== hostId || meta.state !== "ready" || meta.gameType !== GAME_TYPE)
      throw new Error("Save the quiz as ready before hosting.");
    const content = await read(doc(game, "content", "quiz"), "The saved questions are missing or unreadable. Reopen the quiz and save it as ready.");
    if (content?.revision !== meta.revision || content.questions.length !== meta.questionCount)
      throw new Error("Quiz revision mismatch. Reload the library.");
    const errors = validateQuiz({ ...meta, questions: content.questions }, { ready: true });
    if (errors.length) throw new Error(errors[0]);
    const questions = content.questions.map(q => prepareQuestion(q, settings.shuffleOptions));
    const expiresAt = Timestamp.fromMillis(Date.now() + GAME_LIMITS.sessionHours * hour - 60000);
    const base = { hostId, classTag, title: meta.title, className: access.className, createdAt: serverTimestamp(), expiresAt };
    tx.set(lock, { ...base, sessionId: ref.id });
    tx.set(ref, {
      ...modeFields(mode, count, questions, trackId, kingdoms), ...base, gameId, schemaVersion: GAME_SCHEMA_VERSION, gameType: GAME_TYPE,
      sourceRevision: meta.revision, classId: access.classId, settings, status: "active", phase: "lobby",
      version: 1, questionCount: questions.length, qIndex: -1, activeQuestion: null, questionStartedAt: null,
      acceptingAnswers: false, closedAt: null, eligiblePlayerIds: [], standings: [], result: null,
      accuracy: [], scoredThrough: -1, updatedAt: serverTimestamp(), finishedAt: null,
    });
    tx.set(doc(ref, "private", "quiz"), {
      questions, sourceRevision: meta.revision, createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(expiresAt.toMillis() + 24 * hour),
    });
    return ref.id;
  });
}

export function enrolledPlayers(roster, players) {
  const ids = new Set(roster.map(p => p.studentId));
  return players.filter(p => p.state === "joined" && ids.has(p.studentId));
}

export async function hostAction(db, hostId, session, action, studentId, live) {
  const ref = doc(db, "gameSessions", session.id);
  if (action === "endEarly") {
    // Every transition already checks the version in a transaction. Only
    // refresh separately on contention or to obtain the server close time.
    let current = session;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (!current) current = (await getDocFromServer(ref)).data();
      if (current?.hostId !== hostId || current.qIndex !== session.qIndex || current.qIndex < 0)
        throw new Error("The round changed. Check the current question before ending the game.");
      if (current.status === "finished") return;
      if (current.status !== "active") throw new Error("This session has ended.");
      const step = current.phase === "question" ? (current.acceptingAnswers ? "close" : "score") : "finish";
      try {
        const next = await hostAction(db, hostId, { ...current, id: ref.id }, step, undefined, live);
        if (step === "finish") return;
        current = step === "score" ? next : null;
      } catch (err) {
        if (err.code !== "stale-session") throw err;
        current = null;
      }
    }
    throw new Error("The session changed. Please retry ending the game.");
  }
  let joined, answers;
  const source = live?.id === session.id && live?.classTag === session.classTag ? live : null;
  if (action === "next") {
    joined = source?.joined;
    if (!joined) {
      const roster = await getGameRoster(db, hostId, session.classTag);
      const snapshot = await getDocsFromServer(query(collection(ref, "players"), where("state", "==", "joined")));
      joined = enrolledPlayers(roster, snapshot.docs.map(d => d.data()));
    }
  }
  // Reuse complete live answer snapshots when all eligible students answered; otherwise query server.
  if (action === "score" && session.closedAt) {
    const canReuseLiveAnswers =
      source?.answers?.qIndex === session.qIndex &&
      Array.isArray(source.answers.docs) &&
      Array.isArray(session.eligiblePlayerIds) &&
      session.eligiblePlayerIds.length > 0 &&
      source.answers.docs.length >= session.eligiblePlayerIds.length;
    answers = canReuseLiveAnswers
      ? { docs: source.answers.docs.map(item => ({ data: () => item })) }
      : await getDocsFromServer(currentAnswers(ref, session.qIndex));
  }

  const txResult = await runTransaction(db, async tx => {
    const s = (await tx.get(ref)).data();
    if (s?.hostId !== hostId || s.status !== "active" || s.version !== session.version)
      throw Object.assign(new Error("Session changed. Check the current host screen."), { code: "stale-session" });
    const update = patch => {
      tx.update(ref, { ...patch, version: s.version + 1, updatedAt: serverTimestamp() });
      return { ...s, ...patch, version: s.version + 1 };
    };
    if (action === "abandon" || (action === "finish" && ["reveal", "leaderboard"].includes(s.phase) && s.scoredThrough === s.qIndex)) {
      const lock = doc(db, "activeGames", s.classTag);
      if ((await tx.get(lock)).data()?.sessionId === ref.id) tx.delete(lock);
      return update({ acceptingAnswers: false, finishedAt: serverTimestamp(), ...(action === "finish"
        ? { status: "finished", phase: "finished", expiresAt: Timestamp.fromMillis(Date.now() + 29 * 24 * hour) }
        : { status: "abandoned" }) });
    }
    if (action === "countdown" && s.mode==="speed_race" && s.phase==="lobby" && !s.raceStartAt)
      return update({raceStartAt:serverTimestamp()});
    if (action === "sound" && s.phase === "lobby")
      return update({ settings: { ...s.settings, soundEnabled: !s.settings.soundEnabled } });
    if (action === "teams" && s.phase === "lobby" && s.mode === "team_battle") {
      const map = studentId;
      if (Object.values(map).some(i=>!Number.isInteger(i)||i<0||i>=s.modeSettings.count)) throw Error("Invalid team");
      return update({teamState:map});
    }
    if (action === "remove" && s.phase === "lobby") {
      tx.update(doc(ref, "players", studentId), { state: "removed" });
      if (s.teamState) {
        const map = {...s.teamState};
        delete map[studentId];
        update({teamState:map});
      }
      return;
    }
    if (action === "close" && s.phase === "question" && s.acceptingAnswers)
      return update({ acceptingAnswers: false, closedAt: serverTimestamp() });
    if (action === "leaders" && s.phase === "reveal") return update({ phase: "leaderboard" });
    // The private quiz is immutable for the life of this session.
    const questions = source?.questions?.length === s.questionCount
      ? source.questions : (await tx.get(doc(ref, "private", "quiz"))).data().questions;
    if (action === "next" && ["lobby", "leaderboard"].includes(s.phase) && s.qIndex + 1 < s.questionCount) {
      const qIndex = s.qIndex + 1;
      // The host already watches both collections. Non-UI callers use the
      // same intersection from fresh queries, without probing absent students.
      const eligiblePlayerIds = joined.map(p => p.studentId);
      if (!eligiblePlayerIds.length) throw new Error("Wait for an enrolled student to join.");
      if (new Set([...s.standings.map(r => r.studentId), ...eligiblePlayerIds]).size > GAME_LIMITS.players)
        throw new Error("A game supports up to 50 participants.");
      const extra = {};
      if (s.teamState) {
        const order=joinOrder(joined);
        extra.teamState = balance(s,order);
        if(!qIndex)extra.teamState=Object.fromEntries(order.map(id=>[id,extra.teamState[id]]));
        if (!qIndex && new Set(eligiblePlayerIds.map(id=>extra.teamState[id])).size !== s.modeSettings.count)
          throw Error("Each team needs at least one player.");
      }
      return update({ ...extra, phase: "question", qIndex, eligiblePlayerIds, acceptingAnswers: true, result: null,
        activeQuestion: publicQuestion(questions[qIndex], qIndex, s.settings.showQuestionsOnStudentScreens),
        questionStartedAt: serverTimestamp(), closedAt: null });
    }
    if (action === "score" && answers && s.phase === "question" && !s.acceptingAnswers && s.scoredThrough < s.qIndex)
      return update(scoreMode(s, scoreRound(s, questions[s.qIndex], answers.docs.map(d => d.data()))));
    throw new Error("This action is no longer available.");
  });
  if (action === "finish") {
    invalidateCache("game-history:");
  }
  return txResult;
}
