import React from "react";
import { BookOpen, X } from "lucide-react";
import { getDiaryGradesForMode } from "../utils/diaryGradingUtils";

/**
 * Shared everyday-English Grading Guide (A+ down to F), tailored for Elementary Diary or Middle/High Essay.
 */
export default function DiaryGradingGuide({
  mode = "diary",
  compact = false,
  activeGrade = "",
  onSelectGrade = null,
  onClose = null
}) {
  const clickable = typeof onSelectGrade === "function";
  const isEssay = mode === "essay";
  const grades = getDiaryGradesForMode(mode);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/95 dark:bg-slate-800/80 p-3.5 sm:p-4 space-y-2.5 text-xs shadow-xs animate-fade-in">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start space-x-2">
          <BookOpen className="h-4 w-4 text-brand-500 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-slate-900 dark:text-slate-100 text-xs">
              {isEssay ? "Essay Grading Guide" : "Diary Grading Guide"}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isEssay
                ? "Answer the prompt in your own words — no random text or AI copy-paste."
                : "Share your day in your own words — no random letters or silly filler."}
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

      <div className={`grid grid-cols-1 ${compact ? "" : "sm:grid-cols-2"} gap-1.5`}>
        {grades.map((item) => {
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
