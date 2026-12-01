import React from "react";
import { BookOpen, CheckCircle, AlertTriangle, XCircle, X } from "lucide-react";
import { VOCAB_LETTER_GRADES } from "../utils/vocabGradingUtils";

/**
 * Shared everyday-English Vocabulary Grading Guide (A+ down to F),
 * used by both teachers (Review modal) and students (Class Portal & Vocab History).
 */
export default function VocabGradingGuide({
  compact = false,
  activeGrade = "",
  onSelectGrade = null,
  onClose = null
}) {
  const clickable = typeof onSelectGrade === "function";

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/95 dark:bg-slate-800/80 p-3.5 sm:p-4 space-y-3 text-xs shadow-xs animate-fade-in">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start space-x-2">
          <BookOpen className="h-4 w-4 text-brand-500 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-slate-900 dark:text-slate-100 text-xs">
              Vocabulary Grading Guide
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Write one clear sentence in your own words for each word — no copy-paste from online or AI.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close guide"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Sentence Check Key */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] text-emerald-800 dark:text-emerald-200 font-semibold">
          <CheckCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Correct = Full credit</span>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 text-[11px] text-amber-800 dark:text-amber-200 font-semibold">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Needs Review = Half credit</span>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/70 text-[11px] text-rose-800 dark:text-rose-200 font-semibold">
          <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>Copied / Wrong = No credit</span>
        </div>
      </div>

      {/* A+ to F Grid */}
      <div className={`grid grid-cols-1 ${compact ? "" : "sm:grid-cols-2"} gap-1.5`}>
        {VOCAB_LETTER_GRADES.map((item) => {
          const isSelected = String(activeGrade || "").toUpperCase() === item.grade;
          const Tag = clickable ? "button" : "div";
          return (
            <Tag
              key={item.grade}
              type={clickable ? "button" : undefined}
              onClick={clickable ? () => onSelectGrade(item.grade) : undefined}
              className={`flex items-start gap-2.5 p-2 rounded-xl border text-left transition-all ${
                clickable ? "cursor-pointer hover:border-brand-400" : ""
              } ${
                isSelected
                  ? "bg-white dark:bg-slate-900 border-brand-500 ring-1 ring-brand-500/40"
                  : "bg-white/80 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700/70"
              }`}
            >
              <div className="shrink-0 flex flex-col items-center min-w-[42px]">
                <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${item.badgeClass}`}>
                  {item.grade}
                </span>
                <span className="text-[9px] font-bold text-slate-400 mt-0.5">{item.percent}%</span>
              </div>
              <div className="min-w-0 leading-snug">
                <div className="font-bold text-slate-800 dark:text-slate-100 text-[11px]">
                  {item.shortLabel}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {item.guide}
                </p>
              </div>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
