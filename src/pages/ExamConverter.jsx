import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Link2,
  FileText,
  FileDown,
  Download,
  ExternalLink,
  Sparkles,
  UploadCloud,
  Plus,
  KeyRound,
  CheckCheck,
  Loader2,
  AlertTriangle,
  Wand2,
  Trash2,
  Code2,
  Info
} from "lucide-react";
import { toast } from "../context/FeedbackContext";
import {
  SAMPLE_EXAM_DRAFT_TEXT,
  parseExamDraftText
} from "../utils/examDraftParser";
import {
  extractDraftTextFromFile,
  fileNameToSuggestedTitle
} from "../utils/docxDraftReader";
import {
  isExamAiAvailable,
  parseExamWithAi,
  autoKeyQuestionsWithAi
} from "../utils/examAiService";
import {
  parseGoogleFormUrl,
  fetchPublicGoogleForm,
  isPublicFormFetchAvailable
} from "../utils/googleFormsFetcher";
import { downloadExamDocx } from "../utils/docxExamGenerator";
import DraftLiveCardEditor from "../components/DraftLiveCardEditor";
import GoogleDocsExportModal from "../components/GoogleDocsExportModal";
import GoogleFormsExportModal from "../components/GoogleFormsExportModal";

let convBlockSeq = 1;
function nextUniqueBlockId() {
  convBlockSeq += 1;
  return Date.now() * 10 + (convBlockSeq % 10) + Math.floor(Math.random() * 1000);
}

function createEmptyBlock(type = "multipleChoice") {
  const id = nextUniqueBlockId();
  const base = {
    id,
    type,
    text: "",
    prompt: "",
    points: type === "essay" ? 5 : type === "section" || type === "info" ? 0 : 1,
    required: type !== "section" && type !== "info",
    rationale: "",
    options:
      type === "multipleChoice" || type === "checkboxes"
        ? ["Option 1", "Option 2"]
        : [""],
    correctOptionIndex: 0,
    correctOptionIndices: [0],
    correctAnswer: "",
    vocabularyPairs: [{ id: `c-vp-${id}`, word: "", definition: "" }],
    rubric: "",
    minWordCount: 50,
    title: type === "section" ? "New Section" : type === "info" ? "Reading Passage" : "",
    description: "",
    content: "",
    answerKeyMissing:
      type === "multipleChoice" || type === "checkboxes" || type === "identification"
  };

  if (
    type === "multipleChoice" ||
    type === "checkboxes" ||
    type === "identification" ||
    type === "essay"
  ) {
    base.text = "New Question";
    base.prompt = "New Question";
  }

  return base;
}

const EMPTY_EXAM = {
  title: "",
  description: "",
  questions: [],
  warnings: []
};

