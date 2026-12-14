import test from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { summarize, accuracy, reviewMistakes } from "../../src/features/gameMaker/services/gameReportService.js";
import { reportWorkbook } from "../../src/features/gameMaker/utils/reportExport.js";

const session = {
  title: "Science", className: "Grade 7", finishedAt: { toDate: () => new Date(0) },
  accuracy: [{ index: 0, eligibleCount: 2, answeredCount: 1, correctCount: 1, distribution: [1, 0] },
    { index: 1, eligibleCount: 3, answeredCount: 3, correctCount: 1 }],
  standings: [{ rank: 1, studentId: "a", attempts: 2, responses: 1, correctCount: 1,
    answeredMs: 2500, totalResponseMs: 22500, score: 900 }],
};
const questions = [{ richText: true, prompt: "<p>Pick <strong>Earth</strong></p>", options: ["", "Sun"],
  optionImages: [{ alt: "Earth" }, null], correctIndex: 0 }];
const result = summarize(session, [{ studentId: "a", displayName: "Alex" }], questions);

test("accuracy is weighted and skips do not inflate response time or count as wrong answers", () => {
  assert.equal(accuracy(session.accuracy), 40);
  assert.equal(result.students[0].seconds, 2.5);
  assert.equal(result.rounds[0].wrong, 0);
  assert.equal(result.rounds[1].wrong, 2);
  assert.equal(result.rounds[0].prompt, "Pick Earth");
  assert.equal(result.rounds[0].options[0].label, "Earth");
});

test("older sessions with missing details do not invent scores or response times", () => {
  const old = summarize({ ...session, standings: [{ rank: 1, correctCount: 1, totalResponseMs: 123 }] }, [], []);
  assert.equal(old.students[0].percent, null);
  assert.equal(old.students[0].seconds, null);
  assert.deepEqual(old.rounds[0].options, []);
});

test("Excel export opens with student, question and choice data", async () => {
  const book = new Excel.Workbook();
  await book.xlsx.load(await reportWorkbook(result));
  assert.equal(book.getWorksheet("Students").getCell("B4").value, "Alex");
  assert.equal(book.getWorksheet("Students").getCell("H4").value, 2.5);
  assert.equal(book.getWorksheet("Questions").getCell("B4").value, "Pick Earth");
  assert.equal(book.getWorksheet("Choices").getCell("C4").value, "Earth");
});

test("review only shows available missed questions, most wrong first, without reordering the report", () => {
  assert.deepEqual(reviewMistakes(result), []);
  const rounds = [{ index: 0, wrong: 1 }, { index: 1, wrong: 3 }, { index: 2, wrong: 0 }];
  const report = { rounds, questions: Array(3).fill(questions[0]) };
  assert.deepEqual(reviewMistakes(report), [rounds[1], rounds[0]]);
  assert.deepEqual(rounds.map(r => r.index), [0, 1, 2]);
});
