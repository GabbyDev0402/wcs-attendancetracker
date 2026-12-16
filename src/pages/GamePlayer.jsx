import { lazy, Suspense } from "react";
const Turbo=lazy(()=>import("../features/gameMaker/race/Turbo"));
const BattleStudent=lazy(()=>import("../features/gameMaker/components/Arcade").then(m=>({default:m.BattleStudent})));
import "../features/gameMaker/components/classic.css";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, Circle, Diamond, Lock, Square, Triangle, Trophy } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { rtdb } from "../firebase/config";
import RichTextDisplay from "../components/RichTextDisplay";
import { usePlayerSession } from "../features/gameMaker/hooks/usePlayerSession";
import { getSavedAnswer, submitAnswer } from "../features/gameMaker/services/gamePlayerService";
import { remainingMs } from "../features/gameMaker/utils/sessionTiming";
import { quizHtml } from "../features/gameMaker/utils/quizChoices";

const colors = ["bg-rose-700", "bg-blue-700", "bg-amber-700", "bg-emerald-700"];
const shapes = [Triangle, Diamond, Circle, Square];
const button = "inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 font-bold text-indigo-950 enabled:cursor-pointer disabled:opacity-50";

function content(value, rich) {
  return rich ? (
    <RichTextDisplay
      content={quizHtml(value)}
      className="!text-white !text-[length:inherit] !leading-snug [&_*]:!text-inherit [&_*]:!text-[length:inherit] [&_*]:!leading-snug [&>p]:my-1.5 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0"
    />
  ) : value;
}

function Avatar({ player }) {
  return player.avatarUrl
    ? <img alt="" className="size-11 shrink-0 rounded-full object-cover" src={player.avatarUrl} />
    : <span className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo-500 font-bold">{player.displayName[0]}</span>;
}

function Lobby({ me, players }) {
  return <section className="space-y-6 text-center motion-safe:animate-[host-entry_300ms_ease-out]">
    <div className="inline-flex items-center gap-3 rounded-full bg-white/10 p-2 pr-5"><Avatar player={me} />{me.displayName}</div>
    <h2 className="font-heading text-4xl font-bold">You’re in!</h2>
    <p className="text-indigo-200">Your teacher will start the game. Keep this page open.</p>
    <p role="status" className="font-bold">{players.length || 1} joined</p>
    <ul className="flex flex-wrap justify-center gap-3">
      {players.filter(player => player.studentId !== me.studentId).map(player => <li key={player.studentId} className="flex max-w-full items-center gap-2 rounded-2xl bg-white/10 p-3 text-sm">
        <Avatar player={player} />{player.displayName}
      </li>)}
    </ul>
  </section>;
}

function Tile({ q, i, selected, dimmed = false, ...props }) {
  const Shape = shapes[i];
  const image = q.optionImages?.[i];
  return <button {...props} aria-pressed={selected}
    className={`${colors[i]} quiz-tile relative flex min-h-24 w-full flex-col items-start gap-2.5 rounded-2xl p-3.5 text-left text-lg font-bold leading-snug text-white shadow-md transition-all enabled:cursor-pointer enabled:hover:brightness-110 enabled:active:scale-95 focus-visible:outline-4 focus-visible:outline-cyan-300 sm:min-h-32 sm:flex-row sm:items-center sm:gap-3.5 sm:p-4 sm:text-xl ${selected ? "ring-4 ring-white" : dimmed ? "opacity-55" : ""}`}>
    <span className="flex shrink-0 items-center gap-2 rounded-xl bg-black/20 px-2.5 py-1.5 text-sm font-extrabold sm:flex-col sm:gap-1 sm:px-3 sm:py-2"><Shape aria-hidden size={20} fill="currentColor" />{"ABCD"[i]}</span>
    <div className="min-w-0 w-full space-y-2 sm:flex-1">
      {image && <img src={image.url} alt={image.alt} className="mx-auto max-h-36 rounded-lg object-contain" />}
      {content(q.options[i], q.richText)}
    </div>
    {selected && <Check aria-label="Selected" className="absolute top-3 right-3 shrink-0 sm:static" />}
  </button>;
}

