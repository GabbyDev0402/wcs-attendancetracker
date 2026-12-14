// Vite development fixture only. Uses the real panels and scoring logic, with no session subscription.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { FeedbackProvider } from "../../src/context/FeedbackContext";
import { useHostSound } from "../../src/features/gameMaker/hooks/useHostSound";
import { BrowserRouter } from "react-router-dom";
import "../../src/index.css";
import Turbo from "../../src/features/gameMaker/race/Turbo";
import { AnswerPanel } from "../../src/pages/GamePlayer";
import { Round } from "../../src/pages/GameHost";
import { modeFields, scoreMode } from "../../src/features/gameMaker/utils/modes";
import { scoreRound, publicQuestion } from "../../src/features/gameMaker/utils/liveQuiz";

const url = new URLSearchParams(location.search);
const host = url.has("host");
const n = Math.max(1, Math.min(50, Math.trunc(Number(url.get("n"))) || 6));
const timestamp = (value) => ({ toMillis: () => value });
const questions = [
  {
    prompt: "What is lava called beneath Earth's surface?",
    options: ["Ash", "Magma", "Steam", "Granite"],
    correctIndex: 1,
    image: { url: "/turbo/volcano.webp", alt: "Volcano" },
  },
  {
    prompt: "Which two are igneous rocks?",
    options: ["Granite", "Sandstone", "Basalt", "Marble"],
    correctIndices: [0, 2],
    correctIndex: null,
  },
  { prompt: "A dormant volcano can erupt again.", options: ["True", "False"], correctIndex: 0 },
].map((q, i) => ({
  type: ["multiple_choice", "multi_select", "true_false"][i],
  durationSec: 30,
  points: 1000,
  image: null,
  ...q,
}));
const racers = Array.from({ length: n }, (_, i) => ({
  studentId: "local" + i,
  vehicleId: [0, 3, 1, 4, 2, 7][i] ?? i % 8,
  paintId: [0, 4, 5, 6, 7, 2][i] ?? i % 8,
  displayName: ["Maya", "Jo", "Alex", "Amy", "Sam", "Max"][i] ?? "Student " + (i + 1),
  state: "joined",
  joinedAt: timestamp(i),
}));

export function PracticeQuestion({ session: s, onLock, answer }) {
  const [selected, set] = useState([]);
  const multi = !!questions[s.qIndex].correctIndices;
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  function send(values) {
    onLock(s.qIndex);
    answer(values);
  }
  return (
    <AnswerPanel
      s={s}
      offset={0}
      duration={30000}
      left={Math.max(0, 30000 - now + s.questionStartedAt.toMillis())}
      saved={[]}
      choices={selected}
      choose={(i) =>
        multi ? set(selected.includes(i) ? selected.filter((v) => v !== i) : [...selected, i]) : send([i])
      }
      send={send}
    />
  );
}

export function Preview() {
  const [players, setPlayers] = useState(racers);
  const [answer, submit] = useState(null);
  const [now, tick] = useState(Date.now);
  const [s, set] = useState({
    ...modeFields("speed_race", 2, questions, url.has("lava") ? "volcano" : "island"),
    status: "active",
    phase: "lobby",
    settings: { soundEnabled: true },
    eligiblePlayerIds: players.map((p) => p.studentId),
    qIndex: -1,
    questionCount: 3,
    accuracy: [],
    standings: [],
  });
  const elapsed = now - (s.questionStartedAt?.toMillis() ?? now);
  const seconds = Math.max(0, Math.ceil((30000 - elapsed) / 1000));
  const sound = useHostSound(s, seconds, !host);
  const advance = useCallback(
    function advance(action, uid) {
      if (action === "abandon") {
        location.reload();
        return;
      }
      if (action === "sound") {
        set({ ...s, settings: { ...s.settings, soundEnabled: !s.settings.soundEnabled } });
        return;
      }
      if (action === "remove") {
        setPlayers(players.filter((p) => p.studentId !== uid));
        set({ ...s, eligiblePlayerIds: s.eligiblePlayerIds.filter((id) => id !== uid) });
        return;
      }
      if (action === "endEarly") {
        if (s.phase === "question") {
          advance("close");
          set((current) => ({ ...current, phase: "finished" }));
        } else advance("finish");
        return;
      }
      const at = Date.now();
      if (action === "countdown") set({ ...s, raceStartAt: timestamp(at) });
      if (action === "finish") set({ ...s, phase: "finished" });
      if (action === "leaders") set({ ...s, phase: "leaderboard" });
      if (action === "next") {
        submit(null);
        const qIndex = s.qIndex + 1;
        set({
          ...s,
          qIndex,
          phase: "question",
          result: null,
          acceptingAnswers: true,
          questionStartedAt: timestamp(at),
          activeQuestion: publicQuestion(questions[qIndex], qIndex, true),
        });
      }
      if (action === "close") {
        const q = questions[s.qIndex],
          keys = q.correctIndices ?? [q.correctIndex];
        const answers = players.flatMap(({ studentId }, i) => {
          if (!host && !i && !answer) return [];
          const human = !host && !i;
          return [
            {
              studentId,
              qIndex: s.qIndex,
              submittedAt: timestamp(
                human
                  ? answer.time
                  : s.questionStartedAt.toMillis() +
                      Math.min(Math.max(0, at - s.questionStartedAt.toMillis()), 1400 + ((i * 1379) % 8500)),
              ),
              selectedIndices: human
                ? answer.values
                : (i + s.qIndex) % 3
                  ? keys
                  : [(keys[0] + 1) % q.options.length],
            },
          ];
        });
        const patch = scoreMode(s, scoreRound({ ...s, closedAt: timestamp(at) }, q, answers));
        set({ ...s, ...patch, acceptingAnswers: false });
      }
    },
    [s, answer, players],
  );
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const delay = host
    ? s.phase === "question"
      ? 30000
      : null
    : s.phase === "lobby" && s.raceStartAt
      ? 3200
      : s.phase === "question"
        ? answer
          ? 1300
          : 30000
        : s.phase === "reveal"
          ? 3500
          : s.phase === "leaderboard"
            ? 2500
            : null;
  useEffect(() => {
    if (!delay) return;
    const action =
      s.phase === "question" ? "close" : s.phase === "reveal" ? "leaders" : s.qIndex === 2 ? "finish" : "next";
    const id = setTimeout(() => advance(action), delay);
    return () => clearTimeout(id);
  }, [s, delay, answer, advance]);
  return (
    <Turbo
      session={s}
      players={players}
      me={players[0]}
      host={host}
      uid={host ? undefined : players[0].studentId}
      Round={host ? Round : PracticeQuestion}
      roster={players}
      questions={questions}
      seconds={seconds}
      answered={players.length}
      run={advance}
      offset={0}
      {...sound}
      answer={(values) => submit({ values, time: Date.now() })}
      onRide={(vehicleId, paintId) => {
        setPlayers([{ ...players[0], vehicleId, paintId }, ...players.slice(1)]);
        advance("countdown");
      }}
    />
  );
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <FeedbackProvider>
      <Preview />
    </FeedbackProvider>
  </BrowserRouter>,
);
