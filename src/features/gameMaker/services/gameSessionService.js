import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from "firebase/firestore";
import {
  get as rtdbGet,
  push as rtdbPush,
  ref as rtdbRef,
  runTransaction as rtdbRunTransaction,
  serverTimestamp as rtdbServerTimestamp,
  update as rtdbUpdate,
} from "firebase/database";
import { invalidateCache } from "../../../utils/firestoreCache.js";
import { GAME_LIMITS, GAME_SCHEMA_VERSION, GAME_TYPE } from "../constants.js";
import { validateQuiz } from "../utils/gameValidation.js";
import { modeFields, balance, scoreMode, joinOrder } from "../utils/modes.js";
import { prepareQuestion, publicQuestion, scoreRound } from "../utils/liveQuiz.js";
import { getGameRoster } from "./gameRosterService.js";
import { allAnswered } from "../utils/sessionTiming.js";
import {
  encodeRtdbKey,
  hydrateRtdbAnswers,
  hydrateRtdbPlayers,
  hydrateRtdbQuestion,
  hydrateRtdbSession,
  serializeForRtdb,
  toArray,
  toMillis,
} from "../utils/rtdbAdapter.js";
import {
  getDocWithCacheFallback,
  isQuotaError,
  loadCachedAccess,
  saveCachedAccess,
} from "../utils/firestoreFallback.js";
import { archiveReportToFirestore, hasPendingReport } from "./gameReportOutbox.js";

const hour = 3600000;
export const currentAnswers = (ref, index) => query(collection(ref, "answers"), where("qIndex", "==", index));

export async function clockOffset(ref, uid) {
  const clock = doc(ref, "clock", uid);
  const start = Date.now();
  await setDoc(clock, { measuredAt: serverTimestamp() });
  const snap = await getDocFromServer(clock);
  return snap.data().measuredAt.toMillis() - (start + Date.now()) / 2;
}

/**
 * Remove expired liveSessions nodes owned by this teacher from RTDB once 24h podium retention passes.
 */
export async function pruneExpiredRtdbSessions(rtdb, hostId) {
  if (!rtdb || !hostId) return 0;
  const snap = await rtdbGet(rtdbRef(rtdb, `hostSessions/${hostId}`));
  if (!snap.exists()) return 0;
  const now = Date.now();
  const patch = {};
  let removed = 0;
  for (const [sessionId, purgeAt] of Object.entries(snap.val() || {})) {
    if (typeof purgeAt === "number" && purgeAt <= now && !hasPendingReport(sessionId)) {
      patch[`liveSessions/${sessionId}`] = null;
      patch[`hostSessions/${hostId}/${sessionId}`] = null;
      removed++;
    }
  }
  if (removed > 0) {
    await rtdbUpdate(rtdbRef(rtdb), patch);
  }
  return removed;
}

async function readLaunchInputs(db, hostId, gameId, classTag) {
  async function readWithFallback(target, message, cachedAccessFallback = null) {
    try {
      return (await getDocWithCacheFallback(target)).data();
    } catch (err) {
      if (isQuotaError(err) && cachedAccessFallback) return cachedAccessFallback;
      if (err.code === "permission-denied") throw new Error(message);
      throw err;
    }
  }

  const access = await readWithFallback(
    doc(db, "gameClassAccess", classTag),
    "Class access is unavailable. Assignments sync automatically when an administrator opens the dashboard.",
    loadCachedAccess(classTag),
  );
  if (!access?.enabled || access.teacherId !== hostId || classTag !== hostId + "_" + access.classId) {
    throw new Error("Class access is disabled or out of sync. Check for duplicate assignments.");
  }
  saveCachedAccess(classTag, access);

  const meta = await readWithFallback(
    doc(db, "games", gameId),
    "This quiz is missing or cannot be read. Refresh the Game Library.",
  );
  if (meta?.ownerId !== hostId || meta.state !== "ready" || meta.gameType !== GAME_TYPE) {
    throw new Error("Save the quiz as ready before hosting.");
  }

  const content = await readWithFallback(
    doc(db, "games", gameId, "content", "quiz"),
    "The saved questions are missing or unreadable. Reopen the quiz and save it as ready.",
  );
  if (content?.revision !== meta.revision || content.questions.length !== meta.questionCount) {
    throw new Error("Quiz revision mismatch. Reload the library.");
  }

  const errors = validateQuiz({ ...meta, questions: content.questions }, { ready: true });
  if (errors.length) throw new Error(errors[0]);
  return { access, meta, content };
}

