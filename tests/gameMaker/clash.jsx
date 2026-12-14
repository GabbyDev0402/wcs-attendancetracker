// Local-only, deterministic classroom simulator using production screens and scoring.
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "../../src/index.css";
import { FeedbackProvider } from "../../src/context/FeedbackContext";
import { HostScreen } from "../../src/pages/GameHost";
import { AnswerPanel, PlayerScreen } from "../../src/pages/GamePlayer";
import { useHostSound } from "../../src/features/gameMaker/hooks/useHostSound";
import { balance, modeFields, scoreMode } from "../../src/features/gameMaker/utils/modes";
import { publicQuestion, scoreRound } from "../../src/features/gameMaker/utils/liveQuiz";
const params = new URLSearchParams(location.search);
const host = params.has("host"),
  classic = params.has("classic");
const count = [2, 3, 4].includes(+params.get("teams")) ? +params.get("teams") : 4;
const roster = Array.from({ length: Math.min(50, Math.max(count, +params.get("n") || 8)) }, (_, i) => ({
  studentId: "p" + i,
  displayName: ["Alex", "Kai", "Sam", "Leo", "Mia", "Noah", "Zoe", "Ava"][i] || "Student " + (i + 1),
  state: "joined",
  joinedAt: { toMillis: () => i },
}));
const questions = [
  ["Which planet is closest to the Sun?", ["Mercury", "Venus", "Earth", "Mars"], 0],
  ["Which planet is the largest?", ["Saturn", "Mars", "Jupiter", "Earth"], 2],
  ["Earth has one natural moon.", ["True", "False"], 0],
  ["Which are rocky planets?", ["Earth", "Jupiter", "Venus", "Saturn"], [0, 2]],
  ["Which planet is known as the Red Planet?", ["Neptune", "Mars", "Venus", "Earth"], 1],
  ["Which is a star?", ["Moon", "Earth", "Mars", "Sun"], 3],
].map(([prompt, options, key]) => ({
  prompt,
  options,
  image: null,
  points: 1000,
  durationSec: 30,
  ...(Array.isArray(key)
    ? { type: "multi_select", correctIndices: key }
    : { type: options.length === 2 ? "true_false" : "multiple_choice", correctIndex: key }),
}));
const stamp = (n) => ({ toMillis: () => n, toDate: () => new Date(n) });
export function Practice({ session: s, onLock, answer, submit, seconds }) {
  const [choices, set] = useState([]);
  function send(values) {
    submit(values);
    onLock?.(s.qIndex);
  }
  function choose(i) {
    if (s.activeQuestion.type !== "multi_select") send([i]);
    else set(choices.includes(i) ? choices.filter((v) => v !== i) : [...choices, i]);
  }
  return (
    <AnswerPanel
      {...{ s, choices, send, choose }}
      offset={0}
      left={seconds * 1000}
      duration={30000}
      saved={answer ?? []}
      locked={!!answer}
      disabled={!!answer || !seconds}
      closed={!seconds}
    />
  );
}
export function Preview() {
  const [players, setPlayers] = useState(roster);
  const [s, set] = useState({
    ...modeFields(classic ? "live_quiz" : "team_battle", count, questions),
    title: "Solar System",
    className: "Science · Practice",
    settings: { soundEnabled: true },
    status: "active",
    phase: "lobby",
    expiresAt: stamp(Date.now() + 3600000),
    qIndex: -1,
    standings: [],
    accuracy: [],
    questionCount: questions.length,
  });
  const [answer, submit] = useState(null);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (s.phase !== "question") return;
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [s.phase]);
  const seconds = Math.max(
    0,
    Math.min(30, 30 - Math.floor((now - (s.questionStartedAt?.toMillis() ?? now)) / 1000)),
  );
  const sound = useHostSound(s, seconds, !host);
  function run(action, data) {
    if (action === "abandon") location.reload();
    if (action === "sound") set({ ...s, settings: { soundEnabled: !s.settings.soundEnabled } });
    if (action === "teams") set({ ...s, teamState: data });
    if (action === "remove") setPlayers(players.filter((p) => p.studentId !== data));
    if (action === "next") {
      submit(null);
      const ids = players.map((p) => p.studentId);
      const qIndex = s.qIndex + 1;
      set({
        ...s,
        qIndex,
        phase: "question",
        questionStartedAt: stamp(Date.now()),
        acceptingAnswers: true,
        activeQuestion: publicQuestion(questions[qIndex], qIndex, true),
        result: null,
        eligiblePlayerIds: ids,
        ...(!classic && { teamState: balance(s, ids) }),
      });
    }
    if (action === "close" || (action === "endEarly" && s.phase === "question")) {
      const q = questions[s.qIndex],
        start = s.questionStartedAt.toMillis();
      const answers = players.flatMap(({ studentId }, i) => {
        const manual = !host && !i;
        if (manual && !answer) return [];
        return [
          {
            studentId,
            qIndex: s.qIndex,
            submittedAt: stamp(start + 1200 + 173 * i),
            selectedIndices: manual
              ? answer
              : (i + s.qIndex) % 5 === 3
                ? [(q.correctIndex + 1 || 1) % q.options.length]
                : (q.correctIndices ?? [q.correctIndex]),
          },
        ];
      });
      const scored = scoreMode(s, scoreRound({ ...s, closedAt: stamp(start + 30000) }, q, answers));
      set({
        ...s,
        ...scored,
        acceptingAnswers: false,
        ...(action === "endEarly" ? { phase: "finished", status: "finished" } : {}),
      });
    } else if (action === "finish" || action === "endEarly")
      set({ ...s, phase: "finished", status: "finished" });
    if (action === "leaders") set({ ...s, phase: "leaderboard" });
  }
  const state = { session: s, players, me: players[0], answer, submit, seconds };
  const last = s.qIndex === questions.length - 1;
  const [action, label] = {
    lobby: ["next", "Start practice"],
    question: ["close", "Reveal"],
    reveal: ["leaders", "Standings"],
    leaderboard: last ? ["finish", "Finish"] : ["next", "Next question"],
    finished: [],
  }[s.phase];
  return host ? (
    <HostScreen
      {...state}
      {...sound}
      run={run}
      roster={roster}
      questions={questions}
      answered={players.length}
    />
  ) : (
    <>
      <div className="flex items-center justify-center gap-3 bg-slate-950 p-1 text-sm text-white">
        Local practice
        {label ? (
          <button className="rounded-lg bg-indigo-600 px-4 py-1 font-bold" onClick={() => run(action)}>
            {label} →
          </button>
        ) : (
          <button onClick={() => location.reload()}>Play again</button>
        )}
      </div>
      <PlayerScreen state={state} uid="p0" Round={Practice} />
    </>
  );
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <FeedbackProvider>
      <Preview />
    </FeedbackProvider>
  </BrowserRouter>,
);
