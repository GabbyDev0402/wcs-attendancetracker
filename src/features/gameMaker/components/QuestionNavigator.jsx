import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { GAME_LIMITS } from "../constants";
import { richTextToPlainPreview } from "../../../utils/richTextUtils";

export default function QuestionNavigator({ questions, selected, select, add, move }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-bold">Questions</h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">{questions.length} / {GAME_LIMITS.questions}</span>
      </div>
      <div className="max-h-[50vh] space-y-2 overflow-y-auto">
        {questions.map((q, i) => (
          <div key={q.id} className={`flex rounded-xl border ${i === selected ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-slate-200 dark:border-slate-700"}`}>
            <button aria-current={i === selected ? "step" : undefined} onClick={() => select(i)}
              className="min-w-0 flex-1 p-3 text-left text-xs hover:text-brand-500">
              <span className="text-slate-500 dark:text-slate-400">{i + 1} · {q.type === "true_false" ? "True / False" : q.type === "multi_select" ? "Multi-select" : "Multiple choice"}</span>
              <span className="mt-1 block truncate text-sm font-semibold">{(q.richText ? richTextToPlainPreview(q.prompt) : q.prompt) || "Untitled question"}</span>
            </button>
            {i === selected && <div className="flex flex-col justify-center pr-1">
              <button aria-label="Move question up" className="p-1 disabled:opacity-25" disabled={!i} onClick={() => move(-1)}><ChevronUp className="size-4" /></button>
              <button aria-label="Move question down" className="p-1 disabled:opacity-25" disabled={i === questions.length - 1} onClick={() => move(1)}><ChevronDown className="size-4" /></button>
            </div>}
          </div>
        ))}
      </div>
      <button disabled={questions.length >= GAME_LIMITS.questions} onClick={add}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-brand-400 py-3 text-sm font-semibold text-brand-700 hover:bg-brand-500/10 disabled:opacity-40 dark:text-brand-300">
        <Plus className="size-4" /> Add question
      </button>
    </div>
  );
}