export async function launchGame(
  db,
  hostId,
  gameId,
  classTag,
  settings,
  mode = "live_quiz",
  count = 2,
  trackId = "island",
  kingdoms,
  rtdb = null,
) {
  if (!rtdb) {
    // Legacy Firestore path retained for tests/gameMaker/firestore.rules.test.mjs
    const ref = doc(collection(db, "gameSessions"));
    const lock = doc(db, "activeGames", classTag);
    const game = doc(db, "games", gameId);
    return runTransaction(db, async (tx) => {
      async function read(target, message) {
        try {
          return (await tx.get(target)).data();
        } catch (err) {
          if (err.code === "permission-denied") throw new Error(message);
          throw err;
        }
      }
      const access = await read(
        doc(db, "gameClassAccess", classTag),
        "Class access is unavailable. Assignments sync automatically when an administrator opens the dashboard.",
      );
      if (!access?.enabled || access.teacherId !== hostId || classTag !== hostId + "_" + access.classId)
        throw new Error("Class access is disabled or out of sync. Check for duplicate assignments.");
      const existing = await read(
        lock,
        "Class access verified. Firestore blocked the active game lookup. Check the published activeGames rules.",
      );
      if (existing && existing.expiresAt.toMillis() > Date.now()) {
        throw new Error("This class already has a live game. Resume it from the library.");
      }
      const meta = await read(game, "This quiz is missing or cannot be read. Refresh the Game Library.");
      if (meta?.ownerId !== hostId || meta.state !== "ready" || meta.gameType !== GAME_TYPE)
        throw new Error("Save the quiz as ready before hosting.");
      const content = await read(
        doc(game, "content", "quiz"),
        "The saved questions are missing or unreadable. Reopen the quiz and save it as ready.",
      );
      if (content?.revision !== meta.revision || content.questions.length !== meta.questionCount)
        throw new Error("Quiz revision mismatch. Reload the library.");
      const errors = validateQuiz({ ...meta, questions: content.questions }, { ready: true });
      if (errors.length) throw new Error(errors[0]);
      const questions = content.questions.map((q) => prepareQuestion(q, settings.shuffleOptions));
      const expiresAt = Timestamp.fromMillis(Date.now() + GAME_LIMITS.sessionHours * hour - 60000);
      const base = {
        hostId,
        classTag,
        title: meta.title,
        className: access.className,
        createdAt: serverTimestamp(),
        expiresAt,
      };
      tx.set(lock, { ...base, sessionId: ref.id });
      tx.set(ref, {
        ...modeFields(mode, count, questions, trackId, kingdoms),
        ...base,
        gameId,
        schemaVersion: GAME_SCHEMA_VERSION,
        gameType: GAME_TYPE,
        sourceRevision: meta.revision,
        classId: access.classId,
        settings,
        status: "active",
        phase: "lobby",
        version: 1,
        questionCount: questions.length,
        qIndex: -1,
        activeQuestion: null,
        questionStartedAt: null,
        acceptingAnswers: false,
        closedAt: null,
        eligiblePlayerIds: [],
        standings: [],
        result: null,
        accuracy: [],
        scoredThrough: -1,
        updatedAt: serverTimestamp(),
        finishedAt: null,
      });
      tx.set(doc(ref, "private", "quiz"), {
        questions,
        sourceRevision: meta.revision,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(expiresAt.toMillis() + 24 * hour),
      });
      return ref.id;
    });
  }

  // Primary RTDB live game launch (0 Firestore writes; IndexedDB/localStorage cache fallback on blackout)
  const { access, meta, content } = await readLaunchInputs(db, hostId, gameId, classTag);
  const encodedTag = encodeRtdbKey(classTag);
  const activeSnap = await rtdbGet(rtdbRef(rtdb, `activeGames/${encodedTag}`));
  const existing = activeSnap.val();
  if (existing && toMillis(existing.expiresAt) > Date.now()) {
    throw new Error("This class already has a live game. Resume it from the library.");
  }

  const roster = await getGameRoster(db, hostId, classTag);
  const rosterMap = Object.fromEntries(
    roster.map((student) => [
      student.studentId,
      {
        studentId: student.studentId,
        displayName: student.displayName,
        avatarUrl: student.avatarUrl ?? null,
      },
    ]),
  );

  const questions = content.questions.map((q) => prepareQuestion(q, settings.shuffleOptions));
  const nowMs = Date.now();
  const expiresAtMs = nowMs + GAME_LIMITS.sessionHours * hour - 60000;
  const sessionId = rtdbPush(rtdbRef(rtdb, "liveSessions")).key;

  const base = {
    hostId,
    classTag,
    title: meta.title,
    className: access.className,
    createdAt: rtdbServerTimestamp(),
    expiresAt: expiresAtMs,
  };
  const activePayload = { ...base, sessionId };
  const statePayload = serializeForRtdb({
    ...modeFields(mode, count, questions, trackId, kingdoms),
    ...base,
    gameId,
    schemaVersion: GAME_SCHEMA_VERSION,
    gameType: GAME_TYPE,
    sourceRevision: meta.revision,
    classId: access.classId,
    settings,
    status: "active",
    phase: "lobby",
    version: 1,
    questionCount: questions.length,
    qIndex: -1,
    activeQuestion: null,
    questionStartedAt: null,
    acceptingAnswers: false,
    closedAt: null,
    eligiblePlayerIds: [],
    standings: [],
    result: null,
    accuracy: [],
    scoredThrough: -1,
    updatedAt: rtdbServerTimestamp(),
    finishedAt: null,
  });

  await rtdbUpdate(rtdbRef(rtdb), {
    [`liveSessions/${sessionId}`]: {
      hostId,
      roster: rosterMap,
      private: {
        quiz: serializeForRtdb({
          questions,
          sourceRevision: meta.revision,
          createdAt: rtdbServerTimestamp(),
          expiresAt: expiresAtMs + 24 * hour,
        }),
      },
      state: statePayload,
    },
    [`activeGames/${encodedTag}`]: activePayload,
    [`hostActiveGames/${hostId}/${encodedTag}`]: activePayload,
    [`hostSessions/${hostId}/${sessionId}`]: expiresAtMs + 24 * hour,
  });

  pruneExpiredRtdbSessions(rtdb, hostId).catch(() => {});
  return sessionId;
}

