import React, { useState, useEffect, useRef, useMemo } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import ReactDOM from "react-dom";

// React 19 Polyfill for ReactQuill (findDOMNode was removed in React 19)
if (typeof window !== "undefined" && !ReactDOM.findDOMNode) {
  ReactDOM.findDOMNode = (componentOrElement) => {
    if (!componentOrElement) return null;
    if (componentOrElement instanceof HTMLElement) return componentOrElement;
    if (componentOrElement.current instanceof HTMLElement) return componentOrElement.current;
    return null;
  };
}

import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import { db } from "../firebase/config";
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  addDoc,
  serverTimestamp
} from "firebase/firestore";
import { cachedQuery, invalidateCache } from "../utils/firestoreCache";
import { useAuth } from "../context/AuthContext";
import { toast, confirmDialog } from "../context/FeedbackContext";
import {
  formatStudentName,
  formatDisplayName,
  formatFriendlyDate,
  getDateTileParts,
  formatTime12Hour,
  getStudentInitials,
  shiftYmdDate,
  getCompactDayPills
} from "../utils/helpers";
import {
  ArrowLeft,
  ArrowRight,
  Users,
  ClipboardCheck,
  BookOpen,
  Search,
  UserPlus,
  UserMinus,
  Calendar,
  Check,
  Clock,
  X,
  Save,
  AlertCircle,
  Sparkles,
  CheckCircle,
  Building2,
  Pencil,
  FileText,
  FileCheck,
  Trash2,
  Plus,
  ListChecks,
  ShieldCheck,
  AlertTriangle,
  Flag,
  FolderKanban,
  ExternalLink,
  Table,
  Download,
  FileUp,
  FolderPlus,
  Type,
  FileSpreadsheet,
  Paperclip,
  CheckSquare,
  Eye,
  Copy,
  GripHorizontal,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  RefreshCw,
  MoreVertical,
  ImagePlus,
  Image as ImageIcon,
  Archive,
  Loader2,
  MessageSquare,
  XCircle
} from "lucide-react";
import TaskStudentView from "../components/TaskStudentView";
import ClassLessonPlanTab from "../components/ClassLessonPlanTab";
import ImageAnnotationCanvas from "../components/ImageAnnotationCanvas";
import RichTextInput from "../components/RichTextInput";
import RichTextDisplay from "../components/RichTextDisplay";
import VocabGradingGuide from "../components/VocabGradingGuide";
import SmartMediaPicker from "../components/SmartMediaPicker";
import ExamDraftImportModal from "../components/ExamDraftImportModal";
import GoogleFormsExportModal from "../components/GoogleFormsExportModal";
import {
  isRichTextEmpty,
  richTextToPlainPreview,
  sanitizeRichHtml
} from "../utils/richTextUtils";
import {
  VOCAB_LETTER_GRADES,
  VOCAB_WORD_QUICK_NOTES,
  DEFAULT_VOCAB_COMMENT_TEMPLATES,
  getVocabGradeConfig,
  getVocabGradeBucket,
  normalizeVocabSentenceStatus,
  summarizeVocabSentences,
  resolveTeacherVocabTemplates
} from "../utils/vocabGradingUtils";
import {
  extractYmdInManila,
  filterAndSortGradedVocabSubmissions,
  formatLessonPagesPillText,
  getVocabArchiveStudents,
  groupVocabSubmissionsByDate,
  parseVocabSentenceItems,
  truncateVocabPreviewText
} from "../utils/vocabArchiveUtils";
import {
  DEFAULT_MEDIA_GRACE_DAYS,
  MAX_SUBMISSION_FILES,
  MAX_TASK_REFERENCE_FILES,
  MAX_QUESTION_REFERENCE_FILES,
  TEACHER_REFERENCE_ACCEPT_ATTR,
  getTermFileExpirationDate,
  formatShortDateUtc,
  normalizeFileUploadAnswer,
  isImageAttachment,
  isPdfAttachment,
  isDocxAttachment,
  formatFileSize,
  isMediaExpired,
  extractR2KeyFromUrlOrMeta,
  collectQuestionMediaKeys,
  collectSubmissionMediaKeys,
  collectTaskMediaKeys
} from "../utils/mediaUtils";
import {
  isMediaWorkerConfigured,
  uploadMediaToR2,
  importImageUrlToR2,
  deleteMediaFromR2
} from "../utils/mediaUploadService";
import {
  MIN_MATCHING_PAIRS,
  MAX_MATCHING_PAIRS,
  MAX_MATCHING_DISTRACTORS,
  createDefaultMatchingPairs,
  gradeMatchingQuestion
} from "../utils/matchingUtils";
import {
  DEPED_WEIGHT_PROFILES,
  TRIMESTER_KEYS,
  detectSubjectWeightProfile,
  getTermFromDate,
  buildTermGradeSheet,
  buildSummaryGradeSheet
} from "../utils/eClassRecordUtils";
import { exportEClassRecordToExcel } from "../utils/eClassRecordExcel";
import {
  DEFAULT_ACADEMIC_CALENDAR,
  TRIMESTER_TERM_LABELS,
  TRIMESTER_EXAM_CATEGORIES,
  normalizeTermLabel,
  termKeyToLabel,
  getDefaultTermForExamCategory,
  getDefaultExamCategoryForTerm,
  getTodayManilaYmd,
  getActiveTermKey,
  getActiveTermLabel,
  doesTermMatchFilter,
  resolveExamTermLabel
} from "../utils/academicCalendar";
import { loadAcademicCalendar } from "../utils/academicCalendarService";
import {
  isNonGradedBlock,
  getGradedQuestions,
  calculateTaskQuizPoints,
  IMAGE_BLOCK_SIZE_OPTIONS,
  getImageBlockSizeClasses,
  formatTaskModeLabel,
  buildUnifiedAssignmentRows
} from "../utils/taskStudioUtils";

const CURRENT_ACADEMIC_YEAR = "SY 2026-2027";

const DEFAULT_CLASSROOM_TAB_ORDER = [
  "attendance",
  "vocabularies",
  "exams",
  "lesson-plans",
  "tasks",
  "record",
  "roster"
];

function normalizeClassroomTabOrder(rawOrder) {
  if (!Array.isArray(rawOrder) || rawOrder.length === 0) {
    return [...DEFAULT_CLASSROOM_TAB_ORDER];
  }
  const validSet = new Set(DEFAULT_CLASSROOM_TAB_ORDER);
  const seen = new Set();
  const cleaned = [];
  for (const id of rawOrder) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      cleaned.push(id);
    }
  }
  for (const id of DEFAULT_CLASSROOM_TAB_ORDER) {
    if (!seen.has(id)) cleaned.push(id);
  }
  return cleaned;
}

const questionTypeLabels = {
  multipleChoice: { label: "Multiple Choice", color: "brand" },
  checkboxes: { label: "Checkboxes (Multi-Select)", color: "purple" },
  identification: { label: "Identification", color: "teal" },
  matching: { label: "Matching Activity", color: "amber" },
  vocabulary: { label: "Vocabulary (Legacy)", color: "amber" },
  essay: { label: "Essay", color: "indigo" },
  fileUpload: { label: "File / Link Upload", color: "emerald" },
  section: { label: "Section Header", color: "slate" },
  info: { label: "Text Block", color: "slate" },
  image: { label: "Image / Diagram", color: "sky" }
};

const STANDARD_PILLARS = [
  { core: 'Math', added: 'MAPEH' },
  { core: 'Science', added: 'TLE' },
  { core: 'English', added: 'Literature' },
  { core: 'Social Science', added: 'Values' }
];

// Map numbers and common characters to unicode superscripts and subscripts
const SUPERSCRIPT_MAP = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ', 'y': 'ʸ', 'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ'
};

const SUBSCRIPT_MAP = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ', 'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ'
};

function toUnicodeSuperscript(str) {
  return String(str).split('').map(c => SUPERSCRIPT_MAP[c] || c).join('');
}

function toUnicodeSubscript(str) {
  return String(str).split('').map(c => SUBSCRIPT_MAP[c] || c).join('');
}

function convertHtmlToFormattedText(html) {
  if (!html) return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Convert all <sup> and elements with vertical-align:super to unicode superscripts
    const sups = doc.querySelectorAll('sup, [style*="vertical-align: super"], [style*="vertical-align:super"], [style*="mso-text-raise"]');
    sups.forEach(el => {
      el.textContent = toUnicodeSuperscript(el.textContent);
    });

    // Convert all <sub> and elements with vertical-align:sub to unicode subscripts
    const subs = doc.querySelectorAll('sub, [style*="vertical-align: sub"], [style*="vertical-align:sub"]');
    subs.forEach(el => {
      el.textContent = toUnicodeSubscript(el.textContent);
    });

    // Convert caret exponents like x^2 to x² if any remain in text
    let text = doc.body.textContent || '';
    text = text.replace(/\^([0-9a-zA-Z+-]+)/g, (_, exp) => toUnicodeSuperscript(exp));

    return text;
  } catch (err) {
    return html;
  }
}

// Function to register custom matchers on Quill clipboard to preserve superscripts, exponents, math, and styles
function addQuillCustomMatchers(quill) {
  if (!quill || !quill.clipboard || quill._hasCustomMatchers) return;
  quill._hasCustomMatchers = true;

  // Match elements with inline styles (from Microsoft Word, Google Docs, web pages)
  const styledTags = ['span', 'p', 'div', 'font', 'section', 'li', 'b', 'strong', 'i', 'em', 'u'];
  styledTags.forEach(tag => {
    quill.clipboard.addMatcher(tag, (node, delta) => {
      const style = node.getAttribute('style') || '';
      const vAlign = node.style?.verticalAlign || '';

      if (vAlign === 'super' || /vertical-align:\s*super/i.test(style) || /mso-text-raise/i.test(style)) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), script: 'super' };
        });
      } else if (vAlign === 'sub' || /vertical-align:\s*sub/i.test(style)) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), script: 'sub' };
        });
      }

      if (node.style?.fontWeight === 'bold' || /font-weight:\s*(bold|[6-9]00)/i.test(style)) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), bold: true };
        });
      }
      if (node.style?.fontStyle === 'italic' || /font-style:\s*italic/i.test(style)) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), italic: true };
        });
      }
      if (/text-decoration(-line)?:\s*underline/i.test(style) || (node.style?.textDecoration && node.style.textDecoration.includes('underline'))) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), underline: true };
        });
      }
      if (/text-decoration(-line)?:\s*line-through/i.test(style) || (node.style?.textDecoration && node.style.textDecoration.includes('line-through'))) {
        delta.ops.forEach(op => {
          op.attributes = { ...(op.attributes || {}), strike: true };
        });
      }
      return delta;
    });
  });

  // Preserve links
  quill.clipboard.addMatcher('a', (node, delta) => {
    const href = node.getAttribute('href');
    if (href) {
      delta.ops.forEach(op => {
        op.attributes = { ...(op.attributes || {}), link: href };
      });
    }
    return delta;
  });

  // Explicit matchers for native <sup> and <sub>
  quill.clipboard.addMatcher('sup', (node, delta) => {
    delta.ops.forEach(op => {
      op.attributes = { ...(op.attributes || {}), script: 'super' };
    });
    return delta;
  });

  quill.clipboard.addMatcher('sub', (node, delta) => {
    delta.ops.forEach(op => {
      op.attributes = { ...(op.attributes || {}), script: 'sub' };
    });
    return delta;
  });

  // Convert caret exponents like x^2 or 2^5 in plain text into real superscripts
  quill.clipboard.addMatcher(Node.TEXT_NODE, (node, delta) => {
    const text = node.data || '';
    if (!/\^([0-9a-zA-Z+-]+)/.test(text)) return delta;

    const newOps = [];
    const regex = /(\^([0-9a-zA-Z+-]+))/g;
    let lastIdx = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        newOps.push({ insert: text.slice(lastIdx, match.index) });
      }
      newOps.push({ insert: match[2], attributes: { script: 'super' } });
      lastIdx = regex.lastIndex;
    }
    if (lastIdx < text.length) {
      newOps.push({ insert: text.slice(lastIdx) });
    }
    return { ops: newOps };
  });
}

export default function ClassDashboard() {
  const { classId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();

  const fetchedTabsRef = useRef({});

  useEffect(() => {
    fetchedTabsRef.current = {};
    setHasLoadedGradedVocab(false);
    setRawGradedVocabSubmissions([]);
    setGradedVocabDateFilter("");
    setGradedVocabRangeFilter("7days");
    setVocabArchiveSearch("");
    setVocabArchiveStudentFilter("ALL");
    setVocabArchiveSortBy("date");
    setVisibleGradedVocabCount(20);
    setExpandedVocabCardIds({});
    setVocabSubmissionsTab("pending");
    setEditingHistoryVocabKey(null);
    setHistoryVocabInput("");
  }, [classId]);

  // Tab State: 'attendance' | 'vocabularies' | 'exams' | 'lesson-plans' | 'tasks' | 'record' | 'roster'
  const currentTabParam = searchParams.get("tab") || "attendance";
  const [activeTab, setActiveTab] = useState(currentTabParam);

  // Sync activeTab when URL search query param changes
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam && DEFAULT_CLASSROOM_TAB_ORDER.includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // Personalized Draggable Tab Order (localStorage + Firestore profile sync)
  const tabOrderStorageKey = user?.id
    ? `wsi_classroom_tab_order_${user.id}`
    : "wsi_classroom_tab_order";
  const userTabOrderJson = JSON.stringify(user?.classroomTabOrder || null);

  const [tabOrder, setTabOrder] = useState(() => {
    if (Array.isArray(user?.classroomTabOrder) && user.classroomTabOrder.length > 0) {
      return normalizeClassroomTabOrder(user.classroomTabOrder);
    }
    try {
      const saved = localStorage.getItem(tabOrderStorageKey);
      if (saved) return normalizeClassroomTabOrder(JSON.parse(saved));
    } catch {
      // Ignore storage error
    }
    return [...DEFAULT_CLASSROOM_TAB_ORDER];
  });
  const [draggedTabId, setDraggedTabId] = useState(null);
  const [dragOverTabId, setDragOverTabId] = useState(null);

  useEffect(() => {
    const remoteOrder = JSON.parse(userTabOrderJson);
    if (Array.isArray(remoteOrder) && remoteOrder.length > 0) {
      const normalized = normalizeClassroomTabOrder(remoteOrder);
      setTabOrder(normalized);
      try {
        localStorage.setItem(tabOrderStorageKey, JSON.stringify(normalized));
      } catch {
        // Ignore storage error
      }
      return;
    }
    try {
      const saved = localStorage.getItem(tabOrderStorageKey);
      if (saved) {
        setTabOrder(normalizeClassroomTabOrder(JSON.parse(saved)));
      }
    } catch {
      // Ignore storage error
    }
  }, [tabOrderStorageKey, userTabOrderJson]);

  const persistTabOrder = async (nextOrder) => {
    setTabOrder(nextOrder);
    try {
      localStorage.setItem(tabOrderStorageKey, JSON.stringify(nextOrder));
    } catch {
      // Ignore storage error
    }
    if (user?.id) {
      try {
        await updateDoc(doc(db, "users", user.id), { classroomTabOrder: nextOrder });
      } catch (err) {
        console.warn("Could not sync classroom tab order to Firestore:", err);
      }
    }
  };

  const handleTabDragStart = (e, tabId) => {
    setDraggedTabId(tabId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", tabId);
  };

  const handleTabDragOver = (e, tabId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverTabId !== tabId) {
      setDragOverTabId(tabId);
    }
  };

  const handleTabDrop = async (e, targetTabId) => {
    e.preventDefault();
    const sourceId = draggedTabId || e.dataTransfer.getData("text/plain");
    setDraggedTabId(null);
    setDragOverTabId(null);

    if (!sourceId || sourceId === targetTabId) return;

    const current = normalizeClassroomTabOrder(tabOrder);
    const fromIdx = current.indexOf(sourceId);
    const toIdx = current.indexOf(targetTabId);
    if (fromIdx === -1 || toIdx === -1) return;

    const nextOrder = [...current];
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);

    await persistTabOrder(nextOrder);
    toast.success("Tab order saved!");
  };

  const handleTabDragEnd = () => {
    setDraggedTabId(null);
    setDragOverTabId(null);
  };

  const isCustomTabOrder = tabOrder.some(
    (id, idx) => id !== DEFAULT_CLASSROOM_TAB_ORDER[idx]
  );

  const handleResetTabOrder = async () => {
    await persistTabOrder([...DEFAULT_CLASSROOM_TAB_ORDER]);
    toast.info("Classroom tabs reset to default order.");
  };

  // Class Info State
  const [classInfo, setClassInfo] = useState({ name: "Loading Class...", grade: "", subject: "" });

  // Roster State (Tab 6)
  const [classStudents, setClassStudents] = useState([]);
  const [isRosterLoading, setIsRosterLoading] = useState(true);
  const [rosterSearchQuery, setRosterSearchQuery] = useState("");

  // Roster Enrollment Modal State
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
  const [masterStudents, setMasterStudents] = useState([]);
  const [enrollSearchTerm, setEnrollSearchTerm] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [enrollSuccessMessage, setEnrollSuccessMessage] = useState("");
  const [enrollError, setEnrollError] = useState("");
  const [isEnrolling, setIsEnrolling] = useState(false);

  // Safe helper to normalize vocabularyWords into an array of strings
  const parseVocabArray = (rawVocab) => {
    if (Array.isArray(rawVocab)) return rawVocab.filter(Boolean);
    if (typeof rawVocab === "string" && rawVocab.trim()) {
      return rawVocab.split(",").map(w => w.trim()).filter(Boolean);
    }
    return [];
  };

  // Safe helper to format sentences (array of objects/strings or raw string) into clean plain preview text for cards
  const formatSentencesText = (rawSentences) => {
    if (!rawSentences) return "No sentences submitted.";
    if (typeof rawSentences === "string") {
      return richTextToPlainPreview(rawSentences, 180) || "No sentences submitted.";
    }
    if (Array.isArray(rawSentences)) {
      return (
        rawSentences
          .map((item) => {
            if (!item) return "";
            if (typeof item === "string") return richTextToPlainPreview(item, 100);
            if (typeof item === "object") {
              const wordPrefix = item.word ? `[${item.word}] ` : "";
              const rawText = item.sentence || item.text || item.content || "";
              const plainText = rawText
                ? richTextToPlainPreview(rawText, 100)
                : Object.values(item)
                    .filter((v) => typeof v === "string")
                    .map((v) => richTextToPlainPreview(v, 80))
                    .join(" ");
              return plainText ? `${wordPrefix}${plainText}` : "";
            }
            return richTextToPlainPreview(String(item), 100);
          })
          .filter(Boolean)
          .join(" ") || "No sentences submitted."
      );
    }
    return richTextToPlainPreview(String(rawSentences), 180) || "No sentences submitted.";
  };

  const todayStr = getTodayManilaYmd();

  // Attendance State (Tab 1)
  const [attendanceDate, setAttendanceDate] = useState(todayStr);
  const [attendance, setAttendance] = useState({});
  const [topic, setTopic] = useState("");
  const [pages, setPages] = useState("");
  const [vocabularyWords, setVocabularyWords] = useState([]);
  const [newVocabWordInput, setNewVocabWordInput] = useState("");
  const [attendanceSearchQuery, setAttendanceSearchQuery] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isAttendanceLoading, setIsAttendanceLoading] = useState(false);
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  const [existingSessionId, setExistingSessionId] = useState(null);
  const [attendanceSuccessToast, setAttendanceSuccessToast] = useState(false);
  const [isLessonLogExpanded, setIsLessonLogExpanded] = useState(true);
  const [isRollCallMenuOpen, setIsRollCallMenuOpen] = useState(false);
  const rollCallMenuRef = useRef(null);

  // Vocabularies State (Tab 2)
  const [vocabularies, setVocabularies] = useState([]);
  const [isVocabLoading, setIsVocabLoading] = useState(false);
  const [isBuildingVocab, setIsBuildingVocab] = useState(false);
  const [vocabPublishSuccess, setVocabPublishSuccess] = useState(false);

  // Vocab Form States
  const [vocabTitle, setVocabTitle] = useState("");
  const [vocabDescription, setVocabDescription] = useState("");
  const [vocabDueDate, setVocabDueDate] = useState("");
  const [vocabWordsInput, setVocabWordsInput] = useState("");

  // Vocab Micro-Grading Modal States
  const [selectedVocabAssignment, setSelectedVocabAssignment] = useState(null);
  const [selectedStudentVocab, setSelectedStudentVocab] = useState(null);
  const [modalSentences, setModalSentences] = useState([]); // micro-grading array
  const [isVocabModalOpen, setIsVocabModalOpen] = useState(false);
  const [isGradingVocab, setIsGradingVocab] = useState(false);

  // Vocabularies & Submissions State (Tab 2)
  const [rawClassSessionsHistory, setRawClassSessionsHistory] = useState([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyRangeFilter, setHistoryRangeFilter] = useState("7days");
  const [historyDateFilter, setHistoryDateFilter] = useState("");
  const [pendingVocabSubmissions, setPendingVocabSubmissions] = useState([]);
  const [isPendingVocabLoading, setIsPendingVocabLoading] = useState(false);
  const [selectedVocabSub, setSelectedVocabSub] = useState(null);
  const [vocabFeedbackInput, setVocabFeedbackInput] = useState("");
  const [vocabGradeInput, setVocabGradeInput] = useState("");
  const [isManualVocabGrade, setIsManualVocabGrade] = useState(false);
  const [showVocabGuide, setShowVocabGuide] = useState(false);
  const [isManagingVocabTemplates, setIsManagingVocabTemplates] = useState(false);
  const [teacherVocabTemplates, setTeacherVocabTemplates] = useState(() =>
    resolveTeacherVocabTemplates(user?.vocabCommentTemplates)
  );
  const [newVocabTemplateInput, setNewVocabTemplateInput] = useState("");
  const [isSavingVocabTemplates, setIsSavingVocabTemplates] = useState(false);

  useEffect(() => {
    setTeacherVocabTemplates(resolveTeacherVocabTemplates(user?.vocabCommentTemplates));
  }, [user?.vocabCommentTemplates]);

  // Graded Vocab Submissions Archive State (Tab 2)
  const [rawGradedVocabSubmissions, setRawGradedVocabSubmissions] = useState([]);
  const [gradedVocabRangeFilter, setGradedVocabRangeFilter] = useState("7days"); // "7days" | "30days" | "all"
  const [gradedVocabDateFilter, setGradedVocabDateFilter] = useState("");
  const [vocabArchiveSearch, setVocabArchiveSearch] = useState("");
  const [vocabArchiveStudentFilter, setVocabArchiveStudentFilter] = useState("ALL");
  const [vocabArchiveSortBy, setVocabArchiveSortBy] = useState("date"); // "date" | "student"
  const [visibleGradedVocabCount, setVisibleGradedVocabCount] = useState(20);
  const [expandedVocabCardIds, setExpandedVocabCardIds] = useState({});
  const [isGradedVocabLoading, setIsGradedVocabLoading] = useState(false);
  const [hasLoadedGradedVocab, setHasLoadedGradedVocab] = useState(false);
  const [vocabSubmissionsTab, setVocabSubmissionsTab] = useState("pending"); // "pending" | "graded"
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(12);
  const [editingHistoryVocabKey, setEditingHistoryVocabKey] = useState(null);
  const [historyVocabInput, setHistoryVocabInput] = useState("");
  const [savingHistoryVocabKey, setSavingHistoryVocabKey] = useState(null);

  // Exams State (Tab 3) - Exam Scope Architecture
  const [exams, setExams] = useState([]);
  const [isExamsLoading, setIsExamsLoading] = useState(false);
  const [examPublishSuccess, setExamPublishSuccess] = useState(false);

  // Academic Term Calendar (Admin configurable in settings/academic_calendar)
  const [academicCalendar, setAcademicCalendar] = useState(DEFAULT_ACADEMIC_CALENDAR);
  const activeTermLabel = getActiveTermLabel(academicCalendar, todayStr);

  // Add Exam Modal State
  const [isAddExamModalOpen, setIsAddExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState(null);
  const [examCategory, setExamCategory] = useState(() =>
    getDefaultExamCategoryForTerm(getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr))
  );
  const [examQuarter, setExamQuarter] = useState(() => getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr));
  const [examEcrSlot, setExamEcrSlot] = useState("auto");
  const [examMaxScore, setExamMaxScore] = useState(50);
  const [examTitleCustom, setExamTitleCustom] = useState("");
  const [isSavingExam, setIsSavingExam] = useState(false);

  // Rapid 'Input Scores' Modal State
  const [isInputScoresModalOpen, setIsInputScoresModalOpen] = useState(false);
  const [selectedExamForScores, setSelectedExamForScores] = useState(null);
  const [objScoreInputs, setObjScoreInputs] = useState({});
  const [subjScoreInputs, setSubjScoreInputs] = useState({});
  const [scoresSearchQuery, setScoresSearchQuery] = useState("");
  const [isSavingScores, setIsSavingScores] = useState(false);
  const [examSubmissions, setExamSubmissions] = useState([]);
  const [isExamSubmissionsLoading, setIsExamSubmissionsLoading] = useState(false);
  const [examGradeSuccessToast, setExamGradeSuccessToast] = useState(false);

  // Tasks State (Tab 5 - E-Class Record Phase 1)
  const [tasks, setTasks] = useState([]);
  const [isTasksLoading, setIsTasksLoading] = useState(false);
  const [isBuildingTask, setIsBuildingTask] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [taskPublishSuccess, setTaskPublishSuccess] = useState(false);
  const [copiedTaskId, setCopiedTaskId] = useState(null);
  const [lastPublishedTaskId, setLastPublishedTaskId] = useState(null);
  const [copiedPublishLink, setCopiedPublishLink] = useState(false);
  const [isDraftImportModalOpen, setIsDraftImportModalOpen] = useState(false);
  const [draftImportMode, setDraftImportMode] = useState("builder"); // "builder" | "standalone"
  const [googleFormsExportData, setGoogleFormsExportData] = useState(null);

  const handleImportParsedDraft = ({ title, description, questions, replaceExisting }) => {
    if (!Array.isArray(questions) || questions.length === 0) return;
    if (title && !taskTitle.trim()) setTaskTitle(title);
    if (description && !taskDescription.trim()) setTaskDescription(description);
    setTaskQuestions((prev) =>
      replaceExisting ? questions : [...(prev || []), ...questions]
    );
    setActiveTaskQuestionId(questions[0].id);
    setTaskMode("inApp");
    setTaskBuilderStep("builder");
    setIsDraftImportModalOpen(false);
    const gradedImported = questions.filter(
      (q) => !["section", "info", "image"].includes(q.type)
    ).length;
    toast.success(`Imported ${gradedImported} question${gradedImported === 1 ? "" : "s"} into Quiz Builder!`);
  };

  // Task Form States
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskQuarter, setTaskQuarter] = useState(() => getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr));
  const [taskCategory, setTaskCategory] = useState("Written Task");
  const [taskMode, setTaskMode] = useState("external");
  const [taskExternalUrl, setTaskExternalUrl] = useState("");
  const [taskMaxScore, setTaskMaxScore] = useState(50);
  const [taskReferenceFiles, setTaskReferenceFiles] = useState([]);
  const [uploadingTaskRefFiles, setUploadingTaskRefFiles] = useState(false);
  const [uploadingQuestionRefId, setUploadingQuestionRefId] = useState(null);
  const [uploadingMatchingImgKey, setUploadingMatchingImgKey] = useState(null);
  const [taskQuestions, setTaskQuestions] = useState([]);
  const [activeTaskQuestionId, setActiveTaskQuestionId] = useState(null);
  const initialEditMediaKeysRef = useRef(new Set());
  const sessionUploadedMediaKeysRef = useRef(new Set());

  const trackUploadedBuilderMedia = (items) => {
    const list = Array.isArray(items) ? items : [items];
    list.forEach((item) => {
      const key = extractR2KeyFromUrlOrMeta(item);
      if (key) sessionUploadedMediaKeysRef.current.add(key);
    });
  };

  const cleanupRemovedBuilderMedia = (urlsOrMetas) => {
    const list = Array.isArray(urlsOrMetas) ? urlsOrMetas : [urlsOrMetas];
    const immediateDeletes = [];
    list.forEach((item) => {
      const key = extractR2KeyFromUrlOrMeta(item);
      if (!key) return;
      // Keys belonging to the live saved task are deferred until Publish so Cancel never breaks live tasks
      if (initialEditMediaKeysRef.current.has(key)) return;
      sessionUploadedMediaKeysRef.current.delete(key);
      immediateDeletes.push(key);
    });
    if (immediateDeletes.length > 0) {
      deleteMediaFromR2(immediateDeletes);
    }
  };
  const [isPreviewTaskModalOpen, setIsPreviewTaskModalOpen] = useState(false);
  const [previewTaskData, setPreviewTaskData] = useState(null);
  const [previewAnswers, setPreviewAnswers] = useState({});

  // Google Forms Link Modal State
  const [linkModal, setLinkModal] = useState({
    isOpen: false,
    quill: null,
    questionId: null,
    range: null,
    text: "",
    url: "",
    isEditing: false
  });
  const linkUrlInputRef = useRef(null);

  useEffect(() => {
    if (linkModal.isOpen) {
      setTimeout(() => {
        if (linkUrlInputRef.current) {
          linkUrlInputRef.current.focus();
          if (linkModal.url) {
            linkUrlInputRef.current.select();
          }
        }
      }, 60);
    }
  }, [linkModal.isOpen]);

  // Task Submissions & Grading State
  const [taskSubmissions, setTaskSubmissions] = useState([]);
  const [isTaskSubmissionsLoading, setIsTaskSubmissionsLoading] = useState(false);
  const [expandedTaskArchiveIds, setExpandedTaskArchiveIds] = useState({});
  const [assignmentsSubTab, setAssignmentsSubTab] = useState("assignments");
  const [assignmentsCategoryFilter, setAssignmentsCategoryFilter] = useState("all");
  const [isAssignmentsOverflowOpen, setIsAssignmentsOverflowOpen] = useState(false);
  const assignmentsOverflowRef = useRef(null);
  const [taskBuilderStep, setTaskBuilderStep] = useState("details");
  const [showManualOptionalFields, setShowManualOptionalFields] = useState(false);
  const [isGradingExternalTaskModalOpen, setIsGradingExternalTaskModalOpen] = useState(false);
  const [selectedExternalTaskSub, setSelectedExternalTaskSub] = useState(null);
  const [externalTaskScoreInput, setExternalTaskScoreInput] = useState("");
  const [isSavingExternalTaskGrade, setIsSavingExternalTaskGrade] = useState(false);

  const [isGradingQuizModalOpen, setIsGradingQuizModalOpen] = useState(false);
  const [selectedQuizSub, setSelectedQuizSub] = useState(null);
  const [manualQuizObjScores, setManualQuizObjScores] = useState({});
  const [manualQuizSubjScores, setManualQuizSubjScores] = useState({});
  const [quizFileAnnotations, setQuizFileAnnotations] = useState({});
  const [quizFileComments, setQuizFileComments] = useState({});
  const [uploadingQuestionImageId, setUploadingQuestionImageId] = useState(null);
  const [isSavingQuizGrade, setIsSavingQuizGrade] = useState(false);

  // Tasks & Exams Cards Quarter Filters & Quick Manual Score Recording State
  const [examsListQuarterFilter, setExamsListQuarterFilter] = useState(() =>
    getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr)
  );
  const [tasksListQuarterFilter, setTasksListQuarterFilter] = useState(() =>
    getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr)
  );
  const [isQuickScoreTaskModalOpen, setIsQuickScoreTaskModalOpen] = useState(false);
  const [editingManualTask, setEditingManualTask] = useState(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskCategory, setQuickTaskCategory] = useState("Written Task");
  const [quickTaskQuarter, setQuickTaskQuarter] = useState(() => getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr));
  const [quickTaskMaxScore, setQuickTaskMaxScore] = useState(20);
  const [quickTaskDate, setQuickTaskDate] = useState(todayStr);
  const [quickTaskDescription, setQuickTaskDescription] = useState("");
  const [isSavingQuickTask, setIsSavingQuickTask] = useState(false);

  // Rapid Task 'Input Scores' Modal State
  const [isTaskInputScoresModalOpen, setIsTaskInputScoresModalOpen] = useState(false);
  const [selectedTaskForScores, setSelectedTaskForScores] = useState(null);
  const [taskScoreInputs, setTaskScoreInputs] = useState({});
  const [taskScoresSearchQuery, setTaskScoresSearchQuery] = useState("");
  const [isSavingTaskScores, setIsSavingTaskScores] = useState(false);
  const [taskGradeSuccessToast, setTaskGradeSuccessToast] = useState(false);

  // E-Class Record State (Tab 6 — DepEd Order No. 15, s. 2026 Trimester)
  const [recordTerm, setRecordTerm] = useState(() => getTermFromDate(todayStr));
  const [recordWeightProfile, setRecordWeightProfile] = useState("core");
  const [includeVocabDiaryInPT, setIncludeVocabDiaryInPT] = useState(true);
  const [isExportingEClassExcel, setIsExportingEClassExcel] = useState(false);
  const [recordDataLoading, setRecordDataLoading] = useState(false);
  const [allClassExams, setAllClassExams] = useState([]);
  const [allClassTasks, setAllClassTasks] = useState([]);
  const [allClassExamSubs, setAllClassExamSubs] = useState([]);
  const [allClassTaskSubs, setAllClassTaskSubs] = useState([]);
  const [allClassVocabSubs, setAllClassVocabSubs] = useState([]);
  const [allClassDiaries, setAllClassDiaries] = useState([]);
  const [allClassSessions, setAllClassSessions] = useState([]);
  const [hoveredEcrInsert, setHoveredEcrInsert] = useState(null); // "ww" | "pt" | null
  const [ecrQuickAddCategory, setEcrQuickAddCategory] = useState(null); // "ww" | "pt" | null
  const [ecrQuickAddTitle, setEcrQuickAddTitle] = useState("");
  const [ecrQuickAddMaxScore, setEcrQuickAddMaxScore] = useState("20");
  const [isCreatingEcrCol, setIsCreatingEcrCol] = useState(false);
  const [ecrInlineDrafts, setEcrInlineDrafts] = useState({});
  const [savingEcrCellKey, setSavingEcrCellKey] = useState(null);
  const [editingEcrCol, setEditingEcrCol] = useState(null); // { id, title, maxScore }
  const [isUpdatingEcrCol, setIsUpdatingEcrCol] = useState(false);

  useEffect(() => {
    setRecordWeightProfile(
      detectSubjectWeightProfile(classInfo?.subject || "", classInfo?.name || "")
    );
  }, [classInfo?.subject, classInfo?.name]);

  useEffect(() => {
    loadAcademicCalendar().then((cal) => {
      setAcademicCalendar(cal);
      const activeKey = getActiveTermKey(cal, todayStr);
      const activeLabel = getActiveTermLabel(cal, todayStr);
      setRecordTerm(activeKey);
      setExamsListQuarterFilter(activeLabel);
      setTasksListQuarterFilter(activeLabel);
      setTaskQuarter(activeLabel);
      setQuickTaskQuarter(activeLabel);
      setExamQuarter(activeLabel);
      setExamCategory(getDefaultExamCategoryForTerm(activeLabel));
    });
  }, []);

  // Parse Class metadata from teacher's assignments
  useEffect(() => {
    if (!user || !classId) return;

    const matchedAsg = (user.assignments || []).find((asg) => {
      const g = asg.grade || asg.gradeLevel || "";
      const slug = `${g.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
      return slug === classId.toLowerCase() || g.toLowerCase() === classId.toLowerCase();
    });

    if (matchedAsg) {
      const g = matchedAsg.grade || matchedAsg.gradeLevel;
      setClassInfo({
        name: `${g} - ${matchedAsg.subject}`,
        grade: g,
        subject: matchedAsg.subject,
        startTime: matchedAsg.startTime,
        endTime: matchedAsg.endTime,
        daysOfWeek: matchedAsg.daysOfWeek
      });
    } else {
      const parts = classId.split("-");
      if (parts.length >= 2) {
        const subj = parts.pop();
        const gr = parts.join(" ");
        const formatGr = gr.charAt(0).toUpperCase() + gr.slice(1);
        const formatSubj = subj.charAt(0).toUpperCase() + subj.slice(1);
        setClassInfo({ name: `${formatGr} - ${formatSubj}`, grade: formatGr, subject: formatSubj });
      } else {
        setClassInfo({ name: classId, grade: classId, subject: "" });
      }
    }
  }, [user?.id, classId]);

  useEffect(() => {
    if (!classInfo?.name) return;
    window.dispatchEvent(
      new CustomEvent("wsi:classroom-header", {
        detail: { className: classInfo.name, classId }
      })
    );
  }, [classInfo?.name, classId]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent("wsi:classroom-header", { detail: null }));
    };
  }, []);

  useEffect(() => {
    if (!isRollCallMenuOpen) return;
    const handleClickOutside = (e) => {
      if (rollCallMenuRef.current && !rollCallMenuRef.current.contains(e.target)) {
        setIsRollCallMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isRollCallMenuOpen]);

  useEffect(() => {
    if (!isAssignmentsOverflowOpen) return;
    const handleClickOutside = (e) => {
      if (assignmentsOverflowRef.current && !assignmentsOverflowRef.current.contains(e.target)) {
        setIsAssignmentsOverflowOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isAssignmentsOverflowOpen]);

  const handleTabChange = (tabName) => {
    setActiveTab(tabName);
    setSearchParams({ tab: tabName });
  };

  // -------------------------------------------------------------
  // TAB 1: ROSTER LOGIC
  // -------------------------------------------------------------
  useEffect(() => {
    if (!classId || !user?.id || fetchedTabsRef.current["roster"]) return;
    loadClassRoster();
    fetchedTabsRef.current["roster"] = true;
  }, [classId, user?.id]);

  const loadClassRoster = async (forceRefresh = false) => {
    if (!classId || !user) return;
    setIsRosterLoading(true);
    try {
      const classTag = `${user.id}_${classId}`;
      const filtered = await cachedQuery(
        `class_roster_${classTag}`,
        async () => {
          // 1. Primary scoped query by enrolledClasses (reads only students in this class)
          const scopedSnap = await getDocs(
            query(collection(db, "users"), where("enrolledClasses", "array-contains", classTag))
          );
          if (!scopedSnap.empty) {
            return scopedSnap.docs.map((d) => d.data());
          }

          // 2. Fallback to teacher-enrolled students if classTag array-contains returned 0
          const teacherSnap = await getDocs(
            query(collection(db, "users"), where("enrolledTeachers", "array-contains", user.id))
          );
          const teacherStudents = teacherSnap.docs.map((d) => d.data());
          if (teacherStudents.length > 0) {
            return teacherStudents.filter((s) => {
              const hasClassTag = Array.isArray(s.enrolledClasses) && s.enrolledClasses.includes(classTag);
              if (s.enrolledClasses !== undefined) return hasClassTag;
              const matchesClass = s.classId === classId || (classInfo.grade && (s.gradeLevel === classInfo.grade || s.grade === classInfo.grade));
              return matchesClass;
            });
          }

          // Both enrollment array queries were empty. Only legacy teacherId can match.
          const legacySnap = await getDocs(
            query(collection(db, "users"), where("teacherId", "==", user.id))
          );
          return legacySnap.docs
            .map((d) => d.data())
            .filter((s) => {
              if (s.role !== "student") return false;
              const hasClassTag = Array.isArray(s.enrolledClasses) && s.enrolledClasses.includes(classTag);
              if (s.enrolledClasses !== undefined) return hasClassTag;
              const isEnrolledByTeacher = (Array.isArray(s.enrolledTeachers) && s.enrolledTeachers.includes(user.id)) || s.teacherId === user.id;
              const matchesClass = s.classId === classId || (classInfo.grade && (s.gradeLevel === classInfo.grade || s.grade === classInfo.grade));
              return isEnrolledByTeacher && matchesClass;
            });
        },
        { forceRefresh }
      );

      setClassStudents(filtered);
    } catch (e) {
      console.error("Error loading class roster:", e);
    } finally {
      setIsRosterLoading(false);
    }
  };

  const handleOpenEnrollModal = async () => {
    setIsEnrollModalOpen(true);
    setEnrollError("");
    setEnrollSuccessMessage("");
    try {
      const docs = await cachedQuery("all_students_schoolwide", async () => {
        const snap = await getDocs(
          query(collection(db, "users"), where("role", "==", "student"))
        );
        return snap.docs.map((d) => d.data());
      });
      setMasterStudents(docs);
      if (docs.length > 0) {
        setSelectedStudentId(docs[0].id);
      }
    } catch (err) {
      console.error("Error fetching master student list:", err);
    }
  };

  const handleEnrollSubmit = async (e) => {
    e.preventDefault();
    setEnrollError("");

    if (!selectedStudentId) {
      setEnrollError("Please select a student to enroll.");
      return;
    }

    setIsEnrolling(true);

    try {
      const studentRef = doc(db, "users", selectedStudentId);
      const classTag = `${user.id}_${classId}`;

      await updateDoc(studentRef, {
        enrolledClasses: arrayUnion(classTag),
        enrolledTeachers: arrayUnion(user.id)
      });
      invalidateCache(`class_roster_${classTag}`);
      invalidateCache(`teacher_students_${user.id}`);
      invalidateCache("all_students_schoolwide");
      setEnrollSuccessMessage("Student enrolled in classroom successfully!");

      setTimeout(() => {
        setIsEnrollModalOpen(false);
        setEnrollSuccessMessage("");
        setIsEnrolling(false);
        loadClassRoster(true);
      }, 1200);
    } catch (err) {
      setIsEnrolling(false);
      setEnrollError("Failed to enroll student: " + err.message);
    }
  };

  const handleUnenrollStudent = async (studentId, studentName) => {
    const confirmed = await confirmDialog({
      title: "Unenroll Student?",
      message: `Are you sure you want to unenroll ${studentName} from this classroom? They will remain on the Global Master List.`,
      confirmText: "Unenroll",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      const studentRef = doc(db, "users", studentId);
      const classTag = `${user.id}_${classId}`;
      await updateDoc(studentRef, {
        enrolledClasses: arrayRemove(classTag),
        enrolledTeachers: arrayRemove(user.id),
        teacherId: "unassigned",
        classId: "unassigned"
      });

      invalidateCache(`class_roster_${classTag}`);
      invalidateCache(`teacher_students_${user.id}`);
      invalidateCache("all_students_schoolwide");
      setClassStudents(prev => prev.filter(s => (s.id !== studentId && s.uid !== studentId)));
      loadClassRoster(true);
      toast.success(`${studentName} unenrolled from class.`);
    } catch (err) {
      toast.error("Failed to unenroll student: " + err.message);
    }
  };

  // -------------------------------------------------------------
  // TAB 2: ATTENDANCE LOGIC
  // -------------------------------------------------------------
  // TAB 2: ATTENDANCE LOGIC (UPSERT PATTERN)
  // -------------------------------------------------------------
  useEffect(() => {
    if (activeTab !== "attendance") return;
    loadSessionRecord();
  }, [activeTab, classId, attendanceDate, classStudents.length]);

  const loadSessionRecord = async () => {
    if (!classId || !attendanceDate || classStudents.length === 0) return;

    setIsAttendanceLoading(true);
    try {
      const targetClassTag = `${user?.id}_${classId}`;

      // 1. Direct 1-read doc lookup first (avoids scanning all teacher sessions for this date)
      let foundSnap = await getDoc(doc(db, "sessions", `${classId}-${attendanceDate}`));
      if (!foundSnap.exists()) {
        const tagSnap = await getDoc(doc(db, "sessions", `${targetClassTag}-${attendanceDate}`));
        if (tagSnap.exists()) {
          foundSnap = tagSnap;
        }
      }

      // 2. Fallback to date + teacherId query only if neither direct doc ID exists
      let foundDoc = foundSnap.exists() ? foundSnap : null;
      if (!foundDoc) {
        const q = query(
          collection(db, "sessions"),
          where("date", "==", attendanceDate),
          where("teacherId", "==", user.id)
        );
        const snap = await getDocs(q);
        foundDoc = snap.docs.find((d) => {
          const data = d.data();
          return (
            data.classId === classId ||
            data.classId === targetClassTag ||
            d.id === `${classId}-${attendanceDate}` ||
            d.id === `${targetClassTag}-${attendanceDate}`
          );
        });
      }

      if (foundDoc) {
        setExistingSessionId(foundDoc.id);
        const data = foundDoc.data();
        const parsedRecords = {};

        (data.records || []).forEach(r => {
          if (r.status === "late") {
            parsedRecords[r.studentId] = { status: "late", minutesLate: r.minutesLate || 15 };
          } else {
            parsedRecords[r.studentId] = r.status;
          }
        });

        // Default any remaining unrecorded enrolled students to "present"
        classStudents.forEach(s => {
          if (parsedRecords[s.id] === undefined) {
            parsedRecords[s.id] = "present";
          }
        });

        setAttendance(parsedRecords);
        setTopic(data.topic || "");
        setPages(data.pages || data.page || "");
        setVocabularyWords(parseVocabArray(data.vocabularyWords));
      } else {
        setExistingSessionId(null);
        const defaultState = {};
        classStudents.forEach(s => {
          defaultState[s.id] = "present";
        });
        setAttendance(defaultState);
        setTopic("");
        setPages("");
        setVocabularyWords([]);
      }
    } catch (err) {
      console.error("Error loading session attendance:", err);
    } finally {
      setIsAttendanceLoading(false);
    }
  };

  const handleAddVocabWord = () => {
    const trimmed = newVocabWordInput.trim();
    if (trimmed) {
      if (!vocabularyWords.includes(trimmed)) {
        setVocabularyWords(prev => [...prev, trimmed]);
      }
      setNewVocabWordInput("");
    }
  };

  const handleRemoveVocabWord = (indexToRemove) => {
    setVocabularyWords(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleStatusChange = (studentId, status) => {
    setAttendance(prev => {
      const currentVal = prev[studentId];
      let newVal;
      if (status === "late") {
        const existingMinutes = (typeof currentVal === "object" && currentVal?.status === "late")
          ? currentVal.minutesLate
          : 15;
        newVal = { status: "late", minutesLate: existingMinutes };
      } else {
        newVal = status;
      }
      return { ...prev, [studentId]: newVal };
    });
    if (saveSuccess) setSaveSuccess(false);
  };

  const handleMinutesChange = (studentId, minutes) => {
    setAttendance(prev => ({
      ...prev,
      [studentId]: { status: "late", minutesLate: Math.max(1, minutes) }
    }));
    if (saveSuccess) setSaveSuccess(false);
  };

  const handleMarkAll = (status) => {
    setIsRollCallMenuOpen(false);
    setAttendance(prev => {
      const newState = { ...prev };
      classStudents.forEach(s => {
        if (status === "late") {
          newState[s.id] = { status: "late", minutesLate: 15 };
        } else {
          newState[s.id] = status;
        }
      });
      return newState;
    });
    if (saveSuccess) setSaveSuccess(false);
  };

  const handleShiftAttendanceDate = (deltaDays) => {
    const nextDate = shiftYmdDate(attendanceDate, deltaDays);
    if (!nextDate || nextDate > todayStr) return;
    setAttendanceDate(nextDate);
  };

  const handleResetRollCall = async () => {
    setIsRollCallMenuOpen(false);
    if (existingSessionId) {
      await loadSessionRecord();
      toast.info("Roll call reset to saved session.");
    } else {
      const defaultState = {};
      classStudents.forEach((s) => {
        defaultState[s.id] = "present";
      });
      setAttendance(defaultState);
      if (saveSuccess) setSaveSuccess(false);
      toast.info("Roll call reset to default.");
    }
  };

  const handleSaveAttendance = async () => {
    if (!classId || isSavingAttendance) return;

    setIsSavingAttendance(true);
    try {
      const recordsArray = Object.keys(attendance).map(studentId => {
        const val = attendance[studentId];
        const status = typeof val === "object" ? val.status : val;
        const minutesLate = typeof val === "object" ? val.minutesLate || 0 : 0;
        return { studentId, status, minutesLate };
      });

      const payload = {
        classId,
        date: attendanceDate,
        teacherId: user.id,
        gradeLevel: classInfo.grade,
        subject: classInfo.subject,
        topic: topic.trim(),
        page: pages.trim(),
        pages: pages.trim(),
        vocabularyWords: Array.isArray(vocabularyWords) ? vocabularyWords : parseVocabArray(vocabularyWords),
        records: recordsArray,
        updatedAt: new Date().toISOString()
      };

      if (existingSessionId) {
        await updateDoc(doc(db, "sessions", existingSessionId), payload);
        toast.success("Attendance Updated!");
      } else {
        const docId = `${classId}-${attendanceDate}`;
        await setDoc(doc(db, "sessions", docId), payload);
        setExistingSessionId(docId);
        toast.success("Attendance Logged!");
      }

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      invalidateCache(`class_sessions_${user.id}_${classId}`);
      invalidateCache(`teacher_sessions_${user.id}`);
      invalidateCache(`class_sessions_slug_${classId}`);
      if (activeTab === "vocabularies") loadVocabulariesData(true);
    } catch (err) {
      toast.error("Failed to save attendance: " + err.message);
    } finally {
      setIsSavingAttendance(false);
    }
  };

  // Session Deletion UI & Cleanup Query (Firestore Cascading Delete)
  const handleDeleteSession = async (sessionToDelete) => {
    if (!sessionToDelete) return;

    const confirmed = await confirmDialog({
      title: "Delete Lesson Log?",
      message: "Are you sure you want to delete this log? This will remove the attendance record and withdraw the vocabulary assignment from students.",
      confirmText: "Delete Log",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      const sessionDate = sessionToDelete.date;
      const targetClassTag = sessionToDelete.classId || `${user.id}_${classId}`;

      // Step A: Query matching student vocab submissions and delete them
      const vocabQuery = query(
        collection(db, "vocab_submissions"),
        where("date", "==", sessionDate)
      );
      const vocabSnap = await getDocs(vocabQuery);

      const deletePromises = [];
      vocabSnap.docs.forEach(d => {
        const subData = d.data();
        const matchesClass = subData.classId === targetClassTag ||
          subData.classId === classId ||
          subData.rawClassId === classId ||
          d.id.includes(sessionDate);
        if (matchesClass) {
          deletePromises.push(deleteDoc(doc(db, "vocab_submissions", d.id)));
        }
      });
      await Promise.all(deletePromises);

      // Step B: Delete the session document from sessions collection
      let sessionDocId = sessionToDelete.id;
      if (!sessionDocId) {
        sessionDocId = `${sessionToDelete.classId || classId}-${sessionDate}`;
      }

      await deleteDoc(doc(db, "sessions", sessionDocId)).catch(async () => {
        const fallbackTagDocId = `${user.id}_${classId}-${sessionDate}`;
        await deleteDoc(doc(db, "sessions", fallbackTagDocId)).catch(() => { });
      });

      // UI State Sync: Instantly remove deleted session from local state & invalidate caches
      setRawClassSessionsHistory(prev => prev.filter(s => s.date !== sessionDate || s.classId !== sessionToDelete.classId));
      invalidateCache(`class_sessions_${user.id}_${classId}`);
      invalidateCache(`teacher_sessions_${user.id}`);
      invalidateCache(`class_sessions_slug_${classId}`);
      invalidateCache(`class_pending_vocab_${user.id}_${classId}`);
      loadVocabulariesData(true);
      toast.success("Lesson log deleted successfully.");
    } catch (err) {
      toast.error("Failed to delete lesson log: " + err.message);
    }
  };

  // -------------------------------------------------------------
  // TAB 3: VOCABULARIES & SUBMISSIONS LOGIC (CACHED ON-DEMAND)
  // -------------------------------------------------------------
  const loadVocabulariesData = async (forceRefresh = false) => {
    if (!classId || !user?.id) return;
    setIsHistoryLoading(true);
    setIsPendingVocabLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const classIdVariants = Array.from(new Set([tag, classId, decodeURIComponent(classId)]));

      const [rawSessions, pendingItems] = await Promise.all([
        cachedQuery(
          `class_sessions_${tag}`,
          async () => {
            const snap = await getDocs(
              query(collection(db, "sessions"), where("classId", "in", classIdVariants))
            );
            return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          },
          { forceRefresh }
        ),
        cachedQuery(
          `class_pending_vocab_${tag}`,
          async () => {
            const snap = await getDocs(
              query(
                collection(db, "vocab_submissions"),
                where("status", "==", "pending"),
                where("classId", "in", classIdVariants)
              )
            );
            return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          },
          { forceRefresh }
        )
      ]);

      setRawClassSessionsHistory(rawSessions);
      setPendingVocabSubmissions(pendingItems);
    } catch (e) {
      console.error("Error loading vocabularies & sessions:", e);
    } finally {
      setIsHistoryLoading(false);
      setIsPendingVocabLoading(false);
    }
  };

  const loadGradedVocabArchive = async (forceRefresh = false) => {
    if (!classId || !user?.id) return;
    setIsGradedVocabLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const classIdVariants = Array.from(new Set([tag, classId, decodeURIComponent(classId)]));
      const items = await cachedQuery(
        `class_graded_vocab_${tag}`,
        async () => {
          try {
            const snap = await getDocs(
              query(
                collection(db, "vocab_submissions"),
                where("status", "==", "graded"),
                where("classId", "in", classIdVariants)
              )
            );
            return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          } catch (primaryErr) {
            console.warn("Graded vocab composite query fallback triggered:", primaryErr);
            const fallbackSnap = await getDocs(
              query(
                collection(db, "vocab_submissions"),
                where("classId", "in", classIdVariants)
              )
            );
            return fallbackSnap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .filter((d) => d.status === "graded");
          }
        },
        { forceRefresh }
      );
      setRawGradedVocabSubmissions(items);
      setHasLoadedGradedVocab(true);
    } catch (e) {
      console.error("Error loading graded vocab submissions archive:", e);
      toast.error("Could not load graded vocabulary archive.");
    } finally {
      setIsGradedVocabLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "vocabularies" && classId && user?.id && !fetchedTabsRef.current["vocabularies"]) {
      loadVocabulariesData(false);
      fetchedTabsRef.current["vocabularies"] = true;
    }
  }, [activeTab, classId, user?.id]);

  useEffect(() => {
    setVisibleHistoryCount(12);
  }, [historyRangeFilter, historyDateFilter, classId]);

  useEffect(() => {
    setVisibleGradedVocabCount(20);
  }, [
    gradedVocabRangeFilter,
    gradedVocabDateFilter,
    vocabArchiveSearch,
    vocabArchiveStudentFilter,
    vocabArchiveSortBy,
    classId
  ]);

  const handleSwitchVocabSubmissionsTab = (nextTab) => {
    setVocabSubmissionsTab(nextTab);
    if (nextTab === "graded" && !hasLoadedGradedVocab && !isGradedVocabLoading) {
      loadGradedVocabArchive(false);
    }
  };

  const handleSaveHistoryVocabWords = async (session, nextWords, sessionKey) => {
    if (!session) return;
    const cleanWords = Array.from(
      new Set(
        (Array.isArray(nextWords) ? nextWords : [])
          .map((w) => String(w || "").trim())
          .filter(Boolean)
      )
    );
    const primaryDocId = session.id || `${session.classId || classId}-${session.date}`;
    const fallbackDocId = `${user?.id}_${classId}-${session.date}`;
    setSavingHistoryVocabKey(sessionKey);
    try {
      try {
        await updateDoc(doc(db, "sessions", primaryDocId), {
          vocabularyWords: cleanWords,
          updatedAt: new Date().toISOString()
        });
      } catch (primaryErr) {
        if (fallbackDocId !== primaryDocId) {
          await updateDoc(doc(db, "sessions", fallbackDocId), {
            vocabularyWords: cleanWords,
            updatedAt: new Date().toISOString()
          });
        } else {
          throw primaryErr;
        }
      }

      setRawClassSessionsHistory((prev) =>
        prev.map((s) => {
          const sKey = s.id || `${s.classId || classId}-${s.date}`;
          if (s.id === session.id || sKey === sessionKey) {
            return { ...s, vocabularyWords: cleanWords };
          }
          return s;
        })
      );

      if (session.date && session.date === attendanceDate) {
        setVocabularyWords(cleanWords);
      }

      const tag = `${user?.id}_${classId}`;
      invalidateCache(`class_sessions_${tag}`);
      invalidateCache(`teacher_sessions_${user?.id}`);
      toast.success("Vocabulary updated.");
    } catch (err) {
      toast.error("Failed to save vocabulary: " + err.message);
    } finally {
      setSavingHistoryVocabKey(null);
    }
  };

  // Derived In-Memory Filtered Class Lesson History
  const classSessionsHistory = useMemo(() => {
    let historyDocs = [...rawClassSessionsHistory];
    const now = new Date();
    now.setHours(23, 59, 59, 999);

    if (historyDateFilter) {
      historyDocs = historyDocs.filter(d => d.date === historyDateFilter);
    } else if (historyRangeFilter === "7days") {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(now.getDate() - 7);
      sevenDaysAgo.setHours(0, 0, 0, 0);

      historyDocs = historyDocs.filter(d => {
        if (!d.date) return false;
        const sessionDate = new Date(d.date);
        return !isNaN(sessionDate.getTime()) ? sessionDate >= sevenDaysAgo : true;
      });
    } else if (historyRangeFilter === "30days") {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(now.getDate() - 30);
      thirtyDaysAgo.setHours(0, 0, 0, 0);

      historyDocs = historyDocs.filter(d => {
        if (!d.date) return false;
        const sessionDate = new Date(d.date);
        return !isNaN(sessionDate.getTime()) ? sessionDate >= thirtyDaysAgo : true;
      });
    }

    historyDocs.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    return historyDocs;
  }, [rawClassSessionsHistory, historyRangeFilter, historyDateFilter]);

  // Derived Unique Students & In-Memory Filtered Graded Vocab Submissions Archive
  const vocabArchiveStudents = useMemo(
    () => getVocabArchiveStudents(rawGradedVocabSubmissions),
    [rawGradedVocabSubmissions]
  );

  const gradedVocabSubmissions = useMemo(
    () =>
      filterAndSortGradedVocabSubmissions({
        submissions: rawGradedVocabSubmissions,
        rangeFilter: gradedVocabRangeFilter,
        dateFilter: gradedVocabDateFilter,
        searchQuery: vocabArchiveSearch,
        studentFilter: vocabArchiveStudentFilter,
        sortBy: vocabArchiveSortBy,
        todayStr
      }),
    [
      rawGradedVocabSubmissions,
      gradedVocabRangeFilter,
      gradedVocabDateFilter,
      vocabArchiveSearch,
      vocabArchiveStudentFilter,
      vocabArchiveSortBy,
      todayStr
    ]
  );

  const paginatedGradedVocabSubmissions = useMemo(
    () => gradedVocabSubmissions.slice(0, visibleGradedVocabCount),
    [gradedVocabSubmissions, visibleGradedVocabCount]
  );

  const gradedVocabDateTotals = useMemo(() => {
    const counts = {};
    for (const sub of gradedVocabSubmissions) {
      if (!sub) continue;
      const dateKey = extractYmdInManila(sub.date) || extractYmdInManila(sub.gradedAt) || "unknown";
      counts[dateKey] = (counts[dateKey] || 0) + 1;
    }
    return counts;
  }, [gradedVocabSubmissions]);

  const groupedGradedVocabSubmissions = useMemo(
    () => groupVocabSubmissionsByDate(paginatedGradedVocabSubmissions),
    [paginatedGradedVocabSubmissions]
  );

  const toggleVocabCardExpanded = (submissionId) => {
    if (!submissionId) return;
    setExpandedVocabCardIds((prev) => ({
      ...prev,
      [submissionId]: !prev[submissionId]
    }));
  };

  const renderVocabSentenceList = (item, maxVisible = 3) => {
    const sentenceItems = parseVocabSentenceItems(item?.sentences);
    if (sentenceItems.length === 0) {
      return (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700/60 rounded-xl p-3 text-xs text-slate-500 dark:text-slate-400 min-w-0 overflow-hidden">
          No sentences submitted.
        </div>
      );
    }

    const isExpanded = Boolean(item?.id && expandedVocabCardIds[item.id]);
    const visibleItems = isExpanded ? sentenceItems : sentenceItems.slice(0, maxVisible);
    const hiddenCount = Math.max(0, sentenceItems.length - maxVisible);
    let hasTruncatedPreview = false;

    return (
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700/60 rounded-xl p-3 space-y-2 min-w-0 overflow-hidden">
        <div className="space-y-2">
          {visibleItems.map((entry, idx) => {
            const rawWord = String(entry.word || "").trim();
            const rawText = String(entry.text || "").trim();
            const isLongWord = rawWord.length > 28;
            let displayWord = rawWord;
            let displayText = rawText;

            if (!isExpanded) {
              const wordPreview = truncateVocabPreviewText(rawWord, 85);
              const textPreview = truncateVocabPreviewText(rawText, 220);
              displayWord = wordPreview.text;
              displayText = textPreview.text;
              if (wordPreview.truncated || textPreview.truncated) {
                hasTruncatedPreview = true;
              }
            }

            if (isLongWord) {
              return (
                <div
                  key={`${rawWord || "s"}-${idx}`}
                  className="flex flex-col gap-1.5 text-xs leading-relaxed min-w-0"
                >
                  {displayWord && (
                    <span className="inline-block self-start max-w-full break-words whitespace-normal px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-brand-700 dark:text-brand-300">
                      {displayWord}
                    </span>
                  )}
                  <span className="text-slate-700 dark:text-slate-200 break-words min-w-0">
                    {displayText || "—"}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={`${rawWord || "s"}-${idx}`}
                className="flex items-baseline gap-2 text-xs leading-relaxed min-w-0"
              >
                {displayWord && (
                  <span className="shrink-0 max-w-[45%] break-words px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-brand-700 dark:text-brand-300">
                    {displayWord}
                  </span>
                )}
                <span className="text-slate-700 dark:text-slate-200 break-words min-w-0 flex-1">
                  {displayText || "—"}
                </span>
              </div>
            );
          })}
        </div>

        {(hiddenCount > 0 || hasTruncatedPreview || isExpanded) && item?.id && (
          <button
            type="button"
            onClick={() => toggleVocabCardExpanded(item.id)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 dark:text-brand-400 hover:underline pt-0.5 cursor-pointer"
          >
            {isExpanded ? (
              <>
                <span>Show less</span>
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : hiddenCount > 0 ? (
              <>
                <span>
                  + {hiddenCount} more {hiddenCount === 1 ? "sentence" : "sentences"}
                </span>
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                <span>Show full entry</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderGradedVocabCard = (item) => {
    const gradeCfg = getVocabGradeConfig(item?.letterGrade);
    const wordCount = parseVocabSentenceItems(item?.sentences).length;
    return (
      <div
        key={item.id}
        className="bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3 min-w-0 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-slate-800 dark:text-slate-100">
            {formatDisplayName(item.studentName)}
          </span>
          <div className="flex items-center space-x-2 shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <Calendar className="h-3 w-3" />
              <span>{formatFriendlyDate(item.date)}</span>
            </span>
            {gradeCfg ? (
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border ${gradeCfg.badgeClass}`}>
                Grade: {gradeCfg.grade}
              </span>
            ) : (
              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                Graded
              </span>
            )}
          </div>
        </div>

        {renderVocabSentenceList(item, 3)}

        {item.feedback && !isRichTextEmpty(item.feedback) && (
          <div className="bg-slate-100/80 dark:bg-slate-800/60 border-l-2 border-indigo-400/70 rounded-r-xl px-3 py-2 flex items-start gap-2">
            <MessageSquare className="h-3.5 w-3.5 text-slate-400 dark:text-slate-400 mt-0.5 shrink-0" />
            <RichTextDisplay
              content={item.feedback}
              className="text-xs text-slate-700 dark:text-slate-300 min-w-0 flex-1"
            />
          </div>
        )}

        <div className="mt-auto pt-2.5 border-t border-slate-200/70 dark:border-slate-800/90 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {wordCount} {wordCount === 1 ? "word" : "words"}
          </span>
          <button
            onClick={() => handleOpenVocabModal(item)}
            className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 hover:bg-brand-600 hover:text-white hover:border-brand-600 dark:hover:bg-brand-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        </div>
      </div>
    );
  };

  const persistVocabTemplates = async (nextTemplates, toastMsg = "Comment templates saved!") => {
    const uid = user?.id || user?.uid;
    setTeacherVocabTemplates(nextTemplates);
    if (!uid) return;
    setIsSavingVocabTemplates(true);
    try {
      await updateDoc(doc(db, "users", uid), {
        vocabCommentTemplates: nextTemplates,
        updatedAt: new Date().toISOString()
      });
      if (refreshUser) await refreshUser();
      if (toastMsg) toast.success(toastMsg);
    } catch (err) {
      toast.error("Failed to save templates: " + err.message);
    } finally {
      setIsSavingVocabTemplates(false);
    }
  };

  const handleAddVocabTemplate = async (bucket) => {
    const text = newVocabTemplateInput.trim();
    if (!text) return;
    const currentList = teacherVocabTemplates[bucket] || [];
    const next = {
      ...teacherVocabTemplates,
      [bucket]: [...currentList, text]
    };
    setNewVocabTemplateInput("");
    await persistVocabTemplates(next, "Added quick comment!");
  };

  const handleDeleteVocabTemplate = async (bucket, idxToRemove) => {
    const next = {
      ...teacherVocabTemplates,
      [bucket]: (teacherVocabTemplates[bucket] || []).filter((_, i) => i !== idxToRemove)
    };
    await persistVocabTemplates(next, "Comment removed.");
  };

  const handleResetVocabTemplates = async (bucket) => {
    const next = {
      ...teacherVocabTemplates,
      [bucket]: [...(DEFAULT_VOCAB_COMMENT_TEMPLATES[bucket] || [])]
    };
    await persistVocabTemplates(next, `Reset Group ${bucket} comments to default.`);
  };

  const handleOpenVocabModal = (sub) => {
    setSelectedVocabSub(sub);
    setVocabFeedbackInput(sub.feedback || "");

    const isAlreadyGraded = sub?.status === "graded";
    let parsedSentences = [];
    if (Array.isArray(sub.sentences)) {
      parsedSentences = sub.sentences.map((item) => {
        const rawStatus = typeof item === "object" ? item?.status : "";
        let normalizedStatus = normalizeVocabSentenceStatus(rawStatus);
        if (isAlreadyGraded && normalizedStatus === "pending") {
          normalizedStatus = "correct";
        }
        return {
          word: typeof item === "object" && item?.word ? item.word : "Word",
          sentence:
            typeof item === "object" && item?.sentence
              ? item.sentence
              : typeof item === "string"
              ? item
              : "",
          status: normalizedStatus,
          correction: typeof item === "object" && item?.correction ? item.correction : ""
        };
      });
    } else if (typeof sub.sentences === "string") {
      const lines = sub.sentences.split("\n").filter(Boolean);
      parsedSentences = lines.map((line) => {
        const defaultStatus = isAlreadyGraded ? "correct" : "pending";
        const parts = line.split(":");
        if (parts.length >= 2) {
          return {
            word: parts[0].trim(),
            sentence: parts.slice(1).join(":").trim(),
            status: defaultStatus,
            correction: ""
          };
        }
        return { word: "Sentence", sentence: line.trim(), status: defaultStatus, correction: "" };
      });
    }

    setModalSentences(parsedSentences);
    const savedGrade = sub?.letterGrade || "";
    const suggested = summarizeVocabSentences(parsedSentences).suggestedGrade || "";
    setVocabGradeInput(savedGrade || suggested);
    setIsManualVocabGrade(Boolean(savedGrade));
    setShowVocabGuide(false);
    setIsManagingVocabTemplates(false);
    setNewVocabTemplateInput("");
    setIsVocabModalOpen(true);
  };

  const updateModalSentences = (updater) => {
    setModalSentences((prev) => {
      const next = typeof updater === "function" ? updater(prev || []) : updater;
      if (!isManualVocabGrade) {
        const suggested = summarizeVocabSentences(next).suggestedGrade || "";
        setVocabGradeInput(suggested);
      }
      return next;
    });
  };

  const handleMarkAllVocabCorrect = () => {
    setIsManualVocabGrade(false);
    setModalSentences((prev) => {
      const next = (prev || []).map((s) => ({ ...s, status: "correct" }));
      setVocabGradeInput(summarizeVocabSentences(next).suggestedGrade || "A+");
      return next;
    });
  };

  const handleAppendWordQuickNote = (idx, noteText) => {
    const cleanNote = String(noteText || "").trim();
    if (!cleanNote) return;
    setModalSentences((prev) =>
      (prev || []).map((s, i) => {
        if (i !== idx) return s;
        const current = s?.correction || "";
        const nextCorrection = isRichTextEmpty(current)
          ? `<p>${cleanNote}</p>`
          : `${current}<p>${cleanNote}</p>`;
        return { ...s, correction: nextCorrection };
      })
    );
  };

  const handleInsertVocabTemplate = (templateText) => {
    const clean = String(templateText || "").trim();
    if (!clean) return;
    setVocabFeedbackInput((prev) =>
      isRichTextEmpty(prev) ? `<p>${clean}</p>` : `${prev}<p>${clean}</p>`
    );
  };

  const handleCorrectionChange = (idx, newText) => {
    setModalSentences((prev) => prev?.map((s, i) => (i === idx ? { ...s, correction: newText } : s)));
  };

  const handleGradeVocabSubmit = async (e) => {
    e.preventDefault();
    if (!selectedVocabSub) return;

    const summary = summarizeVocabSentences(modalSentences);
    const resolvedGrade = vocabGradeInput || summary.suggestedGrade || "";
    if (!resolvedGrade) {
      toast.warning(
        "Please check the sentences (or click 'Mark All Correct') and pick a letter grade before saving."
      );
      return;
    }

    const gradeCfg = getVocabGradeConfig(resolvedGrade);
    const finalGrade = gradeCfg ? gradeCfg.grade : resolvedGrade;
    const finalPercent = gradeCfg ? gradeCfg.percent : 100;

    setIsGradingVocab(true);
    try {
      const docId =
        selectedVocabSub.id ||
        `${selectedVocabSub.studentId}-${selectedVocabSub.classId}-${selectedVocabSub.date}`;
      const docRef = doc(db, "vocab_submissions", docId);

      const cleanSentences = (modalSentences || []).map((s) => {
        const st = normalizeVocabSentenceStatus(s?.status);
        const keepCorrection = st === "needs_review" || st === "copied_wrong";
        return {
          ...s,
          status: st,
          correction:
            keepCorrection && !isRichTextEmpty(s?.correction)
              ? sanitizeRichHtml(s.correction)
              : ""
        };
      });
      const cleanFeedback = isRichTextEmpty(vocabFeedbackInput)
        ? ""
        : sanitizeRichHtml(vocabFeedbackInput);
      const gradedAt = new Date().toISOString();

      await updateDoc(docRef, {
        status: "graded",
        letterGrade: finalGrade,
        letterGradePercent: finalPercent,
        sentences: cleanSentences,
        feedback: cleanFeedback,
        gradedAt,
        gradedBy: user.id
      });

      const tag = `${user.id}_${classId}`;
      invalidateCache(`class_pending_vocab_${tag}`);
      invalidateCache(`class_graded_vocab_${tag}`);
      invalidateCache(`class_all_vocab_subs_${tag}`);

      const updatedSub = {
        ...selectedVocabSub,
        id: docId,
        status: "graded",
        letterGrade: finalGrade,
        letterGradePercent: finalPercent,
        sentences: cleanSentences,
        feedback: cleanFeedback,
        gradedAt,
        gradedBy: user.id
      };
      setPendingVocabSubmissions((prev) => prev.filter((item) => item.id !== docId));
      setRawGradedVocabSubmissions((prev) => [
        updatedSub,
        ...prev.filter((item) => item.id !== docId)
      ]);

      toast.success(`Saved grade ${finalGrade} & feedback!`);
      setIsVocabModalOpen(false);
      setSelectedVocabSub(null);
      setVocabFeedbackInput("");
      setVocabGradeInput("");
      setIsManualVocabGrade(false);
      setModalSentences([]);
    } catch (err) {
      toast.error("Failed to save grade feedback: " + err.message);
    } finally {
      setIsGradingVocab(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 4: EXAMS LOGIC (Exam Scope Architecture)
  // -------------------------------------------------------------
  const classTag = `${user?.id}_${classId}`;

  useEffect(() => {
    if (activeTab === "exams" && classId && user?.id && !fetchedTabsRef.current["exams"]) {
      loadExams(false);
      fetchedTabsRef.current["exams"] = true;
    }
  }, [activeTab, classId, user?.id]);

  const loadExams = async (forceRefresh = false) => {
    if (!classId || !user) return;
    setIsExamsLoading(true);
    setIsExamSubmissionsLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const classIdVariants = Array.from(new Set([tag, classId, decodeURIComponent(classId)]));

      const [fetchedExams, classSubs] = await Promise.all([
        cachedQuery(
          `class_exams_teacher_${tag}`,
          async () => {
            const snap = await getDocs(
              query(collection(db, "exams"), where("classId", "==", tag))
            );
            const items = snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
            items.sort((a, b) => {
              const timeA = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(a.createdAt || 0);
              const timeB = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt || 0);
              return timeB - timeA;
            });
            return items;
          },
          { forceRefresh }
        ),
        cachedQuery(
          `class_exam_subs_${tag}`,
          async () => {
            const subSnap = await getDocs(
              query(collection(db, "exam_submissions"), where("classId", "in", classIdVariants))
            );
            return subSnap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
          },
          { forceRefresh }
        )
      ]);

      setExams(fetchedExams);
      setExamSubmissions(classSubs);
    } catch (e) {
      console.error("Error loading exams & submissions:", e);
    } finally {
      setIsExamsLoading(false);
      setIsExamSubmissionsLoading(false);
    }
  };

  // Exam Auto-Title Generator Helper
  const getAutoExamTitle = (cat = examCategory) => {
    const categoryName = (cat || "1st Monthly Exam").trim();
    const grade = (classInfo?.grade || "").trim();
    const subj = (classInfo?.subject || classInfo?.name || "").trim();

    let classPart = "";
    if (grade && subj) {
      if (subj.toLowerCase().includes(grade.toLowerCase())) {
        classPart = subj;
      } else {
        classPart = `${grade} ${subj}`;
      }
    } else {
      classPart = subj || grade || (classInfo?.name || "Class");
    }
    return `${categoryName} - ${classPart}`.trim();
  };

  // Add & Edit Exam Handlers
  const handleOpenAddExamModal = () => {
    setEditingExam(null);
    const activeLabel = getActiveTermLabel(academicCalendar, todayStr);
    const defaultCat = getDefaultExamCategoryForTerm(activeLabel);
    setExamCategory(defaultCat);
    setExamQuarter(activeLabel);
    setExamEcrSlot("auto");
    setExamMaxScore(50);
    setExamTitleCustom("");
    setIsAddExamModalOpen(true);
  };

  const handleOpenEditExamModal = (exam) => {
    setEditingExam(exam);
    setExamCategory(exam.category || "1st Monthly Exam");
    const inferredLegacyTerm = resolveExamTermLabel(exam, academicCalendar);
    setExamQuarter(inferredLegacyTerm);
    setExamEcrSlot(exam.ecrSlot || "auto");
    setExamMaxScore(exam.maxScore ?? 50);
    setExamTitleCustom(exam.title || "");
    setIsAddExamModalOpen(true);
  };

  // Backwards compatibility aliases
  const handleOpenAddExamScopeModal = handleOpenAddExamModal;
  const handleOpenEditExamScopeModal = handleOpenEditExamModal;

  const handleDeleteExam = async (exam) => {
    if (!exam) return;
    const examDocId = exam.firestoreId || exam.id;
    const confirmDelete = await confirmDialog({
      title: "Delete Assessment?",
      message: `Are you sure you want to delete the exam "${exam.title}"? This action cannot be undone.`,
      confirmText: "Delete Exam",
      type: "danger"
    });
    if (!confirmDelete) return;

    try {
      // 1. Cascade delete all submissions associated with this exam
      const subsQ = query(collection(db, "exam_submissions"), where("examId", "==", examDocId));
      const subsSnap = await getDocs(subsQ);
      const deleteSubPromises = subsSnap.docs.map(d => deleteDoc(doc(db, "exam_submissions", d.id)));
      await Promise.all(deleteSubPromises);

      // 2. Delete the exam document
      await deleteDoc(doc(db, "exams", examDocId));
      const tag = `${user.id}_${classId}`;
      invalidateCache(`class_exams_teacher_${tag}`);
      invalidateCache(`class_exam_subs_${tag}`);
      fetchedTabsRef.current["record"] = false;
      toast.success("Exam deleted successfully.");
      loadExams(true);
    } catch (e) {
      toast.error("Failed to delete exam: " + e.message);
    }
  };

  const handleDeleteExamScope = handleDeleteExam;

  const handleSaveExam = async (openScoresImmediately = true) => {
    const generatedTitle = getAutoExamTitle(examCategory);
    const finalTitle = (examTitleCustom.trim() || generatedTitle).trim();

    if (!finalTitle) {
      toast.warning("Please enter a valid exam title.");
      return;
    }
    if (!examMaxScore || Number(examMaxScore) <= 0) {
      toast.warning("Please enter a valid max score (greater than 0).");
      return;
    }

    setIsSavingExam(true);
    try {
      const tag = `${user.id}_${classId}`;
      const normalizedTerm = normalizeTermLabel(examQuarter, todayStr, academicCalendar);
      const slotVal = examEcrSlot && examEcrSlot !== "auto" ? examEcrSlot : "";
      const payload = {
        classId: tag,
        teacherId: user?.id || user?.uid,
        academicYear: academicCalendar?.academicYear || CURRENT_ACADEMIC_YEAR,
        title: finalTitle,
        subject: classInfo.subject || "",
        grade: classInfo.grade || "",
        term: normalizedTerm,
        quarter: normalizedTerm,
        ecrSlot: slotVal,
        category: examCategory,
        maxScore: Number(examMaxScore) || 50,
        status: "published",
        updatedAt: serverTimestamp()
      };

      let savedDoc = null;
      if (editingExam) {
        const examDocId = editingExam.firestoreId || editingExam.id;
        await updateDoc(doc(db, "exams", examDocId), payload);
        savedDoc = { firestoreId: examDocId, id: examDocId, ...payload };

        // Cascade update existing submissions for this exam to keep category, term, quarter, title, maxScore in sync
        try {
          const subsQ = query(collection(db, "exam_submissions"), where("examId", "==", examDocId));
          const subsSnap = await getDocs(subsQ);
          if (!subsSnap.empty) {
            const updatePromises = subsSnap.docs.map(d =>
              updateDoc(doc(db, "exam_submissions", d.id), {
                term: normalizedTerm,
                quarter: normalizedTerm,
                ecrSlot: slotVal,
                category: examCategory,
                examTitle: finalTitle,
                maxScore: Number(examMaxScore) || 50,
                updatedAt: serverTimestamp()
              })
            );
            await Promise.all(updatePromises);
          }
        } catch (subErr) {
          console.warn("Could not cascade update submissions:", subErr);
        }
      } else {
        const docRef = await addDoc(collection(db, "exams"), {
          ...payload,
          createdAt: serverTimestamp()
        });
        savedDoc = { firestoreId: docRef.id, id: docRef.id, ...payload };
      }

      setIsAddExamModalOpen(false);
      setEditingExam(null);
      setExamPublishSuccess(true);
      setTimeout(() => setExamPublishSuccess(false), 3000);
      invalidateCache(`class_exams_teacher_${tag}`);
      invalidateCache(`class_exam_subs_${tag}`);
      fetchedTabsRef.current["record"] = false;
      await loadExams(true);

      // One-click: immediately launch Input Scores spreadsheet modal!
      if (openScoresImmediately && savedDoc && !editingExam) {
        handleOpenInputScoresModal(savedDoc);
      }
    } catch (e) {
      toast.error("Failed to save exam: " + e.message);
    } finally {
      setIsSavingExam(false);
    }
  };

  const handleSaveExamScope = () => handleSaveExam(true);

  // Rapid 'Input Scores' Modal Handlers
  const handleOpenInputScoresModal = (exam) => {
    setSelectedExamForScores(exam);
    const examDocId = exam.firestoreId || exam.id;

    const initialObjInputs = {};
    const initialSubjInputs = {};
    const subsForThisExam = examSubmissions.filter(sub => sub.examId === examDocId || sub.examId === exam.id);
    subsForThisExam.forEach(sub => {
      if (sub.studentId) {
        const isGraded = sub.status === "graded";
        initialObjInputs[sub.studentId] = isGraded
          ? (sub.objScore !== undefined ? sub.objScore : (sub.score !== undefined ? sub.score : ""))
          : "";
        initialSubjInputs[sub.studentId] = isGraded
          ? (sub.subjScore !== undefined ? sub.subjScore : "")
          : "";
      }
    });

    setObjScoreInputs(initialObjInputs);
    setSubjScoreInputs(initialSubjInputs);
    setScoresSearchQuery("");
    setIsInputScoresModalOpen(true);
  };

  const handleSaveAllScores = async () => {
    if (!selectedExamForScores) return;
    const examDocId = selectedExamForScores.firestoreId || selectedExamForScores.id;
    const tag = `${user.id}_${classId}`;
    const maxScore = Number(selectedExamForScores.maxScore || 100);

    // Validation: Check if any student's total score exceeds maxScore
    const allStudentIds = classStudents.map(s => s.uid || s.id);
    const hasExceeded = allStudentIds.some(stId => {
      const rawObj = objScoreInputs[stId];
      const rawSubj = subjScoreInputs[stId];
      const hasInput = (rawObj !== "" && rawObj !== null && rawObj !== undefined) || (rawSubj !== "" && rawSubj !== null && rawSubj !== undefined);
      if (!hasInput) return false;
      const totalEarned = (Number(rawObj) || 0) + (Number(rawSubj) || 0);
      return totalEarned > maxScore;
    });

    if (hasExceeded) {
      toast.warning(`One or more students have scores exceeding the maximum of ${maxScore} points.`);
      return;
    }

    setIsSavingScores(true);
    try {
      const batchPromises = classStudents.map(async (studentObj) => {
        const studentId = studentObj.uid || studentObj.id;
        const subDocId = `${studentId}_${examDocId}`;
        const studentName = formatStudentName(studentObj);

        const rawObj = objScoreInputs[studentId];
        const rawSubj = subjScoreInputs[studentId];

        const hasObj = rawObj !== "" && rawObj !== null && rawObj !== undefined;
        const hasSubj = rawSubj !== "" && rawSubj !== null && rawSubj !== undefined;

        if (!hasObj && !hasSubj) {
          // If both scores were cleared/deleted, delete submission doc to unsubmit/reset!
          try {
            await deleteDoc(doc(db, "exam_submissions", subDocId));
          } catch (e) {
            // Ignore if doc doesn't exist
          }
          return;
        }

        const objScore = hasObj ? (Number(rawObj) || 0) : 0;
        const subjScore = hasSubj ? (Number(rawSubj) || 0) : 0;
        const totalScore = objScore + subjScore;

        const chosenSubj = selectedExamForScores.specificSubject || selectedExamForScores.subject || classInfo.subject || "";
        const payload = {
          examId: examDocId,
          classId: tag,
          studentId: studentId,
          studentName: studentName,
          term: selectedExamForScores.term || normalizeTermLabel(selectedExamForScores.quarter, todayStr, academicCalendar),
          quarter: selectedExamForScores.quarter || selectedExamForScores.term || getActiveTermLabel(academicCalendar, todayStr),
          category: selectedExamForScores.category || "1st Monthly Exam",
          specificSubject: chosenSubj,
          subject: chosenSubj,
          examTitle: selectedExamForScores.title || "",
          gradeLevel: classInfo.grade || selectedExamForScores.grade || "",
          objScore: objScore,
          subjScore: subjScore,
          score: totalScore,
          maxScore: maxScore,
          status: "graded",
          academicYear: CURRENT_ACADEMIC_YEAR,
          updatedAt: serverTimestamp()
        };

        await setDoc(doc(db, "exam_submissions", subDocId), payload, { merge: true });
      });

      await Promise.all(batchPromises);

      setIsInputScoresModalOpen(false);
      setSelectedExamForScores(null);
      setObjScoreInputs({});
      setSubjScoreInputs({});
      setExamGradeSuccessToast(true);
      setTimeout(() => setExamGradeSuccessToast(false), 3000);
      invalidateCache(`class_exam_subs_${tag}`);
      fetchedTabsRef.current["record"] = false;
      toast.success("Exam scores saved successfully!");
      loadExams(true);
    } catch (e) {
      toast.error("Failed to save exam scores: " + e.message);
    } finally {
      setIsSavingScores(false);
    }
  };

  const quillModules = {
    toolbar: [
      ['bold', 'italic', 'underline'],
      [{ 'script': 'sub' }, { 'script': 'super' }],
      ['clean']
    ],
    clipboard: {
      matchVisual: false
    }
  };

  const handleSaveLink = (e) => {
    if (e) e.preventDefault();
    const { quill, questionId, range, text, url, isEditing } = linkModal;
    if (!quill) return;

    let targetUrl = (url || "").trim();
    if (!targetUrl) {
      if (isEditing && range) {
        quill.focus();
        quill.formatText(range.index, Math.max(range.length, 1), 'link', false);
        const updatedHtml = quill.root.innerHTML;
        if (questionId) updateTaskQuestion(questionId, 'content', updatedHtml);
      }
      setLinkModal(prev => ({ ...prev, isOpen: false }));
      return;
    }

    if (!/^[a-zA-Z]+:\/\//.test(targetUrl) && !targetUrl.startsWith('mailto:') && !targetUrl.startsWith('#')) {
      targetUrl = 'https://' + targetUrl;
    }

    const displayText = (text || "").trim() || targetUrl;

    quill.focus();
    if (range && range.length > 0) {
      if (text.trim() && text !== quill.getText(range.index, range.length)) {
        quill.deleteText(range.index, range.length);
        quill.insertText(range.index, displayText, { link: targetUrl });
        quill.setSelection(range.index + displayText.length, 0);
      } else {
        quill.formatText(range.index, range.length, 'link', targetUrl);
        quill.setSelection(range.index + range.length, 0);
      }
    } else {
      const insertIndex = range ? range.index : Math.max(0, quill.getLength() - 1);
      quill.insertText(insertIndex, displayText, { link: targetUrl });
      quill.setSelection(insertIndex + displayText.length, 0);
    }

    const updatedHtml = quill.root.innerHTML;
    if (questionId) {
      updateTaskQuestion(questionId, 'content', updatedHtml);
    }

    setLinkModal(prev => ({ ...prev, isOpen: false }));
  };

  const handleRemoveLink = () => {
    const { quill, questionId, range } = linkModal;
    if (quill && range) {
      quill.focus();
      quill.formatText(range.index, Math.max(range.length, 1), 'link', false);
      const updatedHtml = quill.root.innerHTML;
      if (questionId) {
        updateTaskQuestion(questionId, 'content', updatedHtml);
      }
    }
    setLinkModal(prev => ({ ...prev, isOpen: false }));
  };

  const infoQuillModules = useMemo(() => ({
    toolbar: {
      container: [
        ['bold', 'italic', 'underline', 'link'],
        [{ 'script': 'sub' }, { 'script': 'super' }],
        ['clean']
      ],
      handlers: {
        link: function() {
          const quill = this.quill;
          if (!quill) return;
          let range = quill.getSelection() || quill.selection?.savedRange;
          if (!range) {
            quill.focus();
            range = quill.getSelection() || { index: Math.max(0, quill.getLength() - 1), length: 0 };
          }

          const selectedText = range && range.length > 0 ? quill.getText(range.index, range.length) : "";
          const format = quill.getFormat(range);
          const existingUrl = typeof format.link === "string" ? format.link : "";
          const cardEl = quill.root.closest('[data-question-id]');
          const qId = cardEl ? Number(cardEl.getAttribute('data-question-id')) : null;

          setLinkModal({
            isOpen: true,
            quill,
            questionId: qId,
            range,
            text: selectedText,
            url: existingUrl,
            isEditing: Boolean(existingUrl)
          });
        }
      }
    },
    keyboard: {
      bindings: {
        linkShortcut: {
          key: 'K',
          shortKey: true,
          handler: function(range) {
            const quill = this.quill;
            if (!quill) return false;
            const selectedText = range && range.length > 0 ? quill.getText(range.index, range.length) : "";
            const format = quill.getFormat(range);
            const existingUrl = typeof format.link === "string" ? format.link : "";
            const cardEl = quill.root.closest('[data-question-id]');
            const qId = cardEl ? Number(cardEl.getAttribute('data-question-id')) : null;

            setLinkModal({
              isOpen: true,
              quill,
              questionId: qId,
              range,
              text: selectedText,
              url: existingUrl,
              isEditing: Boolean(existingUrl)
            });
            return false;
          }
        }
      }
    },
    clipboard: {
      matchVisual: false
    }
  }), []);

  // -------------------------------------------------------------
  // TAB 5: TASKS & ASSIGNMENTS LOGIC (E-CLASS RECORD PHASE 1 & PHASE 2)
  // -------------------------------------------------------------
  useEffect(() => {
    if (activeTab === "tasks") {
      if (!fetchedTabsRef.current["tasks"]) {
        loadTasks();
        loadTaskSubmissions();
        fetchedTabsRef.current["tasks"] = true;
      }
    }
  }, [activeTab, classId, user?.id]);

  const loadTasks = async (forceRefresh = false) => {
    if (!classId || !user) return;
    setIsTasksLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const items = await cachedQuery(
        `class_tasks_teacher_${tag}`,
        async () => {
          const snap = await getDocs(
            query(collection(db, "tasks"), where("classId", "==", tag))
          );
          const list = snap.docs.map((d) => ({ id: d.id, firestoreId: d.id, ...d.data() }));
          list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
          return list;
        },
        { forceRefresh }
      );
      setTasks(items);
    } catch (e) {
      console.error("Error loading tasks:", e);
    } finally {
      setIsTasksLoading(false);
    }
  };

  const loadTaskSubmissions = async (forceRefresh = false) => {
    if (!classId || !user) return;
    setIsTaskSubmissionsLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const items = await cachedQuery(
        `class_task_subs_teacher_${tag}`,
        async () => {
          const snap = await getDocs(
            query(collection(db, "task_submissions"), where("classId", "==", tag))
          );
          const list = snap.docs.map((d) => ({ id: d.id, firestoreId: d.id, ...d.data() }));
          list.sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));
          return list;
        },
        { forceRefresh }
      );
      setTaskSubmissions(items);
    } catch (e) {
      console.error("Error loading task submissions:", e);
    } finally {
      setIsTaskSubmissionsLoading(false);
    }
  };

  const handleDeleteTask = async (taskToDelete) => {
    if (!taskToDelete) return;

    const confirmed = await confirmDialog({
      title: "Delete Task?",
      message: "Are you sure you want to delete this task? All student submissions and grades for this task will be permanently lost.",
      confirmText: "Delete Task",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      const taskId = taskToDelete.firestoreId || taskToDelete.id;

      // Step A: Collect all R2 keys from task + submissions, then delete submission docs
      const subsQ = query(collection(db, "task_submissions"), where("taskId", "==", taskId));
      const subsSnap = await getDocs(subsQ);
      const r2KeySet = new Set(collectTaskMediaKeys(taskToDelete));
      subsSnap.docs.forEach((docSnap) => {
        collectSubmissionMediaKeys(docSnap.data()).forEach((key) => r2KeySet.add(key));
      });
      const deletePromises = subsSnap.docs.map(docSnap => deleteDoc(doc(db, "task_submissions", docSnap.id)));
      await Promise.all(deletePromises);

      // Step B: Delete main task doc
      await deleteDoc(doc(db, "tasks", taskId));

      // Step C: Delete collected media objects from R2 bucket
      if (r2KeySet.size > 0) {
        await deleteMediaFromR2([...r2KeySet]);
      }

      const tag = `${user.id}_${classId}`;
      invalidateCache(`class_tasks_teacher_${tag}`);
      invalidateCache(`class_task_subs_teacher_${tag}`);
      fetchedTabsRef.current["record"] = false;
      toast.success("Task and associated submissions deleted successfully.");
      loadTasks(true);
      loadTaskSubmissions(true);
    } catch (e) {
      console.error("Error deleting task:", e);
      toast.error("Failed to delete task: " + e.message);
    }
  };

  // Quick Manual Score Activity Modal Handlers
  const handleOpenQuickScoreTaskModal = () => {
    setEditingManualTask(null);
    setQuickTaskTitle("");
    setQuickTaskCategory("Written Task");
    setQuickTaskQuarter(getActiveTermLabel(academicCalendar, todayStr));
    setQuickTaskMaxScore(20);
    setQuickTaskDate(todayStr);
    setQuickTaskDescription("");
    setIsQuickScoreTaskModalOpen(true);
  };

  const handleOpenEditManualTaskModal = (task) => {
    if (!task) return;
    setEditingManualTask(task);
    setQuickTaskTitle(task.title || "");
    setQuickTaskCategory(task.category || "Written Task");
    setQuickTaskQuarter(normalizeTermLabel(task.term || task.quarter, task.dueDate || task.createdAt, academicCalendar));
    setQuickTaskMaxScore(task.maxScore || task.totalPoints || 20);
    setQuickTaskDate(task.dueDate || "");
    setQuickTaskDescription(task.description || "");
    setIsQuickScoreTaskModalOpen(true);
  };

  const handleSaveQuickScoreTask = async (openScoresImmediately = true) => {
    if (!quickTaskTitle.trim()) {
      toast.warning("Please enter an activity or task title.");
      return;
    }
    const numericMax = Number(quickTaskMaxScore);
    if (!numericMax || numericMax <= 0) {
      toast.warning("Please enter a valid max score (greater than 0).");
      return;
    }

    setIsSavingQuickTask(true);
    try {
      const tag = `${user.id}_${classId}`;
      const payload = {
        classId: tag,
        teacherId: user.id,
        academicYear: CURRENT_ACADEMIC_YEAR,
        title: quickTaskTitle.trim(),
        description: quickTaskDescription.trim(),
        dueDate: quickTaskDate || todayStr,
        quarter: quickTaskQuarter,
        category: quickTaskCategory,
        mode: "manual",
        maxScore: numericMax,
        totalPoints: numericMax,
        status: "published",
        updatedAt: new Date().toISOString()
      };

      let savedTaskDoc = null;
      if (editingManualTask) {
        const taskDocId = editingManualTask.firestoreId || editingManualTask.id;
        await updateDoc(doc(db, "tasks", taskDocId), payload);
        savedTaskDoc = { id: taskDocId, firestoreId: taskDocId, ...payload };

        try {
          const subsQ = query(collection(db, "task_submissions"), where("taskId", "==", taskDocId));
          const subsSnap = await getDocs(subsQ);
          if (!subsSnap.empty) {
            await Promise.all(
              subsSnap.docs.map((d) =>
                updateDoc(doc(db, "task_submissions", d.id), {
                  taskTitle: payload.title,
                  maxScore: numericMax,
                  category: payload.category,
                  quarter: payload.quarter,
                  updatedAt: new Date().toISOString()
                })
              )
            );
          }
        } catch (subErr) {
          console.warn("Could not cascade update task submissions:", subErr);
        }
      } else {
        const docRef = await addDoc(collection(db, "tasks"), {
          ...payload,
          createdAt: new Date().toISOString()
        });
        savedTaskDoc = { id: docRef.id, firestoreId: docRef.id, ...payload };
      }

      const wasEditing = !!editingManualTask;
      setIsQuickScoreTaskModalOpen(false);
      setEditingManualTask(null);
      invalidateCache(`class_tasks_teacher_${tag}`);
      invalidateCache(`class_task_subs_teacher_${tag}`);
      fetchedTabsRef.current["record"] = false;
      await Promise.all([loadTasks(true), loadTaskSubmissions(true)]);
      toast.success(wasEditing ? "Activity updated!" : "Activity created!");

      if (openScoresImmediately && !wasEditing && savedTaskDoc) {
        handleOpenTaskInputScoresModal(savedTaskDoc);
      }
    } catch (err) {
      toast.error("Failed to save activity: " + err.message);
    } finally {
      setIsSavingQuickTask(false);
    }
  };

  // Rapid Task 'Input Scores' Spreadsheet Modal Handlers
  const handleOpenTaskInputScoresModal = (task) => {
    if (!task) return;
    setSelectedTaskForScores(task);
    const taskDocId = task.firestoreId || task.id;
    const subsForThisTask = (taskSubmissions || []).filter(
      (sub) => sub.taskId === taskDocId || sub.taskId === task.id
    );

    const initialInputs = {};
    classStudents.forEach((studentObj) => {
      const stId = studentObj.uid || studentObj.id;
      const matchingSub = subsForThisTask.find(
        (sub) =>
          sub.studentId === stId ||
          sub.studentId === studentObj.id ||
          sub.studentId === studentObj.uid
      );
      if (
        matchingSub &&
        matchingSub.status === "graded" &&
        matchingSub.score !== undefined &&
        matchingSub.score !== null
      ) {
        initialInputs[stId] = String(matchingSub.score);
      }
    });

    setTaskScoreInputs(initialInputs);
    setTaskScoresSearchQuery("");
    setIsTaskInputScoresModalOpen(true);
  };

  const handleSetPerfectForAllTaskScores = () => {
    if (!selectedTaskForScores) return;
    const maxSc = Number(selectedTaskForScores.maxScore || selectedTaskForScores.totalPoints || 50);
    const nextInputs = { ...taskScoreInputs };
    classStudents
      .filter((st) => {
        if (!taskScoresSearchQuery.trim()) return true;
        return formatStudentName(st).toLowerCase().includes(taskScoresSearchQuery.toLowerCase());
      })
      .forEach((st) => {
        const stId = st.uid || st.id;
        nextInputs[stId] = String(maxSc);
      });
    setTaskScoreInputs(nextInputs);
  };

  const handleSaveAllTaskScores = async () => {
    if (!selectedTaskForScores) return;
    const taskDocId = selectedTaskForScores.firestoreId || selectedTaskForScores.id;
    const tag = `${user.id}_${classId}`;
    const maxScore = Number(selectedTaskForScores.maxScore || selectedTaskForScores.totalPoints || 50);

    const hasInvalidScore = classStudents.some((studentObj) => {
      const stId = studentObj.uid || studentObj.id;
      const raw = taskScoreInputs[stId];
      if (raw === "" || raw === null || raw === undefined) return false;
      const num = Number(raw);
      return Number.isNaN(num) || num < 0 || num > maxScore;
    });

    if (hasInvalidScore) {
      toast.warning(`One or more students have scores outside 0 to ${maxScore} points.`);
      return;
    }

    setIsSavingTaskScores(true);
    try {
      const subsForThisTask = (taskSubmissions || []).filter(
        (sub) => sub.taskId === taskDocId || sub.taskId === selectedTaskForScores.id
      );

      const batchPromises = classStudents.map(async (studentObj) => {
        const studentId = studentObj.uid || studentObj.id;
        const studentName = formatStudentName(studentObj);
        const existingSub = subsForThisTask.find(
          (s) =>
            s.studentId === studentId ||
            s.studentId === studentObj.id ||
            s.studentId === studentObj.uid
        );

        const rawScore = taskScoreInputs[studentId];
        const hasScore = rawScore !== "" && rawScore !== null && rawScore !== undefined;

        if (!hasScore) {
          if (existingSub) {
            const existingSubId = existingSub.firestoreId || existingSub.id;
            if (existingSub.answers && Object.keys(existingSub.answers).length > 0) {
              await updateDoc(doc(db, "task_submissions", existingSubId), {
                status: "pending_review",
                score: existingSub.objScore ?? 0,
                updatedAt: new Date().toISOString()
              });
            } else if (existingSub.status === "graded") {
              const keysToDelete = collectSubmissionMediaKeys(existingSub);
              await deleteDoc(doc(db, "task_submissions", existingSubId));
              if (keysToDelete.length > 0) {
                await deleteMediaFromR2(keysToDelete);
              }
            }
          }
          return;
        }

        const numericScore = Number(rawScore);
        const sharedFields = {
          score: numericScore,
          maxScore: maxScore,
          status: "graded",
          taskTitle: selectedTaskForScores.title || "",
          category: selectedTaskForScores.category || "Written Task",
          quarter: selectedTaskForScores.quarter || "1st Quarter",
          updatedAt: new Date().toISOString()
        };

        if (existingSub) {
          const existingSubId = existingSub.firestoreId || existingSub.id;
          await updateDoc(doc(db, "task_submissions", existingSubId), sharedFields);
        } else {
          const subDocId = `${studentId}_${taskDocId}`;
          await setDoc(
            doc(db, "task_submissions", subDocId),
            {
              taskId: taskDocId,
              classId: tag,
              teacherId: user.id,
              studentId: studentId,
              studentName: studentName,
              mode: selectedTaskForScores.mode || "manual",
              manualEntry: true,
              academicYear: CURRENT_ACADEMIC_YEAR,
              submittedAt: new Date().toISOString(),
              ...sharedFields
            },
            { merge: true }
          );
        }
      });

      await Promise.all(batchPromises);

      setIsTaskInputScoresModalOpen(false);
      setSelectedTaskForScores(null);
      setTaskScoreInputs({});
      setTaskGradeSuccessToast(true);
      setTimeout(() => setTaskGradeSuccessToast(false), 3000);
      invalidateCache(`class_task_subs_teacher_${tag}`);
      fetchedTabsRef.current["record"] = false;
      toast.success("Scores saved to E-Class Record!");
      await loadTaskSubmissions(true);
    } catch (err) {
      toast.error("Failed to save scores: " + err.message);
    } finally {
      setIsSavingTaskScores(false);
    }
  };

  const handleOpenExternalTaskGradingModal = (sub) => {
    setSelectedExternalTaskSub(sub);
    setExternalTaskScoreInput(sub.score !== undefined ? sub.score.toString() : "");
    setIsGradingExternalTaskModalOpen(true);
  };

  const handleSaveExternalTaskGrade = async (e) => {
    e.preventDefault();
    if (!selectedExternalTaskSub) return;
    const scoreVal = Number(externalTaskScoreInput) || 0;
    const maxVal = Number(selectedExternalTaskSub.maxScore) || 50;

    if (scoreVal < 0 || scoreVal > maxVal) {
      toast.warning(`Please enter a score between 0 and ${maxVal}.`);
      return;
    }

    setIsSavingExternalTaskGrade(true);
    try {
      const subDocId = selectedExternalTaskSub.firestoreId || selectedExternalTaskSub.id;
      await updateDoc(doc(db, "task_submissions", subDocId), {
        score: scoreVal,
        status: "graded"
      });

      setIsGradingExternalTaskModalOpen(false);
      setSelectedExternalTaskSub(null);
      setExternalTaskScoreInput("");
      invalidateCache(`class_task_subs_teacher_${user.id}_${classId}`);
      fetchedTabsRef.current["record"] = false;
      loadTaskSubmissions(true);
      toast.success("Grade saved successfully!");
    } catch (err) {
      toast.error("Failed to save grade: " + err.message);
    } finally {
      setIsSavingExternalTaskGrade(false);
    }
  };

  const handleOpenQuizGradingModal = (sub) => {
    setSelectedQuizSub(sub);
    const targetTask = tasks.find(t => t.firestoreId === sub.taskId || t.id === sub.taskId);
    const questions = targetTask?.questions || [];

    // 1. Initialize Subjective Scores
    if (sub.subjScoresDetail) {
      setManualQuizSubjScores(sub.subjScoresDetail);
    } else {
      const initialSubj = {};
      questions.forEach(q => {
        if (['fileUpload', 'essay', 'vocabulary'].includes(q.type)) {
          initialSubj[q.id] = 0;
        }
      });
      setManualQuizSubjScores(initialSubj);
    }

    setManualQuizObjScores(sub.objScoresDetail || {});
    setQuizFileAnnotations(sub.fileAnnotations || {});
    setQuizFileComments(sub.fileComments || {});

    if (!sub.objScoresDetail) {
      const initialObj = {};
      questions.forEach(q => {
        if (['multipleChoice', 'checkboxes', 'identification', 'matching'].includes(q.type)) {
          const pts = Number(q.points) || 1;
          const ans = sub.answers?.[q.id];
          if (q.type === 'matching') {
            initialObj[q.id] = gradeMatchingQuestion(q, ans).earnedPoints;
            return;
          }
          let isCorrect = false;
          if (q.type === 'multipleChoice') {
            isCorrect = Number(ans) === Number(q.correctOptionIndex);
          } else if (q.type === 'checkboxes') {
            const studentIndices = Array.isArray(ans) ? [...ans].sort((a, b) => a - b) : [];
            const teacherIndices = Array.isArray(q.correctOptionIndices) ? [...q.correctOptionIndices].sort((a, b) => a - b) : [Number(q.correctOptionIndex) || 0];
            isCorrect = JSON.stringify(studentIndices) === JSON.stringify(teacherIndices);
          } else if (q.type === 'identification') {
            const studentText = (ans || '').toString().trim().toLowerCase();
            const correctText = (q.correctAnswer || '').toString().trim().toLowerCase();
            isCorrect = !!studentText && studentText === correctText;
          }
          initialObj[q.id] = isCorrect ? pts : 0;
        }
      });
      setManualQuizObjScores(initialObj);
    }

    setIsGradingQuizModalOpen(true);
  };

  const handleFinalizeQuizGrade = async () => {
    if (!selectedQuizSub) return;
    setIsSavingQuizGrade(true);
    try {
      const calculatedSubjScore = Object.values(manualQuizSubjScores).reduce(
        (sum, pts) => sum + (Number(pts) || 0),
        0
      );
      const calculatedObjScore = Object.values(manualQuizObjScores).reduce(
        (sum, pts) => sum + (Number(pts) || 0),
        0
      );
      const totalFinalScore = calculatedObjScore + calculatedSubjScore;

      const sanitizedFileComments = Object.fromEntries(
        Object.entries(quizFileComments || {}).map(([k, v]) => [
          k,
          isRichTextEmpty(v) ? "" : sanitizeRichHtml(v)
        ])
      );

      const subDocId = selectedQuizSub.firestoreId || selectedQuizSub.id;
      await updateDoc(doc(db, "task_submissions", subDocId), {
        objScore: calculatedObjScore,
        objScoresDetail: manualQuizObjScores,
        subjScore: calculatedSubjScore,
        subjScoresDetail: manualQuizSubjScores,
        fileAnnotations: quizFileAnnotations,
        fileComments: sanitizedFileComments,
        score: totalFinalScore,
        status: "graded"
      });

      setIsGradingQuizModalOpen(false);
      setSelectedQuizSub(null);
      setManualQuizObjScores({});
      setManualQuizSubjScores({});
      setQuizFileAnnotations({});
      setQuizFileComments({});
      invalidateCache(`class_task_subs_teacher_${user.id}_${classId}`);
      fetchedTabsRef.current["record"] = false;
      loadTaskSubmissions(true);
      toast.success("Quiz grade saved successfully!");
    } catch (err) {
      toast.error("Failed to save quiz grade: " + err.message);
    } finally {
      setIsSavingQuizGrade(false);
    }
  };

  const handleMoveSubToPending = async (sub) => {
    try {
      const subDocId = sub.firestoreId || sub.id;
      await updateDoc(doc(db, "task_submissions", subDocId), {
        status: "pending_review"
      });
      invalidateCache(`class_task_subs_teacher_${user.id}_${classId}`);
      fetchedTabsRef.current["record"] = false;
      loadTaskSubmissions(true);
      toast.success("Submission moved to pending review.");
    } catch (err) {
      toast.error("Failed to move submission to pending: " + err.message);
    }
  };

  const handleMoveAllGradedToPending = async (subsToMove) => {
    if (!subsToMove || subsToMove.length === 0) return;
    const confirmed = await confirmDialog({
      title: "Move to Pending?",
      message: `Are you sure you want to move all ${subsToMove.length} submission(s) in this term back to Pending Review?`,
      confirmText: "Move to Pending",
      type: "warning"
    });
    if (!confirmed) return;

    try {
      setIsTaskSubmissionsLoading(true);
      await Promise.all(
        subsToMove.map((s) => {
          const subDocId = s.firestoreId || s.id;
          return updateDoc(doc(db, "task_submissions", subDocId), {
            status: "pending_review"
          });
        })
      );
      invalidateCache(`class_task_subs_teacher_${user.id}_${classId}`);
      fetchedTabsRef.current["record"] = false;
      loadTaskSubmissions(true);
      toast.success(`Moved ${subsToMove.length} submission(s) to pending.`);
    } catch (err) {
      toast.error("Failed to move submissions to pending: " + err.message);
    } finally {
      setIsTaskSubmissionsLoading(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 6: E-CLASS RECORD LOGIC (PHASE 3)
  // -------------------------------------------------------------
  useEffect(() => {
    if (activeTab === "record") {
      if (!fetchedTabsRef.current["record"]) {
        loadEClassRecordData();
        fetchedTabsRef.current["record"] = true;
      }
    }
  }, [activeTab, classId, user?.id]);

  const loadEClassRecordData = async (forceRefresh = false) => {
    if (!classId || !user) return;
    setRecordDataLoading(true);
    try {
      const tag = `${user.id}_${classId}`;
      const classIdVariants = Array.from(new Set([tag, classId, decodeURIComponent(classId)]));
      const isMath =
        (classId || "").toLowerCase().includes("math") ||
        (classInfo?.subject || "").toLowerCase().includes("math") ||
        (classInfo?.name || "").toLowerCase().includes("math");

      const [examsList, tasksList, examSubsList, taskSubsList, vocabSubsList, diariesList, sessionsList] =
        await Promise.all([
          cachedQuery(
            `class_exams_teacher_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "exams"), where("classId", "==", tag))
              );
              const items = snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
              items.sort((a, b) => {
                const timeA = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(a.createdAt || 0);
                const timeB = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt || 0);
                return timeB - timeA;
              });
              return items;
            },
            { forceRefresh }
          ),
          cachedQuery(
            `class_tasks_teacher_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "tasks"), where("classId", "==", tag))
              );
              const items = snap.docs.map((d) => ({ id: d.id, firestoreId: d.id, ...d.data() }));
              items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
              return items;
            },
            { forceRefresh }
          ),
          cachedQuery(
            `class_exam_subs_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "exam_submissions"), where("classId", "in", classIdVariants))
              );
              return snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
            },
            { forceRefresh }
          ),
          cachedQuery(
            `class_task_subs_teacher_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "task_submissions"), where("classId", "==", tag))
              );
              const items = snap.docs.map((d) => ({ id: d.id, firestoreId: d.id, ...d.data() }));
              items.sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));
              return items;
            },
            { forceRefresh }
          ),
          cachedQuery(
            `class_all_vocab_subs_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "vocab_submissions"), where("classId", "in", classIdVariants))
              );
              return snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
            },
            { forceRefresh }
          ),
          isMath
            ? cachedQuery(
                `teacher_diaries_${user.id}`,
                async () => {
                  const snap = await getDocs(
                    query(collection(db, "diaries"), where("mathTeacherId", "==", user.id))
                  );
                  return snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
                },
                { forceRefresh }
              )
            : Promise.resolve([]),
          cachedQuery(
            `class_sessions_${tag}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "sessions"), where("classId", "in", classIdVariants))
              );
              return snap.docs.map((d) => ({ firestoreId: d.id, id: d.id, ...d.data() }));
            },
            { forceRefresh }
          )
        ]);

      setAllClassExams(examsList);
      setAllClassTasks(tasksList);
      setAllClassExamSubs(examSubsList);
      setAllClassTaskSubs(taskSubsList);
      setAllClassVocabSubs(vocabSubsList);
      setAllClassDiaries(diariesList);
      setAllClassSessions(sessionsList);
    } catch (e) {
      console.error("Error loading E-Class Record data:", e);
    } finally {
      setRecordDataLoading(false);
    }
  };

  const isMathClass = (classId || "")?.toLowerCase()?.includes("math") ||
    (classInfo?.subject || "")?.toLowerCase()?.includes("math") ||
    (classInfo?.name || "")?.toLowerCase()?.includes("math") ||
    false;

  const activeWeightConfig =
    DEPED_WEIGHT_PROFILES[recordWeightProfile] || DEPED_WEIGHT_PROFILES.core;

  const eClassRecordModel = useMemo(() => {
    const termSheets = {};
    for (const termKey of TRIMESTER_KEYS) {
      termSheets[termKey] = buildTermGradeSheet({
        termKey,
        students: classStudents || [],
        tasks: allClassTasks || [],
        exams: allClassExams || [],
        taskSubs: allClassTaskSubs || [],
        examSubs: allClassExamSubs || [],
        vocabSubs: allClassVocabSubs || [],
        diaries: allClassDiaries || [],
        sessions: allClassSessions || [],
        isMathClass,
        weightProfile: recordWeightProfile,
        includeVocabDiary: includeVocabDiaryInPT,
        calendar: academicCalendar
      });
    }
    const summarySheet = buildSummaryGradeSheet({
      students: classStudents || [],
      termSheets
    });
    return { termSheets, summarySheet };
  }, [
    classStudents,
    allClassTasks,
    allClassExams,
    allClassTaskSubs,
    allClassExamSubs,
    allClassVocabSubs,
    allClassDiaries,
    allClassSessions,
    isMathClass,
    recordWeightProfile,
    includeVocabDiaryInPT,
    academicCalendar
  ]);

  const activeTermSheet =
    recordTerm !== "SUMMARY"
      ? eClassRecordModel.termSheets[recordTerm] || eClassRecordModel.termSheets["TERM 1"]
      : null;

  const openEcrQuickAdd = (categoryType) => {
    setEcrQuickAddCategory(categoryType);
    setEcrQuickAddTitle("");
    setEcrQuickAddMaxScore(categoryType === "ww" ? "20" : "50");
  };

  const handleQuickAddEcrColumn = async (e) => {
    e.preventDefault();
    const cleanTitle = String(ecrQuickAddTitle || "").trim();
    const maxScoreNum = Number(ecrQuickAddMaxScore);
    if (!cleanTitle) {
      toast.warning("Please enter a column title.");
      return;
    }
    if (!maxScoreNum || Number.isNaN(maxScoreNum) || maxScoreNum <= 0) {
      toast.warning("Highest Possible Score must be greater than 0.");
      return;
    }

    setIsCreatingEcrCol(true);
    try {
      const tag = `${user.id}_${classId}`;
      const termLabel = termKeyToLabel(recordTerm === "SUMMARY" ? getActiveTermKey(academicCalendar, todayStr) : recordTerm);
      const categoryLabel = ecrQuickAddCategory === "ww" ? "Written Task" : "Performance Task";

      const newTaskPayload = {
        classId: tag,
        teacherId: user.id,
        title: cleanTitle,
        description: "",
        category: categoryLabel,
        term: termLabel,
        quarter: termLabel,
        mode: "manual",
        status: "published",
        maxScore: maxScoreNum,
        totalPoints: maxScoreNum,
        dueDate: todayStr,
        academicYear: academicCalendar?.academicYear || CURRENT_ACADEMIC_YEAR,
        createdAt: new Date().toISOString()
      };

      const docRef = await addDoc(collection(db, "tasks"), newTaskPayload);
      const createdTask = { id: docRef.id, firestoreId: docRef.id, ...newTaskPayload };

      setAllClassTasks((prev) => [...prev, createdTask]);
      setTasks((prev) => [createdTask, ...prev]);
      invalidateCache(`class_tasks_teacher_${tag}`);
      setEcrQuickAddCategory(null);
      setEcrQuickAddTitle("");
      toast.success(`Added "${cleanTitle}" (${categoryLabel}) to Class Record!`);
    } catch (err) {
      toast.error("Failed to add column: " + err.message);
    } finally {
      setIsCreatingEcrCol(false);
    }
  };

  const handleSaveEcrColMeta = async (e) => {
    if (e) e.preventDefault();
    if (!editingEcrCol) return;
    const cleanTitle = String(editingEcrCol.title || "").trim();
    const maxScoreNum = Number(editingEcrCol.maxScore);
    if (!cleanTitle || !maxScoreNum || Number.isNaN(maxScoreNum) || maxScoreNum <= 0) {
      toast.warning("Please enter a valid title and max score above 0.");
      return;
    }

    setIsUpdatingEcrCol(true);
    try {
      const tag = `${user.id}_${classId}`;
      await updateDoc(doc(db, "tasks", editingEcrCol.id), {
        title: cleanTitle,
        maxScore: maxScoreNum,
        totalPoints: maxScoreNum,
        updatedAt: new Date().toISOString()
      });

      const applyUpdate = (list) =>
        list.map((t) =>
          (t.firestoreId || t.id) === editingEcrCol.id
            ? { ...t, title: cleanTitle, maxScore: maxScoreNum, totalPoints: maxScoreNum }
            : t
        );
      setAllClassTasks(applyUpdate);
      setTasks(applyUpdate);
      invalidateCache(`class_tasks_teacher_${tag}`);
      setEditingEcrCol(null);
      toast.success("Column updated!");
    } catch (err) {
      toast.error("Failed to update column: " + err.message);
    } finally {
      setIsUpdatingEcrCol(false);
    }
  };

  const handleDeleteEcrColumn = async (item) => {
    if (!item?.id) return;
    const confirmed = await confirmDialog({
      title: `Delete "${item.title}"?`,
      message: "This removes the column and all scores entered in it from both the Class Record and Tasks tab.",
      confirmText: "Delete Column",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      const tag = `${user.id}_${classId}`;
      const subsQ = query(collection(db, "task_submissions"), where("taskId", "==", item.id));
      const subsSnap = await getDocs(subsQ);
      await Promise.all(subsSnap.docs.map((d) => deleteDoc(doc(db, "task_submissions", d.id))));
      await deleteDoc(doc(db, "tasks", item.id));

      setAllClassTasks((prev) => prev.filter((t) => (t.firestoreId || t.id) !== item.id));
      setTasks((prev) => prev.filter((t) => (t.firestoreId || t.id) !== item.id));
      setAllClassTaskSubs((prev) => prev.filter((s) => s.taskId !== item.id));
      setTaskSubmissions((prev) => prev.filter((s) => s.taskId !== item.id));
      invalidateCache(`class_tasks_teacher_${tag}`);
      invalidateCache(`class_task_subs_teacher_${tag}`);
      toast.success(`Removed "${item.title}".`);
    } catch (err) {
      toast.error("Failed to delete column: " + err.message);
    }
  };

  const handleSaveInlineEcrScore = async (item, row, rawValue) => {
    const cellKey = `${item.id}::${row.studentId}`;
    const trimmed = String(rawValue ?? "").trim();
    const clearDraft = () =>
      setEcrInlineDrafts((prev) => {
        if (!(cellKey in prev)) return prev;
        const copy = { ...prev };
        delete copy[cellKey];
        return copy;
      });

    const existingSub = (allClassTaskSubs || []).find(
      (s) =>
        (s.taskId === item.id || s.taskId === item.firestoreId) &&
        (s.studentId === row.studentId ||
          (row.student?.id && s.studentId === row.student.id) ||
          (row.student?.uid && s.studentId === row.student.uid))
    );

    if (trimmed === "") {
      clearDraft();
      if (!existingSub) return;
      if (existingSub.status === "graded" && (!existingSub.answers || Object.keys(existingSub.answers).length === 0)) {
        setSavingEcrCellKey(cellKey);
        try {
          const existingId = existingSub.firestoreId || existingSub.id;
          await deleteDoc(doc(db, "task_submissions", existingId));
          const tag = `${user.id}_${classId}`;
          setAllClassTaskSubs((prev) => prev.filter((s) => (s.firestoreId || s.id) !== existingId));
          setTaskSubmissions((prev) => prev.filter((s) => (s.firestoreId || s.id) !== existingId));
          invalidateCache(`class_task_subs_teacher_${tag}`);
        } catch (err) {
          toast.error("Failed to clear score: " + err.message);
        } finally {
          setSavingEcrCellKey(null);
        }
      }
      return;
    }

    const maxScore = Number(item.maxScore) || 50;
    const numericScore = Number(trimmed);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > maxScore) {
      toast.warning(`Score must be between 0 and ${maxScore}.`);
      clearDraft();
      return;
    }

    if (existingSub && Number(existingSub.score) === numericScore) {
      clearDraft();
      return;
    }

    setSavingEcrCellKey(cellKey);
    try {
      const tag = `${user.id}_${classId}`;
      const termLabel = termKeyToLabel(recordTerm === "SUMMARY" ? getActiveTermKey(academicCalendar, todayStr) : recordTerm);
      const sharedFields = {
        score: numericScore,
        maxScore,
        status: "graded",
        taskTitle: item.title || "",
        quarter: termLabel,
        updatedAt: new Date().toISOString()
      };

      if (existingSub) {
        const existingId = existingSub.firestoreId || existingSub.id;
        await updateDoc(doc(db, "task_submissions", existingId), sharedFields);
        const applySubUpdate = (list) =>
          list.map((s) => ((s.firestoreId || s.id) === existingId ? { ...s, ...sharedFields } : s));
        setAllClassTaskSubs(applySubUpdate);
        setTaskSubmissions(applySubUpdate);
      } else {
        const subDocId = `${row.studentId}_${item.id}`;
        const createdPayload = {
          taskId: item.id,
          classId: tag,
          teacherId: user.id,
          studentId: row.studentId,
          studentName: row.studentName || "Student",
          studentCode: row.studentCode || "",
          ...sharedFields,
          submittedAt: new Date().toISOString(),
          gradedAt: new Date().toISOString()
        };
        await setDoc(doc(db, "task_submissions", subDocId), createdPayload);
        const createdSub = { id: subDocId, firestoreId: subDocId, ...createdPayload };
        setAllClassTaskSubs((prev) => [...prev, createdSub]);
        setTaskSubmissions((prev) => [...prev, createdSub]);
      }

      invalidateCache(`class_task_subs_teacher_${tag}`);
      clearDraft();
    } catch (err) {
      toast.error("Failed to save score: " + err.message);
    } finally {
      setSavingEcrCellKey(null);
    }
  };

  const handleExportDepEdExcel = async () => {
    if ((classStudents || []).length === 0) {
      toast.warning("No students enrolled to export.");
      return;
    }
    setIsExportingEClassExcel(true);
    try {
      const fileName = await exportEClassRecordToExcel({
        classId,
        classInfo,
        teacherName: user?.name || user?.displayName || "",
        academicYear: CURRENT_ACADEMIC_YEAR,
        weightProfile: recordWeightProfile,
        includeVocabDiary: includeVocabDiaryInPT,
        students: classStudents || [],
        termSheets: eClassRecordModel.termSheets,
        summarySheet: eClassRecordModel.summarySheet
      });
      toast.success(`Exported ${fileName}`);
    } catch (err) {
      console.error("DepEd Excel export failed:", err);
      toast.error("Failed to export DepEd Excel: " + err.message);
    } finally {
      setIsExportingEClassExcel(false);
    }
  };

  const handleExportCSV = () => {
    if ((classStudents || []).length === 0) {
      toast.warning("No students enrolled to export.");
      return;
    }

    let headers = [];
    let csvRows = [];

    if (recordTerm === "SUMMARY") {
      headers = [
        '"Student Name"',
        '"Student Code"',
        '"TERM 1"',
        '"TERM 2"',
        '"TERM 3"',
        '"FINAL GRADE"',
        '"DESCRIPTOR"',
        '"REMARK"'
      ];
      csvRows = (eClassRecordModel.summarySheet?.rows || []).map((row) =>
        [
          `"${(row.studentName || "Student").replace(/"/g, '""')}"`,
          `"${(row.studentCode || "").replace(/"/g, '""')}"`,
          row.term1 ?? "",
          row.term2 ?? "",
          row.term3 ?? "",
          row.finalGrade ?? "",
          `"${row.descriptor || ""}"`,
          `"${row.remark || ""}"`
        ].join(",")
      );
    } else if (activeTermSheet) {
      const { wwItems, ptItems, stTeSlots, weights, rows } = activeTermSheet;
      headers = ['"Student Name"', '"Student Code"'];
      wwItems.forEach((item, idx) =>
        headers.push(`"WW${idx + 1}: ${item.title.replace(/"/g, '""')} (${Number(item.maxScore)} PTS)"`)
      );
      headers.push(
        '"WW Total"',
        '"WW PS"',
        `"WW WS (${Math.round(weights.ww * 100)}%)"`
      );
      ptItems.forEach((item, idx) =>
        headers.push(`"PT${idx + 1}: ${item.title.replace(/"/g, '""')} (${Number(item.maxScore)} PTS)"`)
      );
      headers.push(
        '"PT Total"',
        '"PT PS"',
        `"PT WS (${Math.round(weights.pt * 100)}%)"`
      );
      headers.push(
        `"ST1 (${stTeSlots.st1 ? stTeSlots.st1.maxScore : 0} PTS)"`,
        `"ST2 (${stTeSlots.st2 ? stTeSlots.st2.maxScore : 0} PTS)"`,
        `"TE (${stTeSlots.te ? stTeSlots.te.maxScore : 0} PTS)"`,
        '"ST-TE Total"',
        '"ST-TE PS"',
        `"ST-TE WS (${Math.round(weights.stTe * 100)}%)"`,
        '"Initial Grade"',
        '"TERM GRADE"',
        '"DESCRIPTOR"'
      );

      csvRows = (rows || []).map((row) => {
        const cols = [
          `"${(row.studentName || "Student").replace(/"/g, '""')}"`,
          `"${(row.studentCode || "").replace(/"/g, '""')}"`,
          ...row.wwScores,
          row.wwTotal ?? "",
          row.wwPS ?? "",
          row.wwWS ?? "",
          ...row.ptScores,
          row.ptTotal ?? "",
          row.ptPS ?? "",
          row.ptWS ?? "",
          row.st1Score ?? "",
          row.st2Score ?? "",
          row.teScore ?? "",
          row.stTeTotal ?? "",
          row.stTePS ?? "",
          row.stTeWS ?? "",
          row.initialGrade ?? "",
          row.termGrade ?? "",
          `"${row.descriptor || ""}"`
        ];
        return cols.join(",");
      });
    }

    const csvString = [headers.join(","), ...csvRows].join("\n");
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `DepEd_ECR_${classId}_${recordTerm.replace(/\s+/g, "_")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  let nextTaskQId = (taskQuestions || []).length > 0
    ? Math.max(...(taskQuestions || []).map(q => Number(q.id) || 0)) + 1
    : 1;

  const addTaskQuestion = (type) => {
    const qId = Date.now() + Math.floor(Math.random() * 1000);
    const base = {
      id: qId,
      type: type || "multipleChoice",
      text: "",
      prompt: "",
      points: 1,
      required: true,
      rationale: "",
      options: [""],
      correctOptionIndex: 0,
      correctOptionIndices: [0],
      correctAnswer: "",
      vocabularyPairs: [{ id: `t-vp-${Date.now()}`, word: "", definition: "" }],
      rubric: "",
      minWordCount: 50,
      title: "",
      description: "",
      content: ""
    };

    let newQ = { ...base };
    switch (type) {
      case "multipleChoice":
        newQ.options = [""];
        newQ.correctOptionIndex = 0;
        break;
      case "checkboxes":
        newQ.options = [""];
        newQ.correctOptionIndices = [0];
        break;
      case "identification":
        newQ.correctAnswer = "";
        break;
      case "matching":
        newQ.matchingPairs = createDefaultMatchingPairs(3);
        newQ.matchingDistractors = [];
        newQ.points = 3;
        newQ.pointsCustomized = false;
        break;
      case "vocabulary":
        newQ.vocabularyPairs = [{ id: `t-vp-${Date.now()}`, word: "", definition: "" }];
        break;
      case "essay":
        newQ.rubric = "";
        newQ.minWordCount = 50;
        break;
      case "fileUpload":
        newQ.points = 1;
        newQ.uploadMode = "both";
        newQ.maxFiles = MAX_SUBMISSION_FILES;
        newQ.referenceFiles = [];
        break;
      case "section":
        newQ.title = "";
        newQ.description = "";
        newQ.points = 0;
        break;
      case "info":
        newQ.content = "";
        newQ.points = 0;
        break;
      case "image":
        newQ.points = 0;
        newQ.required = false;
        newQ.imageUrl = "";
        newQ.imageName = "";
        newQ.caption = "";
        newQ.imageSize = "medium";
        break;
      default:
        break;
    }

    setTaskQuestions((prev) => {
      const list = prev || [];
      if (!activeTaskQuestionId) {
        return [...list, newQ];
      }
      const activeIdx = list.findIndex((q) => q.id === activeTaskQuestionId);
      if (activeIdx === -1) {
        return [...list, newQ];
      }
      const updated = [...list];
      updated.splice(activeIdx + 1, 0, newQ);
      return updated;
    });

    setActiveTaskQuestionId(qId);
  };

  const updateTaskQuestion = (qId, field, value) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        if (field === "text" || field === "prompt") {
          return { ...q, text: value, prompt: value };
        }
        return { ...q, [field]: value };
      })
    );
  };

  const deleteTaskQuestion = (qId) => {
    const targetQ = (taskQuestions || []).find((q) => q.id === qId);
    if (targetQ) {
      cleanupRemovedBuilderMedia(collectQuestionMediaKeys(targetQ));
    }
    setTaskQuestions((prev) => (prev || []).filter((q) => q.id !== qId));
    if (activeTaskQuestionId === qId) {
      setActiveTaskQuestionId(null);
    }
  };

  const duplicateTaskQuestion = (qId) => {
    setTaskQuestions((prev) => {
      const list = prev || [];
      const idx = list.findIndex((q) => q.id === qId);
      if (idx === -1) return list;
      const target = list[idx];
      const duplicated = {
        ...JSON.parse(JSON.stringify(target)),
        id: Date.now() + Math.floor(Math.random() * 1000)
      };
      const updated = [...list];
      updated.splice(idx + 1, 0, duplicated);
      setActiveTaskQuestionId(duplicated.id);
      return updated;
    });
  };

  const updateTaskOption = (qId, optIdx, value) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const newOpts = [...(q.options || [""])];
        newOpts[optIdx] = value;
        return { ...q, options: newOpts };
      })
    );
  };

  const handleOptionKeyDown = (e, qId, optIdx) => {
    if (e.key === "Enter") {
      e.preventDefault();
      setTaskQuestions((prev) =>
        (prev || []).map((q) => {
          if (q.id !== qId) return q;
          const currentOpts = [...(q.options && q.options.length > 0 ? q.options : [""])];
          currentOpts.splice(optIdx + 1, 0, "");
          return { ...q, options: currentOpts };
        })
      );
      setTimeout(() => {
        const nextInput = document.getElementById(`opt-input-${qId}-${optIdx + 1}`);
        if (nextInput) nextInput.focus();
      }, 50);
    } else if (e.key === "Backspace" && (e.target.value === "" || e.target.value === undefined)) {
      const q = (taskQuestions || []).find((item) => item.id === qId);
      if (q && q.options && q.options.length > 1) {
        e.preventDefault();
        removeTaskOption(qId, optIdx);
        setTimeout(() => {
          const prevIdx = Math.max(0, optIdx - 1);
          const prevInput = document.getElementById(`opt-input-${qId}-${prevIdx}`);
          if (prevInput) prevInput.focus();
        }, 50);
      }
    }
  };

  const handleOptionPaste = (e, qId, optIdx) => {
    e.preventDefault();
    const html = e.clipboardData?.getData("text/html");
    const rawText = e.clipboardData?.getData("text/plain") || "";

    // Convert HTML with superscripts/exponents/subscripts to formatted unicode text
    let formattedText = "";
    if (html && (html.includes("sup") || html.includes("sub") || html.includes("vertical-align") || html.includes("mso-"))) {
      formattedText = convertHtmlToFormattedText(html);
    } else {
      // If plain text, convert caret exponents like ^2 to ²
      formattedText = rawText.replace(/\^([0-9a-zA-Z+-]+)/g, (_, exp) => toUnicodeSuperscript(exp));
    }

    if (!formattedText) formattedText = rawText;

    const lines = formattedText
      .split(/\r?\n/)
      .map((line) => line.trim())
      // Clean leading option letters like "A. ", "A) ", "1. ", "• "
      .map((line) => line.replace(/^([A-Za-z0-9][\.\)]|[\u2022\u25E6\u25AA\-])\s+/, "").trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) return;

    if (lines.length === 1) {
      // Single option paste
      const targetInput = e.target;
      const start = targetInput.selectionStart || 0;
      const end = targetInput.selectionEnd || 0;
      const currentVal = targetInput.value || "";
      const newVal = currentVal.slice(0, start) + lines[0] + currentVal.slice(end);
      updateTaskOption(qId, optIdx, newVal);
      setTimeout(() => {
        const nextPos = start + lines[0].length;
        if (targetInput.setSelectionRange) {
          targetInput.setSelectionRange(nextPos, nextPos);
        }
      }, 20);
      return;
    }

    // Multi-line options paste
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const currentOpts = [...(q.options && q.options.length > 0 ? q.options : [""])];
        currentOpts[optIdx] = lines[0];
        currentOpts.splice(optIdx + 1, 0, ...lines.slice(1));
        return { ...q, options: currentOpts };
      })
    );

    setTimeout(() => {
      const lastIdx = optIdx + lines.length - 1;
      const lastInput = document.getElementById(`opt-input-${qId}-${lastIdx}`);
      if (lastInput) lastInput.focus();
    }, 50);
  };

  const toggleTaskCheckboxOption = (qId, optIdx) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const currentIndices = q.correctOptionIndices || [];
        const isSelected = currentIndices.includes(optIdx);
        const newIndices = isSelected
          ? currentIndices.filter((i) => i !== optIdx)
          : [...currentIndices, optIdx].sort((a, b) => a - b);
        return { ...q, correctOptionIndices: newIndices };
      })
    );
  };

  const addTaskOption = (qId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return { ...q, options: [...(q.options || []), ""] };
      })
    );
    setTimeout(() => {
      const targetQ = (taskQuestions || []).find((q) => q.id === qId);
      const newIdx = targetQ ? (targetQ.options || []).length : 0;
      const newEl = document.getElementById(`opt-input-${qId}-${newIdx}`);
      if (newEl) newEl.focus();
    }, 50);
  };

  const removeTaskOption = (qId, optIdx) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const newOpts = (q.options || []).filter((_, i) => i !== optIdx);
        let corrIdx = q.correctOptionIndex || 0;
        if (optIdx === corrIdx) corrIdx = 0;
        else if (optIdx < corrIdx) corrIdx--;

        const currentIndices = q.correctOptionIndices || [];
        const updatedIndices = currentIndices
          .filter((i) => i !== optIdx)
          .map((i) => (i > optIdx ? i - 1 : i));

        return {
          ...q,
          options: newOpts.length > 0 ? newOpts : [""],
          correctOptionIndex: Math.max(0, Math.min(corrIdx, (newOpts.length || 1) - 1)),
          correctOptionIndices: updatedIndices.length > 0 ? updatedIndices : [0]
        };
      })
    );
  };

  const addTaskVocabPair = (qId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const newId = `t-vp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        return { ...q, vocabularyPairs: [...(q.vocabularyPairs || []), { id: newId, word: "", definition: "" }] };
      })
    );
  };

  const updateTaskVocabPair = (qId, pairId, field, value) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return {
          ...q,
          vocabularyPairs: (q.vocabularyPairs || []).map((p) => (p.id === pairId ? { ...p, [field]: value } : p))
        };
      })
    );
  };

  const removeTaskVocabPair = (qId, pairId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return { ...q, vocabularyPairs: (q.vocabularyPairs || []).filter((p) => p.id !== pairId) };
      })
    );
  };

  // --- Matching Activity & Teacher Reference File Handlers ---
  const addMatchingPair = (qId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const currentPairs = q.matchingPairs || [];
        if (currentPairs.length >= MAX_MATCHING_PAIRS) return q;
        const newId = `mp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const nextPairs = [
          ...currentPairs,
          { id: newId, leftText: "", leftImageUrl: "", rightText: "", rightImageUrl: "" }
        ];
        return {
          ...q,
          matchingPairs: nextPairs,
          points: q.pointsCustomized ? q.points : nextPairs.length
        };
      })
    );
  };

  const updateMatchingPair = (qId, pairId, field, value) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return {
          ...q,
          matchingPairs: (q.matchingPairs || []).map((p) =>
            p.id === pairId ? { ...p, [field]: value } : p
          )
        };
      })
    );
  };

  const removeMatchingPair = (qId, pairId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const currentPairs = q.matchingPairs || [];
        if (currentPairs.length <= MIN_MATCHING_PAIRS) return q;
        const nextPairs = currentPairs.filter((p) => p.id !== pairId);
        return {
          ...q,
          matchingPairs: nextPairs,
          points: q.pointsCustomized ? q.points : nextPairs.length
        };
      })
    );
  };

  const addMatchingDistractor = (qId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        const current = q.matchingDistractors || [];
        if (current.length >= MAX_MATCHING_DISTRACTORS) return q;
        const newId = `md-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        return {
          ...q,
          matchingDistractors: [...current, { id: newId, text: "", imageUrl: "" }]
        };
      })
    );
  };

  const updateMatchingDistractor = (qId, distractorId, field, value) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return {
          ...q,
          matchingDistractors: (q.matchingDistractors || []).map((d) =>
            d.id === distractorId ? { ...d, [field]: value } : d
          )
        };
      })
    );
  };

  const removeMatchingDistractor = (qId, distractorId) => {
    setTaskQuestions((prev) =>
      (prev || []).map((q) => {
        if (q.id !== qId) return q;
        return {
          ...q,
          matchingDistractors: (q.matchingDistractors || []).filter((d) => d.id !== distractorId)
        };
      })
    );
  };

  const handleUploadMatchingItemImage = async (qId, itemId, targetType, field, file) => {
    if (!file) return;
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const uploadKey = `${qId}_${itemId}_${field}`;
    setUploadingMatchingImgKey(uploadKey);
    try {
      const currentQ = (taskQuestions || []).find((q) => q.id === qId);
      const currentItem = targetType === "distractor"
        ? (currentQ?.matchingDistractors || []).find((d) => d.id === itemId)
        : (currentQ?.matchingPairs || []).find((p) => p.id === itemId);
      const prevImageUrl = currentItem?.[field] || "";

      const uploaded = await uploadMediaToR2(file, {
        category: "task-media",
        calendar: academicCalendar
      });
      trackUploadedBuilderMedia(uploaded);
      if (targetType === "distractor") {
        updateMatchingDistractor(qId, itemId, field, uploaded.url);
      } else {
        updateMatchingPair(qId, itemId, field, uploaded.url);
      }
      if (prevImageUrl && prevImageUrl !== uploaded.url) {
        cleanupRemovedBuilderMedia([prevImageUrl]);
      }
      toast.success("Image attached!");
    } catch (err) {
      toast.error(err.message || "Failed to upload image.");
    } finally {
      setUploadingMatchingImgKey(null);
    }
  };

  const handleUploadTaskReferenceFiles = async (fileList) => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const remaining = MAX_TASK_REFERENCE_FILES - taskReferenceFiles.length;
    if (remaining <= 0) {
      toast.warning(`Maximum of ${MAX_TASK_REFERENCE_FILES} reference files allowed.`);
      return;
    }
    const toUpload = picked.slice(0, remaining);
    if (picked.length > remaining) {
      toast.warning(`Only uploading the first ${remaining} file(s).`);
    }
    setUploadingTaskRefFiles(true);
    const added = [];
    for (const f of toUpload) {
      try {
        const meta = await uploadMediaToR2(f, {
          category: "task-media",
          calendar: academicCalendar
        });
        trackUploadedBuilderMedia(meta);
        added.push(meta);
      } catch (err) {
        toast.error(err.message || `Failed to upload ${f.name}`);
      }
    }
    if (added.length > 0) {
      setTaskReferenceFiles((prev) => [...prev, ...added]);
      toast.success(`Attached ${added.length} reference file${added.length > 1 ? "s" : ""}!`);
    }
    setUploadingTaskRefFiles(false);
  };

  const handleUploadQuestionReferenceFiles = async (qId, fileList) => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const targetQ = (taskQuestions || []).find((q) => q.id === qId);
    const existing = Array.isArray(targetQ?.referenceFiles) ? targetQ.referenceFiles : [];
    const remaining = MAX_QUESTION_REFERENCE_FILES - existing.length;
    if (remaining <= 0) {
      toast.warning(`Maximum of ${MAX_QUESTION_REFERENCE_FILES} files allowed for this question.`);
      return;
    }
    const toUpload = picked.slice(0, remaining);
    setUploadingQuestionRefId(qId);
    const added = [];
    for (const f of toUpload) {
      try {
        const meta = await uploadMediaToR2(f, {
          category: "task-media",
          calendar: academicCalendar
        });
        trackUploadedBuilderMedia(meta);
        added.push(meta);
      } catch (err) {
        toast.error(err.message || `Failed to upload ${f.name}`);
      }
    }
    if (added.length > 0) {
      updateTaskQuestion(qId, "referenceFiles", [...existing, ...added]);
      toast.success(`Attached ${added.length} question file${added.length > 1 ? "s" : ""}!`);
    }
    setUploadingQuestionRefId(null);
  };

  const handleUploadQuestionImageFile = async (qId, file) => {
    if (!file) return;
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const targetQ = (taskQuestions || []).find((q) => q.id === qId);
    const prevDiagramUrl = targetQ?.imageUrl;
    setUploadingQuestionImageId(qId);
    try {
      const uploaded = await uploadMediaToR2(file, {
        category: "task-media",
        calendar: academicCalendar
      });
      trackUploadedBuilderMedia(uploaded);
      updateTaskQuestion(qId, "imageUrl", uploaded.url);
      updateTaskQuestion(qId, "imageName", uploaded.name);
      if (prevDiagramUrl && prevDiagramUrl !== uploaded.url) {
        cleanupRemovedBuilderMedia([prevDiagramUrl]);
      }
      toast.success("Question image attached!");
    } catch (err) {
      toast.error(err.message || "Failed to attach image.");
    } finally {
      setUploadingQuestionImageId(null);
    }
  };

  const handleImportQuestionImageUrl = async (qId, imageUrl, suggestedName = "") => {
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const targetQ = (taskQuestions || []).find((q) => q.id === qId);
    const prevDiagramUrl = targetQ?.imageUrl;
    setUploadingQuestionImageId(qId);
    try {
      const uploaded = await importImageUrlToR2(imageUrl, {
        category: "task-media",
        calendar: academicCalendar,
        suggestedName
      });
      trackUploadedBuilderMedia(uploaded);
      updateTaskQuestion(qId, "imageUrl", uploaded.url);
      updateTaskQuestion(qId, "imageName", uploaded.name);
      if (prevDiagramUrl && prevDiagramUrl !== uploaded.url) {
        cleanupRemovedBuilderMedia([prevDiagramUrl]);
      }
      toast.success("Question image attached!");
    } finally {
      setUploadingQuestionImageId(null);
    }
  };

  const handleImportMatchingItemImageUrl = async (qId, itemId, targetType, field, imageUrl, suggestedName = "") => {
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const uploadKey = `${qId}_${itemId}_${field}`;
    setUploadingMatchingImgKey(uploadKey);
    try {
      const currentQ = (taskQuestions || []).find((q) => q.id === qId);
      const currentItem = targetType === "distractor"
        ? (currentQ?.matchingDistractors || []).find((d) => d.id === itemId)
        : (currentQ?.matchingPairs || []).find((p) => p.id === itemId);
      const prevImageUrl = currentItem?.[field] || "";

      const uploaded = await importImageUrlToR2(imageUrl, {
        category: "task-media",
        calendar: academicCalendar,
        suggestedName
      });
      trackUploadedBuilderMedia(uploaded);
      if (targetType === "distractor") {
        updateMatchingDistractor(qId, itemId, field, uploaded.url);
      } else {
        updateMatchingPair(qId, itemId, field, uploaded.url);
      }
      if (prevImageUrl && prevImageUrl !== uploaded.url) {
        cleanupRemovedBuilderMedia([prevImageUrl]);
      }
      toast.success("Image attached!");
    } finally {
      setUploadingMatchingImgKey(null);
    }
  };

  const handleImportTaskReferenceImageUrl = async (imageUrl, suggestedName = "") => {
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    if (taskReferenceFiles.length >= MAX_TASK_REFERENCE_FILES) {
      toast.warning(`Maximum of ${MAX_TASK_REFERENCE_FILES} reference files allowed.`);
      return;
    }
    setUploadingTaskRefFiles(true);
    try {
      const meta = await importImageUrlToR2(imageUrl, {
        category: "task-media",
        calendar: academicCalendar,
        suggestedName
      });
      trackUploadedBuilderMedia(meta);
      setTaskReferenceFiles((prev) => [...prev, meta]);
      toast.success("Reference image attached!");
    } finally {
      setUploadingTaskRefFiles(false);
    }
  };

  const handleImportQuestionReferenceImageUrl = async (qId, imageUrl, suggestedName = "") => {
    if (!isMediaWorkerConfigured()) {
      toast.error("File uploads aren't set up yet.");
      return;
    }
    const targetQ = (taskQuestions || []).find((q) => q.id === qId);
    const existing = Array.isArray(targetQ?.referenceFiles) ? targetQ.referenceFiles : [];
    if (existing.length >= MAX_QUESTION_REFERENCE_FILES) {
      toast.warning(`Maximum of ${MAX_QUESTION_REFERENCE_FILES} files allowed for this question.`);
      return;
    }
    setUploadingQuestionRefId(qId);
    try {
      const meta = await importImageUrlToR2(imageUrl, {
        category: "task-media",
        calendar: academicCalendar,
        suggestedName
      });
      trackUploadedBuilderMedia(meta);
      updateTaskQuestion(qId, "referenceFiles", [...existing, meta]);
      toast.success("Question reference image attached!");
    } finally {
      setUploadingQuestionRefId(null);
    }
  };

  const handleOpenEditTask = (task) => {
    if (!task) return;
    if (task.mode === "manual") {
      handleOpenEditManualTaskModal(task);
      return;
    }
    const taskId = task.firestoreId || task.id;
    setEditingTaskId(taskId);
    setTaskTitle(task.title || "");
    setTaskDescription(task.description || "");
    setTaskDueDate(task.dueDate || "");
    setTaskQuarter(normalizeTermLabel(task.term || task.quarter, task.dueDate || task.createdAt, academicCalendar));
    setTaskCategory(task.category || "Written Task");
    setTaskMode(task.mode || "external");
    setTaskExternalUrl(task.externalUrl || "");
    setTaskMaxScore(task.maxScore || task.totalPoints || 50);
    setTaskReferenceFiles(Array.isArray(task.referenceFiles) ? task.referenceFiles : []);
    setTaskQuestions(task.questions || []);
    setActiveTaskQuestionId(task.questions && task.questions.length > 0 ? task.questions[0].id : null);
    setTaskBuilderStep("details");
    setShowManualOptionalFields(Boolean(task.description?.trim()));
    initialEditMediaKeysRef.current = new Set(collectTaskMediaKeys(task));
    sessionUploadedMediaKeysRef.current = new Set();
    setIsBuildingTask(true);
  };

  const handlePublishTask = async () => {
    if (!taskTitle.trim()) { toast.warning("Please enter a task title."); return; }
    if (taskMode !== "manual" && !taskDueDate) { toast.warning("Please select a due date."); return; }

    if (taskMode === "external") {
      if (!taskExternalUrl.trim()) { toast.warning("Please enter the external Google Form/Doc URL."); return; }
    } else if (taskMode === "inApp") {
      if (getGradedQuestions(taskQuestions).length === 0) {
        toast.warning("Please add at least one graded question to the quiz.");
        setTaskBuilderStep("builder");
        return;
      }
      for (const q of taskQuestions) {
        if (q.type === "image" && !String(q.imageUrl || "").trim()) {
          toast.warning("Please attach an image to each Image / Diagram block (or remove empty blocks).");
          setTaskBuilderStep("builder");
          return;
        }
        if (q.type === "matching") {
          const pairs = q.matchingPairs || [];
          if (pairs.length < MIN_MATCHING_PAIRS) {
            toast.warning(`Matching Activity questions need at least ${MIN_MATCHING_PAIRS} pairs.`);
            return;
          }
          const hasIncompletePair = pairs.some(
            (p) =>
              (!String(p.leftText || "").trim() && !String(p.leftImageUrl || "").trim()) ||
              (!String(p.rightText || "").trim() && !String(p.rightImageUrl || "").trim())
          );
          if (hasIncompletePair) {
            toast.warning("Each Matching Activity pair needs text or an image on both Left and Right sides.");
            return;
          }
        }
      }
    } else if (taskMode === "manual") {
      if (!taskMaxScore || Number(taskMaxScore) <= 0) { toast.warning("Please enter a valid max score (greater than 0)."); return; }
    }

    try {
      const tag = `${user.id}_${classId}`;
      const totalPoints = (taskMode === "external" || taskMode === "manual")
        ? (Number(taskMaxScore) || 50)
        : calculateTaskQuizPoints(taskQuestions);

      const effectiveDueDate = taskDueDate || todayStr;
      const payload = {
        classId: tag,
        teacherId: user.id,
        academicYear: CURRENT_ACADEMIC_YEAR,
        title: taskTitle.trim(),
        description: taskDescription.trim(),
        dueDate: effectiveDueDate,
        quarter: taskQuarter,
        category: taskCategory,
        mode: taskMode,
        totalPoints,
        status: "published",
        updatedAt: new Date().toISOString()
      };

      if (taskMode !== "manual") {
        payload.referenceFiles = taskReferenceFiles;
      }

      if (taskMode === "external") {
        payload.externalUrl = taskExternalUrl.trim();
        payload.maxScore = Number(taskMaxScore) || 50;
      } else if (taskMode === "manual") {
        payload.maxScore = Number(taskMaxScore) || 50;
      } else {
        payload.questions = taskQuestions;
      }

      const wasEditing = !!editingTaskId;
      const savedMode = taskMode;
      let savedTaskId = editingTaskId;
      if (editingTaskId) {
        await updateDoc(doc(db, "tasks", editingTaskId), payload);
        try {
          const subsQ = query(collection(db, "task_submissions"), where("taskId", "==", editingTaskId));
          const subsSnap = await getDocs(subsQ);
          if (!subsSnap.empty) {
            await Promise.all(
              subsSnap.docs.map((d) =>
                updateDoc(doc(db, "task_submissions", d.id), {
                  taskTitle: payload.title,
                  maxScore: totalPoints,
                  category: payload.category,
                  quarter: payload.quarter,
                  updatedAt: new Date().toISOString()
                })
              )
            );
          }
        } catch (subErr) {
          console.warn("Could not cascade update task submissions:", subErr);
        }
      } else {
        const docRef = await addDoc(collection(db, "tasks"), {
          ...payload,
          createdAt: new Date().toISOString()
        });
        savedTaskId = docRef.id;
      }

      const keptKeys = new Set(
        collectTaskMediaKeys({
          referenceFiles: taskReferenceFiles,
          questions: taskQuestions
        })
      );
      const orphanedKeys = new Set();
      initialEditMediaKeysRef.current.forEach((key) => {
        if (!keptKeys.has(key)) orphanedKeys.add(key);
      });
      sessionUploadedMediaKeysRef.current.forEach((key) => {
        if (!keptKeys.has(key)) orphanedKeys.add(key);
      });
      initialEditMediaKeysRef.current.clear();
      sessionUploadedMediaKeysRef.current.clear();
      setLastPublishedTaskId(savedMode === "manual" ? null : savedTaskId);
      resetTaskBuilder();
      if (orphanedKeys.size > 0) {
        deleteMediaFromR2([...orphanedKeys]);
      }
      setTaskPublishSuccess(true);
      setTimeout(() => {
        setTaskPublishSuccess(false);
        setCopiedPublishLink(false);
      }, 5000);
      invalidateCache(`class_tasks_teacher_${user.id}_${classId}`);
      invalidateCache(`class_task_subs_teacher_${user.id}_${classId}`);
      fetchedTabsRef.current["record"] = false;
      toast.success(wasEditing ? "Task updated successfully!" : "Task published successfully!");
      await Promise.all([loadTasks(true), loadTaskSubmissions(true)]);

      if (!wasEditing && savedMode === "manual" && savedTaskId) {
        handleOpenTaskInputScoresModal({ id: savedTaskId, firestoreId: savedTaskId, ...payload });
      }
    } catch (e) {
      toast.error("Failed to save task: " + e.message);
    }
  };

  const copyStudentTaskLink = (taskId) => {
    if (!taskId) return;
    const tag = `${user?.id}_${classId}`;
    const studentUrl = `${window.location.origin}/student/class/${encodeURIComponent(tag)}/task/${taskId}`;
    navigator.clipboard.writeText(studentUrl);
    setCopiedTaskId(taskId);
    setTimeout(() => setCopiedTaskId(null), 2500);
  };

  const resetTaskBuilder = () => {
    if (sessionUploadedMediaKeysRef.current.size > 0) {
      deleteMediaFromR2([...sessionUploadedMediaKeysRef.current]);
      sessionUploadedMediaKeysRef.current.clear();
    }
    initialEditMediaKeysRef.current.clear();
    setIsBuildingTask(false);
    setEditingTaskId(null);
    setTaskTitle("");
    setTaskDescription("");
    setTaskDueDate("");
    setTaskQuarter(getActiveTermLabel(academicCalendar, todayStr));
    setTaskCategory("Written Task");
    setTaskMode("external");
    setTaskExternalUrl("");
    setTaskMaxScore(50);
    setTaskReferenceFiles([]);
    setTaskQuestions([]);
    setActiveTaskQuestionId(null);
    setTaskBuilderStep("details");
    setShowManualOptionalFields(false);
  };

  const handleOpenTaskPreview = (taskToPreview = null) => {
    if (taskToPreview) {
      setPreviewTaskData(taskToPreview);
    } else {
      setPreviewTaskData({
        title: taskTitle || "Untitled Task / Quiz",
        description: taskDescription || "",
        dueDate: taskDueDate || "",
        quarter: taskQuarter || "1st Quarter",
        category: taskCategory || "Written Task",
        mode: taskMode,
        externalUrl: taskExternalUrl,
        maxScore: taskMaxScore,
        referenceFiles: taskReferenceFiles,
        questions: taskQuestions || []
      });
    }
    setPreviewAnswers({});
    setIsPreviewTaskModalOpen(true);
  };

  // Filtered Roster lists
  const filteredClassStudents = classStudents.filter(s => {
    const search = rosterSearchQuery.toLowerCase();
    return `${s.name || ''} ${s.internationalName || ''} ${s.studentCode || ''}`.toLowerCase().includes(search);
  });

  const filteredAttendanceStudents = classStudents.filter(s => {
    const search = attendanceSearchQuery.toLowerCase();
    return `${s.name || ''} ${s.internationalName || ''}`.toLowerCase().includes(search);
  });

  const masterFilteredStudents = masterStudents.filter(s => {
    const term = enrollSearchTerm.toLowerCase();
    return `${s.name || ''} ${s.internationalName || ''} ${s.studentCode || ''} ${s.gradeLevel || s.grade || ''}`.toLowerCase().includes(term);
  });

  const attendanceStats = { present: 0, late: 0, excused: 0, absent: 0, total: classStudents.length };
  Object.values(attendance).forEach(val => {
    const status = typeof val === "object" ? val?.status : val;
    if (status === "present") attendanceStats.present++;
    else if (status === "late") attendanceStats.late++;
    else if (status === "excused") attendanceStats.excused++;
    else if (status === "absent") attendanceStats.absent++;
  });

  return (
    <div className="animate-fade-in">
      {(() => {
        const ungradedTasksCount = taskSubmissions.filter((s) => s.status !== "graded").length;
        const dayPills = getCompactDayPills(classInfo.daysOfWeek || []);
        const timeSpanLabel =
          classInfo.startTime && classInfo.endTime
            ? `${formatTime12Hour(classInfo.startTime)} – ${formatTime12Hour(classInfo.endTime)}`
            : classInfo.startTime
            ? formatTime12Hour(classInfo.startTime)
            : "";

        const classroomGroups = [
          {
            title: "Daily",
            items: [
              { id: "attendance", label: "Attendance & Log", icon: ClipboardCheck },
              {
                id: "vocabularies",
                label: "Vocabularies",
                icon: BookOpen,
                badge: pendingVocabSubmissions.length > 0 ? pendingVocabSubmissions.length : 0,
                badgeTone: "amber"
              }
            ]
          },
          {
            title: "Academics",
            items: [
              { id: "lesson-plans", label: "Lesson Plans", icon: FileSpreadsheet },
              {
                id: "tasks",
                label: "Assignments",
                icon: FolderKanban,
                badge: ungradedTasksCount > 0 ? ungradedTasksCount : tasks.length > 0 ? tasks.length : 0,
                badgeTone: ungradedTasksCount > 0 ? "blue" : "neutral",
                badgePulse: ungradedTasksCount > 0
              },
              {
                id: "exams",
                label: "Exams",
                icon: ListChecks,
                badge: exams.length > 0 ? exams.length : 0,
                badgeTone: "neutral"
              },
              { id: "record", label: "E-Class Record", icon: Table }
            ]
          },
          {
            title: "Class",
            items: [
              {
                id: "roster",
                label: "Class Roster",
                icon: Users,
                badge: classStudents.length,
                badgeTone: "neutral",
                showZero: true
              }
            ]
          }
        ];

        const allFlatTabs = classroomGroups.flatMap((g) => g.items);

        return (
          <div className="flex flex-col lg:flex-row gap-5 items-start print:block">
            {/* Desktop Sticky Classroom Sub-Sidebar (~224px) */}
            <aside
              aria-label="Classroom Navigation"
              className="hidden lg:flex lg:flex-col lg:w-[224px] shrink-0 lg:sticky lg:top-[72px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs space-y-4 print:hidden"
            >
              {/* Compact Class Info Header */}
              <div className="px-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h1 className="text-base font-extrabold font-heading tracking-tight text-slate-900 dark:text-white leading-snug">
                  {classInfo.name}
                </h1>
                {timeSpanLabel && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mt-1.5">
                    <Clock className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                    <span className="truncate">{timeSpanLabel}</span>
                  </div>
                )}
                {dayPills.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {dayPills.map((d, idx) => (
                      <span
                        key={`${d}-${idx}`}
                        className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Grouped Vertical Sub-Navigation */}
              <nav className="space-y-4">
                {classroomGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        const showBadge = item.showZero || Number(item.badge || 0) > 0;
                        const badgeClass =
                          item.badgeTone === "amber"
                            ? "bg-amber-500 text-white"
                            : item.badgeTone === "blue"
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/60";

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleTabChange(item.id)}
                            className={`group relative w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition-all cursor-pointer overflow-hidden ${
                              isActive
                                ? "bg-brand-100/75 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 font-semibold shadow-2xs dark:shadow-none"
                                : "font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                            }`}
                          >
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand-600 dark:bg-brand-400"
                              />
                            )}
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  isActive
                                    ? "text-brand-700 dark:text-brand-400"
                                    : "text-slate-500 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300"
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                            {showBadge && (
                              <span
                                className={`ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none shrink-0 ${badgeClass} ${
                                  item.badgePulse ? "animate-pulse" : ""
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
            </aside>

            {/* Tablet/Mobile Compact Header & Horizontal Scrollable Tab Bar (< 1024px) */}
            <div className="lg:hidden w-full space-y-2.5 print:hidden">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900 dark:text-white truncate">
                    {classInfo.name}
                  </h1>
                  {timeSpanLabel && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                      <Clock className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                      <span>{timeSpanLabel}</span>
                    </div>
                  )}
                </div>
                {dayPills.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {dayPills.map((d, idx) => (
                      <span
                        key={`m-${d}-${idx}`}
                        className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                {allFlatTabs.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const showBadge = item.showZero || Number(item.badge || 0) > 0;
                  const badgeClass =
                    item.badgeTone === "amber"
                      ? "bg-amber-500 text-white"
                      : item.badgeTone === "blue"
                      ? "bg-blue-600 text-white"
                      : "bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300";

                  return (
                    <button
                      key={`mob-${item.id}`}
                      type="button"
                      onClick={() => handleTabChange(item.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                        isActive
                          ? "bg-brand-600 text-white border-brand-600 shadow-xs"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                      {showBadge && (
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                            isActive ? "bg-white/20 text-white" : badgeClass
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main Classroom Workspace Column */}
            <div className="flex-1 min-w-0 w-full space-y-5">
      {/* TAB 1: ROSTER VIEW */}
      {activeTab === "roster" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
              Class Roster
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 sm:w-64">
                <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search students by name or code..."
                  value={rosterSearchQuery}
                  onChange={(e) => setRosterSearchQuery(e.target.value)}
                  className="w-full text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl pl-10 pr-4 py-2 outline-none focus:border-brand-500 transition-colors"
                />
              </div>
              <button
                onClick={handleOpenEnrollModal}
                className="inline-flex items-center space-x-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-md hover:bg-brand-700 transition-all cursor-pointer shrink-0"
              >
                <UserPlus className="h-4 w-4" />
                <span>Enroll Student</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-colors">
            {isRosterLoading ? (
              <div className="py-16 text-center text-slate-400 text-xs">
                Loading classroom roster...
              </div>
            ) : filteredClassStudents.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      <th className="px-6 py-3">Student Name</th>
                      <th className="px-6 py-3">Student Code</th>
                      <th className="px-6 py-3">Grade Scope</th>
                      <th className="px-6 py-3">Community Center</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-700 dark:text-slate-200">
                    {filteredClassStudents.map((student) => (
                      <tr key={student.id} className="hover:bg-slate-50/20 dark:hover:bg-slate-800/30">
                        <td className="px-6 py-4">
                          <div className="flex items-center space-x-3">
                            <div className="h-8 w-8 rounded-full bg-brand-50 dark:bg-brand-900/30 border border-brand-200/80 dark:border-brand-800 flex items-center justify-center font-bold text-brand-700 dark:text-brand-400 uppercase">
                              {getStudentInitials(student)}
                            </div>
                            <div>
                              <div className="font-bold text-slate-800 dark:text-slate-100">{formatStudentName(student)}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-mono font-bold text-brand-600 dark:text-brand-400">
                          {student.studentCode || "—"}
                        </td>
                        <td className="px-6 py-4">
                          <span className="inline-flex px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold">
                            {student.gradeLevel || student.grade || classInfo.grade || "Unassigned"}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-slate-500 dark:text-slate-400 font-medium">
                          {student.communityName || student.communityCenter ? (
                            <span className="inline-flex items-center space-x-1.5">
                              <Building2 className="h-3.5 w-3.5 text-slate-400" />
                              <span>{student.communityName || student.communityCenter}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">Unassigned</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            onClick={() => handleUnenrollStudent(student.id, formatStudentName(student))}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:border-amber-200 transition-colors cursor-pointer"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                            <span className="text-xs font-bold">Unenroll</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-16 text-center text-slate-400 text-sm flex flex-col items-center justify-center space-y-2">
                <Users className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                <span className="font-bold text-slate-700 dark:text-slate-300">No students enrolled in this classroom portal.</span>
                <span className="text-xs text-slate-400">Click "Enroll Student" to add students from the Global Master List.</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ATTENDANCE & LOG VIEW */}
      {activeTab === "attendance" && (
        <div className="space-y-4">
          {/* Compact Attendance Header + Date Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
                Attendance &amp; Log
              </h2>
              {saveSuccess && (
                <div className="inline-flex items-center space-x-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800/50 px-3 py-1 rounded-xl">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Saved</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={() => handleShiftAttendanceDate(-1)}
                  title="Previous session day"
                  aria-label="Previous day"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  type="date"
                  value={attendanceDate}
                  max={todayStr}
                  onChange={(e) => setAttendanceDate(e.target.value)}
                  aria-label="Session Date"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100 bg-transparent px-2 py-1 outline-none cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => handleShiftAttendanceDate(1)}
                  disabled={attendanceDate >= todayStr}
                  title="Next session day"
                  aria-label="Next day"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {attendanceDate !== todayStr && (
                <button
                  type="button"
                  onClick={() => setAttendanceDate(todayStr)}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-brand-700 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>
          </div>

          {isAttendanceLoading ? (
            <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs">
              Loading session attendance records...
            </div>
          ) : classStudents.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-500 dark:text-slate-400 space-y-3 shadow-xs">
              <AlertCircle className="h-8 w-8 mx-auto text-slate-400 dark:text-slate-500" />
              <div className="font-bold text-slate-800 dark:text-slate-100">No Students Enrolled</div>
              <p className="text-xs">Enroll students into this classroom portal from Class Roster to log attendance.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
              {/* Left 2/3: Roll Call Checklist FIRST (Above the Fold) + Collapsible Daily Lesson Log Below */}
              <div className="xl:col-span-2 space-y-5">
                {/* Roll Call Checklist */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-800/35 rounded-t-2xl">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading">
                        Roll Call Checklist
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {filteredAttendanceStudents.length}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Inline Roster Search */}
                      <div className="relative">
                        <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          placeholder="Filter roster..."
                          value={attendanceSearchQuery}
                          onChange={(e) => setAttendanceSearchQuery(e.target.value)}
                          className="w-40 sm:w-48 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-7 py-1.5 bg-white dark:bg-slate-900 outline-none focus:border-brand-500 transition-colors"
                        />
                        {attendanceSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setAttendanceSearchQuery("")}
                            aria-label="Clear search"
                            className="absolute right-2 top-1.5 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      {/* Clean Translucent All Present Button */}
                      <button
                        type="button"
                        onClick={() => handleMarkAll("present")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/25 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>All Present</span>
                      </button>

                      {/* Quick Actions Kebab Menu */}
                      <div className="relative" ref={rollCallMenuRef}>
                        <button
                          type="button"
                          onClick={() => setIsRollCallMenuOpen((prev) => !prev)}
                          title="More Roll Call actions"
                          aria-label="More Roll Call actions"
                          className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>

                        {isRollCallMenuOpen && (
                          <div className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-30">
                            <button
                              type="button"
                              onClick={() => handleMarkAll("excused")}
                              className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                            >
                              <FileCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>Mark All Excused</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkAll("absent")}
                              className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Mark All Absent</span>
                            </button>
                            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                            <button
                              type="button"
                              onClick={handleResetRollCall}
                              className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
                              <span>Reset Roll Call</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {filteredAttendanceStudents.length > 0 ? (
                      filteredAttendanceStudents.map((student) => {
                        const recordVal = attendance[student.id] || "present";
                        const currentStatus = typeof recordVal === "object" ? recordVal?.status : recordVal;
                        const currentMinutes = typeof recordVal === "object" ? recordVal?.minutesLate || 15 : 15;

                        return (
                          <div
                            key={student.id}
                            className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <div className="flex items-center space-x-3 min-w-0">
                              <div className="h-8 w-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-bold text-xs text-slate-600 dark:text-slate-300 uppercase shrink-0">
                                {getStudentInitials(student)}
                              </div>
                              <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                {formatStudentName(student)}
                              </span>
                            </div>

                            <div className="flex items-center space-x-2 self-end sm:self-center shrink-0">
                              <div className="flex items-center space-x-1 bg-slate-100/80 dark:bg-slate-800/60 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60">
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(student.id, "present")}
                                  className={`flex items-center space-x-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    currentStatus === "present"
                                      ? "bg-emerald-600 text-white shadow-xs"
                                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                  }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Present</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(student.id, "late")}
                                  className={`flex items-center space-x-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    currentStatus === "late"
                                      ? "bg-amber-500 text-white shadow-xs"
                                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                  }`}
                                >
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>Late</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(student.id, "excused")}
                                  className={`flex items-center space-x-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    currentStatus === "excused"
                                      ? "bg-indigo-600 text-white shadow-xs"
                                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                  }`}
                                >
                                  <FileCheck className="h-3.5 w-3.5" />
                                  <span>Excused</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(student.id, "absent")}
                                  className={`flex items-center space-x-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    currentStatus === "absent"
                                      ? "bg-rose-600 text-white shadow-xs"
                                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                  }`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                  <span>Absent</span>
                                </button>
                              </div>

                              {currentStatus === "late" && (
                                <div className="flex items-center space-x-1 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 px-2 py-1 rounded-xl">
                                  <input
                                    type="number"
                                    min="1"
                                    value={currentMinutes}
                                    onChange={(e) => handleMinutesChange(student.id, parseInt(e.target.value, 10) || 0)}
                                    className="w-10 text-center text-xs font-bold text-amber-800 dark:text-amber-300 bg-transparent outline-none"
                                  />
                                  <span className="text-[9px] font-bold text-amber-700 dark:text-amber-400">min</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        No students match &ldquo;{attendanceSearchQuery}&rdquo;.
                      </div>
                    )}
                  </div>
                </div>

                {/* Collapsible Daily Lesson Log (Right below Roll Call) */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
                  <button
                    type="button"
                    onClick={() => setIsLessonLogExpanded((prev) => !prev)}
                    className={`w-full flex items-center justify-between gap-3 text-left cursor-pointer ${
                      isLessonLogExpanded ? "border-b border-slate-200 dark:border-slate-800 pb-3" : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 rounded-xl shrink-0">
                        <BookOpen className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading">
                          Daily Lesson Log
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {isLessonLogExpanded
                            ? "Record lesson topic, pages covered, and key vocabulary for this session."
                            : `${topic ? `Topic: ${topic}` : "No topic yet"} • ${vocabularyWords.length} vocab word${vocabularyWords.length === 1 ? "" : "s"}`}
                        </p>
                      </div>
                    </div>
                    <span className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">
                      {isLessonLogExpanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  {isLessonLogExpanded && (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-5">
                        <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                          Lesson Topic
                        </label>
                        <input
                          type="text"
                          value={topic}
                          onChange={(e) => setTopic(e.target.value)}
                          placeholder="e.g. Fractions & Decimals"
                          className="w-full text-sm font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                          Pages Covered
                        </label>
                        <input
                          type="text"
                          value={pages}
                          onChange={(e) => setPages(e.target.value)}
                          placeholder="45-52"
                          className="w-full text-sm font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                        />
                      </div>

                      <div className="md:col-span-5">
                        <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 font-heading">
                          Vocabulary Words ({vocabularyWords.length})
                        </label>
                        <div className="space-y-2">
                          <div className="flex items-center space-x-2">
                            <input
                              type="text"
                              value={newVocabWordInput}
                              onChange={(e) => setNewVocabWordInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddVocabWord();
                                }
                              }}
                              placeholder="Type a word & press Add..."
                              className="flex-1 min-w-0 text-sm font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            />
                            <button
                              type="button"
                              onClick={handleAddVocabWord}
                              className="inline-flex items-center space-x-1 px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-all cursor-pointer shrink-0"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add Word</span>
                            </button>
                          </div>

                          {vocabularyWords.length > 0 ? (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {vocabularyWords.map((word, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 font-bold text-xs border border-brand-200 dark:border-brand-800/60 shadow-2xs"
                                >
                                  <span>{word}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveVocabWord(idx)}
                                    className="p-0.5 rounded-full hover:bg-brand-200/50 dark:hover:bg-brand-800/50 text-brand-600 dark:text-brand-400 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                              No vocabulary words added yet for this session.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right 1/3: Sticky Session Summary + Pinned Primary Save Action */}
              <div className="xl:sticky xl:top-[72px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading">
                    Session Summary
                  </h3>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {formatFriendlyDate(attendanceDate)}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs font-semibold">
                  <div
                    className={`flex justify-between border-b border-slate-200/80 dark:border-slate-800 pb-2 ${
                      attendanceStats.present > 0
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    <span>Present</span>
                    <span className="font-bold tabular-nums">{attendanceStats.present}</span>
                  </div>
                  <div
                    className={`flex justify-between border-b border-slate-200/80 dark:border-slate-800 pb-2 ${
                      attendanceStats.late > 0
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    <span>Late</span>
                    <span className="font-bold tabular-nums">{attendanceStats.late}</span>
                  </div>
                  <div
                    className={`flex justify-between border-b border-slate-200/80 dark:border-slate-800 pb-2 ${
                      attendanceStats.excused > 0
                        ? "text-indigo-700 dark:text-indigo-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    <span>Excused</span>
                    <span className="font-bold tabular-nums">{attendanceStats.excused}</span>
                  </div>
                  <div
                    className={`flex justify-between border-b border-slate-200/80 dark:border-slate-800 pb-2 ${
                      attendanceStats.absent > 0
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    <span>Absent</span>
                    <span className="font-bold tabular-nums">{attendanceStats.absent}</span>
                  </div>
                  <div className="flex justify-between pt-1 font-bold text-slate-800 dark:text-slate-100">
                    <span>Total Enrolled</span>
                    <span className="tabular-nums">{attendanceStats.total}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveAttendance}
                  disabled={isSavingAttendance}
                  className={`w-full inline-flex items-center justify-center space-x-2 rounded-xl py-2.5 text-sm font-bold shadow-md transition-all cursor-pointer ${
                    isSavingAttendance
                      ? "bg-slate-400 text-white cursor-not-allowed"
                      : "bg-brand-600 hover:bg-brand-700 text-white"
                  }`}
                >
                  <Save className="h-4 w-4" />
                  <span>
                    {isSavingAttendance
                      ? "Saving..."
                      : existingSessionId
                      ? "Update Attendance & Log"
                      : "Save Attendance & Log"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* IB WEEKLY LESSON PLANS VIEW */}
      {activeTab === "lesson-plans" && (
        <div className="space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
            Lesson Plans
          </h2>
          <ClassLessonPlanTab
            classId={classId}
            classInfo={classInfo}
            user={user}
            initialWeek={searchParams.get("week")}
            academicCalendar={academicCalendar}
          />
        </div>
      )}

      {/* TAB 3: VOCABULARIES & SUBMISSIONS VIEW */}
      {activeTab === "vocabularies" && (
        <div className="w-full space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
              Vocabularies
            </h2>
          </div>

          {/* Merged Tabbed Student Submissions Card (Pending + Lazy Graded Archive) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3.5">
              <div className="flex items-center space-x-3">
                <div
                  className={`p-2 rounded-xl shrink-0 ${
                    (pendingVocabSubmissions?.length || 0) > 0
                      ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"
                      : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {(pendingVocabSubmissions?.length || 0) > 0 ? (
                    <Clock className="h-5 w-5" />
                  ) : (
                    <CheckCircle className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading">
                    Student Submissions
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Review student vocabulary sentences or check past graded feedback.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700/70">
                  <button
                    type="button"
                    onClick={() => handleSwitchVocabSubmissionsTab("pending")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      vocabSubmissionsTab === "pending"
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    <span>Pending</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                        (pendingVocabSubmissions?.length || 0) > 0
                          ? "bg-amber-500 text-white"
                          : "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300"
                      }`}
                    >
                      {pendingVocabSubmissions?.length || 0}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchVocabSubmissionsTab("graded")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      vocabSubmissionsTab === "graded"
                        ? "bg-white dark:bg-slate-700 text-brand-700 dark:text-brand-300 shadow-2xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    <span>Graded Archive</span>
                    {hasLoadedGradedVocab && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-slate-200/80 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300">
                        {rawGradedVocabSubmissions?.length || 0}
                      </span>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    vocabSubmissionsTab === "graded"
                      ? loadGradedVocabArchive(true)
                      : loadVocabulariesData(true)
                  }
                  disabled={
                    vocabSubmissionsTab === "graded"
                      ? isGradedVocabLoading
                      : isPendingVocabLoading || isHistoryLoading
                  }
                  title={
                    vocabSubmissionsTab === "graded"
                      ? "Refresh graded archive"
                      : "Refresh submissions & lesson history"
                  }
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      (vocabSubmissionsTab === "graded"
                        ? isGradedVocabLoading
                        : isPendingVocabLoading || isHistoryLoading)
                        ? "animate-spin"
                        : ""
                    }`}
                  />
                </button>
              </div>
            </div>

            {vocabSubmissionsTab === "graded" && hasLoadedGradedVocab && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3.5 border-b border-slate-200/80 dark:border-slate-800">
                {/* Left: Student Search & Dropdown */}
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                  <div className="relative flex-1 min-w-[170px] max-w-[240px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={vocabArchiveSearch}
                      onChange={(e) => setVocabArchiveSearch(e.target.value)}
                      placeholder="Search student..."
                      aria-label="Search graded vocabulary archive by student"
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl pl-8 pr-7 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    {vocabArchiveSearch && (
                      <button
                        type="button"
                        onClick={() => setVocabArchiveSearch("")}
                        title="Clear student search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <select
                    value={vocabArchiveStudentFilter}
                    onChange={(e) => setVocabArchiveStudentFilter(e.target.value)}
                    aria-label="Filter graded vocabulary archive by student"
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                  >
                    <option value="ALL">All Students</option>
                    {vocabArchiveStudents.map((stu) => (
                      <option key={stu.key} value={stu.key}>
                        {stu.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Right: Sort & Date Range Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/70">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pl-2 pr-1">
                      Sort:
                    </span>
                    {[
                      { id: "date", label: "Date" },
                      { id: "student", label: "Student" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVocabArchiveSortBy(opt.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          vocabArchiveSortBy === opt.id
                            ? "bg-white dark:bg-slate-700 text-brand-700 dark:text-brand-300 shadow-2xs"
                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/70">
                    {[
                      { id: "7days", label: "Last 7 Days" },
                      { id: "30days", label: "30 Days" },
                      { id: "all", label: "All" }
                    ].map((rng) => {
                      const isActive = !gradedVocabDateFilter && gradedVocabRangeFilter === rng.id;
                      return (
                        <button
                          key={rng.id}
                          type="button"
                          onClick={() => {
                            setGradedVocabDateFilter("");
                            setGradedVocabRangeFilter(rng.id);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            isActive
                              ? "bg-white dark:bg-slate-700 text-brand-700 dark:text-brand-300 shadow-2xs"
                              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                          }`}
                        >
                          {rng.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="inline-flex items-center">
                    <input
                      type="date"
                      value={gradedVocabDateFilter}
                      onChange={(e) => setGradedVocabDateFilter(e.target.value)}
                      aria-label="Filter graded vocabularies by date"
                      className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                    />
                    {gradedVocabDateFilter && (
                      <button
                        type="button"
                        onClick={() => setGradedVocabDateFilter("")}
                        title="Clear exact date"
                        className="ml-1 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {vocabSubmissionsTab === "pending" ? (
              isPendingVocabLoading ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Loading pending submissions...
                </div>
              ) : (pendingVocabSubmissions?.length || 0) > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingVocabSubmissions?.map((item) => {
                    const wordCount = parseVocabSentenceItems(item?.sentences).length;
                    return (
                      <div
                        key={item.id}
                        className="bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3 min-w-0 overflow-hidden"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-slate-800 dark:text-slate-100">
                            {formatDisplayName(item.studentName)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <Calendar className="h-3 w-3" />
                            <span>{formatFriendlyDate(item.date)}</span>
                          </span>
                        </div>

                        {renderVocabSentenceList(item, 3)}

                        <div className="mt-auto pt-2.5 border-t border-slate-200/70 dark:border-slate-800/90 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {wordCount} {wordCount === 1 ? "word" : "words"}
                          </span>
                          <button
                            onClick={() => handleOpenVocabModal(item)}
                            className="inline-flex items-center space-x-1.5 px-4 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Review &amp; Grade</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-3.5 px-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 flex flex-wrap items-center justify-center gap-2 text-xs">
                  <CheckCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="font-bold text-emerald-800 dark:text-emerald-300">All submissions graded!</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    No pending vocabulary submissions right now.
                  </span>
                </div>
              )
            ) : isGradedVocabLoading ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading graded submissions archive...
              </div>
            ) : (gradedVocabSubmissions?.length || 0) > 0 ? (
              <div className="space-y-5">
                {vocabArchiveSortBy === "date" ? (
                  groupedGradedVocabSubmissions.map((group) => {
                    const totalForDate = gradedVocabDateTotals[group.dateKey] || group.items.length;
                    return (
                      <div key={group.dateKey} className="space-y-3">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {group.label} · {totalForDate}{" "}
                            {totalForDate === 1 ? "submission" : "submissions"}
                          </span>
                          <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {group.items.map((item) => renderGradedVocabCard(item))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {paginatedGradedVocabSubmissions.map((item) => renderGradedVocabCard(item))}
                  </div>
                )}

                {gradedVocabSubmissions.length > visibleGradedVocabCount && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setVisibleGradedVocabCount((prev) => prev + 20)}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-brand-700 dark:text-brand-300 transition-colors cursor-pointer"
                    >
                      Load More ({gradedVocabSubmissions.length - visibleGradedVocabCount} remaining)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-5 text-center space-y-2 text-xs">
                <p className="text-slate-500 dark:text-slate-400">
                  {rawGradedVocabSubmissions.length > 0
                    ? "No graded submissions match the current filters."
                    : "No graded vocabulary submissions found for this class yet."}
                </p>
                {rawGradedVocabSubmissions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setVocabArchiveSearch("");
                      setVocabArchiveStudentFilter("ALL");
                      setGradedVocabDateFilter("");
                      setGradedVocabRangeFilter("all");
                    }}
                    className="inline-flex items-center px-3 py-1 rounded-lg bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 font-bold hover:underline cursor-pointer"
                  >
                    Show All ({rawGradedVocabSubmissions.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Bottom Section: Class Vocabulary & Lesson History (Shown on Pending Tab) */}
          {vocabSubmissionsTab === "pending" && (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-heading">
                  Class Vocabulary &amp; Lesson History
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Logged lesson topics, covered pages, and vocabulary words.
                </p>
              </div>

              {/* Range Selector & Calendar Picker */}
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="flex items-center space-x-1 bg-slate-200/75 dark:bg-slate-900 p-1 rounded-xl border border-slate-300/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => { setHistoryRangeFilter("7days"); setHistoryDateFilter(""); }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      historyRangeFilter === "7days" && !historyDateFilter
                        ? "bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-400 shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    Last 7 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => { setHistoryRangeFilter("30days"); setHistoryDateFilter(""); }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      historyRangeFilter === "30days" && !historyDateFilter
                        ? "bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-400 shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    Last 30 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => { setHistoryRangeFilter("all"); setHistoryDateFilter(""); }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      historyRangeFilter === "all" && !historyDateFilter
                        ? "bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-400 shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    All History
                  </button>
                </div>

                <div className="flex items-center space-x-1.5">
                  <input
                    type="date"
                    id="historyDateFilter"
                    value={historyDateFilter}
                    onChange={(e) => {
                      setHistoryDateFilter(e.target.value);
                      if (e.target.value) setHistoryRangeFilter("custom");
                    }}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                  />
                  {historyDateFilter && (
                    <button
                      type="button"
                      onClick={() => { setHistoryDateFilter(""); setHistoryRangeFilter("7days"); }}
                      className="text-xs text-brand-700 dark:text-brand-400 font-bold hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isHistoryLoading ? (
              <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                Loading classroom lesson logs...
              </div>
            ) : (classSessionsHistory?.length || 0) > 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800">
                {classSessionsHistory.slice(0, visibleHistoryCount).map((session, index) => {
                  const formattedPages = formatLessonPagesPillText(session?.pages || session?.page);
                  const hasTopic = Boolean(session?.topic && String(session.topic).trim());
                  const displayTopic = hasTopic ? String(session.topic).trim() : "No topic logged";
                  const sessionKey = session?.id || `${session?.classId || classId}-${session?.date || index}`;
                  const vocabList = parseVocabArray(session?.vocabularyWords || session?.vocabularies);
                  const isEditingThis = editingHistoryVocabKey === sessionKey;
                  const isSavingThis = savingHistoryVocabKey === sessionKey;
                  const tile = getDateTileParts(session?.date);

                  return (
                    <div
                      key={sessionKey}
                      className="group px-4 sm:px-5 py-3.5 flex items-start gap-3.5 sm:gap-4 hover:bg-slate-50/75 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      {/* Left Mini Date Tile + Muted Weekday Below */}
                      <div className="w-12 shrink-0 flex flex-col items-center">
                        <div
                          title={formatFriendlyDate(session?.date, { withWeekday: true })}
                          className="w-12 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 py-1.5 text-center leading-none"
                        >
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                            {tile ? tile.month : "—"}
                          </span>
                          <span className="block text-base font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                            {tile ? tile.day : "--"}
                          </span>
                        </div>
                        {tile?.weekday && (
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">
                            {tile.weekday}
                          </span>
                        )}
                      </div>

                      {/* Middle: Topic Title + Inline Vocab Tag Bar */}
                      <div className="flex-1 min-w-0 space-y-2 pt-0.5">
                        <h4
                          className={`text-sm font-bold leading-snug ${
                            hasTopic
                              ? "text-slate-900 dark:text-slate-100"
                              : "text-slate-500 dark:text-slate-400 italic font-medium"
                          }`}
                        >
                          {displayTopic}
                        </h4>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {vocabList.map((word, wIdx) => (
                            <span
                              key={`${word}-${wIdx}`}
                              className="group/pill inline-flex items-center gap-1 max-w-full break-words text-xs font-semibold bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 px-2.5 py-0.5 rounded-lg border border-brand-200/70 dark:border-brand-800/80"
                            >
                              <span>{word}</span>
                              <button
                                type="button"
                                disabled={isSavingThis}
                                onClick={() =>
                                  handleSaveHistoryVocabWords(
                                    session,
                                    vocabList.filter((_, i) => i !== wIdx),
                                    sessionKey
                                  )
                                }
                                title={`Remove "${word}"`}
                                aria-label={`Remove ${word}`}
                                className={`p-0.2 rounded hover:bg-brand-200/70 dark:hover:bg-brand-800 text-brand-600 dark:text-brand-300 cursor-pointer disabled:opacity-50 transition-opacity ${
                                  isEditingThis
                                    ? "opacity-100"
                                    : "sm:opacity-0 sm:group-hover/pill:opacity-100 sm:focus:opacity-100"
                                }`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}

                          {!isEditingThis ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingHistoryVocabKey(sessionKey);
                                setHistoryVocabInput("");
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-brand-700 dark:hover:text-brand-300 border border-dashed border-slate-300 dark:border-slate-700 hover:border-brand-400 dark:hover:border-brand-500 hover:bg-brand-50/50 dark:hover:bg-brand-950/30 px-2.5 py-0.5 rounded-lg transition-colors cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              <span>{vocabList.length === 0 ? "Add vocab" : "Add"}</span>
                            </button>
                          ) : (
                            <div className="inline-flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                autoFocus
                                value={historyVocabInput}
                                onChange={(e) => setHistoryVocabInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    const nextWord = historyVocabInput.trim();
                                    if (!nextWord || isSavingThis) return;
                                    setHistoryVocabInput("");
                                    handleSaveHistoryVocabWords(session, [...vocabList, nextWord], sessionKey);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setEditingHistoryVocabKey(null);
                                    setHistoryVocabInput("");
                                  }
                                }}
                                placeholder="Type word + Enter..."
                                className="w-40 sm:w-48 text-xs font-semibold text-slate-800 dark:text-slate-100 border border-brand-300 dark:border-brand-700 rounded-lg px-2.5 py-1 bg-slate-50 dark:bg-slate-800 outline-none focus:border-brand-500"
                              />
                              <button
                                type="button"
                                disabled={!historyVocabInput.trim() || isSavingThis}
                                onClick={() => {
                                  const nextWord = historyVocabInput.trim();
                                  if (!nextWord || isSavingThis) return;
                                  setHistoryVocabInput("");
                                  handleSaveHistoryVocabWords(session, [...vocabList, nextWord], sessionKey);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
                              >
                                {isSavingThis ? "..." : "Add"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingHistoryVocabKey(null);
                                  setHistoryVocabInput("");
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer shrink-0"
                              >
                                Done
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Optional Pages Pill + Hover-Reveal Delete Button */}
                      <div className="flex items-center gap-1.5 shrink-0 self-start pt-0.5">
                        {formattedPages && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-0.5 rounded-md text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            <BookOpen className="h-3 w-3 text-slate-400 dark:text-slate-400 shrink-0" />
                            <span>{formattedPages}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(session)}
                          className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all cursor-pointer sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                          title="Delete Log"
                          aria-label="Delete Log"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {classSessionsHistory.length > visibleHistoryCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleHistoryCount((prev) => prev + 12)}
                    className="w-full py-3 px-4 text-center text-xs font-bold text-brand-700 dark:text-brand-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    Show More Sessions ({classSessionsHistory.length - visibleHistoryCount} remaining)
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-slate-500 dark:text-slate-400 space-y-2 shadow-xs">
                <BookOpen className="h-8 w-8 mx-auto text-slate-400 dark:text-slate-600" />
                <div className="font-bold text-slate-800 dark:text-slate-100">No Lesson Records Logged</div>
                <p className="text-xs">Log daily topics and vocabulary words under Attendance &amp; Log to see them here.</p>
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* Modal: Review & Grade Vocabulary Submission */}
      {isVocabModalOpen && selectedVocabSub && (() => {
        const vocabSummary = summarizeVocabSentences(modalSentences);
        const activeVocabGrade = vocabGradeInput || vocabSummary.suggestedGrade || "";
        const activeVocabGradeCfg = getVocabGradeConfig(activeVocabGrade);
        const activeTemplateBucket = getVocabGradeBucket(activeVocabGrade || "A");
        const activeBucketTemplates = teacherVocabTemplates[activeTemplateBucket] || [];

        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl animate-scale-up">
            {/* Modal Sticky Header */}
            <div className="flex items-start justify-between gap-3 px-5 sm:px-7 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-950 dark:text-white font-heading">
                    Review Vocabulary Sentences
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Student: {formatDisplayName(selectedVocabSub.studentName)} ({formatFriendlyDate(selectedVocabSub.date)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVocabModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <form id="vocab-grade-form" onSubmit={handleGradeVocabSubmit} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
              {/* Sentences Quick-Check List */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider font-heading">
                      Check Student Sentences ({modalSentences?.length || 0})
                    </label>
                    {Array.isArray(modalSentences) && modalSentences.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          {vocabSummary.correct} Correct
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          {vocabSummary.needsReview} Needs Review
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                          {vocabSummary.copiedWrong} Copied / Wrong
                        </span>
                        {vocabSummary.pending > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            {vocabSummary.pending} Unchecked
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {Array.isArray(modalSentences) && modalSentences.length > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllVocabCorrect}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      <span>Mark All Correct</span>
                    </button>
                  )}
                </div>

                {Array.isArray(modalSentences) && modalSentences.length > 0 ? (
                  <div className="space-y-3">
                    {modalSentences.map((item, idx) => {
                      const st = normalizeVocabSentenceStatus(item?.status);
                      const showNoteBox = st === "needs_review" || st === "copied_wrong";
                      const quickNotes = VOCAB_WORD_QUICK_NOTES[st] || [];

                      return (
                        <div
                          key={idx}
                          className={`p-3.5 sm:p-4 rounded-2xl border space-y-2.5 transition-colors ${
                            st === "copied_wrong"
                              ? "bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800"
                              : st === "needs_review"
                              ? "bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800"
                              : st === "correct"
                              ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60"
                              : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              Word: <strong className="text-brand-600 dark:text-brand-400 font-black ml-1 text-sm">{item?.word || "Word"}</strong>
                            </span>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  updateModalSentences((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, status: "correct" } : s))
                                  )
                                }
                                className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                  st === "correct"
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:text-emerald-600"
                                }`}
                              >
                                <Check className="h-3 w-3" />
                                <span>Correct</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  updateModalSentences((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, status: "needs_review" } : s))
                                  )
                                }
                                className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                  st === "needs_review"
                                    ? "bg-amber-500 text-white shadow-xs"
                                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-amber-400 hover:text-amber-600"
                                }`}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                <span>Needs Review</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  updateModalSentences((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, status: "copied_wrong" } : s))
                                  )
                                }
                                className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                  st === "copied_wrong"
                                    ? "bg-rose-600 text-white shadow-xs"
                                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-rose-400 hover:text-rose-600"
                                }`}
                              >
                                <XCircle className="h-3 w-3" />
                                <span>Copied / Wrong</span>
                              </button>
                            </div>
                          </div>

                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                            <RichTextDisplay content={item?.sentence || ""} />
                          </div>

                          {showNoteBox && (
                            <div className="pt-1 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  className={`block text-[10px] font-bold uppercase tracking-wider ${
                                    st === "copied_wrong"
                                      ? "text-rose-700 dark:text-rose-300"
                                      : "text-amber-700 dark:text-amber-300"
                                  }`}
                                >
                                  Quick Note / Correction for "{item?.word || "Word"}":
                                </label>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {quickNotes.map((note, nIdx) => (
                                  <button
                                    key={nIdx}
                                    type="button"
                                    onClick={() => handleAppendWordQuickNote(idx, note)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      st === "copied_wrong"
                                        ? "bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/40"
                                        : "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/40"
                                    }`}
                                  >
                                    + {note}
                                  </button>
                                ))}
                              </div>
                              <RichTextInput
                                variant="compact"
                                minHeight={58}
                                value={item?.correction || ""}
                                onChange={(val) => handleCorrectionChange(idx, val)}
                                placeholder="Write a quick hint or correction (optional)..."
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                    <RichTextDisplay
                      content={
                        typeof selectedVocabSub?.sentences === "string"
                          ? selectedVocabSub.sentences
                          : formatSentencesText(selectedVocabSub?.sentences)
                      }
                    />
                  </div>
                )}
              </div>

              {/* Quick Letter Grade Section (A+ to F) */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Quick Grade
                    </span>
                    {activeVocabGradeCfg ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black border ${activeVocabGradeCfg.badgeClass}`}
                      >
                        {activeVocabGradeCfg.grade} · {activeVocabGradeCfg.shortLabel} ({activeVocabGradeCfg.percent}%)
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-400">
                        Check the sentences above or click a grade
                      </span>
                    )}
                    {vocabSummary.suggestedGrade && isManualVocabGrade && vocabSummary.suggestedGrade !== activeVocabGrade && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsManualVocabGrade(false);
                          setVocabGradeInput(vocabSummary.suggestedGrade);
                        }}
                        className="text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                      >
                        Use suggested ({vocabSummary.suggestedGrade})
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowVocabGuide((prev) => !prev)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-brand-400 cursor-pointer"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-brand-500" />
                    <span>{showVocabGuide ? "Hide Guide" : "Grading Guide"}</span>
                  </button>
                </div>

                {showVocabGuide && (
                  <VocabGradingGuide
                    compact
                    activeGrade={activeVocabGrade}
                    onSelectGrade={(grade) => {
                      setVocabGradeInput(grade);
                      setIsManualVocabGrade(true);
                    }}
                    onClose={() => setShowVocabGuide(false)}
                  />
                )}

                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                  {VOCAB_LETTER_GRADES.map((g) => {
                    const isSelected = activeVocabGrade === g.grade;
                    return (
                      <button
                        key={g.grade}
                        type="button"
                        onClick={() => {
                          setVocabGradeInput(g.grade);
                          setIsManualVocabGrade(true);
                        }}
                        className={`py-2 rounded-xl border text-center transition-all cursor-pointer ${
                          isSelected
                            ? `${g.badgeClass} ring-2 ring-brand-500/60 scale-[1.03] shadow-xs`
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-400"
                        }`}
                      >
                        <div className="text-xs font-black leading-none">{g.grade}</div>
                        <div className="text-[9px] font-semibold opacity-75 mt-1">{g.percent}%</div>
                      </button>
                    );
                  })}
                </div>

                {activeVocabGradeCfg && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                    {activeVocabGradeCfg.guide}
                  </p>
                )}
              </div>

              {/* Overall Comments + Editable Saved Templates */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Overall Comment (Group {activeTemplateBucket})
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsManagingVocabTemplates((prev) => !prev)}
                    className="inline-flex items-center space-x-1 text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>{isManagingVocabTemplates ? "Done Editing Templates" : "Edit Templates"}</span>
                  </button>
                </div>

                {activeBucketTemplates.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeBucketTemplates.map((tpl, tIdx) => (
                      <div key={tIdx} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleInsertVocabTemplate(tpl)}
                          className="text-left px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-brand-50 dark:bg-slate-800 dark:hover:bg-brand-900/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-brand-300 text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          + {tpl}
                        </button>
                        {isManagingVocabTemplates && (
                          <button
                            type="button"
                            disabled={isSavingVocabTemplates}
                            onClick={() => handleDeleteVocabTemplate(activeTemplateBucket, tIdx)}
                            title="Remove comment template"
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {isManagingVocabTemplates && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newVocabTemplateInput}
                        onChange={(e) => setNewVocabTemplateInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddVocabTemplate(activeTemplateBucket);
                          }
                        }}
                        placeholder={`Add a saved comment for Group ${activeTemplateBucket} grades...`}
                        className="flex-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <button
                        type="button"
                        disabled={isSavingVocabTemplates || !newVocabTemplateInput.trim()}
                        onClick={() => handleAddVocabTemplate(activeTemplateBucket)}
                        className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isSavingVocabTemplates}
                        onClick={() => handleResetVocabTemplates(activeTemplateBucket)}
                        className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset Group {activeTemplateBucket} Defaults</span>
                      </button>
                    </div>
                  </div>
                )}

                <RichTextInput
                  variant="compact"
                  minHeight={80}
                  value={vocabFeedbackInput}
                  onChange={setVocabFeedbackInput}
                  placeholder="Click a quick comment above or write your own note for the student..."
                />
              </div>
            </form>

            {/* Sticky Modal Footer */}
            <div className="px-5 sm:px-7 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 flex items-center justify-end space-x-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsVocabModalOpen(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="vocab-grade-form"
                disabled={isGradingVocab}
                className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <span>
                  {isGradingVocab
                    ? "Saving..."
                    : activeVocabGrade
                    ? `Save Grade (${activeVocabGrade}) & Feedback`
                    : "Save Grade & Feedback"}
                </span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 4: EXAMS & ASSESSMENTS VIEW */}
      {activeTab === "exams" && (
        <div className="space-y-6">
          {examPublishSuccess && (
            <div className="flex items-center space-x-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 p-3 rounded-xl border border-emerald-100 dark:border-emerald-800">
              <Sparkles className="h-4 w-4" />
              <span>Exam Scope published successfully!</span>
            </div>
          )}

          {examGradeSuccessToast && (
            <div className="flex items-center space-x-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 p-3 rounded-xl border border-emerald-100 dark:border-emerald-800">
              <Sparkles className="h-4 w-4" />
              <span>Exam scores batch saved to E-Class Record successfully!</span>
            </div>
          )}

          {/* Header Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
                Exams &amp; Assessments
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Record exams, manage assessment categories, and rapidly input scores for E-Class Record and Academic Reports.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                {[...TRIMESTER_TERM_LABELS, "All"].map((lbl) => {
                  const isSelected = examsListQuarterFilter === lbl;
                  const isCurrent = lbl === activeTermLabel;
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setExamsListQuarterFilter(lbl)}
                      className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        isSelected
                          ? "bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-400 shadow-2xs"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      {isCurrent && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                      )}
                      <span>{lbl === "All" ? "All Terms" : lbl}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => loadExams(true)}
                disabled={isExamsLoading || isExamSubmissionsLoading}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${(isExamsLoading || isExamSubmissionsLoading) ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftImportMode("standalone");
                  setIsDraftImportModalOpen(true);
                }}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-bold shadow-xs transition-all cursor-pointer shrink-0"
                title="Parse a .docx or text exam draft and export to Google Forms"
              >
                <FileUp className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                <span>Draft → Google Form</span>
              </button>
              <button
                onClick={handleOpenAddExamModal}
                className="inline-flex items-center space-x-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 text-xs font-bold shadow-md transition-all cursor-pointer shrink-0 hover:scale-[1.02] active:scale-[0.98]"
              >
                <Plus className="h-4 w-4" />
                <span>Add Exam</span>
              </button>
            </div>
          </div>

          {/* Exam Cards Grid */}
          {isExamsLoading ? (
            <div className="py-16 text-center text-slate-400 text-sm">Loading exams...</div>
          ) : (() => {
            const filteredExams = examsListQuarterFilter === "All"
              ? exams
              : exams.filter((exam) => {
                  const resolvedTerm = resolveExamTermLabel(exam, academicCalendar);
                  return doesTermMatchFilter(resolvedTerm, examsListQuarterFilter);
                });

            if (filteredExams.length === 0) {
              return (
                <div className="py-16 text-center space-y-2.5 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <ListChecks className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                    {exams.length === 0
                      ? "No Exams Added Yet"
                      : `No exams recorded for ${examsListQuarterFilter} yet`}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    {exams.length === 0
                      ? 'Click "Add Exam" to select a category and start entering student scores.'
                      : "Create a new exam for this term or view all previous terms."}
                  </p>
                  {exams.length > 0 && examsListQuarterFilter !== "All" && (
                    <button
                      type="button"
                      onClick={() => setExamsListQuarterFilter("All")}
                      className="inline-flex items-center px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      View All Terms
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredExams.map((exam) => {
                const examDocId = exam.firestoreId || exam.id;
                const subsForThisExam = examSubmissions.filter(sub => sub.examId === examDocId || sub.examId === exam.id);
                const gradedSubs = subsForThisExam.filter(s => s.status === "graded");
                const isFullyGraded = gradedSubs.length === classStudents.length && classStudents.length > 0;

                return (
                  <div key={examDocId} className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 transition-colors flex flex-col justify-between">
                    <div className="space-y-3">
                      {/* Title & Badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">{exam.title}</h3>
                          <div className="flex items-center space-x-2 mt-1 flex-wrap gap-y-1">
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border border-brand-100 dark:border-brand-800">
                              {resolveExamTermLabel(exam, academicCalendar)}
                            </span>
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border border-purple-100 dark:border-purple-800">
                              {exam.category || "Exam"}
                            </span>
                            {exam.ecrSlot && (
                              <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border border-teal-100 dark:border-teal-800 uppercase">
                                {exam.ecrSlot}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center space-x-1.5 shrink-0">
                          <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800">
                            <Sparkles className="h-3 w-3" />
                            <span>Max: {exam.maxScore || 50} pts</span>
                          </span>

                          <button
                            onClick={() => handleOpenEditExamModal(exam)}
                            title="Edit Exam Settings"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-400 transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          <button
                            onClick={() => handleDeleteExam(exam)}
                            title="Delete Exam"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:border-red-300 dark:hover:text-red-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Grading Status */}
                      <div className="pt-1">
                        <span className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          isFullyGraded
                            ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : gradedSubs.length > 0
                            ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                            : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                        }`}>
                          <CheckCircle className="h-3.5 w-3.5" />
                          <span>{gradedSubs.length} of {classStudents.length} Students Graded</span>
                        </span>
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                      <button
                        onClick={() => handleOpenInputScoresModal(exam)}
                        className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-[0.98]"
                      >
                        <FileSpreadsheet className="h-4 w-4" />
                        <span>Input Scores</span>
                      </button>
                    </div>
                  </div>
                );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 5: ASSIGNMENTS & TASKS VIEW (E-CLASS RECORD PHASE 1) */}
      {activeTab === "tasks" && (
        <div className="space-y-6">
          {taskGradeSuccessToast && (
            <div className="flex items-center space-x-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 p-3 rounded-xl border border-emerald-100 dark:border-emerald-800 animate-fade-in">
              <Sparkles className="h-4 w-4" />
              <span>Task scores batch saved to E-Class Record successfully!</span>
            </div>
          )}

          {taskPublishSuccess && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 p-3.5 rounded-xl border border-emerald-100 dark:border-emerald-800 animate-fade-in">
              <div className="flex items-center space-x-2">
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>{editingTaskId ? "Task / Quiz updated successfully!" : "Task / Quiz published successfully!"}</span>
              </div>
              {lastPublishedTaskId && (
                <button
                  type="button"
                  onClick={() => {
                    copyStudentTaskLink(lastPublishedTaskId);
                    setCopiedPublishLink(true);
                    setTimeout(() => setCopiedPublishLink(false), 2500);
                  }}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  {copiedPublishLink ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied Student Link!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Student Link 📋</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {!isBuildingTask ? (
            /* ── Unified Assignments & Pending Review View ── */
            (() => {
              const pendingTaskSubs = (taskSubmissions || []).filter((s) => s.status !== "graded");
              const {
                rows: unifiedAssignmentRows,
                allTermRows,
                counts: assignmentCounts,
                allGradedSubsForTerm
              } = buildUnifiedAssignmentRows({
                tasks,
                submissions: taskSubmissions,
                termFilter: tasksListQuarterFilter,
                categoryFilter: assignmentsCategoryFilter,
                enrolledCount: classStudents.length,
                academicCalendar,
                todayStr
              });
              const expandableRows = unifiedAssignmentRows.filter((r) => r.submissions.length > 0);
              const allRowsExpanded =
                expandableRows.length > 0 && expandableRows.every((r) => expandedTaskArchiveIds[r.id]);

              const toggleAllAssignmentRows = () => {
                if (allRowsExpanded) {
                  setExpandedTaskArchiveIds({});
                } else {
                  const nextExpanded = {};
                  expandableRows.forEach((r) => {
                    nextExpanded[r.id] = true;
                  });
                  setExpandedTaskArchiveIds(nextExpanded);
                }
                setIsAssignmentsOverflowOpen(false);
              };

              const filterPills = [
                { id: "all", label: "All", count: assignmentCounts.all },
                { id: "written", label: "Written", count: assignmentCounts.written },
                { id: "performance", label: "Performance", count: assignmentCounts.performance },
                { id: "needs_grading", label: "Needs Grading", count: assignmentCounts.needsGrading }
              ];

              return (
                <div className="space-y-4">
                  {/* Top Header Row */}
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-heading">
                        Assignments
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Create quizzes, link external forms, and grade student work.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <select
                        value={tasksListQuarterFilter}
                        onChange={(e) => setTasksListQuarterFilter(e.target.value)}
                        aria-label="Filter assignments by term"
                        className="text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
                      >
                        <option value="ALL">All Terms</option>
                        {TRIMESTER_TERM_LABELS.map((lbl) => (
                          <option key={lbl} value={lbl}>{lbl}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleOpenQuickScoreTaskModal}
                        className="inline-flex items-center space-x-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2 text-xs font-semibold shadow-2xs transition-colors cursor-pointer shrink-0"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                        <span>Log Offline Score</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resetTaskBuilder();
                          setIsBuildingTask(true);
                        }}
                        className="inline-flex items-center space-x-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors cursor-pointer shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        <span>+ New Assignment</span>
                      </button>
                    </div>
                  </div>

                  {/* 2-Tab Bar + Category Filter Pills + Overflow Menu */}
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setAssignmentsSubTab("assignments")}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          assignmentsSubTab === "assignments"
                            ? "bg-brand-600 text-white shadow-2xs"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span>Assignments</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            assignmentsSubTab === "assignments"
                              ? "bg-white/20 text-white"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {allTermRows.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAssignmentsSubTab("pending")}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          assignmentsSubTab === "pending"
                            ? "bg-brand-600 text-white shadow-2xs"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span>Pending Review</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            assignmentsSubTab === "pending"
                              ? "bg-white/20 text-white"
                              : pendingTaskSubs.length > 0
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                              : "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                          }`}
                        >
                          {pendingTaskSubs.length}
                        </span>
                      </button>
                    </div>

                    {assignmentsSubTab === "assignments" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {filterPills.map((pill) => {
                            const isSelected = assignmentsCategoryFilter === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                onClick={() => setAssignmentsCategoryFilter(pill.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white"
                                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                                }`}
                              >
                                <span>{pill.label}</span>
                                <span
                                  className={`text-[10px] font-bold ${
                                    isSelected ? "opacity-80" : "text-slate-400 dark:text-slate-500"
                                  }`}
                                >
                                  {pill.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="relative" ref={assignmentsOverflowRef}>
                          <button
                            type="button"
                            onClick={() => setIsAssignmentsOverflowOpen((prev) => !prev)}
                            title="More assignment actions"
                            aria-label="More assignment actions"
                            className="inline-flex items-center justify-center h-8 w-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>

                          {isAssignmentsOverflowOpen && (
                            <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-30">
                              <button
                                type="button"
                                disabled={expandableRows.length === 0}
                                onClick={toggleAllAssignmentRows}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center justify-between cursor-pointer"
                              >
                                <span>{allRowsExpanded ? "Collapse All" : "Expand All"}</span>
                              </button>
                              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                              <button
                                type="button"
                                disabled={allGradedSubsForTerm.length === 0}
                                onClick={() => {
                                  setIsAssignmentsOverflowOpen(false);
                                  handleMoveAllGradedToPending(allGradedSubsForTerm);
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                              >
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                <span>Move All to Pending</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Tab 1 Content: Unified Assignments List */}
                  {assignmentsSubTab === "assignments" ? (
                    isTasksLoading || isTaskSubmissionsLoading ? (
                      <div className="py-16 text-center text-slate-400 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                        Loading assignments...
                      </div>
                    ) : unifiedAssignmentRows.length === 0 ? (
                      <div className="py-14 text-center space-y-2 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                        <FolderKanban className="h-9 w-9 text-slate-300 dark:text-slate-600 mx-auto" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                          {allTermRows.length === 0
                            ? tasksListQuarterFilter === "ALL"
                              ? "No Assignments Created Yet"
                              : `No Assignments Found for ${tasksListQuarterFilter}`
                            : "No matching assignments"}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {allTermRows.length === 0
                            ? 'Click "+ New Assignment" to create a quiz or link, or "Log Offline Score" for classwork.'
                            : "Try switching the filter pill or term selector above."}
                        </p>
                      </div>
                    ) : (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                        {unifiedAssignmentRows.map((row) => {
                          const isExpanded = !!expandedTaskArchiveIds[row.id];
                          const toggleRowExpand = () =>
                            setExpandedTaskArchiveIds((prev) => ({
                              ...prev,
                              [row.id]: !prev[row.id]
                            }));

                          const metaParts = [
                            row.category,
                            formatTaskModeLabel(row.mode),
                            row.dueDate ? formatFriendlyDate(row.dueDate) : null,
                            `${row.maxScore} pts`,
                            tasksListQuarterFilter === "ALL" ? row.termLabel : null
                          ].filter(Boolean);

                          return (
                            <div key={row.id} className="transition-colors">
                              <div className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                {/* Left: Expand Trigger + Title + Single Metadata Line */}
                                <button
                                  type="button"
                                  onClick={toggleRowExpand}
                                  className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                                >
                                  <span
                                    className={`mt-0.5 p-1 rounded-lg transition-colors shrink-0 ${
                                      isExpanded
                                        ? "bg-brand-50 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-400"
                                    }`}
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="h-4 w-4" />
                                    ) : (
                                      <ChevronRight className="h-4 w-4" />
                                    )}
                                  </span>
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate max-w-full">
                                        {row.title}
                                      </h3>
                                      {row.isArchivedLegacy && (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                          Archived
                                        </span>
                                      )}
                                      {row.pendingCount > 0 && (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                          {row.pendingCount} pending
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                                      {metaParts.join(" · ")}
                                    </p>
                                  </div>
                                </button>

                                {/* Right: Slim Progress Bar + Primary & Quick Actions */}
                                <div className="flex flex-wrap items-center gap-3 shrink-0 pl-8 lg:pl-0">
                                  <button
                                    type="button"
                                    onClick={toggleRowExpand}
                                    title="View student submissions"
                                    className="text-left space-y-1 cursor-pointer group"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                                      <span
                                        className={
                                          row.isFullyGraded
                                            ? "text-emerald-700 dark:text-emerald-400"
                                            : row.gradedCount > 0
                                            ? "text-amber-700 dark:text-amber-400"
                                            : "text-slate-500 dark:text-slate-400"
                                        }
                                      >
                                        {row.gradedCount} / {row.enrolledCount} graded
                                      </span>
                                    </div>
                                    <div className="w-28 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-all ${
                                          row.isFullyGraded
                                            ? "bg-emerald-600 dark:bg-emerald-500"
                                            : row.gradedCount > 0
                                            ? "bg-amber-600 dark:bg-amber-500"
                                            : "bg-slate-300 dark:bg-slate-700"
                                        }`}
                                        style={{ width: `${row.progressPercent}%` }}
                                      />
                                    </div>
                                  </button>

                                  {!row.isArchivedLegacy && row.task && (
                                    <div
                                      className="flex items-center gap-1.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleOpenTaskInputScoresModal(row.task)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                      >
                                        <FileSpreadsheet className="h-3.5 w-3.5" />
                                        <span>Input Scores</span>
                                      </button>

                                      {row.mode !== "manual" && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => copyStudentTaskLink(row.id)}
                                            title={copiedTaskId === row.id ? "Link Copied!" : "Copy Direct Student Link"}
                                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                              copiedTaskId === row.id
                                                ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700"
                                                : "border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-400"
                                            }`}
                                          >
                                            {copiedTaskId === row.id ? (
                                              <Check className="h-3.5 w-3.5" />
                                            ) : (
                                              <Copy className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleOpenTaskPreview(row.task)}
                                            title="Preview Student View"
                                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-400 transition-colors cursor-pointer"
                                          >
                                            <Eye className="h-3.5 w-3.5" />
                                          </button>
                                          {row.mode === "inApp" && (
                                            <button
                                              type="button"
                                              onClick={() => setGoogleFormsExportData(row.task)}
                                              title="Export to Google Forms"
                                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-purple-600 hover:border-purple-300 dark:hover:text-purple-400 transition-colors cursor-pointer"
                                            >
                                              <ExternalLink className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </>
                                      )}

                                      {row.mode === "external" && row.task.externalUrl && (
                                        <a
                                          href={row.task.externalUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="Open External Link"
                                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-400 transition-colors"
                                        >
                                          <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditTask(row.task)}
                                        title="Edit Assignment"
                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-400 transition-colors cursor-pointer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTask(row.task)}
                                        title="Delete Assignment"
                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 hover:border-red-200 dark:hover:border-red-900 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Inline Expanded Submissions Drawer */}
                              {isExpanded && (
                                <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                                  {row.submissions.length === 0 ? (
                                    <div className="px-6 py-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                      <span>No student submissions or recorded scores yet.</span>
                                      {!row.isArchivedLegacy && row.task && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenTaskInputScoresModal(row.task)}
                                          className="font-bold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                                        >
                                          Input Scores →
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-left text-xs">
                                        <thead className="bg-slate-100/70 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider font-bold border-b border-slate-200/70 dark:border-slate-800">
                                          <tr>
                                            <th className="py-2.5 pl-6 pr-3">Student</th>
                                            <th className="py-2.5 px-3">Date</th>
                                            <th className="py-2.5 px-3">Status</th>
                                            <th className="py-2.5 px-3">Score</th>
                                            <th className="py-2.5 pl-3 pr-6 text-right">Action</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                                          {row.submissions.map((sub) => {
                                            const subId = sub.firestoreId || sub.id;
                                            const isGraded = sub.status === "graded";
                                            const submittedYmd = sub.submittedAt ? sub.submittedAt.split("T")[0] : "";

                                            return (
                                              <tr key={subId} className="hover:bg-white/70 dark:hover:bg-slate-800/40 transition-colors">
                                                <td className="py-3 pl-6 pr-3 font-bold text-slate-900 dark:text-slate-100">
                                                  {formatDisplayName(sub.studentName || "Student")}
                                                </td>
                                                <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                                                  {submittedYmd ? formatFriendlyDate(submittedYmd) : "—"}
                                                </td>
                                                <td className="py-3 px-3">
                                                  {isGraded ? (
                                                    <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                                                      Graded
                                                    </span>
                                                  ) : (
                                                    <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                                      {sub.status === "turned_in" ? "Turned In" : "Pending Review"}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="py-3 px-3 font-extrabold text-slate-900 dark:text-slate-100">
                                                  {isGraded
                                                    ? `${sub.score} / ${sub.maxScore || row.maxScore} pts`
                                                    : `— / ${sub.maxScore || row.maxScore} pts`}
                                                </td>
                                                <td className="py-3 pl-3 pr-6 text-right space-x-2">
                                                  {isGraded ? (
                                                    <>
                                                      <button
                                                        type="button"
                                                        onClick={() => handleMoveSubToPending(sub)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-bold text-xs transition-colors cursor-pointer"
                                                        title="Move back to Pending Review"
                                                      >
                                                        <Clock className="h-3 w-3" />
                                                        <span>To Pending</span>
                                                      </button>
                                                      {sub.mode === "manual" ||
                                                      row.mode === "manual" ||
                                                      sub.mode === "external" ||
                                                      sub.status === "turned_in" ||
                                                      !sub.answers ? (
                                                        <button
                                                          type="button"
                                                          onClick={() => handleOpenExternalTaskGradingModal(sub)}
                                                          className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
                                                        >
                                                          Edit Grade
                                                        </button>
                                                      ) : (
                                                        <button
                                                          type="button"
                                                          onClick={() => handleOpenQuizGradingModal(sub)}
                                                          className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
                                                        >
                                                          Review Grade
                                                        </button>
                                                      )}
                                                    </>
                                                  ) : sub.mode === "external" || sub.status === "turned_in" ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => handleOpenExternalTaskGradingModal(sub)}
                                                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs transition-colors cursor-pointer"
                                                    >
                                                      Enter Grade
                                                    </button>
                                                  ) : (
                                                    <button
                                                      type="button"
                                                      onClick={() => handleOpenQuizGradingModal(sub)}
                                                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors cursor-pointer"
                                                    >
                                                      Review &amp; Grade
                                                    </button>
                                                  )}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : (
                    /* Tab 2 Content: Pending Review Inbox */
                    isTaskSubmissionsLoading ? (
                      <div className="py-12 text-center text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                        Loading pending submissions...
                      </div>
                    ) : pendingTaskSubs.length === 0 ? (
                      <div className="px-5 py-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3 shadow-2xs">
                        <span className="h-8 w-8 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <CheckCircle className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            All caught up!
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No pending student submissions waiting for review.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="p-3.5 pl-5">Student Name</th>
                                <th className="p-3.5">Assignment</th>
                                <th className="p-3.5">Mode</th>
                                <th className="p-3.5">Submitted</th>
                                <th className="p-3.5">Status</th>
                                <th className="p-3.5">Score</th>
                                <th className="p-3.5 pr-5 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                              {pendingTaskSubs.map((sub) => {
                                const subId = sub.firestoreId || sub.id;
                                const submittedYmd = sub.submittedAt ? sub.submittedAt.split("T")[0] : "";

                                return (
                                  <tr key={subId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                                    <td className="p-3.5 pl-5 font-bold text-slate-900 dark:text-slate-100">
                                      {formatDisplayName(sub.studentName || "Student")}
                                    </td>
                                    <td className="p-3.5 font-semibold">
                                      {sub.taskTitle || "Assignment"}
                                    </td>
                                    <td className="p-3.5">
                                      <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                                          sub.mode === "external"
                                            ? "bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                            : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                        }`}
                                      >
                                        {sub.mode === "external" ? "External Link" : "In-App Quiz"}
                                      </span>
                                    </td>
                                    <td className="p-3.5 text-slate-500 dark:text-slate-400">
                                      {submittedYmd ? formatFriendlyDate(submittedYmd) : "—"}
                                    </td>
                                    <td className="p-3.5">
                                      <span className="inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                        {sub.status === "turned_in" ? "Turned In" : "Pending Review"}
                                      </span>
                                    </td>
                                    <td className="p-3.5 font-extrabold text-slate-400">
                                      — / {sub.maxScore || 50} pts
                                    </td>
                                    <td className="p-3.5 pr-5 text-right">
                                      {sub.mode === "external" || sub.status === "turned_in" ? (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenExternalTaskGradingModal(sub)}
                                          className="inline-flex items-center px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs shadow-2xs transition-colors cursor-pointer"
                                        >
                                          Enter Grade
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenQuizGradingModal(sub)}
                                          className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-2xs transition-colors cursor-pointer"
                                        >
                                          Review &amp; Grade
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )
                  )}
                </div>
              );
            })()
          ) : (
            /* ── Task Builder Studio View ── */
            (() => {
              const gradedQuestionsCount = getGradedQuestions(taskQuestions).length;
              const liveQuizTotalPoints = calculateTaskQuizPoints(taskQuestions);
              const modeOptions = [
                {
                  id: "external",
                  label: "External Link",
                  desc: "Google Form, Docs, or external resource",
                  icon: ExternalLink,
                  iconColor: "text-amber-700 dark:text-amber-400",
                  badgeBg: "bg-amber-50 dark:bg-amber-900/30"
                },
                {
                  id: "inApp",
                  label: "In-App Quiz",
                  desc: "Interactive questions & auto-grading",
                  icon: ListChecks,
                  iconColor: "text-emerald-700 dark:text-emerald-400",
                  badgeBg: "bg-emerald-50 dark:bg-emerald-900/30"
                },
                {
                  id: "manual",
                  label: "Manual Score",
                  desc: "Log offline classwork or paper scores",
                  icon: FileSpreadsheet,
                  iconColor: "text-indigo-700 dark:text-indigo-400",
                  badgeBg: "bg-indigo-50 dark:bg-indigo-900/30"
                }
              ];

              return (
                <div
                  className={`${
                    taskMode === "inApp" && taskBuilderStep === "builder"
                      ? "max-w-5xl"
                      : "max-w-4xl"
                  } mx-auto w-full space-y-5 transition-all`}
                >
                  {/* Sticky Top Studio Bar */}
                  <div className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={resetTaskBuilder}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Back</span>
                      </button>
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px] sm:max-w-[280px]">
                          {taskTitle.trim() || (editingTaskId ? "Edit Assignment" : "New Assignment")}
                        </h2>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {taskMode === "inApp"
                            ? `${gradedQuestionsCount} ${gradedQuestionsCount === 1 ? "Question" : "Questions"} · ${liveQuizTotalPoints} pts`
                            : `${formatTaskModeLabel(taskMode)} · ${Number(taskMaxScore) || 0} pts`}
                        </p>
                      </div>
                    </div>

                    {taskMode === "inApp" && (
                      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() => setTaskBuilderStep("details")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            taskBuilderStep === "details"
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                              : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                          }`}
                        >
                          1. Details
                        </button>
                        <button
                          type="button"
                          onClick={() => setTaskBuilderStep("builder")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            taskBuilderStep === "builder"
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                              : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                          }`}
                        >
                          2. Quiz Builder ({gradedQuestionsCount})
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2 shrink-0">
                      {taskMode === "inApp" && (
                        <button
                          type="button"
                          disabled={taskQuestions.length === 0}
                          onClick={() =>
                            setGoogleFormsExportData({
                              title: taskTitle || "Untitled Quiz",
                              description: taskDescription || "",
                              questions: taskQuestions
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40"
                          title="Generate Google Forms Apps Script"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Google Forms</span>
                        </button>
                      )}
                      {taskMode !== "manual" && (
                        <button
                          type="button"
                          onClick={() => handleOpenTaskPreview()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors cursor-pointer"
                          title="Preview Student View"
                        >
                          <Eye className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                          <span>Preview</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handlePublishTask}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {editingTaskId
                            ? "Save Changes"
                            : taskMode === "manual"
                            ? "Save & Input Scores"
                            : "Publish"}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Step 1: Details & Mode Selection */}
                  {(taskMode !== "inApp" || taskBuilderStep === "details") && (
                    <div className="space-y-5 animate-fade-in">
                      {/* 3-Column Horizontal Task Mode Selector at the Very Top */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
                        <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Select Assignment Mode
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {modeOptions.map((opt) => {
                            const Icon = opt.icon;
                            const isSelected = taskMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setTaskMode(opt.id);
                                  if (opt.id !== "inApp") setTaskBuilderStep("details");
                                }}
                                className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex items-start gap-3 ${
                                  isSelected
                                    ? "border-brand-500 bg-brand-50/40 dark:bg-brand-900/25 shadow-2xs"
                                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800/40"
                                }`}
                              >
                                <span
                                  className={`h-8 w-8 rounded-lg ${opt.badgeBg} flex items-center justify-center shrink-0 mt-0.5`}
                                >
                                  <Icon className={`h-4 w-4 ${opt.iconColor}`} />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                    {opt.label}
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                    {opt.desc}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Compact 2-Row Setup Grid */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
                        {/* Row 1: Title */}
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                            Assignment Title *
                          </label>
                          <input
                            type="text"
                            value={taskTitle}
                            onChange={(e) => setTaskTitle(e.target.value)}
                            placeholder="e.g., Written Work #1 — Short Essay on World Geography"
                            className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                          />
                        </div>

                        {/* Row 2: Due Date | Grading Term | Grading Category */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                              {taskMode === "manual" ? "Activity Date (Optional)" : "Due Date *"}
                            </label>
                            <input
                              type="date"
                              value={taskDueDate}
                              onChange={(e) => setTaskDueDate(e.target.value)}
                              className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                              Grading Term *
                            </label>
                            <select
                              value={taskQuarter}
                              onChange={(e) => setTaskQuarter(e.target.value)}
                              className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                            >
                              {TRIMESTER_TERM_LABELS.map((lbl) => (
                                <option key={lbl} value={lbl}>
                                  {lbl}{lbl === activeTermLabel ? " (Current)" : ""}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                              Grading Category *
                            </label>
                            <select
                              value={taskCategory}
                              onChange={(e) => setTaskCategory(e.target.value)}
                              className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                            >
                              <option value="Written Task">Written Task</option>
                              <option value="Performance Task">Performance Task</option>
                            </select>
                          </div>
                        </div>

                        {/* Row 3 (External Link): External URL + Max Points */}
                        {taskMode === "external" && (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-1">
                            <div className="sm:col-span-8">
                              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                                External Resource URL *
                              </label>
                              <input
                                type="url"
                                value={taskExternalUrl}
                                onChange={(e) => setTaskExternalUrl(e.target.value)}
                                placeholder="https://docs.google.com/forms/d/e/.../viewform"
                                className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                                Max Points *
                              </label>
                              <input
                                type="number"
                                min="1"
                                value={taskMaxScore}
                                onChange={(e) => setTaskMaxScore(parseInt(e.target.value) || 50)}
                                className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                              />
                            </div>
                          </div>
                        )}

                        {/* Row 3 (Manual Score): Max Points + Optional Notes Toggle */}
                        {taskMode === "manual" && (
                          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
                            <div className="sm:w-52">
                              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                                Max Points *
                              </label>
                              <input
                                type="number"
                                min="1"
                                value={taskMaxScore}
                                onChange={(e) => setTaskMaxScore(parseInt(e.target.value) || "")}
                                placeholder="e.g. 20"
                                className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                              />
                            </div>

                            {!showManualOptionalFields && !taskDescription.trim() && (
                              <button
                                type="button"
                                onClick={() => setShowManualOptionalFields(true)}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer pb-2"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add optional notes</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Instructions / Description */}
                        {(taskMode !== "manual" || showManualOptionalFields || taskDescription.trim().length > 0) && (
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                Instructions / Notes (Optional)
                              </label>
                              {taskMode === "manual" && !taskDescription.trim() && (
                                <button
                                  type="button"
                                  onClick={() => setShowManualOptionalFields(false)}
                                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                                >
                                  Hide notes
                                </button>
                              )}
                            </div>
                            <textarea
                              rows={2}
                              value={taskDescription}
                              onChange={(e) => setTaskDescription(e.target.value)}
                              placeholder="Provide clear guidelines or instructions for students..."
                              className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors placeholder:text-slate-400"
                            />
                          </div>
                        )}

                        {/* Reference Files (External & In-App) with Labeled Pill Controls */}
                        {taskMode !== "manual" && (
                          <div className="pt-2 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                            <div className="space-y-2">
                              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                Reference Files (Optional)
                              </label>
                              <SmartMediaPicker
                                variant="dropzone"
                                showLabels
                                multiple
                                accept={TEACHER_REFERENCE_ACCEPT_ATTR}
                                disabled={taskReferenceFiles.length >= MAX_TASK_REFERENCE_FILES}
                                isBusy={uploadingTaskRefFiles}
                                uploadLabel="Attach Reference"
                                countLabel={`${taskReferenceFiles.length}/${MAX_TASK_REFERENCE_FILES}`}
                                allowCamera
                                allowImageSearch
                                allowPasteUrl
                                onFilesSelected={handleUploadTaskReferenceFiles}
                                onImageUrlSelected={handleImportTaskReferenceImageUrl}
                              />
                            </div>

                            {taskReferenceFiles.length > 0 && (
                              <div className="space-y-1.5">
                                {taskReferenceFiles.map((f, fIdx) => (
                                  <div
                                    key={f.key || f.url || fIdx}
                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
                                  >
                                    <div className="flex items-center space-x-2 min-w-0">
                                      <FileText className="h-4 w-4 text-indigo-500 shrink-0" />
                                      <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                        {f.name || `Reference ${fIdx + 1}`}
                                      </span>
                                      {f.size && (
                                        <span className="text-[10px] text-slate-400 shrink-0">
                                          ({formatFileSize(f.size)})
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center space-x-2 shrink-0">
                                      <a
                                        href={isDocxAttachment(f) ? `${f.url}?download=1` : f.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline"
                                      >
                                        {isDocxAttachment(f) ? "Download" : "Open"}
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          cleanupRemovedBuilderMedia([f]);
                                          setTaskReferenceFiles((prev) => prev.filter((_, idx) => idx !== fIdx));
                                        }}
                                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                        title="Remove reference file"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {taskMode === "inApp" && (
                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setTaskBuilderStep("builder")}
                              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 px-4 py-2.5 text-xs font-bold transition-opacity cursor-pointer"
                            >
                              <span>Continue to Quiz Builder</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step 2: Distraction-Free In-App Quiz Builder */}
                  {taskMode === "inApp" && taskBuilderStep === "builder" && (
                    <div className="flex flex-col lg:flex-row gap-6 items-start relative animate-fade-in">
                      {/* Left Main Column: Questions & Content Blocks */}
                      <div className="flex-1 space-y-4 w-full min-w-0">
                        {taskQuestions.length === 0 ? (
                          <div className="py-12 px-6 text-center space-y-4 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                            <div className="space-y-1.5">
                              <ListChecks className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                Start building your quiz
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Pick a quick starter below or choose a block from Builder Tools.
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("multipleChoice")}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add Question</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("image")}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <ImageIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                                <span>Add Image</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("section")}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <FolderPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span>Add Section</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDraftImportMode("builder");
                                  setIsDraftImportModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-800 dark:text-purple-200 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <FileUp className="h-3.5 w-3.5" />
                                <span>Import Draft (.docx / Text)</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {taskQuestions.map((q, idx) => {
                              if (q.type === "section") {
                                const isActive = activeTaskQuestionId === q.id;
                                return (
                                  <div
                                    key={q.id}
                                    onClick={() => setActiveTaskQuestionId(q.id)}
                                    className={`bg-indigo-50/60 dark:bg-indigo-950/40 border-2 rounded-2xl p-5 shadow-sm space-y-3 transition-all cursor-pointer ${
                                      isActive
                                        ? "border-indigo-500 border-l-[6px] border-l-indigo-600 shadow-md ring-2 ring-indigo-500/20"
                                        : "border-indigo-200 dark:border-indigo-800 border-l-[6px] border-l-transparent hover:border-indigo-300"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center space-x-2">
                                        <FolderPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                        <span className="text-xs font-black uppercase text-indigo-700 dark:text-indigo-300 tracking-wider">
                                          Section Header Block
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          deleteTaskQuestion(q.id);
                                        }}
                                        className="p-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-400 hover:text-red-500 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>

                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Section Title *</label>
                                      <input
                                        type="text"
                                        value={q.title || ""}
                                        onChange={(e) => updateTaskQuestion(q.id, "title", e.target.value)}
                                        placeholder="e.g., Section 2: Reading Comprehension"
                                        className="w-full text-base font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 font-heading"
                                      />
                                    </div>

                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Description (Optional)</label>
                                      <input
                                        type="text"
                                        value={q.description || ""}
                                        onChange={(e) => updateTaskQuestion(q.id, "description", e.target.value)}
                                        placeholder="Instructions for this specific section..."
                                        className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                      />
                                    </div>
                                  </div>
                                );
                              }

                              if (q.type === "info") {
                                const isActive = activeTaskQuestionId === q.id;
                                return (
                                  <div
                                    key={q.id}
                                    data-question-id={q.id}
                                    onClick={() => setActiveTaskQuestionId(q.id)}
                                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 md:p-6 transition-all cursor-pointer relative gforms-title-desc-card ${
                                      isActive
                                        ? "border-slate-200 dark:border-slate-700 border-l-[6px] border-l-[#4285f4] dark:border-l-blue-500 shadow-md ring-1 ring-blue-500/10"
                                        : "border-slate-200 dark:border-slate-800 border-l-[6px] border-l-transparent shadow-sm hover:border-slate-300 dark:hover:border-slate-700"
                                    }`}
                                  >
                                    {/* Google Forms Centered Drag Handle Dots */}
                                    <div className="flex justify-center -mt-2 mb-2">
                                      <div className="text-slate-300 dark:text-slate-600 hover:text-slate-400 transition-colors cursor-grab">
                                        <GripHorizontal className="h-5 w-5" />
                                      </div>
                                    </div>

                                    {/* Top Row: Title Field + Right Action Icons */}
                                    <div className="flex items-start justify-between gap-3 mb-1">
                                      <div className="flex-1 min-w-0">
                                        <div className="bg-[#f0f4f9] dark:bg-slate-800/80 hover:bg-[#e9eef6] dark:hover:bg-slate-800 focus-within:bg-[#edf2f8] dark:focus-within:bg-slate-800 rounded-t-md border-b-2 border-slate-700 dark:border-slate-300 focus-within:border-[#1a73e8] dark:focus-within:border-blue-400 px-4 py-2.5 transition-all">
                                          <input
                                            type="text"
                                            value={q.title || ""}
                                            onChange={(e) => updateTaskQuestion(q.id, "title", e.target.value)}
                                            onFocus={() => setActiveTaskQuestionId(q.id)}
                                            placeholder="Untitled Title"
                                            className="w-full bg-transparent text-slate-900 dark:text-slate-100 font-normal text-base outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400"
                                          />
                                        </div>
                                      </div>

                                      <div className="flex items-center space-x-1 shrink-0 mt-1">
                                        <button
                                          type="button"
                                          title="Duplicate"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            duplicateTaskQuestion(q.id);
                                          }}
                                          className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                                        >
                                          <Copy className="h-5 w-5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Delete"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            deleteTaskQuestion(q.id);
                                          }}
                                          className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="h-5 w-5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Rich-Text Quill Description Area */}
                                    <div className="gforms-title-desc-quill">
                                      <ReactQuill
                                        ref={(el) => {
                                          if (el) addQuillCustomMatchers(el.getEditor());
                                        }}
                                        theme="snow"
                                        value={q.content || ""}
                                        onChange={(val) => updateTaskQuestion(q.id, "content", val)}
                                        modules={infoQuillModules}
                                        placeholder="Description (optional)"
                                        className="text-slate-800 dark:text-slate-100"
                                      />
                                    </div>
                                  </div>
                                );
                              }

                              if (q.type === "image") {
                                const isActive = activeTaskQuestionId === q.id;
                                const { containerClass, imgClass } = getImageBlockSizeClasses(q.imageSize);
                                return (
                                  <div
                                    key={q.id}
                                    data-question-id={q.id}
                                    onClick={() => setActiveTaskQuestionId(q.id)}
                                    onPaste={(e) => {
                                      if (e.defaultPrevented) return;
                                      const items = Array.from(e.clipboardData?.items || []);
                                      const imgItem = items.find(
                                        (it) => it.kind === "file" && it.type.startsWith("image/")
                                      );
                                      const file = imgItem?.getAsFile();
                                      if (file) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleUploadQuestionImageFile(q.id, file);
                                      }
                                    }}
                                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-4 transition-all cursor-pointer ${
                                      isActive
                                        ? "border-sky-500 border-l-[6px] border-l-sky-600 dark:border-l-sky-500 shadow-md ring-2 ring-sky-500/15"
                                        : "border-slate-200 dark:border-slate-800 border-l-[6px] border-l-transparent shadow-xs hover:border-slate-300 dark:hover:border-slate-700"
                                    }`}
                                  >
                                    {/* Image Block Header */}
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="h-7 w-7 rounded-lg bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                                          <ImageIcon className="h-4 w-4" />
                                        </span>
                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                          Image / Diagram
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                          Unscored
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                                          {IMAGE_BLOCK_SIZE_OPTIONS.map((opt) => {
                                            const activeSize = (q.imageSize || "medium") === opt.value;
                                            return (
                                              <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => updateTaskQuestion(q.id, "imageSize", opt.value)}
                                                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                                  activeSize
                                                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                                                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                                                }`}
                                              >
                                                {opt.label}
                                              </button>
                                            );
                                          })}
                                        </div>

                                        <button
                                          type="button"
                                          title="Duplicate"
                                          onClick={() => duplicateTaskQuestion(q.id)}
                                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                        >
                                          <Copy className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Delete"
                                          onClick={() => deleteTaskQuestion(q.id)}
                                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 hover:border-red-200 transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Image Upload / Preview */}
                                    {!q.imageUrl ? (
                                      <div onClick={(e) => e.stopPropagation()}>
                                        <SmartMediaPicker
                                          variant="dropzone"
                                          showLabels
                                          accept="image/*"
                                          disabled={false}
                                          isBusy={uploadingQuestionImageId === q.id}
                                          uploadLabel="Upload or Paste Image"
                                          helperText="Drop an image here or press Ctrl+V to paste a screenshot"
                                          allowCamera
                                          allowImageSearch
                                          allowPasteUrl
                                          onFilesSelected={(files) => handleUploadQuestionImageFile(q.id, files[0])}
                                          onImageUrlSelected={(url, name) => handleImportQuestionImageUrl(q.id, url, name)}
                                        />
                                      </div>
                                    ) : (
                                      <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
                                        <div className={`${containerClass} rounded-2xl p-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex justify-center`}>
                                          <img
                                            src={q.imageUrl}
                                            alt={q.caption || q.imageName || "Diagram"}
                                            className={`${imgClass} rounded-xl`}
                                          />
                                        </div>
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                          <SmartMediaPicker
                                            variant="compact"
                                            accept="image/*"
                                            disabled={false}
                                            isBusy={uploadingQuestionImageId === q.id}
                                            uploadLabel="Replace Image"
                                            allowCamera
                                            allowImageSearch
                                            allowPasteUrl
                                            onFilesSelected={(files) => handleUploadQuestionImageFile(q.id, files[0])}
                                            onImageUrlSelected={(url, name) => handleImportQuestionImageUrl(q.id, url, name)}
                                          />
                                          <button
                                            type="button"
                                            onClick={() => {
                                              cleanupRemovedBuilderMedia([q.imageUrl]);
                                              updateTaskQuestion(q.id, "imageUrl", "");
                                              updateTaskQuestion(q.id, "imageName", "");
                                            }}
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-red-500 transition-colors cursor-pointer"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                            <span>Remove image</span>
                                          </button>
                                        </div>
                                      </div>
                                    )}

                                    {/* Optional Caption / Prompt */}
                                    <div onClick={(e) => e.stopPropagation()}>
                                      <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">
                                        Caption / Prompt (Optional)
                                      </label>
                                      <input
                                        type="text"
                                        value={q.caption || ""}
                                        onChange={(e) => updateTaskQuestion(q.id, "caption", e.target.value)}
                                        placeholder="e.g., Study the map above to answer Questions 3–5"
                                        className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-sky-500 transition-colors"
                                      />
                                    </div>
                                  </div>
                                );
                              }

                              const currentNumber = taskQuestions.slice(0, idx + 1).filter(item => !isNonGradedBlock(item)).length;
                              const typeInfo = questionTypeLabels[q.type] || { label: q.type, color: "slate" };
                              const isActive = activeTaskQuestionId === q.id;

                              return (
                                <div
                                  key={q.id}
                                  onClick={() => setActiveTaskQuestionId(q.id)}
                                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-4 transition-all cursor-pointer ${
                                    isActive
                                      ? "border-brand-500 border-l-[6px] border-l-brand-600 dark:border-l-brand-500 shadow-md ring-2 ring-brand-500/20"
                                      : "border-slate-100 dark:border-slate-800 border-l-[6px] border-l-transparent shadow-sm hover:border-slate-200 dark:hover:border-slate-700"
                                  }`}
                                >
                                  {/* Question Header */}
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center space-x-2.5 min-w-0">
                                      <span className="flex items-center justify-center h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-black text-slate-600 dark:text-slate-300 shrink-0">
                                        {currentNumber}
                                      </span>
                                      <span className="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                        {typeInfo.label}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {!isNonGradedBlock(q) && (
                                        <div onClick={(e) => e.stopPropagation()}>
                                          <SmartMediaPicker
                                            variant="compact"
                                            accept="image/*"
                                            disabled={false}
                                            isBusy={uploadingQuestionImageId === q.id}
                                            uploadLabel={q.imageUrl ? "Change Image" : "Add Image"}
                                            allowCamera
                                            allowImageSearch
                                            allowPasteUrl
                                            onFilesSelected={(files) => handleUploadQuestionImageFile(q.id, files[0])}
                                            onImageUrlSelected={(url, name) => handleImportQuestionImageUrl(q.id, url, name)}
                                          />
                                        </div>
                                      )}
                                      {!isNonGradedBlock(q) && (
                                    <div className="flex items-center space-x-1.5">
                                      <label className="text-[10px] font-bold text-slate-400 uppercase">PTS</label>
                                      <input
                                        type="number"
                                        min="1"
                                        value={q.points}
                                        onChange={(e) => {
                                          const parsed = parseInt(e.target.value) || 1;
                                          if (q.type === "matching") {
                                            setTaskQuestions((prev) =>
                                              (prev || []).map((item) =>
                                                item.id === q.id
                                                  ? { ...item, points: parsed, pointsCustomized: true }
                                                  : item
                                              )
                                            );
                                          } else {
                                            updateTaskQuestion(q.id, "points", parsed);
                                          }
                                        }}
                                        className="w-14 text-xs font-bold text-center border border-slate-200 dark:border-slate-700 rounded-lg py-1 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                      />
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      deleteTaskQuestion(q.id);
                                    }}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 hover:border-red-200 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Question Prompt (Google Forms Style) */}
                              <div className="gforms-quill-wrapper">
                                <ReactQuill
                                  ref={(el) => {
                                    if (el) addQuillCustomMatchers(el.getEditor());
                                  }}
                                  theme="snow"
                                  value={q.text || ""}
                                  onChange={(val) => updateTaskQuestion(q.id, "text", val)}
                                  modules={quillModules}
                                  placeholder="Question"
                                />
                              </div>

                              {/* Attached Question Diagram / Image Preview */}
                              {q.imageUrl && (
                                <div className="relative inline-flex items-start gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                                  <img
                                    src={q.imageUrl}
                                    alt={q.imageName || "Question Diagram"}
                                    className="max-h-44 w-auto rounded-xl object-contain"
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      cleanupRemovedBuilderMedia([q.imageUrl]);
                                      updateTaskQuestion(q.id, "imageUrl", "");
                                      updateTaskQuestion(q.id, "imageName", "");
                                    }}
                                    title="Remove image"
                                    className="p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}

                              {/* Type-Specific Fields */}
                              {q.type === "multipleChoice" && (
                                <div className="space-y-3">
                                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Answer Options (select single correct answer)</label>
                                  {(q.options && q.options.length > 0 ? q.options : [""]).map((opt, optIdx) => (
                                    <div key={optIdx} className="flex items-center space-x-2">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          updateTaskQuestion(q.id, "correctOptionIndex", optIdx);
                                        }}
                                        className={`flex-shrink-0 h-5 w-5 rounded-full border-2 flex items-center justify-center transition-colors cursor-pointer ${q.correctOptionIndex === optIdx
                                            ? "border-emerald-500 bg-emerald-500"
                                            : "border-slate-300 dark:border-slate-600 hover:border-brand-400"
                                          }`}
                                      >
                                        {q.correctOptionIndex === optIdx && <Check className="h-3 w-3 text-white" />}
                                      </button>
                                      <input
                                        id={`opt-input-${q.id}-${optIdx}`}
                                        type="text"
                                        value={opt}
                                        onChange={(e) => updateTaskOption(q.id, optIdx, e.target.value)}
                                        onKeyDown={(e) => handleOptionKeyDown(e, q.id, optIdx)}
                                        onPaste={(e) => handleOptionPaste(e, q.id, optIdx)}
                                        placeholder={`Option ${optIdx + 1}`}
                                        className="flex-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                                      />
                                      {(q.options || []).length > 1 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            removeTaskOption(q.id, optIdx);
                                          }}
                                          className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                          title="Remove option"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ))}

                                  {/* Google Forms Style Add Option Button */}
                                  <div className="flex items-center space-x-2 pt-1">
                                    <div className="h-5 w-5 rounded-full border-2 border-dashed border-slate-300 dark:border-slate-600 shrink-0" />
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        addTaskOption(q.id);
                                      }}
                                      className="text-xs font-semibold text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
                                    >
                                      Add option
                                    </button>
                                  </div>
                                </div>
                              )}

                              {q.type === "checkboxes" && (
                                <div className="space-y-3">
                                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Answer Options (check all correct answers)</label>
                                  {(q.options && q.options.length > 0 ? q.options : [""]).map((opt, optIdx) => {
                                    const isChecked = (q.correctOptionIndices || []).includes(optIdx);
                                    return (
                                      <div key={optIdx} className="flex items-center space-x-2">
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            e.stopPropagation();
                                            toggleTaskCheckboxOption(q.id, optIdx);
                                          }}
                                          className="h-4.5 w-4.5 accent-purple-600 rounded cursor-pointer shrink-0"
                                        />
                                        <input
                                          id={`opt-input-${q.id}-${optIdx}`}
                                          type="text"
                                          value={opt}
                                          onChange={(e) => updateTaskOption(q.id, optIdx, e.target.value)}
                                          onKeyDown={(e) => handleOptionKeyDown(e, q.id, optIdx)}
                                          onPaste={(e) => handleOptionPaste(e, q.id, optIdx)}
                                          placeholder={`Option ${optIdx + 1}`}
                                          className="flex-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                                        />
                                        {(q.options || []).length > 1 && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              removeTaskOption(q.id, optIdx);
                                            }}
                                            className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                            title="Remove option"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}

                                  {/* Google Forms Style Add Option Button */}
                                  <div className="flex items-center space-x-2 pt-1">
                                    <div className="h-4.5 w-4.5 rounded border-2 border-dashed border-slate-300 dark:border-slate-600 shrink-0" />
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        addTaskOption(q.id);
                                      }}
                                      className="text-xs font-semibold text-slate-400 hover:text-purple-600 dark:hover:text-purple-400 transition-colors cursor-pointer"
                                    >
                                      Add option
                                    </button>
                                  </div>
                                </div>
                              )}

                              {q.type === "identification" && (
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">Exact Correct Answer</label>
                                  <input
                                    type="text"
                                    value={q.correctAnswer || ""}
                                    onChange={(e) => updateTaskQuestion(q.id, "correctAnswer", e.target.value)}
                                    onPaste={(e) => {
                                      const html = e.clipboardData?.getData("text/html");
                                      const text = e.clipboardData?.getData("text/plain") || "";
                                      if (html && (html.includes("sup") || html.includes("sub") || html.includes("vertical-align") || html.includes("mso-"))) {
                                        e.preventDefault();
                                        updateTaskQuestion(q.id, "correctAnswer", convertHtmlToFormattedText(html).trim());
                                      } else if (text.includes("^")) {
                                        e.preventDefault();
                                        updateTaskQuestion(q.id, "correctAnswer", text.replace(/\^([0-9a-zA-Z+-]+)/g, (_, exp) => toUnicodeSuperscript(exp)).trim());
                                      }
                                    }}
                                    placeholder="The answer that will be auto-graded (case-insensitive)"
                                    className="w-full text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                                  />
                                </div>
                              )}

                              {q.type === "matching" && (
                                <div className="space-y-4">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                      Matching Pairs (Column A ↔ Column B — Text, Image, or Both • Auto-Shuffled for Students)
                                    </label>
                                    <span className="text-[10.5px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/60">
                                      100% Auto-Graded (Partial Credit)
                                    </span>
                                  </div>

                                  <div className="space-y-3">
                                    {(q.matchingPairs || []).map((pair, pIdx) => {
                                      const leftUploadKey = `${q.id}_${pair.id}_leftImageUrl`;
                                      const rightUploadKey = `${q.id}_${pair.id}_rightImageUrl`;
                                      return (
                                        <div
                                          key={pair.id}
                                          className="p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-2.5"
                                        >
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                                              Pair #{pIdx + 1}
                                            </span>
                                            {(q.matchingPairs || []).length > MIN_MATCHING_PAIRS && (
                                              <button
                                                type="button"
                                                onClick={() => removeMatchingPair(q.id, pair.id)}
                                                className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                                title="Remove pair"
                                              >
                                                <X className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          </div>

                                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                            {/* Left Side */}
                                            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase">Column A (Prompt)</span>
                                                <SmartMediaPicker
                                                  variant="mini"
                                                  accept="image/*"
                                                  isBusy={uploadingMatchingImgKey === leftUploadKey}
                                                  uploadLabel={pair.leftImageUrl ? "Change" : "Add Image"}
                                                  allowCamera={false}
                                                  allowImageSearch
                                                  allowPasteUrl
                                                  onFilesSelected={(files) =>
                                                    handleUploadMatchingItemImage(q.id, pair.id, "pair", "leftImageUrl", files[0])
                                                  }
                                                  onImageUrlSelected={(url, name) =>
                                                    handleImportMatchingItemImageUrl(q.id, pair.id, "pair", "leftImageUrl", url, name)
                                                  }
                                                />
                                              </div>
                                              <input
                                                type="text"
                                                value={pair.leftText || ""}
                                                onChange={(e) => updateMatchingPair(q.id, pair.id, "leftText", e.target.value)}
                                                placeholder="Prompt word/phrase (or leave blank if image-only)"
                                                className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                              />
                                              {pair.leftImageUrl && (
                                                <div className="relative inline-flex items-start gap-1.5">
                                                  <img
                                                    src={pair.leftImageUrl}
                                                    alt="Left item"
                                                    className="h-16 w-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      cleanupRemovedBuilderMedia([pair.leftImageUrl]);
                                                      updateMatchingPair(q.id, pair.id, "leftImageUrl", "");
                                                    }}
                                                    className="p-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 cursor-pointer"
                                                    title="Remove image"
                                                  >
                                                    <X className="h-3 w-3" />
                                                  </button>
                                                </div>
                                              )}
                                            </div>

                                            {/* Right Side */}
                                            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase">Column B (Correct Match)</span>
                                                <SmartMediaPicker
                                                  variant="mini"
                                                  accept="image/*"
                                                  isBusy={uploadingMatchingImgKey === rightUploadKey}
                                                  uploadLabel={pair.rightImageUrl ? "Change" : "Add Image"}
                                                  allowCamera={false}
                                                  allowImageSearch
                                                  allowPasteUrl
                                                  onFilesSelected={(files) =>
                                                    handleUploadMatchingItemImage(q.id, pair.id, "pair", "rightImageUrl", files[0])
                                                  }
                                                  onImageUrlSelected={(url, name) =>
                                                    handleImportMatchingItemImageUrl(q.id, pair.id, "pair", "rightImageUrl", url, name)
                                                  }
                                                />
                                              </div>
                                              <input
                                                type="text"
                                                value={pair.rightText || ""}
                                                onChange={(e) => updateMatchingPair(q.id, pair.id, "rightText", e.target.value)}
                                                placeholder="Correct match word/answer (or image-only)"
                                                className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                              />
                                              {pair.rightImageUrl && (
                                                <div className="relative inline-flex items-start gap-1.5">
                                                  <img
                                                    src={pair.rightImageUrl}
                                                    alt="Right match"
                                                    className="h-16 w-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      cleanupRemovedBuilderMedia([pair.rightImageUrl]);
                                                      updateMatchingPair(q.id, pair.id, "rightImageUrl", "");
                                                    }}
                                                    className="p-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 cursor-pointer"
                                                    title="Remove image"
                                                  >
                                                    <X className="h-3 w-3" />
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    {(q.matchingPairs || []).length < MAX_MATCHING_PAIRS ? (
                                      <button
                                        type="button"
                                        onClick={() => addMatchingPair(q.id)}
                                        className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                                      >
                                        + Add Pair ({(q.matchingPairs || []).length}/{MAX_MATCHING_PAIRS})
                                      </button>
                                    ) : (
                                      <span className="text-[11px] font-semibold text-slate-400">
                                        Max {MAX_MATCHING_PAIRS} pairs reached
                                      </span>
                                    )}

                                    {(q.matchingDistractors || []).length < MAX_MATCHING_DISTRACTORS && (
                                      <button
                                        type="button"
                                        onClick={() => addMatchingDistractor(q.id)}
                                        className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer"
                                      >
                                        + Add Right-Column Distractor ({(q.matchingDistractors || []).length}/{MAX_MATCHING_DISTRACTORS})
                                      </button>
                                    )}
                                  </div>

                                  {(q.matchingDistractors || []).length > 0 && (
                                    <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/70 border border-dashed border-slate-300 dark:border-slate-700 space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                          Extra Distractors (Unmatched Decoy Choices in Column B)
                                        </span>
                                      </div>
                                      {(q.matchingDistractors || []).map((dist, dIdx) => {
                                        const distUploadKey = `${q.id}_${dist.id}_imageUrl`;
                                        return (
                                          <div
                                            key={dist.id}
                                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="text-[10px] font-bold text-slate-400">
                                                Distractor #{dIdx + 1}
                                              </span>
                                              <div className="flex items-center space-x-2">
                                                <SmartMediaPicker
                                                  variant="mini"
                                                  accept="image/*"
                                                  isBusy={uploadingMatchingImgKey === distUploadKey}
                                                  uploadLabel={dist.imageUrl ? "Change" : "Add Image"}
                                                  allowCamera={false}
                                                  allowImageSearch
                                                  allowPasteUrl
                                                  onFilesSelected={(files) =>
                                                    handleUploadMatchingItemImage(q.id, dist.id, "distractor", "imageUrl", files[0])
                                                  }
                                                  onImageUrlSelected={(url, name) =>
                                                    handleImportMatchingItemImageUrl(q.id, dist.id, "distractor", "imageUrl", url, name)
                                                  }
                                                />
                                                <button
                                                  type="button"
                                                  onClick={() => removeMatchingDistractor(q.id, dist.id)}
                                                  className="p-0.5 text-slate-400 hover:text-red-500 cursor-pointer"
                                                  title="Remove distractor"
                                                >
                                                  <X className="h-3.5 w-3.5" />
                                                </button>
                                              </div>
                                            </div>
                                            <input
                                              type="text"
                                              value={dist.text || ""}
                                              onChange={(e) => updateMatchingDistractor(q.id, dist.id, "text", e.target.value)}
                                              placeholder="Extra decoy option text (or image-only)"
                                              className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                            />
                                            {dist.imageUrl && (
                                              <div className="relative inline-flex items-start gap-1.5">
                                                <img
                                                  src={dist.imageUrl}
                                                  alt="Distractor"
                                                  className="h-14 w-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white"
                                                />
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    cleanupRemovedBuilderMedia([dist.imageUrl]);
                                                    updateMatchingDistractor(q.id, dist.id, "imageUrl", "");
                                                  }}
                                                  className="p-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 cursor-pointer"
                                                  title="Remove distractor image"
                                                >
                                                  <X className="h-3 w-3" />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {q.type === "vocabulary" && (
                                <div className="space-y-3">
                                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Word / Definition Pairs</label>
                                  {(q.vocabularyPairs || []).map((pair) => (
                                    <div key={pair.id} className="flex items-center space-x-2">
                                      <input
                                        type="text"
                                        value={pair.word || ""}
                                        onChange={(e) => updateTaskVocabPair(q.id, pair.id, "word", e.target.value)}
                                        placeholder="Word"
                                        className="flex-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                      />
                                      <span className="text-slate-400 text-xs font-bold">→</span>
                                      <input
                                        type="text"
                                        value={pair.definition || ""}
                                        onChange={(e) => updateTaskVocabPair(q.id, pair.id, "definition", e.target.value)}
                                        placeholder="Definition (Optional)"
                                        className="flex-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                      />
                                      {(q.vocabularyPairs || []).length > 1 && (
                                        <button onClick={() => removeTaskVocabPair(q.id, pair.id)} className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"><X className="h-3.5 w-3.5" /></button>
                                      )}
                                    </div>
                                  ))}
                                  <button onClick={() => addTaskVocabPair(q.id)} className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer">+ Add Word Pair</button>
                                </div>
                              )}

                              {q.type === "essay" && (
                                <div className="space-y-3">
                                  <div>
                                    <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">Grading Rubric / Answer Key Notes</label>
                                    <textarea
                                      rows={2}
                                      value={q.rubric || ""}
                                      onChange={(e) => updateTaskQuestion(q.id, "rubric", e.target.value)}
                                      placeholder="Enter rubric or sample answer to assist manual grading..."
                                      className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                    />
                                  </div>
                                </div>
                              )}

                              {q.type === "fileUpload" && (() => {
                                const expDate = getTermFileExpirationDate(academicCalendar, taskQuarter);
                                return (
                                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div>
                                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                          Submission Input Mode
                                        </label>
                                        <select
                                          value={q.uploadMode || "both"}
                                          onChange={(e) => updateTaskQuestion(q.id, "uploadMode", e.target.value)}
                                          className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                        >
                                          <option value="both">Photos / PDF / DOCX + Optional Link</option>
                                          <option value="files">Photos / PDF / DOCX Only</option>
                                          <option value="link">URL Link Only (Legacy)</option>
                                        </select>
                                      </div>

                                      {(q.uploadMode || "both") !== "link" && (
                                        <div>
                                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                            Max Files Allowed
                                          </label>
                                          <select
                                            value={q.maxFiles || MAX_SUBMISSION_FILES}
                                            onChange={(e) => updateTaskQuestion(q.id, "maxFiles", parseInt(e.target.value) || MAX_SUBMISSION_FILES)}
                                            className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                                          >
                                            {[1, 2, 3, 4, 5].map((n) => (
                                              <option key={n} value={n}>Up to {n} file{n > 1 ? "s" : ""}</option>
                                            ))}
                                          </select>
                                        </div>
                                      )}
                                    </div>

                                      {/* Teacher Worksheet / Reference Files inside File Upload Question */}
                                      <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-2">
                                        <div className="space-y-2">
                                          <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                            Worksheet / Reference Files (Optional)
                                          </label>
                                          <SmartMediaPicker
                                            variant="dropzone"
                                            multiple
                                            accept={TEACHER_REFERENCE_ACCEPT_ATTR}
                                            disabled={(q.referenceFiles || []).length >= MAX_QUESTION_REFERENCE_FILES}
                                            isBusy={uploadingQuestionRefId === q.id}
                                            uploadLabel="Attach Worksheet"
                                            countLabel={`${(q.referenceFiles || []).length}/${MAX_QUESTION_REFERENCE_FILES}`}
                                            allowCamera
                                            allowImageSearch
                                            allowPasteUrl
                                            onFilesSelected={(files) => handleUploadQuestionReferenceFiles(q.id, files)}
                                            onImageUrlSelected={(url, name) =>
                                              handleImportQuestionReferenceImageUrl(q.id, url, name)
                                            }
                                          />
                                        </div>

                                        {(q.referenceFiles || []).length > 0 && (
                                          <div className="space-y-1.5">
                                            {(q.referenceFiles || []).map((f, fIdx) => (
                                              <div
                                                key={f.key || f.url || fIdx}
                                                className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                                              >
                                                <div className="flex items-center space-x-2 min-w-0">
                                                  <FileText className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                                                  <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                                    {f.name || `Worksheet ${fIdx + 1}`}
                                                  </span>
                                                  {f.size && (
                                                    <span className="text-[10px] text-slate-400 shrink-0">
                                                      ({formatFileSize(f.size)})
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="flex items-center space-x-2 shrink-0">
                                                  <a
                                                    href={isDocxAttachment(f) ? `${f.url}?download=1` : f.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline"
                                                  >
                                                    {isDocxAttachment(f) ? "Download" : "Open"}
                                                  </a>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      cleanupRemovedBuilderMedia([f]);
                                                      updateTaskQuestion(
                                                        q.id,
                                                        "referenceFiles",
                                                        (q.referenceFiles || []).filter((_, idx) => idx !== fIdx)
                                                      );
                                                    }}
                                                    className="p-0.5 text-slate-400 hover:text-red-500 cursor-pointer"
                                                    title="Remove file"
                                                  >
                                                    <X className="h-3.5 w-3.5" />
                                                  </button>
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })()}

                              {/* Universal Question Settings (Bottom of Card) */}
                              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                  <label className="flex items-center space-x-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={!!q.required}
                                      onChange={(e) => updateTaskQuestion(q.id, "required", e.target.checked)}
                                      className="h-4 w-4 accent-brand-600 rounded cursor-pointer"
                                    />
                                    <span>Required Question</span>
                                  </label>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">
                                    Answer Explanation (Optional)
                                  </label>
                                  <input
                                    type="text"
                                    value={q.rationale || ""}
                                    onChange={(e) => updateTaskQuestion(q.id, "rationale", e.target.value)}
                                    placeholder="Explain why the answer is correct or add helpful learning notes..."
                                    className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}

                            {/* Inline Quick-Add Strip */}
                            <div className="flex flex-wrap items-center justify-center gap-2 p-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60">
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("multipleChoice")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-300 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                                <span>Add Question</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("image")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-300 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                              >
                                <ImageIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                                <span>Add Image</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => addTaskQuestion("section")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                              >
                                <FolderPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span>Add Section</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Column: Calm Sticky Grouped Builder Tools */}
                      <div className="lg:sticky lg:top-20 w-full lg:w-60 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-4 shrink-0 z-20">
                        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800 gap-2">
                          <div className="flex items-center space-x-1.5">
                            <Sparkles className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                            <span className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider font-heading">
                              Builder Tools
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftImportMode("builder");
                              setIsDraftImportModalOpen(true);
                            }}
                            title="Import questions from .docx or pasted text"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-[10.5px] font-bold transition-colors cursor-pointer shrink-0"
                          >
                            <FileUp className="h-3 w-3" />
                            <span>Import</span>
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-1">
                            Questions
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("multipleChoice")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Plus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                              <span>Multiple Choice</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("checkboxes")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <CheckSquare className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                              <span>Checkboxes</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("identification")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Plus className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                              <span>Identification</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("matching")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Plus className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                              <span>Matching Activity</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("essay")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Plus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>Essay</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("fileUpload")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Paperclip className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                              <span>File / Link Upload</span>
                            </button>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                          <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-1">
                            Content Blocks
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("section")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <FolderPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>Section Header</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("info")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <Type className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
                              <span>Text / Reading Passage</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addTaskQuestion("image")}
                              className="inline-flex items-center space-x-2.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer w-full text-left"
                            >
                              <ImageIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span>Image / Diagram</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* TAB 6: E-CLASS RECORD VIEW (DepEd Order No. 15, s. 2026 Trimester) */}
      {activeTab === "record" && (
        <div className="space-y-6">
          {(!classId || recordDataLoading || !classStudents) ? (
            <div className="py-16 text-center text-slate-400 text-sm font-medium">Loading E-Class Record data...</div>
          ) : (
            <>
              {/* Header Controls Bar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
                    <Table className="h-6 w-6 text-brand-600 dark:text-brand-400" />
                    <h2 className="text-xl font-extrabold text-slate-900 dark:text-white font-heading">
                      Class Record
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                      DepEd Order No. 15, s. 2026
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {activeWeightConfig.shortLabel}: Written {Math.round(activeWeightConfig.ww * 100)}% • Performance {Math.round(activeWeightConfig.pt * 100)}% • Exams {Math.round(activeWeightConfig.stTe * 100)}%. Hover the circled + before Total to insert a column.
                  </p>
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Grading Period</label>
                    <select
                      value={recordTerm}
                      onChange={(e) => setRecordTerm(e.target.value)}
                      className="text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
                    >
                      <option value="TERM 1">Term 1 (Trimester 1)</option>
                      <option value="TERM 2">Term 2 (Trimester 2)</option>
                      <option value="TERM 3">Term 3 (Trimester 3)</option>
                      <option value="SUMMARY">Summary of Grades</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Weight Profile</label>
                    <select
                      value={recordWeightProfile}
                      onChange={(e) => setRecordWeightProfile(e.target.value)}
                      className="text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
                    >
                      <option value="core">Core (20 / 50 / 30)</option>
                      <option value="applied">EPP / TLE / MAPEH (20 / 60 / 20)</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIncludeVocabDiaryInPT((prev) => !prev)}
                    className={`inline-flex items-center space-x-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all cursor-pointer ${
                      includeVocabDiaryInPT
                        ? "bg-purple-50 dark:bg-purple-900/30 border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                    }`}
                    title="Include automatic Vocabulary (and Math Diary) scores in Product/Performance Tasks"
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    <span>{includeVocabDiaryInPT ? "Vocab & Diary in PT: ON" : "Vocab & Diary in PT: OFF"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => loadEClassRecordData(true)}
                    disabled={recordDataLoading}
                    className="inline-flex items-center space-x-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${recordDataLoading ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportDepEdExcel}
                    disabled={isExportingEClassExcel}
                    className="inline-flex items-center space-x-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-60"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>{isExportingEClassExcel ? "Building Excel..." : "Export DepEd Excel (.xlsx)"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCSV}
                    className="inline-flex items-center space-x-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer"
                    title="Download CSV snapshot of current view"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {(classStudents || []).length > 0 ? (
                recordTerm === "SUMMARY" ? (
                  /* ── SUMMARY OF GRADES VIEW ── */
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                    <div className="overflow-x-auto max-w-full">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-900 text-white text-[11px] font-extrabold uppercase tracking-wider divide-x divide-slate-800 border-b border-slate-800">
                            <th className="p-4 sticky left-0 z-20 bg-slate-900 min-w-[220px]">Learner&apos;s Name</th>
                            <th className="p-4 text-center">Term 1</th>
                            <th className="p-4 text-center">Term 2</th>
                            <th className="p-4 text-center">Term 3</th>
                            <th className="p-4 text-center bg-emerald-950 text-emerald-300">Final Grade</th>
                            <th className="p-4 text-center">Descriptor</th>
                            <th className="p-4 text-center">Remark</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                          {(eClassRecordModel.summarySheet?.rows || []).map((row) => {
                            const descColor =
                              row.descriptor === "Advancing"
                                ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                : row.descriptor === "Benchmarking"
                                ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                                : row.descriptor === "Connecting"
                                ? "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800"
                                : row.descriptor === "Developing"
                                ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800";

                            return (
                              <tr key={row.studentId || row.studentName} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors divide-x divide-slate-100 dark:divide-slate-800">
                                <td className="p-3.5 sticky left-0 z-10 bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-slate-100">
                                  <div>{row.studentName}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">{row.studentCode}</div>
                                </td>
                                <td className="p-3.5 text-center font-bold text-slate-700 dark:text-slate-200">
                                  {row.term1 !== null ? row.term1 : <span className="text-slate-400">—</span>}
                                </td>
                                <td className="p-3.5 text-center font-bold text-slate-700 dark:text-slate-200">
                                  {row.term2 !== null ? row.term2 : <span className="text-slate-400">—</span>}
                                </td>
                                <td className="p-3.5 text-center font-bold text-slate-700 dark:text-slate-200">
                                  {row.term3 !== null ? row.term3 : <span className="text-slate-400">—</span>}
                                </td>
                                <td className="p-3.5 text-center bg-emerald-50/60 dark:bg-emerald-950/30 font-black text-sm text-emerald-700 dark:text-emerald-400">
                                  {row.finalGrade !== null ? (
                                    <span>
                                      {row.finalGrade}
                                      {!row.isCompleteAllTerms && (
                                        <span className="ml-1 text-[9px] font-bold text-amber-600 dark:text-amber-400" title="Partial average across terms with recorded scores">(Running)</span>
                                      )}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="p-3.5 text-center">
                                  {row.descriptor ? (
                                    <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${descColor}`}>
                                      {row.descriptor}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="p-3.5 text-center">
                                  {row.remark ? (
                                    <span className={`inline-flex px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold ${
                                      row.remark === "PASSED"
                                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                                        : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
                                    }`}>
                                      {row.remark}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : activeTermSheet ? (
                  /* ── TRIMESTER (TERM 1 / 2 / 3) DATA TABLE ── */
                  <div className="space-y-3">
                    {activeTermSheet.isPartialTerm && (
                      <div className="flex items-center space-x-2 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-4 py-2.5 rounded-2xl">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>
                          Running grade active ({recordTerm}): updates automatically as more scores are added.
                        </span>
                      </div>
                    )}

                    {/* Quick-Add Grade Column Inline Bar (Triggered by + button before WW / PT TOTAL) */}
                    {ecrQuickAddCategory && (
                      <form
                        onSubmit={handleQuickAddEcrColumn}
                        className={`p-3.5 rounded-2xl border flex flex-wrap items-end gap-3 shadow-sm animate-fade-in ${
                          ecrQuickAddCategory === "ww"
                            ? "bg-blue-50/80 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800"
                            : "bg-purple-50/80 dark:bg-purple-950/30 border-purple-200 dark:border-purple-800"
                        }`}
                      >
                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                            New {ecrQuickAddCategory === "ww" ? "Written / Oral Work" : "Performance Task"} Column Title
                          </label>
                          <input
                            type="text"
                            autoFocus
                            value={ecrQuickAddTitle}
                            onChange={(e) => setEcrQuickAddTitle(e.target.value)}
                            placeholder={ecrQuickAddCategory === "ww" ? "e.g., Quiz #3 or Seatwork" : "e.g., Group Project or Recitation"}
                            className="w-full text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                          />
                        </div>
                        <div className="w-28">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                            Max Score
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={ecrQuickAddMaxScore}
                            onChange={(e) => setEcrQuickAddMaxScore(e.target.value)}
                            className="w-full text-xs font-bold font-mono text-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={isCreatingEcrCol}
                            className="inline-flex items-center space-x-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
                          >
                            {isCreatingEcrCol ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                            <span>{isCreatingEcrCol ? "Adding..." : "Add Column"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEcrQuickAddCategory(null)}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Inline Column Meta Editor Bar */}
                    {editingEcrCol && (
                      <form
                        onSubmit={handleSaveEcrColMeta}
                        className="p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex flex-wrap items-end gap-3 shadow-sm animate-fade-in"
                      >
                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-1">
                            Edit Column Title
                          </label>
                          <input
                            type="text"
                            autoFocus
                            value={editingEcrCol.title}
                            onChange={(e) => setEditingEcrCol((prev) => ({ ...prev, title: e.target.value }))}
                            className="w-full text-xs font-bold rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                          />
                        </div>
                        <div className="w-28">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-1">
                            Max Score
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={editingEcrCol.maxScore}
                            onChange={(e) => setEditingEcrCol((prev) => ({ ...prev, maxScore: e.target.value }))}
                            className="w-full text-xs font-bold font-mono text-center rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={isUpdatingEcrCol}
                            className="inline-flex items-center space-x-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>{isUpdatingEcrCol ? "Saving..." : "Save"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingEcrCol(null)}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                      <div className="overflow-x-auto max-w-full">
                        <table className="w-full text-left text-xs border-collapse min-w-[1100px]">
                          <thead>
                            {/* Row 1: DepEd Component Group Headers */}
                            <tr className="bg-slate-900 text-white text-[11px] font-extrabold uppercase tracking-wider divide-x divide-slate-800 border-b border-slate-800">
                              <th className="p-4 sticky left-0 z-20 bg-slate-900 min-w-[200px]">Learners&apos; Names</th>
                              <th colSpan={Math.max(1, activeTermSheet.wwItems.length) + 3} className="p-3 text-center bg-blue-900/60 text-blue-200">
                                Written / Oral Works ({Math.round(activeTermSheet.weights.ww * 100)}%)
                              </th>
                              <th colSpan={Math.max(1, activeTermSheet.ptItems.length) + 3} className="p-3 text-center bg-purple-900/60 text-purple-200">
                                Product / Performance Tasks ({Math.round(activeTermSheet.weights.pt * 100)}%)
                              </th>
                              <th colSpan={6} className="p-3 text-center bg-teal-900/60 text-teal-200">
                                Summative Tests &amp; Term Exams ({Math.round(activeTermSheet.weights.stTe * 100)}%)
                              </th>
                              <th className="p-3 text-center bg-slate-800 text-slate-200 min-w-[90px]">
                                Initial
                              </th>
                              <th className="p-3 text-center bg-emerald-950 text-emerald-300 min-w-[100px]">
                                Term Grade
                              </th>
                              <th className="p-3 text-center bg-slate-900 text-slate-200 min-w-[120px]">
                                Descriptor
                              </th>
                            </tr>

                            {/* Row 2: Individual Item & PS / WS Sub-headers */}
                            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 divide-x divide-slate-200 dark:divide-slate-700">
                              <th className="p-3 sticky left-0 z-20 bg-slate-100 dark:bg-slate-800">Student Info</th>

                              {/* WW columns */}
                              {activeTermSheet.wwItems.map((item, idx) => {
                                const isLastWw = idx === activeTermSheet.wwItems.length - 1;
                                const isGlowing = isLastWw && hoveredEcrInsert === "ww";
                                return (
                                  <th
                                    key={`ww-head-${item.id || idx}`}
                                    className={`group/ecrcol relative overflow-visible p-2.5 text-center min-w-[110px] bg-blue-50/50 dark:bg-blue-950/20 transition-all ${
                                      isGlowing
                                        ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                        : ""
                                    }`}
                                  >
                                    <div className="flex items-center justify-center gap-1">
                                      <span className="text-[9px] text-slate-400">WW #{idx + 1}</span>
                                      {item.isManual && (
                                        <span className="opacity-0 group-hover/ecrcol:opacity-100 inline-flex items-center gap-0.5 transition-opacity">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingEcrCol({
                                                id: item.id,
                                                title: item.title,
                                                maxScore: String(item.maxScore || 20)
                                              })
                                            }
                                            title="Rename / edit max score"
                                            className="p-0.5 rounded text-slate-400 hover:text-blue-600 cursor-pointer"
                                          >
                                            <Pencil className="h-2.5 w-2.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteEcrColumn(item)}
                                            title="Delete column"
                                            className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                                          >
                                            <Trash2 className="h-2.5 w-2.5" />
                                          </button>
                                        </span>
                                      )}
                                    </div>
                                    <span
                                      onClick={() =>
                                        item.isManual &&
                                        setEditingEcrCol({
                                          id: item.id,
                                          title: item.title,
                                          maxScore: String(item.maxScore || 20)
                                        })
                                      }
                                      className={`block truncate max-w-[115px] mx-auto ${
                                        item.isManual ? "cursor-pointer hover:text-blue-600 dark:hover:text-blue-300" : ""
                                      }`}
                                      title={item.isManual ? `${item.title} (click to edit)` : item.title}
                                    >
                                      {item.title}
                                    </span>

                                    {isLastWw && (
                                      <button
                                        type="button"
                                        onMouseEnter={() => setHoveredEcrInsert("ww")}
                                        onMouseLeave={() => setHoveredEcrInsert(null)}
                                        onClick={() => openEcrQuickAdd("ww")}
                                        title="Add Written Work column"
                                        className="absolute -right-[11px] top-1/2 -translate-y-1/2 z-30 h-5 w-5 rounded-full bg-white dark:bg-slate-800 border-2 border-blue-400 dark:border-blue-500 text-blue-600 dark:text-blue-300 hover:bg-blue-600 hover:text-white hover:scale-115 shadow-sm flex items-center justify-center transition-all cursor-pointer"
                                      >
                                        <Plus className="h-3 w-3 stroke-[3]" />
                                      </button>
                                    )}
                                  </th>
                                );
                              })}
                              {activeTermSheet.wwItems.length === 0 && (
                                <th
                                  className={`relative overflow-visible p-2.5 text-center italic text-slate-400 bg-blue-50/30 min-w-[95px] transition-all ${
                                    hoveredEcrInsert === "ww"
                                      ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                      : ""
                                  }`}
                                >
                                  <span>No WW</span>
                                  <button
                                    type="button"
                                    onMouseEnter={() => setHoveredEcrInsert("ww")}
                                    onMouseLeave={() => setHoveredEcrInsert(null)}
                                    onClick={() => openEcrQuickAdd("ww")}
                                    title="Add Written Work column"
                                    className="absolute -right-[11px] top-1/2 -translate-y-1/2 z-30 h-5 w-5 rounded-full bg-white dark:bg-slate-800 border-2 border-blue-400 dark:border-blue-500 text-blue-600 dark:text-blue-300 hover:bg-blue-600 hover:text-white hover:scale-115 shadow-sm flex items-center justify-center transition-all cursor-pointer"
                                  >
                                    <Plus className="h-3 w-3 stroke-[3]" />
                                  </button>
                                </th>
                              )}
                              <th className="p-2.5 text-center bg-blue-100/60 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 font-extrabold min-w-[65px]">Total</th>
                              <th className="p-2.5 text-center bg-blue-100/80 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 font-extrabold min-w-[65px]">PS</th>
                              <th className="p-2.5 text-center bg-blue-200/70 dark:bg-blue-900/60 text-blue-900 dark:text-blue-200 font-extrabold min-w-[65px]">WS</th>

                              {/* PT columns */}
                              {activeTermSheet.ptItems.map((item, idx) => {
                                const isLastPt = idx === activeTermSheet.ptItems.length - 1;
                                const isGlowing = isLastPt && hoveredEcrInsert === "pt";
                                return (
                                  <th
                                    key={`pt-head-${item.id || idx}`}
                                    className={`group/ecrcol relative overflow-visible p-2.5 text-center min-w-[110px] bg-purple-50/50 dark:bg-purple-950/20 transition-all ${
                                      isGlowing
                                        ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                        : ""
                                    }`}
                                  >
                                    <div className="flex items-center justify-center gap-1">
                                      <span className="text-[9px] text-slate-400">PT #{idx + 1}</span>
                                      {item.isManual && (
                                        <span className="opacity-0 group-hover/ecrcol:opacity-100 inline-flex items-center gap-0.5 transition-opacity">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingEcrCol({
                                                id: item.id,
                                                title: item.title,
                                                maxScore: String(item.maxScore || 50)
                                              })
                                            }
                                            title="Rename / edit max score"
                                            className="p-0.5 rounded text-slate-400 hover:text-purple-600 cursor-pointer"
                                          >
                                            <Pencil className="h-2.5 w-2.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteEcrColumn(item)}
                                            title="Delete column"
                                            className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                                          >
                                            <Trash2 className="h-2.5 w-2.5" />
                                          </button>
                                        </span>
                                      )}
                                    </div>
                                    <span
                                      onClick={() =>
                                        item.isManual &&
                                        setEditingEcrCol({
                                          id: item.id,
                                          title: item.title,
                                          maxScore: String(item.maxScore || 50)
                                        })
                                      }
                                      className={`block truncate max-w-[115px] mx-auto ${
                                        item.source === "vocab" ? "text-amber-600 dark:text-amber-400" : item.source === "diary" ? "text-teal-600 dark:text-teal-400" : ""
                                      } ${item.isManual ? "cursor-pointer hover:text-purple-600 dark:hover:text-purple-300" : ""}`}
                                      title={item.isManual ? `${item.title} (click to edit)` : item.title}
                                    >
                                      {item.title}
                                    </span>

                                    {isLastPt && (
                                      <button
                                        type="button"
                                        onMouseEnter={() => setHoveredEcrInsert("pt")}
                                        onMouseLeave={() => setHoveredEcrInsert(null)}
                                        onClick={() => openEcrQuickAdd("pt")}
                                        title="Add Performance Task column"
                                        className="absolute -right-[11px] top-1/2 -translate-y-1/2 z-30 h-5 w-5 rounded-full bg-white dark:bg-slate-800 border-2 border-purple-400 dark:border-purple-500 text-purple-600 dark:text-purple-300 hover:bg-purple-600 hover:text-white hover:scale-115 shadow-sm flex items-center justify-center transition-all cursor-pointer"
                                      >
                                        <Plus className="h-3 w-3 stroke-[3]" />
                                      </button>
                                    )}
                                  </th>
                                );
                              })}
                              {activeTermSheet.ptItems.length === 0 && (
                                <th
                                  className={`relative overflow-visible p-2.5 text-center italic text-slate-400 bg-purple-50/30 min-w-[95px] transition-all ${
                                    hoveredEcrInsert === "pt"
                                      ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                      : ""
                                  }`}
                                >
                                  <span>No PT</span>
                                  <button
                                    type="button"
                                    onMouseEnter={() => setHoveredEcrInsert("pt")}
                                    onMouseLeave={() => setHoveredEcrInsert(null)}
                                    onClick={() => openEcrQuickAdd("pt")}
                                    title="Add Performance Task column"
                                    className="absolute -right-[11px] top-1/2 -translate-y-1/2 z-30 h-5 w-5 rounded-full bg-white dark:bg-slate-800 border-2 border-purple-400 dark:border-purple-500 text-purple-600 dark:text-purple-300 hover:bg-purple-600 hover:text-white hover:scale-115 shadow-sm flex items-center justify-center transition-all cursor-pointer"
                                  >
                                    <Plus className="h-3 w-3 stroke-[3]" />
                                  </button>
                                </th>
                              )}
                              <th className="p-2.5 text-center bg-purple-100/60 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 font-extrabold min-w-[65px]">Total</th>
                              <th className="p-2.5 text-center bg-purple-100/80 dark:bg-purple-900/40 text-purple-800 dark:text-purple-300 font-extrabold min-w-[65px]">PS</th>
                              <th className="p-2.5 text-center bg-purple-200/70 dark:bg-purple-900/60 text-purple-900 dark:text-purple-200 font-extrabold min-w-[65px]">WS</th>

                              {/* ST-TE columns */}
                              <th className="p-2.5 text-center min-w-[90px] bg-teal-50/50 dark:bg-teal-950/20" title={activeTermSheet.stTeSlots.st1?.title || "Summative Test 1 (30%)"}>
                                <span className="block text-[9px] text-teal-600 dark:text-teal-400">ST1 (30%)</span>
                                <span className="block truncate max-w-[95px] mx-auto font-semibold text-[9px] text-slate-500">
                                  {activeTermSheet.stTeSlots.st1?.title || "—"}
                                </span>
                              </th>
                              <th className="p-2.5 text-center min-w-[90px] bg-teal-50/50 dark:bg-teal-950/20" title={activeTermSheet.stTeSlots.st2?.title || "Summative Test 2 (30%)"}>
                                <span className="block text-[9px] text-teal-600 dark:text-teal-400">ST2 (30%)</span>
                                <span className="block truncate max-w-[95px] mx-auto font-semibold text-[9px] text-slate-500">
                                  {activeTermSheet.stTeSlots.st2?.title || "—"}
                                </span>
                              </th>
                              <th className="p-2.5 text-center min-w-[90px] bg-teal-50/50 dark:bg-teal-950/20" title={activeTermSheet.stTeSlots.te?.title || "Term Exam (40%)"}>
                                <span className="block text-[9px] text-teal-600 dark:text-teal-400">TE (40%)</span>
                                <span className="block truncate max-w-[95px] mx-auto font-semibold text-[9px] text-slate-500">
                                  {activeTermSheet.stTeSlots.te?.title || "—"}
                                </span>
                              </th>
                              <th className="p-2.5 text-center bg-teal-100/60 dark:bg-teal-900/30 text-teal-800 dark:text-teal-300 font-extrabold min-w-[65px]">Total</th>
                              <th className="p-2.5 text-center bg-teal-100/80 dark:bg-teal-900/40 text-teal-800 dark:text-teal-300 font-extrabold min-w-[65px]">PS</th>
                              <th className="p-2.5 text-center bg-teal-200/70 dark:bg-teal-900/60 text-teal-900 dark:text-teal-200 font-extrabold min-w-[65px]">WS</th>

                              <th className="p-2.5 text-center bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold">Initial</th>
                              <th className="p-2.5 text-center bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-black">Transmuted</th>
                              <th className="p-2.5 text-center bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold">Level</th>
                            </tr>

                            {/* Row 3: HIGHEST POSSIBLE SCORE (HPS) */}
                            <tr className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-extrabold text-slate-600 dark:text-slate-300 border-b-2 border-slate-200 dark:border-slate-700 divide-x divide-slate-200 dark:divide-slate-700">
                              <td className="p-2.5 sticky left-0 z-20 bg-slate-50 dark:bg-slate-800 text-right uppercase tracking-wider text-[9px] text-slate-500">
                                Highest Possible Score
                              </td>
                              {activeTermSheet.wwItems.map((item, idx) => {
                                const isLastWw = idx === activeTermSheet.wwItems.length - 1;
                                const isGlowing = isLastWw && hoveredEcrInsert === "ww";
                                return (
                                  <td
                                    key={`ww-hps-${idx}`}
                                    onClick={() =>
                                      item.isManual &&
                                      setEditingEcrCol({
                                        id: item.id,
                                        title: item.title,
                                        maxScore: String(item.maxScore || 20)
                                      })
                                    }
                                    title={item.isManual ? "Click to edit Max Score" : undefined}
                                    className={`p-2 text-center font-mono text-blue-700 dark:text-blue-300 transition-all ${
                                      item.isManual ? "cursor-pointer hover:underline" : ""
                                    } ${
                                      isGlowing
                                        ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                        : ""
                                    }`}
                                  >
                                    {Number(item.maxScore)}
                                  </td>
                                );
                              })}
                              {activeTermSheet.wwItems.length === 0 && (
                                <td
                                  className={`p-2 text-center text-slate-400 transition-all ${
                                    hoveredEcrInsert === "ww"
                                      ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                      : ""
                                  }`}
                                >
                                  —
                                </td>
                              )}
                              <td className="p-2 text-center font-mono bg-blue-50/70 dark:bg-blue-950/30">{activeTermSheet.wwHpsTotal || "—"}</td>
                              <td className="p-2 text-center font-mono">100</td>
                              <td className="p-2 text-center font-mono bg-blue-100/50 dark:bg-blue-900/40">{Math.round(activeTermSheet.weights.ww * 100)}%</td>

                              {activeTermSheet.ptItems.map((item, idx) => {
                                const isLastPt = idx === activeTermSheet.ptItems.length - 1;
                                const isGlowing = isLastPt && hoveredEcrInsert === "pt";
                                return (
                                  <td
                                    key={`pt-hps-${idx}`}
                                    onClick={() =>
                                      item.isManual &&
                                      setEditingEcrCol({
                                        id: item.id,
                                        title: item.title,
                                        maxScore: String(item.maxScore || 50)
                                      })
                                    }
                                    title={item.isManual ? "Click to edit Max Score" : undefined}
                                    className={`p-2 text-center font-mono text-purple-700 dark:text-purple-300 transition-all ${
                                      item.isManual ? "cursor-pointer hover:underline" : ""
                                    } ${
                                      isGlowing
                                        ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                        : ""
                                    }`}
                                  >
                                    {Number(item.maxScore)}
                                  </td>
                                );
                              })}
                              {activeTermSheet.ptItems.length === 0 && (
                                <td
                                  className={`p-2 text-center text-slate-400 transition-all ${
                                    hoveredEcrInsert === "pt"
                                      ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                      : ""
                                  }`}
                                >
                                  —
                                </td>
                              )}
                              <td className="p-2 text-center font-mono bg-purple-50/70 dark:bg-purple-950/30">{activeTermSheet.ptHpsTotal || "—"}</td>
                              <td className="p-2 text-center font-mono">100</td>
                              <td className="p-2 text-center font-mono bg-purple-100/50 dark:bg-purple-900/40">{Math.round(activeTermSheet.weights.pt * 100)}%</td>

                              <td className="p-2 text-center font-mono text-teal-700 dark:text-teal-300">
                                {activeTermSheet.stTeSlots.st1 ? activeTermSheet.stTeSlots.st1.maxScore : "—"}
                              </td>
                              <td className="p-2 text-center font-mono text-teal-700 dark:text-teal-300">
                                {activeTermSheet.stTeSlots.st2 ? activeTermSheet.stTeSlots.st2.maxScore : "—"}
                              </td>
                              <td className="p-2 text-center font-mono text-teal-700 dark:text-teal-300">
                                {activeTermSheet.stTeSlots.te ? activeTermSheet.stTeSlots.te.maxScore : "—"}
                              </td>
                              <td className="p-2 text-center font-mono bg-teal-50/70 dark:bg-teal-950/30">{activeTermSheet.stTeHpsTotal || "—"}</td>
                              <td className="p-2 text-center font-mono">100</td>
                              <td className="p-2 text-center font-mono bg-teal-100/50 dark:bg-teal-900/40">{Math.round(activeTermSheet.weights.stTe * 100)}%</td>

                              <td className="p-2 text-center font-mono">100.00</td>
                              <td className="p-2 text-center font-mono bg-emerald-50 dark:bg-emerald-950/30">100</td>
                              <td className="p-2 text-center font-mono text-[9px] text-slate-400">DepEd 2026</td>
                            </tr>
                          </thead>

                          {/* Student Rows */}
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                            {(activeTermSheet.rows || []).map((row) => {
                              const descColor =
                                row.descriptor === "Advancing"
                                  ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                  : row.descriptor === "Benchmarking"
                                  ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                                  : row.descriptor === "Connecting"
                                  ? "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800"
                                  : row.descriptor === "Developing"
                                  ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                  : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800";

                              return (
                                <tr key={row.studentId || row.studentName} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors divide-x divide-slate-100 dark:divide-slate-800">
                                  <td className="p-3.5 sticky left-0 z-10 bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-slate-100">
                                    <div>{row.studentName}</div>
                                    <div className="text-[10px] text-slate-400 font-mono">{row.studentCode}</div>
                                  </td>

                                  {/* WW Scores */}
                                  {row.wwScores.map((sc, idx) => {
                                    const item = activeTermSheet.wwItems[idx];
                                    const isLastWw = idx === activeTermSheet.wwItems.length - 1;
                                    const isGlowing = isLastWw && hoveredEcrInsert === "ww";
                                    const cellKey = item ? `${item.id}::${row.studentId}` : "";
                                    const existingSub = item?.isManual
                                      ? (allClassTaskSubs || []).find(
                                          (s) =>
                                            (s.taskId === item.id || s.taskId === item.firestoreId) &&
                                            (s.studentId === row.studentId ||
                                              (row.student?.id && s.studentId === row.student.id) ||
                                              (row.student?.uid && s.studentId === row.student.uid))
                                        )
                                      : null;
                                    const displayVal =
                                      cellKey in ecrInlineDrafts
                                        ? ecrInlineDrafts[cellKey]
                                        : existingSub
                                        ? String(existingSub.score ?? sc ?? 0)
                                        : "";
                                    return (
                                      <td
                                        key={`ww-val-${idx}`}
                                        className={`p-1.5 text-center font-mono text-slate-700 dark:text-slate-200 transition-all ${
                                          isGlowing
                                            ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                            : ""
                                        }`}
                                      >
                                        {item?.isManual ? (
                                          <input
                                            type="number"
                                            step="0.5"
                                            min="0"
                                            max={item.maxScore}
                                            value={displayVal}
                                            placeholder="0"
                                            disabled={savingEcrCellKey === cellKey}
                                            onChange={(e) =>
                                              setEcrInlineDrafts((prev) => ({
                                                ...prev,
                                                [cellKey]: e.target.value
                                              }))
                                            }
                                            onBlur={(e) => handleSaveInlineEcrScore(item, row, e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter") {
                                                e.currentTarget.blur();
                                              }
                                            }}
                                            className="w-16 text-center font-mono text-xs font-bold rounded-lg px-1.5 py-1 bg-blue-50/40 dark:bg-blue-950/20 border border-transparent hover:border-blue-300 dark:hover:border-blue-700 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 outline-none transition-colors"
                                          />
                                        ) : (
                                          <span className="inline-block py-1">{sc}</span>
                                        )}
                                      </td>
                                    );
                                  })}
                                  {activeTermSheet.wwItems.length === 0 && (
                                    <td
                                      className={`p-2.5 text-center text-slate-400 transition-all ${
                                        hoveredEcrInsert === "ww"
                                          ? "!border-r-2 !border-r-blue-400 shadow-[inset_-2px_0_0_rgba(59,130,246,0.9),2px_0_10px_rgba(59,130,246,0.45)]"
                                          : ""
                                      }`}
                                    >
                                      —
                                    </td>
                                  )}
                                  <td className="p-2.5 text-center font-mono font-bold text-blue-700 dark:text-blue-400 bg-blue-50/30 dark:bg-blue-950/20">
                                    {row.wwTotal !== null ? row.wwTotal : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.wwPS !== null ? row.wwPS.toFixed(2) : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono font-extrabold text-blue-800 dark:text-blue-300 bg-blue-100/40 dark:bg-blue-900/30">
                                    {row.wwWS !== null ? row.wwWS.toFixed(2) : "—"}
                                  </td>

                                  {/* PT Scores */}
                                  {row.ptScores.map((sc, idx) => {
                                    const item = activeTermSheet.ptItems[idx];
                                    const isLastPt = idx === activeTermSheet.ptItems.length - 1;
                                    const isGlowing = isLastPt && hoveredEcrInsert === "pt";
                                    const cellKey = item ? `${item.id}::${row.studentId}` : "";
                                    const existingSub = item?.isManual
                                      ? (allClassTaskSubs || []).find(
                                          (s) =>
                                            (s.taskId === item.id || s.taskId === item.firestoreId) &&
                                            (s.studentId === row.studentId ||
                                              (row.student?.id && s.studentId === row.student.id) ||
                                              (row.student?.uid && s.studentId === row.student.uid))
                                        )
                                      : null;
                                    const displayVal =
                                      cellKey in ecrInlineDrafts
                                        ? ecrInlineDrafts[cellKey]
                                        : existingSub
                                        ? String(existingSub.score ?? sc ?? 0)
                                        : "";
                                    return (
                                      <td
                                        key={`pt-val-${idx}`}
                                        className={`p-1.5 text-center font-mono text-slate-700 dark:text-slate-200 transition-all ${
                                          isGlowing
                                            ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                            : ""
                                        }`}
                                      >
                                        {item?.isManual ? (
                                          <input
                                            type="number"
                                            step="0.5"
                                            min="0"
                                            max={item.maxScore}
                                            value={displayVal}
                                            placeholder="0"
                                            disabled={savingEcrCellKey === cellKey}
                                            onChange={(e) =>
                                              setEcrInlineDrafts((prev) => ({
                                                ...prev,
                                                [cellKey]: e.target.value
                                              }))
                                            }
                                            onBlur={(e) => handleSaveInlineEcrScore(item, row, e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter") {
                                                e.currentTarget.blur();
                                              }
                                            }}
                                            className="w-16 text-center font-mono text-xs font-bold rounded-lg px-1.5 py-1 bg-purple-50/40 dark:bg-purple-950/20 border border-transparent hover:border-purple-300 dark:hover:border-purple-700 focus:border-purple-500 focus:bg-white dark:focus:bg-slate-900 outline-none transition-colors"
                                          />
                                        ) : (
                                          <span className="inline-block py-1">{sc}</span>
                                        )}
                                      </td>
                                    );
                                  })}
                                  {activeTermSheet.ptItems.length === 0 && (
                                    <td
                                      className={`p-2.5 text-center text-slate-400 transition-all ${
                                        hoveredEcrInsert === "pt"
                                          ? "!border-r-2 !border-r-purple-400 shadow-[inset_-2px_0_0_rgba(168,85,247,0.9),2px_0_10px_rgba(168,85,247,0.45)]"
                                          : ""
                                      }`}
                                    >
                                      —
                                    </td>
                                  )}
                                  <td className="p-2.5 text-center font-mono font-bold text-purple-700 dark:text-purple-400 bg-purple-50/30 dark:bg-purple-950/20">
                                    {row.ptTotal !== null ? row.ptTotal : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.ptPS !== null ? row.ptPS.toFixed(2) : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono font-extrabold text-purple-800 dark:text-purple-300 bg-purple-100/40 dark:bg-purple-900/30">
                                    {row.ptWS !== null ? row.ptWS.toFixed(2) : "—"}
                                  </td>

                                  {/* ST-TE Scores */}
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.st1Score !== null ? row.st1Score : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.st2Score !== null ? row.st2Score : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.teScore !== null ? row.teScore : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono font-bold text-teal-700 dark:text-teal-400 bg-teal-50/30 dark:bg-teal-950/20">
                                    {row.stTeTotal !== null ? row.stTeTotal : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-200">
                                    {row.stTePS !== null ? row.stTePS.toFixed(2) : "—"}
                                  </td>
                                  <td className="p-2.5 text-center font-mono font-extrabold text-teal-800 dark:text-teal-300 bg-teal-100/40 dark:bg-teal-900/30">
                                    {row.stTeWS !== null ? row.stTeWS.toFixed(2) : "—"}
                                  </td>

                                  {/* Initial Grade, Term Grade, Descriptor */}
                                  <td className="p-2.5 text-center font-mono font-bold text-slate-700 dark:text-slate-200">
                                    {row.initialGrade !== null ? row.initialGrade.toFixed(2) : "—"}
                                  </td>
                                  <td className="p-3 text-center bg-emerald-50 dark:bg-emerald-950/40 font-black text-sm text-emerald-700 dark:text-emerald-400">
                                    {row.termGrade !== null ? row.termGrade : "—"}
                                  </td>
                                  <td className="p-2.5 text-center">
                                    {row.descriptor ? (
                                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${descColor}`}>
                                        {row.descriptor}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : null
              ) : (
                <div className="py-16 text-center space-y-2 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl">
                  <Table className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">No Enrolled Students</p>
                  <p className="text-xs text-slate-400">Enroll students in this classroom to generate consolidated grade records.</p>
                </div>
              )}
            </>
          )}
        </div>
      )}
            </div>
          </div>
        );
      })()}

      {/* ── External Link Task Grade Entry Modal ── */}
      {isGradingExternalTaskModalOpen && selectedExternalTaskSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading">
                Enter Grade for External Task
              </h3>
              <button
                onClick={() => {
                  setIsGradingExternalTaskModalOpen(false);
                  setSelectedExternalTaskSub(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>Student: <strong className="text-slate-900 dark:text-white">{selectedExternalTaskSub.studentName}</strong></p>
              <p>Task: <strong className="text-slate-900 dark:text-white">{selectedExternalTaskSub.taskTitle}</strong></p>
              <p>Max Possible Score: <strong className="text-brand-600 dark:text-brand-400">{selectedExternalTaskSub.maxScore || 50} pts</strong></p>
            </div>

            <form onSubmit={handleSaveExternalTaskGrade} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Input Score (Max: {selectedExternalTaskSub.maxScore || 50} pts) *
                </label>
                <input
                  type="number"
                  min="0"
                  max={selectedExternalTaskSub.maxScore || 50}
                  value={externalTaskScoreInput}
                  onChange={(e) => setExternalTaskScoreInput(e.target.value)}
                  placeholder="e.g. 85"
                  className="w-full text-base font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsGradingExternalTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingExternalTaskGrade}
                  className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md disabled:opacity-50"
                >
                  {isSavingExternalTaskGrade ? "Saving..." : "Save Grade"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Teacher In-App Quiz Review & Manual Grading Modal ── */}
      {isGradingQuizModalOpen && selectedQuizSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 font-heading">
                  Quiz Review & Manual Grading
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  Student: <span className="font-bold text-slate-700 dark:text-slate-300">{selectedQuizSub.studentName}</span> • Quiz: <span className="font-bold text-slate-700 dark:text-slate-300">{selectedQuizSub.taskTitle || "Quiz"}</span>
                </p>
              </div>
              <button
                onClick={() => {
                  setIsGradingQuizModalOpen(false);
                  setSelectedQuizSub(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Sub Header Stats */}
            <div className="px-6 py-3 bg-brand-50/50 dark:bg-brand-900/20 border-b border-brand-100/50 dark:border-brand-800/50 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center space-x-4">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Multiple Choice Score:</span>{" "}
                  <span className="font-bold text-brand-700 dark:text-brand-300">
                    {Object.values(manualQuizObjScores).reduce((sum, pts) => sum + (Number(pts) || 0), 0)} pts
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Vocabs/Essay Score:</span>{" "}
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    {Object.values(manualQuizSubjScores).reduce((sum, pts) => sum + (Number(pts) || 0), 0)} pts
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Total Score:</span>{" "}
                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                    {Object.values(manualQuizObjScores).reduce((sum, pts) => sum + (Number(pts) || 0), 0) + Object.values(manualQuizSubjScores).reduce((sum, pts) => sum + (Number(pts) || 0), 0)} / {selectedQuizSub.maxScore || 0} pts
                  </span>
                </div>
              </div>

              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${selectedQuizSub.status === "graded" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                }`}>
                {selectedQuizSub.status}
              </span>
            </div>

            {/* Modal Answers Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {(() => {
                const targetTask = tasks.find(t => t.firestoreId === selectedQuizSub.taskId || t.id === selectedQuizSub.taskId);
                const questions = targetTask?.questions || [];
                const studentAnswers = selectedQuizSub.answers || {};
                const taskTermLabel = normalizeTermLabel(targetTask?.term || targetTask?.quarter, targetTask?.dueDate || targetTask?.createdAt, academicCalendar);
                const hasUploadedFiles = questions.some(
                  (q) => q.type === "fileUpload" && normalizeFileUploadAnswer(studentAnswers[q.id]).files.length > 0
                );
                const expDate = getTermFileExpirationDate(academicCalendar, taskTermLabel);

                if (questions.length === 0) {
                  return (
                    <div className="py-8 text-center text-slate-400 text-xs italic">
                      Question details not available for this quiz.
                    </div>
                  );
                }

                let questionCounter = 1;

                return (
                  <>
                    {hasUploadedFiles && expDate && (
                      <div className="flex items-start space-x-2.5 p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
                        <Archive className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <span>
                          <strong>Storage Saver Reminder:</strong> Student-uploaded files for <strong>{taskTermLabel}</strong> auto-delete on{" "}
                          <strong>{formatShortDateUtc(expDate)}</strong>. Make sure your annotations, comments, and scores are saved!
                        </span>
                      </div>
                    )}

                    {questions.map((q, idx) => {
                  if (q.type === "section") {
                    return (
                      <div key={q.id || idx} className="p-5 rounded-2xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 space-y-2">
                        <div className="flex items-center space-x-2 text-indigo-700 dark:text-indigo-300 text-xs font-bold uppercase tracking-wider">
                          <FolderPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span>Section Header</span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 font-heading">{q.title || "Untitled Section"}</h3>
                        {q.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-300">{q.description}</p>
                        )}
                      </div>
                    );
                  }

                  if (q.type === "info") {
                    return (
                      <div key={q.id || idx} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 space-y-2">
                        {q.title ? (
                          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading">{q.title}</h3>
                        ) : (
                          <div className="flex items-center space-x-2 text-slate-400 text-xs font-bold uppercase tracking-wider">
                            <Type className="h-4 w-4 text-slate-500 shrink-0" />
                            <span>Reading Passage / Instructions</span>
                          </div>
                        )}
                        {q.content && q.content.includes("<") ? (
                          <div 
                            className="prose prose-sm prose-slate dark:prose-invert max-w-none text-slate-800 dark:text-slate-100 font-medium prose-a:text-blue-600 dark:prose-a:text-blue-400 prose-a:underline hover:prose-a:text-blue-700"
                            dangerouslySetInnerHTML={{ __html: q.content.replace(/&nbsp;/g, ' ').replace(/<a\s+(?:[^>]*?\s+)?href=/gi, '<a target="_blank" rel="noopener noreferrer" href=') }}
                          />
                        ) : (
                          <div className="prose prose-sm prose-slate dark:prose-invert max-w-none text-slate-800 dark:text-slate-100 font-medium">
                            {q.content}
                          </div>
                        )}
                      </div>
                    );
                  }

                  if (q.type === "image") {
                    const { containerClass, imgClass } = getImageBlockSizeClasses(q.imageSize);
                    return (
                      <div key={q.id || idx} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 space-y-3">
                        <div className="flex items-center space-x-2 text-slate-500 dark:text-slate-400 text-xs font-bold uppercase tracking-wider">
                          <ImageIcon className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span>Image / Diagram</span>
                        </div>
                        {q.imageUrl ? (
                          <div className={`${containerClass} flex justify-center`}>
                            <img
                              src={q.imageUrl}
                              alt={q.caption || q.imageName || "Diagram"}
                              className={`${imgClass} rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800`}
                            />
                          </div>
                        ) : (
                          <p className="text-xs italic text-slate-400">No image uploaded.</p>
                        )}
                        {q.caption && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 text-center whitespace-pre-line">
                            {q.caption}
                          </p>
                        )}
                      </div>
                    );
                  }

                  const currentNumber = questionCounter++;
                  const pts = Number(q.points) || 1;
                  const promptHtml = q.prompt || q.text || "";

                  return (
                    <div key={q.id || idx} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start space-x-2.5 flex-1 min-w-0">
                          <span className="flex items-center justify-center h-6 w-6 rounded-md bg-brand-50 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400 font-extrabold text-xs shrink-0 mt-0.5">
                            {currentNumber}
                          </span>
                          <div 
                            className="prose prose-sm prose-slate max-w-none dark:prose-invert text-slate-800 dark:text-slate-100 font-bold leading-snug break-words" 
                            dangerouslySetInnerHTML={{ __html: promptHtml || `Question ${currentNumber}` }} 
                          />
                        </div>
                        {!isNonGradedBlock(q) && (
                          <span className="text-[10px] font-bold text-slate-400 uppercase bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg shrink-0">
                            Max: {pts} pts
                          </span>
                        )}
                      </div>

                      {/* 1. Multiple Choice Comparison */}
                      {q.type === "multipleChoice" && (
                        <div className="space-y-3 pt-1">
                          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Multiple Choice Selection</span>
                              {(() => {
                                const currentScore = manualQuizObjScores[q.id] ?? 0;
                                const isFull = currentScore >= pts;
                                return isFull ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    ✓ Correct ({currentScore}/{pts} pts)
                                  </span>
                                ) : currentScore > 0 ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                    Partial Credit ({currentScore}/{pts} pts)
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                    ✕ Incorrect (0 pts)
                                  </span>
                                );
                              })()}
                            </div>
                            {(q.options || []).map((opt, optIdx) => {
                              const isStudentSelected = Number(studentAnswers[q.id]) === optIdx;
                              const isTeacherSelected = Number(q.correctOptionIndex) === optIdx;
                              return (
                                <div key={optIdx} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-900 text-xs">
                                  <div className="flex items-center space-x-2">
                                    <span className="font-bold text-slate-400">{String.fromCharCode(65 + optIdx)}.</span>
                                    <span className="text-slate-800 dark:text-slate-200">{opt}</span>
                                  </div>
                                  <div className="text-[10px] font-bold">
                                    {isTeacherSelected && <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 mr-1.5">Correct Option</span>}
                                    {isStudentSelected ? (
                                      <span className="text-brand-600 dark:text-brand-400 font-bold">Student Selected</span>
                                    ) : (
                                      <span className="text-slate-400">Not Selected</span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center space-x-1.5">
                              <span>Award Points (Max: {pts} pts):</span>
                              <span className="text-[10px] font-normal text-slate-400">(Auto-graded, editable)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={pts}
                              value={manualQuizObjScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                setManualQuizObjScores(prev => ({ ...prev, [q.id]: val }));
                              }}
                              className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                          </div>
                        </div>
                      )}

                      {/* 2. Checkboxes Comparison */}
                      {q.type === "checkboxes" && (
                        <div className="space-y-3 pt-1">
                          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Checkboxes Selection</span>
                              {(() => {
                                const currentScore = manualQuizObjScores[q.id] ?? 0;
                                const isFull = currentScore >= pts;
                                return isFull ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    ✓ Correct ({currentScore}/{pts} pts)
                                  </span>
                                ) : currentScore > 0 ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                    Partial Credit ({currentScore}/{pts} pts)
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                    ✕ Incorrect (0 pts)
                                  </span>
                                );
                              })()}
                            </div>
                            {(q.options || []).map((opt, optIdx) => {
                              const studentIndices = Array.isArray(studentAnswers[q.id]) ? studentAnswers[q.id] : [];
                              const isStudentSelected = studentIndices.includes(optIdx);
                              const isTeacherSelected = (q.correctOptionIndices || []).includes(optIdx);

                              return (
                                <div key={optIdx} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-900 text-xs">
                                  <div className="flex items-center space-x-2">
                                    <span className={`font-bold ${isStudentSelected ? "text-purple-600 dark:text-purple-400" : "text-slate-400"}`}>
                                      [{isStudentSelected ? "✓" : " "}]
                                    </span>
                                    <span className="text-slate-800 dark:text-slate-200">{opt}</span>
                                  </div>
                                  <div className="text-[10px] font-bold">
                                    {isTeacherSelected && <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 mr-1.5">Correct Option</span>}
                                    {isStudentSelected ? (
                                      <span className="text-purple-600 dark:text-purple-400 font-bold">Student Selected</span>
                                    ) : (
                                      <span className="text-slate-400">Not Selected</span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center space-x-1.5">
                              <span>Award Points (Max: {pts} pts):</span>
                              <span className="text-[10px] font-normal text-slate-400">(Auto-graded, editable)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={pts}
                              value={manualQuizObjScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                setManualQuizObjScores(prev => ({ ...prev, [q.id]: val }));
                              }}
                              className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                          </div>
                        </div>
                      )}

                      {/* 3. Identification Comparison */}
                      {q.type === "identification" && (
                        <div className="space-y-3 pt-1">
                          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Identification Answer Comparison</span>
                              {(() => {
                                const currentScore = manualQuizObjScores[q.id] ?? 0;
                                const isFull = currentScore >= pts;
                                return isFull ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    ✓ Correct ({currentScore}/{pts} pts)
                                  </span>
                                ) : currentScore > 0 ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                    Partial Credit ({currentScore}/{pts} pts)
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                    ✕ Incorrect (0 pts)
                                  </span>
                                );
                              })()}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40 space-y-0.5">
                                <span className="block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase">Correct Answer:</span>
                                <span className="font-bold text-slate-800 dark:text-slate-100">{q.correctAnswer || "—"}</span>
                              </div>
                              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-0.5">
                                <span className="block text-[10px] font-bold text-slate-400 uppercase">Student Answer:</span>
                                <span className="font-bold text-slate-800 dark:text-slate-100">{studentAnswers[q.id] || "No Answer"}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center space-x-1.5">
                              <span>Award Points (Max: {pts} pts):</span>
                              <span className="text-[10px] font-normal text-slate-400">(Auto-graded, editable)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={pts}
                              value={manualQuizObjScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                setManualQuizObjScores(prev => ({ ...prev, [q.id]: val }));
                              }}
                              className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                          </div>
                        </div>
                      )}

                      {/* 4. File / Photo / PDF / DOCX Upload + Teacher Annotation Canvas */}
                      {q.type === "fileUpload" && (() => {
                        const uploadVal = normalizeFileUploadAnswer(studentAnswers[q.id]);
                        const qAnnotationsMap = quizFileAnnotations[q.id] || {};
                        const taskTermLabel = normalizeTermLabel(targetTask?.term || targetTask?.quarter, targetTask?.dueDate || targetTask?.createdAt, academicCalendar);

                        return (
                          <div className="space-y-3 pt-1">
                            {uploadVal.files.length > 0 && (
                              <div className="space-y-3">
                                {uploadVal.files.map((fileMeta, fIdx) => {
                                  const fileKey = fileMeta.key || fileMeta.url || String(fIdx);
                                  if (isImageAttachment(fileMeta)) {
                                    return (
                                      <ImageAnnotationCanvas
                                        key={fileKey}
                                        mode="edit"
                                        imageUrl={fileMeta.url}
                                        fileName={fileMeta.name || `Image ${fIdx + 1}`}
                                        expiresAt={fileMeta.expiresAt}
                                        termLabel={taskTermLabel}
                                        annotations={qAnnotationsMap[fileKey] || qAnnotationsMap[fileMeta.url] || []}
                                        onChange={(nextAnns) => {
                                          setQuizFileAnnotations((prev) => ({
                                            ...prev,
                                            [q.id]: {
                                              ...(prev[q.id] || {}),
                                              [fileKey]: nextAnns
                                            }
                                          }));
                                        }}
                                      />
                                    );
                                  }

                                  const isPdf = isPdfAttachment(fileMeta);
                                  const isDocx = isDocxAttachment(fileMeta);
                                  const expired = isMediaExpired(fileMeta.expiresAt);

                                  return (
                                    <div key={fileKey} className="p-3.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center space-x-2 min-w-0">
                                          <FileText className="h-4 w-4 text-brand-500 shrink-0" />
                                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                            {fileMeta.name || (isPdf ? "Submission.pdf" : "Submission.docx")}
                                          </span>
                                          {fileMeta.size && (
                                            <span className="text-[10px] text-slate-400 shrink-0">({formatFileSize(fileMeta.size)})</span>
                                          )}
                                        </div>
                                        {expired ? (
                                          <span className="text-[11px] font-semibold text-slate-400 italic">Cleared after {taskTermLabel}</span>
                                        ) : (
                                          <a
                                            href={isDocx ? `${fileMeta.url}?download=1` : fileMeta.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center space-x-1 text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline shrink-0"
                                          >
                                            <span>{isDocx ? "Download .docx" : "Open PDF ↗"}</span>
                                          </a>
                                        )}
                                      </div>

                                      {isPdf && !expired && fileMeta.url && (
                                        <iframe
                                          src={fileMeta.url}
                                          title={fileMeta.name || "PDF Preview"}
                                          className="w-full h-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50"
                                        />
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {uploadVal.link.trim() && (
                              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Submitted Project Link / URL</span>
                                <a
                                  href={uploadVal.link.startsWith("http") ? uploadVal.link : `https://${uploadVal.link}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center space-x-1.5 text-brand-600 dark:text-brand-400 font-bold underline hover:text-brand-700 cursor-pointer"
                                >
                                  <Paperclip className="h-4 w-4 shrink-0 text-emerald-500" />
                                  <span>{uploadVal.link} ↗</span>
                                </a>
                              </div>
                            )}

                            {uploadVal.files.length === 0 && !uploadVal.link.trim() && (
                              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-400 italic">
                                No file or link submitted.
                              </div>
                            )}

                            <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1.5">
                              <label className="flex items-center space-x-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                <MessageSquare className="h-3.5 w-3.5 text-brand-500" />
                                <span>Teacher Comment on Uploaded Work (Optional)</span>
                              </label>
                              <RichTextInput
                                variant="compact"
                                minHeight={72}
                                value={quizFileComments[q.id] || ""}
                                onChange={(val) => setQuizFileComments((prev) => ({ ...prev, [q.id]: val }))}
                                placeholder="Write feedback on the student's uploaded photo, PDF, or DOCX..."
                              />
                            </div>

                            <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                Award Project / File Points (Max: {pts} pts):
                              </label>
                              <input
                                type="number"
                                min="0"
                                max={pts}
                                value={manualQuizSubjScores[q.id] ?? 0}
                                onChange={(e) => {
                                  const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                  setManualQuizSubjScores(prev => ({ ...prev, [q.id]: val }));
                                }}
                                className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {/* 5. Essay */}
                      {q.type === "essay" && (
                        <div className="space-y-3 pt-1">
                          <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                            "{studentAnswers[q.id] || "No response provided."}"
                          </div>

                          {q.rubric && (
                            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/60 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-300">
                              <span className="font-bold">Grading Rubric / Reference: </span>"{q.rubric}"
                            </div>
                          )}

                          <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                              Award Points (Max: {pts} pts):
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={pts}
                              value={manualQuizSubjScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                setManualQuizSubjScores(prev => ({ ...prev, [q.id]: val }));
                              }}
                              className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                          </div>
                        </div>
                      )}

                      {/* 6. Matching Activity Comparison */}
                      {q.type === "matching" && (() => {
                        const mRes = gradeMatchingQuestion(q, studentAnswers[q.id]);
                        const currentScore = manualQuizObjScores[q.id] ?? mRes.earnedPoints;
                        const isFull = currentScore >= pts;
                        return (
                          <div className="space-y-3 pt-1">
                            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                  Matching Activity Pairs ({mRes.correctCount}/{mRes.totalPairs} Correct)
                                </span>
                                {isFull ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    ✓ Correct ({currentScore}/{pts} pts)
                                  </span>
                                ) : currentScore > 0 ? (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                    Partial Credit ({currentScore}/{pts} pts)
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                    ✕ Incorrect (0 pts)
                                  </span>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                {mRes.breakdown.map((row) => (
                                  <div
                                    key={row.pairId}
                                    className={`flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border text-xs ${
                                      row.isCorrect
                                        ? "bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/50"
                                        : "bg-rose-50/60 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/50"
                                    }`}
                                  >
                                    <span className="font-bold text-slate-800 dark:text-slate-100">
                                      {row.pairNumber}. {row.leftLabel}
                                    </span>
                                    <span
                                      className={`font-bold ${
                                        row.isCorrect
                                          ? "text-emerald-700 dark:text-emerald-300"
                                          : "text-rose-700 dark:text-rose-300"
                                      }`}
                                    >
                                      → {row.selectedLabel} {row.isCorrect ? "✓" : `✕ (Expected: ${row.expectedLabel})`}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center space-x-1.5">
                                <span>Award Matching Points (Max: {pts} pts):</span>
                                <span className="text-[10px] font-normal text-slate-400">(Partial credit auto-graded, editable)</span>
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max={pts}
                                value={manualQuizObjScores[q.id] ?? mRes.earnedPoints}
                                onChange={(e) => {
                                  const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                  setManualQuizObjScores((prev) => ({ ...prev, [q.id]: val }));
                                }}
                                className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {/* 7. Vocabulary (Legacy) */}
                      {q.type === "vocabulary" && (
                        <div className="space-y-3 pt-1">
                          <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Submitted Definitions</span>
                            {(q.vocabularyPairs || []).map((pair) => {
                              const userAns = (studentAnswers[q.id] || {})[pair.id] || "—";
                              return (
                                <div key={pair.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2 rounded-lg bg-slate-50 dark:bg-slate-900">
                                  <span className="font-bold text-amber-700 dark:text-amber-400">{pair.word}:</span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">"{userAns}"</span>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                              Award Vocabulary Points (Max: {pts} pts):
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={pts}
                              value={manualQuizSubjScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = Math.min(pts, Math.max(0, Number(e.target.value) || 0));
                                setManualQuizSubjScores(prev => ({ ...prev, [q.id]: val }));
                              }}
                              className="w-20 text-xs font-extrabold text-center border border-slate-300 dark:border-slate-600 rounded-lg py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                  </>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-center justify-end space-x-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsGradingQuizModalOpen(false);
                  setSelectedQuizSub(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleFinalizeQuizGrade}
                disabled={isSavingQuizGrade}
                className="inline-flex items-center space-x-2 px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <CheckCircle className="h-4 w-4" />
                <span>{isSavingQuizGrade ? "Saving Grade..." : "Finalize & Save Grade"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Teacher Preview Student View */}
      {isPreviewTaskModalOpen && previewTaskData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6 animate-fade-in overflow-y-auto">
          <div className="relative w-full max-w-4xl max-h-[92vh] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-scale-up">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                  <Eye className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-heading">
                    Student View Preview
                  </h3>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Live simulation of the student quiz experience with multi-page sections & formatting
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsPreviewTaskModalOpen(false)}
                className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                title="Close Preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Scrollable Content */}
            <div className="p-4 sm:p-8 overflow-y-auto flex-1">
              <TaskStudentView
                task={previewTaskData}
                isPreview={true}
                studentAnswers={previewAnswers}
                academicCalendar={academicCalendar}
                taskTerm={taskQuarter}
                onAnswerChange={(qId, val) => {
                  setPreviewAnswers((prev) => ({
                    ...prev,
                    [qId]: val
                  }));
                }}
                onClosePreview={() => setIsPreviewTaskModalOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal: Enroll Existing Student into Classroom */}
      {isEnrollModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up">
            <button
              onClick={() => setIsEnrollModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                <UserPlus className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading">Enroll Student to {classInfo.name}</h3>
                <p className="text-xs text-slate-400">Select a student from the Global Master List to enroll in this classroom.</p>
              </div>
            </div>

            {enrollSuccessMessage ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="h-12 w-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-inner">
                  <CheckCircle className="h-7 w-7" />
                </div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">{enrollSuccessMessage}</h4>
                <p className="text-xs text-slate-400">Student is now active on your classroom roster.</p>
              </div>
            ) : (
              <form onSubmit={handleEnrollSubmit} className="space-y-4">
                {enrollError && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600 border border-red-100">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{enrollError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Search Global Student Master List</label>
                  <div className="relative mb-2">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filter by name, grade, student code..."
                      value={enrollSearchTerm}
                      onChange={(e) => setEnrollSearchTerm(e.target.value)}
                      className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>

                  <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1 border border-slate-200 dark:border-slate-700 rounded-xl p-2 bg-white dark:bg-slate-800">
                    {masterFilteredStudents.length > 0 ? (
                      masterFilteredStudents.map((s) => {
                        const classTag = `${user.id}_${classId}`;
                        const isEnrolled = Array.isArray(s.enrolledClasses) && s.enrolledClasses.includes(classTag);
                        const isSelected = selectedStudentId === (s.id || s.uid);

                        return (
                          <div
                            key={s.id || s.uid}
                            onClick={() => !isEnrolled && setSelectedStudentId(s.id || s.uid)}
                            className={`p-3 rounded-xl border flex items-center justify-between transition-all ${isEnrolled
                                ? "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/50 opacity-60 cursor-not-allowed"
                                : isSelected
                                  ? "bg-brand-50 dark:bg-brand-900/30 border-brand-300 dark:border-brand-700 cursor-pointer"
                                  : "bg-white dark:bg-slate-800/80 border-slate-100 dark:border-slate-700/50 hover:bg-slate-50 dark:hover:bg-slate-700/40 cursor-pointer"
                              }`}
                          >
                            <div>
                              <div className="font-bold text-xs text-slate-800 dark:text-slate-100">{formatStudentName(s)}</div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {s.gradeLevel || s.grade || "Grade"} • Code: {s.studentCode || "—"}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isEnrolled}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isEnrolled) {
                                  setSelectedStudentId(s.id || s.uid);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none ${isEnrolled
                                  ? "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700"
                                  : isSelected
                                    ? "bg-brand-600 text-white shadow-sm"
                                    : "bg-slate-900 dark:bg-brand-600 text-white hover:bg-brand-700"
                                }`}
                            >
                              {isEnrolled ? "Enrolled ✅" : "Enroll"}
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400">No matching students found in Master List.</div>
                    )}
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setIsEnrollModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isEnrolling || !selectedStudentId || (() => {
                      const sel = masterStudents.find(s => (s.id || s.uid) === selectedStudentId);
                      const classTag = `${user.id}_${classId}`;
                      return sel ? (Array.isArray(sel.enrolledClasses) && sel.enrolledClasses.includes(classTag)) : false;
                    })()}
                    className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none"
                  >
                    <span>
                      {isEnrolling ? "Enrolling..." : (() => {
                        const sel = masterStudents.find(s => (s.id || s.uid) === selectedStudentId);
                        const classTag = `${user.id}_${classId}`;
                        const isEnr = sel ? (Array.isArray(sel.enrolledClasses) && sel.enrolledClasses.includes(classTag)) : false;
                        return isEnr ? "Enrolled ✅" : "Enroll Student";
                      })()}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: Add Exam Modal */}
      {isAddExamModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 transition-all my-8">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 font-heading">
                  {editingExam ? "Edit Exam Settings" : "Add Exam"}
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  {editingExam ? "Update category, term, E-Class slot, or max score." : "Select category to auto-generate the exam and input scores."}
                </p>
              </div>
              <button
                onClick={() => setIsAddExamModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Category Selector */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  Exam Category *
                </label>
                <select
                  value={examCategory}
                  onChange={(e) => {
                    const newCat = e.target.value;
                    setExamCategory(newCat);
                    setExamQuarter(getDefaultTermForExamCategory(newCat));
                  }}
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                >
                  {TRIMESTER_EXAM_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  {examCategory && !TRIMESTER_EXAM_CATEGORIES.includes(examCategory) && (
                    <option value={examCategory}>{examCategory} (Legacy)</option>
                  )}
                </select>
              </div>

              {/* Auto-Generated Title Live Preview Card */}
              <div className="bg-brand-50/50 dark:bg-brand-950/30 p-4 rounded-2xl border border-brand-100 dark:border-brand-800/60 space-y-1">
                <span className="text-[10px] font-bold text-brand-600 dark:text-brand-400 uppercase tracking-wider block">
                  Auto-Generated Title
                </span>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white font-heading">
                  {examTitleCustom.trim() || getAutoExamTitle(examCategory)}
                </div>
                <p className="text-[10.5px] text-slate-400 dark:text-slate-500">
                  Automatically mapped to <strong className="text-slate-600 dark:text-slate-300">{classInfo.grade || "Grade"}</strong> • <strong className="text-slate-600 dark:text-slate-300">{classInfo.subject || classInfo.name || "Subject"}</strong> for institutional records.
                </p>
              </div>

              {/* Term, Max Score & E-Class Record Slot */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Term *
                  </label>
                  <select
                    value={examQuarter}
                    onChange={(e) => setExamQuarter(e.target.value)}
                    className="w-full text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  >
                    {TRIMESTER_TERM_LABELS.map((lbl) => (
                      <option key={lbl} value={lbl}>
                        {lbl}{lbl === activeTermLabel ? " (Current)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Max Score (Points) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={examMaxScore}
                    onChange={(e) => setExamMaxScore(e.target.value)}
                    placeholder="50"
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  E-Class Record Slot (DepEd ST-TE)
                </label>
                <select
                  value={examEcrSlot}
                  onChange={(e) => setExamEcrSlot(e.target.value)}
                  className="w-full text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                >
                  <option value="auto">Auto-detect from Exam Category</option>
                  <option value="st1">ST1 — Summative Test 1 (30% of ST-TE)</option>
                  <option value="st2">ST2 — Summative Test 2 (30% of ST-TE)</option>
                  <option value="te">TE — Term Examination (40% of ST-TE)</option>
                </select>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end space-x-3 border-t border-slate-100 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => setIsAddExamModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveExam(true)}
                disabled={isSavingExam}
                className="inline-flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50 hover:scale-[1.02] active:scale-[0.98]"
              >
                <CheckCircle className="h-4 w-4" />
                <span>{isSavingExam ? "Saving..." : editingExam ? "Update Exam" : "Add & Input Scores"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Rapid 'Input Scores' Spreadsheet Modal */}
      {isInputScoresModalOpen && selectedExamForScores && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-4xl w-full p-6 shadow-2xl space-y-5 transition-all my-8 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 shrink-0">
              <div>
                <div className="flex items-center space-x-2">
                  <FileSpreadsheet className="h-5 w-5 text-brand-600 dark:text-brand-400" />
                  <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 font-heading">
                    Rapid Score Entry — {selectedExamForScores.title}
                  </h3>
                </div>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                  Enter student Multiple Choice and Vocabs/Essay scores out of <strong className="text-brand-600 dark:text-brand-400 font-mono">{selectedExamForScores.maxScore || 100} pts</strong>. Scores save directly into E-Class Record.
                </p>
              </div>
              <button
                onClick={() => setIsInputScoresModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Roster Search Filter */}
            <div className="flex items-center justify-between shrink-0 gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={scoresSearchQuery}
                  onChange={(e) => setScoresSearchQuery(e.target.value)}
                  placeholder="Filter student by name..."
                  className="w-full pl-9 pr-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                />
              </div>

              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                Total Enrolled: <strong className="text-slate-800 dark:text-slate-200">{classStudents.length} Students</strong>
              </div>
            </div>

            {/* Spreadsheet Table Body */}
            <div className="overflow-y-auto border border-slate-100 dark:border-slate-800 rounded-2xl flex-1">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider z-10">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-3 py-3 text-center">Multiple Choice Score</th>
                    <th className="px-3 py-3 text-center">Vocabs/Essay Score</th>
                    <th className="px-4 py-3 text-center">Total (Max: {selectedExamForScores.maxScore || 100})</th>
                    <th className="px-3 py-3 text-center">Percentage</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200">
                  {classStudents
                    .filter(st => {
                      if (!scoresSearchQuery.trim()) return true;
                      const sName = formatStudentName(st).toLowerCase();
                      return sName.includes(scoresSearchQuery.toLowerCase());
                    })
                    .map((st, sIdx) => {
                      const stId = st.uid || st.id;
                      const subsForThisExam = examSubmissions.filter(sub => sub.examId === (selectedExamForScores.firestoreId || selectedExamForScores.id));
                      const studentSub = subsForThisExam.find(s => s.studentId === stId);
                      const isRead = studentSub && (
                        (studentSub.status || "").toLowerCase() === "acknowledged" ||
                        (studentSub.status || "").toLowerCase() === "turned_in" ||
                        studentSub.status === "graded" ||
                        !!studentSub.acknowledgedAt ||
                        !!studentSub.readAt
                      );
                      const rawObj = objScoreInputs[stId] ?? "";
                      const rawSubj = subjScoreInputs[stId] ?? "";
                      const hasObj = rawObj !== "" && rawObj !== null && rawObj !== undefined;
                      const hasSubj = rawSubj !== "" && rawSubj !== null && rawSubj !== undefined;
                      const hasAny = hasObj || hasSubj;

                      const objNum = hasObj ? (Number(rawObj) || 0) : 0;
                      const subjNum = hasSubj ? (Number(rawSubj) || 0) : 0;
                      const totalEarned = objNum + subjNum;

                      const maxSc = Number(selectedExamForScores.maxScore || 100);
                      const isExceeded = hasAny && totalEarned > maxSc;
                      const pct = hasAny && !isExceeded ? Math.min(100, Math.round((totalEarned / maxSc) * 100)) : null;

                      return (
                        <tr key={stId} className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors ${isExceeded ? "bg-red-50/30 dark:bg-red-950/20" : ""}`}>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-400 font-bold">
                            {sIdx + 1}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-800 dark:text-slate-100">
                            {formatStudentName(st)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              min="0"
                              max={maxSc}
                              value={rawObj}
                              onChange={(e) => {
                                const val = e.target.value;
                                setObjScoreInputs(prev => ({ ...prev, [stId]: val }));
                              }}
                              placeholder="0"
                              className={`w-20 text-center text-xs font-bold font-mono border rounded-xl py-1.5 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all ${
                                isExceeded 
                                  ? "border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-900/30" 
                                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                              }`}
                            />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              min="0"
                              max={maxSc}
                              value={rawSubj}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSubjScoreInputs(prev => ({ ...prev, [stId]: val }));
                              }}
                              placeholder="0"
                              className={`w-20 text-center text-xs font-bold font-mono border rounded-xl py-1.5 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all ${
                                isExceeded 
                                  ? "border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-900/30" 
                                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                              }`}
                            />
                          </td>
                          <td className="px-4 py-3 text-center font-mono">
                            <div className="flex flex-col items-center justify-center">
                              <span className={`text-xs font-extrabold ${
                                isExceeded 
                                  ? "text-red-600 dark:text-red-400" 
                                  : hasAny 
                                    ? "text-emerald-600 dark:text-emerald-400" 
                                    : "text-slate-400 dark:text-slate-500"
                              }`}>
                                {hasAny ? totalEarned : 0} / {maxSc} pts
                              </span>
                              {isExceeded && (
                                <span className="text-[9px] font-bold text-red-500 uppercase tracking-tight">
                                  Exceeds Max!
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center font-mono font-semibold">
                            {isExceeded ? (
                              <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                Invalid
                              </span>
                            ) : pct !== null ? (
                              <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                pct >= 75 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" :
                                pct >= 50 ? "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" :
                                "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                              }`}>
                                {pct}%
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {hasAny ? (
                              <div className="flex items-center justify-end space-x-2">
                                <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle className="h-3 w-3" />
                                  <span>Graded</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setObjScoreInputs(prev => ({ ...prev, [stId]: "" }));
                                    setSubjScoreInputs(prev => ({ ...prev, [stId]: "" }));
                                  }}
                                  title="Unsubmit / Clear Score"
                                  className="text-[10px] font-bold text-slate-400 hover:text-red-500 underline cursor-pointer"
                                >
                                  Unsubmit
                                </button>
                              </div>
                            ) : isRead ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-50 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                <Eye className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                                <span>Read Scope</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-slate-400">
                                Unread
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-4 shrink-0">
              <div className="text-xs font-semibold text-slate-500 dark:border-slate-400">
                <span className="font-bold text-brand-600 dark:text-brand-400">
                  {classStudents.filter(st => {
                    const id = st.uid || st.id;
                    const o = objScoreInputs[id];
                    const s = subjScoreInputs[id];
                    return (o !== "" && o !== null && o !== undefined) || (s !== "" && s !== null && s !== undefined);
                  }).length}
                </span>{" "}
                of {classStudents.length} Students Graded
              </div>

              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={() => setIsInputScoresModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAllScores}
                  disabled={isSavingScores}
                  className="inline-flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle className="h-4 w-4" />
                  <span>{isSavingScores ? "Saving Scores..." : "Save All Scores"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Quick Record Manual Score Activity Modal */}
      {isQuickScoreTaskModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 transition-all my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 font-heading">
                  {editingManualTask ? "Edit Activity / Score Entry" : "Record Activity / Task Score"}
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  Log classroom quizzes, seatwork, or performance tasks straight into E-Class Record.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsQuickScoreTaskModalOpen(false);
                  setEditingManualTask(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  Activity / Quiz / Performance Task Title *
                </label>
                <input
                  type="text"
                  value={quickTaskTitle}
                  onChange={(e) => setQuickTaskTitle(e.target.value)}
                  placeholder="e.g., Quiz #2 — Algebraic Expressions"
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    E-Class Category *
                  </label>
                  <select
                    value={quickTaskCategory}
                    onChange={(e) => setQuickTaskCategory(e.target.value)}
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  >
                    <option value="Written Task">Written Task (WW)</option>
                    <option value="Performance Task">Performance Task (PT)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Term *
                  </label>
                  <select
                    value={quickTaskQuarter}
                    onChange={(e) => setQuickTaskQuarter(e.target.value)}
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  >
                    {TRIMESTER_TERM_LABELS.map((lbl) => (
                      <option key={lbl} value={lbl}>
                        {lbl}{lbl === activeTermLabel ? " (Current)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Max Score (Points) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={quickTaskMaxScore}
                    onChange={(e) => setQuickTaskMaxScore(e.target.value)}
                    placeholder="20"
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Activity Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={quickTaskDate}
                    onChange={(e) => setQuickTaskDate(e.target.value)}
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  Notes / Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={quickTaskDescription}
                  onChange={(e) => setQuickTaskDescription(e.target.value)}
                  placeholder="Optional details about this activity or grading criteria..."
                  className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors placeholder:text-slate-400"
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 border-t border-slate-100 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  setIsQuickScoreTaskModalOpen(false);
                  setEditingManualTask(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveQuickScoreTask(true)}
                disabled={isSavingQuickTask}
                className="inline-flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50 hover:scale-[1.02] active:scale-[0.98]"
              >
                <CheckCircle className="h-4 w-4" />
                <span>{isSavingQuickTask ? "Saving..." : editingManualTask ? "Update Activity" : "Save & Input Scores"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Rapid Task 'Input Scores' Spreadsheet Modal */}
      {isTaskInputScoresModalOpen && selectedTaskForScores && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-4xl w-full p-6 shadow-2xl space-y-5 transition-all my-8 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 shrink-0">
              <div>
                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 font-heading">
                    Rapid Score Entry — {selectedTaskForScores.title}
                  </h3>
                  <span className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                    selectedTaskForScores.category === "Performance Task"
                      ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-100 dark:border-purple-800"
                      : "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-100 dark:border-blue-800"
                  }`}>
                    {selectedTaskForScores.category || "Written Task"}
                  </span>
                  <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {normalizeTermLabel(selectedTaskForScores.term || selectedTaskForScores.quarter, selectedTaskForScores.dueDate || selectedTaskForScores.createdAt, academicCalendar)}
                  </span>
                </div>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                  Enter student scores out of <strong className="text-emerald-600 dark:text-emerald-400 font-mono">{selectedTaskForScores.maxScore || selectedTaskForScores.totalPoints || 50} pts</strong>. Scores save directly into E-Class Record.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTaskInputScoresModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Search Filter & Quick Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between shrink-0 gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={taskScoresSearchQuery}
                  onChange={(e) => setTaskScoresSearchQuery(e.target.value)}
                  placeholder="Filter student by name..."
                  className="w-full pl-9 pr-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                />
              </div>

              <div className="flex items-center space-x-3 shrink-0">
                <button
                  type="button"
                  onClick={handleSetPerfectForAllTaskScores}
                  className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Set Perfect for All</span>
                </button>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Total Enrolled: <strong className="text-slate-800 dark:text-slate-200">{classStudents.length} Students</strong>
                </div>
              </div>
            </div>

            {/* Spreadsheet Table Body */}
            <div className="overflow-y-auto border border-slate-100 dark:border-slate-800 rounded-2xl flex-1">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider z-10">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-3 py-3 text-center">Score (Max: {selectedTaskForScores.maxScore || selectedTaskForScores.totalPoints || 50})</th>
                    <th className="px-3 py-3 text-center">Percentage</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200">
                  {(() => {
                    const filteredStudents = classStudents.filter((st) => {
                      if (!taskScoresSearchQuery.trim()) return true;
                      return formatStudentName(st).toLowerCase().includes(taskScoresSearchQuery.toLowerCase());
                    });
                    const taskDocId = selectedTaskForScores.firestoreId || selectedTaskForScores.id;
                    const subsForThisTask = (taskSubmissions || []).filter(
                      (sub) => sub.taskId === taskDocId || sub.taskId === selectedTaskForScores.id
                    );
                    const maxSc = Number(selectedTaskForScores.maxScore || selectedTaskForScores.totalPoints || 50);

                    return filteredStudents.map((st, sIdx) => {
                      const stId = st.uid || st.id;
                      const studentSub = subsForThisTask.find(
                        (s) => s.studentId === stId || s.studentId === st.id || s.studentId === st.uid
                      );
                      const isPendingOnline = studentSub && studentSub.status !== "graded";
                      const rawScore = taskScoreInputs[stId] ?? "";
                      const hasScore = rawScore !== "" && rawScore !== null && rawScore !== undefined;
                      const numericScore = hasScore ? Number(rawScore) : 0;
                      const isInvalid = hasScore && (Number.isNaN(numericScore) || numericScore < 0 || numericScore > maxSc);
                      const pct = hasScore && !isInvalid ? Math.min(100, Math.round((numericScore / maxSc) * 100)) : null;

                      return (
                        <tr key={stId} className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors ${isInvalid ? "bg-red-50/30 dark:bg-red-950/20" : ""}`}>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-400 font-bold">
                            {sIdx + 1}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-800 dark:text-slate-100">
                            {formatStudentName(st)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="inline-flex items-center space-x-1.5">
                              <input
                                type="number"
                                min="0"
                                max={maxSc}
                                step="any"
                                data-task-score-idx={sIdx}
                                value={rawScore}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setTaskScoreInputs((prev) => ({ ...prev, [stId]: val }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    const nextInput = document.querySelector(`input[data-task-score-idx="${sIdx + 1}"]`);
                                    if (nextInput) {
                                      nextInput.focus();
                                      nextInput.select();
                                    }
                                  }
                                }}
                                placeholder="—"
                                className={`w-24 text-center text-xs font-bold font-mono border rounded-xl py-1.5 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all ${
                                  isInvalid
                                    ? "border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-900/30"
                                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                                }`}
                              />
                              <span className="text-[11px] font-mono text-slate-400">/ {maxSc}</span>
                            </div>
                            {isInvalid && (
                              <div className="text-[9px] font-bold text-red-500 uppercase tracking-tight mt-0.5">
                                Exceeds 0–{maxSc}!
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center font-mono font-semibold">
                            {isInvalid ? (
                              <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                Invalid
                              </span>
                            ) : pct !== null ? (
                              <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                pct >= 75 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" :
                                pct >= 50 ? "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" :
                                "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                              }`}>
                                {pct}%
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {hasScore ? (
                              <div className="flex items-center justify-end space-x-2">
                                <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle className="h-3 w-3" />
                                  <span>Graded</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setTaskScoreInputs((prev) => ({ ...prev, [stId]: "" }))}
                                  title="Clear Score"
                                  className="text-[10px] font-bold text-slate-400 hover:text-red-500 underline cursor-pointer"
                                >
                                  Clear
                                </button>
                              </div>
                            ) : isPendingOnline ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                <Clock className="h-3 w-3" />
                                <span>Pending Review</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-slate-400">
                                Not Graded
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-4 shrink-0">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {classStudents.filter((st) => {
                    const id = st.uid || st.id;
                    const val = taskScoreInputs[id];
                    return val !== "" && val !== null && val !== undefined;
                  }).length}
                </span>{" "}
                of {classStudents.length} Students Graded
              </div>

              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={() => setIsTaskInputScoresModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAllTaskScores}
                  disabled={isSavingTaskScores}
                  className="inline-flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle className="h-4 w-4" />
                  <span>{isSavingTaskScores ? "Saving Scores..." : "Save All Scores"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Google Forms Style Rich-Text Link Modal */}
      {linkModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-4 transition-all">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                  <ExternalLink className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading">
                    {linkModal.isEditing ? "Edit Link" : "Insert Link"}
                  </h3>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Add a web link to this reading passage or instructions
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLinkModal(prev => ({ ...prev, isOpen: false }))}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLink} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">
                  Text to display
                </label>
                <input
                  type="text"
                  value={linkModal.text}
                  onChange={(e) => setLinkModal(prev => ({ ...prev, text: e.target.value }))}
                  placeholder="e.g., Click here to read full article"
                  className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">
                  Link URL *
                </label>
                <input
                  ref={linkUrlInputRef}
                  type="text"
                  value={linkModal.url}
                  onChange={(e) => setLinkModal(prev => ({ ...prev, url: e.target.value }))}
                  placeholder="https://example.com"
                  required
                  className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                {linkModal.isEditing ? (
                  <button
                    type="button"
                    onClick={handleRemoveLink}
                    className="text-xs font-bold text-red-500 hover:text-red-700 hover:underline cursor-pointer"
                  >
                    Remove Link
                  </button>
                ) : <div />}

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setLinkModal(prev => ({ ...prev, isOpen: false }))}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center space-x-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Apply</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Exam / Quiz Draft Parser (.docx / Text -> Quiz JSON) */}
      <ExamDraftImportModal
        isOpen={isDraftImportModalOpen}
        onClose={() => setIsDraftImportModalOpen(false)}
        existingQuestionCount={taskQuestions.length}
        defaultTitle={draftImportMode === "builder" ? taskTitle : ""}
        allowImportToBuilder={draftImportMode === "builder"}
        onImportToBuilder={handleImportParsedDraft}
        onExportToGoogleForms={(parsedTaskData) => {
          setIsDraftImportModalOpen(false);
          setGoogleFormsExportData(parsedTaskData);
        }}
      />

      {/* Modal: Google Forms Apps Script Exporter (Option 2) */}
      <GoogleFormsExportModal
        isOpen={Boolean(googleFormsExportData)}
        onClose={() => setGoogleFormsExportData(null)}
        taskData={googleFormsExportData}
      />
    </div>
  );
}
