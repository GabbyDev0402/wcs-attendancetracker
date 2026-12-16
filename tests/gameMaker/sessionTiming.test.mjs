import test from "node:test";
import assert from "node:assert/strict";
import { automaticAction, remainingMs, soundCue } from "../../src/features/gameMaker/utils/sessionTiming.js";
import { scoreRound } from "../../src/features/gameMaker/utils/liveQuiz.js";

const live = { phase: "question", status: "active", acceptingAnswers: true, settings: { soundEnabled: true },
  qIndex: 0, scoredThrough: -1 };

test("clock calibration, refresh and a sleeping tab respect the same deadline", () => {
  assert.equal(remainingMs(10000, 20, 8000, 0), 20000);
  assert.equal(remainingMs(10000, 20, 16000, 4000), 10000);
  assert.equal(remainingMs(10000, 20, 24000, -4000), 10000);
  assert.equal(remainingMs(10000, 20, 60000, 0), 0);
  assert.equal(remainingMs(10000, 20, 60000, null), 20000);
});

test("only the full eligible group on this question can finish before timeout", () => {
  const round = { ...live, eligiblePlayerIds: ["a", "b"] };
  const complete = { qIndex: 0, docs: ["a", "b"].map(studentId => ({ studentId, qIndex: 0 })) };
  assert.equal(automaticAction(round, 38, false, complete), "close");
  assert.equal(automaticAction(round, 38, true, complete), null);
  assert.equal(automaticAction(round, 38, false, null), null);
  assert.equal(automaticAction({ ...round, eligiblePlayerIds: [] }, 38, false, complete), null);
  assert.equal(automaticAction({ ...round, qIndex: 1 }, 38, false, complete), null);
  for (const other of [{ studentId: "a" }, { studentId: "c" }, { studentId: "b", qIndex: 1 }]) {
    const docs = [complete.docs[0], { qIndex: 0, ...other }];
    assert.equal(automaticAction(round, 38, false, { qIndex: 0, docs }), null);
  }
});

test("offline, abandoned and scored sessions never advance automatically", () => {
  assert.equal(automaticAction(live, 0, true), null);
  assert.equal(automaticAction(live, 1, false), null);
  assert.equal(automaticAction(live, 0, false), "close");
  const closed = { ...live, acceptingAnswers: false, closedAt: { toMillis: () => 20000 } };
  assert.equal(automaticAction(closed, 10, false), "score");
  assert.equal(automaticAction({ ...closed, scoredThrough: 0 }, 0, false), null);
  assert.equal(automaticAction({ ...closed, status: "abandoned" }, 0, false), null);
  const result = scoreRound({ ...closed, questionStartedAt: { toMillis: () => 0 }, eligiblePlayerIds: ["a"],
    standings: [], accuracy: [] }, { durationSec: 20, options: ["A", "B"], correctIndex: 1 }, []);
  assert.deepEqual(result.result.distribution, [0, 0]);
  assert.equal(result.standings[0].score, 0);
  assert.equal(result.phase, "reveal");
});

test("host sound cues follow the phase and respect silence", () => {
  assert.equal(soundCue(live, 10), "start");
  assert.equal(soundCue(live, 3), "tick");
  assert.equal(soundCue(live, 0), null);
  assert.equal(soundCue({ ...live, settings: { soundEnabled: false } }, 2), null);
  assert.equal(soundCue({ ...live, status: "abandoned" }, 1), null);
  for (const phase of ["reveal", "leaderboard", "finished"])
    assert.equal(soundCue({ ...live, phase }, 0), phase);
});
