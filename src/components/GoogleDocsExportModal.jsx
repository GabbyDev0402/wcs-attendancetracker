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
  FileText,
  Sparkles,
  FileDown
} from "lucide-react";
import { toast } from "../context/FeedbackContext";
import { parseGoogleFormUrl } from "../utils/googleFormsFetcher";
import {
  generateDirectFormToGoogleDocScript,
  generateGoogleDocFromDraftScript
} from "../utils/googleDocsScriptGenerator";
import { downloadExamDocx } from "../utils/docxExamGenerator";
import { calculateTaskQuizPoints, getGradedQuestions } from "../utils/taskStudioUtils";

export default function GoogleDocsExportModal({
  isOpen,
  onClose,
  mode = "draft", // "draft" | "direct-form"
  examData = null,
  initialFormUrl = ""
}) {
  const [formUrlInput, setFormUrlInput] = useState(initialFormUrl || "");
  const [includeSchoolHeader, setIncludeSchoolHeader] = useState(true);
  const [includeStudentInfo, setIncludeStudentInfo] = useState(true);
  const [includeQuestionNumbers, setIncludeQuestionNumbers] = useState(true);
  const [includePointValues, setIncludePointValues] = useState(true);
  const [includeTeacherKeyDoc, setIncludeTeacherKeyDoc] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadingVariant, setDownloadingVariant] = useState("");

  React.useEffect(() => {
    if (isOpen && initialFormUrl) {
      setFormUrlInput(initialFormUrl);
    }
  }, [isOpen, initialFormUrl]);

  const parsedFormRef = useMemo(
    () => parseGoogleFormUrl(formUrlInput),
    [formUrlInput]
  );

  const stats = useMemo(() => {
    if (mode !== "draft" || !examData) return null;
    const questions = Array.isArray(examData.questions) ? examData.questions : [];
    const graded = getGradedQuestions(questions);
    return {
      questionCount: graded.length,
      totalPoints: calculateTaskQuizPoints(questions)
    };
  }, [mode, examData]);

  const scriptText = useMemo(() => {
    if (!isOpen) return "";
    if (mode === "direct-form") {
      return generateDirectFormToGoogleDocScript(formUrlInput, {
        includeSchoolHeader,
        includeStudentInfo,
        includeQuestionNumbers,
        includePointValues,
        includeTeacherKeyDoc,
        includeImages
      });
    }
    return generateGoogleDocFromDraftScript(examData || {}, {
      includeSchoolHeader,
      includeStudentInfo,
      includeQuestionNumbers,
      includePointValues,
      includeTeacherKeyDoc
    });
  }, [
    isOpen,
    mode,
    formUrlInput,
    examData,
    includeSchoolHeader,
    includeStudentInfo,
    includeQuestionNumbers,
    includePointValues,
    includeTeacherKeyDoc,
    includeImages
  ]);

  if (!isOpen) return null;
  if (mode === "draft" && !examData) return null;

  const isDirectForm = mode === "direct-form";
  const needsEditFormId = isDirectForm && !parsedFormRef.formId;

  const handleCopyScript = async () => {
    if (needsEditFormId) {
      toast.warning("Paste your Google Form /edit URL or Form ID first so the script targets your form.");
      return;
    }
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      toast.success("Script copied! Paste in script.new, press Ctrl+S to Save, then click Run.");
      setTimeout(() => setCopied(false), 3500);
    } catch {
      toast.error("Could not copy automatically. Expand 'View Generated Script' and copy manually.");
    }
  };

  const handleDownloadGs = () => {
    const safeTitle = String(
      (isDirectForm ? "google_form_to_doc" : examData?.title) || "wsi_exam"
    )
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
    const blob = new Blob([scriptText], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeTitle}_google_doc.gs`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleInstantDocxDownload = async (variant) => {
    if (!examData || downloadingVariant) return;
    setDownloadingVariant(variant);
    try {
      await downloadExamDocx(examData, {
        variant,
        includeSchoolHeader,
        includeStudentInfo,
        includeQuestionNumbers,
        includePointValues
      });
      toast.success(
        variant === "teacher"
          ? "Downloaded Teacher Answer Key (.docx)"
          : "Downloaded Student Exam (.docx)"
      );
    } catch (err) {
      toast.error(err?.message || "Failed to generate .docx file.");
    } finally {
      setDownloadingVariant("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5 animate-fade-in">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl animate-scale-up">
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-heading truncate">
                {isDirectForm
                  ? "Direct Google Form → Google Docs Script"
                  : "Export to Google Docs / Word (.docx)"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isDirectForm
                  ? "Reads directly from your Google Drive (preserves Private Forms, Quiz Keys, Points & Images)"
                  : `${examData?.title || "Untitled Exam"} · ${stats?.questionCount || 0} Questions · ${
                      stats?.totalPoints || 0
                    } pts`}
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
          {/* Quick Instant .docx Download when working from Draft/Fetched Form */}
          {!isDirectForm && examData && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                  <FileDown className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  Instant Browser Download (.docx)
                </span>
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Zero Google Apps Script needed
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(downloadingVariant)}
                  onClick={() => handleInstantDocxDownload("student")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {downloadingVariant === "student"
                      ? "Generating..."
                      : "Download Student Copy (.docx)"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(downloadingVariant)}
                  onClick={() => handleInstantDocxDownload("teacher")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {downloadingVariant === "teacher"
                      ? "Generating..."
                      : "Download Answer Key (.docx)"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Form Edit URL / ID input for Direct Drive Script */}
          {isDirectForm && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Google Form Edit URL or Form ID
              </label>
              <input
                type="text"
                value={formUrlInput}
                onChange={(e) => setFormUrlInput(e.target.value)}
                placeholder="https://docs.google.com/forms/d/1pUMQafkO6K.../edit"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {parsedFormRef.formId ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Form ID detected: {parsedFormRef.formId}
                  </span>
                ) : (
                  <span>
                    Open your form in Google Forms → copy the browser address bar link ending in{" "}
                    <code className="font-mono">/edit</code> (short{" "}
                    <code className="font-mono">forms.gle</code> links do not contain the Drive Form ID).
                  </span>
                )}
              </p>
            </div>
          )}

          {/* Export Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSchoolHeader}
                onChange={(e) => setIncludeSchoolHeader(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Include WSI School Header</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStudentInfo}
                onChange={(e) => setIncludeStudentInfo(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Include Name / Date / Score Line</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTeacherKeyDoc}
                onChange={(e) => setIncludeTeacherKeyDoc(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Also Create Teacher Answer Key Doc</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includePointValues}
                onChange={(e) => setIncludePointValues(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Show Point Values (1 pt)</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeQuestionNumbers}
                onChange={(e) => setIncludeQuestionNumbers(e.target.checked)}
                className="h-4 w-4 accent-brand-600 rounded"
              />
              <span>Number Questions (1., 2., ...)</span>
            </label>
            {isDirectForm && (
              <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeImages}
                  onChange={(e) => setIncludeImages(e.target.checked)}
                  className="h-4 w-4 accent-brand-600 rounded"
                />
                <span>Embed Form Images into Doc</span>
              </label>
            )}
          </div>

          {/* 3-Step Guide for Google Docs Apps Script */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/30 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-brand-500" />
              <span>Create Native Google Doc in Google Drive (~15 Seconds)</span>
            </h4>
            <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Click <strong>Copy Script</strong> below to copy the ready-to-run Google Docs generator script.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Open <strong>script.new</strong>, select everything (<strong>Ctrl+A</strong>), paste (<strong>Ctrl+V</strong>), press <strong>Ctrl+S to Save</strong>, then click <strong>Run</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <span>
                  The Execution Log prints both your new <strong>Google Doc link(s)</strong> AND direct <strong>.docx download links</strong>!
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
              <pre className="p-4 text-[11px] font-mono bg-slate-950 text-slate-200 overflow-x-auto max-h-60 leading-relaxed">
                {scriptText}
              </pre>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Zero Google OAuth prompts from WSI Portal · Runs safely in your Google account
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
