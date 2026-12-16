import { cachedQuery } from "../utils/firestoreCache";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, FileSpreadsheet, Printer, BookOpen } from "lucide-react";
import RichTextDisplay from "../components/RichTextDisplay";
import { quizHtml } from "../features/gameMaker/utils/quizChoices";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase/config";
import { accuracy, loadReport, reportPage, reviewMistakes } from "../features/gameMaker/services/gameReportService";
import { modeName,teamTable } from "../features/gameMaker/utils/modes";
import { downloadReport } from "../features/gameMaker/utils/reportExport";

const base = "/teacher/game-maker/reports";
const card = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900";
const button = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-400/40 px-4 py-2.5 text-sm font-semibold enabled:cursor-pointer enabled:hover:bg-brand-500/10 disabled:opacity-50";
const percent = n => n == null ? "—" : n + "%";
const date = s => s.finishedAt.toDate().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const failure = err => err.code === "failed-precondition" ? "Check the gameSessions history index in Firebase." : err.message;

function History({ uid }) {
  const [page, setPage] = useState({ rows: [], next: null });
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    cachedQuery("game-history:" + uid, () => reportPage(db, uid), { ttlMs: 2 * 60 * 1000 }).then(data => { if (alive) setPage(data); })
      .catch(err => { if (alive) setError(failure(err)); })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [uid]);
  async function more() {
    setBusy(true);
    setError("");
    try {
      const data = await reportPage(db, uid, page.next);
      setPage({ ...data, rows: [...page.rows, ...data.rows] });
    } catch (err) { setError(failure(err)); }
    finally { setBusy(false); }
  }
  const classes = new Map(page.rows.map(s => [s.classTag, s.className]));
  const rows = page.rows.filter(s => !tag || s.classTag === tag);
  const recent = rows.slice(0, 8).reverse();
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-heading text-3xl font-bold">Game reports</h1>
      <select aria-label="Filter by class" className={button + " max-w-full dark:bg-slate-900"} value={tag} onChange={e => setTag(e.target.value)}>
        <option value="">All classes</option>
        {[...classes].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    {!!rows.length && <section className={card}>
      <h2 className="font-heading text-lg font-bold">{tag ? classes.get(tag) : "Recent games"} · Accuracy</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400">Last {recent.length} completed games, oldest first. Choose a bar to open its report.</p>
      <div className="mt-4 flex gap-2 overflow-x-auto">
        {recent.map(s => {
          const value = accuracy(s.accuracy);
          return <Link key={s.id} to={base + "/" + s.id} title={s.title + " · " + date(s)}
            className="flex min-w-16 max-w-36 flex-1 flex-col items-center gap-1 rounded-lg p-1 text-xs hover:bg-brand-500/10">
            <strong>{percent(value)}</strong>
            <div className="flex h-20 w-7 items-end overflow-hidden rounded-lg bg-slate-500/10">
              <div className="w-full rounded-lg bg-teal-500" style={{ height: value + "%" }} />
            </div>
            <span className="w-full truncate text-center">{s.title}</span>
            <span>{s.finishedAt.toDate().toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
          </Link>;
        })}
      </div>
    </section>}
    <div className="space-y-3">
      {rows.map(s => <Link key={s.id} to={base + "/" + s.id} className={card + " flex items-center gap-3 hover:border-brand-400"}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold">{s.title}</h2>
            {s.pendingSync && <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">Saved locally · Pending sync</span>}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">{s.className} · {date(s)}</p>
          <p className="text-xs">{modeName(s)} · {s.standings.length} players · {s.accuracy.length} of {s.questionCount} questions played</p>
        </div>
        <strong className="text-xl">{percent(accuracy(s.accuracy))}</strong><ChevronRight size={18} />
      </Link>)}
    </div>
    {error && <p role="alert">{error}</p>}
    {busy ? <p role="status">Loading reports…</p> : !rows.length && !error ? <p>Finish a live game to see its report here.</p> : null}
    {!busy && (page.next || error) && <button onClick={more} className={button}>{error ? "Retry" : "Load older games"}</button>}
  </>;
}

function printReport(node) {
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("Allow the print window to open, then choose Save as PDF.");
  const d = popup.document;
  d.title = "Game report";
  const style = d.createElement("style");
  style.textContent = "@page{margin:14mm}body{font:11pt system-ui;color:#172554}table{border-collapse:collapse;width:100%}td,th{padding:6px;text-align:left;border-bottom:1px solid #ddd}article,tr{break-inside:avoid}article{padding:8px 0;border-bottom:1px solid #ccc}h2{break-after:avoid}span{margin-right:10px}";
  d.head.append(style);
  d.body.append(node.cloneNode(true));
  popup.onafterprint = () => popup.close();
  popup.print();
}

function MistakeReview({ round, question, index, total, onChange }) {
  const renderText = value => question.richText && value
    ? <RichTextDisplay content={quizHtml(value)} className="[&_*]:!text-inherit" /> : value;
  return <section aria-label="Review mistakes" className={card + " space-y-4"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 aria-live="polite" className="font-heading text-lg font-bold">
        Review {index + 1} of {total} · Question {round.index + 1}
      </h2>
      {total > 1 && <div className="flex gap-2">
        <button className={button} disabled={!index} onClick={() => onChange(index - 1)}>Previous</button>
        <button className={button} disabled={index + 1 === total} onClick={() => onChange(index + 1)}>Next</button>
      </div>}
    </div>
    <div className="text-xl font-semibold">{renderText(question.prompt)}</div>
    {question.image && <img className="max-h-52 object-contain" src={question.image.url} alt={question.image.alt} />}
    <p className="text-sm">{round.wrong} wrong · {round.correctCount} correct · {round.eligibleCount - round.answeredCount} skipped</p>
    <ol className="space-y-2">
      {round.options.map((option, i) => {
        const image = question.optionImages?.[i];
        return <li key={i} className={"flex flex-wrap items-center gap-3 rounded-xl p-3 " +
          (option.correct ? "bg-teal-500/15" : "bg-slate-500/10")}>
          <strong>{String.fromCharCode(65 + i)}</strong>
          <div className="min-w-0 flex-1">
            {image && <img className="max-h-32 object-contain" src={image.url} alt={image.alt} />}
            {renderText(question.options[i])}
          </div>
          {option.correct && <strong className="text-teal-700 dark:text-teal-300">✓ Correct</strong>}
          {option.votes != null && <span className="text-sm">{option.votes} {option.votes === 1 ? "vote" : "votes"}</span>}
        </li>;
      })}
    </ol>
  </section>;
}

function Detail({ uid, id }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(null);
  const sheet = useRef(null);
  useEffect(() => {
    let alive = true;
    cachedQuery("game-report:" + uid + ":" + id, () => loadReport(db, uid, id), { ttlMs: 10 * 60 * 1000 }).then(data => { if (alive) setReport(data); })
      .catch(err => { if (alive) setError(failure(err)); });
    return () => { alive = false; };
  }, [uid, id]);
  async function act(task) {
    setError("");
    setBusy(true);
    try { await task(); } catch (err) { setError(failure(err)); }
    finally { setBusy(false); }
  }
  if (!report) return <p role="status">{error || "Loading game results…"}</p>;
  const { session: s, rounds, students, questions } = report;
  const missed = rounds.filter(a => a.wrong > 0).sort((a, b) => b.wrong - a.wrong);
  const review = reviewMistakes(report);
  const current = review[reviewIndex];
  const focus = students.filter(r => r.attempts && r.correctCount / r.attempts < 0.6);
  const legacy = students.some(r => !r.attempts);
  return <>
    <fieldset disabled={busy} className="flex flex-wrap gap-2">
      <button className={button} onClick={() => act(() => downloadReport(report))}><FileSpreadsheet size={16} />Excel</button>
      <button className={button} onClick={() => act(() => printReport(sheet.current))}><Printer size={16} />Print / PDF</button>
      <button disabled={!review.length} className={button + " bg-brand-600 text-white enabled:hover:bg-brand-700"}
        aria-expanded={!!current} onClick={() => setReviewIndex(current ? null : 0)}>
        <BookOpen size={16} />{current ? "Close review" : "Review mistakes · " + review.length}
      </button>
    </fieldset>
    {!questions.length ? <p>Original questions are unavailable. Only the saved summary remains.</p>
      : !missed.length ? <p>No incorrect submissions to review.</p>
      : review.length < missed.length && <p>Some missed questions are unavailable.</p>}
    {current && <MistakeReview round={current} question={questions[current.index]}
      index={reviewIndex} total={review.length} onChange={setReviewIndex} />}
    {error && <p role="alert">{error}</p>}
    <div ref={sheet} className="space-y-5">
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-2xl font-bold">{s.title} · {modeName(s)}</h1>
          {report.pendingSync && <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">Saved locally · Pending sync</span>}
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400">{s.className} · {date(s)}</p>
        <div className="my-4 flex flex-wrap gap-5 text-lg font-bold">
          <span className="text-teal-700 dark:text-teal-300">{percent(accuracy(rounds))} accuracy</span>
          <span>{students.length} players</span><span>{rounds.length} questions</span>
        </div>
        <p><strong>Most incorrect submissions · </strong>{missed.length ? missed.filter(a => a.wrong === missed[0].wrong).map(a => "Q" + (a.index + 1)).join(", ") + " (" + missed[0].wrong + " wrong)" : "None"}</p>
        <p className="mt-2"><strong>Check in below 60% · </strong>{focus.map(r => r.name).join(", ") || (legacy ? "Insufficient data" : "None")}</p>
      </div>
      {s.teamState&&<section className={card}><h2 className="text-xl font-bold">Team results</h2>
        {teamTable(s).map(t=><article key={t.name} className="my-3">
          <strong>#{t.rank} {t.name} · {t.score} pts · {Math.round(t.accuracy*100)}% correct</strong>
          <p>{t.members.map(m=>students.find(r=>r.studentId===m.studentId)?.name).join(", ")} · Top contributor listed first</p>
        </article>)}</section>}
      <section className={card}>
        <h2 className="font-heading text-xl font-bold">Student results</h2>
        <p className="my-2 text-sm">Accuracy includes skipped questions and excludes rounds before joining. Average time uses submitted answers only. A dash means no data.</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums [&_td]:p-2 [&_th]:p-2">
          <thead><tr>{["Rank", "Student", "Points", "Correct / eligible", "Answered", "Accuracy", "Avg time"].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{students.map(r => <tr className="border-t border-slate-400/25" key={r.studentId}>
            <td>{r.rank}</td><td className="font-semibold">{r.name}{r.distance!=null&&" · "+Math.round(100*r.distance)+"% track"}</td><td>{r.score}</td>
            <td>{r.correctCount} / {r.attempts ?? "—"}</td><td>{r.responses ?? "—"}</td><td>{percent(r.percent)}</td>
            <td>{r.seconds == null ? "—" : r.seconds + "s"}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <section className={card}>
        <h2 className="font-heading text-xl font-bold">Question breakdown</h2>
        {rounds.map(r => <article key={r.index} className="space-y-2 border-b border-slate-400/25 py-4 last:border-0">
          <h3 className="font-semibold">Q{r.index + 1} · {r.prompt}</h3>
          <p className="text-sm">{percent(r.percent)} correct · {r.correctCount} right · {r.wrong} wrong · {r.eligibleCount - r.answeredCount} skipped</p>
          {r.options.map((o, i) => <div key={i} className={`flex justify-between gap-3 rounded-lg px-3 py-2 text-sm ${o.correct ? "bg-teal-500/15" : "bg-slate-500/10"}`}>
            <span>{"ABCD"[i]}. {o.label}{o.correct && " ✓ Correct"}</span><span>{o.votes ?? "—"}</span>
          </div>)}
        </article>)}
      </section>
    </div>
  </>;
}

export default function GameReports() {
  const { user } = useAuth();
  const { sessionId } = useParams();
  return <section className="mx-auto max-w-5xl space-y-5 wrap-anywhere text-slate-900 dark:text-white">
    <Link className="inline-flex items-center gap-2 text-sm font-semibold" to={sessionId ? base : "/teacher/game-maker"}>
      <ArrowLeft size={16} />{sessionId ? "All reports" : "Game Library"}
    </Link>
    {sessionId ? <Detail key={user.id + sessionId} uid={user.id} id={sessionId} /> : <History key={user.id} uid={user.id} />}
  </section>;
}
