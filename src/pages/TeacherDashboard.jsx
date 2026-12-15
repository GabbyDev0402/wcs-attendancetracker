import { teacherStudents } from "../utils/rosterQueries";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { db } from "../firebase/config";
import { collection, query, where, getDocs, doc, updateDoc, onSnapshot } from "firebase/firestore";
import { cachedQuery, cachedView, invalidateCache } from "../utils/firestoreCache";
import {
  getTermSessionCutoffYmd,
  runDateScopedQueryWithFallback
} from "../utils/sessionQueryUtils";
import { useAuth } from "../context/AuthContext";
import { toast } from "../context/FeedbackContext";
import {
  formatStudentName,
  formatDisplayName,
  formatFirstName,
  formatFriendlyDate,
  getStudentInitials,
  formatTime12Hour,
  formatScheduleString
} from "../utils/helpers";
import RichTextInput from "../components/RichTextInput";
import RichTextDisplay from "../components/RichTextDisplay";
import ImageAnnotationCanvas from "../components/ImageAnnotationCanvas";
import {
  isRichTextEmpty,
  richTextToPlainPreview,
  sanitizeRichHtml
} from "../utils/richTextUtils";
import { isMediaExpired } from "../utils/mediaUtils";
import {
  DIARY_LETTER_GRADES,
  DEFAULT_WRITING_COMMENT_TEMPLATES,
  getDiaryGradesForMode,
  getDiaryGradeConfig,
  getDiaryGradeBucket,
  resolveWritingModeForGrade,
  resolveTeacherCommentTemplates
} from "../utils/diaryGradingUtils";
import {
  formatCompactShortDate,
  formatRelativeWaitingTime,
  countRichTextWords,
  parseDiaryEntryPreview,
  detectDiaryEntryType,
  isQuickCommentAdded,
  getDiaryGradeTierActiveClasses,
  filterAndSortDiaries
} from "../utils/diaryReviewUtils";
import DiaryGradingGuide from "../components/DiaryGradingGuide";
import {
  DEFAULT_ACADEMIC_CALENDAR,
  getTodayManilaYmd,
  getActiveTermKey,
  getActiveTermLabel
} from "../utils/academicCalendar";
import { loadAcademicCalendar } from "../utils/academicCalendarService";
import {
  computeTeacherAttendanceMetrics,
  classifyTodaysTimetable,
  getManilaNowMinutes
} from "../utils/teacherMetricsUtils";
import {
  Users,
  Calendar,
  BookOpen,
  CheckCircle2,
  Clock,
  ArrowRight,
  TrendingUp,
  AlertTriangle,
  GraduationCap,
  Pencil,
  X,
  MessageSquare,
  FileText,
  Bell,
  CheckSquare,
  RefreshCw,
  HelpCircle,
  Plus,
  Trash2,
  RotateCcw,
  Sparkles,
  Settings2,
  Search,
  ChevronLeft,
  ChevronRight,
  Check,
  Image as ImageIcon,
  Palette,
  Play
} from "lucide-react";

let teacherSessionsDateIndexReady = true;

