import test from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, Timestamp } from "firebase/firestore";
import {
  asTimestamp,
  decodeRtdbKey,
  encodeRtdbKey,
  hydrateRtdbAnswers,
  hydrateRtdbPlayers,
  hydrateRtdbSession,
  serializeForRtdb,
} from "../../src/features/gameMaker/utils/rtdbAdapter.js";
import { scoreRound } from "../../src/features/gameMaker/utils/liveQuiz.js";
import { drivers } from "../../src/features/gameMaker/race/race.js";
import { joinOrder, modeFields } from "../../src/features/gameMaker/utils/modes.js";
import {
  archiveReportToFirestore,
  enqueuePendingReport,
  flushPendingReports,
  getPendingReport,
  hasPendingReport,
  listPendingReports,
  removePendingReport,
} from "../../src/features/gameMaker/services/gameReportOutbox.js";
import { readFile } from "node:fs/promises";

function mockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test("encodeRtdbKey and decodeRtdbKey escape all forbidden Firebase RTDB path characters", () => {
  const tags = [
    "teacher_grade-7-u.s.-history",
    "t1_grade-10-#math$[a]/b%20",
    "teacher_simple",
  ];
  for (const tag of tags) {
    const encoded = encodeRtdbKey(tag);
    assert.ok(!/[.#$[\]/]/.test(encoded), `Forbidden RTDB char in ${encoded}`);
    assert.equal(decodeRtdbKey(encoded), tag);
  }
});

test("hydrateRtdbSession restores stripped arrays, Castle Clash teamState, sparse optionImages, and Timestamps", () => {
  const raw = serializeForRtdb({
    ...modeFields("team_battle", 2, [{ points: 1000 }], undefined, [0, 1]),
    hostId: "t1",
    classTag: "t1_grade-7-science",
    className: "Grade 7 - Science",
    title: "Solar System",
    status: "active",
    phase: "question",
    version: 3,
    qIndex: 0,
    scoredThrough: -1,
    questionCount: 1,
    acceptingAnswers: true,
    createdAt: Timestamp.fromMillis(1000),
    updatedAt: Timestamp.fromMillis(2000),
    expiresAt: Timestamp.fromMillis(3600000),
    questionStartedAt: Timestamp.fromMillis(2500),
    closedAt: Timestamp.fromMillis(12500),
    eligiblePlayerIds: [],
    standings: [],
    accuracy: [],
    activeQuestion: {
      index: 0,
      type: "multiple_choice",
      durationSec: 20,
      points: 1000,
      prompt: "Planet?",
      options: { 0: "Mercury", 1: "Venus", 2: "Mars" },
      optionImages: { 1: { url: "https://example.test/v.webp", key: "task-media/v.webp", alt: "Venus" } },
    },
  });
  // Simulate RTDB stripping empty objects & arrays
  delete raw.teamState;
  delete raw.eligiblePlayerIds;
  delete raw.standings;
  delete raw.accuracy;

  const session = hydrateRtdbSession(raw, "sess-1");
  assert.equal(session.id, "sess-1");
  assert.deepEqual(session.eligiblePlayerIds, []);
  assert.deepEqual(session.standings, []);
  assert.deepEqual(session.accuracy, []);
  assert.deepEqual(session.teamState, {});
  assert.deepEqual(session.activeQuestion.options, ["Mercury", "Venus", "Mars"]);
  assert.deepEqual(session.activeQuestion.optionImages, [
    null,
    { url: "https://example.test/v.webp", key: "task-media/v.webp", alt: "Venus" },
    null,
  ]);
  assert.equal(session.questionStartedAt.toMillis(), 2500);
  assert.ok(session.createdAt.toDate() instanceof Date);

  const players = hydrateRtdbPlayers({
    s1: { studentId: "s1", displayName: "Minho", state: "joined", joinedAt: 1200, vehicleId: 2, paintId: 5 },
    s2: { studentId: "s2", displayName: "Jisoo", state: "joined", joinedAt: 1500 },
  });
  assert.deepEqual(joinOrder(players), ["s1", "s2"]);
  const raceRows = drivers({ standings: [] }, players);
  assert.equal(raceRows[0].number, 1);

  const answers = hydrateRtdbAnswers(
    {
      s1: { studentId: "s1", qIndex: 0, selectedIndex: 0, submittedAt: 3500 },
    },
    0,
  );
  const scored = scoreRound(
    { ...session, eligiblePlayerIds: ["s1", "s2"] },
    { type: "multiple_choice", durationSec: 20, points: 1000, options: ["Mercury", "Venus", "Mars"], correctIndex: 0 },
    answers,
  );
  assert.deepEqual(scored.result.correctIds, ["s1"]);
  assert.equal(scored.standings[0].studentId, "s1");
});

test("gameReportOutbox queues on resource-exhausted and flushes once Firestore recovers", async () => {
  const storage = mockStorage();
  const sampleBundle = {
    id: "sess-rtdb-1",
    hostId: "t1",
    session: {
      schemaVersion: 1,
      gameType: "live_quiz",
      gameId: "g1",
      sourceRevision: 1,
      hostId: "t1",
      classId: "grade-7-math",
      classTag: "t1_grade-7-math",
      className: "Grade 7 - Math",
      title: "Fractions",
      settings: { showQuestionsOnStudentScreens: true, shuffleOptions: false, soundEnabled: true },
      status: "finished",
      phase: "finished",
      version: 5,
      questionCount: 1,
      qIndex: 0,
      activeQuestion: { index: 0, type: "multiple_choice", durationSec: 20, points: 1000, prompt: "1/2?", options: ["0.5", "0.2"] },
      questionStartedAt: asTimestamp(1000),
      acceptingAnswers: false,
      closedAt: asTimestamp(5000),
      eligiblePlayerIds: ["s1"],
      standings: [{ studentId: "s1", score: 1000, rank: 1, correctCount: 1, attempts: 1, responses: 1, answeredMs: 1000, totalResponseMs: 1000 }],
      result: { index: 0, correctIndex: 0, distribution: [1, 0], answeredIds: ["s1"], correctIds: ["s1"], answeredCount: 1, correctCount: 1, eligibleCount: 1 },
      accuracy: [{ index: 0, eligibleCount: 1, answeredCount: 1, correctCount: 1, distribution: [1, 0] }],
      scoredThrough: 0,
      createdAt: asTimestamp(500),
      finishedAt: asTimestamp(6000),
      expiresAt: asTimestamp(Date.now() + 86400000),
    },
    questions: [{ id: "q1", type: "multiple_choice", prompt: "1/2?", options: ["0.5", "0.2"], correctIndex: 0, durationSec: 20, points: 1000 }],
    players: [{ studentId: "s1", displayName: "Minho", avatarUrl: null }],
  };

  const quotaBatch = () => ({
    set: () => {},
    commit: async () => {
      throw Object.assign(new Error("Quota exceeded."), { code: "resource-exhausted" });
    },
  });

  // Minimal local Firestore instance (no network calls) to build real DocumentReferences
  const testApp = initializeApp({ projectId: "demo-rtdb-outbox", apiKey: "demo", appId: "1:1:web:1" }, "outbox-test");
  const testDb = getFirestore(testApp);
  try {
    enqueuePendingReport(sampleBundle, storage);
    assert.equal(hasPendingReport("sess-rtdb-1", storage), true);
    assert.equal(listPendingReports("t1", storage).length, 1);
    assert.equal(getPendingReport("t1", "sess-rtdb-1", storage).session.title, "Fractions");

    // Deduplication check
    enqueuePendingReport(sampleBundle, storage);
    assert.equal(listPendingReports("t1", storage).length, 1);

    // Removing clears outbox
    removePendingReport("sess-rtdb-1", storage);
    assert.equal(hasPendingReport("sess-rtdb-1", storage), false);

    // Archive fails with resource-exhausted -> automatically queues locally
    const failedRes = await archiveReportToFirestore(testDb, sampleBundle, {
      storage,
      batchFactory: quotaBatch,
    });
    assert.equal(failedRes.synced, false);
    assert.equal(failedRes.queued, true);
    assert.equal(hasPendingReport("sess-rtdb-1", storage), true);

    // Once quota resets, flushPendingReports writes the 2-doc batch and clears the outbox
    const sets = [];
    const okBatch = () => ({
      set: (ref, data) => sets.push({ path: ref.path, data }),
      commit: async () => {},
    });
    const flushedRes = await flushPendingReports(testDb, "t1", {
      storage,
      batchFactory: okBatch,
    });
    assert.equal(flushedRes.flushed, 1);
    assert.equal(flushedRes.remaining, 0);
    assert.equal(hasPendingReport("sess-rtdb-1", storage), false);
    assert.deepEqual(
      sets.map((s) => s.path),
      ["gameSessions/sess-rtdb-1", "gameSessions/sess-rtdb-1/private/quiz"],
    );
    assert.equal(sets[1].data.players[0].displayName, "Minho");
  } finally {
    await deleteApp(testApp);
  }
});

test("database.rules.json is valid JSON containing required least-privilege nodes", async () => {
  const raw = await readFile(new URL("../../database.rules.json", import.meta.url), "utf8");
  const parsed = JSON.parse(raw);
  assert.equal(parsed.rules[".read"], false);
  assert.equal(parsed.rules[".write"], false);
  assert.ok(parsed.rules.activeGames.$encodedTag);
  assert.ok(parsed.rules.hostActiveGames.$hostId);
  assert.ok(parsed.rules.hostSessions.$hostId);
  assert.ok(parsed.rules.liveSessions.$sessionId.private);
  assert.ok(parsed.rules.liveSessions.$sessionId.roster.$uid);
  assert.ok(parsed.rules.liveSessions.$sessionId.answers.$qIndex.$uid);
});
