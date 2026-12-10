import React, { forwardRef } from "react";
import {
  Check,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  X,
  ChevronUp,
  Layers,
  BookOpen,
  Pencil,
  Sparkles
} from "lucide-react";

export const DRAFT_TYPE_BADGE_MAP = {
  multipleChoice: {
    label: "Multiple Choice",
    cls: "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800"
  },
  checkboxes: {
    label: "Checkboxes",
    cls: "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800"
  },
  identification: {
    label: "Short Answer",
    cls: "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800"
  },
  essay: {
    label: "Essay",
    cls: "bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
  },
  section: {
    label: "Section Header",
    cls: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
  },
  info: {
    label: "Reading Passage",
    cls: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
  }
};

export function convertBlockType(item, nextType) {
  if (!item || !nextType || nextType === item.type) return item;

  const isSourceStructural = item.type === "section" || item.type === "info";
  const primaryText = isSourceStructural
    ? item.title || item.content || ""
    : item.prompt || item.text || "";

  if (nextType === "section") {
    return {
      ...item,
      type: "section",
      title: primaryText,
      description:
        item.type === "section"
          ? item.description || ""
          : item.type === "info"
          ? item.content || ""
          : item.rationale || "",
      points: 0,
      required: false,
      answerKeyMissing: false
    };
  }

  if (nextType === "info") {
    return {
      ...item,
      type: "info",
      title: isSourceStructural ? item.title || "" : "",
      content:
        item.type === "info"
          ? item.content || ""
          : item.type === "section"
          ? item.description || item.title || ""
          : primaryText,
      points: 0,
      required: false,
      answerKeyMissing: false
    };
  }

  const baseGraded = {
    ...item,
    type: nextType,
    text: primaryText,
    prompt: primaryText,
    required: isSourceStructural ? true : item.required !== false
  };

  if (nextType === "multipleChoice" || nextType === "checkboxes") {
    const rawOpts = Array.isArray(item.options) ? item.options : [];
    const nonEmptyOpts = rawOpts.filter((o) => String(o || "").trim().length > 0);
    const hasExistingChoiceList = nonEmptyOpts.length >= 2;
    const options = hasExistingChoiceList
      ? rawOpts
      : nonEmptyOpts.length === 1
      ? [nonEmptyOpts[0], "Option 2"]
      : ["Option 1", "Option 2"];

    const fromChoiceType =
      item.type === "multipleChoice" || item.type === "checkboxes";
    const answerKeyMissing =
      fromChoiceType && hasExistingChoiceList
        ? Boolean(item.answerKeyMissing)
        : true;

    let correctOptionIndex = 0;
    let correctOptionIndices = [0];
    if (item.type === "multipleChoice") {
      correctOptionIndex = Math.max(
        0,
        Math.min(options.length - 1, Number(item.correctOptionIndex) || 0)
      );
      correctOptionIndices = [correctOptionIndex];
    } else if (item.type === "checkboxes") {
      const existing = Array.isArray(item.correctOptionIndices)
        ? item.correctOptionIndices.filter((i) => i >= 0 && i < options.length)
        : [];
      correctOptionIndices = existing.length > 0 ? existing : [0];
      correctOptionIndex = correctOptionIndices[0];
    }

    return {
      ...baseGraded,
      options,
      correctOptionIndex,
      correctOptionIndices,
      answerKeyMissing,
      points: isSourceStructural
        ? 1
        : Number(item.points) > 0
        ? Number(item.points)
        : 1
    };
  }

  if (nextType === "identification") {
    const correctAnswer = String(item.correctAnswer || "").trim();
    return {
      ...baseGraded,
      correctAnswer,
      answerKeyMissing: !correctAnswer,
      points: isSourceStructural
        ? 1
        : Number(item.points) > 0
        ? Number(item.points)
        : 1
    };
  }

  // essay
  return {
    ...baseGraded,
    type: "essay",
    answerKeyMissing: false,
    points: isSourceStructural
      ? 5
      : Number(item.points) > 0
      ? Number(item.points)
      : 5
  };
}

