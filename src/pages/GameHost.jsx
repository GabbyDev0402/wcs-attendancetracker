import "../features/gameMaker/components/classic.css";
import { balance,joinOrder } from "../features/gameMaker/utils/modes";
import { lazy, Suspense } from "react";
const Turbo=lazy(()=>import("../features/gameMaker/race/Turbo"));
const Arcade=lazy(()=>import("../features/gameMaker/components/Arcade"));
import { useState,useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, Radio, Trophy, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { confirmDialog } from "../context/FeedbackContext";
import RichTextDisplay from "../components/RichTextDisplay";
import { quizHtml } from "../features/gameMaker/utils/quizChoices";
import { useHostSession } from "../features/gameMaker/hooks/useHostSession";

const panel = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900";
const primary = "rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-brand-700 disabled:opacity-50";
const back = <Link className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 dark:text-brand-300" to="/teacher/game-maker"><ArrowLeft size={16} />Game Library</Link>;

function text(value, rich) {
  return rich ? <RichTextDisplay content={quizHtml(value)} className="[&_*]:!text-inherit" /> : value;
}

export function Round({ q, result, seconds, answered, eligible, names,children }) {
  const keys = result?.correctIndices ?? [result?.correctIndex];
  return <div className={panel + " cc-round space-y-5 motion-safe:animate-[host-entry_300ms_ease-out]"}>
    <div className="flex items-center justify-between gap-2 font-semibold">
      <span>{result ? `${result.correctCount} of ${eligible} correct` : `${answered} of ${eligible} answered`}</span>
      <span>{q.points} pts</span>
      {!result && <span role="timer" data-urgent={seconds<=5} className={`font-heading text-3xl tabular-nums ${seconds <= 5 ? "text-rose-600 dark:text-rose-300" : "text-brand-700 dark:text-brand-300"}`}>{seconds}s</span>}
    </div>
    {!result && <div className="h-2 overflow-hidden rounded-full bg-slate-500/20">
      <div className="h-full bg-brand-500 transition-all" style={{ width: seconds / q.durationSec * 100 + "%" }} />
    </div>}
    <div className="host-prompt text-center font-heading text-2xl font-bold sm:text-3xl">{text(q.prompt, q.richText)}</div>
    {q.type === "multi_select" && <p className="text-center font-medium">Select all that apply</p>}
    {q.image && <img className="mx-auto max-h-52 object-contain" src={q.image.url} alt={q.image.alt} />}
    {children}
    <div className="grid gap-3 sm:grid-cols-2">
      {q.options.map((value, i) => {
        const correct = keys.includes(i);
        const image = q.optionImages?.[i];
        return <div key={i} className={`space-y-3 rounded-xl p-4 text-white ${result
          ? correct ? "bg-emerald-700" : "bg-slate-700"
          : ["bg-rose-700", "bg-blue-700", "bg-amber-700", "bg-emerald-700"][i]}`}>
          <div className="flex items-center gap-3 text-xl font-bold">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-black/20">{"ABCD"[i]}</span>
            <div className="host-choice min-w-0">{text(value, q.richText)}</div>
            {correct && <Check aria-label="Correct" className="ml-auto shrink-0" />}
          </div>
          {image && <img className="mx-auto max-h-32 object-contain" src={image.url} alt={image.alt} />}
          {result && <div className="flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/20"><div className="h-full bg-white" style={{ width: result.distribution[i] / eligible * 100 + "%" }} /></div>
            <span>{result.distribution[i]} {result.distribution[i] === 1 ? "vote" : "votes"}</span>
          </div>}
        </div>;
      })}
    </div>
    {result && <p className="text-sm">Answered · {result.answeredIds.map(id => names.get(id) || "Student").join(", ") || "No responses"}</p>}
  </div>;
}

function Standings({ session, names, players }) {
  const final = session.phase === "finished";
  const rows = session.standings;
  const row = r => <li key={r.studentId} className="flex items-center gap-3 rounded-xl bg-slate-500/10 p-3 motion-safe:animate-[host-entry_300ms_ease-out_both]"
    style={{ animationDelay: Math.max(0, 5 - r.rank) * 80 + "ms" }}>
    <span className="font-bold">#{r.rank}</span><span className="flex-1">{names.get(r.studentId) || "Student"}</span>
    {r.streak > 1 && <span>🔥 {r.streak}</span>}
    {!final && r.lastPoints > 0 && <span className="text-emerald-600 dark:text-emerald-300">+{r.lastPoints}</span>}
    <strong>{r.score.toLocaleString()}</strong>
  </li>;
  return <div className={panel + " space-y-4"}>
    <h2 className="flex items-center gap-2 font-heading text-2xl font-bold"><Trophy className="text-amber-500" />{final ? "Final podium" : "Leaderboard"}</h2>
    {final && <div className="classic-podium flex items-end justify-center gap-2 text-center">
      {[1, 0, 2].map(i => rows[i] && <div key={i} data-medal={i+1} className={`flex w-1/3 flex-col justify-center rounded-t-xl p-3 ${["min-h-44 bg-amber-400/25", "min-h-36 bg-slate-400/20", "min-h-28 bg-orange-500/20"][i]}`}>
        <strong className="text-2xl">#{i + 1}</strong>{!session.mode&&players.find(p=>p.studentId===rows[i].studentId)?.avatarUrl&&<img alt="" className="mx-auto size-11 rounded-full object-cover" src={players.find(p=>p.studentId===rows[i].studentId).avatarUrl}/>}{names.get(rows[i].studentId) || "Student"}<strong>{rows[i].score} pts</strong>
      </div>)}
    </div>}
    <ol className="space-y-2">{rows.slice(0, 5).map(row)}</ol>
    {rows.length > 5 && <details><summary className="cursor-pointer py-2">All standings ({rows.length})</summary><ol className="space-y-2">{rows.slice(5).map(row)}</ol></details>}
    {final && <><h3 className="font-semibold">Accuracy by question</h3>
      {session.accuracy.map(a => <div key={a.index} className="flex flex-wrap justify-between gap-2 text-sm">
        <span>Question {a.index + 1}</span><span>{a.correctCount}/{a.eligibleCount} correct · {a.answeredCount} answered · {Math.round(a.correctCount / a.eligibleCount * 100)}%</span>
      </div>)}</>}
  </div>;
}

export function HostScreen({ session: s, questions, roster, players, seconds, answered, expired, offline, busy, run, error, fatal, muted, toggleMute, music, toggleMusic, volume, setVolume }) {
  const [timer,setTimer]=useState(0);
  const [filter, setFilter] = useState("All");
  useEffect(()=>{
    if(!timer)return;
    const timeout=setTimeout(()=>{
      setTimer(timer-1);
      if(timer===1&&s?.phase==="lobby"&&!offline)run("next");
    },1000);
    return ()=>clearTimeout(timeout);
  },[timer,s?.phase,offline,run]);
  if (fatal) return <div>{back}<p role="alert">{fatal}</p><button onClick={() => window.location.reload()}>Reload</button></div>;
  if (!s) return <div>{back}<p role="status">Connecting to the live game…</p></div>;
  const active = s.status === "active" && !expired;
  const states = new Map(players.map(p => [p.studentId, p.state]));
  const names = new Map([...players, ...roster].map(p => [p.studentId, p.displayName]));
  const joined = roster.filter(p => states.get(p.studentId) === "joined");
  const final = s.qIndex === s.questionCount - 1;
  const waiting = roster.filter(p => !states.has(p.studentId));
  const visible = filter === "Waiting" ? waiting : filter === "Joined" ? joined : roster;
  const [action, label] = {
    lobby: ["next", "Start game"],
    question: s.acceptingAnswers ? ["close", "End question early"] : ["score", "Score answers"],
    reveal: ["leaders", "Show leaderboard"],
    leaderboard: final ? ["finish", "Finish game"] : ["next", "Next question"],
    finished: [],
  }[s.phase];
  async function confirm(action, title, message, studentId) {
    if (await confirmDialog({ title, message, confirmText: title })) run(action, studentId);
  }
  const arena=s.teamState&&<Suspense fallback={<p>Loading arena…</p>}><Arcade key={s.phase} s={s} players={players.filter(p=>p.state==="joined")} run={run}/></Suspense>;
  const ids=s.teamState&&s.phase==="lobby"?joinOrder(players):[];
  const lineup=ids.length?balance(s,ids):{};
  const emptyTeam=s.teamState&&s.phase==="lobby"&&new Set(ids.map(id=>lineup[id])).size<s.modeSettings.count;
  return <section className={"mx-auto wrap-anywhere rounded-2xl p-3 "+(s.teamState?"cc-host max-w-[1600px] space-y-2 bg-slate-950 text-white":"classic-quiz max-w-5xl space-y-5 bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-white")}>
    <div className="flex flex-wrap items-center justify-between gap-3">{back}
      {document.fullscreenEnabled&&<button onClick={()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()}>Toggle fullscreen</button>}
      {active && <div className="flex flex-wrap items-center gap-3 text-sm">
        <button className="rounded-lg border border-slate-500/40 px-3 py-2 aria-pressed:bg-brand-500/15" onClick={toggleMusic}
          aria-pressed={music}>{music ? "♫ Music on" : "♫ Play music"}</button>
        {music && <input aria-label="Music volume" type="range" className="w-24 accent-brand-500" value={volume}
          onChange={e => setVolume(Number(e.target.value))} />}
        {(music || s.settings.soundEnabled || muted) && <button onClick={toggleMute}
          aria-pressed={muted}>{muted ? "Unmute" : "Mute all"}</button>}
      </div>}
      {active && <button disabled={busy || offline} className="text-sm font-semibold text-red-600 dark:text-red-300"
        onClick={() => s.phase === "lobby"
          ? confirm("abandon", "Cancel lobby", "No questions have started. Close the lobby without a report?")
          : confirm("endEarly", "End session", "Stop accepting answers, save results through this question and show the final podium? Unplayed questions won’t count.")}>
        {s.phase === "lobby" ? "Cancel lobby" : "End session"}</button>}
    </div>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="font-heading text-2xl font-bold">{s.title}</h1><p>{s.className} · {s.questionCount} {s.questionCount === 1 ? "question" : "questions"}</p></div>
      <span className="flex items-center gap-2 rounded-full bg-brand-500/15 px-4 py-2 text-sm font-semibold capitalize">
        <Radio size={16} />{expired ? "Expired" : active ? s.phase : s.status}{active && s.qIndex >= 0 && ` · ${s.qIndex + 1}/${s.questionCount}`}</span>
    </header>
    {s.status === "finished" && <Link className="inline-block font-bold text-brand-700 dark:text-brand-300" to={`/teacher/game-maker/reports/${s.id}`}>View game report →</Link>}
    {offline && <p role="status">Reconnecting… Controls will return when connected.</p>}
    {error && <div role="alert" className="rounded-xl bg-amber-500/15 p-3">{error} <button className="underline" onClick={() => window.location.reload()}>Reload</button></div>}
    {expired || s.status === "abandoned" ? <p>This session has ended.</p> :
      <fieldset disabled={busy || offline || !!timer} className="min-w-0 space-y-5 [&_button:enabled]:cursor-pointer">
        {!["question","reveal"].includes(s.phase)&&arena}
        {timer>0&&<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-indigo-950/90 text-9xl font-black text-white">{timer}</div>}
        {s.phase === "lobby" && <div className={panel + " space-y-5 motion-safe:animate-[host-entry_300ms_ease-out]"}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 aria-live="polite" className="flex items-center gap-2 font-heading text-xl font-bold"><Users />{joined.length} of {roster.length} joined</h2>
            <button aria-pressed={s.settings.soundEnabled} onClick={() => run("sound")} className="rounded-lg border border-slate-500/40 px-3 py-2 text-sm">Sound effects {s.settings.soundEnabled ? "on" : "off"}</button>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-500/20">
            <div className="h-full rounded-full bg-teal-500 motion-safe:transition-all" style={{ width: joined.length / Math.max(1, roster.length) * 100 + "%" }} />
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">{joined.length === roster.length && joined.length ? "Everyone is here." : joined.length ? "Start when your class is ready." : "Waiting for enrolled students to join."} Lobby expires at {s.expiresAt.toDate().toLocaleTimeString()}.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter students">
            {[["All", roster.length], ["Waiting", waiting.length], ["Joined", joined.length]].map(([name, count]) =>
              <button key={name} onClick={() => setFilter(name)} aria-pressed={filter === name}
                className="rounded-full bg-slate-500/10 px-4 py-2 text-sm font-semibold aria-pressed:bg-brand-600 aria-pressed:text-white">
                {name} · {count}
              </button>)}
          </div>
          {!visible.length && <p className="text-sm">{filter === "Waiting" ? "Nobody is waiting." : filter === "Joined" ? "No students have joined yet." : "No enrolled students found."}</p>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {visible.map(p => {
              const state = states.get(p.studentId);
              return <li key={p.studentId} className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 ${state === "joined" ? "border-teal-500/50 bg-teal-500/10" : "border-transparent bg-slate-500/10"}`}>
                {p.avatarUrl ? <img className="size-9 rounded-full object-cover" alt="" src={p.avatarUrl} /> :
                  <span aria-hidden className="grid size-9 place-items-center rounded-full bg-brand-500/15 font-semibold text-brand-700 dark:text-brand-200">{p.displayName[0]}</span>}
                <span className="flex-1 font-semibold">{p.displayName}</span>
                {state === "joined" ? <><span className="text-sm text-emerald-600 dark:text-emerald-300">Joined</span>
                  <button aria-label={`Remove ${p.displayName}`} className="rounded-lg p-2 text-xs underline hover:text-red-500" onClick={() => confirm("remove", "Remove player", `Remove ${p.displayName} for the rest of this game?`, p.studentId)}>Remove</button></>
                  : <span className="text-sm opacity-70">{state === "removed" ? "Removed" : "Waiting"}</span>}
              </li>;
            })}
          </ul>
        </div>}
        {["question", "reveal"].includes(s.phase) && questions[s.qIndex] && <Round key={s.phase} q={questions[s.qIndex]} result={s.result}
          seconds={seconds} answered={answered} eligible={s.eligiblePlayerIds.length} names={names}>{arena}</Round>}
        {["leaderboard", "finished"].includes(s.phase) && (s.teamState ? <details><summary>Individual results</summary><Standings session={s} names={names} players={players}/></details> : <Standings session={s} names={names} players={players}/>) }
        <div className={(s.teamState&&["question","reveal"].includes(s.phase)?"":"sticky bottom-3 ")+"flex justify-end"}>{active ? <button className={primary} disabled={emptyTeam || !questions.length || (s.phase === "lobby" && joined.length < (s.modeSettings?.count || 1))}
          onClick={() => {
            if(s.mode&&s.phase==="lobby")setTimer(3);
            else run(action);
          }}>{busy ? "Updating…" : label}</button> : <Link to="/teacher/game-maker" className={primary}>Return to Game Maker</Link>}</div>
      </fieldset>}
  </section>;
}

function Console({ id, uid }) {
  const state = useHostSession(id, uid);
  if(state.session?.mode==="speed_race"&&!state.fatal&&!state.expired&&state.session.status!=="abandoned")
    return <Suspense fallback={<p>Opening Turbo Trails…</p>}><Turbo id={id} {...state} host Round={Round}/></Suspense>;
  return <HostScreen {...state} />;
}

export default function GameHost() {
  const { sessionId } = useParams();
  const { user } = useAuth();
  return <Console key={sessionId + user.id} id={sessionId} uid={user.id} />;
}
