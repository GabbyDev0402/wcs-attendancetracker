import React, { useMemo, useState } from "react";
import {
  X,
  Copy,
  Check,
  ExternalLink,
  Download,
  Code2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sparkles
} from "lucide-react";
import { toast } from "../context/FeedbackContext";
import {
  analyzeGoogleFormsExport,
  generateGoogleFormsAppsScript
} from "../utils/googleFormsScriptGenerator";

export default function GoogleFormsExportModal({
  isOpen,
  onClose,
  taskData
}) {
  const [isQuiz, setIsQuiz] = useState(true);
  const [collectEmail, setCollectEmail] = useState(true);
  const [shuffleChoices, setShuffleChoices] = useState(false);
  const [usePageBreaks, setUsePageBreaks] = useState(true);
  const [includeQuestionNumbers, setIncludeQuestionNumbers] = useState(true);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copied, setCopied] = useState(false);

  const analysis = useMemo(
    () => analyzeGoogleFormsExport(taskData),
    [taskData]
  );

  const scriptText = useMemo(
    () =>
      generateGoogleFormsAppsScript(taskData, {
        isQuiz,
        collectEmail,
        shuffleChoices,
        usePageBreaks,
        includeQuestionNumbers
      }),
    [taskData, isQuiz, collectEmail, shuffleChoices, usePageBreaks, includeQuestionNumbers]
  );

  if (!isOpen || !taskData) return null;

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      toast.success("Script copied! Paste in script.new, press Ctrl+S to Save, then click Run.");
      setTimeout(() => setCopied(false), 3500);
    } catch {
      toast.error("Could not copy automatically. Expand 'View Script Code' and copy manually.");
    }
  };

  const handleDownloadGs = () => {
    const safeTitle = String(taskData.title || "wsi_quiz")
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
    const blob = new Blob([scriptText], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeTitle || "wsi_quiz"}_google_form.gs`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5 animate-fade-in">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl animate-scale-up">
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-heading truncate">
                Export to Google Forms
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {taskData.title || "Untitled Quiz"} · {analysis.questionCount}{" "}
                {analysis.questionCount === 1 ? "Question" : "Questions"} · {analysis.totalPoints} pts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isQuiz}
                onChange={(e) => setIsQuiz(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Quiz Mode (Auto-Grade)</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={collectEmail}
                onChange={(e) => setCollectEmail(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Collect Student Email</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleChoices}
                onChange={(e) => setShuffleChoices(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Shuffle Choices</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={usePageBreaks}
                onChange={(e) => setUsePageBreaks(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Separate Page per Section</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={includeQuestionNumbers}
                onChange={(e) => setIncludeQuestionNumbers(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Number Questions (1., 2., ...)</span>
            </label>
          </div>

          {/* 3-Step Guide */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/30 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              How It Works (Takes ~15 Seconds)
            </h4>
            <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Click <strong>Copy Script</strong> below to copy the ready-to-run form builder script.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Open <strong>script.new</strong>, select everything (<strong>Ctrl+A</strong>), paste (<strong>Ctrl+V</strong>), press <strong>Ctrl+S to Save</strong> (so the Run button unlocks), then click <strong>Run</strong>. (Approve Google&apos;s prompt the first time.)
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <span>
                  Your new Google Form appears in your <strong>Google Drive</strong> and both links print right in the Execution Log!
                </span>
              </li>
            </ol>

            {/* Primary CTA Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleCopyScript}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer ${
                  copied
                    ? "bg-emerald-600 text-white"
                    : "bg-brand-600 hover:bg-brand-700 text-white"
                }`}
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? "Script Copied!" : "Copy Script"}</span>
              </button>

              <a
                href="https://script.new"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors"
              >
                <span>Open script.new</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              <button
                type="button"
                onClick={handleDownloadGs}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .gs</span>
              </button>
            </div>
          </div>

          {/* Compatibility Notes */}
          {analysis.notes.length > 0 && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Google Forms Conversion Notes</span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-[11px] text-amber-800 dark:text-amber-200">
                {analysis.notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Collapsible Script Preview */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowScriptCode((prev) => !prev)}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Code2 className="h-4 w-4 text-slate-500" />
                <span>View Generated Script</span>
              </span>
              {showScriptCode ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>
            {showScriptCode && (
              <pre className="p-4 text-[11px] font-mono bg-slate-950 text-slate-100 overflow-x-auto max-h-64 leading-relaxed">
                {scriptText}
              </pre>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
