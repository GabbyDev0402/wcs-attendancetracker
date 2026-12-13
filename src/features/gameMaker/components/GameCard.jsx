import { Copy, Ellipsis, Gamepad2, Pencil, Play, Trash2 } from "lucide-react";
import { useRef } from "react";
import { Link } from "react-router-dom";

export default function GameCard({ game, classNames, busy, onAction }) {
  const menu = useRef(null);
  const ready = game.state === "ready";
  const date = game.updatedAt?.toDate?.();
  const act = (action) => {
    menu.current.open = false;
    onAction(game, action);
  };
  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2">
        <Gamepad2 className="size-5 text-brand-600 dark:text-brand-300" />
        <span className="text-xs font-semibold">Live Quiz</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ready ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-slate-500/10 text-slate-600 dark:text-slate-300"}`}>
          {ready ? "Ready" : "Draft"}
        </span>
        <details ref={menu} className="relative ml-auto"
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}
          onKeyDown={(e) => { if (e.key === "Escape") { menu.current.open = false; menu.current.querySelector("summary").focus(); } }}>
          <summary aria-label={`Actions for ${game.title || "Untitled quiz"}`} className="cursor-pointer list-none rounded-lg p-2 hover:bg-slate-500/10"><Ellipsis className="size-4" /></summary>
          <div className="absolute right-0 z-10 w-40 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800">
            <button disabled={busy} onClick={() => act("duplicate")} className="flex w-full items-center gap-2 rounded-lg p-2 hover:bg-slate-500/10"><Copy className="size-4" />Duplicate</button>
            <button disabled={busy} onClick={() => act("delete")} className="flex w-full items-center gap-2 rounded-lg p-2 text-red-600 hover:bg-red-500/10 dark:text-red-400"><Trash2 className="size-4" />Delete</button>
          </div>
        </details>
      </div>
      <div className="flex-1 wrap-anywhere">
        <h2 className="font-heading text-xl font-bold">{game.title || "Untitled quiz"}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{game.subject || "No subject"}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{game.classTags.map((tag) => classNames.get(tag) || "Previous class").join(", ") || "No class selected"}</p>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {game.questionCount} {game.questionCount === 1 ? "question" : "questions"}
        {date && ` · Updated ${date.toLocaleDateString(undefined, { dateStyle: "medium" })}`}
      </p>
      <div className="flex justify-between border-t border-slate-200 pt-3 text-sm font-semibold dark:border-slate-800">
        <Link to={`/teacher/game-maker/${game.id}/edit`} className="flex items-center gap-2 text-brand-700 dark:text-brand-300 hover:underline"><Pencil className="size-4" />Edit</Link>
        <button disabled={!ready || busy} onClick={() => act("host")} title={ready ? "Choose a class" : "Save as ready to host"}
          className="flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-white enabled:cursor-pointer enabled:hover:bg-brand-700 disabled:opacity-50"><Play className="size-4" />Host Live</button>
      </div>
    </article>
  );
}