export default function TeacherDashboard() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, refreshUser } = useAuth();
  const [teacherClasses, setTeacherClasses] = useState([]);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [academicCalendar, setAcademicCalendar] = useState(DEFAULT_ACADEMIC_CALENDAR);
  const [attendanceScope, setAttendanceScope] = useState("TERM"); // "TERM" | "ALL"
  const [nowMinutes, setNowMinutes] = useState(() => getManilaNowMinutes());
  const [rawSessions, setRawSessions] = useState([]);
  const [rawEnrolledStudents, setRawEnrolledStudents] = useState([]);
  const [classNameMapState, setClassNameMapState] = useState({});
  const [stats, setStats] = useState({
    totalClasses: 0,
    totalStudents: 0,
    pendingToday: 0
  });

  const [todaySessions, setTodaySessions] = useState([]);
  const todayStr = getTodayManilaYmd();
  const todayWeekday = new Date().toLocaleDateString("en-US", { weekday: "long" });
  const activeTermKey = getActiveTermKey(academicCalendar, todayStr);
  const activeTermLabel = getActiveTermLabel(academicCalendar, todayStr);

  useEffect(() => {
    loadAcademicCalendar().then((cal) => {
      setAcademicCalendar(cal);
    });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMinutes(getManilaNowMinutes());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Real-time Pending Submissions by Class States
  const [pendingVocabsByClass, setPendingVocabsByClass] = useState({});
  const [pendingTasksByClass, setPendingTasksByClass] = useState({});
  const [indexErrorUrls, setIndexErrorUrls] = useState([]);

  // Math Teacher Detection & Sidebar-Driven Diary Grading Tab
  const isMathTeacher = (user?.assignments || []).some(a => (a.subject || '').toLowerCase().includes('math'));
  const activeTeacherTab = isMathTeacher && searchParams.get("tab") === "diaries" ? "diaries" : "overview";
  const [hasVisitedOverview, setHasVisitedOverview] = useState(
    () => activeTeacherTab === "overview"
  );
  useEffect(() => {
    if (activeTeacherTab === "overview") {
      setHasVisitedOverview(true);
    }
  }, [activeTeacherTab]);
  const [hasFullTeacherSessions, setHasFullTeacherSessions] = useState(false);
  useEffect(() => {
    setHasFullTeacherSessions(false);
  }, [user?.id]);
  const [pendingDiaries, setPendingDiaries] = useState([]);
  const [isPendingDiariesLoading, setIsPendingDiariesLoading] = useState(false);
  const [selectedDiary, setSelectedDiary] = useState(null);
  const [diaryFeedbackText, setDiaryFeedbackText] = useState("");
  const [diaryLetterGrade, setDiaryLetterGrade] = useState("A");
  const [diaryReviewMode, setDiaryReviewMode] = useState("diary"); // "diary" | "essay"
  const [showDiaryGuide, setShowDiaryGuide] = useState(false);
  const [isManagingTemplates, setIsManagingTemplates] = useState(false);
  const [teacherTemplates, setTeacherTemplates] = useState(() =>
    resolveTeacherCommentTemplates(user?.diaryCommentTemplates)
  );
  const [newTemplateInput, setNewTemplateInput] = useState("");
  const [isSavingTemplates, setIsSavingTemplates] = useState(false);
  const [isDiaryModalOpen, setIsDiaryModalOpen] = useState(false);
  const [isGradingDiary, setIsGradingDiary] = useState(false);

  useEffect(() => {
    setTeacherTemplates(resolveTeacherCommentTemplates(user?.diaryCommentTemplates));
  }, [user?.diaryCommentTemplates]);

  // Diary Review Inbox & Graded Archive State
  const [diaryInboxTab, setDiaryInboxTab] = useState("pending"); // "pending" | "checked"
  const [diarySearchQuery, setDiarySearchQuery] = useState("");
  const [diaryGradeFilter, setDiaryGradeFilter] = useState("ALL");
  const [gradedDiaryRangeFilter, setGradedDiaryRangeFilter] = useState("7days"); // "7days" | "30days" | "all"
  const [rawGradedDiaries, setRawGradedDiaries] = useState([]);
  const [gradedDiaryDateFilter, setGradedDiaryDateFilter] = useState("");
  const [isGradedDiariesLoading, setIsGradedDiariesLoading] = useState(false);
  const [hasLoadedGradedDiaries, setHasLoadedGradedDiaries] = useState(false);
  const [diaryModalSourceTab, setDiaryModalSourceTab] = useState("pending");

  // Parse classes from teacher assignments
  useEffect(() => {
    if (!user) return;

    const parsedClasses = (user.assignments || []).map((asg) => {
      const gradeVal = asg.grade || asg.gradeLevel || "Grade 1";
      const classSlug = `${gradeVal.replace(/\s+/g, '-').toLowerCase()}-${asg.subject.replace(/\s+/g, '-').toLowerCase()}`;
      const daysArr = asg.daysOfWeek || asg.scheduleDays || asg.days || [];

      return {
        id: classSlug,
        name: `${gradeVal} ${asg.subject}`,
        grade: gradeVal,
        subject: asg.subject,
        section: asg.room || "Main Room",
        startTime: asg.startTime || "09:00",
        endTime: asg.endTime || "10:00",
        daysOfWeek: daysArr,
        scheduleDays: daysArr
      };
    });

    setTeacherClasses(parsedClasses);
  }, [user?.id, JSON.stringify(user?.assignments)]);

  // Load pending diaries via real-time listener; lazy-load graded archive on Diaries tab
  useEffect(() => {
    if (!isMathTeacher || !user || activeTeacherTab !== "diaries") return;

    const currentTeacherUid = user.id || user.uid;

    // 1. Pending Diaries Listener (Strict Math Teacher Isolation)
    const qPending = query(
      collection(db, "diaries"),
      where("status", "==", "pending"),
      where("mathTeacherId", "==", currentTeacherUid)
    );

    const unsubPending = onSnapshot(qPending, (snap) => {
      const items = snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .filter(d => d.mathTeacherId === currentTeacherUid);
      setPendingDiaries(items);
      setIsPendingDiariesLoading(false);
      invalidateCache(`teacher_pending_diary_count_${currentTeacherUid}`);
      window.dispatchEvent(
        new CustomEvent("wsi:pending-diaries-count", { detail: { count: items.length } })
      );
    }, (e) => {
      console.error("Error listening to pending diaries:", e);
      setIsPendingDiariesLoading(false);
    });

    return () => {
      unsubPending();
    };
  }, [isMathTeacher, user?.id, activeTeacherTab]);

  const loadGradedDiaries = useCallback(
    async (forceRefresh = false) => {
      const currentTeacherUid = user?.id || user?.uid;
      if (!isMathTeacher || !currentTeacherUid) return;
      setIsGradedDiariesLoading(true);
      try {
        const items = await cachedQuery(
          `teacher_graded_diaries_${currentTeacherUid}`,
          async () => {
            const qGraded = query(
              collection(db, "diaries"),
              where("status", "==", "graded"),
              where("mathTeacherId", "==", currentTeacherUid)
            );
            const snap = await getDocs(qGraded);
            return snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .filter((d) => d.mathTeacherId === currentTeacherUid);
          },
          { forceRefresh }
        );
        setRawGradedDiaries(items);
        setHasLoadedGradedDiaries(true);
      } catch (e) {
        console.error("Error loading graded diaries archive:", e);
      } finally {
        setIsGradedDiariesLoading(false);
      }
    },
    [isMathTeacher, user?.id, user?.uid]
  );

  useEffect(() => {
    if (
      activeTeacherTab === "diaries" &&
      diaryInboxTab === "checked" &&
      !hasLoadedGradedDiaries &&
      isMathTeacher &&
      user?.id
    ) {
      loadGradedDiaries(false);
    }
  }, [
    activeTeacherTab,
    diaryInboxTab,
    hasLoadedGradedDiaries,
    isMathTeacher,
    user?.id,
    loadGradedDiaries
  ]);

  // Real-time Pending Vocab Submissions by Class Listener
  useEffect(() => {
    if (!user?.id || !hasVisitedOverview) return;

    const qPendingVocabs = query(
      collection(db, "vocab_submissions"),
      where("status", "==", "pending"),
      where("teacherId", "==", user.id)
    );

    const unsubPendingVocabs = onSnapshot(qPendingVocabs, (snap) => {
      const counts = {};
      snap.docs.forEach(docSnap => {
        const data = docSnap.data();
        if (data.classId) {
          const cId = data.classId;
          const rawId = data.rawClassId || (cId.includes("_") ? cId.split("_")[1] : cId);

          counts[cId] = (counts[cId] || 0) + 1;
          if (rawId && rawId !== cId) {
            counts[rawId] = (counts[rawId] || 0) + 1;
          }
          const fullTag = `${user.id}_${rawId}`;
          if (fullTag !== cId) {
            counts[fullTag] = (counts[fullTag] || 0) + 1;
          }
        }
      });
      setPendingVocabsByClass(counts);
    }, (e) => {
      console.error("Error listening to pending vocab submissions count:", e);
    });

    return () => unsubPendingVocabs();
  }, [user?.id, hasVisitedOverview]);

  // Real-time Pending Task Submissions by Class Listener (Zero-cost: teacherId + status filter)
  useEffect(() => {
    if (!user?.id || !hasVisitedOverview) return;

    const qPendingTasks = query(
      collection(db, "task_submissions"),
      where("teacherId", "==", user.id),
      where("status", "in", ["turned_in", "pending_review", "pending"])
    );

    const unsubPendingTasks = onSnapshot(qPendingTasks, (snap) => {
      const counts = {};
      snap.docs.forEach(docSnap => {
        const data = docSnap.data();
        if (data.classId) {
          const cId = data.classId;
          const rawId = data.rawClassId || (cId.includes("_") ? cId.split("_").slice(1).join("_") : cId);

          counts[cId] = (counts[cId] || 0) + 1;
          if (rawId && rawId !== cId) {
            counts[rawId] = (counts[rawId] || 0) + 1;
          }
          const fullTag = `${user.id}_${rawId}`;
          if (fullTag !== cId) {
            counts[fullTag] = (counts[fullTag] || 0) + 1;
          }
        }
      });
      setPendingTasksByClass(counts);
      setIndexErrorUrls(prev => prev.filter(item => item.collection !== "task_submissions"));
    }, (err) => {
      console.warn("Index required for task_submissions:", err.message);
      const match = err.message.match(/https:\/\/console\.firebase\.google\.com[^\s]*/);
      if (match) {
        setIndexErrorUrls(prev => [
          ...prev.filter(item => item.collection !== "task_submissions"),
          { collection: "task_submissions", name: "Tasks Submissions", url: match[0] }
        ]);
      }
    });

    return () => unsubPendingTasks();
  }, [user?.id, hasVisitedOverview]);

  const loadPendingDiaries = () => { };

  const getDiaryStudentMeta = (diary) => {
    const matchedStudent = (rawEnrolledStudents || []).find(
      (s) => s?.id === diary?.studentId || s?.uid === diary?.studentId
    );
    const gradeLabel =
      diary?.gradeLevel || matchedStudent?.gradeLevel || matchedStudent?.grade || "";
    const mode =
      diary?.writingMode === "essay" || diary?.writingMode === "diary"
        ? diary.writingMode
        : resolveWritingModeForGrade(gradeLabel);
    return { gradeLabel, mode };
  };

  const availableDiaryGrades = useMemo(() => {
    const set = new Set();
    [...pendingDiaries, ...rawGradedDiaries].forEach((d) => {
      const { gradeLabel } = getDiaryStudentMeta(d);
      if (gradeLabel) set.add(gradeLabel);
    });
    (rawEnrolledStudents || []).forEach((s) => {
      const g = s?.gradeLevel || s?.grade;
      if (g) set.add(g);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [pendingDiaries, rawGradedDiaries, rawEnrolledStudents]);

  const filteredPendingDiaries = useMemo(
    () =>
      filterAndSortDiaries({
        diaries: pendingDiaries,
        tab: "pending",
        searchQuery: diarySearchQuery,
        gradeFilter: diaryGradeFilter,
        todayStr,
        resolveGradeLabel: (d) => getDiaryStudentMeta(d).gradeLabel
      }),
    [pendingDiaries, diarySearchQuery, diaryGradeFilter, todayStr, rawEnrolledStudents]
  );

  const filteredCheckedDiaries = useMemo(
    () =>
      filterAndSortDiaries({
        diaries: rawGradedDiaries,
        tab: "checked",
        searchQuery: diarySearchQuery,
        gradeFilter: diaryGradeFilter,
        rangeFilter: gradedDiaryRangeFilter,
        dateFilter: gradedDiaryDateFilter,
        todayStr,
        resolveGradeLabel: (d) => getDiaryStudentMeta(d).gradeLabel
      }),
    [
      rawGradedDiaries,
      diarySearchQuery,
      diaryGradeFilter,
      gradedDiaryRangeFilter,
      gradedDiaryDateFilter,
      todayStr,
      rawEnrolledStudents
    ]
  );

  const activeModalDiaryList =
    diaryModalSourceTab === "checked" ? filteredCheckedDiaries : filteredPendingDiaries;

  const currentModalDiaryIndex = selectedDiary
    ? activeModalDiaryList.findIndex(
        (d) => (d.id || `${d.studentId}-${d.date}`) === (selectedDiary.id || `${selectedDiary.studentId}-${selectedDiary.date}`)
      )
    : -1;

  useEffect(() => {
    if (!isDiaryModalOpen) return;
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setIsDiaryModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isDiaryModalOpen]);

  const handleOpenDiaryModal = (diary, sourceTab = diaryInboxTab) => {
    if (!diary) return;
    const { mode } = getDiaryStudentMeta(diary);
    setDiaryModalSourceTab(sourceTab);
    setSelectedDiary(diary);
    setDiaryFeedbackText(diary.feedback || "");
    setDiaryLetterGrade(diary.letterGrade || "A");
    setDiaryReviewMode(mode);
    setDiaryImageAnnotations(diary.imageAnnotations || {});
    setShowDiaryGuide(false);
    setIsManagingTemplates(false);
    setNewTemplateInput("");
    setIsDiaryModalOpen(true);
  };

  const [diaryImageAnnotations, setDiaryImageAnnotations] = useState({});

  const handleInsertTemplateComment = (templateText) => {
    const clean = String(templateText || "").trim();
    if (!clean) return;
    if (isQuickCommentAdded(diaryFeedbackText, clean)) return;
    if (isRichTextEmpty(diaryFeedbackText)) {
      setDiaryFeedbackText(`<p>${clean}</p>`);
    } else {
      setDiaryFeedbackText((prev) => `${prev}<p>${clean}</p>`);
    }
  };

  const persistTeacherTemplates = async (nextTemplates, toastMsg = "Comment templates saved!") => {
    const uid = user?.id || user?.uid;
    setTeacherTemplates(nextTemplates);
    if (!uid) return;
    setIsSavingTemplates(true);
    try {
      await updateDoc(doc(db, "users", uid), {
        diaryCommentTemplates: nextTemplates,
        updatedAt: new Date().toISOString()
      });
      if (refreshUser) await refreshUser();
      if (toastMsg) toast.success(toastMsg);
    } catch (err) {
      toast.error("Failed to save templates: " + err.message);
    } finally {
      setIsSavingTemplates(false);
    }
  };

  const handleAddCustomTemplate = async () => {
    const text = newTemplateInput.trim();
    if (!text) return;
    const bucket = getDiaryGradeBucket(diaryLetterGrade);
    const modeBuckets = teacherTemplates[diaryReviewMode] || {};
    const currentList = modeBuckets[bucket] || [];
    const next = {
      ...teacherTemplates,
      [diaryReviewMode]: {
        ...modeBuckets,
        [bucket]: [...currentList, text]
      }
    };
    setNewTemplateInput("");
    await persistTeacherTemplates(next, "Added quick comment!");
  };

  const handleDeleteCustomTemplate = async (bucket, idxToRemove) => {
    const modeBuckets = teacherTemplates[diaryReviewMode] || {};
    const next = {
      ...teacherTemplates,
      [diaryReviewMode]: {
        ...modeBuckets,
        [bucket]: (modeBuckets[bucket] || []).filter((_, i) => i !== idxToRemove)
      }
    };
    await persistTeacherTemplates(next, "Comment removed.");
  };

  const handleResetTemplatesForBucket = async (bucket) => {
    const modeBuckets = teacherTemplates[diaryReviewMode] || {};
    const modeDefaults = DEFAULT_WRITING_COMMENT_TEMPLATES[diaryReviewMode] || DEFAULT_WRITING_COMMENT_TEMPLATES.diary;
    const next = {
      ...teacherTemplates,
      [diaryReviewMode]: {
        ...modeBuckets,
        [bucket]: [...(modeDefaults[bucket] || [])]
      }
    };
    await persistTeacherTemplates(
      next,
      `Reset ${diaryReviewMode === "essay" ? "Essay" : "Diary"} Group ${bucket} comments to default.`
    );
  };

  const handleGradeDiarySubmit = async (e, { advanceNext = false } = {}) => {
    if (e?.preventDefault) e.preventDefault();
    if (!selectedDiary || isGradingDiary) return;

    const currentKey = selectedDiary.id || `${selectedDiary.studentId}-${selectedDiary.date}`;
    let nextPendingDiary = null;
    if (advanceNext && diaryModalSourceTab === "pending") {
      const idx = filteredPendingDiaries.findIndex(
        (d) => (d.id || `${d.studentId}-${d.date}`) === currentKey
      );
      const remaining = filteredPendingDiaries.filter(
        (d) => (d.id || `${d.studentId}-${d.date}`) !== currentKey
      );
      if (idx !== -1 && idx < filteredPendingDiaries.length - 1) {
        nextPendingDiary = filteredPendingDiaries[idx + 1];
      } else if (remaining.length > 0) {
        nextPendingDiary = remaining[0];
      }
    }

    setIsGradingDiary(true);
    try {
      const docId = selectedDiary.id || `${selectedDiary.studentId}-${selectedDiary.date}`;
      const docRef = doc(db, "diaries", docId);
      const cleanFeedback = isRichTextEmpty(diaryFeedbackText)
        ? ""
        : sanitizeRichHtml(diaryFeedbackText);

      await updateDoc(docRef, {
        status: "graded",
        letterGrade: diaryLetterGrade,
        writingMode: diaryReviewMode,
        feedback: cleanFeedback,
        imageAnnotations: diaryImageAnnotations
      });

      const currentTeacherUid = user?.id || user?.uid;
      if (currentTeacherUid) {
        invalidateCache(`teacher_graded_diaries_${currentTeacherUid}`);
        invalidateCache(`teacher_diaries_${currentTeacherUid}`);
      }
      const updatedDiary = {
        ...selectedDiary,
        id: docId,
        status: "graded",
        letterGrade: diaryLetterGrade,
        writingMode: diaryReviewMode,
        feedback: cleanFeedback,
        imageAnnotations: diaryImageAnnotations
      };
      setRawGradedDiaries((prev) => [
        updatedDiary,
        ...prev.filter((d) => (d.id || `${d.studentId}-${d.date}`) !== docId)
      ]);

      if (advanceNext && nextPendingDiary) {
        toast.success("Saved! Loading next entry…");
        handleOpenDiaryModal(nextPendingDiary, "pending");
      } else {
        toast.success(
          advanceNext && diaryModalSourceTab === "pending"
            ? "All caught up! Every pending diary is reviewed."
            : "Diary graded & feedback sent!"
        );
        setIsDiaryModalOpen(false);
        setSelectedDiary(null);
        setDiaryFeedbackText("");
        setDiaryImageAnnotations({});
      }
    } catch (err) {
      toast.error("Failed to grade diary: " + err.message);
    } finally {
      setIsGradingDiary(false);
    }
  };

  const termCutoffYmd = useMemo(
    () => getTermSessionCutoffYmd(academicCalendar, todayStr),
    [academicCalendar, todayStr]
  );

  const fetchFullTeacherSessions = useCallback(async (teacherUid, classIdList = []) => {
    return cachedQuery(`teacher_sessions_${teacherUid}`, async () => {
      const sessionsSnap = await getDocs(
        query(collection(db, "sessions"), where("teacherId", "==", teacherUid))
      );
      if (!sessionsSnap.empty || classIdList.length === 0) {
        return sessionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      const legacyMap = new Map();
      for (let i = 0; i < classIdList.length; i += 10) {
        const chunk = classIdList.slice(i, i + 10);
        const legacySnap = await getDocs(
          query(collection(db, "sessions"), where("classId", "in", chunk))
        );
        legacySnap.docs.forEach((d) => {
          legacyMap.set(d.id, { id: d.id, ...d.data() });
        });
      }
      return Array.from(legacyMap.values());
    });
  }, []);

  // Load students and sessions from Firestore to compute dashboard states
  const hasLoadedDashboardRef = useRef("");
  useEffect(() => {
    const fetchDashboardState = async () => {
      if (teacherClasses.length === 0) {
        setStats({
          totalClasses: 0,
          totalStudents: 0,
          pendingToday: 0
        });
        setRawSessions([]);
        setRawEnrolledStudents([]);
        setClassNameMapState({});
        return;
      }

      const scope = JSON.stringify([user.id, todayStr, activeTeacherTab, teacherClasses.map(c => c.id)]);
      if (hasLoadedDashboardRef.current === scope) return;
      hasLoadedDashboardRef.current = scope;

      setIsDataLoading(true);
      try {
        const classIds = teacherClasses.map(c => c.id);
        const classNameMap = {};
        teacherClasses.forEach(c => {
          classNameMap[c.id] = c.name;
        });

        // 1. Fetch Students enrolled with this teacher (scoped query + legacy fallback only if empty)
        const rawStudents = await cachedQuery(
          `teacher_students_${user.id}`,
          () => teacherStudents(user)
        );
        const teacherPrefix = `${user.id}_`;

        const allStudents = rawStudents.filter(s => {
          const hasClassTag = Array.isArray(s.enrolledClasses) && s.enrolledClasses.some(tag => tag.startsWith(teacherPrefix));
          const hasTeacher = Array.isArray(s.enrolledTeachers) && s.enrolledTeachers.includes(user.id);
          const matchesClass = s.classId && classIds.includes(s.classId) && s.teacherId !== "unassigned";
          return hasClassTag || hasTeacher || s.teacherId === user.id || matchesClass;
        });

        if (activeTeacherTab === "diaries") {
          setRawEnrolledStudents(allStudents);
          return;
        }

        // 2. Fetch Sessions scoped to Active Term by default; upgrade to full year on demand
        const cachedFull = cachedView(`teacher_sessions_${user.id}`, (rows) => rows);
        let allSessions;
        if (cachedFull) {
          allSessions = cachedFull;
          setHasFullTeacherSessions(true);
        } else if (attendanceScope === "ALL" || !termCutoffYmd) {
          allSessions = await fetchFullTeacherSessions(user.id, classIds);
          setHasFullTeacherSessions(true);
        } else {
          const termRes = await cachedQuery(
            `teacher_sessions_${user.id}_term_${termCutoffYmd}`,
            () =>
              runDateScopedQueryWithFallback({
                indexAvailable: teacherSessionsDateIndexReady,
                runScoped: async () => {
                  const sessionsSnap = await getDocs(
                    query(
                      collection(db, "sessions"),
                      where("teacherId", "==", user.id),
                      where("date", ">=", termCutoffYmd)
                    )
                  );
                  if (!sessionsSnap.empty || classIds.length === 0) {
                    return sessionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
                  }
                  const legacyMap = new Map();
                  for (let i = 0; i < classIds.length; i += 10) {
                    const chunk = classIds.slice(i, i + 10);
                    const legacySnap = await getDocs(
                      query(
                        collection(db, "sessions"),
                        where("classId", "in", chunk),
                        where("date", ">=", termCutoffYmd)
                      )
                    );
                    legacySnap.docs.forEach((d) => {
                      legacyMap.set(d.id, { id: d.id, ...d.data() });
                    });
                  }
                  return Array.from(legacyMap.values());
                },
                runFull: () => fetchFullTeacherSessions(user.id, classIds),
                onIndexMissing: () => {
                  teacherSessionsDateIndexReady = false;
                }
              })
          );
          allSessions = termRes.data;
          setHasFullTeacherSessions(Boolean(termRes.isFullHistory));
        }

        // 3. Determine today's logged state & pending classes count
        const todayRecs = allSessions.filter(r => r.date === todayStr);
        setTodaySessions(todayRecs);

        const norm = (s) => (s || "").toString().toLowerCase().trim();

        const todayScheduledClasses = teacherClasses.filter(c => {
          const days = c.daysOfWeek || c.scheduleDays || [];
          if (!Array.isArray(days) || days.length === 0) return true;
          return days.some(d => norm(d) === norm(todayWeekday));
        });

        const pendingClassesCount = todayScheduledClasses.filter(assignment => {
          const hasSession = todayRecs.some(session => {
            const sessionGrade = session.gradeLevel || session.grade;
            const normSessionGrade = norm(sessionGrade);
            const normAssignGrade = norm(assignment.grade);
            const normSessionSubj = norm(session.subject);
            const normAssignSubj = norm(assignment.subject);
            const normClassId = norm(session.classId);
            const normTargetTag = norm(`${user?.id}_${assignment.id}`);
            const normTargetSlug = norm(assignment.id);

            const matchesGradeSubject = normSessionGrade && normSessionSubj && normSessionGrade === normAssignGrade && normSessionSubj === normAssignSubj;
            const matchesClassId = normClassId && (normClassId === normTargetSlug || normClassId === normTargetTag || normClassId.endsWith(`_${normTargetSlug}`));

            return matchesClassId || matchesGradeSubject;
          });
          return !hasSession;
        }).length;

        setRawSessions(allSessions);
        setRawEnrolledStudents(allStudents);
        setClassNameMapState(classNameMap);

        setStats({
          totalClasses: teacherClasses.length,
          totalStudents: allStudents.length,
          pendingToday: pendingClassesCount
        });

      } catch (err) {
        console.error("Error loading dashboard metrics:", err);
      } finally {
        setIsDataLoading(false);
      }
    };

    fetchDashboardState();
  }, [teacherClasses, todayStr, activeTeacherTab, user?.id, attendanceScope, termCutoffYmd, fetchFullTeacherSessions]);

  // Lazy-load full-year sessions only when the teacher explicitly switches scope to "All Year"
  useEffect(() => {
    if (
      attendanceScope !== "ALL" ||
      hasFullTeacherSessions ||
      !user?.id ||
      activeTeacherTab !== "overview" ||
      teacherClasses.length === 0
    ) {
      return;
    }
    let alive = true;
    const classIds = teacherClasses.map((c) => c.id);
    fetchFullTeacherSessions(user.id, classIds)
      .then((fullRows) => {
        if (!alive) return;
        setRawSessions(fullRows);
        setHasFullTeacherSessions(true);
      })
      .catch((err) => {
        console.warn("Could not load full-year sessions:", err);
      });
    return () => {
      alive = false;
    };
  }, [attendanceScope, hasFullTeacherSessions, user?.id, activeTeacherTab, teacherClasses, fetchFullTeacherSessions]);

  const {
    averageAttendance,
    atRiskStudents
  } = useMemo(
    () =>
      computeTeacherAttendanceMetrics({
        sessions: rawSessions,
        students: rawEnrolledStudents,
        classNameMap: classNameMapState,
        scope: attendanceScope,
        activeTermKey,
        calendar: academicCalendar,
        formatName: formatStudentName
      }),
    [rawSessions, rawEnrolledStudents, classNameMapState, attendanceScope, activeTermKey, academicCalendar]
  );

  const norm = (s) => (s || "").toString().toLowerCase().trim();

  const todaysTimetable = useMemo(
    () =>
      teacherClasses
        .filter(c => {
          const days = c.daysOfWeek || c.scheduleDays || [];
          if (!Array.isArray(days) || days.length === 0) return true;
          return days.some(d => norm(d) === norm(todayWeekday));
        })
        .sort((a, b) => {
          if (!a.startTime) return 1;
          if (!b.startTime) return -1;
          return a.startTime.localeCompare(b.startTime);
        }),
    [teacherClasses, todayWeekday]
  );

  const isClassLoggedToday = useCallback(
    (classItem) =>
      todaySessions.some((session) => {
        const sessionGrade = session.gradeLevel || session.grade;
        const normSessionGrade = norm(sessionGrade);
        const normClassGrade = norm(classItem.grade);
        const normSessionSubj = norm(session.subject);
        const normClassSubj = norm(classItem.subject);
        const normClassId = norm(session.classId);
        const normTargetTag = norm(`${user?.id}_${classItem.id}`);
        const normTargetSlug = norm(classItem.id);

        const matchesGradeSubject =
          normSessionGrade &&
          normSessionSubj &&
          normSessionGrade === normClassGrade &&
          normSessionSubj === normClassSubj;
        const matchesClassId =
          normClassId &&
          (normClassId === normTargetSlug ||
            normClassId === normTargetTag ||
            normClassId.endsWith(`_${normTargetSlug}`));
        return matchesClassId || matchesGradeSubject;
      }),
    [todaySessions, user?.id]
  );

  const loggedTodayIds = useMemo(() => {
    const ids = new Set();
    todaysTimetable.forEach((cls) => {
      if (isClassLoggedToday(cls)) ids.add(cls.id);
    });
    return ids;
  }, [todaysTimetable, isClassLoggedToday]);

  const timetableStates = useMemo(
    () => classifyTodaysTimetable(todaysTimetable, loggedTodayIds, nowMinutes),
    [todaysTimetable, loggedTodayIds, nowMinutes]
  );

  const unscheduledOrOtherClasses = teacherClasses.filter(c => {
    const days = c.daysOfWeek || c.scheduleDays || [];
    if (!Array.isArray(days) || days.length === 0) return false;
    return !days.some(d => norm(d) === norm(todayWeekday));
  });

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Greeting Hero + Unified Term Scope Filter (Overview only) */}
      {activeTeacherTab !== "diaries" && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white font-heading transition-colors">
            Good day, {formatFirstName(user?.name) || "Teacher"}
          </h1>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Scope:
            </span>
            <div className="inline-flex rounded-xl bg-slate-200/75 dark:bg-slate-900 p-1 border border-slate-300/70 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setAttendanceScope("TERM")}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  attendanceScope === "TERM"
                    ? "bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {activeTermLabel}
              </button>
              <button
                type="button"
                onClick={() => setAttendanceScope("ALL")}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  attendanceScope === "ALL"
                    ? "bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                All Year
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MATH TEACHER DIARY REVIEW PORTAL */}
      {activeTeacherTab === "diaries" && isMathTeacher ? (
        <div className="space-y-5">
          {/* Canvas Page Header (Direct on Slate-100 Canvas) */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-heading">
                Student Daily Diaries
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Read student entries, annotate drawings or photos, and send feedback.
              </p>
            </div>

            {pendingDiaries.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  handleOpenDiaryModal(
                    filteredPendingDiaries[0] || pendingDiaries[0],
                    "pending"
                  )
                }
                className="inline-flex items-center space-x-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 text-xs font-bold shadow-sm transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>
                  Start Reviewing ({filteredPendingDiaries.length || pendingDiaries.length})
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="inline-flex items-center space-x-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-3.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 shrink-0 self-start sm:self-auto">
                <CheckCircle2 className="h-4 w-4" />
                <span>All Caught Up</span>
              </span>
            )}
          </div>

          {/* Unified Single Tabbed Card: Pending Review | Checked Diaries */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            {/* Shared Tabs + Queue Toolbar */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 w-fit">
                <button
                  type="button"
                  onClick={() => setDiaryInboxTab("pending")}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    diaryInboxTab === "pending"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <span>Pending Review</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      pendingDiaries.length > 0
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                        : "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                    }`}
                  >
                    {pendingDiaries.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDiaryInboxTab("checked")}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    diaryInboxTab === "checked"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <span>Checked Diaries</span>
                  {hasLoadedGradedDiaries && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                      {rawGradedDiaries.length}
                    </span>
                  )}
                </button>
              </div>

              {/* Shared Search & Grade Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial sm:w-56">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={diarySearchQuery}
                    onChange={(e) => setDiarySearchQuery(e.target.value)}
                    placeholder="Search student..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-brand-500 transition-colors"
                  />
                  {diarySearchQuery && (
                    <button
                      type="button"
                      onClick={() => setDiarySearchQuery("")}
                      title="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={diaryGradeFilter}
                  onChange={(e) => setDiaryGradeFilter(e.target.value)}
                  aria-label="Filter diaries by grade level"
                  className="text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-brand-500 cursor-pointer"
                >
                  <option value="ALL">All Grades</option>
                  {availableDiaryGrades.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Checked Diaries Sub-Bar (Range Pills + Optional Date Picker + Refresh) */}
            {diaryInboxTab === "checked" && (
              <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: "7days", label: "Last 7 Days" },
                    { id: "30days", label: "Last 30 Days" },
                    { id: "all", label: "All" }
                  ].map((rng) => {
                    const isActive = !gradedDiaryDateFilter && gradedDiaryRangeFilter === rng.id;
                    return (
                      <button
                        key={rng.id}
                        type="button"
                        onClick={() => {
                          setGradedDiaryDateFilter("");
                          setGradedDiaryRangeFilter(rng.id);
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          isActive
                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white"
                            : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                        }`}
                      >
                        {rng.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative flex items-center">
                    <input
                      type="date"
                      value={gradedDiaryDateFilter}
                      onChange={(e) => setGradedDiaryDateFilter(e.target.value)}
                      aria-label="Filter checked diaries by exact date"
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl px-3 py-1 text-xs font-medium outline-none focus:border-brand-500 cursor-pointer"
                    />
                    {gradedDiaryDateFilter && (
                      <button
                        type="button"
                        onClick={() => setGradedDiaryDateFilter("")}
                        title="Clear exact date"
                        className="ml-1.5 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => loadGradedDiaries(true)}
                    disabled={isGradedDiariesLoading}
                    title="Refresh checked diaries"
                    className="p-1.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isGradedDiariesLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </div>
            )}

            {/* Tab Content */}
            {diaryInboxTab === "pending" ? (
              isPendingDiariesLoading ? (
                <div className="py-14 text-center text-slate-400 text-xs">
                  Loading pending diaries...
                </div>
              ) : filteredPendingDiaries.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                        <th className="pl-5 pr-3 py-3 w-60">Student</th>
                        <th className="px-3 py-3 w-28">Date</th>
                        <th className="px-3 py-3">Entry Preview</th>
                        <th className="pl-3 pr-5 py-3 w-28 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                      {filteredPendingDiaries.map((diary) => {
                        const { gradeLabel, mode } = getDiaryStudentMeta(diary);
                        const { topicEyebrow, bodyPreview } = parseDiaryEntryPreview(diary.text, 190);
                        const entryType = detectDiaryEntryType(diary, mode);
                        const shortDate = formatCompactShortDate(diary.date);
                        const waitLabel = formatRelativeWaitingTime(diary.date, todayStr);
                        const initials = getStudentInitials({ name: diary.studentName });

                        return (
                          <tr
                            key={diary.id}
                            onClick={() => handleOpenDiaryModal(diary, "pending")}
                            className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                          >
                            <td className="pl-5 pr-3 py-3.5 align-top">
                              <div className="flex items-center gap-3">
                                <span className="h-8 w-8 rounded-full bg-brand-50 dark:bg-brand-900/40 border border-brand-200/70 dark:border-brand-800 text-brand-700 dark:text-brand-300 text-[11px] font-extrabold flex items-center justify-center shrink-0">
                                  {initials}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {formatDisplayName(diary.studentName)}
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    {gradeLabel && (
                                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                        {gradeLabel}
                                      </span>
                                    )}
                                    <span
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                        mode === "essay"
                                          ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                                          : "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300"
                                      }`}
                                    >
                                      {mode === "essay" ? "Essay" : "Diary"}
                                    </span>
                                    {entryType.hasImages && (
                                      <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                          entryType.mediaKind === "drawing"
                                            ? "bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300"
                                            : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300"
                                        }`}
                                      >
                                        {entryType.mediaKind === "drawing" ? (
                                          <Palette className="h-2.5 w-2.5" />
                                        ) : (
                                          <ImageIcon className="h-2.5 w-2.5" />
                                        )}
                                        <span>
                                          {entryType.mediaKind === "drawing" ? "Drawing" : "Photo"}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-3 py-3.5 align-top whitespace-nowrap">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {shortDate || "—"}
                              </div>
                              {waitLabel && (
                                <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                  {waitLabel}
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-3.5 align-top">
                              <div className="flex items-start gap-3">
                                {entryType.primaryThumbnailUrl && (
                                  <div className="relative h-10 w-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                                    <img
                                      src={entryType.primaryThumbnailUrl}
                                      alt="Diary attachment"
                                      className="h-full w-full object-cover"
                                    />
                                    {entryType.imageCount > 1 && (
                                      <span className="absolute bottom-0 right-0 px-1 bg-slate-900/80 text-white text-[9px] font-bold">
                                        +{entryType.imageCount - 1}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  {topicEyebrow && (
                                    <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 truncate">
                                      {topicEyebrow}
                                    </div>
                                  )}
                                  <p className="text-xs font-normal text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                                    {bodyPreview ||
                                      (entryType.hasImages
                                        ? `${entryType.imageCount} ${entryType.mediaKind === "drawing" ? "drawing" : "photo"}${entryType.imageCount > 1 ? "s" : ""} attached`
                                        : "—")}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="pl-3 pr-5 py-3.5 align-middle text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenDiaryModal(diary, "pending");
                                }}
                                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-brand-700 dark:text-brand-300 group-hover:bg-brand-600 group-hover:border-brand-600 group-hover:text-white text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Review</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-14 text-center text-slate-400 text-sm flex flex-col items-center justify-center space-y-2">
                  <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    {pendingDiaries.length === 0 ? "All diaries reviewed!" : "No matching pending diaries"}
                  </span>
                  <span className="text-xs text-slate-400">
                    {pendingDiaries.length === 0
                      ? "No pending diary entries right now."
                      : "Try clearing the search or grade filter."}
                  </span>
                </div>
              )
            ) : isGradedDiariesLoading ? (
              <div className="py-14 text-center text-xs text-slate-400">
                Loading checked diaries...
              </div>
            ) : filteredCheckedDiaries.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50/60 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 uppercase tracking-wider font-bold text-[10px] border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="pl-5 pr-3 py-3 w-56">Student</th>
                      <th className="px-3 py-3 w-24">Date</th>
                      <th className="px-3 py-3 w-20">Grade</th>
                      <th className="px-3 py-3">Entry</th>
                      <th className="px-3 py-3">Teacher Feedback</th>
                      <th className="pl-3 pr-5 py-3 w-24 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCheckedDiaries.map((diary) => {
                      const gCfg = getDiaryGradeConfig(diary.letterGrade);
                      const { gradeLabel, mode } = getDiaryStudentMeta(diary);
                      const { topicEyebrow, bodyPreview } = parseDiaryEntryPreview(diary.text, 120);
                      const entryType = detectDiaryEntryType(diary, mode);
                      const shortDate = formatCompactShortDate(diary.date);
                      const waitLabel = formatRelativeWaitingTime(diary.date, todayStr);
                      const initials = getStudentInitials({ name: diary.studentName });

                      return (
                        <tr
                          key={diary.id}
                          onClick={() => handleOpenDiaryModal(diary, "checked")}
                          className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                        >
                          <td className="pl-5 pr-3 py-3.5 align-top">
                            <div className="flex items-center gap-3">
                              <span className="h-8 w-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center justify-center shrink-0">
                                {initials}
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {formatDisplayName(diary.studentName)}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  {gradeLabel && (
                                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                      {gradeLabel}
                                    </span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                      mode === "essay"
                                        ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                                        : "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300"
                                    }`}
                                  >
                                    {mode === "essay" ? "Essay" : "Diary"}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 align-top whitespace-nowrap">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              {shortDate || "—"}
                            </div>
                            {waitLabel && (
                              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                {waitLabel}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3.5 align-top">
                            {gCfg ? (
                              <span
                                title={`${gCfg.percent}% — ${gCfg.shortLabel}`}
                                className={`inline-flex px-2.5 py-0.5 rounded-lg text-[11px] font-black border ${gCfg.badgeClass}`}
                              >
                                {gCfg.grade}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 align-top max-w-xs">
                            <div className="flex items-start gap-2.5">
                              {entryType.primaryThumbnailUrl && (
                                <img
                                  src={entryType.primaryThumbnailUrl}
                                  alt="Diary attachment"
                                  className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                {topicEyebrow && (
                                  <div className="text-[10px] font-medium text-slate-400 truncate">
                                    {topicEyebrow}
                                  </div>
                                )}
                                <p className="text-xs font-normal text-slate-600 dark:text-slate-300 line-clamp-2">
                                  {bodyPreview ||
                                    (entryType.hasImages ? `${entryType.imageCount} photo/drawing` : "—")}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 align-top text-emerald-700 dark:text-emerald-300 max-w-xs">
                            <p className="line-clamp-2 font-normal">
                              {richTextToPlainPreview(diary.feedback, 100) || "No feedback"}
                            </p>
                          </td>
                          <td className="pl-3 pr-5 py-3.5 align-middle text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDiaryModal(diary, "checked");
                              }}
                              className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-brand-600 group-hover:border-brand-600 group-hover:text-white text-xs font-bold transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-400 text-xs">
                {gradedDiaryDateFilter
                  ? "No checked diaries found for this date."
                  : "No checked diaries found for this range."}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB 1: MASTER SCHEDULE & OVERVIEW */
        <>
          {/* KPI Stats Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 rounded-xl transition-colors shrink-0">
                <BookOpen className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap transition-colors">
                  Assigned Classes
                </p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                  {stats.totalClasses}
                </h3>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 rounded-xl transition-colors shrink-0">
                <Users className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap transition-colors">
                  Total Enrolled
                </p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                  {stats.totalStudents}
                </h3>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 rounded-xl transition-colors shrink-0">
                <TrendingUp className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap transition-colors">
                  Attendance
                </p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                  {averageAttendance !== null ? `${averageAttendance}%` : "—"}
                </h3>
                {averageAttendance === null && !isDataLoading && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {attendanceScope === "TERM" ? `No logs yet in ${activeTermLabel}` : "No attendance logs yet"}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs flex items-center space-x-4 transition-colors">
              <div
                className={`p-3 rounded-xl transition-colors shrink-0 ${
                  stats.pendingToday === 0
                    ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400"
                    : "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"
                }`}
              >
                {stats.pendingToday === 0 ? (
                  <CheckCircle2 className="h-6 w-6" />
                ) : (
                  <Clock className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap transition-colors">
                  Pending Logs
                </p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                  {stats.pendingToday === 0
                    ? "All Clear"
                    : `${stats.pendingToday} ${stats.pendingToday === 1 ? "Class" : "Classes"}`}
                </h3>
              </div>
            </div>
          </div>

          {/* Index Error Guide Banner */}
          {indexErrorUrls.length > 0 && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-fade-in">
              <div className="flex items-start sm:items-center space-x-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <h4 className="text-xs font-bold text-amber-800 dark:text-amber-300">Firebase Index Setup Required (One-Click)</h4>
                  <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                    To activate zero-cost real-time notification alerts, click below to generate the Firebase index:
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {indexErrorUrls.map((item) => (
                  <a
                    key={item.collection}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                  >
                    <span>Create {item.name} Index</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Main Roster Split Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-start">
            {/* Left Side: Today's Timetable & Master Schedule (2/3 width) */}
            <div className="lg:col-span-2 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-brand-500 shrink-0" />
                  <span>Today's Timetable ({todayWeekday})</span>
                </h2>
                {stats.pendingToday > 0 && (
                  <div className="flex items-center space-x-1.5 text-xs text-amber-800 dark:text-amber-400 font-semibold bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/50 px-2.5 py-1 rounded-lg transition-colors shrink-0">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Log submission required</span>
                  </div>
                )}
              </div>

              {isDataLoading ? (
                <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs transition-colors">
                  Loading active master schedule...
                </div>
              ) : todaysTimetable.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {todaysTimetable.map((classItem) => {
                    const isLogged = loggedTodayIds.has(classItem.id);
                    const state = timetableStates[classItem.id] || {
                      status: isLogged ? "completed" : "upcoming",
                      isHighlighted: false,
                      isOverdue: false
                    };
                    const isHighlighted = Boolean(state.isHighlighted);
                    const isCompleted = state.status === "completed";

                    const startTimeStr = formatTime12Hour(classItem.startTime);
                    const endTimeStr = formatTime12Hour(classItem.endTime);
                    const timeSpan = startTimeStr && endTimeStr ? `${startTimeStr} - ${endTimeStr}` : startTimeStr || "Scheduled Today";

                    const classTag = `${user?.id}_${classItem.id}`;
                    const pendingVocabCount = pendingVocabsByClass[classTag] || pendingVocabsByClass[classItem.id] || 0;
                    const pendingTaskCount = pendingTasksByClass[classTag] || pendingTasksByClass[classItem.id] || 0;

                    return (
                      <div
                        key={classItem.id}
                        className={`rounded-2xl p-4 sm:p-5 border flex flex-col justify-between transition-all duration-200 group text-left relative overflow-hidden ${
                          isHighlighted
                            ? "bg-white dark:bg-slate-900 border-brand-300 dark:border-brand-700/80 shadow-md dark:shadow-brand-950/50 hover:shadow-lg"
                            : isCompleted
                            ? "bg-white dark:bg-slate-900/75 border-slate-200 dark:border-slate-800/80 shadow-xs hover:shadow-sm"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-md"
                        }`}
                      >
                        {isHighlighted && (
                          <div className="absolute top-0 left-0 h-1 w-full bg-brand-500" />
                        )}

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/50 transition-colors">
                              {classItem.section}
                            </span>

                            {isCompleted ? (
                              <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200/80 dark:border-emerald-800/50 px-2.5 py-0.5 rounded-lg transition-colors">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Attendance Saved</span>
                              </span>
                            ) : state.status === "live" ? (
                              <span className="inline-flex items-center space-x-1.5 text-[11px] font-bold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-500/15 border border-brand-200 dark:border-brand-500/30 px-2.5 py-0.5 rounded-lg transition-colors">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                <span>Live Now</span>
                              </span>
                            ) : state.status === "next" ? (
                              <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/35 border border-amber-200 dark:border-amber-700/50 px-2.5 py-0.5 rounded-lg transition-colors">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Next Up</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-amber-800 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/50 px-2.5 py-0.5 rounded-lg transition-colors">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Attendance Pending</span>
                              </span>
                            )}
                          </div>

                          <h3 className={`text-base sm:text-lg font-bold transition-colors ${
                            isCompleted
                              ? "text-slate-800 dark:text-slate-200 group-hover:text-brand-700 dark:group-hover:text-brand-400"
                              : "text-slate-900 dark:text-slate-100 group-hover:text-brand-700 dark:group-hover:text-brand-400"
                          }`}>
                            {classItem.name}
                          </h3>

                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            <div className={`flex items-center space-x-1.5 text-xs font-semibold px-2.5 py-1 rounded-xl w-fit border transition-colors ${
                              isCompleted
                                ? "text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/60"
                                : "text-brand-700 dark:text-brand-400 bg-brand-50/70 dark:bg-brand-900/30 border-brand-200/70 dark:border-brand-800/50"
                            }`}>
                              <Clock className={`h-3.5 w-3.5 shrink-0 ${
                                isCompleted ? "text-slate-500 dark:text-slate-400" : "text-brand-600 dark:text-brand-400"
                              }`} />
                              <span>{timeSpan}</span>
                            </div>

                            {pendingVocabCount > 0 && (
                              <Link
                                to={`/teacher/class/${classItem.id}?tab=vocabularies`}
                                title="Click to review pending vocabularies"
                                className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 text-[11px] font-bold transition-all hover:scale-105 hover:bg-amber-100 dark:hover:bg-amber-800/50 cursor-pointer shadow-2xs group/notif"
                              >
                                <Bell className="h-3 w-3 text-amber-700 dark:text-amber-400 shrink-0 group-hover/notif:rotate-12 transition-transform" />
                                <span>{pendingVocabCount} Pending Vocab{pendingVocabCount !== 1 ? "s" : ""}</span>
                              </Link>
                            )}

                            {pendingTaskCount > 0 && (
                              <Link
                                to={`/teacher/class/${classItem.id}?tab=tasks`}
                                title="Click to review pending task submissions"
                                className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/60 text-[11px] font-bold transition-all hover:scale-105 hover:bg-blue-100 dark:hover:bg-blue-800/50 cursor-pointer shadow-2xs group/notif"
                              >
                                <CheckSquare className="h-3 w-3 text-blue-700 dark:text-blue-400 shrink-0 group-hover/notif:scale-110 transition-transform" />
                                <span>{pendingTaskCount} Pending Task{pendingTaskCount !== 1 ? "s" : ""}</span>
                              </Link>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between transition-colors">
                          <Link
                            to={`/teacher/reports?classId=${classItem.id}`}
                            className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-all"
                          >
                            View History
                          </Link>

                          <Link
                            to={`/teacher/class/${classItem.id}`}
                            className={`inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                              isHighlighted
                                ? "bg-brand-600 text-white shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/35 hover:bg-brand-700 hover:translate-x-0.5"
                                : isCompleted
                                ? "bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 shadow-2xs"
                                : "bg-brand-50 dark:bg-brand-950/60 hover:bg-brand-100 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800/70"
                            }`}
                          >
                            <span>{isCompleted ? "Open Class" : "Enter Classroom"}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs flex flex-col items-center space-y-2 transition-colors">
                  <Calendar className="h-8 w-8 text-slate-400 dark:text-slate-600" />
                  <span className="font-bold text-slate-700 dark:text-slate-300">No classes scheduled for today ({todayWeekday}).</span>
                  <span className="text-slate-500 dark:text-slate-400 max-w-sm">Check your other master schedule classes below to log attendance.</span>
                </div>
              )}

              {/* Unscheduled or Other Weekday Classes Section */}
              {unscheduledOrOtherClasses.length > 0 && (
                <div className="pt-4 space-y-4">
                  <h3 className="text-sm font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider font-heading transition-colors">
                    All Assigned Classes & Master Schedule
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {unscheduledOrOtherClasses.map((classItem) => {
                      const classTag = `${user?.id}_${classItem.id}`;
                      const pendingVocabCount = pendingVocabsByClass[classTag] || pendingVocabsByClass[classItem.id] || 0;
                      const pendingTaskCount = pendingTasksByClass[classTag] || pendingTasksByClass[classItem.id] || 0;

                      const isLogged = todaySessions.some(session => {
                        const sessionGrade = session.gradeLevel || session.grade;
                        const matchesGradeSubject = sessionGrade === classItem.grade && session.subject === classItem.subject;
                        const matchesClassId = session.classId === classItem.id || session.classId === `${user?.id}_${classItem.id}`;
                        return matchesClassId || matchesGradeSubject;
                      });
                      return (
                        <div
                          key={classItem.id}
                          className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 flex items-center justify-between text-left hover:shadow-sm dark:hover:bg-slate-800 transition-all"
                        >
                          <div className="space-y-1">
                            <span className="font-bold text-xs text-slate-800 dark:text-slate-200 block transition-colors">{classItem.name}</span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold block transition-colors">
                              {formatScheduleString(classItem)}
                            </span>
                            {(pendingVocabCount > 0 || pendingTaskCount > 0) && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {pendingVocabCount > 0 && (
                                  <Link
                                    to={`/teacher/class/${classItem.id}?tab=vocabularies`}
                                    title="Review vocabulary submissions"
                                    className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 hover:bg-amber-100 dark:hover:bg-amber-800/50 text-[10px] font-bold transition-all hover:scale-105 cursor-pointer shadow-2xs"
                                  >
                                    <Bell className="h-3 w-3 text-amber-700 dark:text-amber-400 shrink-0" />
                                    <span>{pendingVocabCount} Pending Vocab{pendingVocabCount !== 1 ? "s" : ""}</span>
                                  </Link>
                                )}
                                {pendingTaskCount > 0 && (
                                  <Link
                                    to={`/teacher/class/${classItem.id}?tab=tasks`}
                                    title="Review task submissions"
                                    className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/60 hover:bg-blue-100 dark:hover:bg-blue-800/50 text-[10px] font-bold transition-all hover:scale-105 cursor-pointer shadow-2xs"
                                  >
                                    <CheckSquare className="h-3 w-3 text-blue-700 dark:text-blue-400 shrink-0" />
                                    <span>{pendingTaskCount} Pending Task{pendingTaskCount !== 1 ? "s" : ""}</span>
                                  </Link>
                                )}
                              </div>
                            )}
                          </div>

                          <Link
                            to={`/teacher/class/${classItem.id}`}
                            className="inline-flex items-center space-x-1 text-xs font-bold text-slate-700 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-slate-400 rounded-lg shadow-2xs transition-all shrink-0 ml-2"
                          >
                            <span>Enter Classroom</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Side: At Risk Students (1/3 width, Option A — direct cards on canvas) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-500 shrink-0" />
                  <span>At-Risk Students</span>
                </h2>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg shrink-0">
                  {attendanceScope === "TERM" ? activeTermLabel : "All Year"}
                </span>
              </div>

              {isDataLoading ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs py-12 text-center text-slate-500 dark:text-slate-400 text-xs">
                  Scanning logs...
                </div>
              ) : atRiskStudents.length > 0 ? (
                <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                  {atRiskStudents.map((student, index) => {
                    const rate =
                      typeof student.attendanceRate === "number"
                        ? student.attendanceRate
                        : null;
                    const isCritical =
                      student.badgeType === "critical" ||
                      (rate !== null && rate < 75) ||
                      String(student.reason || "").toLowerCase().includes("critical");
                    const absenceText =
                      student.absentCount > 0
                        ? `${student.absentCount} ${student.absentCount === 1 ? "absence" : "absences"}`
                        : `${student.streak || 3}+ absences in a row`;

                    return (
                      <div
                        key={student.studentId || index}
                        className={`flex flex-col p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-l-[3px] shadow-xs text-left transition-colors ${
                          isCritical ? "border-l-rose-500" : "border-l-amber-500"
                        }`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100 text-xs truncate">
                            {formatDisplayName(student.name)}
                          </span>
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 border ${
                              isCritical
                                ? "bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30"
                                : "bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30"
                            }`}
                          >
                            {absenceText}
                          </span>
                        </div>

                        <span className="text-[11px] text-slate-600 dark:text-slate-300 font-medium mt-1.5 flex items-center space-x-1.5">
                          <GraduationCap className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                          <span className="truncate">{student.className}</span>
                        </span>

                        {student.communityCenter && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium pl-5 mt-0.5">
                            Center: {formatDisplayName(student.communityCenter)}
                          </span>
                        )}

                        <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-end justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <span
                              className={`block text-[11px] font-semibold ${
                                isCritical
                                  ? "text-rose-700 dark:text-rose-400"
                                  : "text-amber-800 dark:text-amber-400"
                              }`}
                            >
                              {rate !== null ? `${rate}% attendance` : "Attendance alert"}
                            </span>
                            {rate !== null && (
                              <div className="h-1.5 w-full max-w-[140px] rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mt-1.5">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    isCritical ? "bg-rose-500" : "bg-amber-500"
                                  }`}
                                  style={{ width: `${Math.max(4, Math.min(100, rate))}%` }}
                                />
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const teacherUid = user?.id || user?.uid || "";
                              const targetClassTag = student.enrolledClasses?.find(tag => (tag || "").startsWith(teacherUid)) || student.classId;
                              navigate("/teacher/reports", { state: { preselectedClass: targetClassTag } });
                            }}
                            className={`cursor-pointer hover:underline text-[11px] font-bold shrink-0 ${
                              isCritical
                                ? "text-rose-700 dark:text-rose-400"
                                : "text-amber-800 dark:text-amber-400"
                            }`}
                          >
                            View Logs
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs py-12 text-center text-slate-500 dark:text-slate-400 text-xs">
                  All students are on track in {attendanceScope === "TERM" ? activeTermLabel : "All Year"}.
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modal: Math Teacher Diary Review (2-Column Split-Screen SpeedGrader) */}
      {isDiaryModalOpen && selectedDiary && (() => {
        const studentMeta = getDiaryStudentMeta(selectedDiary);
        const wordCount = countRichTextWords(selectedDiary.text);
        const imgCount = Array.isArray(selectedDiary.images) ? selectedDiary.images.length : 0;
        const modeGrades = getDiaryGradesForMode(diaryReviewMode);
        const activeCfg = getDiaryGradeConfig(diaryLetterGrade, diaryReviewMode) || modeGrades[1];
        const activeBucket = getDiaryGradeBucket(diaryLetterGrade);
        const modeTemplates = teacherTemplates[diaryReviewMode] || {};
        const bucketTemplates = modeTemplates[activeBucket] || [];
        const hasPendingNext =
          diaryModalSourceTab === "pending" && filteredPendingDiaries.length > 1;
        const canStepQueue = activeModalDiaryList.length > 1 && currentModalDiaryIndex !== -1;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5 animate-fade-in">
            <div className="w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl animate-scale-up">
              {/* Sticky Header */}
              <div className="shrink-0 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl shrink-0">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-slate-950 dark:text-white font-heading truncate">
                      Review Student {diaryReviewMode === "essay" ? "Essay" : "Diary"}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {formatDisplayName(selectedDiary.studentName)}
                      {studentMeta.gradeLabel ? ` · ${studentMeta.gradeLabel}` : ""}
                      {selectedDiary.date ? ` · ${formatFriendlyDate(selectedDiary.date)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canStepQueue && (
                    <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-0.5">
                      <button
                        type="button"
                        disabled={currentModalDiaryIndex <= 0}
                        onClick={() =>
                          handleOpenDiaryModal(
                            activeModalDiaryList[currentModalDiaryIndex - 1],
                            diaryModalSourceTab
                          )
                        }
                        title="Previous entry"
                        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="px-2 text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                        {currentModalDiaryIndex + 1} of {activeModalDiaryList.length}
                      </span>
                      <button
                        type="button"
                        disabled={currentModalDiaryIndex >= activeModalDiaryList.length - 1}
                        onClick={() =>
                          handleOpenDiaryModal(
                            activeModalDiaryList[currentModalDiaryIndex + 1],
                            diaryModalSourceTab
                          )
                        }
                        title="Next entry"
                        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 transition-colors cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsDiaryModalOpen(false)}
                    title="Close (Esc)"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* 2-Column Split-Screen Body */}
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
                {/* Left Pane: Comfortable Essay Reading & Drawing/Photo Annotation */}
                <div className="lg:col-span-7 min-h-0 overflow-y-auto p-5 sm:p-6 bg-slate-50/80 dark:bg-slate-950/40 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      Student Entry
                    </span>
                    <div className="flex items-center gap-2">
                      {wordCount > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {wordCount} {wordCount === 1 ? "word" : "words"}
                        </span>
                      )}
                      {imgCount > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                          {imgCount} {imgCount === 1 ? "image" : "images"}
                        </span>
                      )}
                    </div>
                  </div>

                  {!isRichTextEmpty(selectedDiary.text) ? (
                    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
                      <RichTextDisplay
                        content={selectedDiary.text}
                        className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-100"
                      />
                    </div>
                  ) : imgCount === 0 ? (
                    <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400">
                      No written text submitted for this entry.
                    </div>
                  ) : null}

                  {imgCount > 0 && (
                    <div className="space-y-3">
                      <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Photos &amp; Drawings ({imgCount}) — Draw directly or click Expand to annotate
                      </label>
                      <div className="space-y-3">
                        {selectedDiary.images.map((img, iIdx) => {
                          const imgKey = img.key || img.url || `img-${iIdx}`;
                          if (isMediaExpired(img.expiresAt)) {
                            return (
                              <div
                                key={imgKey}
                                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-400"
                              >
                                Image cleared after {selectedDiary.term || "term end"}.
                              </div>
                            );
                          }
                          return (
                            <ImageAnnotationCanvas
                              key={imgKey}
                              imageUrl={img.url}
                              fileName={img.name || `Diary Image #${iIdx + 1}`}
                              expiresAt={img.expiresAt || ""}
                              termLabel={selectedDiary.term || ""}
                              annotations={diaryImageAnnotations[imgKey] || diaryImageAnnotations[img.url] || []}
                              onChange={(nextAnns) =>
                                setDiaryImageAnnotations((prev) => ({
                                  ...prev,
                                  [imgKey]: nextAnns
                                }))
                              }
                              mode="edit"
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Pane: Quick Grade, Quick Comments & Teacher Feedback */}
                <div className="lg:col-span-5 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4 bg-white dark:bg-slate-900">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Quick Grade
                        </label>
                        <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => setDiaryReviewMode("diary")}
                            className={`px-2 py-0.5 rounded-lg transition-colors cursor-pointer ${
                              diaryReviewMode === "diary"
                                ? "bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-2xs"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            Elementary Diary
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiaryReviewMode("essay")}
                            className={`px-2 py-0.5 rounded-lg transition-colors cursor-pointer ${
                              diaryReviewMode === "essay"
                                ? "bg-white dark:bg-slate-700 text-purple-700 dark:text-purple-300 shadow-2xs"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            Middle / HS Essay
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowDiaryGuide((prev) => !prev)}
                        className="inline-flex items-center space-x-1 text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>{showDiaryGuide ? "Hide Guide" : "Grading Guide"}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {modeGrades.map((g) => {
                        const isSelected = diaryLetterGrade === g.grade;
                        return (
                          <button
                            key={g.grade}
                            type="button"
                            onClick={() => setDiaryLetterGrade(g.grade)}
                            title={`${g.grade} (${g.percent}%) — ${g.guide}`}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                              isSelected
                                ? getDiaryGradeTierActiveClasses(g.grade)
                                : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-300"
                            }`}
                          >
                            {g.grade}
                          </button>
                        );
                      })}
                    </div>

                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs flex items-start gap-2">
                      <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border shrink-0 ${activeCfg.badgeClass}`}>
                        {activeCfg.grade} · {activeCfg.percent}%
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 font-medium leading-snug">
                        {activeCfg.guide}
                      </span>
                    </div>
                  </div>

                  {showDiaryGuide && (
                    <DiaryGradingGuide
                      mode={diaryReviewMode}
                      activeGrade={diaryLetterGrade}
                      onSelectGrade={(g) => setDiaryLetterGrade(g)}
                      onClose={() => setShowDiaryGuide(false)}
                    />
                  )}

                  {/* Quick Comment Templates with Duplicate Prevention & ✓ Added State */}
                  <div className="space-y-2 p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        <Sparkles className="h-3.5 w-3.5 text-brand-500" />
                        <span>
                          Quick Comments (Group {activeBucket})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsManagingTemplates((prev) => !prev)}
                        className="inline-flex items-center space-x-1 text-[11px] font-bold text-slate-500 hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-400 cursor-pointer"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        <span>{isManagingTemplates ? "Done" : "Edit"}</span>
                      </button>
                    </div>

                    {!isManagingTemplates ? (
                      <div className="flex flex-col gap-1.5">
                        {bucketTemplates.length > 0 ? (
                          bucketTemplates.map((tmpl, idx) => {
                            const isAdded = isQuickCommentAdded(diaryFeedbackText, tmpl);
                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={isAdded}
                                onClick={() => handleInsertTemplateComment(tmpl)}
                                className={`text-left px-3 py-2 rounded-xl border text-xs font-medium transition-colors flex items-start justify-between gap-2 ${
                                  isAdded
                                    ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 cursor-default"
                                    : "bg-white dark:bg-slate-900 hover:bg-brand-50 dark:hover:bg-brand-900/30 border-slate-200 dark:border-slate-700 hover:border-brand-300 text-slate-700 dark:text-slate-200 cursor-pointer"
                                }`}
                              >
                                <span className="leading-snug">
                                  {isAdded ? tmpl : `+ ${tmpl}`}
                                </span>
                                {isAdded && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5">
                                    <Check className="h-3 w-3" />
                                    <span>Added</span>
                                  </span>
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <span className="text-xs text-slate-400 italic">
                            No saved comments here yet. Click Edit to add one.
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        {bucketTemplates.map((tmpl, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={tmpl}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTeacherTemplates((prev) => ({
                                  ...prev,
                                  [diaryReviewMode]: {
                                    ...(prev[diaryReviewMode] || {}),
                                    [activeBucket]: ((prev[diaryReviewMode] || {})[activeBucket] || []).map((item, i) =>
                                      i === idx ? val : item
                                    )
                                  }
                                }));
                              }}
                              onBlur={() => persistTeacherTemplates(teacherTemplates, "")}
                              className="flex-1 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                            />
                            <button
                              type="button"
                              disabled={isSavingTemplates}
                              onClick={() => handleDeleteCustomTemplate(activeBucket, idx)}
                              title="Delete comment"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}

                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={newTemplateInput}
                            onChange={(e) => setNewTemplateInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddCustomTemplate();
                              }
                            }}
                            placeholder={`Add comment for Group ${activeBucket}...`}
                            className="flex-1 text-xs font-medium rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500"
                          />
                          <button
                            type="button"
                            disabled={!newTemplateInput.trim() || isSavingTemplates}
                            onClick={handleAddCustomTemplate}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSavingTemplates}
                            onClick={() => handleResetTemplatesForBucket(activeBucket)}
                            title="Reset this group back to default comments"
                            className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                      Teacher Feedback
                    </label>
                    <RichTextInput
                      variant="compact"
                      minHeight={110}
                      value={diaryFeedbackText}
                      onChange={setDiaryFeedbackText}
                      placeholder="Write personalized feedback or pick a quick comment above..."
                    />
                  </div>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                <span className="hidden sm:inline text-xs text-slate-400 dark:text-slate-500">
                  Esc to close
                </span>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsDiaryModalOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    disabled={isGradingDiary}
                    onClick={(e) => handleGradeDiarySubmit(e, { advanceNext: false })}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                      hasPendingNext
                        ? "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                        : "bg-brand-600 hover:bg-brand-700 text-white shadow-sm"
                    }`}
                  >
                    <span>{isGradingDiary ? "Saving..." : "Save"}</span>
                  </button>

                  {hasPendingNext && (
                    <button
                      type="button"
                      disabled={isGradingDiary}
                      onClick={(e) => handleGradeDiarySubmit(e, { advanceNext: true })}
                      className="inline-flex items-center space-x-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span>{isGradingDiary ? "Saving..." : "Save & Next"}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Modal Closing */}
    </div>
  );
}