export function enrolledPlayers(roster, players) {
  const ids = new Set(roster.map((p) => p.studentId));
  return players.filter((p) => p.state === "joined" && ids.has(p.studentId));
}

async function hostActionRtdb(db, rtdb, hostId, session, action, studentId, live) {
  const sessionId = session.id;
  const stateRef = rtdbRef(rtdb, `liveSessions/${sessionId}/state`);

  if (action === "endEarly") {
    let current = session;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (!current) {
        const snap = await rtdbGet(stateRef);
        current = hydrateRtdbSession(snap.val(), sessionId);
      }
      if (current?.hostId !== hostId || current.qIndex !== session.qIndex || current.qIndex < 0) {
        throw new Error("The round changed. Check the current question before ending the game.");
      }
      if (current.status === "finished") return;
      if (current.status !== "active") throw new Error("This session has ended.");
      const step = current.phase === "question" ? (current.acceptingAnswers ? "close" : "score") : "finish";
      try {
        const next = await hostActionRtdb(db, rtdb, hostId, { ...current, id: sessionId }, step, undefined, live);
        if (step === "finish") return;
        current = step === "score" ? next : null;
      } catch (err) {
        if (err.code !== "stale-session") throw err;
        current = null;
      }
    }
    throw new Error("The session changed. Please retry ending the game.");
  }

  const source = live?.id === sessionId && live?.classTag === session.classTag ? live : null;

  if (action === "remove" && session.phase === "lobby") {
    await rtdbUpdate(rtdbRef(rtdb), {
      [`liveSessions/${sessionId}/players/${studentId}/state`]: "removed",
    });
    if (session.teamState && Object.hasOwn(session.teamState, studentId)) {
      const preSnap = await rtdbGet(stateRef);
      const fallbackRaw = preSnap.val();
      await rtdbRunTransaction(stateRef, (currentRaw) => {
        const raw = currentRaw ?? fallbackRaw;
        const s = hydrateRtdbSession(raw, sessionId);
        if (!s || s.hostId !== hostId || s.status !== "active" || s.phase !== "lobby") return;
        const map = { ...s.teamState };
        delete map[studentId];
        return serializeForRtdb({
          ...s,
          teamState: map,
          version: s.version + 1,
          updatedAt: rtdbServerTimestamp(),
        });
      });
    }
    return;
  }

  let joined;
  if (action === "next") {
    joined = source?.joined;
    if (!joined) {
      const [rosterSnap, playersSnap] = await Promise.all([
        rtdbGet(rtdbRef(rtdb, `liveSessions/${sessionId}/roster`)),
        rtdbGet(rtdbRef(rtdb, `liveSessions/${sessionId}/players`)),
      ]);
      const roster = rosterSnap.exists()
        ? Object.values(rosterSnap.val())
        : await getGameRoster(db, hostId, session.classTag);
      const allPlayers = hydrateRtdbPlayers(playersSnap.val());
      joined = enrolledPlayers(roster, allPlayers);
    }
  }

  let answers = null;
  if (action === "score" && session.closedAt) {
    const canReuseLiveAnswers = allAnswered(session, source?.answers);
    if (canReuseLiveAnswers) {
      answers = source.answers.docs;
    } else {
      const ansSnap = await rtdbGet(rtdbRef(rtdb, `liveSessions/${sessionId}/answers/${session.qIndex}`));
      answers = hydrateRtdbAnswers(ansSnap.val(), session.qIndex);
    }
  }

  let questions = source?.questions?.length === session.questionCount ? source.questions : null;
  if (!questions && ["next", "score", "finish"].includes(action)) {
    const quizSnap = await rtdbGet(rtdbRef(rtdb, `liveSessions/${sessionId}/private/quiz`));
    questions = toArray(quizSnap.val()?.questions).map(hydrateRtdbQuestion);
  }

  const preSnap = await rtdbGet(stateRef);
  const preRaw = preSnap.val();
  if (!preRaw) throw new Error("This session has ended.");

  let txError = null;
  const txOutcome = await rtdbRunTransaction(stateRef, (currentRaw) => {
    const raw = currentRaw ?? preRaw;
    const s = hydrateRtdbSession(raw, sessionId);
    if (s?.hostId !== hostId || s.status !== "active" || s.version !== session.version) {
      txError = Object.assign(new Error("Session changed. Check the current host screen."), { code: "stale-session" });
      return;
    }
    const buildNext = (patch) =>
      serializeForRtdb({
        ...s,
        ...patch,
        version: s.version + 1,
        updatedAt: rtdbServerTimestamp(),
      });

    if (
      action === "abandon" ||
      (action === "finish" && ["reveal", "leaderboard"].includes(s.phase) && s.scoredThrough === s.qIndex)
    ) {
      return buildNext({
        acceptingAnswers: false,
        finishedAt: rtdbServerTimestamp(),
        ...(action === "finish"
          ? {
              status: "finished",
              phase: "finished",
              expiresAt: Date.now() + 29 * 24 * hour,
            }
          : { status: "abandoned" }),
      });
    }
    if (action === "countdown" && s.mode === "speed_race" && s.phase === "lobby" && !s.raceStartAt) {
      return buildNext({ raceStartAt: rtdbServerTimestamp() });
    }
    if (action === "sound" && s.phase === "lobby") {
      return buildNext({ settings: { ...s.settings, soundEnabled: !s.settings.soundEnabled } });
    }
    if (action === "teams" && s.phase === "lobby" && s.mode === "team_battle") {
      const map = studentId;
      if (Object.values(map).some((i) => !Number.isInteger(i) || i < 0 || i >= s.modeSettings.count)) {
        txError = new Error("Invalid team");
        return;
      }
      return buildNext({ teamState: map });
    }
    if (action === "close" && s.phase === "question" && s.acceptingAnswers) {
      return buildNext({ acceptingAnswers: false, closedAt: rtdbServerTimestamp() });
    }
    if (action === "leaders" && s.phase === "reveal") {
      return buildNext({ phase: "leaderboard" });
    }
    if (action === "next" && ["lobby", "leaderboard"].includes(s.phase) && s.qIndex + 1 < s.questionCount) {
      const qIndex = s.qIndex + 1;
      const eligiblePlayerIds = joined.map((p) => p.studentId);
      if (!eligiblePlayerIds.length) {
        txError = new Error("Wait for an enrolled student to join.");
        return;
      }
      if (new Set([...s.standings.map((r) => r.studentId), ...eligiblePlayerIds]).size > GAME_LIMITS.players) {
        txError = new Error("A game supports up to 50 participants.");
        return;
      }
      const extra = {};
      if (s.teamState) {
        const order = joinOrder(joined);
        extra.teamState = balance(s, order);
        if (!qIndex) extra.teamState = Object.fromEntries(order.map((id) => [id, extra.teamState[id]]));
        if (!qIndex && new Set(eligiblePlayerIds.map((id) => extra.teamState[id])).size !== s.modeSettings.count) {
          txError = new Error("Each team needs at least one player.");
          return;
        }
      }
      return buildNext({
        ...extra,
        phase: "question",
        qIndex,
        eligiblePlayerIds,
        acceptingAnswers: true,
        result: null,
        activeQuestion: publicQuestion(questions[qIndex], qIndex, s.settings.showQuestionsOnStudentScreens),
        questionStartedAt: rtdbServerTimestamp(),
        closedAt: null,
      });
    }
    if (action === "score" && answers && s.phase === "question" && !s.acceptingAnswers && s.scoredThrough < s.qIndex) {
      return buildNext(scoreMode(s, scoreRound(s, questions[s.qIndex], answers)));
    }
    txError = new Error("This action is no longer available.");
  });

  if (txError) throw txError;
  if (!txOutcome.committed) {
    throw Object.assign(new Error("Session changed. Check the current host screen."), { code: "stale-session" });
  }

  const nextState = hydrateRtdbSession(txOutcome.snapshot.val(), sessionId);

  if (action === "abandon" || action === "finish") {
    const encodedTag = encodeRtdbKey(session.classTag);
    const lockCleanup = {
      [`activeGames/${encodedTag}`]: null,
      [`hostActiveGames/${hostId}/${encodedTag}`]: null,
    };
    if (action === "finish") {
      lockCleanup[`hostSessions/${hostId}/${sessionId}`] = Date.now() + 24 * hour;
    }
    await rtdbUpdate(rtdbRef(rtdb), lockCleanup).catch(() => {});
  }

  if (action === "finish") {
    let players = source?.players;
    if (!players) {
      const playersSnap = await rtdbGet(rtdbRef(rtdb, `liveSessions/${sessionId}/players`));
      players = hydrateRtdbPlayers(playersSnap.val());
    }
    await archiveReportToFirestore(db, {
      id: sessionId,
      hostId,
      session: nextState,
      questions: questions || [],
      players: players || [],
    });
  }

  return nextState;
}

