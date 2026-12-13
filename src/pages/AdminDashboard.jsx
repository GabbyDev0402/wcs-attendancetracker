import React, { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { auth, db, provisionUserSecondary, generateStudentAccount } from "../firebase/config";
import { collection, query, where, getDocs, doc, updateDoc, deleteDoc, arrayUnion, arrayRemove } from "firebase/firestore";
import { sendPasswordResetEmail } from "firebase/auth";
import { useAuth } from "../context/AuthContext";
import { toast, confirmDialog } from "../context/FeedbackContext";
import {
  isGameClassAccessSyncEnabled,
  reconcileAllTeachers,
  reconcileGameClassAccess,
} from "../features/gameMaker/services/gameClassAccessService";
import AdminLessonPlansTab from "../components/AdminLessonPlansTab";
import AdminAttendanceReportsTab from "../components/AdminAttendanceReportsTab";
import AdminOverviewTab from "../components/AdminOverviewTab";
import AdminTooltip from "../components/AdminTooltip";
import { formatStudentName, formatDisplayName, formatScheduleString, getStudentInitials } from "../utils/helpers";
import { cachedQuery, invalidateCache } from "../utils/firestoreCache";
import {
  ADMIN_ACADEMIC_CACHE_KEY,
  ADMIN_COMPLIANCE_CACHE_KEY,
  ADMIN_PENDING_COUNTS_CACHE_KEY,
  ADMIN_CACHE_TTL_MS,
  computeAdminStatsFromLists,
  saveAdminStats,
  loadAdminTeachers,
  loadAdminStudents,
  recomputeAndSaveAdminStats,
  loadAdminOverviewMetrics,
  loadAdminPendingCounts,
  invalidateTeachersCache,
  invalidateStudentsCache,
  invalidateAdminStatsCache
} from "../utils/adminStatsService";
import {
  DEFAULT_ACADEMIC_CALENDAR,
  TRIMESTER_TERM_LABELS,
  TRIMESTER_EXAM_CATEGORIES,
  doesExamCategoryMatchFilter,
  doesTermMatchFilter,
  getActiveTermLabel,
  getTodayManilaYmd,
  getDefaultExamCategoryForTerm,
  normalizeTermLabel,
  resolveExamTermLabel,
  getExamCategoriesForTerm
} from "../utils/academicCalendar";
import { aggregateStudentExamScores } from "../utils/adminReportUtils";
import {
  loadAcademicCalendar,
  saveAcademicCalendar
} from "../utils/academicCalendarService";
import {
  isMediaWorkerConfigured,
  fetchR2StorageSummary,
  triggerR2Cleanup
} from "../utils/mediaUploadService";
import { formatFileSize } from "../utils/mediaUtils";
import { 
  Users, 
  BookOpen, 
  Plus, 
  Trash2, 
  Mail, 
  Lock, 
  UserPlus, 
  X, 
  CheckCircle,
  GraduationCap,
  Pencil,
  Key,
  Sparkles,
  AlertCircle,
  Search,
  UserCheck,
  Building2,
  Clock,
  Calendar,
  Hash,
  ShieldCheck,
  ShieldAlert,
  Printer,
  Download,
  Table,
  ListFilter,
  RefreshCw,
  ClipboardCopy,
  CheckCheck,
  FileWarning,
  Send,
  Eye,
  EyeOff,
  Layers,
  AlertTriangle,
  FileSpreadsheet,
  BarChart3,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Check
} from "lucide-react";

// Categorized options for Grade levels (Standard & ESL)
const GRADE_CATEGORIES = [
  {
    label: "Elementary (Grades 1-5)",
    options: ["Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5"]
  },
  {
    label: "Middle School (Grades 6-8)",
    options: ["Grade 6", "Grade 7", "Grade 8"]
  },
  {
    label: "High School (Grades 9-10)",
    options: ["Grade 9", "Grade 10"]
  },
  {
    label: "Senior High (Grades 11-12)",
    options: ["Grade 11", "Grade 12"]
  },
  {
    label: "ESL Elementary",
    options: ["E1", "E2", "E3", "E4", "E5"]
  },
  {
    label: "ESL Middle School",
    options: ["M1", "M2", "M3", "M4", "M5"]
  },
  {
    label: "ESL High School",
    options: ["H1", "H2", "H3", "H4", "H5"]
  }
];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

const createDefaultAssignment = () => ({
  grade: "Grade 1",
  gradeLevel: "Grade 1",
  subject: "",
  startTime: "09:00",
  endTime: "10:00",
  daysOfWeek: ["Monday", "Wednesday", "Friday"]
});

// Canonical School Curriculum Subjects & Aliases
const CANONICAL_SUBJECTS = [
  {
    name: "English",
    order: 1,
    keywords: ["english", "language arts", "writing", "communication arts", "laos english"]
  },
  {
    name: "Social Science",
    order: 2,
    keywords: ["social science", "social studies", "social", "history", "araling panlipunan", "ap", "geography", "civics", "economics", "diss", "diass", "philippine history", "world history", "asian studies", "kasaysayan", "philippine politics", "ucsp"]
  },
  {
    name: "Science",
    order: 3,
    keywords: ["science", "biology", "physics", "chemistry", "earth science", "general science", "astronomy", "integrated science", "physical science", "earth and life science"]
  },
  {
    name: "Math",
    order: 4,
    keywords: ["math", "mathematics", "algebra", "calculus", "geometry", "statistics", "trigonometry", "numeracy", "lifepac math", "general math", "basic calculus", "pre-calculus"]
  },
  {
    name: "Reading",
    order: 5,
    keywords: ["reading", "reading comprehension", "comprehension", "esl reading"]
  },
  {
    name: "Grammar",
    order: 6,
    keywords: ["grammar", "english grammar", "structure", "esl grammar"]
  },
  {
    name: "Speaking",
    order: 7,
    keywords: ["speaking", "oral communication", "oral", "speech", "pronunciation", "esl speaking"]
  },
  {
    name: "Vocabulary",
    order: 8,
    keywords: ["vocabulary", "vocab", "word bank", "word study", "esl vocabulary"]
  },
  {
    name: "Values",
    order: 9,
    keywords: ["values", "values education", "esp", "edukasyon sa pagpapakatao", "character", "ethics", "moral", "good manners", "christian living", "clve", "homeroom"]
  },
  {
    name: "MAPEH",
    order: 10,
    keywords: ["mapeh", "music", "arts", "aces in mapeh", "music and arts"]
  },
  {
    name: "Physical Education",
    order: 11,
    keywords: ["physical education", "pe", "p.e.", "p.e", "hope", "health-optimizing physical education", "health optimizing physical education", "hope 1", "hope 2", "hope 3", "hope 4", "pe 1", "pe 3", "pe and health", "pe & health", "physical education and health 1", "physical education and health 3", "phys ed"]
  },
  {
    name: "Literature",
    order: 12,
    keywords: ["literature", "philippine literature", "world literature", "lit", "contemporary arts", "panitikan", "creative writing", "21st century literature", "21st century", "philippine politics and governance", "philippine politics", "politics and governance", "politics", "ppg"]
  },
  {
    name: "TLE",
    order: 13,
    keywords: ["tle", "technology and livelihood education", "livelihood", "ict", "home economics", "agri-fishery", "industrial arts", "computer", "epp", "empowerment technologies", "empowerment technology", "empotech", "media and information literacy", "media & information literacy", "mil"]
  }
];

// Standard Curriculum 4 Core Pillars (Core & Added)
const STANDARD_PILLARS = [
  { core: 'English', added: 'Literature' },
  { core: 'Social Science', added: 'Values' },
  { core: 'Science', added: 'TLE' },
  { core: 'Math', added: 'MAPEH' }
];

// Senior High School (Grades 11 & 12) Specific Added Subject Nomenclature
const SHS_ADDED_SUBJECT_MAPPINGS = {
  "Grade 11": {
    "MAPEH": "Physical Education and Health",
    "Values": "Discipline Ideas in Social Sciences",
    "TLE": "Empowerment Technologies",
    "Literature": "Philippine Politics and Governance"
  },
  "Grade 12": {
    "MAPEH": "Physical Education & Health",
    "Values": "Disciplines & Ideas in the Applied Social Science",
    "TLE": "Media and Information Literacy",
    "Literature": "21st Century Literacy from the Philippines & the World"
  }
};

const STANDARD_CORE_SUBJECTS = [
  {
    key: "English",
    label: "ENGLISH",
    headerBg: "bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800",
    subHeaderBg: "bg-[#eff6ff] text-[#1e40af] dark:bg-blue-950/40 dark:text-blue-300",
    cellBg: "bg-[#eff6ff]/40 dark:bg-blue-950/20",
    printColor: "#dbeafe",
    printText: "#1e3a8a"
  },
  {
    key: "Social Science",
    label: "SOCIAL SCIENCE",
    headerBg: "bg-[#fef9c3] text-[#713f12] border-[#fde047] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    subHeaderBg: "bg-[#fefce8] text-[#854d0e] dark:bg-amber-950/40 dark:text-amber-300",
    cellBg: "bg-[#fefce8]/40 dark:bg-amber-950/20",
    printColor: "#fef9c3",
    printText: "#713f12"
  },
  {
    key: "Science",
    label: "SCIENCE",
    headerBg: "bg-[#f3e8ff] text-[#581c87] border-[#e9d5ff] dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800",
    subHeaderBg: "bg-[#faf5ff] text-[#6b21a8] dark:bg-purple-950/40 dark:text-purple-300",
    cellBg: "bg-[#faf5ff]/40 dark:bg-purple-950/20",
    printColor: "#f3e8ff",
    printText: "#581c87"
  },
  {
    key: "Math",
    label: "MATH",
    headerBg: "bg-[#dcfce7] text-[#14532d] border-[#bbf7d0] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    subHeaderBg: "bg-[#f0fdf4] text-[#15803d] dark:bg-emerald-950/40 dark:text-emerald-300",
    cellBg: "bg-[#f0fdf4]/40 dark:bg-emerald-950/20",
    printColor: "#dcfce7",
    printText: "#14532d"
  }
];

const STANDARD_ADDED_SUBJECTS = [
  {
    key: "Literature",
    label: "LITERATURE",
    headerBg: "bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800",
    subHeaderBg: "bg-[#eff6ff] text-[#1e40af] dark:bg-blue-950/40 dark:text-blue-300",
    cellBg: "bg-[#eff6ff]/40 dark:bg-blue-950/20",
    printColor: "#dbeafe",
    printText: "#1e3a8a"
  },
  {
    key: "Values",
    label: "VALUES",
    headerBg: "bg-[#fef9c3] text-[#713f12] border-[#fde047] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    subHeaderBg: "bg-[#fefce8] text-[#854d0e] dark:bg-amber-950/40 dark:text-amber-300",
    cellBg: "bg-[#fefce8]/40 dark:bg-amber-950/20",
    printColor: "#fef9c3",
    printText: "#713f12"
  },
  {
    key: "TLE",
    label: "TLE",
    headerBg: "bg-[#f3e8ff] text-[#581c87] border-[#e9d5ff] dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800",
    subHeaderBg: "bg-[#faf5ff] text-[#6b21a8] dark:bg-purple-950/40 dark:text-purple-300",
    cellBg: "bg-[#faf5ff]/40 dark:bg-purple-950/20",
    printColor: "#f3e8ff",
    printText: "#581c87"
  },
  {
    key: "MAPEH",
    label: "MAPEH",
    headerBg: "bg-[#dcfce7] text-[#14532d] border-[#bbf7d0] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    subHeaderBg: "bg-[#f0fdf4] text-[#15803d] dark:bg-emerald-950/40 dark:text-emerald-300",
    cellBg: "bg-[#f0fdf4]/40 dark:bg-emerald-950/20",
    printColor: "#dcfce7",
    printText: "#14532d"
  }
];

const getEffectiveAddedSubject = (gradeLevel, pillarOrKey) => {
  const addedKey = typeof pillarOrKey === "string" ? pillarOrKey : pillarOrKey?.added;
  const gStr = (gradeLevel || "").toString();
  if (gStr.includes("11") && SHS_ADDED_SUBJECT_MAPPINGS["Grade 11"]?.[addedKey]) {
    return SHS_ADDED_SUBJECT_MAPPINGS["Grade 11"][addedKey];
  }
  if (gStr.includes("12") && SHS_ADDED_SUBJECT_MAPPINGS["Grade 12"]?.[addedKey]) {
    return SHS_ADDED_SUBJECT_MAPPINGS["Grade 12"][addedKey];
  }
  return addedKey || "Added";
};

const getPillarHeaderAddedLabel = (pillarOrKey, reportFilterGrade) => {
  const addedKey = typeof pillarOrKey === "string" ? pillarOrKey : pillarOrKey?.added;
  const fGrade = (reportFilterGrade || "").toString();
  if (fGrade.includes("11") && SHS_ADDED_SUBJECT_MAPPINGS["Grade 11"]?.[addedKey]) {
    return SHS_ADDED_SUBJECT_MAPPINGS["Grade 11"][addedKey];
  }
  if (fGrade.includes("12") && SHS_ADDED_SUBJECT_MAPPINGS["Grade 12"]?.[addedKey]) {
    return SHS_ADDED_SUBJECT_MAPPINGS["Grade 12"][addedKey];
  }
  if (fGrade === "All") {
    if (addedKey === "MAPEH") return "MAPEH / PE & Health";
    if (addedKey === "TLE") return "TLE / EmpTech / MIL";
    if (addedKey === "Literature") return "Literature / PPG / 21st Cent";
    if (addedKey === "Values") return "Values / DISS / DIASS";
  }
  return addedKey || "Added";
};

// ESL Program 4 Core Pillars (Core & Added)
const ESL_PILLARS = [
  { core: 'Reading', added: 'Values' },
  { core: 'Grammar', added: 'MAPEH' },
  { core: 'Speaking', added: 'Literature' },
  { core: 'Vocabulary', added: 'TLE' }
];

const ESL_CORE_SUBJECTS = [
  {
    key: "Reading",
    label: "READING",
    headerBg: "bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800",
    subHeaderBg: "bg-[#eff6ff] text-[#1e40af] dark:bg-blue-950/40 dark:text-blue-300",
    cellBg: "bg-[#eff6ff]/40 dark:bg-blue-950/20",
    printColor: "#dbeafe",
    printText: "#1e3a8a"
  },
  {
    key: "Grammar",
    label: "GRAMMAR",
    headerBg: "bg-[#fef9c3] text-[#713f12] border-[#fde047] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    subHeaderBg: "bg-[#fefce8] text-[#854d0e] dark:bg-amber-950/40 dark:text-amber-300",
    cellBg: "bg-[#fefce8]/40 dark:bg-amber-950/20",
    printColor: "#fef9c3",
    printText: "#713f12"
  },
  {
    key: "Speaking",
    label: "SPEAKING",
    headerBg: "bg-[#f3e8ff] text-[#581c87] border-[#e9d5ff] dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800",
    subHeaderBg: "bg-[#faf5ff] text-[#6b21a8] dark:bg-purple-950/40 dark:text-purple-300",
    cellBg: "bg-[#faf5ff]/40 dark:bg-purple-950/20",
    printColor: "#f3e8ff",
    printText: "#581c87"
  },
  {
    key: "Vocabulary",
    label: "VOCABULARY",
    headerBg: "bg-[#dcfce7] text-[#14532d] border-[#bbf7d0] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    subHeaderBg: "bg-[#f0fdf4] text-[#15803d] dark:bg-emerald-950/40 dark:text-emerald-300",
    cellBg: "bg-[#f0fdf4]/40 dark:bg-emerald-950/20",
    printColor: "#dcfce7",
    printText: "#14532d"
  }
];

const ESL_ADDED_SUBJECTS = [
  {
    key: "Values",
    label: "VALUES",
    headerBg: "bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800",
    subHeaderBg: "bg-[#eff6ff] text-[#1e40af] dark:bg-blue-950/40 dark:text-blue-300",
    cellBg: "bg-[#eff6ff]/40 dark:bg-blue-950/20",
    printColor: "#dbeafe",
    printText: "#1e3a8a"
  },
  {
    key: "MAPEH",
    label: "MAPEH",
    headerBg: "bg-[#fef9c3] text-[#713f12] border-[#fde047] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    subHeaderBg: "bg-[#fefce8] text-[#854d0e] dark:bg-amber-950/40 dark:text-amber-300",
    cellBg: "bg-[#fefce8]/40 dark:bg-amber-950/20",
    printColor: "#fef9c3",
    printText: "#713f12"
  },
  {
    key: "Literature",
    label: "LITERATURE",
    headerBg: "bg-[#f3e8ff] text-[#581c87] border-[#e9d5ff] dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800",
    subHeaderBg: "bg-[#faf5ff] text-[#6b21a8] dark:bg-purple-950/40 dark:text-purple-300",
    cellBg: "bg-[#faf5ff]/40 dark:bg-purple-950/20",
    printColor: "#f3e8ff",
    printText: "#581c87"
  },
  {
    key: "TLE",
    label: "TLE",
    headerBg: "bg-[#dcfce7] text-[#14532d] border-[#bbf7d0] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    subHeaderBg: "bg-[#f0fdf4] text-[#15803d] dark:bg-emerald-950/40 dark:text-emerald-300",
    cellBg: "bg-[#f0fdf4]/40 dark:bg-emerald-950/20",
    printColor: "#dcfce7",
    printText: "#14532d"
  }
];

const VALID_ADMIN_TABS = ["overview", "teachers", "students", "compliance", "academic", "lesson-plans", "attendance"];
const STUDENTS_PER_PAGE = 25;

export default function AdminDashboard() {
  const { user } = useAuth();
  const [teachers, setTeachers] = useState([]);
  const [students, setStudents] = useState([]);
  const [stats, setStats] = useState({ totalTeachers: 0, totalClasses: 0, totalStudents: 0, unassignedStudents: 0 });
  const [searchParams, setSearchParams] = useSearchParams();

  // Dashboard Tab State synced with ?tab= URL query param (Sidebar-driven, Overview default)
  const urlTabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(() =>
    VALID_ADMIN_TABS.includes(urlTabParam) ? urlTabParam : "overview"
  );
  const [pendingLessonPlansCount, setPendingLessonPlansCount] = useState(0);
  const [pendingVocabCount, setPendingVocabCount] = useState(0);
  const [pendingDiaryCount, setPendingDiaryCount] = useState(0);
  const [isOverviewLoading, setIsOverviewLoading] = useState(true);
  const [hasLoadedOverview, setHasLoadedOverview] = useState(false);
  const [isRecountingStats, setIsRecountingStats] = useState(false);

  // Lazy-loading flags for Teachers & Students directories
  const [hasLoadedTeachers, setHasLoadedTeachers] = useState(false);
  const [hasLoadedStudents, setHasLoadedStudents] = useState(false);
  const [isLoadingTeachers, setIsLoadingTeachers] = useState(false);
  const [isLoadingStudents, setIsLoadingStudents] = useState(false);

  // Teachers UX state (search & expandable rows)
  const [teacherSearchQuery, setTeacherSearchQuery] = useState("");
  const [expandedTeacherIds, setExpandedTeacherIds] = useState(() => new Set());

  // Students UX state (masked PINs, copy tooltip, pagination)
  const [revealedPinIds, setRevealedPinIds] = useState(() => new Set());
  const [showAllPins, setShowAllPins] = useState(false);
  const [copiedFieldKey, setCopiedFieldKey] = useState(null);
  const [studentsPage, setStudentsPage] = useState(1);
  const copyTimerRef = useRef(null);

  const navigateToTab = (tabKey) => {
    const target = VALID_ADMIN_TABS.includes(tabKey) ? tabKey : "overview";
    setActiveTab(target);
    const next = new URLSearchParams(searchParams);
    next.set("tab", target);
    setSearchParams(next);
  };

  useEffect(() => {
    const nextTab = searchParams.get("tab");
    if (nextTab && VALID_ADMIN_TABS.includes(nextTab)) {
      setActiveTab(nextTab);
    } else if (!nextTab) {
      setActiveTab("overview");
    }
  }, [searchParams]);

  // Academic Term Calendar State (Admin configurable in settings/academic_calendar)
  const todayStr = getTodayManilaYmd();
  const [academicCalendar, setAcademicCalendar] = useState(DEFAULT_ACADEMIC_CALENDAR);
  const activeTermLabel = getActiveTermLabel(academicCalendar, todayStr);
  const academicCalendarRef = useRef(academicCalendar);
  academicCalendarRef.current = academicCalendar;
  const [isTermCalendarModalOpen, setIsTermCalendarModalOpen] = useState(false);
  const [calendarDraft, setCalendarDraft] = useState(DEFAULT_ACADEMIC_CALENDAR);
  const [isSavingCalendar, setIsSavingCalendar] = useState(false);
  const hasManualReportFilterRef = useRef(false);
  const hasManualComplianceFilterRef = useRef(false);

  // Storage & Cleanup Modal State
  const [isStorageModalOpen, setIsStorageModalOpen] = useState(false);
  const [storageSummary, setStorageSummary] = useState(null);
  const [isLoadingStorage, setIsLoadingStorage] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState(null);
  const [isRunningCleanup, setIsRunningCleanup] = useState(false);

  useEffect(() => {
    const openCalendarFromNavbar = () => {
      setCalendarDraft(academicCalendarRef.current);
      setIsTermCalendarModalOpen(true);
    };
    window.addEventListener("wsi:open-term-calendar", openCalendarFromNavbar);
    return () => window.removeEventListener("wsi:open-term-calendar", openCalendarFromNavbar);
  }, []);

  useEffect(() => {
    if (searchParams.get("editTerm") === "1") {
      setCalendarDraft(academicCalendarRef.current);
      setIsTermCalendarModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("editTerm");
      setSearchParams(next, { replace: true });
    }
    if (searchParams.get("openStorage") === "1") {
      handleOpenStorageModal();
      const next = new URLSearchParams(searchParams);
      next.delete("openStorage");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const openStorageFromSidebar = () => {
      handleOpenStorageModal();
    };
    window.addEventListener("wsi:open-storage-modal", openStorageFromSidebar);
    return () => window.removeEventListener("wsi:open-storage-modal", openStorageFromSidebar);
  }, []);

  const handleOpenStorageModal = async () => {
    setIsStorageModalOpen(true);
    setCleanupPreview(null);
    if (!isMediaWorkerConfigured()) return;
    setIsLoadingStorage(true);
    try {
      const summary = await fetchR2StorageSummary();
      setStorageSummary(summary);
    } catch (err) {
      toast.error(err.message || "Could not load storage info.");
    } finally {
      setIsLoadingStorage(false);
    }
  };

  const handleRunR2Cleanup = async (dryRun = true) => {
    if (!isMediaWorkerConfigured()) return;
    if (!dryRun) {
      const ok = await confirmDialog({
        title: "Clean Up Expired Student Uploads?",
        message: "This will permanently delete student homework files whose Term + 14-day grace period has ended. Profile photos, teacher quiz diagrams, scores, and E-Class Records will NOT be affected.",
        confirmText: "Delete Expired Files",
        type: "warning"
      });
      if (!ok) return;
    }
    setIsRunningCleanup(true);
    try {
      const res = await triggerR2Cleanup({ dryRun });
      setCleanupPreview(res);
      if (!dryRun) {
        toast.success(`Cleaned ${res.deletedCount} expired file(s), freed ${formatFileSize(res.freedBytes)}.`);
        const refreshed = await fetchR2StorageSummary();
        setStorageSummary(refreshed);
      }
    } catch (err) {
      toast.error(err.message || "Failed to run cleanup.");
    } finally {
      setIsRunningCleanup(false);
    }
  };

  useEffect(() => {
    loadAcademicCalendar().then((cal) => {
      setAcademicCalendar(cal);
      setCalendarDraft(cal);
      const nextActiveTerm = getActiveTermLabel(cal, todayStr);
      const nextDefaultCat = getDefaultExamCategoryForTerm(nextActiveTerm);
      if (!hasManualReportFilterRef.current) {
        setReportFilterQuarter(nextActiveTerm);
        setReportFilterExamCategory(nextDefaultCat);
      }
      if (!hasManualComplianceFilterRef.current) {
        setComplianceFilterQuarter(nextActiveTerm);
        setComplianceFilterExamCategory(nextDefaultCat);
      }
    });
  }, []);

  const handleSaveTermCalendar = async (e) => {
    e.preventDefault();
    setIsSavingCalendar(true);
    try {
      const saved = await saveAcademicCalendar(
        calendarDraft,
        user?.name || user?.email || "Admin"
      );
      setAcademicCalendar(saved);
      setCalendarDraft(saved);
      const nextActiveTerm = getActiveTermLabel(saved, todayStr);
      const nextDefaultCat = getDefaultExamCategoryForTerm(nextActiveTerm);
      hasManualReportFilterRef.current = false;
      hasManualComplianceFilterRef.current = false;
      setReportFilterQuarter(nextActiveTerm);
      setReportFilterExamCategory(nextDefaultCat);
      setComplianceFilterQuarter(nextActiveTerm);
      setComplianceFilterExamCategory(nextDefaultCat);
      setIsTermCalendarModalOpen(false);
      toast.success("Academic Term Calendar saved! Vocabulary & Diary periods updated.");
    } catch (err) {
      toast.error(err.message || "Failed to save Term Calendar.");
    } finally {
      setIsSavingCalendar(false);
    }
  };

  const loadOverviewMetrics = async (forceRefresh = false) => {
    setIsOverviewLoading(true);
    try {
      const res = await loadAdminOverviewMetrics(
        forceRefresh,
        user?.name || user?.email || "Admin"
      );
      setStats(res.stats);
      setPendingLessonPlansCount(res.pendingLessonPlansCount);
      setPendingVocabCount(res.pendingVocabCount);
      setPendingDiaryCount(res.pendingDiaryCount);

      if (res.bootstrappedTeachers) {
        setTeachers(res.bootstrappedTeachers);
        setHasLoadedTeachers(true);
      }
      if (res.bootstrappedStudents) {
        setStudents(res.bootstrappedStudents);
        setHasLoadedStudents(true);
      }
    } catch (err) {
      console.warn("Could not load admin overview metrics:", err);
    } finally {
      setIsOverviewLoading(false);
      setHasLoadedOverview(true);
    }
  };

  useEffect(() => {
    if (user?.id) {
      loadOverviewMetrics(false);
    }
  }, [user?.id]);

  // Compliance Real-time Listeners State
  const [pendingVocabList, setPendingVocabList] = useState([]);
  const [pendingDiariesList, setPendingDiariesList] = useState([]);

  // Institutional Academic Reports State (Tab 4)
  const defaultActiveTerm = getActiveTermLabel(DEFAULT_ACADEMIC_CALENDAR, todayStr);
  const [academicExams, setAcademicExams] = useState([]);
  const [academicExamSubs, setAcademicExamSubs] = useState([]);
  const [isAcademicLoading, setIsAcademicLoading] = useState(false);
  const [reportFilterGrade, setReportFilterGrade] = useState("All");
  const [reportFilterCommunity, setReportFilterCommunity] = useState("All");
  const [reportFilterQuarter, setReportFilterQuarter] = useState(defaultActiveTerm);
  const [reportFilterExamCategory, setReportFilterExamCategory] = useState(() =>
    getDefaultExamCategoryForTerm(defaultActiveTerm)
  );
  const [reportSearchQuery, setReportSearchQuery] = useState("");
  const [academicSubView, setAcademicSubView] = useState("pivot"); // 'pivot' | 'deficiencies'
  const [isDeficiencyCopied, setIsDeficiencyCopied] = useState(false);

  // Teacher Assessment Compliance State (Tab 3)
  const [complianceFilterExamCategory, setComplianceFilterExamCategory] = useState(() =>
    getDefaultExamCategoryForTerm(defaultActiveTerm)
  );
  const [complianceFilterQuarter, setComplianceFilterQuarter] = useState(defaultActiveTerm);
  const [complianceDrilldownClass, setComplianceDrilldownClass] = useState(null);

  const loadAcademicData = async (forceRefresh = false) => {
    setIsAcademicLoading(true);
    try {
      const result = await cachedQuery(
        ADMIN_ACADEMIC_CACHE_KEY,
        async () => {
          const examsSnap = await getDocs(collection(db, "exams"));
          const allExams = examsSnap.docs.map(d => ({ firestoreId: d.id, id: d.id, ...d.data() }));

          const existingExamIds = new Set(allExams.flatMap(e => [e.firestoreId, e.id].filter(Boolean)));

          const subsSnap = await getDocs(collection(db, "exam_submissions"));
          const gradedSubs = subsSnap.docs
            .map(d => ({ firestoreId: d.id, id: d.id, ...d.data() }))
            .filter(s => (s.status === "graded" || s.status === "Graded") && existingExamIds.has(s.examId));

          return { allExams, gradedSubs };
        },
        { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
      );

      setAcademicExams(result.allExams);
      setAcademicExamSubs(result.gradedSubs);
    } catch (e) {
      console.error("Error loading academic report data:", e);
    } finally {
      setIsAcademicLoading(false);
    }
  };

  const handleExportAcademicReportExcel = () => {
    if (standardStudents.length === 0 && eslStudents.length === 0) {
      toast.warning("No academic records available to export.");
      return;
    }

    let html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Academic Master Report</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <meta http-equiv="content-type" content="text/plain; charset=UTF-8"/>
        <style>
          body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; }
          table { border-collapse: collapse; width: 100%; margin-bottom: 30px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 9pt; text-align: left; vertical-align: middle; }
          .title-banner { font-size: 12pt; font-weight: bold; background-color: #1e293b; color: #ffffff; text-align: center; padding: 10px; }
          .header-main { background-color: #f1f5f9; font-weight: bold; font-size: 9pt; text-transform: uppercase; color: #334155; }
          .pillar-header { font-weight: bold; text-align: center; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.5px; }
          .sub-header { font-size: 7.5pt; text-align: center; font-weight: bold; font-style: italic; }
          .data-center { text-align: center; }
          .data-total { text-align: center; font-weight: bold; }
          .student-name { font-weight: bold; color: #0f172a; }
          .student-code { font-size: 7.5pt; color: #94a3b8; font-family: monospace; }
          .avg-excellent { background-color: #dcfce7; color: #15803d; font-weight: bold; text-align: center; }
          .avg-good { background-color: #dbeafe; color: #1d4ed8; font-weight: bold; text-align: center; }
          .avg-passing { background-color: #fef3c7; color: #b45309; font-weight: bold; text-align: center; }
          .avg-needs-help { background-color: #fee2e2; color: #b91c1c; font-weight: bold; text-align: center; }
        </style>
      </head>
      <body>
    `;

    // 1. Standard Curriculum Table
    if (standardStudents.length > 0) {
      html += `
        <table>
          <thead>
            <tr>
              <th colspan="28" class="title-banner">
                WASHINGTON SCHOOL INTERNATIONAL (ONLINE) • STANDARD CURRICULUM MASTER REPORT (${reportFilterExamCategory} • ${reportFilterQuarter})
              </th>
            </tr>
            <tr class="header-main">
              <th rowspan="2" style="width: 200px;">STUDENT NAME</th>
              <th rowspan="2" style="width: 90px;">GRADE LEVEL</th>
              <th rowspan="2" style="width: 100px;">COMMUNITY</th>
              ${STANDARD_CORE_SUBJECTS.map(subj => `
                <th colspan="3" class="pillar-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; border: 1px solid #cbd5e1;">
                  ${subj.label}
                </th>
              `).join("")}
              ${STANDARD_ADDED_SUBJECTS.map(subj => {
                const label = getPillarHeaderAddedLabel(subj.key, reportFilterGrade);
                return `
                  <th colspan="3" class="pillar-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; border: 1px solid #cbd5e1;">
                    ${label.toUpperCase()}
                  </th>
                `;
              }).join("")}
              <th rowspan="2" style="width: 120px; text-align: center;">GENERAL AVERAGE</th>
            </tr>
            <tr class="header-main">
              ${[...STANDARD_CORE_SUBJECTS, ...STANDARD_ADDED_SUBJECTS].flatMap(subj => [
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText};">MULTIPLE CHOICE</th>`,
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText};">ESSAY VOCABS</th>`,
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; font-weight: bold;">TOTAL</th>`
              ]).join("")}
            </tr>
          </thead>
          <tbody>
      `;

      standardStudents.forEach(row => {
        const avg = row.generalAverage;
        const avgCls = avg >= 90 ? "avg-excellent" : avg >= 80 ? "avg-good" : avg >= 75 ? "avg-passing" : "avg-needs-help";

        html += `
          <tr>
            <td class="student-name">
              ${row.studentName}
              ${row.studentCode ? `<br/><span class="student-code">${row.studentCode}</span>` : ""}
            </td>
            <td>${row.gradeLevel}</td>
            <td>${row.community}</td>
        `;

        [...STANDARD_CORE_SUBJECTS, ...STANDARD_ADDED_SUBJECTS].forEach(subj => {
          const sc = row.subjectScores[subj.key];
          const hasScore = sc && sc.hasScore;
          const mc = hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : "";
          const ev = hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : "";
          const tot = hasScore ? sc.earnedScore : 0;
          html += `
            <td class="data-center" style="font-family: monospace;">${mc}</td>
            <td class="data-center" style="font-family: monospace;">${ev}</td>
            <td class="data-total" style="font-family: monospace; ${hasScore ? 'color: #0f172a;' : 'color: #94a3b8;'}">${tot}</td>
          `;
        });

        html += `
            <td class="${avgCls}">
              ${avg}%
              <br/><span style="font-size: 7.5pt; font-weight: normal; color: #64748b;">${row.completedCount} of ${row.totalSubjectsCount} subjects</span>
            </td>
          </tr>
        `;
      });

      html += `</tbody></table>`;
    }

    // 2. ESL Program Table
    if (eslStudents.length > 0) {
      html += `
        <table>
          <thead>
            <tr>
              <th colspan="28" class="title-banner" style="background-color: #0f766e;">
                WASHINGTON SCHOOL INTERNATIONAL (ONLINE) • ESL PROGRAM MASTER REPORT (${reportFilterExamCategory} • ${reportFilterQuarter})
              </th>
            </tr>
            <tr class="header-main">
              <th rowspan="2" style="width: 200px;">STUDENT NAME</th>
              <th rowspan="2" style="width: 90px;">LEVEL / GRADE</th>
              <th rowspan="2" style="width: 100px;">COMMUNITY</th>
              ${ESL_CORE_SUBJECTS.map(subj => `
                <th colspan="3" class="pillar-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; border: 1px solid #cbd5e1;">
                  ${subj.label}
                </th>
              `).join("")}
              ${ESL_ADDED_SUBJECTS.map(subj => `
                <th colspan="3" class="pillar-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; border: 1px solid #cbd5e1;">
                  ${subj.label}
                </th>
              `).join("")}
              <th rowspan="2" style="width: 120px; text-align: center;">GENERAL AVERAGE</th>
            </tr>
            <tr class="header-main">
              ${[...ESL_CORE_SUBJECTS, ...ESL_ADDED_SUBJECTS].flatMap(subj => [
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText};">MULTIPLE CHOICE</th>`,
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText};">ESSAY VOCABS</th>`,
                `<th class="sub-header" style="background-color: ${subj.printColor}; color: ${subj.printText}; font-weight: bold;">TOTAL</th>`
              ]).join("")}
            </tr>
          </thead>
          <tbody>
      `;

      eslStudents.forEach(row => {
        const avg = row.generalAverage;
        const avgCls = avg >= 90 ? "avg-excellent" : avg >= 80 ? "avg-good" : avg >= 75 ? "avg-passing" : "avg-needs-help";

        html += `
          <tr>
            <td class="student-name">
              ${row.studentName}
              ${row.studentCode ? `<br/><span class="student-code">${row.studentCode}</span>` : ""}
            </td>
            <td>${row.gradeLevel}</td>
            <td>${row.community}</td>
        `;

        [...ESL_CORE_SUBJECTS, ...ESL_ADDED_SUBJECTS].forEach(subj => {
          const sc = row.subjectScores[subj.key];
          const hasScore = sc && sc.hasScore;
          const mc = hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : "";
          const ev = hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : "";
          const tot = hasScore ? sc.earnedScore : 0;
          html += `
            <td class="data-center" style="font-family: monospace;">${mc}</td>
            <td class="data-center" style="font-family: monospace;">${ev}</td>
            <td class="data-total" style="font-family: monospace; ${hasScore ? 'color: #0f172a;' : 'color: #94a3b8;'}">${tot}</td>
          `;
        });

        html += `
            <td class="${avgCls}">
              ${avg}%
              <br/><span style="font-size: 7.5pt; font-weight: normal; color: #64748b;">${row.completedCount} of ${row.totalSubjectsCount} subjects</span>
            </td>
          </tr>
        `;
      });

      html += `</tbody></table>`;
    }

    html += `</body></html>`;

    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Academic_Master_Report_${new Date().toISOString().split("T")[0]}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportAcademicReportCSV = () => {
    if (standardStudents.length === 0 && eslStudents.length === 0) {
      toast.warning("No academic records available to export.");
      return;
    }

    const rows = [];

    // Export Standard Curriculum if populated
    if (standardStudents.length > 0) {
      rows.push(`"--- STANDARD CURRICULUM MASTER REPORT (${reportFilterExamCategory} - ${reportFilterQuarter}) ---"`);
      const stdHeaders = [
        "Student Name",
        "Student Code",
        "Grade Level",
        "Community",
        ...STANDARD_CORE_SUBJECTS.flatMap(s => [
          `"${s.label} (Multiple Choice)"`,
          `"${s.label} (Essay/Vocabs)"`,
          `"${s.label} (Total)"`
        ]),
        ...STANDARD_ADDED_SUBJECTS.flatMap(s => {
          const lbl = getPillarHeaderAddedLabel(s.key, reportFilterGrade);
          return [
            `"${lbl} (Multiple Choice)"`,
            `"${lbl} (Essay/Vocabs)"`,
            `"${lbl} (Total)"`
          ];
        }),
        "General Average (%)",
        "Subjects Completed"
      ];
      rows.push(stdHeaders.join(","));

      standardStudents.forEach(row => {
        const rowCols = [
          `"${(row.studentName || 'Student').replace(/"/g, '""')}"`,
          `"${(row.studentCode || '').replace(/"/g, '""')}"`,
          `"${(row.gradeLevel || 'Grade 1').replace(/"/g, '""')}"`,
          `"${(row.community || 'Main').replace(/"/g, '""')}"`,
        ];

        [...STANDARD_CORE_SUBJECTS, ...STANDARD_ADDED_SUBJECTS].forEach(subj => {
          const sc = row.subjectScores[subj.key];
          const hasScore = sc && sc.hasScore;
          const mc = hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : "";
          const ev = hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : "";
          const tot = hasScore ? sc.earnedScore : 0;
          rowCols.push(`"${mc}"`, `"${ev}"`, `"${tot}"`);
        });

        rowCols.push(`"${row.generalAverage}%"`);
        rowCols.push(`"${row.completedCount} of ${row.totalSubjectsCount}"`);
        rows.push(rowCols.join(","));
      });

      rows.push(""); // Spacer
    }

    // Export ESL Program if populated
    if (eslStudents.length > 0) {
      rows.push(`"--- ESL PROGRAM MASTER REPORT (${reportFilterExamCategory} - ${reportFilterQuarter}) ---"`);
      const eslHeaders = [
        "Student Name",
        "Student Code",
        "Level / Grade",
        "Community",
        ...ESL_CORE_SUBJECTS.flatMap(s => [
          `"${s.label} (Multiple Choice)"`,
          `"${s.label} (Essay/Vocabs)"`,
          `"${s.label} (Total)"`
        ]),
        ...ESL_ADDED_SUBJECTS.flatMap(s => [
          `"${s.label} (Multiple Choice)"`,
          `"${s.label} (Essay/Vocabs)"`,
          `"${s.label} (Total)"`
        ]),
        "General Average (%)",
        "Subjects Completed"
      ];
      rows.push(eslHeaders.join(","));

      eslStudents.forEach(row => {
        const rowCols = [
          `"${(row.studentName || 'Student').replace(/"/g, '""')}"`,
          `"${(row.studentCode || '').replace(/"/g, '""')}"`,
          `"${(row.gradeLevel || 'E1').replace(/"/g, '""')}"`,
          `"${(row.community || 'Main').replace(/"/g, '""')}"`,
        ];

        [...ESL_CORE_SUBJECTS, ...ESL_ADDED_SUBJECTS].forEach(subj => {
          const sc = row.subjectScores[subj.key];
          const hasScore = sc && sc.hasScore;
          const mc = hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : "";
          const ev = hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : "";
          const tot = hasScore ? sc.earnedScore : 0;
          rowCols.push(`"${mc}"`, `"${ev}"`, `"${tot}"`);
        });

        rowCols.push(`"${row.generalAverage}%"`);
        rowCols.push(`"${row.completedCount} of ${row.totalSubjectsCount}"`);
        rows.push(rowCols.join(","));
      });
    }

    const csvContent = "data:text/csv;charset=utf-8," + rows.join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Academic_Master_Pivot_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const hasLoadedComplianceRef = useRef(false);

  const loadComplianceData = async (forceRefresh = false) => {
    try {
      const result = await cachedQuery(
        ADMIN_COMPLIANCE_CACHE_KEY,
        async () => {
          const vocabQ = query(collection(db, "vocab_submissions"), where("status", "==", "pending"));
          const vocabSnap = await getDocs(vocabQ);
          const vocabRows = vocabSnap.docs.map(d => ({ id: d.id, ...d.data() }));

          const diaryQ = query(collection(db, "diaries"), where("status", "==", "pending"));
          const diarySnap = await getDocs(diaryQ);
          const diaryRows = diarySnap.docs.map(d => ({ id: d.id, ...d.data() }));

          return { vocabRows, diaryRows };
        },
        { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
      );
      setPendingVocabList(result.vocabRows);
      setPendingDiariesList(result.diaryRows);
      setPendingVocabCount(result.vocabRows.length);
      setPendingDiaryCount(result.diaryRows.length);
      hasLoadedComplianceRef.current = true;
    } catch (err) {
      console.warn("Error loading compliance data:", err);
    }
  };

  const computeTeacherCompliance = (teacher) => {
    const assignments = teacher.assignments || [];
    const isMathTeacher = assignments.some(a => (a.subject || '').toLowerCase().includes('math'));

    const teacherClassSlugs = assignments.map(a => {
      const g = a.grade || a.gradeLevel || "Grade 1";
      return `${g.replace(/\s+/g, '-').toLowerCase()}-${a.subject.replace(/\s+/g, '-').toLowerCase()}`;
    });

    const pendingVocabsCount = pendingVocabList.filter(v => 
      v.teacherId === teacher.id || (v.classId && teacherClassSlugs.includes(v.classId))
    ).length;

    const teacherUid = teacher.id || teacher.uid;
    const pendingDiariesCount = pendingDiariesList.filter(d => d.mathTeacherId === teacherUid).length;
    const totalPending = pendingVocabsCount + pendingDiariesCount;

    let badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800";
    let badgeText = "All Clear";

    if (totalPending > 10) {
      badgeClass = "bg-red-50 text-red-700 border-red-100 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800";
      badgeText = "Action Required";
    } else if (totalPending >= 1) {
      badgeClass = "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800";
      badgeText = "Review Needed";
    }

    return {
      isMathTeacher,
      pendingVocabsCount,
      pendingDiariesCount,
      totalPending,
      badgeClass,
      badgeText
    };
  };

  const totalPendingCompliance = hasLoadedComplianceRef.current
    ? teachers.reduce((acc, t) => acc + computeTeacherCompliance(t).totalPending, 0)
    : Number(pendingVocabCount || 0) + Number(pendingDiaryCount || 0);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("wsi:admin-sidebar-badges", {
        detail: {
          teachers: hasLoadedTeachers ? teachers.length : stats.totalTeachers,
          students: hasLoadedStudents ? students.length : stats.totalStudents,
          compliance: totalPendingCompliance,
          academic: academicExamSubs.length,
          lessonPlans: pendingLessonPlansCount
        }
      })
    );
  }, [
    hasLoadedTeachers,
    hasLoadedStudents,
    teachers.length,
    students.length,
    stats.totalTeachers,
    stats.totalStudents,
    totalPendingCompliance,
    academicExamSubs.length,
    pendingLessonPlansCount
  ]);

  // Provision Teacher Modal Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isUnassignedModalOpen, setIsUnassignedModalOpen] = useState(false);
  
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [assignments, setAssignments] = useState([createDefaultAssignment()]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  // Student Provisioning Modal Form State
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [studentNameInput, setStudentNameInput] = useState("");
  const [studentIntlNameInput, setStudentIntlNameInput] = useState("");
  const [studentGradeInput, setStudentGradeInput] = useState("Grade 1");
  const [studentCommunityInput, setStudentCommunityInput] = useState("");
  const [studentProvisioningError, setStudentProvisioningError] = useState("");
  const [studentProvisioningResult, setStudentProvisioningResult] = useState(null);
  const [isStudentLoading, setIsStudentLoading] = useState(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState("");
  const [filterGrade, setFilterGrade] = useState("All");
  const [filterCommunity, setFilterCommunity] = useState("All");

  // Edit Teacher Assignments Modal Form State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState(null);
  const [editAssignments, setEditAssignments] = useState([]);
  const [editError, setEditError] = useState("");
  const [editSuccess, setEditSuccess] = useState(false);
  const [reconcilingGameTeacher, setReconcilingGameTeacher] = useState(null);
  const [syncSummary, setSyncSummary] = useState(null);
  const [isEditLoading, setIsEditLoading] = useState(false);

  // Reassign Student Modal Form State (Bulk Checkbox Enrollment)
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [reassigningStudent, setReassigningStudent] = useState(null);
  const [selectedClasses, setSelectedClasses] = useState([]);
  const [reassignClassSearchQuery, setReassignClassSearchQuery] = useState("");
  const [reassignError, setReassignError] = useState("");
  const [reassignSuccess, setReassignSuccess] = useState(false);
  const [isReassignLoading, setIsReassignLoading] = useState(false);

  // Manage Student Classes Modal State
  const [isManageClassesModalOpen, setIsManageClassesModalOpen] = useState(false);
  const [selectedManageStudent, setSelectedManageStudent] = useState(null);
  const [masterClassList, setMasterClassList] = useState([]);
  const [isTogglingEnrollment, setIsTogglingEnrollment] = useState(false);
  const [showOnlyStudentGrade, setShowOnlyStudentGrade] = useState(true);

  // Edit Student Profile Modal Form State
  const [isEditStudentModalOpen, setIsEditStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [editStudentIntlName, setEditStudentIntlName] = useState("");
  const [editStudentNationalName, setEditStudentNationalName] = useState("");
  const [editStudentCommunity, setEditStudentCommunity] = useState("");
  const [editStudentGrade, setEditStudentGrade] = useState("Grade 1");
  const [editStudentError, setEditStudentError] = useState("");
  const [editStudentSuccess, setEditStudentSuccess] = useState(false);
  const [isEditStudentLoading, setIsEditStudentLoading] = useState(false);

  // Password reset toast alert state
  const [resetToastEmail, setResetToastEmail] = useState("");

  const syncStatsIfChanged = (nextTeachers, nextStudents) => {
    const computed = computeAdminStatsFromLists(nextTeachers, nextStudents);
    setStats((prev) => {
      if (
        prev.totalTeachers !== computed.totalTeachers ||
        prev.totalClasses !== computed.totalClasses ||
        prev.totalStudents !== computed.totalStudents ||
        prev.unassignedStudents !== computed.unassignedStudents
      ) {
        saveAdminStats(computed, user?.name || user?.email || "Admin");
        return computed;
      }
      return prev;
    });
  };

  const ensureTeachersLoaded = async (forceRefresh = false) => {
    if (!forceRefresh && hasLoadedTeachers) return teachers;
    setIsLoadingTeachers(true);
    try {
      const list = await loadAdminTeachers(forceRefresh);
      setTeachers(list);
      setHasLoadedTeachers(true);
      if (hasLoadedStudents) {
        syncStatsIfChanged(list, students);
      }
      return list;
    } catch (err) {
      console.error("Error loading teachers directory:", err);
      toast.error("Failed to load teachers list.");
      return teachers;
    } finally {
      setIsLoadingTeachers(false);
    }
  };

  const ensureStudentsLoaded = async (forceRefresh = false) => {
    if (!forceRefresh && hasLoadedStudents) return students;
    setIsLoadingStudents(true);
    try {
      const list = await loadAdminStudents(forceRefresh);
      setStudents(list);
      setHasLoadedStudents(true);
      if (hasLoadedTeachers) {
        syncStatsIfChanged(teachers, list);
      }
      return list;
    } catch (err) {
      console.error("Error loading students directory:", err);
      toast.error("Failed to load students list.");
      return students;
    } finally {
      setIsLoadingStudents(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadActiveTabData = async () => {
      if (activeTab === "teachers") {
        const [tList, sList] = await Promise.all([
          ensureTeachersLoaded(false),
          ensureStudentsLoaded(false)
        ]);
        if (!cancelled) syncStatsIfChanged(tList, sList);
      } else if (activeTab === "students") {
        await ensureStudentsLoaded(false);
      } else if (activeTab === "lesson-plans") {
        await ensureTeachersLoaded(false);
      } else if (activeTab === "attendance") {
        const [tList, sList] = await Promise.all([
          ensureTeachersLoaded(false),
          ensureStudentsLoaded(false)
        ]);
        if (!cancelled) syncStatsIfChanged(tList, sList);
      } else if (activeTab === "compliance") {
        const [tList, sList] = await Promise.all([
          ensureTeachersLoaded(false),
          ensureStudentsLoaded(false)
        ]);
        if (!cancelled) syncStatsIfChanged(tList, sList);
        loadComplianceData(false);
        loadAcademicData(false);
      } else if (activeTab === "academic") {
        const [tList, sList] = await Promise.all([
          ensureTeachersLoaded(false),
          ensureStudentsLoaded(false)
        ]);
        if (!cancelled) syncStatsIfChanged(tList, sList);
        loadAcademicData(false);
      }
    };
    loadActiveTabData();
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    setStudentsPage(1);
  }, [studentSearchQuery, filterGrade, filterCommunity]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyToClipboard = async (value, fieldKey, label = "Value") => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedFieldKey(fieldKey);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedFieldKey(null);
      }, 1500);
    } catch {
      toast.error(`Could not copy ${label}.`);
    }
  };

  const toggleTeacherExpanded = (teacherId) => {
    setExpandedTeacherIds((prev) => {
      const next = new Set(prev);
      if (next.has(teacherId)) next.delete(teacherId);
      else next.add(teacherId);
      return next;
    });
  };

  const toggleRevealStudentPin = (studentId) => {
    setRevealedPinIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleRecountStats = async () => {
    setIsRecountingStats(true);
    try {
      invalidateAdminStatsCache();
      const { stats: nextStats, teachers: nextTeachers, students: nextStudents } =
        await recomputeAndSaveAdminStats({
          updatedBy: user?.name || user?.email || "Admin",
          forceFetch: true
        });
      setTeachers(nextTeachers);
      setStudents(nextStudents);
      setHasLoadedTeachers(true);
      setHasLoadedStudents(true);
      setStats(nextStats);
      try {
        const pending = await loadAdminPendingCounts(true);
        setPendingLessonPlansCount(pending.pendingLessonPlansCount);
        setPendingVocabCount(pending.pendingVocabCount);
        setPendingDiaryCount(pending.pendingDiaryCount);
      } catch (pendingErr) {
        console.warn("Could not refresh pending counts:", pendingErr);
      }
      setHasLoadedOverview(true);
      toast.success("School counts refreshed.");
    } catch (err) {
      toast.error("Failed to recount stats: " + (err.message || "Unknown error"));
    } finally {
      setIsRecountingStats(false);
    }
  };

  const handleRefreshTeachers = async () => {
    invalidateTeachersCache();
    invalidateStudentsCache();
    const [tList, sList] = await Promise.all([
      ensureTeachersLoaded(true),
      ensureStudentsLoaded(true)
    ]);
    const computed = computeAdminStatsFromLists(tList, sList);
    setStats(computed);
    saveAdminStats(computed, user?.name || user?.email || "Admin");
    toast.success("Teachers & class enrollments refreshed.");
  };

  const handleRefreshStudents = async () => {
    invalidateStudentsCache();
    const sList = await ensureStudentsLoaded(true);
    if (hasLoadedTeachers) {
      const computed = computeAdminStatsFromLists(teachers, sList);
      setStats(computed);
      saveAdminStats(computed, user?.name || user?.email || "Admin");
    } else {
      const activeStudents = sList.filter((u) => u.role === "student");
      const nextStats = {
        ...stats,
        totalStudents: activeStudents.length,
        unassignedStudents: activeStudents.filter(
          (s) => !Array.isArray(s.enrolledClasses) || s.enrolledClasses.length === 0
        ).length
      };
      setStats(nextStats);
      saveAdminStats(nextStats, user?.name || user?.email || "Admin");
    }
    toast.success("Student directory refreshed.");
  };

  const handleOpenUnassignedModal = async () => {
    await Promise.all([ensureTeachersLoaded(false), ensureStudentsLoaded(false)]);
    setIsUnassignedModalOpen(true);
  };

  const handleOpenEditStudentModal = (student) => {
    setEditingStudent(student);
    const intl = student.internationalName || "";
    const nat = student.nationalName || "";
    const base = student.name || "";
    setEditStudentIntlName(intl || base);
    setEditStudentNationalName(
      nat || (intl && base && intl.trim().toLowerCase() !== base.trim().toLowerCase() ? base : "")
    );
    setEditStudentCommunity(student.communityName || student.communityCenter || "");
    setEditStudentGrade(student.gradeLevel || student.grade || "Grade 1");
    setEditStudentError("");
    setEditStudentSuccess(false);
    setIsEditStudentModalOpen(true);
  };

  const handleSaveStudentProfile = async (e) => {
    e.preventDefault();
    setEditStudentError("");

    if (!editStudentIntlName.trim()) {
      setEditStudentError("International/Primary Name is required.");
      return;
    }

    setIsEditStudentLoading(true);

    try {
      const studentRef = doc(db, "users", editingStudent.id);
      const updateData = {
        name: editStudentIntlName.trim(),
        internationalName: editStudentIntlName.trim(),
        nationalName: editStudentNationalName.trim(),
        communityCenter: editStudentCommunity.trim(),
        communityName: editStudentCommunity.trim(),
        gradeLevel: editStudentGrade,
        grade: editStudentGrade,
        updatedAt: new Date().toISOString()
      };

      await updateDoc(studentRef, updateData);

      // Update local state immediately so table reflects change without manual page refresh
      setStudents(prev =>
        prev.map(s => (s.id === editingStudent.id ? { ...s, ...updateData } : s))
      );
      invalidateStudentsCache();

      setEditStudentSuccess(true);
      setTimeout(() => {
        setIsEditStudentModalOpen(false);
        setEditingStudent(null);
        setEditStudentSuccess(false);
        setIsEditStudentLoading(false);
      }, 1200);
    } catch (err) {
      console.error("Error updating student profile:", err);
      setIsEditStudentLoading(false);
      setEditStudentError("Failed to update student profile: " + err.message);
    }
  };

  const handleOpenManageClassesModal = async (student) => {
    const activeTeachers = hasLoadedTeachers ? teachers : await ensureTeachersLoaded(false);
    setSelectedManageStudent(student);
    setShowOnlyStudentGrade(true);

    // Format master list of all classes in school from teachers
    const masterClasses = [];
    activeTeachers.forEach(t => {
      (t.assignments || []).forEach(asg => {
        const gradeVal = asg.gradeLevel || asg.grade || "Grade 1";
        const classSlug = `${gradeVal.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
        const classTag = `${t.id || t.uid}_${classSlug}`;
        const displayLabel = `${t.name || "Teacher"} — ${gradeVal} (${asg.subject})`;

        masterClasses.push({
          classTag,
          classSlug,
          teacherId: t.id || t.uid,
          teacherName: t.name || "Teacher",
          grade: gradeVal,
          subject: asg.subject,
          displayLabel
        });
      });
    });

    setMasterClassList(masterClasses);
    setIsManageClassesModalOpen(true);
  };

  const handleToggleStudentClass = async (classItem, isEnrolled) => {
    if (!selectedManageStudent) return;
    setIsTogglingEnrollment(true);

    try {
      const studentRef = doc(db, "users", selectedManageStudent.id);
      const classTag = classItem.classTag;

      let nextStudentsSnapshot = students;

      if (isEnrolled) {
        // Unenroll from specific classTag
        await updateDoc(studentRef, {
          enrolledClasses: arrayRemove(classTag)
        });

        // Update local state immediately
        const updatedEnrolledClasses = (selectedManageStudent.enrolledClasses || []).filter(tag => tag !== classTag);
        const updatedStudent = { ...selectedManageStudent, enrolledClasses: updatedEnrolledClasses };

        setSelectedManageStudent(updatedStudent);
        nextStudentsSnapshot = students.map(s => s.id === updatedStudent.id ? updatedStudent : s);
        setStudents(nextStudentsSnapshot);
      } else {
        // Enroll into specific classTag
        await updateDoc(studentRef, {
          enrolledClasses: arrayUnion(classTag),
          enrolledTeachers: arrayUnion(classItem.teacherId)
        });

        // Update local state immediately
        const currentClasses = Array.isArray(selectedManageStudent.enrolledClasses) ? selectedManageStudent.enrolledClasses : [];
        const updatedEnrolledClasses = [...currentClasses, classTag];
        const updatedStudent = { ...selectedManageStudent, enrolledClasses: updatedEnrolledClasses };

        setSelectedManageStudent(updatedStudent);
        nextStudentsSnapshot = students.map(s => s.id === updatedStudent.id ? updatedStudent : s);
        setStudents(nextStudentsSnapshot);
      }

      invalidateStudentsCache();
      const nextUnassigned = nextStudentsSnapshot.filter(
        (s) => s.role === "student" && (!Array.isArray(s.enrolledClasses) || s.enrolledClasses.length === 0)
      ).length;
      const nextStats = {
        ...stats,
        unassignedStudents: nextUnassigned
      };
      setStats(nextStats);
      saveAdminStats(nextStats, user?.name || user?.email || "Admin");
    } catch (err) {
      console.error("Error toggling class enrollment:", err);
      toast.error("Failed to update class enrollment: " + err.message);
    } finally {
      setIsTogglingEnrollment(false);
    }
  };

  const handleProvisionStudent = async (e) => {
    e.preventDefault();
    setStudentProvisioningError("");

    if (!studentNameInput.trim()) {
      setStudentProvisioningError("Please enter student name.");
      return;
    }

    setIsStudentLoading(true);

    try {
      const result = await generateStudentAccount(
        studentNameInput,
        studentIntlNameInput,
        studentGradeInput,
        studentCommunityInput
      );

      setStudentProvisioningResult(result);
      invalidateStudentsCache();
      await loadData({ refreshTeachers: false, refreshStudents: true });
    } catch (err) {
      setStudentProvisioningError(err.message || "Failed to provision student account.");
    } finally {
      setIsStudentLoading(false);
    }
  };

  const handleResetStudentModal = () => {
    setIsStudentModalOpen(false);
    setStudentNameInput("");
    setStudentIntlNameInput("");
    setStudentGradeInput("Grade 1");
    setStudentCommunityInput("");
    setStudentProvisioningError("");
    setStudentProvisioningResult(null);
  };


  const loadData = async ({ refreshTeachers = true, refreshStudents = true } = {}) => {
    try {
      const [activeTeachers, allStudents] = await Promise.all([
        refreshTeachers
          ? loadAdminTeachers(true)
          : hasLoadedTeachers
          ? Promise.resolve(teachers)
          : loadAdminTeachers(false),
        refreshStudents
          ? loadAdminStudents(true)
          : hasLoadedStudents
          ? Promise.resolve(students)
          : loadAdminStudents(false)
      ]);

      const computed = computeAdminStatsFromLists(activeTeachers, allStudents);
      setTeachers(activeTeachers);
      setStudents(allStudents);
      setHasLoadedTeachers(true);
      setHasLoadedStudents(true);
      setStats(computed);
      saveAdminStats(computed, user?.name || user?.email || "Admin");
    } catch (e) {
      console.error("Error loading admin dashboard data", e);
    }
  };

  // Calculate exact student count for a specific teacher assignment
  const getAssignmentStudentCount = (teacherId, asg) => {
    const grade = asg.grade || asg.gradeLevel || "Grade 1";
    const classId = `${grade.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
    const classTag = `${teacherId}_${classId}`;

    return students.filter(student => {
      if (student.role !== "student") return false;
      const hasClassTag = Array.isArray(student.enrolledClasses) && student.enrolledClasses.includes(classTag);
      const hasLegacyEnrollment = (Array.isArray(student.enrolledTeachers) && student.enrolledTeachers.includes(teacherId) && student.classId === classId) || (student.teacherId === teacherId && student.classId === classId);
      return hasClassTag || hasLegacyEnrollment;
    }).length;
  };

  // Calculate total active roster size for a teacher across all their classes
  const getTeacherTotalRosterCount = (teacherId) => {
    return students.filter(student => {
      if (student.role !== "student") return false;
      const hasClassTag = Array.isArray(student.enrolledClasses) && student.enrolledClasses.some(tag => tag.startsWith(`${teacherId}_`));
      const hasTeacher = (Array.isArray(student.enrolledTeachers) && student.enrolledTeachers.includes(teacherId)) || student.teacherId === teacherId;
      return hasClassTag || hasTeacher;
    }).length;
  };

  // Add/Remove assignment helper (Provision Modal)
  const handleAddAssignmentField = () => {
    setAssignments([...assignments, createDefaultAssignment()]);
  };

  const handleRemoveAssignmentField = (index) => {
    if (assignments.length === 1) return;
    setAssignments(assignments.filter((_, i) => i !== index));
  };

  const handleAssignmentChange = (index, field, value) => {
    const updated = [...assignments];
    updated[index][field] = value;
    if (field === "grade") {
      updated[index].gradeLevel = value;
    }
    setAssignments(updated);
  };

  const handleToggleDay = (assignmentList, setAssignmentList, index, day) => {
    const updated = [...assignmentList];
    const currentDays = updated[index].daysOfWeek || [];
    if (currentDays.includes(day)) {
      updated[index].daysOfWeek = currentDays.filter(d => d !== day);
    } else {
      const newDays = [...currentDays, day];
      updated[index].daysOfWeek = WEEKDAYS.filter(d => newDays.includes(d));
    }
    setAssignmentList(updated);
  };

  // Add/Remove assignment helper (Edit Modal)
  const handleAddEditAssignmentField = () => {
    setEditAssignments([...editAssignments, createDefaultAssignment()]);
  };

  const handleRemoveEditAssignmentField = (index) => {
    if (editAssignments.length === 1) return;
    setEditAssignments(editAssignments.filter((_, i) => i !== index));
  };

  const handleEditAssignmentChange = (index, field, value) => {
    const updated = [...editAssignments];
    updated[index][field] = value;
    if (field === "grade") {
      updated[index].gradeLevel = value;
    }
    setEditAssignments(updated);
  };

  // Provision submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!name || !email || !password) {
      setError("Please fill out all credentials.");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Please enter a valid email address.");
      return;
    }

    const hasEmptySubject = assignments.some(a => !a.subject.trim());
    if (hasEmptySubject) {
      setError("Please specify a subject for all classroom assignments.");
      return;
    }

    setIsLoading(true);

    try {
      const profileData = {
        name,
        role: "teacher",
        avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(name)}`,
        assignments: assignments.map(a => ({ 
          grade: a.grade || a.gradeLevel || "Grade 1",
          gradeLevel: a.grade || a.gradeLevel || "Grade 1",
          subject: a.subject.trim(),
          startTime: a.startTime || "09:00",
          endTime: a.endTime || "10:00",
          daysOfWeek: a.daysOfWeek || ["Monday", "Wednesday", "Friday"]
        }))
      };

      const teacherId = await provisionUserSecondary(email, password, profileData);
      if (isGameClassAccessSyncEnabled) {
        try {
          await reconcileGameClassAccess(db, user, teacherId);
        } catch (error) {
          toast.warning(`Teacher created. Game Maker access could not be synced. Use Reconcile Game Maker access to retry. ${error.message}`);
        }
      }

      setSuccess(true);
      invalidateTeachersCache();
      setTimeout(() => {
        setIsModalOpen(false);
        setName("");
        setEmail("");
        setPassword("");
        setAssignments([createDefaultAssignment()]);
        setSuccess(false);
        setIsLoading(false);
        loadData({ refreshTeachers: true, refreshStudents: false });
      }, 1200);

    } catch (err) {
      setIsLoading(false);
      setError(err.message || "Failed to provision teacher account.");
    }
  };

  // Open edit assignments modal
  const handleOpenEditModal = (teacher) => {
    setEditingTeacher(teacher);
    const existing = (teacher.assignments || []).map(a => ({
      grade: a.grade || a.gradeLevel || "Grade 1",
      gradeLevel: a.grade || a.gradeLevel || "Grade 1",
      subject: a.subject || "",
      startTime: a.startTime || "09:00",
      endTime: a.endTime || "10:00",
      daysOfWeek: a.daysOfWeek || ["Monday", "Wednesday", "Friday"]
    }));
    setEditAssignments(existing.length > 0 ? existing : [createDefaultAssignment()]);
    setEditError("");
    setEditSuccess(false);
    setIsEditModalOpen(true);
  };

  // Submit edits
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setEditError("");

    const hasEmptySubject = editAssignments.some(a => !a.subject.trim());
    if (hasEmptySubject) {
      setEditError("Please specify a subject for all classroom assignments.");
      return;
    }

    setIsEditLoading(true);

    try {
      const teacherRef = doc(db, "users", editingTeacher.id);
      const savedAssignments = editAssignments.map(a => ({
          grade: a.grade || a.gradeLevel || "Grade 1",
          gradeLevel: a.grade || a.gradeLevel || "Grade 1",
          subject: a.subject.trim(),
          startTime: a.startTime || "09:00",
          endTime: a.endTime || "10:00",
          daysOfWeek: a.daysOfWeek || ["Monday", "Wednesday", "Friday"]
      }));
      if (isGameClassAccessSyncEnabled) {
        const { ambiguous } = await reconcileGameClassAccess(db, user, editingTeacher.id, savedAssignments);
        if (ambiguous) toast.warning("Classes with duplicate grade and subject are unavailable in Game Maker.");
      } else {
        await updateDoc(teacherRef, { assignments: savedAssignments });
      }

      setEditSuccess(true);
      invalidateTeachersCache();
      setTimeout(() => {
        setIsEditModalOpen(false);
        setEditingTeacher(null);
        setEditAssignments([]);
        setEditSuccess(false);
        setIsEditLoading(false);
        loadData({ refreshTeachers: true, refreshStudents: false });
      }, 1200);

    } catch (err) {
      setIsEditLoading(false);
      setEditError(err.message || "Failed to save updated assignments.");
    }
  };

  const handleSyncFaculty = async () => {
    if (user?.role !== "admin" || reconcilingGameTeacher || !isGameClassAccessSyncEnabled) return;
    if (!await confirmDialog({
      title: "Reconcile all teachers?",
      message: "Sync every teacher, including those hidden by search. Removed or duplicate assignments lose hosting access and any affected live games will end. Keep this tab open until the sync finishes.",
      confirmText: "Reconcile all teachers",
    })) return;
    setReconcilingGameTeacher("all");
    setSyncSummary(null);
    try {
      await reconcileAllTeachers(db, user, setSyncSummary);
    } catch (error) {
      toast.error("Could not load teachers. " + error.message);
    } finally {
      setReconcilingGameTeacher(null);
    }
  };

  const handleReconcileGameAccess = async (teacherId) => {
    if (user?.role !== "admin" || reconcilingGameTeacher) return;
    if (!isGameClassAccessSyncEnabled) {
      toast.info("Game Maker sync is off until the Firebase access rules are configured.");
      return;
    }
    setReconcilingGameTeacher(teacherId);
    try {
      const { ambiguous } = await reconcileGameClassAccess(db, user, teacherId);
      if (ambiguous) {
        toast.warning("Game Maker access synced. Classes with duplicate grade and subject are unavailable.");
      } else {
        toast.success("Game Maker access is up to date.");
      }
    } catch (error) {
      toast.error(`Game Maker access could not be synced. ${error.message}`);
    } finally {
      setReconcilingGameTeacher(null);
    }
  };

  // Graceful Teacher Deletion with Student Enrollment Cleanup
  const handleDeleteTeacher = async (teacherId, teacherName) => {
    const confirmed = await confirmDialog({
      title: "Delete Teacher?",
      message: `Are you sure you want to delete teacher ${teacherName}? This will clean up their class enrollments from student profiles without deleting student accounts.`,
      confirmText: "Delete Teacher",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      const qStuds = query(collection(db, "users"), where("role", "==", "student"));
      const snapStuds = await getDocs(qStuds);

      const updatePromises = snapStuds.docs.map(async (docSnap) => {
        const student = docSnap.data();
        const enrolledClasses = student.enrolledClasses || [];
        const enrolledTeachers = student.enrolledTeachers || [];

        const hasTeacherTag = enrolledClasses.some(tag => tag.startsWith(`${teacherId}_`));
        const hasTeacherUid = enrolledTeachers.includes(teacherId);

        if (hasTeacherTag || hasTeacherUid) {
          const cleanedClasses = enrolledClasses.filter(tag => !tag.startsWith(`${teacherId}_`));
          const cleanedTeachers = enrolledTeachers.filter(uid => uid !== teacherId);

          await updateDoc(doc(db, "users", student.id), {
            enrolledClasses: cleanedClasses,
            enrolledTeachers: cleanedTeachers
          });
        }
      });

      await Promise.all(updatePromises);
      await deleteDoc(doc(db, "users", teacherId));
      invalidateTeachersCache();
      invalidateStudentsCache();
      toast.success(`Teacher ${teacherName} deleted and student enrollments cleaned up.`);
      loadData({ refreshTeachers: true, refreshStudents: true });
    } catch (err) {
      toast.error("Failed to delete teacher and clean up student enrollments: " + err.message);
    }
  };

  // Admin Permanent Student Deletion (with Cascading Submission Cleanup)
  const handleDeleteStudent = async (studentId, studentName) => {
    const confirmed = await confirmDialog({
      title: "Delete Student Permanently?",
      message: `Are you sure you want to PERMANENTLY delete student ${studentName || 'this student'}? This will remove their record and all their submissions from the database.`,
      confirmText: "Delete Permanently",
      type: "danger"
    });
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "users", studentId));

      const diarySnap = await getDocs(query(collection(db, "diaries"), where("studentId", "==", studentId)));
      const diaryDeletes = diarySnap.docs.map(d => deleteDoc(d.ref));

      const vocabSnap = await getDocs(query(collection(db, "vocab_submissions"), where("studentId", "==", studentId)));
      const vocabDeletes = vocabSnap.docs.map(v => deleteDoc(v.ref));

      await Promise.all([...diaryDeletes, ...vocabDeletes]);
      invalidateStudentsCache();
      invalidateAdminStatsCache();
      toast.success(`Student ${studentName || ''} deleted successfully.`);
      loadData({ refreshTeachers: false, refreshStudents: true });
    } catch (err) {
      toast.error("Failed to delete student document: " + err.message);
    }
  };

  // Clean up ghost submissions left over from deleted or unassigned students
  const handleCleanGhostSubmissions = async () => {
    const confirmed = await confirmDialog({
      title: "Clean Up Ghost Submissions?",
      message: "Clean up ghost submissions from deleted or unassigned student accounts?",
      confirmText: "Clean Up",
      type: "warning"
    });
    if (!confirmed) return;

    try {
      const activeStudentIds = new Set(students.map(s => s.id));

      const orphanDiaries = pendingDiariesList.filter(d => 
        !d.studentId || !activeStudentIds.has(d.studentId) || !d.mathTeacherId || d.mathTeacherId === "unassigned" || !teachers.some(t => t.id === d.mathTeacherId)
      );

      const orphanVocabs = pendingVocabList.filter(v => {
        const hasTeacher = teachers.some(t => {
          const slugs = (t.assignments || []).map(a => {
            const g = a.grade || a.gradeLevel || "Grade 1";
            return `${g.replace(/\s+/g, '-').toLowerCase()}-${a.subject.replace(/\s+/g, '-').toLowerCase()}`;
          });
          return v.teacherId === t.id || (v.classId && slugs.includes(v.classId));
        });
        return !v.studentId || !activeStudentIds.has(v.studentId) || !hasTeacher;
      });

      const purgePromises = [
        ...orphanDiaries.map(d => deleteDoc(doc(db, "diaries", d.id))),
        ...orphanVocabs.map(v => deleteDoc(doc(db, "vocab_submissions", v.id)))
      ];

      await Promise.all(purgePromises);
      invalidateCache(ADMIN_COMPLIANCE_CACHE_KEY);
      invalidateCache(ADMIN_PENDING_COUNTS_CACHE_KEY);
      await loadComplianceData(true);
      toast.success(`Cleaned up ${purgePromises.length} ghost submission(s)!`);
    } catch (err) {
      toast.error("Failed to clean up ghost submissions: " + err.message);
    }
  };

  // Open Bulk Reassign Student Modal
  const handleOpenReassignModal = async (student) => {
    if (!hasLoadedTeachers) {
      await ensureTeachersLoaded(false);
    }
    setReassigningStudent(student);
    setSelectedClasses(Array.isArray(student.enrolledClasses) ? [...student.enrolledClasses] : []);
    setReassignClassSearchQuery("");
    setReassignError("");
    setReassignSuccess(false);
    setIsReassignModalOpen(true);
  };

  const handleReassignSubmit = async (e) => {
    e.preventDefault();
    setReassignError("");

    if (selectedClasses.length === 0) {
      setReassignError("Please select at least one classroom assignment to enroll.");
      return;
    }

    setIsReassignLoading(true);

    try {
      // Find all associated teacher IDs for selected classes
      const masterClasses = [];
      teachers.forEach(t => {
        (t.assignments || []).forEach(asg => {
          const gradeVal = asg.gradeLevel || asg.grade || "Grade 1";
          const classSlug = `${gradeVal.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
          const classTag = `${t.id || t.uid}_${classSlug}`;
          masterClasses.push({ classTag, teacherId: t.id || t.uid });
        });
      });

      const selectedTeacherIds = masterClasses
        .filter(c => selectedClasses.includes(c.classTag))
        .map(c => c.teacherId);

      const studentRef = doc(db, "users", reassigningStudent.id);

      await updateDoc(studentRef, {
        enrolledClasses: arrayUnion(...selectedClasses),
        ...(selectedTeacherIds.length > 0 ? { enrolledTeachers: arrayUnion(...selectedTeacherIds) } : {})
      });

      setReassignSuccess(true);
      invalidateStudentsCache();
      setTimeout(() => {
        setIsReassignModalOpen(false);
        setReassigningStudent(null);
        setSelectedClasses([]);
        setReassignSuccess(false);
        setIsReassignLoading(false);
        loadData({ refreshTeachers: false, refreshStudents: true });
      }, 1200);
    } catch (err) {
      setIsReassignLoading(false);
      setReassignError(err.message || "Failed to enroll student in selected classes.");
    }
  };

  const unassignedStudentsList = students.filter(s => s.role === "student" && (!s.enrolledClasses || s.enrolledClasses.length === 0));

  // Format clean class name (e.g. "uid_grade-8-math" -> "Grade 8")
  const formatCleanClassName = (rawClassId) => {
    if (!rawClassId) return "Classroom";
    let slug = rawClassId.includes("_") ? rawClassId.split("_").pop() : rawClassId;
    
    const gradeMatch = slug.match(/grade-?\d+/i);
    if (gradeMatch) {
      const num = gradeMatch[0].match(/\d+/);
      return num ? `Grade ${num[0]}` : "Grade Level";
    }

    const eslMatch = slug.match(/^(e|m|h)\d+/i);
    if (eslMatch) {
      return eslMatch[0].toUpperCase();
    }

    const clean = slug
      .replace(/-(math|english|reading|science|social-science|history|filipino|mapeh|values)/gi, "")
      .replace(/-/g, " ");
    return clean.replace(/\b\w/g, l => l.toUpperCase());
  };

  // Extract readable subject name from exam metadata using Canonical Subjects Dictionary & Classroom Lookup
  const extractSubjectName = (exam, sub) => {
    // 0. Explicit specificSubject property from Exam Builder or submission
    const explicitSpecific = exam?.specificSubject || sub?.specificSubject;
    if (explicitSpecific && typeof explicitSpecific === "string" && explicitSpecific.trim()) {
      const trimmed = explicitSpecific.trim();
      const canonicalMatch = CANONICAL_SUBJECTS.find(cs => 
        cs.name.toLowerCase() === trimmed.toLowerCase() || 
        cs.keywords.some(kw => trimmed.toLowerCase().includes(kw))
      );
      if (canonicalMatch) return canonicalMatch.name;
      return trimmed;
    }

    // 1. Direct explicit subject property from exam or submission (Highest Metadata Priority)
    const rawSubj = exam?.subject || sub?.subject;
    if (rawSubj && typeof rawSubj === "string" && rawSubj.trim()) {
      const trimmed = rawSubj.trim();
      const canonicalMatch = CANONICAL_SUBJECTS.find(cs => 
        cs.name.toLowerCase() === trimmed.toLowerCase() || 
        cs.keywords.some(kw => {
          const kwRegex = new RegExp(`\\b${kw.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i');
          return kwRegex.test(trimmed);
        })
      );
      if (canonicalMatch) return canonicalMatch.name;
      return trimmed;
    }

    // 2. Exam Title Inspection
    const examTitle = (exam?.title || sub?.examTitle || "").toLowerCase();
    for (const cs of CANONICAL_SUBJECTS) {
      // Disambiguation: Never match pure "Science" if title indicates "Social Science", "TLE", or "Araling Panlipunan"
      if (cs.name === "Science" && (examTitle.includes("social") || examTitle.includes("tle") || examTitle.includes("ap") || examTitle.includes("history"))) {
        continue;
      }
      if (cs.keywords.some(kw => {
        const regex = new RegExp(`\\b${kw.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b|\\(${kw}\\)`, 'i');
        return regex.test(examTitle) || examTitle.includes(kw);
      })) {
        return cs.name;
      }
    }

    // 3. Search Canonical Subjects in Classroom Slug & Teacher Assignments
    const rawClassId = sub?.classId || exam?.classId || "";
    const teacherId = exam?.teacherId || sub?.teacherId || (rawClassId.includes("_") ? rawClassId.split("_")[0] : "");
    const slug = rawClassId.includes("_") ? rawClassId.split("_").pop() : rawClassId;
    const cleanSlug = (slug || "").toLowerCase().replace(/[^a-z0-9]/g, " ");

    let teacherAsgsText = "";
    if (teacherId && teachers.length > 0) {
      const teacher = teachers.find(t => t.id === teacherId || t.uid === teacherId);
      if (teacher && Array.isArray(teacher.assignments)) {
        teacherAsgsText = teacher.assignments.map(a => `${a.grade || ""} ${a.subject || ""}`).join(" ").toLowerCase();
      }
    }

    const classroomText = `${cleanSlug} ${teacherAsgsText}`;
    for (const cs of CANONICAL_SUBJECTS) {
      // Disambiguation: Never match pure "Science" if classroom indicates "Social Science" or "TLE"
      if (cs.name === "Science" && (classroomText.includes("social") || classroomText.includes("tle") || classroomText.includes("ap") || classroomText.includes("history"))) {
        continue;
      }
      if (cs.keywords.some(kw => {
        const regex = new RegExp(`\\b${kw.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i');
        return regex.test(classroomText) || classroomText.includes(kw);
      })) {
        return cs.name;
      }
    }

    // 4. Parentheses in Exam Title (e.g. "1st Monthly Examination: Grade 12 (Special Subject)" -> "Special Subject")
    const title = exam?.title || sub?.examTitle || "";
    const parenMatch = title.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1].trim()) {
      return parenMatch[1].trim();
    }

    // 5. Clean Classroom Slug fallback
    if (rawClassId) {
      const parts = slug.split("-").filter(p => !p.match(/^grade\d*$/i) && !p.match(/^\d+$/));
      if (parts.length > 0) {
        return parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
      }
    }

    return title || "General Subject";
  };

  // Helper to match arbitrary subject text against a known subject slot key
  const isSubjectMatchingSlot = (subjStr, slotKey) => {
    if (!subjStr || !slotKey) return false;
    const s = subjStr.toLowerCase().trim();
    const k = slotKey.toLowerCase().trim();
    if (s === k) return true;

    if (k === "mapeh" || k === "pe" || k.includes("physical education")) {
      return (s.includes("mapeh") || s.includes("pe & health") || s.includes("pe and health") || s.includes("physical education") || s.includes("hope") || s.includes("music") || s.includes("arts") || s.includes("pe 1") || s.includes("pe 3") || /\bpe\b/i.test(s)) && !s.includes("math");
    }
    if (k === "values" || k.includes("diss") || k.includes("diass") || k.includes("applied social")) {
      return s.includes("values") || /\besp\b/i.test(s) || s.includes("edukasyon sa pagpapakatao") || s.includes("discipline ideas in social") || s.includes("disciplines & ideas in the applied") || s.includes("applied social") || /\bdiss\b/i.test(s) || /\bdiass\b/i.test(s) || s.includes("character") || s.includes("ethics") || s.includes("moral") || /\bclve\b/i.test(s);
    }
    if (k === "tle" || k.includes("empowerment") || k.includes("media") || k.includes("mil")) {
      return /\btle\b/i.test(s) || s.includes("technology") || s.includes("livelihood") || s.includes("empowerment") || s.includes("media and information") || s.includes("media & information") || /\bmil\b/i.test(s) || /\bict\b/i.test(s) || s.includes("computer") || /\bepp\b/i.test(s);
    }
    if (k === "literature" || k.includes("politics") || k.includes("21st century") || k.includes("literacy")) {
      return s.includes("literature") || /\blit\b/i.test(s) || s.includes("philippine politics") || s.includes("politics and governance") || s.includes("politics") || /\bppg\b/i.test(s) || s.includes("21st century") || s.includes("literacy from the philippines") || s.includes("contemporary arts") || s.includes("panitikan");
    }
    if (k === "english") {
      return (s.includes("english") || s.includes("language arts")) && !s.includes("literature") && !s.includes("reading") && !s.includes("grammar") && !s.includes("speaking") && !s.includes("vocabulary") && !s.includes("21st century");
    }
    if (k === "social science") {
      if (s.includes("mapeh") || s.includes("music") || s.includes("arts") || /\bpe\b/i.test(s) || s.includes("physical education")) return false;
      return (s.includes("social") || s.includes("history") || s.includes("araling panlipunan") || /\bap\b/i.test(s) || s.includes("kasaysayan") || s.includes("civics") || s.includes("economics") || /\bucsp\b/i.test(s)) && !s.includes("values") && !s.includes("discipline ideas in social") && !s.includes("applied social");
    }
    if (k === "science") {
      return (s.includes("science") || s.includes("biology") || s.includes("physics") || s.includes("chemistry") || s.includes("earth science")) && !s.includes("social") && !s.includes("tle") && !/\bap\b/i.test(s) && !s.includes("history");
    }
    if (k === "math") {
      return (s.includes("math") || s.includes("algebra") || s.includes("geometry") || s.includes("calculus") || s.includes("statistics") || s.includes("trigonometry")) && !s.includes("mapeh") && !/\bpe\b/i.test(s);
    }
    if (k === "reading") {
      return s.includes("reading") || s.includes("comprehension");
    }
    if (k === "grammar") {
      return s.includes("grammar") || s.includes("structure");
    }
    if (k === "speaking") {
      return s.includes("speaking") || s.includes("oral") || s.includes("speech");
    }
    if (k === "vocabulary") {
      return s.includes("vocabulary") || s.includes("vocab") || s.includes("word bank");
    }

    return false;
  };

  // Check if an exam or submission matches a specific pillar subject column
  const isExamMatchingSubject = (exam, sub, targetSubject) => {
    if (!targetSubject) return false;
    const ts = targetSubject.toLowerCase().trim();

    const rawSubj = (exam?.subject || sub?.subject || "").toLowerCase().trim();
    const spec = (exam?.specificSubject || sub?.specificSubject || "").toLowerCase().trim();
    const rawClassId = (exam?.classId || sub?.classId || "").toLowerCase();
    const slug = rawClassId.includes("_") ? rawClassId.split("_").slice(1).join("_") : rawClassId;
    const cleanSlug = slug.replace(/[^a-z0-9]/g, " ");
    const title = (exam?.title || sub?.examTitle || sub?.title || "").toLowerCase();
    const allContext = `${rawSubj} ${spec} ${cleanSlug} ${title}`;

    // Disambiguation Guard 1: Pure Science vs Social Science & TLE
    if (ts === "science" || ts === "sci") {
      if (allContext.includes("social") || /\bap\b/i.test(allContext) || allContext.includes("history") || allContext.includes("araling") || allContext.includes("tle") || allContext.includes("technology")) {
        return false;
      }
    }

    // Disambiguation Guard 2: Social Science vs Pure Science, Values & MAPEH
    if (ts === "social science" || ts === "social studies" || ts === "social") {
      if (allContext.includes("mapeh") || allContext.includes("music") || allContext.includes("arts") || /\bpe\b/i.test(allContext) || allContext.includes("physical education")) {
        return false;
      }
      if (!allContext.includes("social") && !allContext.includes("history") && !allContext.includes("araling") && !/\bap\b/i.test(allContext) && !allContext.includes("kasaysayan") && !allContext.includes("civics") && !allContext.includes("economics") && !/\bucsp\b/i.test(allContext)) {
        return false;
      }
      if (allContext.includes("values") || /\besp\b/i.test(allContext) || allContext.includes("edukasyon sa pagpapakatao") || /\bclve\b/i.test(allContext)) {
        return false;
      }
    }

    // Disambiguation Guard 3: English vs Literature
    if (ts === "english") {
      if (allContext.includes("literature") || allContext.includes("21st century") || allContext.includes("contemporary arts") || allContext.includes("philippine politics")) {
        return false;
      }
    }

    // Disambiguation Guard 4: Math vs MAPEH
    if (ts === "math" || ts === "mathematics") {
      if (allContext.includes("mapeh") || allContext.includes("music") || allContext.includes("arts") || /\bpe\b/i.test(allContext) || allContext.includes("health")) {
        return false;
      }
    }

    // Disambiguation Guard 5: MAPEH vs Social Science / Math
    if (ts === "mapeh" || ts === "pe" || ts.includes("physical education")) {
      if (allContext.includes("social science") || allContext.includes("history") || allContext.includes("math")) {
        return false;
      }
    }

    // Priority 1: Direct subject property on exam doc or submission (e.g. from dedicated class)
    if (rawSubj) {
      if (rawSubj === ts) return true;
      if (isSubjectMatchingSlot(rawSubj, targetSubject)) return true;
    }

    // Priority 2: Exact specificSubject property on exam doc or submission
    if (spec) {
      if (spec === ts) return true;
      if (isSubjectMatchingSlot(spec, targetSubject)) return true;
    }

    // Priority 3: Classroom slug from classId
    if (cleanSlug) {
      if (isSubjectMatchingSlot(cleanSlug, targetSubject)) return true;
    }

    // Priority 4: Title keywords
    if (title) {
      if (isSubjectMatchingSlot(title, targetSubject)) return true;
    }

    // Priority 5: Fallback to extractSubjectName
    const extracted = extractSubjectName(exam, sub);
    if (extracted && isSubjectMatchingSlot(extracted, targetSubject)) return true;

    return false;
  };

  // Compute processed and filtered academic performance reports
  const uniqueGradeLevels = ["All", ...new Set(students.map(s => s.grade || s.gradeLevel).filter(Boolean))];
  const uniqueCommunities = [
    "All",
    ...Array.from(
      new Set(
        students
          .map(s => (s.communityName || s.communityCenter || s.community || "").trim())
          .filter(c => c && !c.toLowerCase().includes("laos"))
      )
    ).sort((a, b) => a.localeCompare(b))
  ];
  const termOptions = ["All", ...TRIMESTER_TERM_LABELS];

  const getGradeNum = (gradeStr) => {
    const match = (gradeStr || "").toString().match(/\d+/);
    return match ? parseInt(match[0], 10) : 0;
  };

  const getEslGradeRank = (gradeStr) => {
    if (!gradeStr) return 0;
    const s = gradeStr.toUpperCase().trim();
    const num = parseInt(s.replace(/\D/g, "") || "0", 10);
    if (s.startsWith("H")) return 30 + num;
    if (s.startsWith("M")) return 20 + num;
    if (s.startsWith("E")) return 10 + num;
    return num;
  };

  const matchExamGrade = (exam, studentGrade) => {
    if (!exam || !studentGrade) return false;
    const sGradeClean = studentGrade.toLowerCase().replace(/[\s-]/g, "");
    
    if (exam.grade) {
      const eGradeClean = exam.grade.toLowerCase().replace(/[\s-]/g, "");
      if (eGradeClean === sGradeClean) return true;
    }
    
    const sNumMatch = studentGrade.match(/\d+/);
    if (sNumMatch && studentGrade.toLowerCase().includes("grade")) {
      const sNum = sNumMatch[0];
      const examGrade = (exam.grade || "").toLowerCase();
      const examClassId = (exam.classId || "").toLowerCase();
      const examTitle = (exam.title || "").toLowerCase();

      // Strict regex matching for grade number: e.g. "grade 1" must not match "grade 10" or "grade 11"
      const strictGradeRegex = new RegExp(`(^|[^a-z0-9])grade[\\s_-]?${sNum}([^0-9]|$)`, 'i');
      if (strictGradeRegex.test(examGrade) || strictGradeRegex.test(examClassId) || strictGradeRegex.test(examTitle)) {
        return true;
      }
    }

    return false;
  };

  // Group and resolve exams for a grade level within a Pillar (returns lists so All Categories aggregates all exams in the Term)
  const getPillarExamListsForGrade = (gradeLevel, pillar, filteredExamsList) => {
    const effectiveAddedSubject = getEffectiveAddedSubject(gradeLevel, pillar);

    const candidateExams = (filteredExamsList || []).filter(ex => {
      if (!matchExamGrade(ex, gradeLevel)) return false;
      const isCore = isExamMatchingSubject(ex, null, pillar.core);
      const isAdded = isExamMatchingSubject(ex, null, effectiveAddedSubject) || isExamMatchingSubject(ex, null, pillar.added);
      return isCore || isAdded;
    });

    const coreExams = [];
    const addedExams = [];
    const seenCoreIds = new Set();
    const seenAddedIds = new Set();

    candidateExams.forEach(e => {
      const eId = e.firestoreId || e.id || `${e.title}_${e.category}`;
      const rawSubj = (e.subject || "").trim();
      const spec = (e.specificSubject || "").toLowerCase().trim();
      const coreLower = pillar.core.toLowerCase();
      const addedLower = pillar.added.toLowerCase();
      const effLower = effectiveAddedSubject.toLowerCase();

      const explicitCore =
        (rawSubj && rawSubj.toLowerCase() === coreLower) ||
        spec === coreLower ||
        (isExamMatchingSubject(e, null, pillar.core) && !isExamMatchingSubject(e, null, effectiveAddedSubject) && !isExamMatchingSubject(e, null, pillar.added));

      const explicitAdded =
        (rawSubj && (rawSubj.toLowerCase() === addedLower || rawSubj.toLowerCase() === effLower || isSubjectMatchingSlot(rawSubj, pillar.added))) ||
        spec === addedLower ||
        spec === effLower ||
        isSubjectMatchingSlot(spec, pillar.added) ||
        ((isExamMatchingSubject(e, null, effectiveAddedSubject) || isExamMatchingSubject(e, null, pillar.added)) && !isExamMatchingSubject(e, null, pillar.core));

      if (explicitCore && !seenCoreIds.has(eId)) {
        seenCoreIds.add(eId);
        coreExams.push(e);
      } else if (explicitAdded && !seenAddedIds.has(eId)) {
        seenAddedIds.add(eId);
        addedExams.push(e);
      } else if (isExamMatchingSubject(e, null, pillar.core) && !seenCoreIds.has(eId)) {
        seenCoreIds.add(eId);
        coreExams.push(e);
      } else if ((isExamMatchingSubject(e, null, effectiveAddedSubject) || isExamMatchingSubject(e, null, pillar.added)) && !seenAddedIds.has(eId)) {
        seenAddedIds.add(eId);
        addedExams.push(e);
      }
    });

    return { coreExams, addedExams, effectiveAddedSubject };
  };

  // 1. Filtered exams by selected Category and Term (with authoritative legacy Term mapping)
  const filteredExams = React.useMemo(() => {
    return academicExams.filter(exam => {
      if (!doesExamCategoryMatchFilter(exam.category, reportFilterExamCategory)) return false;
      const resolvedTerm = resolveExamTermLabel(exam, academicCalendar);
      if (!doesTermMatchFilter(resolvedTerm, reportFilterQuarter)) return false;
      const classIdStr = (exam.classId || "").toLowerCase();
      const titleStr = (exam.title || "").toLowerCase();
      const commStr = (exam.community || "").toLowerCase();
      if (classIdStr.includes("laos") || titleStr.includes("laos") || commStr.includes("laos")) return false;
      return true;
    });
  }, [academicExams, reportFilterExamCategory, reportFilterQuarter, academicCalendar]);

  // 2. Dynamic Subject Extraction segregated into Standard and ESL
  const { standardSubjects, eslSubjects } = React.useMemo(() => {
    const stdSet = new Set();
    const eslSet = new Set();

    filteredExams.forEach(exam => {
      const sName = extractSubjectName(exam);
      const isEsl = exam.grade 
        ? !exam.grade.toLowerCase().includes("grade") 
        : (exam.classId && /^(e|m|h)\d+/i.test(exam.classId.split("_").pop() || ""));
      
      if (isEsl) {
        eslSet.add(sName);
      } else {
        stdSet.add(sName);
      }
    });

    const sortSubjects = (subjSet) => {
      return Array.from(subjSet).map(name => {
        const canonical = CANONICAL_SUBJECTS.find(cs => cs.name.toLowerCase() === name.toLowerCase());
        return {
          name,
          order: canonical ? canonical.order : 99
        };
      }).sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.name.localeCompare(b.name);
      }).map(s => s.name);
    };

    return {
      standardSubjects: sortSubjects(stdSet),
      eslSubjects: sortSubjects(eslSet)
    };
  }, [filteredExams]);

  // --- 1ST MONTHLY EXAM HISTORICAL ADAPTER (OPTION B) ---
  const identify1stMonthlySubject = (examTitle, examSubj, examClassId) => {
    const t = (examTitle || "").toLowerCase();
    const s = (examSubj || "").toLowerCase();
    const c = (examClassId || "").toLowerCase();

    // 1. Added subjects first (to prevent parent host classroom collisions)
    if (t.includes("mapeh") || t.includes("physical education") || t.includes("pe & health") || t.includes("pe and health") || t.includes("hope") || t.includes("health") || t.includes("music") || t.includes("arts") || /\bpe\b/i.test(t)) {
      return "MAPEH";
    }
    if (t.includes("tle") || t.includes("empowerment") || t.includes("mil") || t.includes("media and information") || t.includes("technology") || t.includes("livelihood") || t.includes("ict") || t.includes("epp")) {
      return "TLE";
    }
    if (t.includes("values") || t.includes("esp") || t.includes("diass") || t.includes("diss") || t.includes("edukasyon sa pagpapakatao") || t.includes("character") || t.includes("clve")) {
      return "Values";
    }
    if (t.includes("literature") || t.includes("lit") || t.includes("politics") || t.includes("ppg") || t.includes("21st century") || t.includes("contemporary arts") || t.includes("panitikan")) {
      return "Literature";
    }

    // 2. Core subjects
    if (t.includes("english") || s === "english" || c.includes("english")) {
      return "English";
    }
    if (t.includes("social science") || t.includes("social studies") || t.includes("history") || t.includes("araling") || t.includes("kasaysayan") || t.includes("civics") || t.includes("economics") || s.includes("social") || c.includes("social")) {
      return "Social Science";
    }
    if (t.includes("science") || t.includes("biology") || t.includes("physics") || t.includes("chemistry") || s === "science" || c.includes("science")) {
      return "Science";
    }
    if (t.includes("math") || t.includes("mathematic") || t.includes("algebra") || t.includes("geometry") || t.includes("calculus") || s === "math" || c.includes("math")) {
      return "Math";
    }

    return null;
  };

  const identify1stMonthlyEslSubject = (examTitle, examSubj, examClassId) => {
    const t = (examTitle || "").toLowerCase();
    const s = (examSubj || "").toLowerCase();
    const c = (examClassId || "").toLowerCase();

    // 1. Added subjects first (to prevent parent class collision)
    if (t.includes("mapeh") || t.includes("physical education") || /\bpe\b/i.test(t) || t.includes("health") || t.includes("music") || t.includes("arts")) {
      return "MAPEH";
    }
    if (t.includes("tle") || t.includes("technology") || t.includes("livelihood") || t.includes("ict") || t.includes("computer")) {
      return "TLE";
    }
    if (t.includes("values") || t.includes("esp") || t.includes("character") || t.includes("ethics") || t.includes("moral")) {
      return "Values";
    }
    if (t.includes("literature") || t.includes("lit") || t.includes("world explorer") || t.includes("explorer")) {
      return "Literature";
    }

    // 2. Core ESL subjects
    if (t.includes("reading") || s.includes("reading") || c.includes("reading")) {
      return "Reading";
    }
    if (t.includes("grammar") || s.includes("grammar") || c.includes("grammar")) {
      return "Grammar";
    }
    if (t.includes("speaking") || s.includes("speaking") || c.includes("speaking")) {
      return "Speaking";
    }
    if (t.includes("vocabulary") || t.includes("vocab") || s.includes("vocabulary") || c.includes("vocabulary")) {
      return "Vocabulary";
    }

    return null;
  };

  const resolve1stMonthlyStandardScores = (student, examsMap, allSubs, gLevel) => {
    const sId = student.id || student.uid || "";
    const stSubs = (allSubs || []).filter(s => 
      (s.studentId === sId || s.studentId === student.uid || s.studentId === student.id) &&
      (s.category === "1st Monthly Exam" || (!s.category && examsMap[s.examId]?.category === "1st Monthly Exam"))
    );

    const subjectScores = {};
    const percentages = [];

    // Match direct submissions
    stSubs.forEach(sub => {
      const ex = examsMap[sub.examId];
      const slot = identify1stMonthlySubject(sub.examTitle || ex?.title, sub.subject || ex?.subject, sub.classId || ex?.classId);
      if (slot && !subjectScores[slot]) {
        const objScore = sub.objScore !== undefined ? Number(sub.objScore) : (sub.score !== undefined ? Number(sub.score) : 0);
        const subjScore = sub.subjScore !== undefined ? Number(sub.subjScore) : 0;
        const earnedScore = (sub.objScore !== undefined || sub.subjScore !== undefined) ? (objScore + subjScore) : (Number(sub.score) || 0);
        const maxScore = Number(sub.maxScore || ex?.maxScore) > 0 ? Number(sub.maxScore || ex?.maxScore) : (earnedScore > 30 ? 40 : 30);
        const percentage = maxScore > 0 ? Math.round((earnedScore / maxScore) * 100) : 0;

        subjectScores[slot] = {
          hasScore: true,
          earnedScore,
          maxScore,
          percentage,
          objScore,
          subjScore,
          examTitle: sub.examTitle || ex?.title || slot,
          effectiveLabel: getEffectiveAddedSubject(gLevel, slot)
        };
      }
    });

    // Pairing fallback: if Added subject has no separate exam, extract from parent Core's EV (subjScore)
    const coreAddedPairs = [
      { core: "English", added: "Literature" },
      { core: "Social Science", added: "Values" },
      { core: "Science", added: "TLE" },
      { core: "Math", added: "MAPEH" }
    ];

    coreAddedPairs.forEach(p => {
      if (!subjectScores[p.added] && subjectScores[p.core] && subjectScores[p.core].subjScore > 0) {
        const coreSc = subjectScores[p.core];
        const evScore = coreSc.subjScore;
        const addedMax = Math.round(coreSc.maxScore / 2) || 20;
        const addedPct = addedMax > 0 ? Math.round((evScore / addedMax) * 100) : 0;

        subjectScores[p.added] = {
          hasScore: true,
          earnedScore: evScore,
          maxScore: addedMax,
          percentage: addedPct,
          objScore: evScore,
          subjScore: 0,
          examTitle: `${coreSc.examTitle} (Integrated Added)`,
          effectiveLabel: getEffectiveAddedSubject(gLevel, p.added)
        };
      }
    });

    // Fill empty slots with { hasScore: false, noExam: true }
    const STANDARD_KEYS = ["English", "Social Science", "Science", "Math", "Literature", "Values", "TLE", "MAPEH"];
    STANDARD_KEYS.forEach(k => {
      if (subjectScores[k] && subjectScores[k].hasScore) {
        percentages.push(subjectScores[k].percentage);
      } else {
        subjectScores[k] = { hasScore: false, noExam: true };
      }
    });

    return { subjectScores, percentages };
  };

  const resolve1stMonthlyEslScores = (student, examsMap, allSubs, gLevel) => {
    const sId = student.id || student.uid || "";
    const stSubs = (allSubs || []).filter(s => 
      (s.studentId === sId || s.studentId === student.uid || s.studentId === student.id) &&
      (s.category === "1st Monthly Exam" || (!s.category && examsMap[s.examId]?.category === "1st Monthly Exam"))
    );

    const subjectScores = {};
    const percentages = [];

    stSubs.forEach(sub => {
      const ex = examsMap[sub.examId];
      const slot = identify1stMonthlyEslSubject(sub.examTitle || ex?.title, sub.subject || ex?.subject, sub.classId || ex?.classId);
      if (slot && !subjectScores[slot]) {
        const objScore = sub.objScore !== undefined ? Number(sub.objScore) : (sub.score !== undefined ? Number(sub.score) : 0);
        const subjScore = sub.subjScore !== undefined ? Number(sub.subjScore) : 0;
        const earnedScore = (sub.objScore !== undefined || sub.subjScore !== undefined) ? (objScore + subjScore) : (Number(sub.score) || 0);
        const maxScore = Number(sub.maxScore || ex?.maxScore) > 0 ? Number(sub.maxScore || ex?.maxScore) : (earnedScore > 30 ? 40 : 30);
        const percentage = maxScore > 0 ? Math.round((earnedScore / maxScore) * 100) : 0;

        subjectScores[slot] = {
          hasScore: true,
          earnedScore,
          maxScore,
          percentage,
          objScore,
          subjScore,
          examTitle: sub.examTitle || ex?.title || slot,
          effectiveLabel: slot
        };
      }
    });

    const ESL_KEYS = ["Reading", "Grammar", "Speaking", "Vocabulary", "Values", "MAPEH", "Literature", "TLE"];
    ESL_KEYS.forEach(k => {
      if (subjectScores[k] && subjectScores[k].hasScore) {
        percentages.push(subjectScores[k].percentage);
      } else {
        subjectScores[k] = { hasScore: false, noExam: true };
      }
    });

    return { subjectScores, percentages };
  };

  // 3. Processed and Segregated Student Pivot Data (Standard vs ESL)
  const { 
    standardStudents = [], 
    eslStudents = [], 
    standardDeficiencies = [], 
    eslDeficiencies = [] 
  } = React.useMemo(() => {
    const matchingStudents = students.filter(st => {
      if (st.role !== "student") return false;
      const gLevel = st.grade || st.gradeLevel || "Grade 1";
      const comm = st.communityName || st.communityCenter || st.community || "Main";
      const sName = st.internationalName || st.fullName || st.name || formatStudentName(st) || "Student";
      
      // Exclude Laos students from academic reports
      if (comm.toLowerCase().includes("laos") || (st.community || "").toLowerCase().includes("laos")) return false;

      if (reportFilterGrade !== "All" && gLevel !== reportFilterGrade) return false;
      if (reportFilterCommunity !== "All" && comm !== reportFilterCommunity) return false;
      if (reportSearchQuery.trim()) {
        const q = reportSearchQuery.toLowerCase();
        const matchName = sName.toLowerCase().includes(q);
        const matchCode = (st.studentCode || "").toLowerCase().includes(q);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });

    const stdRaw = [];
    const eslRaw = [];

    matchingStudents.forEach(st => {
      const gLevel = st.grade || st.gradeLevel || "Grade 1";
      if (gLevel.toLowerCase().includes("grade")) {
        stdRaw.push(st);
      } else {
        eslRaw.push(st);
      }
    });

    const is1stMonthly = reportFilterExamCategory === "1st Monthly Exam";
    const examsMap = {};
    if (is1stMonthly) {
      (academicExams || []).forEach(e => {
        if (e.id) examsMap[e.id] = e;
        if (e.firestoreId) examsMap[e.firestoreId] = e;
      });
    }

    const buildStandardStudentRow = (st) => {
      const sId = st.id || st.uid || "";
      const sName = st.internationalName || st.fullName || st.name || formatStudentName(st) || "Student";
      const sCode = st.studentCode || "";
      const gLevel = st.grade || st.gradeLevel || "Grade 1";
      const comm = st.communityName || st.communityCenter || st.community || "Main";

      if (is1stMonthly) {
        const { subjectScores, percentages } = resolve1stMonthlyStandardScores(st, examsMap, academicExamSubs, gLevel);
        const generalAverage = percentages.length > 0
          ? Math.round(percentages.reduce((sum, p) => sum + p, 0) / percentages.length)
          : 0;

        return {
          id: sId,
          studentName: sName,
          studentCode: sCode,
          gradeLevel: gLevel,
          community: comm,
          subjectScores,
          generalAverage,
          completedCount: percentages.length,
          totalSubjectsCount: 8
        };
      }

      const subjectScores = {};
      const percentages = [];

      STANDARD_PILLARS.forEach(pillar => {
        const { coreExams, addedExams, effectiveAddedSubject } = getPillarExamListsForGrade(gLevel, pillar, filteredExams);

        // Core Subject
        const coreScore = aggregateStudentExamScores(st, coreExams, academicExamSubs);
        subjectScores[pillar.core] = coreScore;
        if (coreScore.hasScore) {
          percentages.push(coreScore.percentage);
        }

        // Added Subject
        const addedScore = aggregateStudentExamScores(st, addedExams, academicExamSubs);
        addedScore.effectiveLabel = effectiveAddedSubject;
        subjectScores[pillar.added] = addedScore;
        if (addedScore.hasScore) {
          percentages.push(addedScore.percentage);
        }
      });

      const generalAverage = percentages.length > 0
        ? Math.round(percentages.reduce((sum, p) => sum + p, 0) / percentages.length)
        : 0;

      return {
        id: sId,
        studentName: sName,
        studentCode: sCode,
        gradeLevel: gLevel,
        community: comm,
        subjectScores,
        generalAverage,
        completedCount: percentages.length,
        totalSubjectsCount: 8
      };
    };

    const buildEslStudentRow = (st) => {
      const sId = st.id || st.uid || "";
      const sName = st.internationalName || st.fullName || st.name || formatStudentName(st) || "Student";
      const sCode = st.studentCode || "";
      const gLevel = st.grade || st.gradeLevel || "E1";
      const comm = st.communityName || st.communityCenter || st.community || "Main";

      if (is1stMonthly) {
        const { subjectScores, percentages } = resolve1stMonthlyEslScores(st, examsMap, academicExamSubs, gLevel);
        const generalAverage = percentages.length > 0
          ? Math.round(percentages.reduce((sum, p) => sum + p, 0) / percentages.length)
          : 0;

        return {
          id: sId,
          studentName: sName,
          studentCode: sCode,
          gradeLevel: gLevel,
          community: comm,
          subjectScores,
          generalAverage,
          completedCount: percentages.length,
          totalSubjectsCount: 8
        };
      }

      const subjectScores = {};
      const percentages = [];

      ESL_PILLARS.forEach(pillar => {
        const { coreExams, addedExams, effectiveAddedSubject } = getPillarExamListsForGrade(gLevel, pillar, filteredExams);

        // Core Subject (Reading, Grammar, Speaking, Vocabulary)
        const coreScore = aggregateStudentExamScores(st, coreExams, academicExamSubs);
        subjectScores[pillar.core] = coreScore;
        if (coreScore.hasScore) {
          percentages.push(coreScore.percentage);
        }

        // Added Subject (Values, MAPEH, Literature, TLE)
        const addedScore = aggregateStudentExamScores(st, addedExams, academicExamSubs);
        addedScore.effectiveLabel = effectiveAddedSubject;
        subjectScores[pillar.added] = addedScore;
        if (addedScore.hasScore) {
          percentages.push(addedScore.percentage);
        }
      });

      const generalAverage = percentages.length > 0
        ? Math.round(percentages.reduce((sum, p) => sum + p, 0) / percentages.length)
        : 0;

      return {
        id: sId,
        studentName: sName,
        studentCode: sCode,
        gradeLevel: gLevel,
        community: comm,
        subjectScores,
        generalAverage,
        completedCount: percentages.length,
        totalSubjectsCount: 8
      };
    };

    const findTeacherForSubjectAndGrade = (gradeStr, subjectStr, fallbackCoreSubject) => {
      if (!gradeStr || !subjectStr) return "Unassigned";
      let match = teachers.find(t => {
        const asgs = t.assignments || [];
        return asgs.some(a => {
          const aGrade = a.grade || a.gradeLevel || "";
          const aSubj = a.subject || "";
          return matchExamGrade({ grade: aGrade }, gradeStr) && isExamMatchingSubject(null, { subject: aSubj }, subjectStr);
        });
      });

      if (!match && fallbackCoreSubject) {
        match = teachers.find(t => {
          const asgs = t.assignments || [];
          return asgs.some(a => {
            const aGrade = a.grade || a.gradeLevel || "";
            const aSubj = a.subject || "";
            return matchExamGrade({ grade: aGrade }, gradeStr) && isExamMatchingSubject(null, { subject: aSubj }, fallbackCoreSubject);
          });
        });
      }

      if (!match) {
        const pillarPair = STANDARD_PILLARS.find(p => p.added.toLowerCase() === subjectStr.toLowerCase() || (subjectStr.toLowerCase() === "physical education" && p.added === "MAPEH"))
          || ESL_PILLARS.find(p => p.added.toLowerCase() === subjectStr.toLowerCase() || (subjectStr.toLowerCase() === "physical education" && p.added === "MAPEH"));
        if (pillarPair) {
          match = teachers.find(t => {
            const asgs = t.assignments || [];
            return asgs.some(a => {
              const aGrade = a.grade || a.gradeLevel || "";
              const aSubj = a.subject || "";
              return matchExamGrade({ grade: aGrade }, gradeStr) && isExamMatchingSubject(null, { subject: aSubj }, pillarPair.core);
            });
          });
        }
      }

      if (!match) {
        let matchingCore = null;
        for (const g of ["Grade 11", "Grade 12"]) {
          for (const [addedKey, shsName] of Object.entries(SHS_ADDED_SUBJECT_MAPPINGS[g] || {})) {
            if (shsName.toLowerCase() === subjectStr.toLowerCase() || subjectStr.toLowerCase().includes(shsName.toLowerCase())) {
              const p = STANDARD_PILLARS.find(sp => sp.added === addedKey);
              if (p) matchingCore = p.core;
            }
          }
        }
        if (matchingCore) {
          match = teachers.find(t => {
            const asgs = t.assignments || [];
            return asgs.some(a => {
              const aGrade = a.grade || a.gradeLevel || "";
              const aSubj = a.subject || "";
              return matchExamGrade({ grade: aGrade }, gradeStr) && isExamMatchingSubject(null, { subject: aSubj }, matchingCore);
            });
          });
        }
      }

      return match ? (match.fullName || match.name || match.email || "Assigned Teacher") : "Unassigned";
    };

    const buildStandardDeficiencyRow = (st) => {
      const sId = st.id || st.uid || "";
      const sName = st.internationalName || st.fullName || st.name || formatStudentName(st) || "Student";
      const sCode = st.studentCode || "";
      const gLevel = st.grade || st.gradeLevel || "Grade 1";
      const comm = st.communityName || st.communityCenter || st.community || "Main";

      const missingSubjects = [];
      const recordedSubjects = [];

      if (is1stMonthly) {
        const { subjectScores } = resolve1stMonthlyStandardScores(st, examsMap, academicExamSubs, gLevel);
        STANDARD_PILLARS.forEach(pillar => {
          const effectiveAdded = getEffectiveAddedSubject(gLevel, pillar);

          // Core
          const coreSc = subjectScores[pillar.core];
          if (coreSc && coreSc.hasScore) {
            recordedSubjects.push({ subject: pillar.core, pillar: pillar.core, type: "Core", score: coreSc });
          } else {
            missingSubjects.push({
              subject: pillar.core,
              pillar: pillar.core,
              type: "Core",
              teacherName: findTeacherForSubjectAndGrade(gLevel, pillar.core),
              reason: "Score unrecorded / pending"
            });
          }

          // Added
          const addedSc = subjectScores[pillar.added];
          if (addedSc && addedSc.hasScore) {
            recordedSubjects.push({ subject: effectiveAdded, pillar: pillar.core, type: "Added", score: addedSc });
          } else {
            missingSubjects.push({
              subject: effectiveAdded,
              pillar: pillar.core,
              type: "Added",
              teacherName: findTeacherForSubjectAndGrade(gLevel, effectiveAdded, pillar.core),
              reason: "Score unrecorded / pending"
            });
          }
        });

        return {
          id: sId,
          studentName: sName,
          studentCode: sCode,
          gradeLevel: gLevel,
          community: comm,
          completedCount: recordedSubjects.length,
          missingCount: missingSubjects.length,
          totalSubjectsCount: 8,
          missingSubjects,
          recordedSubjects,
          isFullyUnrecorded: recordedSubjects.length === 0
        };
      }

      STANDARD_PILLARS.forEach(pillar => {
        const { coreExams, addedExams, effectiveAddedSubject } = getPillarExamListsForGrade(gLevel, pillar, filteredExams);

        // Core Subject
        const coreScore = aggregateStudentExamScores(st, coreExams, academicExamSubs);
        if (coreScore.hasScore) {
          recordedSubjects.push({ subject: pillar.core, pillar: pillar.core, type: "Core", score: coreScore });
        } else {
          missingSubjects.push({
            subject: pillar.core,
            pillar: pillar.core,
            type: "Core",
            teacherName: findTeacherForSubjectAndGrade(gLevel, pillar.core),
            reason: coreScore.noExam ? "No exam scope created" : "Score unrecorded / pending"
          });
        }

        // Added Subject (Pair with Core Teacher)
        const addedScore = aggregateStudentExamScores(st, addedExams, academicExamSubs);
        if (addedScore.hasScore) {
          recordedSubjects.push({ subject: effectiveAddedSubject, pillar: pillar.core, type: "Added", score: addedScore });
        } else {
          missingSubjects.push({
            subject: effectiveAddedSubject,
            pillar: pillar.core,
            type: "Added",
            teacherName: findTeacherForSubjectAndGrade(gLevel, effectiveAddedSubject, pillar.core),
            reason: addedScore.noExam ? "No exam scope created" : "Score unrecorded / pending"
          });
        }
      });

      return {
        id: sId,
        studentName: sName,
        studentCode: sCode,
        gradeLevel: gLevel,
        community: comm,
        completedCount: recordedSubjects.length,
        missingCount: missingSubjects.length,
        totalSubjectsCount: 8,
        missingSubjects,
        recordedSubjects,
        isFullyUnrecorded: recordedSubjects.length === 0
      };
    };

    const buildEslDeficiencyRow = (st) => {
      const sId = st.id || st.uid || "";
      const sName = st.internationalName || st.fullName || st.name || formatStudentName(st) || "Student";
      const sCode = st.studentCode || "";
      const gLevel = st.grade || st.gradeLevel || "E1";
      const comm = st.communityName || st.communityCenter || st.community || "Main";

      const missingSubjects = [];
      const recordedSubjects = [];

      if (is1stMonthly) {
        const { subjectScores } = resolve1stMonthlyEslScores(st, examsMap, academicExamSubs, gLevel);
        ESL_PILLARS.forEach(pillar => {
          // Core
          const coreSc = subjectScores[pillar.core];
          if (coreSc && coreSc.hasScore) {
            recordedSubjects.push({ subject: pillar.core, pillar: pillar.core, type: "Core", score: coreSc });
          } else {
            missingSubjects.push({
              subject: pillar.core,
              pillar: pillar.core,
              type: "Core",
              teacherName: findTeacherForSubjectAndGrade(gLevel, pillar.core),
              reason: "Score unrecorded / pending"
            });
          }

          // Added
          const addedSc = subjectScores[pillar.added];
          if (addedSc && addedSc.hasScore) {
            recordedSubjects.push({ subject: pillar.added, pillar: pillar.core, type: "Added", score: addedSc });
          } else {
            missingSubjects.push({
              subject: pillar.added,
              pillar: pillar.core,
              type: "Added",
              teacherName: findTeacherForSubjectAndGrade(gLevel, pillar.added, pillar.core),
              reason: "Score unrecorded / pending"
            });
          }
        });

        return {
          id: sId,
          studentName: sName,
          studentCode: sCode,
          gradeLevel: gLevel,
          community: comm,
          completedCount: recordedSubjects.length,
          missingCount: missingSubjects.length,
          totalSubjectsCount: 8,
          missingSubjects,
          recordedSubjects,
          isFullyUnrecorded: recordedSubjects.length === 0
        };
      }

      ESL_PILLARS.forEach(pillar => {
        const { coreExams, addedExams, effectiveAddedSubject } = getPillarExamListsForGrade(gLevel, pillar, filteredExams);

        // Core Subject (Reading, Grammar, Speaking, Vocabulary)
        const coreScore = aggregateStudentExamScores(st, coreExams, academicExamSubs);
        if (coreScore.hasScore) {
          recordedSubjects.push({ subject: pillar.core, pillar: pillar.core, type: "Core", score: coreScore });
        } else {
          missingSubjects.push({
            subject: pillar.core,
            pillar: pillar.core,
            type: "Core",
            teacherName: findTeacherForSubjectAndGrade(gLevel, pillar.core),
            reason: coreScore.noExam ? "No exam scope created" : "Score unrecorded / pending"
          });
        }

        // Added Subject (Values, MAPEH, Literature, TLE -> Paired with Core teacher)
        const addedScore = aggregateStudentExamScores(st, addedExams, academicExamSubs);
        if (addedScore.hasScore) {
          recordedSubjects.push({ subject: effectiveAddedSubject, pillar: pillar.core, type: "Added", score: addedScore });
        } else {
          missingSubjects.push({
            subject: effectiveAddedSubject,
            pillar: pillar.core,
            type: "Added",
            teacherName: findTeacherForSubjectAndGrade(gLevel, effectiveAddedSubject, pillar.core),
            reason: addedScore.noExam ? "No exam scope created" : "Score unrecorded / pending"
          });
        }
      });

      return {
        id: sId,
        studentName: sName,
        studentCode: sCode,
        gradeLevel: gLevel,
        community: comm,
        completedCount: recordedSubjects.length,
        missingCount: missingSubjects.length,
        totalSubjectsCount: 8,
        missingSubjects,
        recordedSubjects,
        isFullyUnrecorded: recordedSubjects.length === 0
      };
    };

    const stdRows = stdRaw
      .map(st => buildStandardStudentRow(st))
      .filter(st => st.completedCount > 0)
      .sort((a, b) => {
        const gradeA = getGradeNum(a.gradeLevel);
        const gradeB = getGradeNum(b.gradeLevel);
        if (gradeB !== gradeA) return gradeB - gradeA;
        if (b.generalAverage !== a.generalAverage) return b.generalAverage - a.generalAverage;
        return a.studentName.localeCompare(b.studentName);
      });

    const eslRows = eslRaw
      .map(st => buildEslStudentRow(st))
      .filter(st => st.completedCount > 0)
      .sort((a, b) => {
        const rankA = getEslGradeRank(a.gradeLevel);
        const rankB = getEslGradeRank(b.gradeLevel);
        if (rankB !== rankA) return rankB - rankA;
        if (b.generalAverage !== a.generalAverage) return b.generalAverage - a.generalAverage;
        return a.studentName.localeCompare(b.studentName);
      });

    // When no exams exist yet for the selected Term + Category, report 0 pending deficiencies cleanly
    const noExamsCreatedYet = !is1stMonthly && filteredExams.length === 0;

    const stdDeficiencies = noExamsCreatedYet
      ? []
      : stdRaw
          .map(st => buildStandardDeficiencyRow(st))
          .filter(st => st.missingCount > 0)
          .sort((a, b) => {
            const gradeA = getGradeNum(a.gradeLevel);
            const gradeB = getGradeNum(b.gradeLevel);
            if (gradeB !== gradeA) return gradeB - gradeA;
            if (b.missingCount !== a.missingCount) return b.missingCount - a.missingCount;
            return a.studentName.localeCompare(b.studentName);
          });

    const eslDeficiencies = noExamsCreatedYet
      ? []
      : eslRaw
          .map(st => buildEslDeficiencyRow(st))
          .filter(st => st.missingCount > 0)
          .sort((a, b) => {
            const rankA = getEslGradeRank(a.gradeLevel);
            const rankB = getEslGradeRank(b.gradeLevel);
            if (rankB !== rankA) return rankB - rankA;
            if (b.missingCount !== a.missingCount) return b.missingCount - a.missingCount;
            return a.studentName.localeCompare(b.studentName);
          });

    return {
      standardStudents: stdRows,
      eslStudents: eslRows,
      standardDeficiencies: stdDeficiencies,
      eslDeficiencies: eslDeficiencies
    };
  }, [students, teachers, filteredExams, academicExamSubs, academicExams, standardSubjects, eslSubjects, reportFilterGrade, reportFilterCommunity, reportSearchQuery, reportFilterExamCategory, reportFilterQuarter]);

  // Copy deficiency notification message to clipboard
  const handleCopyDeficiencyNotice = () => {
    const allDefs = [...standardDeficiencies, ...eslDeficiencies];
    if (allDefs.length === 0) {
      toast.info("All students currently have 100% complete scores for this category!");
      return;
    }

    let text = `📢 WASHINGTON SCHOOL INTERNATIONAL (ONLINE) — MISSING SCORES NOTICE\n`;
    text += `Assessment Category: ${reportFilterExamCategory} (${reportFilterQuarter})\n`;
    text += `Generated: ${new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}\n\n`;

    if (standardDeficiencies.length > 0) {
      text += `=== STANDARD CURRICULUM (${standardDeficiencies.length} Students with Incomplete Scores) ===\n\n`;
      standardDeficiencies.forEach((st, idx) => {
        text += `${idx + 1}. ${st.studentName} (${st.gradeLevel} • ${st.community}) — ${st.completedCount}/${st.totalSubjectsCount} Completed (${st.missingCount} Missing):\n`;
        st.missingSubjects.forEach(m => {
          text += `   • ${m.subject} (${m.type}) → Teacher: ${m.teacherName} [${m.reason}]\n`;
        });
        text += `\n`;
      });
    }

    if (eslDeficiencies.length > 0) {
      text += `=== ESL PROGRAM (${eslDeficiencies.length} Students with Incomplete Scores) ===\n\n`;
      eslDeficiencies.forEach((st, idx) => {
        text += `${idx + 1}. ${st.studentName} (${st.gradeLevel} • ${st.community}) — ${st.completedCount}/${st.totalSubjectsCount} Completed (${st.missingCount} Missing):\n`;
        st.missingSubjects.forEach(m => {
          text += `   • ${m.subject} → Teacher: ${m.teacherName} [${m.reason}]\n`;
        });
        text += `\n`;
      });
    }

    navigator.clipboard.writeText(text).then(() => {
      setIsDeficiencyCopied(true);
      setTimeout(() => setIsDeficiencyCopied(false), 3500);
      toast.success("Deficiency notice copied to clipboard!");
    }).catch(err => {
      console.error("Clipboard error:", err);
      toast.error("Failed to copy to clipboard.");
    });
  };

  // Export deficiencies report to Excel
  const handleExportDeficienciesExcel = () => {
    const allDefs = [...standardDeficiencies, ...eslDeficiencies];
    if (allDefs.length === 0) {
      toast.warning("No students with missing scores to export!");
      return;
    }

    let html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Deficiencies Audit</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <meta http-equiv="content-type" content="text/plain; charset=UTF-8"/>
        <style>
          body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; }
          table { border-collapse: collapse; width: 100%; margin-bottom: 25px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; font-size: 10pt; text-align: left; vertical-align: middle; }
          .title-banner { font-size: 13pt; font-weight: bold; background-color: #991b1b; color: #ffffff; text-align: center; padding: 12px; }
          .header-main { background-color: #f1f5f9; font-weight: bold; font-size: 9.5pt; text-transform: uppercase; color: #334155; }
          .student-name { font-weight: bold; color: #0f172a; }
          .badge-missing { background-color: #fee2e2; color: #b91c1c; font-weight: bold; text-align: center; }
          .badge-unrecorded { background-color: #fef2f2; color: #991b1b; font-weight: bold; text-align: center; }
          .missing-list { font-size: 9pt; color: #334155; }
        </style>
      </head>
      <body>
        <table>
          <thead>
            <tr>
              <th colspan="6" class="title-banner">
                WASHINGTON SCHOOL INTERNATIONAL (ONLINE) • MISSING SCORES & DEFICIENCY AUDIT (${reportFilterExamCategory} • ${reportFilterQuarter})
              </th>
            </tr>
            <tr class="header-main">
              <th style="width: 220px;">STUDENT NAME</th>
              <th style="width: 100px;">GRADE LEVEL</th>
              <th style="width: 120px;">COMMUNITY</th>
              <th style="width: 130px; text-align: center;">DEFICIENCY STATUS</th>
              <th style="width: 380px;">MISSING SUBJECTS & RESPONSIBLE TEACHERS</th>
              <th style="width: 150px; text-align: center;">PROGRESS</th>
            </tr>
          </thead>
          <tbody>
    `;

    allDefs.forEach(row => {
      const missingText = row.missingSubjects.map(m => `• <b>${m.subject}</b> (${m.type || 'Subject'}) → Teacher: ${m.teacherName} [<i>${m.reason}</i>]`).join("<br/>");
      const statusBadge = row.isFullyUnrecorded ? "badge-unrecorded" : "badge-missing";
      const statusLabel = row.isFullyUnrecorded ? "0 of 8 Recorded (All Missing)" : `${row.missingCount} Missing`;

      html += `
        <tr>
          <td class="student-name">${row.studentName}${row.studentCode ? `<br/><span style="font-size: 8pt; color: #94a3b8;">${row.studentCode}</span>` : ""}</td>
          <td>${row.gradeLevel}</td>
          <td>${row.community}</td>
          <td class="${statusBadge}">${statusLabel}</td>
          <td class="missing-list">${missingText}</td>
          <td style="text-align: center; font-weight: bold;">${row.completedCount} of ${row.totalSubjectsCount} Completed</td>
        </tr>
      `;
    });

    html += `</tbody></table></body></html>`;

    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Academic_Deficiencies_Report_${new Date().toISOString().split("T")[0]}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Compute Teacher Assessment Compliance Matrix Data (for Tab 3)
  const teacherExamComplianceData = React.useMemo(() => {
    const classRows = [];

    teachers.forEach(t => {
      const tId = t.id || t.uid;
      const tName = t.fullName || t.name || t.email || "Teacher";
      const assignments = t.assignments || [];

      assignments.forEach(asg => {
        const g = asg.grade || asg.gradeLevel || "Grade 1";
        const subj = asg.subject || "";
        const classIdSlug = `${g.replace(/\s+/g, '-').toLowerCase()}-${subj.replace(/\s+/g, '-').toLowerCase()}`;
        const classTag = `${tId}_${classIdSlug}`;

        // Exclude LAOS classes from compliance exam tracking
        if (g.toLowerCase().includes("laos") || subj.toLowerCase().includes("laos") || classIdSlug.toLowerCase().includes("laos") || classTag.toLowerCase().includes("laos")) {
          return;
        }

        // 1. Find all matching exams (supports both single Category and All Categories combined mode)
        const matchedExams = academicExams.filter(ex => {
          const matchesCat = doesExamCategoryMatchFilter(ex.category, complianceFilterExamCategory);
          const resolvedTerm = resolveExamTermLabel(ex, academicCalendar);
          const matchesQtr = doesTermMatchFilter(resolvedTerm, complianceFilterQuarter);
          if (!matchesCat || !matchesQtr) return false;

          const exClassId = (ex.classId || "").toLowerCase();
          const exTitle = (ex.title || "").toLowerCase();
          if (exClassId.includes("laos") || exTitle.includes("laos")) return false;

          const matchesTag = ex.classId === classTag || ex.classId === classIdSlug;
          const matchesSubjGrade = isExamMatchingSubject(null, ex, subj) && matchExamGrade(ex, g) && (ex.teacherId === tId || !ex.teacherId);
          return matchesTag || matchesSubjGrade;
        });

        // 2. Find enrolled students for this class (excluding Laos)
        const enrolledStudents = students.filter(st => {
          if (st.role !== "student") return false;
          const comm = (st.communityName || st.communityCenter || st.community || "").toLowerCase();
          if (comm.includes("laos")) return false;

          const hasTag = Array.isArray(st.enrolledClasses) && st.enrolledClasses.includes(classTag);
          const hasLegacy = (Array.isArray(st.enrolledTeachers) && st.enrolledTeachers.includes(tId) && st.classId === classIdSlug) || (st.teacherId === tId && st.classId === classIdSlug);
          const matchesGradeDirect = (st.grade === g || st.gradeLevel === g);
          return hasTag || hasLegacy || (matchesGradeDirect && (!st.enrolledClasses || st.enrolledClasses.length === 0));
        });

        // 3. Evaluate grading completion across 1 or multiple exams in the selected scope
        const enrolledCount = enrolledStudents.length;
        let gradedCount = 0;
        let pendingStudents = [];

        if (matchedExams.length === 1) {
          const singleExam = matchedExams[0];
          const exId = singleExam.firestoreId || singleExam.id;
          const gradedSubs = academicExamSubs.filter(s =>
            (s.examId === exId || s.examId === singleExam.id) &&
            enrolledStudents.some(st => (st.id && st.id === s.studentId) || (st.uid && st.uid === s.studentId))
          );
          gradedCount = gradedSubs.length;
          pendingStudents = enrolledStudents.filter(st =>
            !gradedSubs.some(s => s.studentId === st.id || s.studentId === st.uid)
          );
        } else if (matchedExams.length > 1) {
          pendingStudents = enrolledStudents.filter(st => {
            const completedForSt = matchedExams.filter(ex => {
              const exId = ex.firestoreId || ex.id;
              return academicExamSubs.some(s =>
                (s.examId === exId || s.examId === ex.id) &&
                (s.studentId === st.id || s.studentId === st.uid)
              );
            }).length;
            return completedForSt < matchedExams.length;
          });
          gradedCount = Math.max(0, enrolledCount - pendingStudents.length);
        }

        const pendingCount = Math.max(0, enrolledCount - gradedCount);
        const completionRate = enrolledCount > 0 ? Math.round((gradedCount / enrolledCount) * 100) : 0;
        const primaryExam = matchedExams[0] || null;
        const combinedMaxScore = matchedExams.reduce((sum, ex) => sum + (Number(ex.maxScore) || 0), 0);

        classRows.push({
          teacherId: tId,
          teacherName: tName,
          teacherEmail: t.email,
          grade: g,
          subject: subj,
          classTag,
          exam: primaryExam,
          matchedExams,
          examCount: matchedExams.length,
          isExamCreated: matchedExams.length > 0,
          examTitle:
            matchedExams.length > 1
              ? `${matchedExams.length} Exams Combined`
              : primaryExam?.title || "No Exam Scope Created",
          examMaxScore: matchedExams.length > 1 ? combinedMaxScore : (primaryExam?.maxScore || null),
          enrolledCount,
          gradedCount,
          pendingCount,
          completionRate,
          pendingStudents
        });
      });
    });

    return classRows.sort((a, b) => {
      if (a.isExamCreated !== b.isExamCreated) return a.isExamCreated ? 1 : -1;
      if (a.completionRate !== b.completionRate) return a.completionRate - b.completionRate;
      return a.teacherName.localeCompare(b.teacherName);
    });
  }, [teachers, students, academicExams, academicExamSubs, complianceFilterExamCategory, complianceFilterQuarter, academicCalendar]);

  const buildScopedCategoryOptions = (selectedTerm) => {
    const baseCats = getExamCategoriesForTerm(selectedTerm);
    const extraCustom = (academicExams || [])
      .filter((e) => !selectedTerm || selectedTerm === "All" || doesTermMatchFilter(resolveExamTermLabel(e, academicCalendar), selectedTerm))
      .map((e) => e.category)
      .filter((c) => c && !/quarterly exam/i.test(c) && !baseCats.includes(c));
    return [...baseCats, ...new Set(extraCustom), "All Categories"];
  };

  const complianceExamCategoryOptions = buildScopedCategoryOptions(complianceFilterQuarter);
  const reportExamCategoryOptions = buildScopedCategoryOptions(reportFilterQuarter);

  // Send password reset magic link email
  const handleSendResetEmail = async (teacherEmail) => {
    try {
      await sendPasswordResetEmail(auth, teacherEmail);
      setResetToastEmail(teacherEmail);
      toast.success(`Password reset email sent to ${teacherEmail}!`);
      setTimeout(() => {
        setResetToastEmail("");
      }, 4000);
    } catch (err) {
      toast.error("Failed to send reset email: " + err.message);
    }
  };

  return (
    <div className="space-y-8 animate-fade-in relative">
      {/* Reset Email Magic Link Toast Alert */}
      {resetToastEmail && (
        <div className="fixed top-4 right-4 z-50 flex items-center space-x-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/50 px-4 py-2.5 rounded-xl shadow-lg animate-pulse transition-colors">
          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-500 shrink-0" />
          <span>Password reset email sent to {resetToastEmail}!</span>
        </div>
      )}

      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0 print:hidden">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white font-heading transition-colors">
            Admin Console <span className="text-slate-400 dark:text-slate-500 font-normal">—</span> <span className="text-brand-600 dark:text-brand-400">Washington School International (Online)</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 transition-colors">
            Manage teachers, students, schedules, and exam scores.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {activeTab === "teachers" && (
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center space-x-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/40 dark:hover:shadow-blue-500/60 hover:bg-brand-700 active:scale-[0.98] transition-all cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Teacher</span>
            </button>
          )}
          {activeTab === "students" && (
            <button
              onClick={() => setIsStudentModalOpen(true)}
              className="inline-flex items-center space-x-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/40 dark:hover:shadow-blue-500/60 hover:bg-brand-700 active:scale-[0.98] transition-all cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Student</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 0: ADMIN OVERVIEW LANDING */}
      {activeTab === "overview" && (
        <AdminOverviewTab
          stats={stats}
          isLoadingOverview={isOverviewLoading}
          hasLoadedOverview={hasLoadedOverview}
          isRecountingStats={isRecountingStats}
          pendingLessonPlansCount={pendingLessonPlansCount}
          pendingVocabCount={pendingVocabCount}
          pendingDiaryCount={pendingDiaryCount}
          academicCalendar={academicCalendar}
          onNavigateTab={navigateToTab}
          onOpenUnassignedModal={handleOpenUnassignedModal}
          onOpenAddTeacher={() => setIsModalOpen(true)}
          onOpenAddStudent={() => setIsStudentModalOpen(true)}
          onOpenTermCalendar={() => {
            setCalendarDraft(academicCalendarRef.current);
            setIsTermCalendarModalOpen(true);
          }}
          onOpenStorageModal={handleOpenStorageModal}
          onRecountStats={handleRecountStats}
        />
      )}

      {/* TAB 1: FACULTY DIRECTORY */}
      {activeTab === "teachers" && (
        (() => {
          const normalizedSearch = teacherSearchQuery
            .toLowerCase()
            .replace(/[\s\-_]+/g, " ")
            .trim();

          const doesAssignmentMatch = (asg) => {
            if (!normalizedSearch) return false;
            const g = asg.grade || asg.gradeLevel || "";
            const subj = asg.subject || "";
            const combined = `${g} ${subj}`.toLowerCase().replace(/[\s\-_]+/g, " ").trim();
            return combined.includes(normalizedSearch);
          };

          const filteredTeachers = teachers.filter((t) => {
            if (!normalizedSearch) return true;
            const nameMatch = (formatDisplayName(t.name) || "").toLowerCase().includes(normalizedSearch);
            const emailMatch = (t.email || "").toLowerCase().includes(normalizedSearch);
            const classMatch = (t.assignments || []).some(doesAssignmentMatch);
            return nameMatch || emailMatch || classMatch;
          });

          return (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs transition-colors animate-fade-in">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 rounded-t-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors">
                    Teachers
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors">
                    {filteredTeachers.length} Active
                  </span>
                </div>

                <div className="flex items-center gap-2.5 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search teacher or class..."
                      value={teacherSearchQuery}
                      onChange={(e) => setTeacherSearchQuery(e.target.value)}
                      className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-8 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                    />
                    {teacherSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setTeacherSearchQuery("")}
                        aria-label="Clear teacher search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <AdminTooltip label="Refresh Teachers & Enrollment" align="right" position="bottom">
                    <button
                      type="button"
                      onClick={handleRefreshTeachers}
                      disabled={isLoadingTeachers}
                      aria-label="Refresh Teachers & Enrollment"
                      className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-700 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTeachers ? "animate-spin" : ""}`} />
                    </button>
                  </AdminTooltip>
                </div>
              </div>

              {isGameClassAccessSyncEnabled && user?.role === "admin" && <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-6 py-3 text-xs dark:border-slate-800">
                <strong>Game Maker access</strong>
                <button disabled={!!reconcilingGameTeacher} onClick={handleSyncFaculty}
                  className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 font-semibold text-white enabled:cursor-pointer disabled:opacity-50">
                  <RefreshCw className={`size-4 ${reconcilingGameTeacher === "all" ? "animate-spin" : ""}`} />
                  {reconcilingGameTeacher === "all" ? "Reconciling…" : "Reconcile All Teachers"}
                </button>
                {syncSummary && <div role="status" className="space-y-1">
                  <p>{syncSummary.completed}/{syncSummary.total} teachers processed · {syncSummary.changed} class records updated · {syncSummary.failed.length} failed</p>
                  {!!syncSummary.duplicates.length && <p>Duplicate assignments to review — {syncSummary.duplicates.join(", ")}</p>}
                  {!!syncSummary.failed.length && <p className="text-red-600 dark:text-red-300">Retry individually — {syncSummary.failed.join(", ")}</p>}
                </div>}
              </div>}
              {isLoadingTeachers && !hasLoadedTeachers ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-500 text-xs font-medium">
                  <RefreshCw className="h-5 w-5 animate-spin text-brand-500" />
                  <span>Loading faculty directory...</span>
                </div>
              ) : filteredTeachers.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">
                        <th className="px-6 py-3">Teacher</th>
                        <th className="px-6 py-3">Classes &amp; Enrollment</th>
                        <th className="px-6 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors">
                      {filteredTeachers.map((teacher, rowIdx) => {
                        const assignmentsList = teacher.assignments || [];
                        const classCount = assignmentsList.length;
                        const totalUniqueStudents = getTeacherTotalRosterCount(teacher.id);
                        const hasMatchingClass = normalizedSearch && assignmentsList.some(doesAssignmentMatch);
                        const isExpanded = expandedTeacherIds.has(teacher.id) || hasMatchingClass;
                        const previewClasses = assignmentsList.slice(0, 2);
                        const remainingCount = Math.max(0, classCount - 2);
                        const emptyClassCount = assignmentsList.filter(
                          (asg) => getAssignmentStudentCount(teacher.id, asg) === 0
                        ).length;
                        const tooltipPos = rowIdx === 0 ? "bottom" : "top";

                        return (
                          <React.Fragment key={teacher.id}>
                            <tr
                              onClick={() => classCount > 0 && toggleTeacherExpanded(teacher.id)}
                              className={`transition-colors ${
                                classCount > 0 ? "cursor-pointer" : ""
                              } ${
                                isExpanded
                                  ? "bg-brand-50/30 dark:bg-brand-950/20"
                                  : "hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                              }`}
                            >
                              {/* Merged Teacher + Email Column */}
                              <td className="px-6 py-3.5 align-middle">
                                <div className="flex items-center space-x-3">
                                  <img
                                    src={teacher.photoURL || teacher.avatar}
                                    alt={teacher.name}
                                    className="h-9 w-9 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 object-cover shrink-0 transition-colors"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-sm text-slate-800 dark:text-slate-100 whitespace-nowrap truncate">
                                      {formatDisplayName(teacher.name)}
                                    </div>
                                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                                      {teacher.email}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* Compact Class Summary + Preview Pills */}
                              <td className="px-6 py-3.5 align-middle">
                                {classCount > 0 ? (
                                  <div className="space-y-1.5">
                                    <div className="flex items-center flex-wrap gap-2 text-xs">
                                      <span className="font-bold text-slate-700 dark:text-slate-200">
                                        {classCount} {classCount === 1 ? "Class" : "Classes"} · {totalUniqueStudents}{" "}
                                        {totalUniqueStudents === 1 ? "Student" : "Students"}
                                      </span>
                                      {emptyClassCount > 0 && (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                                          {emptyClassCount} empty
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {previewClasses.map((asg, idx) => {
                                        const count = getAssignmentStudentCount(teacher.id, asg);
                                        const isEmpty = count === 0;
                                        return (
                                          <span
                                            key={idx}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                                              isEmpty
                                                ? "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-amber-300/70 dark:border-amber-700/60"
                                                : "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border-brand-100 dark:border-brand-800/60"
                                            }`}
                                          >
                                            <span>{asg.grade || asg.gradeLevel} - {asg.subject}</span>
                                            <span
                                              className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                                isEmpty
                                                  ? "bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300"
                                                  : "bg-brand-600 dark:bg-brand-500 text-white"
                                              }`}
                                            >
                                              {count}
                                            </span>
                                          </span>
                                        );
                                      })}

                                      {remainingCount > 0 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleTeacherExpanded(teacher.id);
                                          }}
                                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-brand-300 dark:hover:border-brand-600 hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
                                        >
                                          <span>{isExpanded ? "Collapse" : `+${remainingCount} more`}</span>
                                          {isExpanded ? (
                                            <ChevronUp className="h-3 w-3" />
                                          ) : (
                                            <ChevronDown className="h-3 w-3" />
                                          )}
                                        </button>
                                      )}

                                      {remainingCount === 0 && classCount > 0 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleTeacherExpanded(teacher.id);
                                          }}
                                          aria-label={isExpanded ? "Hide schedule details" : "Show schedule details"}
                                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-slate-400 dark:text-slate-500 hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
                                        >
                                          {isExpanded ? (
                                            <ChevronUp className="h-3.5 w-3.5" />
                                          ) : (
                                            <ChevronDown className="h-3.5 w-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 dark:text-slate-500 italic">No Assignments</span>
                                )}
                              </td>

                              {/* Actions with Styled Hover Tooltips */}
                              <td className="px-6 py-3.5 text-right align-middle" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-end space-x-2">
                                  <AdminTooltip label="Send Password Reset" align="right" position={tooltipPos}>
                                    <button
                                      type="button"
                                      onClick={() => handleSendResetEmail(teacher.email)}
                                      aria-label="Send Password Reset"
                                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 hover:border-amber-200 dark:hover:border-amber-800/60 transition-colors cursor-pointer"
                                    >
                                      <Key className="h-3.5 w-3.5" />
                                    </button>
                                  </AdminTooltip>

                                  <AdminTooltip label="Edit Classes & Schedule" align="right" position={tooltipPos}>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditModal(teacher)}
                                      aria-label="Edit Classes & Schedule"
                                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-800/60 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                  </AdminTooltip>

                                  {user?.role === "admin" && (
                                    <AdminTooltip label="Reconcile Game Maker access" align="right" position={tooltipPos}>
                                      <button
                                        type="button"
                                        onClick={() => handleReconcileGameAccess(teacher.id)}
                                        aria-label="Reconcile Game Maker access"
                                        disabled={reconcilingGameTeacher !== null}
                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 disabled:opacity-50 cursor-pointer"
                                      >
                                        <RefreshCw className={`h-3.5 w-3.5 ${reconcilingGameTeacher === teacher.id ? "animate-spin" : ""}`} />
                                      </button>
                                    </AdminTooltip>
                                  )}
                                  <AdminTooltip label="Delete Teacher" align="right" position={tooltipPos}>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTeacher(teacher.id, teacher.name)}
                                      aria-label="Delete Teacher"
                                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-800/60 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </AdminTooltip>
                                </div>
                              </td>
                            </tr>

                            {/* Expandable Class Drawer */}
                            {isExpanded && classCount > 0 && (
                              <tr className="bg-slate-50/75 dark:bg-slate-800/35">
                                <td colSpan={3} className="px-6 py-4">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                    {assignmentsList.map((asg, idx) => {
                                      const count = getAssignmentStudentCount(teacher.id, asg);
                                      const isEmpty = count === 0;
                                      const isMatch = doesAssignmentMatch(asg);
                                      return (
                                        <div
                                          key={idx}
                                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                                            isMatch
                                              ? "ring-2 ring-brand-500/60 bg-brand-50/70 dark:bg-brand-900/30 border-brand-200 dark:border-brand-700"
                                              : isEmpty
                                              ? "bg-white dark:bg-slate-900/80 border-amber-200/80 dark:border-amber-800/50"
                                              : "bg-white dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-700/70"
                                          }`}
                                        >
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                              <GraduationCap
                                                className={`h-3.5 w-3.5 shrink-0 ${
                                                  isEmpty
                                                    ? "text-amber-500 dark:text-amber-400"
                                                    : "text-brand-600 dark:text-brand-400"
                                                }`}
                                              />
                                              <span className="truncate">
                                                {asg.grade || asg.gradeLevel} - {asg.subject}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                                              <Clock className="h-3 w-3 shrink-0" />
                                              <span className="truncate">{formatScheduleString(asg)}</span>
                                            </div>
                                          </div>
                                          <span
                                            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                                              isEmpty
                                                ? "bg-slate-100 dark:bg-slate-800 text-amber-700 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700/60"
                                                : "bg-brand-600 dark:bg-brand-500 text-white"
                                            }`}
                                          >
                                            {count} {count === 1 ? "Student" : "Students"}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-16 text-center text-slate-400 dark:text-slate-500 text-sm transition-colors">
                  {teacherSearchQuery
                    ? `No teachers or classes match "${teacherSearchQuery}".`
                    : "No instructors provisioned yet."}
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* TAB 2: GLOBAL STUDENT DIRECTORY */}
      {activeTab === "students" && (
        (() => {
          const uniqueGrades = Array.from(
            new Set(students.map(s => s.gradeLevel || s.grade).filter(Boolean))
          ).sort();

          const uniqueCommunities = Array.from(
            new Set(students.map(s => s.communityName || s.communityCenter).filter(Boolean))
          ).sort();

          const displayedStudents = students.filter(s => {
            const term = studentSearchQuery.toLowerCase();
            const matchesSearch = `${s.name || ''} ${s.internationalName || ''} ${s.nationalName || ''} ${s.studentCode || ''} ${s.gradeLevel || s.grade || ''} ${s.communityName || s.communityCenter || ''}`.toLowerCase().includes(term);
            
            const sGrade = s.gradeLevel || s.grade || "Unassigned";
            const matchesGrade = filterGrade === "All" || sGrade === filterGrade;

            const sComm = s.communityName || s.communityCenter || "Unassigned";
            const matchesCommunity = filterCommunity === "All" || sComm === filterCommunity;

            return matchesSearch && matchesGrade && matchesCommunity;
          }).sort((a, b) => {
            const nameA = (formatStudentName(a) || a.internationalName || a.name || "").trim();
            const nameB = (formatStudentName(b) || b.internationalName || b.name || "").trim();
            return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
          });

          const totalPages = Math.max(1, Math.ceil(displayedStudents.length / STUDENTS_PER_PAGE));
          const safePage = Math.min(studentsPage, totalPages);
          const startIdx = (safePage - 1) * STUDENTS_PER_PAGE;
          const endIdx = startIdx + STUDENTS_PER_PAGE;

          return (
            <div className="space-y-4 animate-fade-in">
              {/* Print-only Report Header */}
              <div className="hidden print:block mb-6 text-slate-900 border-b border-slate-300 pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-2xl font-bold font-heading">Washington School International (Online) — Global Student Directory</h1>
                    <p className="text-sm text-slate-600 mt-1">Student Account Credentials &amp; Access Roster</p>
                  </div>
                  <div className="text-right text-xs text-slate-600 font-mono space-y-0.5">
                    <div>Date Generated: {new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</div>
                    <div>Total Records: {displayedStudents.length} Students</div>
                    {filterGrade !== "All" && <div>Grade Filter: {filterGrade}</div>}
                    {filterCommunity !== "All" && <div>Community Filter: {filterCommunity}</div>}
                  </div>
                </div>
              </div>

              {/* Search & Filter Bar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors print:hidden">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto flex-1">
                  {/* Search Input */}
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search name, code, grade..."
                      value={studentSearchQuery}
                      onChange={(e) => setStudentSearchQuery(e.target.value)}
                      className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>

                  {/* Grade Filter Dropdown */}
                  <select
                    value={filterGrade}
                    onChange={(e) => setFilterGrade(e.target.value)}
                    className="text-sm border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                  >
                    <option value="All">All Grades ({students.length})</option>
                    {uniqueGrades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>

                  {/* Community Filter Dropdown */}
                  <select
                    value={filterCommunity}
                    onChange={(e) => setFilterCommunity(e.target.value)}
                    className="text-sm border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                  >
                    <option value="All">All Communities ({students.length})</option>
                    {uniqueCommunities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAllPins((prev) => !prev)}
                    className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      showAllPins
                        ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                    }`}
                  >
                    {showAllPins ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    <span>{showAllPins ? "Hide PINs" : "Show All PINs"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Print / Save PDF</span>
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs transition-colors print:border-none print:shadow-none print:bg-white">
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/20 dark:bg-slate-800/20 rounded-t-2xl flex items-center justify-between transition-colors print:hidden">
                  <h2 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors">
                    Global Student Master List
                  </h2>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors">
                      {displayedStudents.length} Displayed
                    </span>
                    <AdminTooltip label="Refresh Student List" align="right" position="bottom">
                      <button
                        type="button"
                        onClick={handleRefreshStudents}
                        disabled={isLoadingStudents}
                        aria-label="Refresh Student List"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-700 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoadingStudents ? "animate-spin" : ""}`} />
                      </button>
                    </AdminTooltip>
                  </div>
                </div>

                {isLoadingStudents && !hasLoadedStudents ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-500 text-xs font-medium print:hidden">
                    <RefreshCw className="h-5 w-5 animate-spin text-brand-500" />
                    <span>Loading student master list...</span>
                  </div>
                ) : displayedStudents.length > 0 ? (
                  <>
                    <div className="overflow-x-auto print:overflow-visible">
                      <table className="w-full border-collapse text-left print:text-black">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors print:bg-slate-100 print:text-slate-900 print:border-slate-300">
                            <th className="px-6 py-3">Name</th>
                            <th className="px-6 py-3">Grade</th>
                            <th className="px-6 py-3">Community</th>
                            <th className="px-6 py-3">Student Code</th>
                            <th className="px-6 py-3">PIN</th>
                            <th className="px-6 py-3 text-right print:hidden">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors print:divide-slate-200 print:text-slate-900">
                          {displayedStudents.map((student, idx) => {
                            const isVisibleOnPage = idx >= startIdx && idx < endIdx;
                            const isPinRevealed = showAllPins || revealedPinIds.has(student.id);
                            const codeCopyKey = `code_${student.id}`;
                            const pinCopyKey = `pin_${student.id}`;
                            const isCodeCopied = copiedFieldKey === codeCopyKey;
                            const isPinCopied = copiedFieldKey === pinCopyKey;
                            const enrolledCount = Array.isArray(student.enrolledClasses)
                              ? student.enrolledClasses.length
                              : 0;
                            const tooltipPos = idx === startIdx ? "bottom" : "top";

                            return (
                              <tr
                                key={student.id}
                                className={
                                  isVisibleOnPage
                                    ? "hover:bg-slate-50/40 dark:hover:bg-slate-800/30 transition-colors print:hover:bg-transparent"
                                    : "hidden print:table-row"
                                }
                              >
                                <td className="px-6 py-4">
                                  <div className="flex items-center space-x-3">
                                    <div className="h-8 w-8 rounded-full bg-brand-50 dark:bg-brand-900/30 border border-brand-100/50 dark:border-brand-800/50 flex items-center justify-center font-bold text-xs text-brand-600 dark:text-brand-400 uppercase shrink-0 print:hidden">
                                      {getStudentInitials(student)}
                                    </div>
                                    <div>
                                      <div className="font-bold text-slate-800 dark:text-slate-200 print:text-black">
                                        {formatStudentName(student)}
                                      </div>
                                      {student.email && (
                                        <div className="text-[10px] text-slate-400 font-mono print:text-slate-600">
                                          {student.email}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-slate-700 dark:text-slate-300 print:text-black">
                                  <span className="inline-flex px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200/60 dark:border-slate-700/60 print:bg-transparent print:border-none print:p-0">
                                    {student.gradeLevel || student.grade || "Unassigned"}
                                  </span>
                                </td>
                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400 print:text-black">
                                  {student.communityName || student.communityCenter ? (
                                    <span className="inline-flex items-center space-x-1.5">
                                      <Building2 className="h-3.5 w-3.5 text-slate-400 print:hidden" />
                                      <span>{student.communityName || student.communityCenter}</span>
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 dark:text-slate-600 italic">Unassigned</span>
                                  )}
                                </td>
                                <td className="px-6 py-4">
                                  {student.studentCode ? (
                                    <>
                                      <AdminTooltip
                                        label={isCodeCopied ? "Copied!" : "Click to copy Student Code"}
                                        align="center"
                                        position={tooltipPos}
                                        className="print:hidden"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopyToClipboard(student.studentCode, codeCopyKey, "Student Code")
                                          }
                                          className={`inline-flex items-center gap-1.5 font-mono font-bold px-2.5 py-1 rounded-lg tracking-wider border text-xs transition-colors cursor-pointer ${
                                            isCodeCopied
                                              ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700"
                                              : "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border-brand-100/50 dark:border-brand-800/50 hover:border-brand-300 dark:hover:border-brand-600"
                                          }`}
                                        >
                                          <span>{isCodeCopied ? "Copied!" : student.studentCode}</span>
                                          {isCodeCopied && <Check className="h-3 w-3 shrink-0" />}
                                        </button>
                                      </AdminTooltip>
                                      <span className="hidden print:inline font-mono font-bold text-black">
                                        {student.studentCode}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-slate-400 font-mono">—</span>
                                  )}
                                </td>
                                <td className="px-6 py-4">
                                  {student.defaultPin ? (
                                    <>
                                      <div className="inline-flex items-center gap-1.5 print:hidden">
                                        {isPinRevealed ? (
                                          <AdminTooltip
                                            label={isPinCopied ? "Copied!" : "Click to copy PIN"}
                                            align="center"
                                            position={tooltipPos}
                                          >
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleCopyToClipboard(student.defaultPin, pinCopyKey, "PIN")
                                              }
                                              className={`inline-flex items-center gap-1 font-mono font-bold px-2.5 py-1 rounded-lg tracking-widest border text-xs transition-colors cursor-pointer ${
                                                isPinCopied
                                                  ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700 tracking-normal"
                                                  : "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200/50 dark:border-amber-800/50 hover:border-amber-400"
                                              }`}
                                            >
                                              <span>{isPinCopied ? "Copied!" : student.defaultPin}</span>
                                              {isPinCopied && <Check className="h-3 w-3 shrink-0" />}
                                            </button>
                                          </AdminTooltip>
                                        ) : (
                                          <span className="font-mono font-bold bg-slate-100 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 px-2.5 py-1 rounded-lg tracking-widest border border-slate-200 dark:border-slate-700 text-xs select-none">
                                            ••••
                                          </span>
                                        )}

                                        {!showAllPins && (
                                          <AdminTooltip
                                            label={isPinRevealed ? "Hide PIN" : "Reveal PIN"}
                                            align="center"
                                            position={tooltipPos}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => toggleRevealStudentPin(student.id)}
                                              aria-label={isPinRevealed ? "Hide PIN" : "Reveal PIN"}
                                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                            >
                                              {isPinRevealed ? (
                                                <EyeOff className="h-3.5 w-3.5" />
                                              ) : (
                                                <Eye className="h-3.5 w-3.5" />
                                              )}
                                            </button>
                                          </AdminTooltip>
                                        )}
                                      </div>
                                      <span className="hidden print:inline font-mono font-bold text-black">
                                        {student.defaultPin}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-slate-400 font-mono">—</span>
                                  )}
                                </td>
                                <td className="px-6 py-4 text-right print:hidden">
                                  <div className="flex items-center justify-end space-x-1.5">
                                    <AdminTooltip label="Edit Student Profile" align="right" position={tooltipPos}>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditStudentModal(student)}
                                        aria-label="Edit Student Profile"
                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-800 transition-colors cursor-pointer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                    </AdminTooltip>

                                    <button
                                      type="button"
                                      onClick={() => handleOpenManageClassesModal(student)}
                                      title="Manage Student Class Enrollments"
                                      className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                                        enrolledCount === 0
                                          ? "border-amber-300 dark:border-amber-700/80 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                                          : "border-brand-200 dark:border-brand-800 text-brand-600 dark:text-brand-400 bg-brand-50/50 dark:bg-brand-900/20 hover:bg-brand-100 dark:hover:bg-brand-900/40"
                                      }`}
                                    >
                                      <BookOpen className="h-3.5 w-3.5" />
                                      <span className="text-xs font-bold">Classes ({enrolledCount})</span>
                                    </button>

                                    <AdminTooltip label="Delete Student" align="right" position={tooltipPos}>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteStudent(student.id, formatStudentName(student))}
                                        aria-label="Delete Student"
                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 hover:border-red-100 dark:hover:border-red-800/50 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </AdminTooltip>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {displayedStudents.length > STUDENTS_PER_PAGE && (
                      <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 rounded-b-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs print:hidden">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">
                          Showing{" "}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {startIdx + 1}–{Math.min(endIdx, displayedStudents.length)}
                          </strong>{" "}
                          of{" "}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {displayedStudents.length}
                          </strong>{" "}
                          students
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setStudentsPage((p) => Math.max(1, p - 1))}
                            disabled={safePage <= 1}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Previous</span>
                          </button>
                          <span className="px-2.5 font-bold text-slate-600 dark:text-slate-300">
                            Page {safePage} of {totalPages}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStudentsPage((p) => Math.min(totalPages, p + 1))}
                            disabled={safePage >= totalPages}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                          >
                            <span>Next</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="py-16 text-center text-slate-400 dark:text-slate-500 text-sm transition-colors">
                    {students.length > 0
                      ? "No students match your current search or filter."
                      : 'No student accounts created yet. Click "Add Student" to get started.'}
                  </div>
                )}
              </div>
            </div>
          );
        })()
      )}

      {/* TAB 3: TEACHER COMPLIANCE BOARD */}
      {activeTab === "compliance" && (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-heading">
                Teacher Compliance
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                Track pending student diaries, vocabulary reviews, and exam grading.
              </p>
            </div>
          </div>

          {/* Unassigned Pending Submissions Alert Banner if any exist */}
          {(() => {
            const unassignedDiaries = pendingDiariesList.filter(d => 
              !d.mathTeacherId || d.mathTeacherId === "unassigned" || !teachers.some(t => t.id === d.mathTeacherId)
            ).length;
            const unassignedVocabs = pendingVocabList.filter(v => {
              return !teachers.some(t => {
                const slugs = (t.assignments || []).map(a => {
                  const g = a.grade || a.gradeLevel || "Grade 1";
                  return `${g.replace(/\s+/g, '-').toLowerCase()}-${a.subject.replace(/\s+/g, '-').toLowerCase()}`;
                });
                return v.teacherId === t.id || (v.classId && slugs.includes(v.classId));
              });
            }).length;

            const totalUnassigned = unassignedDiaries + unassignedVocabs;
            if (totalUnassigned === 0) return null;

            return (
              <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 flex items-center justify-between gap-4 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                <div className="flex items-center space-x-3">
                  <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
                  <div>
                    <span className="font-bold">Notice for Admin: </span>
                    <span>
                      There {totalUnassigned === 1 ? 'is' : 'are'} {totalUnassigned} ghost submission{totalUnassigned > 1 ? 's' : ''} ({unassignedDiaries} diary, {unassignedVocabs} vocab) left over from deleted test accounts or unassigned students.
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleCleanGhostSubmissions}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 shadow-xs transition-colors cursor-pointer"
                >
                  Purge Ghost Submissions
                </button>
              </div>
            );
          })()}

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden transition-colors">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/20 dark:bg-slate-800/20 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading">Pending Reviews</h3>
              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-100 dark:border-slate-700">
                {teachers.length} Teachers
              </span>
            </div>

            {teachers.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      <th className="px-6 py-3">Faculty Name</th>
                      <th className="px-6 py-3">Pending Vocabs</th>
                      <th className="px-6 py-3">Pending Diaries</th>
                      <th className="px-6 py-3 text-right">Compliance Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {teachers.map((teacher) => {
                      const comp = computeTeacherCompliance(teacher);
                      return (
                        <tr key={teacher.id} className="hover:bg-slate-50/10 dark:hover:bg-slate-800/30">
                          <td className="px-6 py-4">
                            <div className="flex items-center space-x-3">
                              <img 
                                src={teacher.avatar} 
                                alt={teacher.name} 
                                className="h-8 w-8 rounded-full border border-slate-200 dark:border-slate-700"
                              />
                              <div>
                                <div className="font-bold text-slate-800 dark:text-slate-100">{formatDisplayName(teacher.name)}</div>
                                <div className="text-[10px] text-slate-400 font-mono">{teacher.email}</div>
                              </div>
                            </div>
                          </td>

                          <td className="px-6 py-4">
                            <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-bold border ${
                              comp.pendingVocabsCount === 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800/40"
                                : comp.pendingVocabsCount > 10
                                ? "bg-red-50 text-red-700 border-red-100 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800/40"
                                : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800/40"
                            }`}>
                              {comp.pendingVocabsCount} Pending
                            </span>
                          </td>

                          <td className="px-6 py-4">
                            <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-bold border ${
                              comp.pendingDiariesCount === 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800/40"
                                : comp.pendingDiariesCount > 10
                                ? "bg-red-50 text-red-700 border-red-100 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800/40"
                                : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800/40"
                            }`}>
                              {comp.pendingDiariesCount} Pending
                            </span>
                          </td>

                          <td className="px-6 py-4 text-right">
                            <span className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl text-xs font-bold border ${comp.badgeClass}`}>
                              <span>{comp.badgeText}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-16 text-center text-slate-400 text-sm">
                No faculty members available for compliance evaluation.
              </div>
            )}
          </div>

          {/* Assessment Grading Compliance Matrix Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden transition-colors space-y-4 p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading">
                    Exam Grading Status
                  </h3>
                </div>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                  Track exam creation and grading progress by class.
                </p>
              </div>

              {/* Filter controls */}
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={complianceFilterExamCategory}
                  onChange={(e) => {
                    hasManualComplianceFilterRef.current = true;
                    setComplianceFilterExamCategory(e.target.value);
                  }}
                  className="text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {complianceExamCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat === "All Categories"
                        ? complianceFilterQuarter === "All"
                          ? "All Categories (Full Year)"
                          : `All Categories (${complianceFilterQuarter} Combined)`
                        : cat}
                    </option>
                  ))}
                </select>

                <select
                  value={complianceFilterQuarter}
                  onChange={(e) => {
                    const nextTerm = e.target.value;
                    hasManualComplianceFilterRef.current = true;
                    setComplianceFilterQuarter(nextTerm);
                    if (
                      nextTerm !== "All" &&
                      complianceFilterExamCategory !== "All Categories" &&
                      !getExamCategoriesForTerm(nextTerm).includes(complianceFilterExamCategory)
                    ) {
                      setComplianceFilterExamCategory(getDefaultExamCategoryForTerm(nextTerm));
                    }
                  }}
                  className="text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {termOptions.map((q) => (
                    <option key={q} value={q}>
                      {q === "All" ? "All Terms" : `${q}${q === activeTermLabel ? " (Current)" : ""}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Classes</div>
                <div className="text-lg font-black text-slate-800 dark:text-slate-100 mt-0.5">{teacherExamComplianceData.length}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30">
                <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">100% Fully Graded</div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                  {teacherExamComplianceData.filter(c => c.isExamCreated && c.enrolledCount > 0 && c.pendingCount === 0).length}
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30">
                <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Grading In Progress</div>
                <div className="text-lg font-black text-amber-700 dark:text-amber-300 mt-0.5">
                  {teacherExamComplianceData.filter(c => c.isExamCreated && c.pendingCount > 0).length}
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30">
                <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider">No Exam Scope</div>
                <div className="text-lg font-black text-rose-700 dark:text-rose-300 mt-0.5">
                  {teacherExamComplianceData.filter(c => !c.isExamCreated).length}
                </div>
              </div>
            </div>

            {/* Assessment Compliance Table */}
            {teacherExamComplianceData.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      <th className="px-5 py-3">Faculty Member</th>
                      <th className="px-5 py-3">Assigned Class & Subject</th>
                      <th className="px-5 py-3">Exam Scope Status</th>
                      <th className="px-5 py-3 text-center">Roster vs Graded</th>
                      <th className="px-5 py-3 text-center">Completion Rate</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-700 dark:text-slate-200">
                    {teacherExamComplianceData.map((row, idx) => (
                      <tr key={`${row.teacherId}_${row.grade}_${row.subject}_${idx}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-slate-800 dark:text-slate-100">{row.teacherName}</div>
                          <div className="text-[10px] text-slate-400 font-mono font-normal">{row.teacherEmail}</div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-brand-600 dark:text-brand-400">{row.subject}</div>
                          <div className="text-[10px] text-slate-500 font-normal">{row.grade}</div>
                        </td>
                        <td className="px-5 py-3.5">
                          {row.isExamCreated ? (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                              <CheckCircle className="h-3 w-3" />
                              <span>
                                {row.examCount > 1
                                  ? `${row.examCount} Exams (${row.examMaxScore} pts total)`
                                  : `Published (${row.examMaxScore} pts)`}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                              <X className="h-3 w-3" />
                              <span>No Exam Scope</span>
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">
                            {row.gradedCount} / {row.enrolledCount} Graded
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <div className="flex flex-col items-center justify-center space-y-1">
                            <span className={`font-mono text-xs font-black ${
                              row.completionRate === 100
                                ? "text-emerald-600 dark:text-emerald-400"
                                : row.completionRate > 0
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}>
                              {row.completionRate}%
                            </span>
                            <div className="w-20 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${
                                  row.completionRate === 100
                                    ? "bg-emerald-500"
                                    : row.completionRate > 0
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                                }`}
                                style={{ width: `${row.completionRate}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {row.pendingCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => setComplianceDrilldownClass(row)}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold transition-colors cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>{row.pendingCount} Pending</span>
                            </button>
                          ) : row.enrolledCount === 0 ? (
                            <span className="text-[10px] text-slate-400 italic">No students enrolled</span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 text-xs font-bold border border-emerald-100 dark:border-emerald-800/40">
                              <CheckCircle className="h-3 w-3" />
                              <span>Complete</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-400 text-sm font-medium">
                No teacher class assignments found for evaluation.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ACADEMIC REPORTS VIEW */}
      {activeTab === "academic" && (
        <div className="space-y-6 animate-fade-in">
          {/* Header Controls Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2">
                <BookOpen className="h-6 w-6 text-brand-600 dark:text-brand-400" />
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-heading">
                  Exam Scores
                </h2>
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                View, filter, and export student exam scores.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 print:hidden">
              <button
                onClick={loadAcademicData}
                disabled={isAcademicLoading}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2.5 text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                title="Refresh exam scores"
              >
                <RefreshCw className={`h-4 w-4 ${isAcademicLoading ? "animate-spin text-brand-600" : ""}`} />
                <span>{isAcademicLoading ? "Refreshing..." : "Refresh"}</span>
              </button>

              <button
                onClick={handleExportAcademicReportExcel}
                className="inline-flex items-center space-x-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold shadow-md transition-all cursor-pointer"
                title="Download formatted Excel spreadsheet with colors, pillars, and grades"
              >
                <Download className="h-4 w-4" />
                <span>Excel</span>
              </button>

              <button
                onClick={handleExportAcademicReportCSV}
                className="inline-flex items-center space-x-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-bold transition-all cursor-pointer"
                title="Download raw CSV file"
              >
                <span>CSV</span>
              </button>

              <button
                onClick={() => window.print()}
                className="inline-flex items-center space-x-2 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white px-4 py-2.5 text-xs font-bold shadow-md transition-all cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>

          {/* Filters Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4 print:hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {/* Search */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Search
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={reportSearchQuery}
                    onChange={(e) => setReportSearchQuery(e.target.value)}
                    placeholder="Search student or exam..."
                    className="w-full pl-9 pr-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 font-medium"
                  />
                </div>
              </div>

              {/* Exam Category Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Exam
                </label>
                <select
                  value={reportFilterExamCategory}
                  onChange={(e) => {
                    hasManualReportFilterRef.current = true;
                    setReportFilterExamCategory(e.target.value);
                  }}
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {reportExamCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat === "All Categories"
                        ? reportFilterQuarter === "All"
                          ? "All Categories (Full Year)"
                          : `All Categories (${reportFilterQuarter} Combined)`
                        : cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Grade Level Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Grade
                </label>
                <select
                  value={reportFilterGrade}
                  onChange={(e) => setReportFilterGrade(e.target.value)}
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {uniqueGradeLevels.map((g) => (
                    <option key={g} value={g}>{g === "All" ? "All Grades" : g}</option>
                  ))}
                </select>
              </div>

              {/* Community Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Community
                </label>
                <select
                  value={reportFilterCommunity}
                  onChange={(e) => setReportFilterCommunity(e.target.value)}
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {uniqueCommunities.map((c) => (
                    <option key={c} value={c}>{c === "All" ? "All Communities" : c}</option>
                  ))}
                </select>
              </div>

              {/* Term Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Term
                </label>
                <select
                  value={reportFilterQuarter}
                  onChange={(e) => {
                    const nextTerm = e.target.value;
                    hasManualReportFilterRef.current = true;
                    setReportFilterQuarter(nextTerm);
                    if (
                      nextTerm !== "All" &&
                      reportFilterExamCategory !== "All Categories" &&
                      !getExamCategoriesForTerm(nextTerm).includes(reportFilterExamCategory)
                    ) {
                      setReportFilterExamCategory(getDefaultExamCategoryForTerm(nextTerm));
                    }
                  }}
                  className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                >
                  {termOptions.map((q) => (
                    <option key={q} value={q}>
                      {q === "All" ? "All Terms" : `${q}${q === activeTermLabel ? " (Current)" : ""}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Sub-View Mode Switcher (Master Pivot vs Deficiencies Audit) */}
          <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
            <div className="flex items-center space-x-2 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-2xs">
              <button
                type="button"
                onClick={() => setAcademicSubView("pivot")}
                className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  academicSubView === "pivot"
                    ? "bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-400 shadow-xs"
                    : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Table className="h-4 w-4" />
                <span>Score Table</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 font-extrabold text-slate-700 dark:text-slate-300">
                  {standardStudents.length + eslStudents.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAcademicSubView("deficiencies")}
                className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  academicSubView === "deficiencies"
                    ? "bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs"
                    : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <AlertTriangle className="h-4 w-4" />
                <span>Missing Scores</span>
                {(standardDeficiencies.length + eslDeficiencies.length) > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-extrabold">
                    {standardDeficiencies.length + eslDeficiencies.length} Pending
                  </span>
                )}
              </button>
            </div>

            {academicSubView === "deficiencies" ? (
              <div className="flex items-center space-x-2.5">
                <button
                  type="button"
                  onClick={handleCopyDeficiencyNotice}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold transition-all cursor-pointer shadow-xs"
                  title="Copy formatted deficiency notice for faculty group chats"
                >
                  {isDeficiencyCopied ? <CheckCheck className="h-4 w-4 text-emerald-400" /> : <ClipboardCopy className="h-4 w-4" />}
                  <span>{isDeficiencyCopied ? "Copied!" : "Copy Reminder"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportDeficienciesExcel}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer shadow-xs"
                  title="Export missing scores audit to Excel"
                >
                  <Download className="h-4 w-4" />
                  <span>Export Missing (Excel)</span>
                </button>
              </div>
            ) : (
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>
                  <strong className="text-slate-800 dark:text-slate-200">{standardStudents.length} Standard</strong> · <strong className="text-slate-800 dark:text-slate-200">{eslStudents.length} ESL</strong> students — <strong className="text-brand-600 dark:text-brand-400">{reportFilterExamCategory}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Academic Report Data Tables */}
          {isAcademicLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-16 text-center text-slate-400 text-sm font-medium shadow-sm">
              Loading exam scores...
            </div>
          ) : academicSubView === "deficiencies" ? (
            /* ════════════════════════════════════════════════════════════════════════
               SUB-VIEW: MISSING SCORES & DEFICIENCIES AUDIT
               ════════════════════════════════════════════════════════════════════════ */
            <div className="space-y-8">
              {/* Deficiency Alert Banner */}
              <div className="p-5 rounded-3xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start space-x-3.5">
                  <div className="p-2.5 rounded-2xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 shrink-0">
                    <FileWarning className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-rose-950 dark:text-rose-100 font-heading">
                      Missing Exam Scores
                    </h4>
                    <p className="text-xs text-rose-800/80 dark:text-rose-300/80 mt-0.5">
                      Students missing one or more scores for <strong>{reportFilterExamCategory}</strong> ({reportFilterQuarter}).
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <span className="text-xs font-black text-rose-700 dark:text-rose-300 bg-white dark:bg-slate-900 px-3.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 shadow-2xs">
                    {standardDeficiencies.length + eslDeficiencies.length} Incomplete
                  </span>
                </div>
              </div>

              {/* Standard Deficiencies Table */}
              {standardDeficiencies.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm space-y-4">
                  <div className="p-5 pb-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="flex items-center space-x-2.5">
                      <div className="h-3 w-3 rounded-full bg-rose-500" />
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading">
                        Standard — Missing Scores
                      </h3>
                    </div>
                    <span className="inline-flex px-3 py-1 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-100 dark:border-rose-800">
                      {standardDeficiencies.length} Students Pending
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          <th className="p-3.5">Student Name</th>
                          <th className="p-3.5">Grade Level</th>
                          <th className="p-3.5">Community</th>
                          <th className="p-3.5">Status</th>
                          <th className="p-3.5">Missing Subjects & Teachers</th>
                          <th className="p-3.5 text-center">Progress</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                        {standardDeficiencies.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="p-3.5 font-bold text-slate-900 dark:text-slate-100">
                              <div>{st.studentName}</div>
                              {st.studentCode && <div className="text-[10px] font-mono text-slate-400 font-normal">{st.studentCode}</div>}
                            </td>
                            <td className="p-3.5 text-slate-700 dark:text-slate-300">{st.gradeLevel}</td>
                            <td className="p-3.5 text-slate-600 dark:text-slate-400">{st.community}</td>
                            <td className="p-3.5">
                              {st.isFullyUnrecorded ? (
                                <span className="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-black bg-rose-50 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                  0 of 8 (Unrecorded)
                                </span>
                              ) : (
                                <span className="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  {st.missingCount} Missing
                                </span>
                              )}
                            </td>
                            <td className="p-3.5">
                              <div className="flex flex-wrap gap-1.5">
                                {st.missingSubjects.map((m, idx) => (
                                  <div
                                    key={idx}
                                    className="inline-flex items-center space-x-1.5 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px]"
                                    title={`Reason: ${m.reason}`}
                                  >
                                    <span className="font-extrabold text-slate-800 dark:text-slate-200">{m.subject}</span>
                                    <span className="text-[9px] text-slate-400">({m.type})</span>
                                    <span className="text-slate-300 dark:text-slate-600">•</span>
                                    <span className="font-bold text-brand-600 dark:text-brand-400">{m.teacherName}</span>
                                    {m.reason.includes("No exam") && (
                                      <span className="text-[9px] px-1 py-0.2 bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 rounded font-semibold">No Exam</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td className="p-3.5 text-center">
                              <div className="flex flex-col items-center justify-center space-y-1">
                                <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                                  {st.completedCount}/{st.totalSubjectsCount}
                                </span>
                                <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full ${st.completedCount === 0 ? "bg-rose-500" : "bg-amber-500"}`}
                                    style={{ width: `${Math.round((st.completedCount / st.totalSubjectsCount) * 100)}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ESL Deficiencies Table */}
              {eslDeficiencies.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm space-y-4">
                  <div className="p-5 pb-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="flex items-center space-x-2.5">
                      <div className="h-3 w-3 rounded-full bg-amber-500" />
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading">
                        ESL — Missing Scores
                      </h3>
                    </div>
                    <span className="inline-flex px-3 py-1 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-100 dark:border-amber-800">
                      {eslDeficiencies.length} Students Pending
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          <th className="p-3.5">Student Name</th>
                          <th className="p-3.5">Level / Grade</th>
                          <th className="p-3.5">Community</th>
                          <th className="p-3.5">Status</th>
                          <th className="p-3.5">Missing Subjects & Teachers</th>
                          <th className="p-3.5 text-center">Progress</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                        {eslDeficiencies.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="p-3.5 font-bold text-slate-900 dark:text-slate-100">
                              <div>{st.studentName}</div>
                              {st.studentCode && <div className="text-[10px] font-mono text-slate-400 font-normal">{st.studentCode}</div>}
                            </td>
                            <td className="p-3.5 text-slate-700 dark:text-slate-300">{st.gradeLevel}</td>
                            <td className="p-3.5 text-slate-600 dark:text-slate-400">{st.community}</td>
                            <td className="p-3.5">
                              {st.isFullyUnrecorded ? (
                                <span className="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-black bg-rose-50 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                  0 Scores (Unrecorded)
                                </span>
                              ) : (
                                <span className="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  {st.missingCount} Missing
                                </span>
                              )}
                            </td>
                            <td className="p-3.5">
                              <div className="flex flex-wrap gap-1.5">
                                {st.missingSubjects.map((m, idx) => (
                                  <div
                                    key={idx}
                                    className="inline-flex items-center space-x-1.5 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px]"
                                    title={`Reason: ${m.reason}`}
                                  >
                                    <span className="font-extrabold text-slate-800 dark:text-slate-200">{m.subject}</span>
                                    <span className="text-[9px] text-slate-400">({m.type})</span>
                                    <span className="text-slate-300 dark:text-slate-600">•</span>
                                    <span className="font-bold text-teal-600 dark:text-teal-400">{m.teacherName}</span>
                                    {m.reason.includes("No exam") && (
                                      <span className="text-[9px] px-1 py-0.2 bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 rounded font-semibold">No Exam</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td className="p-3.5 text-center">
                              <div className="flex flex-col items-center justify-center space-y-1">
                                <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                                  {st.completedCount}/{st.totalSubjectsCount}
                                </span>
                                <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full ${st.completedCount === 0 ? "bg-rose-500" : "bg-amber-500"}`}
                                    style={{ width: `${Math.round((st.completedCount / st.totalSubjectsCount) * 100)}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Zero Deficiencies State */}
              {standardDeficiencies.length === 0 && eslDeficiencies.length === 0 && (
                filteredExams.length === 0 && reportFilterExamCategory !== "1st Monthly Exam" ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-16 text-center space-y-3 shadow-sm">
                    <Calendar className="h-12 w-12 text-brand-500 mx-auto" />
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      No exams yet for {reportFilterExamCategory} ({reportFilterQuarter})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Missing scores will appear here once teachers create exams for this term.
                    </p>
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-emerald-100 dark:border-emerald-900/30 rounded-3xl p-16 text-center space-y-3 shadow-sm">
                    <CheckCircle className="h-12 w-12 text-emerald-500 mx-auto animate-bounce" />
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">All Scores Complete!</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      All matching students have scores recorded for <strong>{reportFilterExamCategory}</strong>.
                    </p>
                  </div>
                )
              )}
            </div>
          ) : (
            /* ════════════════════════════════════════════════════════════════════════
               SUB-VIEW: MASTER PIVOT REPORT (Existing Clean Tables)
               ════════════════════════════════════════════════════════════════════════ */
            <div className="space-y-8">
              {/* Print-only School Header Banner */}
              <div className="hidden print:block mb-6 text-center border-b-2 border-slate-900 pb-3">
                <h1 className="text-base font-black text-black uppercase tracking-wider">Washington School International (Online)</h1>
                <p className="text-xs text-slate-800 font-bold mt-0.5">
                  Exam Scores • {reportFilterExamCategory} {reportFilterQuarter !== "All" ? `• ${reportFilterQuarter}` : ""}
                </p>
                <p className="text-[9px] text-slate-600 font-mono mt-0.5">
                  Generated: {new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })} • Standard ({standardStudents.length}) & ESL ({eslStudents.length}) Students
                </p>
              </div>

              {/* ── Table 1: Standard Curriculum Master Report ── */}
              {standardStudents.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm space-y-4 academic-print-card">
                  <div className="p-5 pb-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4 print:p-0 print:border-none print:mb-2">
                    <div className="flex items-center space-x-2.5">
                      <div className="h-3 w-3 rounded-full bg-brand-500 print:hidden" />
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading print:text-sm print:text-black">
                        Standard Exam Scores
                      </h3>
                    </div>
                    <span className="inline-flex px-3 py-1 rounded-xl text-xs font-bold bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border border-brand-100 dark:border-brand-800 print:border-none print:p-0 print:text-slate-700 print:text-[10px]">
                      {standardStudents.length} Students • 4 Core & 4 Added Subjects
                    </span>
                  </div>

                  <div className="overflow-x-auto academic-print-table-wrap">
                    <table className="w-full text-left text-xs border-collapse academic-print-table">
                      <thead>
                        {/* Row 1: Core Subjects (Left) + Added Subjects (Right) */}
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider print:bg-slate-100 print:text-black">
                          <th rowSpan={2} className="p-3.5 sticky left-0 bg-slate-50 dark:bg-slate-800 z-20 border-r border-slate-200 dark:border-slate-700 print:static print:bg-slate-100 print:p-1 print:text-[8px] min-w-[160px]">
                            Student Name
                          </th>
                          <th rowSpan={2} className="p-3.5 whitespace-nowrap border-r border-slate-200 dark:border-slate-700 print:p-1 print:text-[8px]">
                            Grade Level
                          </th>
                          <th rowSpan={2} className="p-3.5 whitespace-nowrap border-r border-slate-200 dark:border-slate-700 print:p-1 print:text-[8px]">
                            Community
                          </th>

                          {/* 4 Core Subjects on Left */}
                          {STANDARD_CORE_SUBJECTS.map((subj) => (
                            <th
                              key={subj.key}
                              colSpan={3}
                              className={`p-2.5 text-center font-black border-r border-slate-200 dark:border-slate-700 tracking-wider text-xs uppercase ${subj.headerBg} print:p-1 print:text-[8px]`}
                            >
                              {subj.label}
                            </th>
                          ))}

                          {/* 4 Added Subjects on Right */}
                          {STANDARD_ADDED_SUBJECTS.map((subj) => {
                            const label = getPillarHeaderAddedLabel(subj.key, reportFilterGrade);
                            return (
                              <th
                                key={subj.key}
                                colSpan={3}
                                className={`p-2.5 text-center font-black border-r border-slate-200 dark:border-slate-700 tracking-wider text-xs uppercase ${subj.headerBg} print:p-1 print:text-[8px]`}
                              >
                                {label}
                              </th>
                            );
                          })}

                          <th rowSpan={2} className="p-3.5 text-center min-w-[130px] sticky right-0 bg-slate-50 dark:bg-slate-800 z-20 border-l border-slate-200 dark:border-slate-700 print:static print:bg-slate-100 print:p-1 print:text-[8px] print:min-w-0">
                            General Average
                          </th>
                        </tr>

                        {/* Row 2: Sub-headers (Multiple Choice | Essay Vocabs | Total) */}
                        <tr className="border-b border-slate-200 dark:border-slate-700 text-[9px] font-bold uppercase tracking-tight print:text-black">
                          {[...STANDARD_CORE_SUBJECTS, ...STANDARD_ADDED_SUBJECTS].flatMap((subj) => [
                            <th key={`${subj.key}-mc`} className={`py-1.5 px-2 text-center border-r border-slate-200 dark:border-slate-700 text-[8.5px] font-bold italic tracking-tighter ${subj.subHeaderBg} print:p-0.5 print:text-[6.5px]`}>
                              MULTIPLE CHOICE
                            </th>,
                            <th key={`${subj.key}-ev`} className={`py-1.5 px-2 text-center border-r border-slate-200 dark:border-slate-700 text-[8.5px] font-bold italic tracking-tighter ${subj.subHeaderBg} print:p-0.5 print:text-[6.5px]`}>
                              ESSAY VOCABS
                            </th>,
                            <th key={`${subj.key}-tot`} className={`py-1.5 px-2.5 text-center border-r border-slate-300 dark:border-slate-600 text-[9.5px] font-black tracking-wider ${subj.subHeaderBg} print:p-0.5 print:text-[7.5px]`}>
                              TOTAL
                            </th>
                          ])}
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-200 print:divide-slate-300">
                        {standardStudents.map((st) => {
                          const genAvg = st.generalAverage;
                          const avgBadge =
                            genAvg >= 90
                              ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                              : genAvg >= 80
                              ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                              : genAvg >= 75
                              ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                              : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800";

                          return (
                            <tr key={st.id || st.studentName} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors print:hover:bg-transparent">
                              {/* Student Name */}
                              <td className="p-3 font-bold text-slate-900 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800 print:static print:bg-white print:p-1 print:text-[8px] print:text-black">
                                <div>{st.studentName}</div>
                                {st.studentCode && (
                                  <span className="block text-[10px] text-slate-400 font-mono font-normal print:text-[7px] print:text-slate-500">
                                    {st.studentCode}
                                  </span>
                                )}
                              </td>

                              {/* Grade Level */}
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-slate-800 print:p-1 print:text-[8px] print:text-black">
                                {st.gradeLevel}
                              </td>

                              {/* Community */}
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-slate-800 print:p-1 print:text-[8px] print:text-black">
                                {st.community}
                              </td>

                              {/* 8 Subjects (4 Core + 4 Added): 24 Columns */}
                              {[...STANDARD_CORE_SUBJECTS, ...STANDARD_ADDED_SUBJECTS].flatMap((subj) => {
                                const sc = st.subjectScores[subj.key];
                                const hasScore = sc && sc.hasScore;
                                const tooltip =
                                  sc?.tooltip ||
                                  (hasScore
                                    ? `Score: ${sc.earnedScore}/${sc.maxScore} (${sc.percentage}%)${sc.examTitle ? ` • ${sc.examTitle}` : ''}`
                                    : "No score recorded");

                                return [
                                  <td
                                    key={`${subj.key}-mc`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs border-r border-slate-200/50 dark:border-slate-800/50 ${subj.cellBg} print:p-0.5 print:text-[7.5px]`}
                                  >
                                    {hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : ""}
                                  </td>,
                                  <td
                                    key={`${subj.key}-ev`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs border-r border-slate-200/50 dark:border-slate-800/50 ${subj.cellBg} print:p-0.5 print:text-[7.5px]`}
                                  >
                                    {hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : ""}
                                  </td>,
                                  <td
                                    key={`${subj.key}-tot`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs font-black border-r border-slate-300/80 dark:border-slate-700 ${subj.cellBg} ${
                                      hasScore ? "text-slate-900 dark:text-slate-100" : "text-slate-400 dark:text-slate-500 font-bold"
                                    } print:p-0.5 print:text-[8px]`}
                                  >
                                    <div>{hasScore ? sc.earnedScore : 0}</div>
                                    {hasScore && sc.examCount > 1 && (
                                      <div className="text-[9px] font-semibold text-brand-600 dark:text-brand-400 whitespace-nowrap print:hidden">
                                        {sc.examCount} exams • {sc.percentage}%
                                      </div>
                                    )}
                                  </td>
                                ];
                              })}

                              {/* General Average */}
                              <td className="p-3 text-center sticky right-0 bg-white dark:bg-slate-900 z-10 border-l border-slate-100 dark:border-slate-800 print:static print:bg-white print:p-1">
                                <div className="flex flex-col items-center justify-center space-y-1 print:space-y-0">
                                  <span className={`inline-flex items-center space-x-1 px-3 py-1 rounded-xl text-xs font-black border font-mono shadow-2xs ${avgBadge} print:text-[8px] print:p-0.5`}>
                                    <span>{genAvg}%</span>
                                  </span>
                                  <span className="text-[9px] text-slate-400 dark:text-slate-500 font-semibold print:text-[6.5px] print:text-slate-600">
                                    {st.completedCount} of {st.totalSubjectsCount} subjects
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ── Table 2: ESL Program Master Report ── */}
              {eslStudents.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm space-y-4 academic-print-card">
                  <div className="p-5 pb-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4 print:p-0 print:border-none print:mb-2">
                    <div className="flex items-center space-x-2.5">
                      <div className="h-3 w-3 rounded-full bg-teal-500 print:hidden" />
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-heading print:text-sm print:text-black">
                        ESL Exam Scores
                      </h3>
                    </div>
                    <span className="inline-flex px-3 py-1 rounded-xl text-xs font-bold bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border border-teal-100 dark:border-teal-800 print:border-none print:p-0 print:text-slate-700 print:text-[10px]">
                      {eslStudents.length} Students • 4 Core & 4 Added Subjects
                    </span>
                  </div>

                  <div className="overflow-x-auto academic-print-table-wrap">
                    <table className="w-full text-left text-xs border-collapse academic-print-table">
                      <thead>
                        {/* Header Row 1: Core Subjects (Left) + Added Subjects (Right) */}
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider print:bg-slate-100 print:text-black">
                          <th rowSpan={2} className="p-3.5 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 print:static print:bg-slate-100 print:p-1 print:text-[8px] border-r border-slate-200 dark:border-slate-700 min-w-[160px]">
                            Student Name
                          </th>
                          <th rowSpan={2} className="p-3.5 print:p-1 print:text-[8px] border-r border-slate-200 dark:border-slate-700">
                            Level / Grade
                          </th>
                          <th rowSpan={2} className="p-3.5 print:p-1 print:text-[8px] border-r border-slate-200 dark:border-slate-700">
                            Community
                          </th>

                          {/* 4 ESL Core Subjects on Left */}
                          {ESL_CORE_SUBJECTS.map((subj) => (
                            <th
                              key={subj.key}
                              colSpan={3}
                              className={`p-2.5 text-center font-black border-r border-slate-200 dark:border-slate-700 tracking-wider text-xs uppercase ${subj.headerBg} print:p-1 print:text-[8px]`}
                            >
                              {subj.label}
                            </th>
                          ))}

                          {/* 4 ESL Added Subjects on Right */}
                          {ESL_ADDED_SUBJECTS.map((subj) => (
                            <th
                              key={subj.key}
                              colSpan={3}
                              className={`p-2.5 text-center font-black border-r border-slate-200 dark:border-slate-700 tracking-wider text-xs uppercase ${subj.headerBg} print:p-1 print:text-[8px]`}
                            >
                              {subj.label}
                            </th>
                          ))}

                          <th rowSpan={2} className="p-3.5 text-center min-w-[130px] sticky right-0 bg-slate-50 dark:bg-slate-800 z-10 print:static print:bg-slate-100 print:p-1 print:text-[8px] print:min-w-0 border-l border-slate-200 dark:border-slate-700">
                            General Average
                          </th>
                        </tr>

                        {/* Header Row 2: Sub-headers (Multiple Choice | Essay Vocabs | Total) */}
                        <tr className="border-b border-slate-200 dark:border-slate-700 text-[9px] font-bold uppercase tracking-tight print:text-black">
                          {[...ESL_CORE_SUBJECTS, ...ESL_ADDED_SUBJECTS].flatMap((subj) => [
                            <th key={`${subj.key}-mc`} className={`py-1.5 px-2 text-center border-r border-slate-200 dark:border-slate-700 text-[8.5px] font-bold italic tracking-tighter ${subj.subHeaderBg} print:p-0.5 print:text-[6.5px]`}>
                              MULTIPLE CHOICE
                            </th>,
                            <th key={`${subj.key}-ev`} className={`py-1.5 px-2 text-center border-r border-slate-200 dark:border-slate-700 text-[8.5px] font-bold italic tracking-tighter ${subj.subHeaderBg} print:p-0.5 print:text-[6.5px]`}>
                              ESSAY VOCABS
                            </th>,
                            <th key={`${subj.key}-tot`} className={`py-1.5 px-2.5 text-center border-r border-slate-300 dark:border-slate-600 text-[9.5px] font-black tracking-wider ${subj.subHeaderBg} print:p-0.5 print:text-[7.5px]`}>
                              TOTAL
                            </th>
                          ])}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-200 print:divide-slate-300">
                        {eslStudents.map((st) => {
                          const genAvg = st.generalAverage;
                          const avgBadge =
                            genAvg >= 90
                              ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                              : genAvg >= 80
                              ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                              : genAvg >= 75
                              ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                              : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800";

                          return (
                            <tr key={st.id || st.studentName} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors print:hover:bg-transparent">
                              <td className="p-3 font-bold text-slate-900 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 z-10 print:static print:bg-white print:p-1 print:text-[8px] print:text-black border-r border-slate-100 dark:border-slate-800">
                                <div>{st.studentName}</div>
                                {st.studentCode && (
                                  <span className="block text-[10px] text-slate-400 font-mono font-normal print:text-[7px] print:text-slate-500">
                                    {st.studentCode}
                                  </span>
                                )}
                              </td>
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap print:p-1 print:text-[8px] print:text-black border-r border-slate-100 dark:border-slate-800">
                                {st.gradeLevel}
                              </td>
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap print:p-1 print:text-[8px] print:text-black border-r border-slate-100 dark:border-slate-800">
                                {st.community}
                              </td>

                              {/* 8 Subjects (4 Core + 4 Added): 24 Columns */}
                              {[...ESL_CORE_SUBJECTS, ...ESL_ADDED_SUBJECTS].flatMap((subj) => {
                                const sc = st.subjectScores[subj.key];
                                const hasScore = sc && sc.hasScore;
                                const tooltip =
                                  sc?.tooltip ||
                                  (hasScore
                                    ? `Score: ${sc.earnedScore}/${sc.maxScore} (${sc.percentage}%)${sc.examTitle ? ` • ${sc.examTitle}` : ''}`
                                    : "No score recorded");

                                return [
                                  <td
                                    key={`${subj.key}-mc`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs border-r border-slate-200/50 dark:border-slate-800/50 ${subj.cellBg} print:p-0.5 print:text-[7.5px]`}
                                  >
                                    {hasScore && sc.objScore !== undefined && sc.objScore !== null ? sc.objScore : ""}
                                  </td>,
                                  <td
                                    key={`${subj.key}-ev`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs border-r border-slate-200/50 dark:border-slate-800/50 ${subj.cellBg} print:p-0.5 print:text-[7.5px]`}
                                  >
                                    {hasScore && sc.subjScore !== undefined && sc.subjScore !== null ? sc.subjScore : ""}
                                  </td>,
                                  <td
                                    key={`${subj.key}-tot`}
                                    title={tooltip}
                                    className={`p-2 text-center font-mono text-xs font-black border-r border-slate-300/80 dark:border-slate-700 ${subj.cellBg} ${
                                      hasScore ? "text-slate-900 dark:text-slate-100" : "text-slate-400 dark:text-slate-500 font-bold"
                                    } print:p-0.5 print:text-[8px]`}
                                  >
                                    <div>{hasScore ? sc.earnedScore : 0}</div>
                                    {hasScore && sc.examCount > 1 && (
                                      <div className="text-[9px] font-semibold text-brand-600 dark:text-brand-400 whitespace-nowrap print:hidden">
                                        {sc.examCount} exams • {sc.percentage}%
                                      </div>
                                    )}
                                  </td>
                                ];
                              })}

                              {/* General Average */}
                              <td className="p-3 text-center sticky right-0 bg-white dark:bg-slate-900 z-10 border-l border-slate-100 dark:border-slate-800 print:static print:bg-white print:p-1">
                                <div className="flex flex-col items-center justify-center space-y-1 print:space-y-0">
                                  <span className={`inline-flex items-center space-x-1 px-3 py-1 rounded-xl text-xs font-black border font-mono shadow-2xs ${avgBadge} print:text-[8px] print:p-0.5`}>
                                    <span>{genAvg}%</span>
                                  </span>
                                  <span className="text-[9px] text-slate-400 dark:text-slate-500 font-semibold print:text-[6.5px] print:text-slate-600">
                                    {st.completedCount} of {st.totalSubjectsCount} subjects
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Empty state when neither standard nor ESL students match */}
              {standardStudents.length === 0 && eslStudents.length === 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-16 text-center space-y-2 shadow-sm">
                  <BookOpen className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">No exam scores found</p>
                  <p className="text-xs text-slate-400">Try changing the filters above.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: IB WEEKLY LESSON PLANS */}
      {activeTab === "lesson-plans" && (
        <AdminLessonPlansTab
          teachers={teachers}
          currentUser={user}
          onPendingCountChange={setPendingLessonPlansCount}
        />
      )}

      {/* TAB 6: MONTHLY ATTENDANCE REPORTS */}
      {activeTab === "attendance" && (
        <AdminAttendanceReportsTab
          teachers={teachers}
          students={students}
        />
      )}




      {/* Teacher Assessment Compliance: Pending Students Drilldown Modal */}
      {complianceDrilldownClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up max-h-[85vh] overflow-y-auto transition-colors space-y-6">
            <button
              onClick={() => setComplianceDrilldownClass(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-start space-x-3.5">
              <div className="p-2.5 bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white font-heading">
                  Pending Students • {complianceDrilldownClass.subject}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Assigned Teacher: <strong className="text-slate-800 dark:text-slate-200">{complianceDrilldownClass.teacherName}</strong> • {complianceDrilldownClass.grade}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/40 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <span className="font-bold text-amber-900 dark:text-amber-200">
                  {complianceDrilldownClass.pendingStudents.length} of {complianceDrilldownClass.enrolledCount} enrolled students
                </span>{" "}
                <span className="text-amber-700/80 dark:text-amber-400/80">do not have a recorded score for {complianceFilterExamCategory}.</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const names = complianceDrilldownClass.pendingStudents
                    .map((s, idx) => `${idx + 1}. ${s.internationalName || s.fullName || s.name || "Student"} (${s.gradeLevel || s.grade || ""})`)
                    .join("\n");
                  navigator.clipboard.writeText(
                    `Students pending scores for ${complianceDrilldownClass.subject} (${complianceDrilldownClass.grade} - Teacher ${complianceDrilldownClass.teacherName}):\n${names}`
                  );
                  toast.success("Pending students list copied to clipboard!");
                }}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                <span>Copy Student List</span>
              </button>
            </div>

            <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="p-3">#</th>
                    <th className="p-3">Student Name</th>
                    <th className="p-3">Grade</th>
                    <th className="p-3">Community</th>
                    <th className="p-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                  {complianceDrilldownClass.pendingStudents.map((st, idx) => (
                    <tr key={st.id || idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="p-3 text-slate-400 font-mono text-[10px]">{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-900 dark:text-slate-100">
                        {st.internationalName || st.fullName || st.name || "Student"}
                        {st.studentCode && <span className="block text-[10px] text-slate-400 font-mono font-normal">{st.studentCode}</span>}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-400">{st.gradeLevel || st.grade || "—"}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-400">{st.communityName || st.communityCenter || st.community || "—"}</td>
                      <td className="p-3 text-right">
                        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          Score Unrecorded
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setComplianceDrilldownClass(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Provision Teacher Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up max-h-[90vh] overflow-y-auto transition-colors">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors">
                <UserPlus className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading transition-colors">Provision New Teacher</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Register login credentials and configure master schedule.</p>
              </div>
            </div>

            {success ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner transition-colors">
                  <CheckCircle className="h-7 w-7" />
                </div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 transition-colors">Teacher Account Activated!</h4>
                <p className="text-xs text-slate-400 dark:text-slate-500 transition-colors">Master schedule and teacher profile stored successfully.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                {error && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 p-3.5 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50 transition-colors">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2 transition-colors">Teacher Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Alex Rivera"
                      className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-2 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2 transition-colors">Email Address</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="alex.rivera@school.org"
                        className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 pl-9 pr-3 py-2 outline-none focus:border-brand-500 transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2 transition-colors">Login Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 pl-9 pr-3 py-2 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>
                </div>

                {/* Master Schedule Assignments */}
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 transition-colors">
                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider transition-colors">Classroom Master Schedule</label>
                    <button
                      type="button"
                      onClick={handleAddAssignmentField}
                      className="text-[10px] font-bold text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 flex items-center space-x-1 transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Class Assignment</span>
                    </button>
                  </div>

                  <div className="space-y-4 max-h-[300px] overflow-y-auto pr-1">
                    {assignments.map((assignment, index) => (
                      <div key={index} className="bg-slate-50/70 dark:bg-slate-800/50 p-3.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/50 space-y-3 transition-colors">
                        {/* Row 1: Grade & Subject & Delete */}
                        <div className="flex items-center space-x-3">
                          <div className="w-1/2">
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Grade Level</label>
                            <select
                              value={assignment.grade || assignment.gradeLevel || "Grade 1"}
                              onChange={(e) => handleAssignmentChange(index, "grade", e.target.value)}
                              className="w-full text-xs font-bold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            >
                              {GRADE_CATEGORIES.map((cat) => (
                                <optgroup key={cat.label} label={cat.label}>
                                  {cat.options.map(opt => (
                                    <option key={opt} value={opt}>{opt}</option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>

                          <div className="flex-1">
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Subject</label>
                            <input
                              type="text"
                              required
                              placeholder="e.g. Mathematics, Science"
                              value={assignment.subject}
                              onChange={(e) => handleAssignmentChange(index, "subject", e.target.value)}
                              className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1.5 outline-none bg-white dark:bg-slate-800 focus:border-brand-500 transition-colors"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveAssignmentField(index)}
                            disabled={assignments.length === 1}
                            className="p-1.5 mt-4 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 disabled:opacity-30 hover:border-red-100 dark:hover:border-red-800/50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Row 2: Start Time & End Time */}
                        <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-200/40 dark:border-slate-700/40 transition-colors">
                          <div>
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Start Time</label>
                            <input
                              type="time"
                              value={assignment.startTime || "09:00"}
                              onChange={(e) => handleAssignmentChange(index, "startTime", e.target.value)}
                              className="w-full text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            />
                          </div>

                          <div>
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">End Time</label>
                            <input
                              type="time"
                              value={assignment.endTime || "10:00"}
                              onChange={(e) => handleAssignmentChange(index, "endTime", e.target.value)}
                              className="w-full text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            />
                          </div>
                        </div>

                        {/* Row 3: Weekdays Checkboxes */}
                        <div className="pt-1">
                          <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">Schedule Days</label>
                          <div className="flex flex-wrap gap-2">
                            {WEEKDAYS.map((day) => {
                              const isChecked = (assignment.daysOfWeek || []).includes(day);
                              return (
                                <label 
                                  key={day} 
                                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border transition-all select-none ${
                                    isChecked 
                                      ? "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 border-brand-200 dark:border-brand-800/50 font-bold" 
                                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100/50 dark:hover:bg-slate-700/50"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleToggleDay(assignments, setAssignments, index, day)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 text-brand-600 focus:ring-brand-500/20 accent-brand-600 cursor-pointer"
                                  />
                                  <span>{day.substring(0, 3)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3 transition-colors">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="rounded-xl bg-slate-950 dark:bg-brand-600 hover:bg-slate-800 dark:hover:bg-brand-500 text-white px-5 py-2 text-xs font-bold flex items-center space-x-1.5 dark:shadow-md dark:shadow-blue-500/30 dark:hover:shadow-blue-500/50 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{isLoading ? "Provisioning..." : "Provision Instructor"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Edit Teacher Assignments Modal */}
      {isEditModalOpen && editingTeacher && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up max-h-[90vh] overflow-y-auto transition-colors">
            <button
              onClick={() => setIsEditModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors">
                <Pencil className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading transition-colors">Edit Master Schedule</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Modify allocation details and times for {editingTeacher.name}</p>
              </div>
            </div>

            {editSuccess ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner transition-colors">
                  <CheckCircle className="h-7 w-7" />
                </div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 transition-colors">Master Schedule Updated!</h4>
                <p className="text-xs text-slate-400 dark:text-slate-500 transition-colors">Teacher profile has been synchronized successfully.</p>
              </div>
            ) : (
              <form onSubmit={handleEditSubmit} className="space-y-6">
                {editError && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 p-3.5 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50 transition-colors">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{editError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 transition-colors">
                  <div>
                    <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Teacher</span>
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-200 mt-1.5 block transition-colors">{editingTeacher.name}</span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Email Address</span>
                    <span className="text-sm font-bold text-slate-500 dark:text-slate-400 mt-1.5 block transition-colors">{editingTeacher.email}</span>
                  </div>
                </div>

                <div className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 transition-colors">
                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider transition-colors">Classroom Master Schedule</label>
                    <button
                      type="button"
                      onClick={handleAddEditAssignmentField}
                      className="text-[10px] font-bold text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 flex items-center space-x-1 transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Class Assignment</span>
                    </button>
                  </div>

                  <div className="space-y-4 max-h-[300px] overflow-y-auto pr-1">
                    {editAssignments.map((assignment, index) => (
                      <div key={index} className="bg-slate-50/70 dark:bg-slate-800/50 p-3.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/50 space-y-3 transition-colors">
                        {/* Row 1: Grade & Subject & Delete */}
                        <div className="flex items-center space-x-3">
                          <div className="w-1/2">
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Grade Level</label>
                            <select
                              value={assignment.grade || assignment.gradeLevel || "Grade 1"}
                              onChange={(e) => handleEditAssignmentChange(index, "grade", e.target.value)}
                              className="w-full text-xs font-bold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            >
                              {GRADE_CATEGORIES.map((cat) => (
                                <optgroup key={cat.label} label={cat.label}>
                                  {cat.options.map(opt => (
                                    <option key={opt} value={opt}>{opt}</option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>

                          <div className="flex-1">
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Subject</label>
                            <input
                              type="text"
                              required
                              placeholder="e.g. Mathematics, Science"
                              value={assignment.subject}
                              onChange={(e) => handleEditAssignmentChange(index, "subject", e.target.value)}
                              className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1.5 outline-none bg-white dark:bg-slate-800 focus:border-brand-500 transition-colors"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveEditAssignmentField(index)}
                            disabled={editAssignments.length === 1}
                            className="p-1.5 mt-4 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 disabled:opacity-30 hover:border-red-100 dark:hover:border-red-800/50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Row 2: Start Time & End Time */}
                        <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-200/40 dark:border-slate-700/40 transition-colors">
                          <div>
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">Start Time</label>
                            <input
                              type="time"
                              value={assignment.startTime || "09:00"}
                              onChange={(e) => handleEditAssignmentChange(index, "startTime", e.target.value)}
                              className="w-full text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            />
                          </div>

                          <div>
                            <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 transition-colors">End Time</label>
                            <input
                              type="time"
                              value={assignment.endTime || "10:00"}
                              onChange={(e) => handleEditAssignmentChange(index, "endTime", e.target.value)}
                              className="w-full text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors"
                            />
                          </div>
                        </div>

                        {/* Row 3: Weekdays Checkboxes */}
                        <div className="pt-1">
                          <label className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">Schedule Days</label>
                          <div className="flex flex-wrap gap-2">
                            {WEEKDAYS.map((day) => {
                              const isChecked = (assignment.daysOfWeek || []).includes(day);
                              return (
                                <label 
                                  key={day} 
                                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border transition-all select-none ${
                                    isChecked 
                                      ? "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 border-brand-200 dark:border-brand-800/50 font-bold" 
                                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100/50 dark:hover:bg-slate-700/50"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleToggleDay(editAssignments, setEditAssignments, index, day)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 text-brand-600 focus:ring-brand-500/20 accent-brand-600 cursor-pointer"
                                  />
                                  <span>{day.substring(0, 3)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3 transition-colors">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isEditLoading}
                    className="rounded-xl bg-slate-950 dark:bg-brand-600 hover:bg-slate-800 dark:hover:bg-brand-500 text-white px-5 py-2 text-xs font-bold flex items-center space-x-1.5 dark:shadow-md dark:shadow-blue-500/30 dark:hover:shadow-blue-500/50 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{isEditLoading ? "Saving..." : "Save Changes"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Reassign Student Modal */}
      {isReassignModalOpen && reassigningStudent && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up transition-colors">
            <button
              onClick={() => setIsReassignModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors">
                <Pencil className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading transition-colors">Reassign Student Profile</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Allocate {formatStudentName(reassigningStudent)} to an active instructor.</p>
              </div>
            </div>

            {reassignSuccess ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner transition-colors">
                  <CheckCircle className="h-7 w-7" />
                </div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 transition-colors">Student Reassigned!</h4>
                <p className="text-xs text-slate-400 dark:text-slate-500 transition-colors">Student now appears in the new teacher's active roster.</p>
              </div>
            ) : (
              <form onSubmit={handleReassignSubmit} className="space-y-5">
                {reassignError && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 p-3.5 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50 transition-colors">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{reassignError}</span>
                  </div>
                )}

                {/* Class Filter Search */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">
                      Select Classroom Assignments ({selectedClasses.length} Selected)
                    </label>
                  </div>
                  
                  <div className="relative mb-2">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search grade, subject, or teacher..."
                      value={reassignClassSearchQuery}
                      onChange={(e) => setReassignClassSearchQuery(e.target.value)}
                      className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>

                  {/* Scrollable Checkbox List */}
                  <div className="max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 bg-slate-50/50 dark:bg-slate-800/30 space-y-2">
                    {(() => {
                      const allMasterClasses = [];
                      teachers.forEach(t => {
                        (t.assignments || []).forEach(asg => {
                          const g = asg.gradeLevel || asg.grade || "Grade 1";
                          const slug = `${g.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
                          const classTag = `${t.id || t.uid}_${slug}`;
                          const sched = formatScheduleString(asg);
                          const label = `${t.name || "Teacher"}: ${g} - ${asg.subject}${sched ? ` (${sched})` : ""}`;
                          allMasterClasses.push({ classTag, label, teacherName: t.name, grade: g, subject: asg.subject });
                        });
                      });

                      const filtered = allMasterClasses.filter(c => {
                        const term = reassignClassSearchQuery.toLowerCase();
                        return c.label.toLowerCase().includes(term) || c.classTag.toLowerCase().includes(term);
                      });

                      if (filtered.length === 0) {
                        return (
                          <div className="py-8 text-center text-xs text-slate-400">
                            No matching classes found.
                          </div>
                        );
                      }

                      return filtered.map((c) => {
                        const isChecked = selectedClasses.includes(c.classTag);
                        return (
                          <label
                            key={c.classTag}
                            className={`flex items-center space-x-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                              isChecked
                                ? "bg-brand-50/80 dark:bg-brand-900/30 border-brand-300 dark:border-brand-700 text-brand-900 dark:text-brand-200"
                                : "bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/80 hover:border-slate-300 text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                if (isChecked) {
                                  setSelectedClasses(prev => prev.filter(tag => tag !== c.classTag));
                                } else {
                                  setSelectedClasses(prev => [...prev, c.classTag]);
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 accent-brand-600 cursor-pointer shrink-0"
                            />
                            <div className="flex flex-col text-left overflow-hidden">
                              <span className="text-xs font-bold truncate">{c.label}</span>
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate">{c.classTag}</span>
                            </div>
                          </label>
                        );
                      });
                    })()}
                  </div>
                </div>

                <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3 transition-colors">
                  <button
                    type="button"
                    onClick={() => setIsReassignModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isReassignLoading || selectedClasses.length === 0}
                    className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/30 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{isReassignLoading ? "Enrolling..." : `Enroll ${selectedClasses.length} Selected Classes`}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Unassigned Students Selection Modal */}
      {isUnassignedModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up max-h-[85vh] flex flex-col transition-colors">
            <button
              onClick={() => setIsUnassignedModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-5">
              <div className="p-2.5 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 rounded-xl transition-colors">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading transition-colors">Unassigned Students</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Select a student to allocate them to an active teacher and class.</p>
              </div>
            </div>

            {unassignedStudentsList.length > 0 ? (
              <div className="overflow-y-auto space-y-2.5 pr-1 my-2 flex-1 divide-y divide-slate-100 dark:divide-slate-800">
                {unassignedStudentsList.map((student) => (
                  <div key={student.id} className="pt-2.5 first:pt-0 flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">{formatStudentName(student)}</h4>
                      <p className="text-[10px] text-slate-400 font-mono">ID: {student.id}</p>
                    </div>
                    <button
                      onClick={() => {
                        setIsUnassignedModalOpen(false);
                        handleOpenReassignModal(student);
                      }}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 transition-colors cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Reassign</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">All students are currently assigned to active teachers!</div>
            )}
          </div>
        </div>
      )}

      {/* Provision New Student Modal */}
      {isStudentModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up transition-colors">
            <button
              onClick={handleResetStudentModal}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors">
                <UserPlus className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading transition-colors">Provision New Student</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Generate student master code, default PIN, and register account.</p>
              </div>
            </div>

            {studentProvisioningResult ? (
              <div className="py-6 flex flex-col items-center text-center space-y-5 animate-fade-in">
                <div className="h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner">
                  <CheckCircle className="h-7 w-7" />
                </div>

                <div>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white font-heading">
                    Student Provisioned Successfully!
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Student account is active in the Global Master List. Print or share the credentials below.
                  </p>
                </div>

                <div className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-4 space-y-3 text-left">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/50 dark:border-slate-700/50">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Student Name</span>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{studentProvisioningResult.name}</span>
                  </div>
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/50 dark:border-slate-700/50">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Student Code</span>
                    <span className="text-sm font-mono font-bold text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-900/40 px-2.5 py-0.5 rounded-lg border border-brand-200/50 dark:border-brand-800/50">
                      {studentProvisioningResult.code}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Default PIN</span>
                    <span className="text-sm font-mono font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/40 px-2.5 py-0.5 rounded-lg border border-amber-200/50 dark:border-amber-800/50 tracking-widest">
                      {studentProvisioningResult.pin}
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleResetStudentModal}
                  className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-brand-600 text-white font-bold text-xs hover:bg-slate-800 dark:hover:bg-brand-500 transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleProvisionStudent} className="space-y-4">
                {studentProvisioningError && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 p-3.5 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50 transition-colors">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{studentProvisioningError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">Student Name (Official)</label>
                  <input
                    type="text"
                    required
                    value={studentNameInput}
                    onChange={(e) => setStudentNameInput(e.target.value)}
                    placeholder="e.g. Alex Rivera"
                    className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-2 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">International Name (Optional / English)</label>
                  <input
                    type="text"
                    value={studentIntlNameInput}
                    onChange={(e) => setStudentIntlNameInput(e.target.value)}
                    placeholder="e.g. Alex"
                    className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-2 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">Grade Level</label>
                  <select
                    value={studentGradeInput}
                    onChange={(e) => setStudentGradeInput(e.target.value)}
                    className="w-full text-sm font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500 transition-colors"
                  >
                    {GRADE_CATEGORIES.map((cat, idx) => (
                      <optgroup key={idx} label={cat.label}>
                        {cat.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 transition-colors">Community Center / Name</label>
                  <input
                    type="text"
                    value={studentCommunityInput}
                    onChange={(e) => setStudentCommunityInput(e.target.value)}
                    placeholder="e.g. Northside Community Center"
                    className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-2 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3 transition-colors">
                  <button
                    type="button"
                    onClick={handleResetStudentModal}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isStudentLoading}
                    className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/40 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{isStudentLoading ? "Generating Code & PIN..." : "Provision Student"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Manage Student Classes Modal */}
      {isManageClassesModalOpen && selectedManageStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up space-y-6 transition-colors">
            <button
              onClick={() => setIsManageClassesModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                <BookOpen className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white font-heading">
                  Manage Class Enrollments
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Student: <span className="font-bold text-slate-800 dark:text-slate-200">{formatStudentName(selectedManageStudent)}</span> ({selectedManageStudent.gradeLevel || selectedManageStudent.grade || "No Grade"})
                </p>
              </div>
            </div>

            {/* Smart Filter Toggle Bar */}
            <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={showOnlyStudentGrade}
                  onChange={(e) => setShowOnlyStudentGrade(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 accent-brand-600 cursor-pointer"
                />
                <span>
                  Show only {selectedManageStudent.gradeLevel || selectedManageStudent.grade || "Grade"} classes
                </span>
              </label>
            </div>

            {/* Scrollable Master Class List */}
            <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1">
              {(() => {
                const sGrade = (selectedManageStudent.gradeLevel || selectedManageStudent.grade || "").toLowerCase().trim();

                let displayedClasses = masterClassList.filter(c => {
                  if (!showOnlyStudentGrade || !sGrade) return true;
                  const cGrade = (c.grade || "").toLowerCase().trim();
                  return cGrade === sGrade;
                });

                // Alphabetical sort order fallback by Subject then Teacher Name
                displayedClasses.sort((a, b) => {
                  const subjectCompare = (a.subject || "").localeCompare(b.subject || "");
                  if (subjectCompare !== 0) return subjectCompare;
                  return (a.teacherName || "").localeCompare(b.teacherName || "");
                });

                if (displayedClasses.length === 0) {
                  return (
                    <div className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs">
                      {showOnlyStudentGrade
                        ? `No classes matching ${selectedManageStudent.gradeLevel || selectedManageStudent.grade || "this grade"}. Uncheck filter to see all classes.`
                        : "No classes created yet in the master schedule."}
                    </div>
                  );
                }

                return displayedClasses.map((c, idx) => {
                  const isEnrolled = Array.isArray(selectedManageStudent.enrolledClasses) && selectedManageStudent.enrolledClasses.includes(c.classTag);
                  return (
                    <div
                      key={idx}
                      className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                        isEnrolled
                          ? "bg-emerald-50/40 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800/50"
                          : "bg-white dark:bg-slate-800/50 border-slate-100 dark:border-slate-800 hover:border-slate-200"
                      }`}
                    >
                      <div className="flex flex-col text-left">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {c.grade} — {c.subject}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                          Teacher: {c.teacherName}
                        </span>
                      </div>

                      <button
                        disabled={isTogglingEnrollment}
                        onClick={() => handleToggleStudentClass(c, isEnrolled)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50 ${
                          isEnrolled
                            ? "bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50 hover:bg-red-100 dark:hover:bg-red-900/50"
                            : "bg-brand-600 hover:bg-brand-700 text-white shadow-sm"
                        }`}
                      >
                        {isEnrolled ? "Unenroll" : "Enroll"}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Modal Footer */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setIsManageClassesModalOpen(false)}
                className="rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white px-5 py-2 text-xs font-bold shadow-sm transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Student Profile Modal */}
      {isEditStudentModalOpen && editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up space-y-5 transition-colors">
            <button
              onClick={() => setIsEditStudentModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                <Pencil className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white font-heading">
                  Edit Student Profile
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  Update basic demographic information. Login credentials remain immutable.
                </p>
              </div>
            </div>

            {editStudentSuccess ? (
              <div className="py-10 flex flex-col items-center justify-center space-y-3">
                <div className="h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner">
                  <CheckCircle className="h-7 w-7" />
                </div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">Student Profile Updated!</h4>
                <p className="text-xs text-slate-400">Student details saved.</p>
              </div>
            ) : (
              <form onSubmit={handleSaveStudentProfile} className="space-y-4">
                {editStudentError && (
                  <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 p-3.5 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/50">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{editStudentError}</span>
                  </div>
                )}

                {/* International Name */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading">
                    International / Primary Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editStudentIntlName}
                    onChange={(e) => setEditStudentIntlName(e.target.value)}
                    placeholder="e.g. Alex Smith"
                    className="w-full text-sm font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                {/* National Name */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading">
                    National Name / Translation (Optional)
                  </label>
                  <input
                    type="text"
                    value={editStudentNationalName}
                    onChange={(e) => setEditStudentNationalName(e.target.value)}
                    placeholder="e.g. 本国名"
                    className="w-full text-sm font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                {/* Community Center */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading">
                    Community Center / Name
                  </label>
                  <input
                    type="text"
                    value={editStudentCommunity}
                    onChange={(e) => setEditStudentCommunity(e.target.value)}
                    placeholder="e.g. Northside Community Center"
                    className="w-full text-sm font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>

                {/* Categorized Grade Level Dropdown */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading">
                    Grade Level
                  </label>
                  <select
                    value={editStudentGrade}
                    onChange={(e) => setEditStudentGrade(e.target.value)}
                    className="w-full text-sm font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 transition-colors cursor-pointer"
                  >
                    {GRADE_CATEGORIES.map((cat, idx) => (
                      <optgroup key={idx} label={cat.label}>
                        {cat.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                {/* Immutable Login Credentials Notice */}
                <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-500 flex items-center justify-between">
                  <span>Student Code: <strong className="font-mono text-slate-700 dark:text-slate-300">{editingStudent.studentCode || '—'}</strong></span>
                  <span>PIN: <strong className="font-mono text-slate-700 dark:text-slate-300">{editingStudent.defaultPin || '—'}</strong></span>
                </div>

                {/* Modal Footer */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setIsEditStudentModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isEditStudentLoading}
                    className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{isEditStudentLoading ? "Saving Changes..." : "Save Changes"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Academic Term Calendar Configuration Modal */}
      {isTermCalendarModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                  <Calendar className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 font-heading">
                    Academic Term Calendar
                  </h3>
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    Sets Term 1–3 date windows so Vocabulary, Math Diary, and E-Class Record reset automatically each term.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTermCalendarModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTermCalendar} className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1">
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                    Academic Year Label
                  </label>
                  <input
                    type="text"
                    value={calendarDraft.academicYear || ""}
                    onChange={(e) =>
                      setCalendarDraft((prev) => ({ ...prev, academicYear: e.target.value }))
                    }
                    placeholder="SY 2026-2027"
                    className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                  />
                </div>
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-xs font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                  Today: {getActiveTermLabel(calendarDraft)}
                </div>
              </div>

              <div className="space-y-3">
                {["TERM 1", "TERM 2", "TERM 3"].map((termKey) => {
                  const termObj = calendarDraft.terms?.[termKey] || DEFAULT_ACADEMIC_CALENDAR.terms[termKey];
                  return (
                    <div
                      key={termKey}
                      className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                          {termObj.label}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400">
                          {termObj.startDate} to {termObj.endDate}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                            Start Date
                          </label>
                          <input
                            type="date"
                            required
                            value={termObj.startDate || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCalendarDraft((prev) => ({
                                ...prev,
                                terms: {
                                  ...prev.terms,
                                  [termKey]: { ...prev.terms[termKey], startDate: val }
                                }
                              }));
                            }}
                            className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                            End Date (Term Exam)
                          </label>
                          <input
                            type="date"
                            required
                            value={termObj.endDate || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCalendarDraft((prev) => ({
                                ...prev,
                                terms: {
                                  ...prev.terms,
                                  [termKey]: { ...prev.terms[termKey], endDate: val }
                                }
                              }));
                            }}
                            className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500 cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCalendarDraft(DEFAULT_ACADEMIC_CALENDAR)}
                  className="text-xs font-bold text-slate-500 hover:text-brand-600 dark:hover:text-brand-400 underline cursor-pointer"
                >
                  Reset to SY 2026–2027 Defaults
                </button>
                <div className="flex items-center space-x-2.5">
                  <button
                    type="button"
                    onClick={() => setIsTermCalendarModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCalendar}
                    className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle className="h-4 w-4" />
                    <span>{isSavingCalendar ? "Saving..." : "Save Term Calendar"}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subtle Footer R2 Storage & Auto-Cleanup Quick-Check Modal */}
      {isStorageModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-heading">
                  File Storage &amp; Cleanup
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Old student files clear automatically 14 days after each term ends.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStorageModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!isMediaWorkerConfigured() ? (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                File storage is not set up yet.
              </div>
            ) : isLoadingStorage ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Checking storage...
              </div>
            ) : storageSummary ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Profile Photos (Kept)</div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {storageSummary.byCategory?.avatars?.count || 0} files
                    </div>
                    <div className="text-[11px] text-slate-500">{formatFileSize(storageSummary.byCategory?.avatars?.bytes || 0)}</div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Task Diagrams (Kept)</div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {storageSummary.byCategory?.taskMedia?.count || 0} files
                    </div>
                    <div className="text-[11px] text-slate-500">{formatFileSize(storageSummary.byCategory?.taskMedia?.bytes || 0)}</div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Student Uploads</div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {storageSummary.byCategory?.submissions?.count || 0} files
                    </div>
                    <div className="text-[11px] text-slate-500">{formatFileSize(storageSummary.byCategory?.submissions?.bytes || 0)}</div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50">
                    <div className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Expired (Ready)</div>
                    <div className="text-base font-extrabold text-amber-800 dark:text-amber-200 mt-0.5">
                      {storageSummary.expiredSubmissions?.count || 0} files
                    </div>
                    <div className="text-[11px] text-amber-700 dark:text-amber-300">{formatFileSize(storageSummary.expiredSubmissions?.bytes || 0)}</div>
                  </div>
                </div>

                {cleanupPreview && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    {cleanupPreview.dryRun ? (
                      <span>Dry Run: <strong>{cleanupPreview.expiredFoundCount}</strong> expired file(s) ({formatFileSize(cleanupPreview.freedBytes)}) checked across {cleanupPreview.checkedCount} submissions.</span>
                    ) : (
                      <span>Cleanup Complete: Deleted <strong>{cleanupPreview.deletedCount}</strong> file(s), freed {formatFileSize(cleanupPreview.freedBytes)}.</span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleOpenStorageModal}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Refresh
                  </button>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      disabled={isRunningCleanup}
                      onClick={() => handleRunR2Cleanup(true)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      Preview Expired
                    </button>
                    <button
                      type="button"
                      disabled={isRunningCleanup}
                      onClick={() => handleRunR2Cleanup(false)}
                      className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      {isRunningCleanup ? "Running..." : "Clean Up Now"}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