function AnswerRound({ id, uid, session: s, offset, offline, onLock, isFreshRound = false }) {
  const q = s.activeQuestion;
  const [now, setNow] = useState(Date.now);
  const [saved, setSaved] = useState(null);
  const [choices, setChoices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const multi = q.type === "multi_select";
  const eligible = s.eligiblePlayerIds.includes(uid);
  const duration = q.durationSec * 1000;
  const deadline = s.questionStartedAt.toMillis() + duration;
  const left = remainingMs(s.questionStartedAt.toMillis(), q.durationSec, now, offset);
  const closed = !s.acceptingAnswers || (offset !== null && left <= 0);
  const locked = !!saved?.length;
  useEffect(()=>{onLock?.(locked?s.qIndex:-1)},[onLock,locked,s.qIndex]);
  const disabled = !eligible || closed || locked || busy || offline || offset === null || saved === null;

  useEffect(() => {
    if (!eligible) return;
    if (isFreshRound) {
      setSaved([]);
      return;
    }
    let alive = true;
    getSavedAnswer(rtdb, id, s.qIndex, uid)
      .then((res) => {
        if (alive) setSaved(res);
      })
      .catch(() => {
        if (alive) setError("Couldn’t check your answer. Refresh to reconnect.");
      });
    return () => { alive = false; };
  }, [id, uid, s.qIndex, eligible, isFreshRound]);

  useEffect(() => {
    if (closed) return;
    const timer = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(timer);
  }, [closed]);

  async function send(values) {
    if (disabled || sending.current || Date.now() + offset >= deadline) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      setSaved(await submitAnswer(rtdb, id, uid, s, values));
    } catch (err) {
      const code = String(err?.code || err?.message || "");
      setError(
        code.includes("PERMISSION_DENIED") || err.code === "permission-denied"
          ? "Answer wasn’t accepted. The round may have closed."
          : "Couldn’t send. Check your connection and try again.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function choose(i) {
    const next = multi ? choices.includes(i) ? choices.filter(v => v !== i) : [...choices, i] : [i];
    setChoices(next);
    if (!multi) send(next);
  }
  if (!eligible) return <p className="text-center text-xl">You’re in! Join the next round when your teacher advances.</p>;
  return <AnswerPanel {...{s, offset, closed, left, duration, locked, busy, saved, choices, disabled, choose, error, send}}/>;
}

export function AnswerPanel({s, offset, closed, left, duration, locked, busy, saved, choices, disabled, choose, error, send}){
  const q=s.activeQuestion;
  const multi=q.type==="multi_select";
  const activeChoices = locked ? saved : choices;
  return <section className="space-y-5 text-center">
    <div className="flex items-center justify-between gap-3 font-semibold">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-white/10 px-3 py-1 text-sm text-indigo-100">Question {s.qIndex + 1} of {s.questionCount}</span>
        <span className="rounded-full bg-white/10 px-3 py-1 text-sm text-indigo-100">{q.points} pts</span>
      </div>
      <span role="timer" className="text-2xl tabular-nums" data-urgent={left<=5000}>{offset === null ? "…" : closed ? 0 : Math.ceil(left / 1000)}s</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-white/15"><div className={`h-full transition-all ${left <= 5000 ? "bg-rose-400" : "bg-teal-300"}`} style={{ width: closed ? 0 : left / duration * 100 + "%" }} /></div>
    <div className="rounded-2xl border border-white/15 bg-slate-900/75 px-5 py-6 shadow-xl sm:px-8 sm:py-7">
      <div className="font-heading text-2xl font-bold leading-snug text-white sm:text-3xl md:text-4xl">
        {q.prompt === null ? "Look at your teacher’s screen" : content(q.prompt, q.richText)}
      </div>
      {q.image && <img className="mx-auto mt-4 max-h-56 rounded-xl object-contain sm:max-h-64" alt={q.image.alt} src={q.image.url} />}
    </div>
    <p role="status" className="font-semibold text-teal-200">
      {locked ? <>{!s.mode&&<Check aria-hidden className="classic-check"/>}Answer locked in</> : busy ? "Submitting…" : closed ? "Time’s up. Waiting for results…" :
        saved === null || offset === null ? "Connecting…" : multi ? "Select all that apply, then submit." : "Tap once to submit your answer."}
    </p>
    <div className={`grid gap-4 sm:grid-cols-2 ${q.options.every(v => v.replace(/<[^>]+>/g, "").length <= 16) ? "min-[360px]:grid-cols-2" : ""}`}>
      {q.options.map((_, i) => {
        const isSelected = activeChoices.includes(i);
        return <Tile key={i} q={q} i={i} disabled={disabled} selected={isSelected} dimmed={locked && !isSelected} onClick={() => choose(i)} />;
      })}
    </div>
    {error && !locked && <p role="alert" className="text-amber-200">{error}</p>}
    {multi && !locked && !closed && <button className={button + " sticky bottom-3 shadow-lg disabled:static"} disabled={disabled || !choices.length} onClick={() => send(choices)}>
      <Lock size={16} />Submit answers ({choices.length})
    </button>}
  </section>;
}

function Results({ session: s, uid, players }) {
  const row = s.standings.find(r => r.studentId === uid);
  const above = row && s.standings[row.rank - 2];
  const final = s.phase === "finished";
  const reveal = s.phase === "reveal";
  const result = s.result;
  const participated = s.eligiblePlayerIds.includes(uid);
  const correct = result.correctIds.includes(uid);
  const keys = result.correctIndices ?? [result.correctIndex];
  const message = !participated ? "You joined after this round started" : correct ? "Correct!" :
    result.answeredIds.includes(uid) ? "Not quite" : "No answer submitted";
  return <section className="space-y-6 text-center motion-safe:animate-[host-entry_300ms_ease-out]">
    <Trophy className="mx-auto size-14 text-amber-300" />
    <h2 aria-live="polite" className="font-heading text-3xl font-bold sm:text-5xl">{reveal ? message : s.teamState ? "Personal results" : final ? "Final podium" : "Standings"}</h2>
    {reveal && participated && <>
      <p className="text-2xl font-bold text-teal-200">+{row?.lastPoints ?? 0} pts {row?.streak > 1 && ` · 🔥 ${row.streak} streak`}</p>
      <p>{keys.length > 1 ? "Correct answers" : "Correct answer"}</p>
      <div className="mx-auto grid max-w-xl gap-4">
        {keys.map(i => <Tile key={i} q={s.activeQuestion} i={i} disabled selected />)}
      </div>
    </>}
    {final && !s.teamState && <div className="classic-podium flex items-end justify-center gap-2">
      {[1, 0, 2].map(i => {
        const r = s.standings[i];
        if (!r) return null;
        const p = players.find(player => player.studentId === r.studentId);
        return <div key={i} data-medal={i+1} className={`flex w-1/3 flex-col items-center justify-center gap-2 rounded-t-xl p-3 motion-safe:animate-[host-entry_400ms_ease-out] ${["min-h-52 bg-amber-400/25", "min-h-44 bg-white/15", "min-h-36 bg-orange-400/25"][i]}`}>
          <strong className="text-2xl">#{r.rank}</strong>{p && <Avatar player={p} />}
          <span className="max-w-full">{r.studentId === uid ? "You" : p?.displayName || "Player"}</span><strong>{r.score} pts</strong>
        </div>;
      })}
    </div>}
    {row ? <div className="space-y-2 rounded-2xl bg-white/10 p-5">
      <p className="text-xl font-bold">Rank #{row.rank} · {row.score.toLocaleString()} pts</p>
      {above ? <p>{above.score - row.score} points behind #{above.rank}</p> : <p>You’re in first place!</p>}
      {final && <p>{row.correctCount} of {row.attempts ?? s.accuracy.length} correct</p>}
    </div> : <p>{final ? "You didn’t play a round." : "Your rank will appear after your first round."}</p>}
    {final && <Link to="/student" className={button}>Back to dashboard</Link>}
  </section>;
}

function Player({id,uid}) {
  const state=usePlayerSession(id,uid);
  return <PlayerScreen id={id} uid={uid} state={state}/>;
}

export function PlayerScreen({id,uid,state,Round=AnswerRound}) {
  const { session, me, players, offline, failure } = state;
  const seenPhaseRef = useRef({ initialized: false, lastQIndex: -1, freshQIndex: -1 });
  useEffect(() => {
    if (!session) return;
    const cur = session.qIndex ?? -1;
    if (!seenPhaseRef.current.initialized) {
      seenPhaseRef.current = {
        initialized: true,
        lastQIndex: cur,
        freshQIndex: session.phase === "lobby" ? -1 : -999
      };
      return;
    }
    if (cur !== seenPhaseRef.current.lastQIndex) {
      if (cur > seenPhaseRef.current.lastQIndex) {
        seenPhaseRef.current.freshQIndex = cur;
      }
      seenPhaseRef.current.lastQIndex = cur;
    }
  }, [session]);
  const isFreshRound = Boolean(session && seenPhaseRef.current.freshQIndex === session.qIndex);
  const roundState = { ...state, isFreshRound };
  if(session?.mode==="speed_race"&&!failure)
    return <Suspense fallback={<p>Opening Turbo Trails…</p>}><Turbo id={id} uid={uid} {...roundState} Round={AnswerRound}/></Suspense>;
  return <main className="min-h-dvh bg-linear-to-b from-indigo-950 to-slate-950 px-4 py-5 text-white sm:p-8" data-battle={!!session?.teamState}>
    <div className={"mx-auto wrap-anywhere "+(session?.teamState?"max-w-[1600px] space-y-3":"max-w-3xl space-y-7 classic-quiz")}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-4">
        <Link to="/student" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-200"><ArrowLeft size={16} />Dashboard</Link>
        {session && !failure && <div className="text-right"><h1 className="font-heading text-xl font-bold">{session.title}</h1><p className="text-sm text-indigo-200">{session.className}</p></div>}
      </header>
      {failure ? <div className="space-y-4 text-center"><p role="alert">{failure}</p><button className={button} onClick={() => window.location.reload()}>Retry</button></div>
        : !session ? <p role="status">Joining your game…</p> : <>
          {offline && <p role="status" className="text-center text-amber-200">Reconnecting…</p>}
          {session.teamState?<Suspense fallback={<p>Opening Castle Clash…</p>}><BattleStudent id={id} uid={uid} {...roundState} Round={Round} Results={Results}/></Suspense>:session.phase === "lobby" ? <Lobby me={me} players={players} />
            : session.phase === "question" ? <Round key={session.qIndex} id={id} uid={uid} {...roundState} />
            : <Results key={session.phase} session={session} uid={uid} players={players} />}
        </>}
    </div>
  </main>;
}

export default function GamePlayer() {
  const { sessionId } = useParams();
  const { user } = useAuth();
  return <Player key={sessionId + user.id} id={sessionId} uid={user.id} />;
}
