import test from "node:test";
import assert from "node:assert/strict";
import { Timestamp } from "firebase/firestore";
import { prepareQuestion, publicQuestion, scoreRound } from "../../src/features/gameMaker/utils/liveQuiz.js";

const q = {
  type: "multi_select", options: ["One", "Two", "Three"], correctIndex: null,
  correctIndices: [0, 2], durationSec: 10, points: 1000, prompt: "Odd numbers",
  image: { alt: "Numbers" }, optionImages: [null, { alt: "Two" }, null],
};
const time = ms => Timestamp.fromMillis(ms);
const session = {
  qIndex: 0, eligiblePlayerIds: ["a", "b", "c", "d"], standings: [], accuracy: [],
  questionStartedAt: time(1000), closedAt: time(12000),
};
const answer = (studentId, ms, selectedIndices) => ({ studentId, submittedAt: time(ms), qIndex: 0, selectedIndices });

test("shuffle preserves image and key alignment, with a separate public question", () => {
  const shuffled = prepareQuestion(q, true, () => 0);
  assert.deepEqual(shuffled.options, ["Two", "Three", "One"]);
  assert.deepEqual(shuffled.correctIndices, [1, 2]);
  assert.equal(shuffled.optionImages[0].alt, "Two");
  const visible = publicQuestion(shuffled, 0, false);
  assert.equal(visible.prompt, null);
  assert.equal(visible.image, null);
  assert.ok(!("correctIndices" in visible || "correctIndex" in visible));
  assert.equal(q.options[0], "One");
});

test("exact selections, local deadline and early close determine the distribution", () => {
  const answers = [answer("a", 1000, [2, 0]), answer("b", 3000, [0]),
    answer("c", 11000, [0, 2]), answer("d", 6000, [0, 2]), answer("outsider", 1000, [0, 2])];
  const round = scoreRound(session, q, answers);
  assert.deepEqual(round.result.distribution, [3, 0, 2]);
  assert.deepEqual(round.result.correctIds, ["a", "d"]);
  assert.deepEqual(round.standings.map(row => row.score), [1000, 750, 0, 0]);
  assert.equal(scoreRound({ ...session, closedAt: time(4000) }, q, answers).result.answeredCount, 2);
});

test("streaks are capped, ties deterministic and unscored questions stay at zero", () => {
  const answers = ["b", "a"].map(id => answer(id, 1000, [0, 2]));
  const first = scoreRound(session, q, answers);
  const prev = { ...session, standings: first.standings.map(row => ({ ...row, streak: 9 })) };
  const next = scoreRound(prev, q, answers);
  assert.equal(next.standings[0].studentId, "a");
  assert.equal(next.standings[0].lastPoints, 1250);
  assert.equal(next.standings[2].streak, 0);
  assert.equal(scoreRound(prev, { ...q, points: 0 }, answers).standings[0].lastPoints, 0);
  assert.equal(prev.standings[0].score, 1000);
});