export default function ExamConverter() {
  const fileInputRef = useRef(null);
  const cardRefs = useRef({});

  // Top-level Converter Mode: "forms-to-docs" | "draft-to-forms"
  const [activeWorkflow, setActiveWorkflow] = useState("forms-to-docs");

  // Google Form Fetch State (Tab 1)
  const [formUrlInput, setFormUrlInput] = useState("");
  const [isFetchingForm, setIsFetchingForm] = useState(false);
  const [fetchErrorState, setFetchErrorState] = useState(null); // { message, requiresAuth, formId }

  // Draft File / Raw Text State (Tab 2)
  const [draftText, setDraftText] = useState("");
  const [sourceFileName, setSourceFileName] = useState("");
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Shared Live Exam Editor State
  const [workingExam, setWorkingExam] = useState(EMPTY_EXAM);
  const [activeCardId, setActiveCardId] = useState(null);
  const [noKeyCursor, setNoKeyCursor] = useState(0);
  const [isAiBusy, setIsAiBusy] = useState(""); // "" | "parse" | "autokey"
  const [autoKeyProgress, setAutoKeyProgress] = useState({ done: 0, total: 0 });
  const [aiProviderNote, setAiProviderNote] = useState("");
  const [downloadingVariant, setDownloadingVariant] = useState("");

  // Export Modals
  const [docsModalState, setDocsModalState] = useState({
    isOpen: false,
    mode: "draft" // "draft" | "direct-form"
  });
  const [isFormsExportOpen, setIsFormsExportOpen] = useState(false);

  const aiEnabled = isExamAiAvailable();
  const formFetchAvailable = isPublicFormFetchAvailable();

  const parsedFormUrl = useMemo(
    () => parseGoogleFormUrl(formUrlInput),
    [formUrlInput]
  );

  const liveStats = useMemo(() => {
    const questions = workingExam.questions || [];
    let questionCount = 0;
    let totalPoints = 0;
    let sectionCount = 0;
    let aiKeyCount = 0;
    const unkeyedIds = [];

    questions.forEach((q) => {
      if (!q) return;
      if (q.type === "section") {
        sectionCount += 1;
        return;
      }
      if (q.type === "info" || q.type === "image") return;
      questionCount += 1;
      totalPoints += Number(q.points) || 0;

      const isMissingKey =
        ((q.type === "multipleChoice" || q.type === "checkboxes") && q.answerKeyMissing) ||
        (q.type === "identification" && !String(q.correctAnswer || "").trim());

      if (isMissingKey) {
        unkeyedIds.push(q.id);
      } else if (q.aiKeyGenerated) {
        aiKeyCount += 1;
      }
    });

    return { questionCount, totalPoints, sectionCount, aiKeyCount, unkeyedIds };
  }, [workingExam.questions]);

  const resolvedTitle =
    String(workingExam.title || "").trim() ||
    (sourceFileName ? fileNameToSuggestedTitle(sourceFileName) : "") ||
    "Converted Exam";

  const handleFetchPublicForm = async (e) => {
    if (e) e.preventDefault();
    if (!formUrlInput.trim()) {
      toast.warning("Paste a Google Forms link first.");
      return;
    }
    setFetchErrorState(null);
    setIsFetchingForm(true);
    try {
      const result = await fetchPublicGoogleForm(formUrlInput);
      setWorkingExam({
        title: result.title,
        description: result.description,
        questions: result.questions,
        warnings: result.warnings
      });
      setActiveCardId(null);
      setNoKeyCursor(0);
      setAiProviderNote("");
      toast.success(
        `Loaded "${result.title}" (${result.questions.length} blocks). Ready for .docx or Google Docs export!`
      );
    } catch (err) {
      setFetchErrorState({
        message: err?.message || "Failed to fetch Google Form.",
        requiresAuth: Boolean(err?.requiresAuth),
        formId: err?.formId || parsedFormUrl.formId || null
      });
      if (err?.requiresAuth) {
        toast.warning("Form requires sign-in — use Direct Drive Script instead.");
      } else {
        toast.error(err?.message || "Could not load Google Form.");
      }
    } finally {
      setIsFetchingForm(false);
    }
  };

  const applyLocalDraftParse = (rawText, fallbackTitle = "") => {
    const parsed = parseExamDraftText(rawText, { fallbackTitle });
    setWorkingExam({
      title: parsed.title,
      description: parsed.description,
      questions: parsed.questions,
      warnings: parsed.warnings
    });
    setActiveCardId(null);
    setNoKeyCursor(0);
    setAiProviderNote("");
  };

  const handleFileSelect = async (file) => {
    if (!file) return;
    const fileName = String(file.name || "draft");
    const lower = fileName.toLowerCase();
    const mime = String(file.type || "").toLowerCase();
    const isPdfOrImage =
      lower.endsWith(".pdf") ||
      mime === "application/pdf" ||
      mime.startsWith("image/") ||
      /\.(?:jpe?g|png|webp)$/i.test(lower);

    setIsReadingFile(true);
    try {
      if (isPdfOrImage) {
        if (!aiEnabled) {
          toast.error("AI endpoint is not configured for PDF / worksheet photo scanning.");
          return;
        }
        setIsAiBusy("parse");
        const suggested = fileNameToSuggestedTitle(fileName);
        const aiRes = await parseExamWithAi({
          file,
          fallbackTitle: suggested,
          autoSolveKeys: true
        });
        setDraftText("");
        setSourceFileName(fileName);
        setWorkingExam({
          title: aiRes.title,
          description: aiRes.description,
          questions: aiRes.questions,
          warnings: []
        });
        setAiProviderNote(`${aiRes.provider} (${aiRes.model})`);
        toast.success(`Digitized ${aiRes.questions.length} blocks from ${fileName}!`);
        return;
      }

      const res = await extractDraftTextFromFile(file);
      setDraftText(res.text);
      setSourceFileName(res.fileName);
      applyLocalDraftParse(res.text, res.suggestedTitle);
      toast.success(`Loaded draft from ${res.fileName}!`);
    } catch (err) {
      toast.error(err?.message || "Could not read draft file.");
    } finally {
      setIsReadingFile(false);
      setIsAiBusy("");
    }
  };

  const handleAiCleanDraft = async () => {
    if (!draftText.trim() || isAiBusy) return;
    setIsAiBusy("parse");
    try {
      const aiRes = await parseExamWithAi({
        draftText,
        fallbackTitle: fileNameToSuggestedTitle(sourceFileName) || "",
        autoSolveKeys: false
      });
      setWorkingExam({
        title: aiRes.title,
        description: aiRes.description,
        questions: aiRes.questions,
        warnings: []
      });
      setAiProviderNote(`${aiRes.provider} (${aiRes.model})`);
      toast.success(`AI structured ${aiRes.questions.length} blocks cleanly!`);
    } catch (err) {
      toast.error(err?.message || "AI draft cleanup failed.");
    } finally {
      setIsAiBusy("");
    }
  };

  const handleAiAutoKey = async () => {
    if (liveStats.unkeyedIds.length === 0 || isAiBusy) return;
    setIsAiBusy("autokey");
    setAutoKeyProgress({ done: 0, total: liveStats.unkeyedIds.length });
    try {
      const { answersById, provider, model, partialError } =
        await autoKeyQuestionsWithAi({
          title: resolvedTitle,
          questions: workingExam.questions,
          onProgress: (prog) => setAutoKeyProgress(prog)
        });

      let solvedCount = 0;
      const updatedQuestions = workingExam.questions.map((q) => {
        const ans = answersById.get(String(q.id));
        if (!ans) return q;

        if (q.type === "multipleChoice" || q.type === "checkboxes") {
          const optsLen = Array.isArray(q.options) ? q.options.length : 0;
          const validIndices = Array.from(
            new Set(
              (Array.isArray(ans.correctOptionIndices)
                ? ans.correctOptionIndices
                : []
              )
                .map((n) => parseInt(n, 10))
                .filter((n) => !Number.isNaN(n) && n >= 0 && n < optsLen)
            )
          ).sort((a, b) => a - b);

          if (validIndices.length === 0) return q;
          solvedCount += 1;
          const useMulti = q.type === "checkboxes" || validIndices.length > 1;
          return {
            ...q,
            type: useMulti ? "checkboxes" : "multipleChoice",
            correctOptionIndex: validIndices[0],
            correctOptionIndices: validIndices,
            answerKeyMissing: false,
            aiKeyGenerated: true,
            rationale: String(ans.rationale || q.rationale || "").trim()
          };
        }

        if (q.type === "identification") {
          const answerText = String(ans.correctAnswer || "").trim();
          if (!answerText) return q;
          solvedCount += 1;
          return {
            ...q,
            correctAnswer: answerText,
            answerKeyMissing: false,
            aiKeyGenerated: true,
            rationale: String(ans.rationale || q.rationale || "").trim()
          };
        }

        return q;
      });

      setWorkingExam((prev) => ({
        ...prev,
        questions: updatedQuestions
      }));

      if (provider && model) {
        setAiProviderNote(`${provider} (${model})`);
      }

      if (partialError) {
        toast.warning(
          `AI filled ${solvedCount} keys before stopping: ${partialError}`
        );
      } else {
        toast.success(
          solvedCount > 0
            ? `AI filled ${solvedCount} answer ${
                solvedCount === 1 ? "key" : "keys"
              } — review purple AI Key badges!`
            : "No unkeyed answers returned by AI."
        );
      }
    } catch (err) {
      toast.error(err?.message || "AI auto-key failed.");
    } finally {
      setIsAiBusy("");
      setAutoKeyProgress({ done: 0, total: 0 });
    }
  };

  const handleConfirmAllAiKeys = () => {
    setWorkingExam((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q?.aiKeyGenerated ? { ...q, aiKeyGenerated: false } : q
      )
    }));
    toast.success("All AI keys confirmed!");
  };

  const handleUpdateItem = (index, updatedItem) => {
    setWorkingExam((prev) => {
      const next = [...prev.questions];
      next[index] = updatedItem;
      return { ...prev, questions: next };
    });
  };

  const handleMoveItem = (index, dir) => {
    setWorkingExam((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.questions.length) return prev;
      const next = [...prev.questions];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, questions: next };
    });
  };

  const handleDuplicateItem = (index) => {
    const src = workingExam.questions[index];
    if (!src) return;
    const copyId = nextUniqueBlockId();
    const copy = {
      ...src,
      id: copyId,
      options: Array.isArray(src.options) ? [...src.options] : [""],
      correctOptionIndices: Array.isArray(src.correctOptionIndices)
        ? [...src.correctOptionIndices]
        : [0]
    };
    setWorkingExam((prev) => {
      const next = [...prev.questions];
      next.splice(index + 1, 0, copy);
      return { ...prev, questions: next };
    });
    setActiveCardId(copyId);
  };

  const handleDeleteItem = (index) => {
    const removed = workingExam.questions[index];
    setWorkingExam((prev) => ({
      ...prev,
      questions: prev.questions.filter((_, i) => i !== index)
    }));
    if (removed && activeCardId === removed.id) {
      setActiveCardId(null);
    }
  };

  const handleInsertBlock = (type = "multipleChoice", afterIndex = null) => {
    const newItem = createEmptyBlock(type);
    setWorkingExam((prev) => {
      const next = [...prev.questions];
      if (afterIndex === null || afterIndex >= next.length) {
        next.push(newItem);
      } else {
        next.splice(afterIndex + 1, 0, newItem);
      }
      return { ...prev, questions: next };
    });
    setActiveCardId(newItem.id);
    setTimeout(() => {
      const el = cardRefs.current[newItem.id];
      if (el?.scrollIntoView) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  };

  const handleJumpToNextNoKey = () => {
    const ids = liveStats.unkeyedIds;
    if (ids.length === 0) return;
    const idx = noKeyCursor % ids.length;
    const targetId = ids[idx];
    setNoKeyCursor((idx + 1) % ids.length);
    setActiveCardId(targetId);
    const el = cardRefs.current[targetId];
    if (el?.scrollIntoView) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const handleDownloadDocx = async (variant) => {
    if (workingExam.questions.length === 0 || downloadingVariant) return;
    setDownloadingVariant(variant);
    try {
      await downloadExamDocx(
        {
          title: resolvedTitle,
          description: workingExam.description,
          questions: workingExam.questions
        },
        { variant }
      );
      toast.success(
        variant === "teacher"
          ? "Downloaded Teacher Answer Key (.docx)!"
          : "Downloaded Student Copy (.docx)!"
      );
    } catch (err) {
      toast.error(err?.message || "Failed to generate .docx file.");
    } finally {
      setDownloadingVariant("");
    }
  };

  const exportExamPayload = {
    title: resolvedTitle,
    description: workingExam.description,
    questions: workingExam.questions
  };

  let questionDisplayCounter = 0;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12">
      {/* Page Header & Workflow Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-brand-100/80 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white font-heading">
              Exam Converter
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Convert Google Forms into printable Google Docs / .docx files, or digitize exam drafts into Google Forms.
          </p>
        </div>

        {/* Mode Switcher Pills */}
        <div className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveWorkflow("forms-to-docs")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeWorkflow === "forms-to-docs"
                ? "bg-brand-600 text-white shadow-2xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Forms → Docs / .docx</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkflow("draft-to-forms")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeWorkflow === "draft-to-forms"
                ? "bg-brand-600 text-white shadow-2xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Draft / PDF → Google Forms</span>
          </button>
        </div>
      </div>

      {/* TAB 1: GOOGLE FORMS -> GOOGLE DOCS / .DOCX */}
      {activeWorkflow === "forms-to-docs" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Step 1 · Paste Google Form Link
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fetch public forms live to download <code className="font-mono">.docx</code> immediately, or generate a 1-click Drive script for private/graded forms.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDocsModalState({ isOpen: true, mode: "direct-form" })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/40 text-xs font-bold transition-colors cursor-pointer self-start sm:self-auto"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Direct Drive Script (Private / Keeps Keys)</span>
            </button>
          </div>

          <form onSubmit={handleFetchPublicForm} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Link2 className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={formUrlInput}
                onChange={(e) => {
                  setFormUrlInput(e.target.value);
                  setFetchErrorState(null);
                }}
                placeholder="https://docs.google.com/forms/d/e/.../viewform  or  /forms/d/.../edit"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <button
              type="submit"
              disabled={isFetchingForm || !formFetchAvailable}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {isFetchingForm ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Fetching Form...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Fetch Form</span>
                </>
              )}
            </button>
          </form>

          {parsedFormUrl.kind === "edit" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/30 px-3.5 py-2.5 text-xs text-indigo-800 dark:text-indigo-200">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
              <span>
                <strong>Edit Form ID detected ({parsedFormUrl.formId}).</strong> Google strips private Answer Keys from public pages—click{" "}
                <button
                  type="button"
                  onClick={() => setDocsModalState({ isOpen: true, mode: "direct-form" })}
                  className="underline font-bold cursor-pointer"
                >
                  Direct Drive Script
                </button>{" "}
                to convert straight from your Drive with your original Answer Keys &amp; Points intact, or click <strong>Fetch Form</strong> to import questions &amp; run AI Auto-Key.
              </span>
            </div>
          )}

          {fetchErrorState && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>{fetchErrorState.message}</span>
              </div>
              {fetchErrorState.requiresAuth && (
                <button
                  type="button"
                  onClick={() => setDocsModalState({ isOpen: true, mode: "direct-form" })}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Open Direct Google Docs Script</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DRAFT / PDF / PHOTO -> GOOGLE FORMS */}
      {activeWorkflow === "draft-to-forms" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Step 1 · Upload Draft or Paste Questions
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports Word (<code className="font-mono">.docx</code>), <code className="font-mono">.txt</code>, or AI-scanned PDFs &amp; worksheet photos.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isReadingFile || Boolean(isAiBusy)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isReadingFile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" />
                )}
                <span>Upload .docx / PDF / Photo</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftText(SAMPLE_EXAM_DRAFT_TEXT);
                  setSourceFileName("Sample Exam Draft");
                  applyLocalDraftParse(SAMPLE_EXAM_DRAFT_TEXT, "Sample Quiz");
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Load Sample
              </button>
              {aiEnabled && draftText.trim() && (
                <button
                  type="button"
                  disabled={Boolean(isAiBusy)}
                  onClick={handleAiCleanDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 text-xs font-bold hover:bg-purple-100/70 cursor-pointer disabled:opacity-50"
                >
                  {isAiBusy === "parse" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  <span>{isAiBusy === "parse" ? "Cleaning..." : "AI Clean"}</span>
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.txt,.md,.pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) handleFileSelect(file);
                }}
              />
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) handleFileSelect(file);
            }}
            className={`rounded-xl border transition-colors ${
              isDragging
                ? "border-brand-500 bg-brand-50/40 dark:bg-brand-950/20"
                : "border-slate-200 dark:border-slate-700"
            }`}
          >
            <textarea
              rows={5}
              value={draftText}
              onChange={(e) => {
                const next = e.target.value;
                setDraftText(next);
                applyLocalDraftParse(
                  next,
                  fileNameToSuggestedTitle(sourceFileName) || ""
                );
              }}
              placeholder="Paste numbered questions here, or drag & drop a .docx / PDF / photo above..."
              className="w-full p-3.5 bg-transparent text-xs font-mono text-slate-800 dark:text-slate-200 outline-none resize-y"
            />
          </div>
        </div>
      )}

      {/* LIVE INTERACTIVE EDITOR + EXPORT BAR */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xs overflow-hidden">
        {/* Editor Toolbar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
              {liveStats.questionCount} {liveStats.questionCount === 1 ? "Question" : "Questions"}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-brand-50 dark:bg-brand-900/30 text-xs font-bold text-brand-700 dark:text-brand-300">
              {liveStats.totalPoints} pts
            </span>
            {liveStats.sectionCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                {liveStats.sectionCount} {liveStats.sectionCount === 1 ? "Section" : "Sections"}
              </span>
            )}
            {aiProviderNote && (
              <span className="text-[11px] font-medium text-purple-700 dark:text-purple-300">
                · AI: {aiProviderNote}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {liveStats.unkeyedIds.length > 0 && (
              <button
                type="button"
                onClick={handleJumpToNextNoKey}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
              >
                <KeyRound className="h-3 w-3" />
                <span>Next No Key ({liveStats.unkeyedIds.length})</span>
              </button>
            )}

            {aiEnabled && liveStats.unkeyedIds.length > 0 && (
              <button
                type="button"
                disabled={Boolean(isAiBusy)}
                onClick={handleAiAutoKey}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {isAiBusy === "autokey" ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>
                      Solving {autoKeyProgress.done}/{autoKeyProgress.total}...
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3" />
                    <span>AI Auto-Key ({liveStats.unkeyedIds.length})</span>
                  </>
                )}
              </button>
            )}

            {liveStats.aiKeyCount > 0 && (
              <button
                type="button"
                onClick={handleConfirmAllAiKeys}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                <CheckCheck className="h-3 w-3" />
                <span>Confirm AI Keys ({liveStats.aiKeyCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleInsertBlock("multipleChoice")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Question</span>
            </button>

            <button
              type="button"
              onClick={() => handleInsertBlock("section")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Section</span>
            </button>

            {workingExam.questions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setWorkingExam(EMPTY_EXAM);
                  setDraftText("");
                  setSourceFileName("");
                  setAiProviderNote("");
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Editor Canvas */}
        <div
          onClick={() => setActiveCardId(null)}
          className="p-5 bg-slate-50/50 dark:bg-slate-950/40 space-y-3 min-h-[260px]"
        >
          {workingExam.warnings?.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              {workingExam.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {workingExam.questions.length === 0 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="py-12 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 space-y-3"
            >
              <FileText className="h-9 w-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {activeWorkflow === "forms-to-docs"
                  ? "No Google Form loaded yet"
                  : "No exam draft loaded yet"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {activeWorkflow === "forms-to-docs"
                  ? "Paste a public Google Form link above and click Fetch Form, use Direct Drive Script for private/graded forms, or add questions manually below."
                  : "Upload a .docx, PDF, or worksheet photo above, paste questions, or load the sample draft to test."}
              </p>
              <div className="pt-1 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleInsertBlock("multipleChoice")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Question</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyLocalDraftParse(SAMPLE_EXAM_DRAFT_TEXT, "Sample Quiz");
                    toast.success("Loaded sample exam!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>Load Sample Exam</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-3">
              {/* Editable Exam Title & Description */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-4 border-t-brand-600 shadow-2xs space-y-2"
              >
                <input
                  type="text"
                  value={workingExam.title}
                  onChange={(e) =>
                    setWorkingExam((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Exam / Quiz Title"
                  className="w-full text-base sm:text-lg font-bold text-slate-900 dark:text-white bg-transparent border-b border-transparent focus:border-slate-200 dark:focus:border-slate-700 pb-0.5 outline-none"
                />
                <textarea
                  rows={1}
                  value={workingExam.description}
                  onChange={(e) =>
                    setWorkingExam((prev) => ({
                      ...prev,
                      description: e.target.value
                    }))
                  }
                  placeholder="Add exam directions or subtitle (optional)..."
                  className="w-full text-xs text-slate-600 dark:text-slate-300 bg-transparent border-b border-transparent focus:border-slate-200 dark:focus:border-slate-700 pb-0.5 outline-none resize-none"
                />
              </div>

              {workingExam.questions.map((q, idx) => {
                const isStructural =
                  q.type === "section" || q.type === "info" || q.type === "image";
                if (!isStructural) {
                  questionDisplayCounter += 1;
                }

                return (
                  <DraftLiveCardEditor
                    key={q.id}
                    ref={(el) => {
                      if (el) cardRefs.current[q.id] = el;
                      else delete cardRefs.current[q.id];
                    }}
                    item={q}
                    index={idx}
                    totalItems={workingExam.questions.length}
                    displayNumber={!isStructural ? questionDisplayCounter : null}
                    isFocused={activeCardId === q.id}
                    onFocus={() => setActiveCardId(q.id)}
                    onBlurCollapse={() => setActiveCardId(null)}
                    onChange={(updated) => handleUpdateItem(idx, updated)}
                    onMove={(dir) => handleMoveItem(idx, dir)}
                    onDuplicate={() => handleDuplicateItem(idx)}
                    onDelete={() => handleDeleteItem(idx)}
                    onInsertAfter={(type) => handleInsertBlock(type, idx)}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Export Bar */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Click any question card to edit prompts, switch question types, or set answer keys.
          </span>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={workingExam.questions.length === 0 || Boolean(downloadingVariant)}
              onClick={() => handleDownloadDocx("student")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {downloadingVariant === "student"
                  ? "Generating..."
                  : "Download .docx (Student)"}
              </span>
            </button>

            <button
              type="button"
              disabled={workingExam.questions.length === 0 || Boolean(downloadingVariant)}
              onClick={() => handleDownloadDocx("teacher")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>
                {downloadingVariant === "teacher"
                  ? "Generating..."
                  : "Download Answer Key (.docx)"}
              </span>
            </button>

            <button
              type="button"
              disabled={workingExam.questions.length === 0}
              onClick={() => setDocsModalState({ isOpen: true, mode: "draft" })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Create Google Doc</span>
            </button>

            <button
              type="button"
              disabled={workingExam.questions.length === 0}
              onClick={() => setIsFormsExportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/70 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 hover:bg-purple-100/80 dark:hover:bg-purple-900/40 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Export to Google Forms</span>
            </button>
          </div>
        </div>
      </div>

      {/* Google Docs Apps Script & Instant .docx Export Modal */}
      <GoogleDocsExportModal
        isOpen={docsModalState.isOpen}
        onClose={() => setDocsModalState((prev) => ({ ...prev, isOpen: false }))}
        mode={docsModalState.mode}
        examData={exportExamPayload}
        initialFormUrl={formUrlInput}
      />

      {/* Google Forms Apps Script Export Modal */}
      <GoogleFormsExportModal
        isOpen={isFormsExportOpen}
        onClose={() => setIsFormsExportOpen(false)}
        taskData={exportExamPayload}
      />
    </div>
  );
}