const DraftLiveCardEditor = forwardRef(function DraftLiveCardEditor(
  {
    item,
    index,
    totalItems,
    displayNumber = null,
    isFocused = false,
    onFocus,
    onBlurCollapse,
    onChange,
    onMove,
    onDuplicate,
    onDelete,
    onInsertAfter
  },
  ref
) {
  if (!item) return null;

  const badge = DRAFT_TYPE_BADGE_MAP[item.type] || DRAFT_TYPE_BADGE_MAP.identification;
  const isChoiceMissingKey =
    (item.type === "multipleChoice" || item.type === "checkboxes") &&
    Boolean(item.answerKeyMissing);
  const isShortAnsMissingKey =
    item.type === "identification" && !String(item.correctAnswer || "").trim();
  const showNoKeyBadge = isChoiceMissingKey || isShortAnsMissingKey;
  const showAiKeyBadge = Boolean(item.aiKeyGenerated) && !showNoKeyBadge;

  const handleToggleOptionKey = (oIdx) => {
    if (item.type === "multipleChoice") {
      onChange({
        ...item,
        correctOptionIndex: oIdx,
        answerKeyMissing: false,
        aiKeyGenerated: false
      });
      return;
    }

    if (item.type === "checkboxes") {
      if (item.answerKeyMissing) {
        onChange({
          ...item,
          correctOptionIndices: [oIdx],
          answerKeyMissing: false,
          aiKeyGenerated: false
        });
        return;
      }
      const prev = Array.isArray(item.correctOptionIndices)
        ? item.correctOptionIndices
        : [];
      const exists = prev.includes(oIdx);
      const next = exists
        ? prev.filter((i) => i !== oIdx)
        : [...prev, oIdx].sort((a, b) => a - b);

      if (next.length === 0) {
        onChange({
          ...item,
          correctOptionIndices: [0],
          answerKeyMissing: true,
          aiKeyGenerated: false
        });
      } else {
        onChange({
          ...item,
          correctOptionIndices: next,
          answerKeyMissing: false,
          aiKeyGenerated: false
        });
      }
    }
  };

  const handleOptionTextChange = (oIdx, value) => {
    const nextOpts = [...(item.options || [])];
    nextOpts[oIdx] = value;
    onChange({ ...item, options: nextOpts });
  };

  const handleAddOption = () => {
    const nextOpts = [
      ...(item.options || []),
      `Option ${(item.options || []).length + 1}`
    ];
    onChange({ ...item, options: nextOpts });
  };

  const handleRemoveOption = (removeIdx) => {
    const currentOpts = item.options || [];
    if (currentOpts.length <= 2) return;
    const nextOpts = currentOpts.filter((_, idx) => idx !== removeIdx);

    if (item.type === "multipleChoice") {
      let nextIdx = Number(item.correctOptionIndex) || 0;
      let missing = Boolean(item.answerKeyMissing);
      if (!missing) {
        if (nextIdx === removeIdx) {
          nextIdx = 0;
          missing = true;
        } else if (nextIdx > removeIdx) {
          nextIdx -= 1;
        }
      }
      onChange({
        ...item,
        options: nextOpts,
        correctOptionIndex: Math.min(nextOpts.length - 1, Math.max(0, nextIdx)),
        answerKeyMissing: missing
      });
      return;
    }

    let missing = Boolean(item.answerKeyMissing);
    let mapped = (item.correctOptionIndices || [])
      .filter((i) => i !== removeIdx)
      .map((i) => (i > removeIdx ? i - 1 : i))
      .filter((i) => i >= 0 && i < nextOpts.length);

    if (!missing && mapped.length === 0) {
      missing = true;
      mapped = [0];
    }
    onChange({
      ...item,
      options: nextOpts,
      correctOptionIndices: mapped,
      answerKeyMissing: missing
    });
  };

  // Collapsed At-Rest View
  if (!isFocused) {
    if (item.type === "section") {
      return (
        <div
          ref={ref}
          onClick={(e) => {
            e.stopPropagation();
            onFocus();
          }}
          className="group p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 hover:border-indigo-400 dark:hover:border-indigo-600 transition-all cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-3 w-3 text-indigo-700 dark:text-indigo-300 shrink-0" />
              <select
                value={item.type}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onChange(convertBlockType(item, e.target.value))}
                aria-label="Block type"
                className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border border-indigo-200 dark:border-indigo-700 bg-white/80 dark:bg-slate-900/70 text-indigo-700 dark:text-indigo-300 outline-none cursor-pointer"
              >
                <option value="section">Section Header</option>
                <option value="info">Reading Passage</option>
                <option value="multipleChoice">Multiple Choice</option>
                <option value="checkboxes">Checkboxes</option>
                <option value="identification">Short Answer</option>
                <option value="essay">Essay</option>
              </select>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <button
                type="button"
                onClick={onFocus}
                title="Edit section"
                className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={index === 0}
                onClick={() => onMove(-1)}
                title="Move up"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={index === totalItems - 1}
                onClick={() => onMove(1)}
                title="Move down"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onDelete}
                title="Delete section"
                className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="text-xs font-bold text-slate-900 dark:text-white">
            {item.title || "Untitled Section"}
          </div>
          {item.description && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {item.description}
            </p>
          )}
        </div>
      );
    }

    if (item.type === "info") {
      return (
        <div
          ref={ref}
          onClick={(e) => {
            e.stopPropagation();
            onFocus();
          }}
          className="group p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-brand-300 dark:hover:border-brand-700 transition-all cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-3 w-3 text-slate-500 shrink-0" />
              <select
                value={item.type}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onChange(convertBlockType(item, e.target.value))}
                aria-label="Block type"
                className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 outline-none cursor-pointer"
              >
                <option value="info">Reading Passage</option>
                <option value="section">Section Header</option>
                <option value="multipleChoice">Multiple Choice</option>
                <option value="checkboxes">Checkboxes</option>
                <option value="identification">Short Answer</option>
                <option value="essay">Essay</option>
              </select>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <button
                type="button"
                onClick={onFocus}
                title="Edit passage"
                className="p-1 rounded-lg text-slate-400 hover:text-brand-600 dark:hover:text-brand-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onDelete}
                title="Delete passage"
                className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {item.title && (
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              {item.title}
            </div>
          )}
          <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
            {item.content || "Click to add reading text..."}
          </p>
        </div>
      );
    }

    return (
      <div
        ref={ref}
        onClick={(e) => {
          e.stopPropagation();
          onFocus();
        }}
        className="group p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-brand-300 dark:hover:border-brand-700 transition-all cursor-pointer space-y-2 shadow-2xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="h-6 w-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-black text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              {displayNumber}
            </span>
            <select
              value={item.type}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onChange(convertBlockType(item, e.target.value))}
              aria-label="Question type"
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border outline-none cursor-pointer ${badge.cls}`}
            >
              <option value="multipleChoice">Multiple Choice</option>
              <option value="checkboxes">Checkboxes</option>
              <option value="identification">Short Answer</option>
              <option value="essay">Essay</option>
              <option value="section">Section Header</option>
              <option value="info">Reading Passage</option>
            </select>
            {showNoKeyBadge && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                No Key
              </span>
            )}
            {showAiKeyBadge && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800">
                <Sparkles className="h-2.5 w-2.5" />
                <span>AI Key</span>
              </span>
            )}
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 shrink-0"
          >
            <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <input
                type="number"
                min={0}
                max={500}
                value={item.points ?? 1}
                onChange={(e) => {
                  const val = Math.max(0, parseInt(e.target.value || "0", 10) || 0);
                  onChange({ ...item, points: val });
                }}
                aria-label="Points"
                className="w-11 px-1.5 py-0.5 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-brand-500 bg-transparent focus:bg-slate-50 dark:focus:bg-slate-800 text-center text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
              />
              <span>{Number(item.points) === 1 ? "pt" : "pts"}</span>
            </label>
            {item.required === false && (
              <span className="text-[10px] font-semibold text-slate-400">· Opt</span>
            )}
            <button
              type="button"
              onClick={onFocus}
              title="Edit full question"
              className="p-1 rounded-lg text-slate-300 dark:text-slate-600 group-hover:text-brand-600 dark:group-hover:text-brand-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <p className="text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed">
          {item.prompt || item.text || (
            <span className="italic text-slate-400">Click to write question...</span>
          )}
        </p>

        {(item.type === "multipleChoice" || item.type === "checkboxes") && (
          <div className="space-y-1 pl-1">
            {(item.options || []).map((opt, oIdx) => {
              const isCorrect =
                !item.answerKeyMissing &&
                (item.type === "checkboxes"
                  ? (item.correctOptionIndices || []).includes(oIdx)
                  : Number(item.correctOptionIndex) === oIdx);
              return (
                <button
                  key={oIdx}
                  type="button"
                  title="Click to toggle as correct answer"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleOptionKey(oIdx);
                  }}
                  className={`w-full text-left flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    isCorrect
                      ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-semibold"
                      : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-200 dark:hover:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-${
                      item.type === "checkboxes" ? "sm" : "full"
                    } border flex items-center justify-center shrink-0 text-[10px] font-bold ${
                      isCorrect
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "border-slate-300 dark:border-slate-600 text-slate-400"
                    }`}
                  >
                    {isCorrect ? <Check className="h-2.5 w-2.5" /> : ""}
                  </span>
                  <span className="font-mono text-[11px] font-bold shrink-0">
                    {String.fromCharCode(65 + oIdx)}.
                  </span>
                  <span className="flex-1">{opt}</span>
                </button>
              );
            })}
          </div>
        )}

        {item.type === "identification" && item.correctAnswer && (
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1 rounded-lg">
            Answer: {item.correctAnswer}
          </div>
        )}

        {item.type === "essay" && item.rubric && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1 rounded-lg whitespace-pre-line">
            Rubric: {item.rubric}
          </div>
        )}

        {item.rationale && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 italic">
            Note: {item.rationale}
          </div>
        )}
      </div>
    );
  }

  // Expanded Focus-Card Editor View
  const promptValue = item.prompt || item.text || "";
  const promptRows = Math.min(
    6,
    Math.max(2, promptValue.split("\n").length + (promptValue.length > 140 ? 1 : 0))
  );
  const isStructural = item.type === "section" || item.type === "info";
  const preservedChoices =
    item.type === "essay" || item.type === "identification"
      ? (Array.isArray(item.options) ? item.options : [])
          .map((o) => String(o || "").trim())
          .filter((o) => o && !/^Option\s+\d+$/i.test(o))
      : [];

  return (
    <div
      ref={ref}
      onClick={(e) => e.stopPropagation()}
      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-brand-300 dark:border-brand-700 border-l-4 border-l-brand-600 ring-2 ring-brand-500/15 shadow-md space-y-3 transition-all"
    >
      {/* Card Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2 flex-wrap">
          {!isStructural ? (
            <span className="h-6 w-6 rounded-lg bg-brand-600 text-white text-[11px] font-black flex items-center justify-center shrink-0">
              {displayNumber}
            </span>
          ) : item.type === "section" ? (
            <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          ) : (
            <BookOpen className="h-4 w-4 text-slate-500 shrink-0" />
          )}

          <select
            value={item.type}
            onChange={(e) => onChange(convertBlockType(item, e.target.value))}
            aria-label="Block type"
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
          >
            <option value="multipleChoice">Multiple Choice</option>
            <option value="checkboxes">Checkboxes</option>
            <option value="identification">Short Answer</option>
            <option value="essay">Essay / Long Answer</option>
            <option value="section">Section Header</option>
            <option value="info">Reading Passage</option>
          </select>

          {showNoKeyBadge && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800">
              No Key
            </span>
          )}
          {showAiKeyBadge && (
            <button
              type="button"
              onClick={() => onChange({ ...item, aiKeyGenerated: false })}
              title="Click to mark AI Key as verified"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-purple-50 dark:bg-purple-950/40 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-purple-700 dark:text-purple-300 hover:text-emerald-700 dark:hover:text-emerald-300 border-purple-200 dark:border-purple-800 hover:border-emerald-300 transition-colors cursor-pointer"
            >
              <Sparkles className="h-2.5 w-2.5" />
              <span>AI Key · ✓ Confirm</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {!isStructural && (
            <>
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={item.points ?? 1}
                  onChange={(e) => {
                    const val = Math.max(0, parseInt(e.target.value || "0", 10) || 0);
                    onChange({ ...item, points: val });
                  }}
                  className="w-14 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-center text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                />
                <span>pts</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <input
                  type="checkbox"
                  checked={item.required !== false}
                  onChange={(e) => onChange({ ...item, required: e.target.checked })}
                  className="h-3.5 w-3.5 accent-brand-600 rounded"
                />
                <span>Required</span>
              </label>
            </>
          )}

          <button
            type="button"
            onClick={onBlurCollapse}
            title="Collapse card"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Card Body Fields */}
      {item.type === "section" && (
        <div className="space-y-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Section Title
            </label>
            <input
              type="text"
              value={item.title || ""}
              onChange={(e) => onChange({ ...item, title: e.target.value })}
              placeholder="e.g. PART I: MULTIPLE CHOICE"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-brand-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Section Directions (Optional)
            </label>
            <textarea
              rows={2}
              value={item.description || ""}
              onChange={(e) => onChange({ ...item, description: e.target.value })}
              placeholder="Optional instructions for this section..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500 resize-y"
            />
          </div>
        </div>
      )}

      {item.type === "info" && (
        <div className="space-y-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Passage Title (Optional)
            </label>
            <input
              type="text"
              value={item.title || ""}
              onChange={(e) => onChange({ ...item, title: e.target.value })}
              placeholder="e.g. Reading Passage: Photosynthesis"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-brand-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Passage / Context Text
            </label>
            <textarea
              rows={3}
              value={item.content || ""}
              onChange={(e) => onChange({ ...item, content: e.target.value })}
              placeholder="Enter reading passage or directions..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500 resize-y"
            />
          </div>
        </div>
      )}

      {!isStructural && (
        <div className="space-y-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Question Prompt
            </label>
            <textarea
              rows={promptRows}
              value={promptValue}
              onChange={(e) =>
                onChange({ ...item, text: e.target.value, prompt: e.target.value })
              }
              placeholder="Enter question text..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-semibold text-slate-900 dark:text-white leading-relaxed outline-none focus:border-brand-500 resize-y"
            />
            {preservedChoices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const appendedLines = preservedChoices.map((o) => `• ${o}`).join("\n");
                  const nextPrompt = promptValue
                    ? `${promptValue.trim()}\n${appendedLines}`
                    : appendedLines;
                  onChange({
                    ...item,
                    text: nextPrompt,
                    prompt: nextPrompt,
                    options: [""]
                  });
                }}
                className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>
                  Append {preservedChoices.length} hidden choice{" "}
                  {preservedChoices.length === 1 ? "line" : "lines"} into prompt
                </span>
              </button>
            )}
          </div>

          {(item.type === "multipleChoice" || item.type === "checkboxes") && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span>
                  Choices (Click check circle to mark correct{" "}
                  {item.type === "checkboxes" ? "answers" : "answer"})
                </span>
              </div>
              {(item.options || []).map((opt, oIdx) => {
                const isCorrect =
                  !item.answerKeyMissing &&
                  (item.type === "checkboxes"
                    ? (item.correctOptionIndices || []).includes(oIdx)
                    : Number(item.correctOptionIndex) === oIdx);
                return (
                  <div key={oIdx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleOptionKey(oIdx)}
                      title="Mark as correct answer"
                      className={`h-6 w-6 rounded-${
                        item.type === "checkboxes" ? "md" : "full"
                      } border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isCorrect
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "border-slate-300 dark:border-slate-600 text-slate-300 hover:border-emerald-500 hover:text-emerald-500"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono text-[11px] font-bold text-slate-400 w-4 shrink-0">
                      {String.fromCharCode(65 + oIdx)}.
                    </span>
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => handleOptionTextChange(oIdx, e.target.value)}
                      placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                      className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs outline-none transition-colors ${
                        isCorrect
                          ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/30 text-slate-900 dark:text-white font-semibold"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/50 text-slate-800 dark:text-slate-100 focus:border-brand-500"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={(item.options || []).length <= 2}
                      onClick={() => handleRemoveOption(oIdx)}
                      title="Remove option"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleAddOption}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline pt-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Option</span>
              </button>
            </div>
          )}

          {item.type === "identification" && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Expected Answer Key (Optional)
              </label>
              <input
                type="text"
                value={item.correctAnswer || ""}
                onChange={(e) =>
                  onChange({
                    ...item,
                    correctAnswer: e.target.value,
                    answerKeyMissing: !e.target.value.trim(),
                    aiKeyGenerated: false
                  })
                }
                placeholder="Expected short answer..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
              />
            </div>
          )}

          {item.type === "essay" && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Rubric / Grading Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={item.rubric || ""}
                onChange={(e) => onChange({ ...item, rubric: e.target.value })}
                placeholder="Key points or grading criteria..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500 resize-y"
              />
            </div>
          )}

          {item.type !== "essay" && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Answer Feedback / Explanation (Optional)
              </label>
              <input
                type="text"
                value={item.rationale || ""}
                onChange={(e) => onChange({ ...item, rationale: e.target.value })}
                placeholder="Shown as feedback in Google Forms Quiz mode..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500"
              />
            </div>
          )}
        </div>
      )}

      {/* Bottom Google-Forms-Style Action Strip */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="text-slate-400 font-semibold mr-0.5">+ Below:</span>
          <button
            type="button"
            onClick={() => onInsertAfter("multipleChoice")}
            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            + Q
          </button>
          <button
            type="button"
            onClick={() => onInsertAfter("section")}
            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            + Sec
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            title="Move up"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={index === totalItems - 1}
            onClick={() => onMove(1)}
            title="Move down"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            title="Duplicate item"
            className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Copy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete item"
            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
});

export default DraftLiveCardEditor;