export async function hostAction(db, hostId, session, action, studentId, live, rtdb = null) {
  if (rtdb) {
    return hostActionRtdb(db, rtdb, hostId, session, action, studentId, live);
  }

  // Legacy Firestore path retained for tests/gameMaker/firestore.rules.test.mjs
  const ref = doc(db, "gameSessions", session.id);
  if (action === "endEarly") {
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
      joined = enrolledPlayers(roster, snapshot.docs.map((d) => d.data()));
    }
  }
  if (action === "score" && session.closedAt) {
    const canReuseLiveAnswers = allAnswered(session, source?.answers);
    answers = canReuseLiveAnswers
      ? { docs: source.answers.docs.map((item) => ({ data: () => item })) }
      : await getDocsFromServer(currentAnswers(ref, session.qIndex));
  }

  const txResult = await runTransaction(db, async (tx) => {
    const s = (await tx.get(ref)).data();
    if (s?.hostId !== hostId || s.status !== "active" || s.version !== session.version)
      throw Object.assign(new Error("Session changed. Check the current host screen."), { code: "stale-session" });
    const update = (patch) => {
      tx.update(ref, { ...patch, version: s.version + 1, updatedAt: serverTimestamp() });
      return { ...s, ...patch, version: s.version + 1 };
    };
    if (
      action === "abandon" ||
      (action === "finish" && ["reveal", "leaderboard"].includes(s.phase) && s.scoredThrough === s.qIndex)
    ) {
      const lock = doc(db, "activeGames", s.classTag);
      if ((await tx.get(lock)).data()?.sessionId === ref.id) tx.delete(lock);
      return update({
        acceptingAnswers: false,
        finishedAt: serverTimestamp(),
        ...(action === "finish"
          ? { status: "finished", phase: "finished", expiresAt: Timestamp.fromMillis(Date.now() + 29 * 24 * hour) }
          : { status: "abandoned" }),
      });
    }
    if (action === "countdown" && s.mode === "speed_race" && s.phase === "lobby" && !s.raceStartAt)
      return update({ raceStartAt: serverTimestamp() });
    if (action === "sound" && s.phase === "lobby")
      return update({ settings: { ...s.settings, soundEnabled: !s.settings.soundEnabled } });
    if (action === "teams" && s.phase === "lobby" && s.mode === "team_battle") {
      const map = studentId;
      if (Object.values(map).some((i) => !Number.isInteger(i) || i < 0 || i >= s.modeSettings.count))
        throw Error("Invalid team");
      return update({ teamState: map });
    }
    if (action === "remove" && s.phase === "lobby") {
      tx.update(doc(ref, "players", studentId), { state: "removed" });
      if (s.teamState) {
        const map = { ...s.teamState };
        delete map[studentId];
        update({ teamState: map });
      }
      return;
    }
    if (action === "close" && s.phase === "question" && s.acceptingAnswers)
      return update({ acceptingAnswers: false, closedAt: serverTimestamp() });
    if (action === "leaders" && s.phase === "reveal") return update({ phase: "leaderboard" });
    const questions =
      source?.questions?.length === s.questionCount
        ? source.questions
        : (await tx.get(doc(ref, "private", "quiz"))).data().questions;
    if (action === "next" && ["lobby", "leaderboard"].includes(s.phase) && s.qIndex + 1 < s.questionCount) {
      const qIndex = s.qIndex + 1;
      const eligiblePlayerIds = joined.map((p) => p.studentId);
      if (!eligiblePlayerIds.length) throw new Error("Wait for an enrolled student to join.");
      if (new Set([...s.standings.map((r) => r.studentId), ...eligiblePlayerIds]).size > GAME_LIMITS.players)
        throw new Error("A game supports up to 50 participants.");
      const extra = {};
      if (s.teamState) {
        const order = joinOrder(joined);
        extra.teamState = balance(s, order);
        if (!qIndex) extra.teamState = Object.fromEntries(order.map((id) => [id, extra.teamState[id]]));
        if (!qIndex && new Set(eligiblePlayerIds.map((id) => extra.teamState[id])).size !== s.modeSettings.count)
          throw Error("Each team needs at least one player.");
      }
      return update({
        ...extra,
        phase: "question",
        qIndex,
        eligiblePlayerIds,
        acceptingAnswers: true,
        result: null,
        activeQuestion: publicQuestion(questions[qIndex], qIndex, s.settings.showQuestionsOnStudentScreens),
        questionStartedAt: serverTimestamp(),
        closedAt: null,
      });
    }
    if (action === "score" && answers && s.phase === "question" && !s.acceptingAnswers && s.scoredThrough < s.qIndex)
      return update(scoreMode(s, scoreRound(s, questions[s.qIndex], answers.docs.map((d) => d.data()))));
    throw new Error("This action is no longer available.");
  });
  if (action === "finish") {
    invalidateCache("game-history:");
  }
  return txResult;
}
