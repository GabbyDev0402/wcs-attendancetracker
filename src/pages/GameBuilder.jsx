import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Copy, Eye, List, Settings2, Trash2, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { confirmDialog } from "../context/FeedbackContext";
import { newQuestion, useGameBuilder } from "../features/gameMaker/hooks/useGameBuilder";
import { getAssignedGameClasses } from "../features/gameMaker/utils/classIdentity";
import { GAME_LIMITS, DURATION_OPTIONS, POINTS_OPTIONS } from "../features/gameMaker/constants";
import QuestionEditor from "../features/gameMaker/components/QuestionEditor";
import QuestionNavigator from "../features/gameMaker/components/QuestionNavigator";
import QuestionPreview from "../features/gameMaker/components/QuestionPreview";
import { asRichQuestion } from "../features/gameMaker/utils/quizChoices";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900";
const button = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-500/10 disabled:opacity-40 dark:border-slate-700";
const input = "mt-1 block w-full min-w-0 rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal outline-brand-500 dark:border-slate-700 dark:bg-slate-950";

function BuilderDialog({ mode, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const position = mode === "Questions" ? "my-auto mr-auto w-80" : mode === "Settings" ? "mx-auto mt-auto w-full max-w-lg" : "m-auto w-full max-w-2xl";
  return <dialog ref={ref} aria-label={mode} onCancel={close} className={`${position} max-h-[92dvh] overflow-auto rounded-2xl bg-white p-5 text-slate-900 backdrop:bg-slate-950/65 dark:bg-slate-900 dark:text-white`}>
    <div className="mb-4 flex items-center justify-between">
      <h2 className="font-heading text-xl font-bold">{mode}</h2>
      <button className={button} onClick={close} aria-label="Close"><X className="size-4" /></button>
    </div>
    {children}
  </dialog>;
}

export default function GameBuilder() {
  const { user } = useAuth();
  const { gameId } = useParams();
  return <Builder key={`${user.id}:${gameId}`} user={user} gameId={gameId} />;
}

function Builder({ user, gameId }) {
  const { data, update, discard, save, errors, busy, saving, uploading, setUploading, loadError } = useGameBuilder(user.id, gameId);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState(null);
  const back = <Link className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 dark:text-brand-300" to="/teacher/game-maker"><ArrowLeft className="size-4" /> Game Library</Link>;
  if (loadError) return <div>{back}<p role="alert">{loadError}</p></div>;
  if (!data) return <p role="status">Opening quiz…</p>;
  const { quiz } = data;
  const { questions } = quiz;
  const selected = Math.min(index, Math.max(0, questions.length - 1));
  const question = questions[selected];
  const classes = getAssignedGameClasses(user.id, user.assignments);
  const subjects = [...new Set((user.assignments || []).map((a) => a.subject))];
  const close = () => setMode(null);
  function select(i) {
    setIndex(i);
    close();
  }
  function change(patch) {
    update({ questions: questions.map((q, i) => i === selected ? { ...q, ...patch } : q) });
  }
  function insert(duplicate = false) {
    const next = [...questions];
    const position = question ? selected + 1 : 0;
    next.splice(position, 0, duplicate ? { ...question, id: crypto.randomUUID() } : newQuestion());
    update({ questions: next });
    select(position);
  }
  function move(delta) {
    const next = [...questions];
    next.splice(selected, 1);
    next.splice(selected + delta, 0, question);
    update({ questions: next });
    setIndex(selected + delta);
  }
  function switchType(type) {
    const { correctIndices, ...rest } = question;
    const next = asRichQuestion(rest);
    if (type === "true_false" && (question.options.some(Boolean) || question.optionImages?.some(Boolean)) &&
      !window.confirm("Replace these options with True and False?")) return;
    if (type === "true_false") {
      next.options = ["True", "False"];
      next.optionImages = [null, null];
      next.correctIndex = null;
    } else {
      if (question.type === "true_false") next.options = ["<p>True</p>", "<p>False</p>"];
      if (type === "multi_select") {
        next.correctIndices = question.correctIndex === null ? [] : [question.correctIndex];
        next.correctIndex = null;
      } else if (correctIndices) next.correctIndex = correctIndices.length === 1 ? correctIndices[0] : null;
    }
    update({ questions: questions.map((q, i) => i === selected ? { ...next, type } : q) });
  }
  async function remove() {
    close();
    if (await confirmDialog({ title: "Delete question?", message: `Remove question ${selected + 1} from this quiz?`, confirmText: "Delete" })) {
      update({ questions: questions.filter((_, i) => i !== selected) });
      setIndex(Math.max(0, Math.min(selected, questions.length - 2)));
    }
  }
  const navigator = <QuestionNavigator {...{ questions, selected, select, move }} add={() => insert()} />;
  const settings = <div className="space-y-4 text-xs font-semibold">
    {question && <>
      <label className="block">Question type
        <select value={question.type} className={input} onChange={(e) => switchType(e.target.value)}>
          <option value="multiple_choice">Multiple choice</option><option value="multi_select">Multi-select</option><option value="true_false">True / False</option>
        </select>
      </label>
      <label className="block">Time limit
        <select value={question.durationSec} className={input} onChange={(e) => change({ durationSec: Number(e.target.value) })}>
          {DURATION_OPTIONS.map((value) => <option key={value} value={value}>{value} seconds</option>)}
        </select>
      </label>
      <label className="block">Points
        <select value={question.points} className={input} onChange={(e) => change({ points: Number(e.target.value) })}>
          {POINTS_OPTIONS.map((value) => <option key={value} value={value}>{value === 0 ? "No points" : value === 1000 ? "Standard · 1,000" : "Double · 2,000"}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={questions.length >= GAME_LIMITS.questions} onClick={() => insert(true)}><Copy className="size-4" />Duplicate</button>
        <button className={button + " text-red-500"} aria-label="Delete question" onClick={remove}><Trash2 className="size-4" /></button>
      </div>
    </>}
    <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h2 className="font-heading text-base font-bold">Quiz details</h2>
      <label className="block">Subject
        <input className={input} list="quiz-subjects" placeholder="Choose or type" maxLength={120} value={quiz.subject} onChange={(e) => update({ subject: e.target.value })} />
      </label>
      <datalist id="quiz-subjects">{subjects.map((subject) => <option key={subject} value={subject} />)}</datalist>
      {classes.length > 0 && <fieldset className="max-h-44 space-y-2 overflow-auto">
        <legend className="mb-2">Classes</legend>
        {classes.map(({ classTag, className, enabled }) => (
          <label key={classTag} className="flex items-start gap-2 text-sm font-normal">
            <input type="checkbox" className="mt-1 accent-brand-600" disabled={!enabled} checked={quiz.classTags.includes(classTag)}
              onChange={(e) => update({ classTags: e.target.checked ? [...quiz.classTags, classTag] : quiz.classTags.filter((tag) => tag !== classTag) })} />
            {className}
          </label>
        ))}
      </fieldset>}
    </div>
  </div>;
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4 text-slate-900 dark:text-slate-100 [&_button:enabled]:cursor-pointer">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span role="status">{saving ? "Saving…" : uploading ? "Uploading…" : data.recovered ? "Unsaved draft recovered" : data.dirty ? "Unsaved changes" : gameId ? (data.state === "ready" ? "Saved · Ready" : "Draft saved") : "New quiz"}</span>
          {data.dirty && <button className="underline" onClick={discard}>Discard changes</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className="min-w-0 flex-[1_1_260px] rounded-lg py-2 font-heading text-2xl font-bold outline-brand-500 placeholder:text-slate-400" aria-label="Quiz title" placeholder="Untitled quiz" maxLength={120} value={quiz.title} onChange={(e) => update({ title: e.target.value })} />
        <button className={button} disabled={!question} onClick={() => setMode("Student preview")}><Eye className="size-4" />Preview</button>
        <button className={button} onClick={() => save("draft")}>Save draft</button>
        <button className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700" onClick={() => save("ready")}>Save as ready</button>
      </div>
      {errors.length > 0 && <div role="alert" className="max-h-40 overflow-auto rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
        {errors.map((error) => <p key={error}>{error}</p>)}
        {gameId && <button className="mt-2 font-semibold underline" onClick={() => save("draft", true)}>Save as a separate draft</button>}
      </div>}
      <div className="flex justify-between gap-2 lg:hidden">
        <button className={button} onClick={() => setMode("Questions")}><List className="size-4" />Questions ({questions.length})</button>
        <button className={button} onClick={() => setMode("Settings")}><Settings2 className="size-4" />Settings</button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(180px,1fr)_minmax(0,2.5fr)_minmax(208px,1.1fr)]">
        <aside className={panel + " hidden lg:block"}>{navigator}</aside>
        <main className={panel + " sm:p-6"}>
          {question ? <QuestionEditor key={question.id} number={selected + 1} {...{ question, change, switchType, busy, uploading, setUploading }} />
            : <button className={button} onClick={() => insert()}>Add your first question</button>}
        </main>
        <aside className={panel + " hidden lg:block"}><h2 className="mb-4 font-heading font-bold">Settings</h2>{settings}</aside>
      </div>
      {mode && <BuilderDialog mode={mode} close={close}>
        {mode === "Questions" ? navigator : mode === "Settings" ? settings : <QuestionPreview questions={questions} start={selected} />}
      </BuilderDialog>}
    </fieldset>
  );
}
