import { quizHtml } from "./quizChoices.js";

export function prepareQuestion(q, shuffle, random = Math.random) {
  if (!shuffle || q.type === "true_false") return q;
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    ...q, options: order.map(i => q.options[i]),
    ...(q.optionImages && { optionImages: order.map(i => q.optionImages[i]) }),
    ...(q.type === "multi_select"
      ? { correctIndices: q.correctIndices.map(i => order.indexOf(i)).sort() }
      : { correctIndex: order.indexOf(q.correctIndex) }),
  };
}

// Explicit projection so no private fields travel with a live question.
export function publicQuestion(q, index, show) {
  const render = value => q.richText ? quizHtml(value) : value;
  return {
    index, type: q.type, durationSec: q.durationSec, points: q.points,
    prompt: show ? render(q.prompt) : null, image: show ? q.image : null,
    options: q.options.map(render),
    ...(q.richText && { richText: true }),
    ...(q.optionImages?.some(Boolean) && { optionImages: q.optionImages }),
  };
}

export function scoreRound(session, question, answers) {
  const { qIndex: index, eligiblePlayerIds: ids, questionStartedAt, closedAt } = session;
  const start = questionStartedAt.toMillis();
  const duration = question.durationSec * 1000;
  const keys = question.correctIndices ?? [question.correctIndex];
  const rows = new Map(session.standings.map(row => [row.studentId, { ...row, lastPoints: 0 }]));
  const byId = new Map(answers.filter(a => a.qIndex === index).map(a => [a.studentId, a]));
  const distribution = question.options.map(() => 0);
  const answeredIds = [], correctIds = [];
  for (const studentId of ids) {
    const row = rows.get(studentId) ?? { studentId, score: 0, streak: 0, correctCount: 0, totalResponseMs: 0, lastPoints: 0 };
    rows.set(studentId, row);
    if (row.attempts !== undefined || !session.standings.some(r => r.studentId === studentId)) {
      row.attempts = (row.attempts ?? 0) + 1;
      row.responses ??= 0;
      row.answeredMs ??= 0;
    }
    const answer = byId.get(studentId);
    const time = answer?.submittedAt?.toMillis();
    const selected = answer?.selectedIndices ?? [answer?.selectedIndex];
    if (!(time >= start && time < start + duration && time <= closedAt.toMillis()) ||
        !selected.length || new Set(selected).size !== selected.length ||
        selected.some(i => !Number.isInteger(i) || i < 0 || i >= distribution.length)) {
      row.streak = 0;
      row.totalResponseMs += duration;
      continue;
    }
    answeredIds.push(studentId);
    selected.forEach(i => distribution[i]++);
    const elapsed = Math.round(time - start);
    if (row.attempts !== undefined) {
      row.responses++;
      row.answeredMs += elapsed;
    }
    row.totalResponseMs += elapsed;
    if (keys.length !== selected.length || !keys.every(i => selected.includes(i))) {
      row.streak = 0;
      continue;
    }
    correctIds.push(studentId);
    // Half base credit plus speed, then 5% per preceding correct answer (max 25%).
    row.lastPoints = Math.round(question.points * (1 - elapsed / duration / 2 + Math.min(5, row.streak) * 0.05));
    row.score += row.lastPoints;
    row.streak++;
    row.correctCount++;
  }
  const standings = [...rows.values()].sort((a, b) => b.score - a.score ||
    b.correctCount - a.correctCount || a.totalResponseMs - b.totalResponseMs || a.studentId.localeCompare(b.studentId))
    .map((row, i) => ({ ...row, rank: i + 1 }));
  const summary = { index, eligibleCount: ids.length, answeredCount: answeredIds.length, correctCount: correctIds.length };
  return {
    phase: "reveal", scoredThrough: index, standings, accuracy: [...session.accuracy, { ...summary, distribution }],
    result: { ...summary, answeredIds, correctIds, distribution, correctIndex: question.correctIndex,
      ...(question.correctIndices && { correctIndices: keys }) },
  };
}
