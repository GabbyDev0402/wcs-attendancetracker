import assert from "node:assert/strict";
import test from "node:test";
import { choiceLines, pasteChoices, removeChoice, asRichQuestion } from "../../src/features/gameMaker/utils/quizChoices.js";
import { GAME_TYPES } from "../../src/features/gameMaker/gameRegistry.js";
import { getAssignedGameClasses } from "../../src/features/gameMaker/utils/classIdentity.js";
import { normalizeGameTitle, validateQuiz } from "../../src/features/gameMaker/utils/gameValidation.js";

const question = {
  id: "q1", type: "multiple_choice", prompt: "Which planet is closest to the Sun?",
  options: ["Earth", "Mercury"], correctIndex: 1, durationSec: 20, points: 1000, image: null,
};
const quiz = { title: "Solar System", subject: "Science", classTags: ["teacher_grade-7-science"], questions: [question] };

test("paste numbered or labeled choices in order and clear overwritten keys", () => {
  assert.deepEqual(choiceLines("A. Earth\r\nB) Venus\n\nC: Mars"), ["Earth", "Venus", "Mars"]);
  assert.deepEqual(choiceLines("1. One\n2. Two"), ["One", "Two"]);
  const pasted = pasteChoices(question, 1, ["A < B", "Mars"]);
  assert.deepEqual(pasted.options, ["<p>Earth</p>", "<p>A &lt; B</p>", "<p>Mars</p>"]);
  assert.equal(pasted.correctIndex, null);
  assert.throws(() => pasteChoices(question, 3, ["A", "B"]), /fit/);
});

test("multi-select keys and image-only answers stay aligned on deletion", () => {
  const image = { url: "https://example.test/picture", key: "task-media/item.jpg", alt: "A planet" };
  const q = { ...asRichQuestion(question), type: "multi_select", options: ["<p>Earth</p>", "<p><br></p>", "<p>Mars</p>"],
    correctIndex: null, correctIndices: [1, 2], optionImages: [null, image, null] };
  const validate = (patch) => validateQuiz({ ...quiz, questions: [{ ...q, ...patch }] }, { ready: true });
  assert.deepEqual(validate({}), []);
  assert.ok(validate({ correctIndices: [1] }).length);
  assert.ok(validate({ correctIndices: [1, 1] }).length);
  assert.ok(validate({ prompt: "<p><br></p>" }).length);
  const removed = removeChoice(q, 0);
  assert.deepEqual(removed.correctIndices, [0, 1]);
  assert.deepEqual(removed.optionImages, [image, null]);
  assert.deepEqual(validate(removed), []);
});

test("registers the live quiz and validates an authored question", () => {
  assert.deepEqual(Object.keys(GAME_TYPES), ["live_quiz"]);
  assert.deepEqual(GAME_TYPES.live_quiz.validate(quiz, { ready: true }), []);
  assert.equal(normalizeGameTitle("  SOLAR   System  "), "solar system");
});

test("derives canonical IDs and disables only duplicate class assignments", () => {
  assert.deepEqual(getAssignedGameClasses("teacher", [
    { gradeLevel: "Grade 7", subject: "SOCIAL  SCIENCE", room: "A" },
    { grade: "Grade 7", subject: "Social Science", room: "B" },
    { subject: "Art" },
  ]), [
    { teacherId: "teacher", classId: "grade-7-social-science", classTag: "teacher_grade-7-social-science",
      className: "Grade 7 - SOCIAL  SCIENCE", enabled: false },
    { teacherId: "teacher", classId: "grade-1-art", classTag: "teacher_grade-1-art",
      className: "Grade 1 - Art", enabled: true },
  ]);
});

test("ignores invalid assignments and rejects invalid teacher IDs", () => {
  assert.deepEqual(getAssignedGameClasses("teacher", [null, {}, { subject: "/" }, { subject: 4 }]), []);
  assert.throws(() => getAssignedGameClasses("a/b", []), /teacher ID/);
});

test("allows incomplete drafts and rejects them for launch", () => {
  const draft = { ...quiz, title: "", questions: [{ ...question, prompt: "", options: ["", ""], correctIndex: null }] };
  assert.deepEqual(validateQuiz(draft), []);
  assert.ok(validateQuiz(draft, { ready: true }).length >= 3);
  assert.ok(validateQuiz({ ...quiz, questions: [] }, { ready: true }).length);
});

test("validates correct answer range, question IDs, time, points and fixed True/False options", () => {
  for (const invalid of [
    { correctIndex: 2 }, { correctIndex: -1 }, { correctIndex: 0.5 },
    { options: ["one"] }, { durationSec: 15 }, { points: 500 },
    { type: "true_false", options: ["False", "True"] }, { unexpected: 1 },
    { prompt: "x".repeat(501) },
  ]) assert.ok(validateQuiz({ ...quiz, questions: [{ ...question, ...invalid }] }, { ready: true }).length);
  assert.match(validateQuiz({ ...quiz, questions: [question, question] })[0], /unique ID/);
  assert.deepEqual(validateQuiz({ ...quiz, questions: [
    { ...question, type: "true_false", options: ["True", "False"], points: 0, durationSec: 60 },
  ] }, { ready: true }), []);
});

test("validates safe image metadata", () => {
  const image = { url: "https://example.test/media", key: "task-media/teacher/item.webp", alt: "Three planets" };
  const withImage = (meta) => ({ ...quiz, questions: [{ ...question, image: meta }] });
  assert.deepEqual(validateQuiz(withImage(image), { ready: true }), []);
  assert.ok(validateQuiz(withImage({ ...image, url: "data:image/png;base64,aa" })).length);
  assert.ok(validateQuiz(withImage({ ...image, key: "submissions/private" })).length);
  assert.ok(validateQuiz(withImage({ ...image, alt: "" }), { ready: true }).length);
});
