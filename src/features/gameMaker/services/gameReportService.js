import { collection, doc, getDocFromServer, getDocsFromServer, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import { richTextToPlainPreview } from "../../../utils/richTextUtils.js";

export async function reportPage(db, uid, cursor) {
  const snapshot = await getDocsFromServer(query(collection(db, "gameSessions"),
    where("hostId", "==", uid), where("status", "==", "finished"), orderBy("updatedAt", "desc"),
    ...(cursor ? [startAfter(cursor)] : []), limit(25)));
  return { rows: snapshot.docs.map(d => ({ ...d.data(), id: d.id })),
    next: snapshot.size === 25 ? snapshot.docs.at(-1) : null };
}

export function accuracy(rows) {
  const count = key => rows.reduce((sum, r) => sum + r[key], 0);
  const n = count("eligibleCount");
  return n ? Math.round(100 * count("correctCount") / n) : null;
}

export function summarize(session, players, questions) {
  const names = new Map(players.map(p => [p.studentId, p.displayName]));
  const students = session.standings.map(r => ({
    ...r, name: names.get(r.studentId) || "Player #" + r.rank,
    percent: r.attempts ? Math.round(100 * r.correctCount / r.attempts) : null,
    seconds: r.responses ? Number((r.answeredMs / r.responses / 1000).toFixed(2)) : null,
  }));
  const rounds = session.accuracy.map(a => {
    const q = questions[a.index];
    const plain = value => q.richText ? richTextToPlainPreview(value, 0) : value;
    const keys = q?.correctIndices ?? [q?.correctIndex];
    return { ...a, percent: accuracy([a]), wrong: a.answeredCount - a.correctCount,
      prompt: q ? plain(q.prompt) : "Question " + (a.index + 1),
      options: q?.options.map((value, i) => ({
        label: plain(value) || q.optionImages?.[i]?.alt, correct: keys.includes(i), votes: a.distribution?.[i],
      })) ?? [] };
  });
  return { session, questions, students, rounds };
}

export async function loadReport(db, uid, id) {
  const ref = doc(db, "gameSessions", id);
  const session = (await getDocFromServer(ref)).data();
  if (session?.hostId !== uid || session.status !== "finished") throw new Error("This report is unavailable.");
  const [players, quiz] = await Promise.all([getDocsFromServer(collection(ref, "players")),
    getDocFromServer(doc(ref, "private", "quiz"))]);
  return summarize(session, players.docs.map(d => d.data()), quiz.data()?.questions ?? []);
}

export function reviewMistakes({ rounds, questions }) {
  return rounds.filter(round => round.wrong > 0 && questions[round.index])
    .sort((a, b) => b.wrong - a.wrong);
}
