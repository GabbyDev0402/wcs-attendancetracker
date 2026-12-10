import React, { useMemo, useRef, useState } from "react";
import {
  X,
  UploadCloud,
  FileText,
  Sparkles,
  AlertTriangle,
  Download,
  ExternalLink,
  Trash2,
  PanelLeftOpen,
  PanelLeftClose,
  Plus,
  RotateCcw,
  KeyRound,
  Loader2,
  CheckCheck,
  Wand2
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
import DraftLiveCardEditor from "./DraftLiveCardEditor";

let blockSeq = 1;
function nextUniqueBlockId() {
  blockSeq += 1;
  return Date.now() * 10 + (blockSeq % 10) + Math.floor(Math.random() * 1000);
}

function createEmptyDraftBlock(type = "multipleChoice") {
  const id = nextUniqueBlockId();
  const base = {
    id,
    type,
    text: "",
    prompt: "",
    points: type === "essay" ? 5 : type === "section" || type === "info" ? 0 : 1,
    required: type !== "section" && type !== "info",
    rationale: "",
    options: type === "multipleChoice" || type === "checkboxes" ? ["Option 1", "Option 2"] : [""],
    correctOptionIndex: 0,
    correctOptionIndices: [0],
    correctAnswer: "",
    vocabularyPairs: [{ id: `t-vp-${id}`, word: "", definition: "" }],
    rubric: "",
    minWordCount: 50,
    title: type === "section" ? "New Section" : type === "info" ? "Reading Passage" : "",
    description: "",
    content: "",
    answerKeyMissing:
      type === "multipleChoice" || type === "checkboxes" || type === "identification"
  };

  if (type === "multipleChoice" || type === "checkboxes" || type === "identification" || type === "essay") {
    base.text = "New Question";
    base.prompt = "New Question";
  }

  return base;
}

const EMPTY_WORKING_DRAFT = {
  title: "",
  description: "",
  questions: [],
  warnings: [],
  answerKeyAppliedCount: 0
};

export default function ExamDraftImportModal({
  isOpen,
  onClose,
  existingQuestionCount = 0,
  defaultTitle = "",
  allowImportToBuilder = true,
  onImportToBuilder,
  onExportToGoogleForms
}) {
  const fileInputRef = useRef(null);
  const cardRefs = useRef({});

  const [draftText, setDraftText] = useState("");
  const [sourceFileName, setSourceFileName] = useState("");
  const [suggestedFileTitle, setSuggestedFileTitle] = useState("");
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importMode, setImportMode] = useState("append"); // "append" | "replace"

  const [workingDraft, setWorkingDraft] = useState(EMPTY_WORKING_DRAFT);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [rawTextDirty, setRawTextDirty] = useState(false);
  const [showRawPane, setShowRawPane] = useState(true);
  const [activeCardId, setActiveCardId] = useState(null);
  const [noKeyCursor, setNoKeyCursor] = useState(0);
  const [isAiBusy, setIsAiBusy] = useState(""); // "" | "parse" | "autokey"
  const [autoKeyProgress, setAutoKeyProgress] = useState({ done: 0, total: 0 });
  const [aiProviderNote, setAiProviderNote] = useState("");
  const aiEnabled = isExamAiAvailable();

  const liveStats = useMemo(() => {
    const questions = workingDraft.questions || [];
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
  }, [workingDraft.questions]);

  if (!isOpen) return null;

  const applyParsedDraft = (
    rawText,
    fallbackTitle = "",
    { autoFocusEditor = false } = {}
  ) => {
    const parsed = parseExamDraftText(rawText, { fallbackTitle });
    setWorkingDraft({
      title: parsed.title,
      description: parsed.description,
      questions: parsed.questions,
      warnings: parsed.warnings,
      answerKeyAppliedCount: parsed.stats.answerKeyAppliedCount || 0
    });
    setHasManualEdits(false);
    setRawTextDirty(false);
    setAiProviderNote("");
    setActiveCardId(null);
    setNoKeyCursor(0);
    if (autoFocusEditor && parsed.questions.length > 0) {
      setShowRawPane(false);
    }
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
          fallbackTitle: suggested || defaultTitle || "",
          autoSolveKeys: true
        });
        setDraftText("");
        setSourceFileName(fileName);
        setSuggestedFileTitle(suggested);
        setWorkingDraft({
          title: aiRes.title,
          description: aiRes.description,
          questions: aiRes.questions,
          warnings: [],
          answerKeyAppliedCount: 0
        });
        setHasManualEdits(true);
        setRawTextDirty(false);
        setActiveCardId(null);
        setShowRawPane(false);
        setAiProviderNote(`${aiRes.provider} (${aiRes.model})`);
        toast.success(`Digitized ${aiRes.questions.length} blocks from ${fileName}!`);
        return;
      }

      const res = await extractDraftTextFromFile(file);
      const nextFallback = res.suggestedTitle || defaultTitle || "";
      setDraftText(res.text);
      setSourceFileName(res.fileName);
      setSuggestedFileTitle(res.suggestedTitle || "");
      applyParsedDraft(res.text, nextFallback, { autoFocusEditor: true });
      toast.success(`Extracted draft from ${res.fileName}!`);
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
        fallbackTitle: suggestedFileTitle || defaultTitle || "",
        autoSolveKeys: false
      });
      setWorkingDraft({
        title: aiRes.title,
        description: aiRes.description,
        questions: aiRes.questions,
        warnings: [],
        answerKeyAppliedCount: 0
      });
      setHasManualEdits(true);
      setRawTextDirty(false);
      setActiveCardId(null);
      setShowRawPane(false);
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
      const { answersById, provider, model, partialError } = await autoKeyQuestionsWithAi({
        title: resolvedTitle,
        questions: workingDraft.questions,
        onProgress: (prog) => setAutoKeyProgress(prog)
      });

      let solvedCount = 0;
      const updatedQuestions = workingDraft.questions.map((q) => {
        const ans = answersById.get(String(q.id));
        if (!ans) return q;

        if (q.type === "multipleChoice" || q.type === "checkboxes") {
          const optsLen = Array.isArray(q.options) ? q.options.length : 0;
          const validIndices = Array.from(
            new Set(
              (Array.isArray(ans.correctOptionIndices) ? ans.correctOptionIndices : [])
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

      setWorkingDraft((prev) => ({
        ...prev,
        questions: updatedQuestions
      }));

      setHasManualEdits(true);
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
            ? `AI filled ${solvedCount} answer ${solvedCount === 1 ? "key" : "keys"} — review purple AI Key badges!`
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
    setWorkingDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q?.aiKeyGenerated ? { ...q, aiKeyGenerated: false } : q
      )
    }));
    setHasManualEdits(true);
    toast.success("All AI keys confirmed!");
  };

  const handleRawTextChange = (nextText) => {
    setDraftText(nextText);
    if (!hasManualEdits) {
      applyParsedDraft(nextText, suggestedFileTitle || defaultTitle, {
        autoFocusEditor: false
      });
    } else {
      setRawTextDirty(true);
    }
  };

  const handleClearDraft = () => {
    setDraftText("");
    setSourceFileName("");
    setSuggestedFileTitle("");
    setWorkingDraft(EMPTY_WORKING_DRAFT);
    setHasManualEdits(false);
    setRawTextDirty(false);
    setAiProviderNote("");
    setActiveCardId(null);
    setShowRawPane(true);
  };

  const handleLoadSample = () => {
    setDraftText(SAMPLE_EXAM_DRAFT_TEXT);
    setSourceFileName("");
    setSuggestedFileTitle("");
    applyParsedDraft(SAMPLE_EXAM_DRAFT_TEXT, defaultTitle, { autoFocusEditor: false });
  };

  const handleDownloadSampleTemplate = () => {
    const blob = new Blob([SAMPLE_EXAM_DRAFT_TEXT], {
      type: "text/plain;charset=utf-8;"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "WSI_Exam_Draft_Template.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleUpdateItem = (index, updatedItem) => {
    setWorkingDraft((prev) => {
      const next = [...prev.questions];
      next[index] = updatedItem;
      return { ...prev, questions: next };
    });
    setHasManualEdits(true);
  };

  const handleMoveItem = (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= workingDraft.questions.length) return;
    setWorkingDraft((prev) => {
      const next = [...prev.questions];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, questions: next };
    });
    setHasManualEdits(true);
  };

  const handleDuplicateItem = (index) => {
    const source = workingDraft.questions[index];
    if (!source) return;
    const newId = nextUniqueBlockId();
    const cloned = {
      ...source,
      id: newId,
      options: Array.isArray(source.options) ? [...source.options] : source.options,
      correctOptionIndices: Array.isArray(source.correctOptionIndices)
        ? [...source.correctOptionIndices]
        : source.correctOptionIndices,
      vocabularyPairs: Array.isArray(source.vocabularyPairs)
        ? source.vocabularyPairs.map((vp, vpIdx) => ({
            ...vp,
            id: `t-vp-${newId}-${vpIdx}`
          }))
        : source.vocabularyPairs
    };
    setWorkingDraft((prev) => {
      const next = [...prev.questions];
      next.splice(index + 1, 0, cloned);
      return { ...prev, questions: next };
    });
    setHasManualEdits(true);
    setActiveCardId(newId);
    setTimeout(() => {
      cardRefs.current[newId]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 40);
  };

  const handleDeleteItem = (index) => {
    const target = workingDraft.questions[index];
    setWorkingDraft((prev) => ({
      ...prev,
      questions: prev.questions.filter((_, idx) => idx !== index)
    }));
    if (target && activeCardId === target.id) {
      setActiveCardId(null);
    }
    setHasManualEdits(true);
  };

  const handleInsertBlock = (type, explicitAfterIndex = null) => {
    const newBlock = createEmptyDraftBlock(type);
    setWorkingDraft((prev) => {
      const next = [...prev.questions];
      let insertAt = next.length;
      if (explicitAfterIndex !== null && explicitAfterIndex >= 0) {
        insertAt = explicitAfterIndex + 1;
      } else if (activeCardId !== null) {
        const activeIdx = next.findIndex((q) => q.id === activeCardId);
        if (activeIdx !== -1) insertAt = activeIdx + 1;
      }
      next.splice(insertAt, 0, newBlock);
      return { ...prev, questions: next };
    });
    setHasManualEdits(true);
    setActiveCardId(newBlock.id);
    setTimeout(() => {
      cardRefs.current[newBlock.id]?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 40);
  };

  const handleJumpNextNoKey = () => {
    const ids = liveStats.unkeyedIds;
    if (ids.length === 0) return;
    const targetId = ids[noKeyCursor % ids.length];
    setActiveCardId(targetId);
    setNoKeyCursor((prev) => (prev + 1) % ids.length);
    setTimeout(() => {
      cardRefs.current[targetId]?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 40);
  };

  const resolvedTitle =
    workingDraft.title || suggestedFileTitle || defaultTitle || "Imported Quiz / Exam";
  const hasParsedItems = workingDraft.questions.length > 0;
  let questionDisplayCounter = 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5 animate-fade-in">
      <div className="w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl animate-scale-up">
        {/* Hidden File Input (always mounted so header Upload works in Focus mode) */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.pdf,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,image/jpeg,image/png,image/webp,text/plain"
          onChange={(e) => {
            if (e.target.files?.[0]) handleFileSelect(e.target.files[0]);
            e.target.value = "";
          }}
          className="hidden"
        />

        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-heading truncate">
                {allowImportToBuilder ? "Import Quiz / Exam Draft" : "Exam Draft → Google Forms"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {sourceFileName
                  ? `Editing ${sourceFileName}${aiProviderNote ? ` · AI: ${aiProviderNote}` : " · Click any option to set Answer Keys or click a card to edit"}`
                  : "Upload .docx, PDF, worksheet photo, or paste text — then fine-tune cards or AI Auto-Key before exporting."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!showRawPane && (
              <button
                type="button"
                disabled={isReadingFile || Boolean(isAiBusy)}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isAiBusy === "parse" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-600" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                )}
                <span className="hidden sm:inline">Upload File</span>
              </button>
            )}

            {hasParsedItems && (
              <button
                type="button"
                onClick={() => setShowRawPane((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                {showRawPane ? (
                  <>
                    <PanelLeftClose className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span>Focus Editor</span>
                  </>
                ) : (
                  <>
                    <PanelLeftOpen className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span>Show Raw Draft</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Adaptive Body: Split (Raw + Live Editor) OR Full-Width Focus Editor */}
        <div
          className={`flex-1 min-h-0 grid grid-cols-1 overflow-hidden ${
            showRawPane ? "lg:grid-cols-12" : ""
          }`}
        >
          {/* Left Pane: Raw Upload & Text Draft */}
          {showRawPane && (
            <div className="lg:col-span-5 min-h-0 flex flex-col p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
              {/* Upload Bar + Quick Actions */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer?.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
                }}
                className={`rounded-xl border-2 border-dashed px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                  isDragging
                    ? "border-brand-500 bg-brand-50/50 dark:bg-brand-950/30"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                    {isAiBusy === "parse"
                      ? "AI is reading & structuring exam..."
                      : isReadingFile
                      ? "Extracting text..."
                      : sourceFileName
                      ? `Loaded: ${sourceFileName}`
                      : "Drop .docx, .pdf, photo, or .txt here"}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {aiEnabled
                      ? "Supports Word, PDF, worksheet photos, or paste below"
                      : "Or paste your numbered draft below"}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isReadingFile || Boolean(isAiBusy)}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>Upload</span>
                  </button>
                  {aiEnabled && draftText.trim().length > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(isAiBusy)}
                      onClick={handleAiCleanDraft}
                      title="Use AI to fix messy formatting, tables, or inline choices"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isAiBusy === "parse" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      <span>{isAiBusy === "parse" ? "Cleaning..." : "AI Clean"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    Load Sample
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleTemplate}
                    title="Download sample .txt format guide"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  {draftText && (
                    <button
                      type="button"
                      onClick={handleClearDraft}
                      title="Clear draft"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:text-red-500 text-slate-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Safe Sync Guard Banner */}
              {rawTextDirty && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                    Raw text changed — live edits are preserved.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      applyParsedDraft(draftText, suggestedFileTitle || defaultTitle, {
                        autoFocusEditor: false
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Re-parse Draft</span>
                  </button>
                </div>
              )}

              {/* Textarea */}
              <textarea
                value={draftText}
                onChange={(e) => handleRawTextChange(e.target.value)}
                placeholder={`Paste your organized quiz or exam here...\n\n1. What is 2 + 2? (1 pt)\nA. 3\n*B. 4\nC. 5\n\n2. Explain photosynthesis. [Essay] (5 pts)`}
                className="flex-1 min-h-[200px] w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/60 p-3.5 text-xs font-mono text-slate-800 dark:text-slate-100 leading-relaxed outline-none focus:border-brand-500"
              />

              {/* Quick Format Hints */}
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span><strong>Questions:</strong> <code>1.</code> <code>Q1:</code> <code>Problem 1:</code></span>
                <span><strong>Keys:</strong> <code>*B.</code>, bold, <code>Answer: B</code>, or bottom <code>ANSWER KEY</code></span>
                <span><strong>Tags:</strong> <code>(2 pts)</code> <code>[Short Answer]</code> <code>[Essay]</code></span>
              </div>
            </div>
          )}

          {/* Right / Full-Width Pane: Live Interactive Form Editor */}
          <div
            onClick={() => setActiveCardId(null)}
            className={`${
              showRawPane ? "lg:col-span-7" : ""
            } min-h-0 flex flex-col bg-slate-100/70 dark:bg-slate-950/50 overflow-hidden`}
          >
            {/* Sticky Quick Polish & Stats Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 px-4 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                  {liveStats.questionCount}{" "}
                  {liveStats.questionCount === 1 ? "Question" : "Questions"}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300">
                  {liveStats.totalPoints} pts
                </span>
                {liveStats.sectionCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    {liveStats.sectionCount}{" "}
                    {liveStats.sectionCount === 1 ? "Section" : "Sections"}
                  </span>
                )}
                {!hasManualEdits && workingDraft.answerKeyAppliedCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                    Key Matched ({workingDraft.answerKeyAppliedCount})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                {aiEnabled && draftText.trim().length > 0 && !showRawPane && (
                  <button
                    type="button"
                    disabled={Boolean(isAiBusy)}
                    onClick={handleAiCleanDraft}
                    title="Re-structure raw draft with AI"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isAiBusy === "parse" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wand2 className="h-3 w-3" />
                    )}
                    <span>{isAiBusy === "parse" ? "Cleaning..." : "AI Clean"}</span>
                  </button>
                )}

                {aiEnabled && liveStats.unkeyedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(isAiBusy)}
                    onClick={handleAiAutoKey}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isAiBusy === "autokey" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    <span>
                      {isAiBusy === "autokey"
                        ? autoKeyProgress.total > 0
                          ? `Solving ${autoKeyProgress.done}/${autoKeyProgress.total}...`
                          : "Solving Keys..."
                        : `AI Auto-Key (${liveStats.unkeyedIds.length})`}
                    </span>
                  </button>
                )}

                {liveStats.aiKeyCount > 0 && (
                  <button
                    type="button"
                    onClick={handleConfirmAllAiKeys}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <CheckCheck className="h-3 w-3" />
                    <span>Confirm AI Keys ({liveStats.aiKeyCount})</span>
                  </button>
                )}

                {liveStats.unkeyedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleJumpNextNoKey}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-3 w-3" />
                    <span>Next No Key ({liveStats.unkeyedIds.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleInsertBlock("multipleChoice")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Plus className="h-3 w-3 text-brand-600 dark:text-brand-400" />
                  <span>Question</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertBlock("section")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Plus className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                  <span>Section</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertBlock("info")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Plus className="h-3 w-3 text-slate-500" />
                  <span>Passage</span>
                </button>
              </div>
            </div>

            {/* Scrollable Form Cards */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              <div className={`space-y-3 ${showRawPane ? "" : "max-w-3xl mx-auto"}`}>
                {/* Live Missing Key / Parser Checks Banner */}
                {liveStats.unkeyedIds.length > 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Quick Checks ({liveStats.unkeyedIds.length} unkeyed{" "}
                          {liveStats.unkeyedIds.length === 1 ? "item" : "items"})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleJumpNextNoKey}
                        className="text-[11px] font-bold text-amber-800 dark:text-amber-200 underline cursor-pointer"
                      >
                        Jump to next →
                      </button>
                    </div>
                    {!hasManualEdits && workingDraft.warnings.length > 0 ? (
                      <ul className="list-disc pl-5 text-[11px] text-amber-800 dark:text-amber-200 space-y-0.5">
                        {workingDraft.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-amber-800 dark:text-amber-200">
                        Click any option row (A–D) directly on a card to set its correct answer, or use <strong>Next No Key</strong> above.
                      </p>
                    )}
                  </div>
                )}

                {!hasParsedItems ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="py-16 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/50 px-6 space-y-3"
                  >
                    <Sparkles className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      No questions detected yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Upload a <strong>.docx / .txt</strong> file, paste your draft on the left, click <strong>Load Sample</strong>, or start adding questions directly below.
                    </p>
                    <div className="pt-1 flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleInsertBlock("multipleChoice")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add First Question</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Editable Form Header Card */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-4 border-t-purple-600 shadow-2xs space-y-2"
                    >
                      <input
                        type="text"
                        value={workingDraft.title}
                        onChange={(e) => {
                          setWorkingDraft((prev) => ({ ...prev, title: e.target.value }));
                          setHasManualEdits(true);
                        }}
                        placeholder={suggestedFileTitle || defaultTitle || "Quiz / Exam Title"}
                        className="w-full text-base sm:text-lg font-bold text-slate-900 dark:text-white bg-transparent border-b border-transparent focus:border-slate-200 dark:focus:border-slate-700 pb-0.5 outline-none"
                      />
                      <textarea
                        rows={1}
                        value={workingDraft.description}
                        onChange={(e) => {
                          setWorkingDraft((prev) => ({
                            ...prev,
                            description: e.target.value
                          }));
                          setHasManualEdits(true);
                        }}
                        placeholder="Add form description or general exam directions (optional)..."
                        className="w-full text-xs text-slate-600 dark:text-slate-300 bg-transparent border-b border-transparent focus:border-slate-200 dark:focus:border-slate-700 pb-0.5 outline-none resize-none"
                      />
                    </div>

                    {/* Interactive Focus Cards */}
                    {workingDraft.questions.map((q, idx) => {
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
                          totalItems={workingDraft.questions.length}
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

                    {/* Bottom Quick Add Strip */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="pt-2 flex flex-wrap items-center justify-center gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleInsertBlock("multipleChoice")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 hover:border-brand-400 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                        <span>Add Question</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInsertBlock("section")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 hover:border-indigo-400 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>Add Section</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          {allowImportToBuilder && existingQuestionCount > 0 ? (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">
              <button
                type="button"
                onClick={() => setImportMode("append")}
                className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                  importMode === "append"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                Append to Existing
              </button>
              <button
                type="button"
                onClick={() => setImportMode("replace")}
                className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                  importMode === "replace"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                Replace Existing
              </button>
            </div>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">
              {aiProviderNote
                ? `AI-assisted (${aiProviderNote}) · Zero storage uploads`
                : hasManualEdits
                  ? "Live edits active · 100% browser-based (zero AI / zero storage uploads)"
                  : "100% browser-based parser (no external AI calls)"}
            </span>
          )}

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>

            {onExportToGoogleForms && (
              <button
                type="button"
                disabled={!hasParsedItems}
                onClick={() =>
                  onExportToGoogleForms({
                    title: resolvedTitle,
                    description: workingDraft.description,
                    questions: workingDraft.questions
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-800 dark:text-purple-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Export to Google Forms</span>
              </button>
            )}

            {allowImportToBuilder && onImportToBuilder && (
              <button
                type="button"
                disabled={!hasParsedItems}
                onClick={() =>
                  onImportToBuilder({
                    title: workingDraft.title || suggestedFileTitle,
                    description: workingDraft.description,
                    questions: workingDraft.questions.map(
                      ({ answerKeyMissing, aiKeyGenerated, ...rest }) => rest
                    ),
                    replaceExisting:
                      existingQuestionCount > 0 && importMode === "replace"
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Import into Quiz Builder ({liveStats.questionCount})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}