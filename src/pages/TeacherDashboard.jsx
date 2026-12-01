import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { db } from "../firebase/config";
import { collection, query, where, getDocs, doc, updateDoc, onSnapshot } from "firebase/firestore";
import { cachedQuery, invalidateCache } from "../utils/firestoreCache";
import { useAuth } from "../context/AuthContext";
import { toast } from "../context/FeedbackContext";
import { formatStudentName, formatTime12Hour, formatScheduleString } from "../utils/helpers";
import ActiveTermBadge from "../components/ActiveTermBadge";
import ProfileSettingsModal from "../components/ProfileSettingsModal";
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
import DiaryGradingGuide from "../components/DiaryGradingGuide";
import {
  DEFAULT_ACADEMIC_CALENDAR,
  getTodayManilaYmd,
  getActiveTermKey,
  getActiveTermLabel
} from "../utils/academicCalendar";
import { loadAcademicCalendar } from "../utils/academicCalendarService";
import { computeTeacherAttendanceMetrics } from "../utils/teacherMetricsUtils";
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
  Camera,
  HelpCircle,
  Plus,
  Trash2,
  RotateCcw,
  Sparkles,
  Settings2
} from "lucide-react";

export default function TeacherDashboard() {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [teacherClasses, setTeacherClasses] = useState([]);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [academicCalendar, setAcademicCalendar] = useState(DEFAULT_ACADEMIC_CALENDAR);
  const [attendanceScope, setAttendanceScope] = useState("TERM"); // "TERM" | "ALL"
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

  // Real-time Pending Submissions by Class States
  const [pendingVocabsByClass, setPendingVocabsByClass] = useState({});
  const [pendingTasksByClass, setPendingTasksByClass] = useState({});
  const [indexErrorUrls, setIndexErrorUrls] = useState([]);

  // Math Teacher Detection & Diary Grading State
  const isMathTeacher = (user?.assignments || []).some(a => (a.subject || '').toLowerCase().includes('math'));
  const [activeTeacherTab, setActiveTeacherTab] = useState("overview"); // "overview" | "diaries"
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

  // Graded Diaries Archive State
  const [rawGradedDiaries, setRawGradedDiaries] = useState([]);
  const [gradedDiaryDateFilter, setGradedDiaryDateFilter] = useState(todayStr);
  const [isGradedDiariesLoading, setIsGradedDiariesLoading] = useState(false);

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
    if (!isMathTeacher || !user) return;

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
    }, (e) => {
      console.error("Error listening to pending diaries:", e);
      setIsPendingDiariesLoading(false);
    });

    return () => {
      unsubPending();
    };
  }, [isMathTeacher, user?.id]);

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
      } catch (e) {
        console.error("Error loading graded diaries archive:", e);
      } finally {
        setIsGradedDiariesLoading(false);
      }
    },
    [isMathTeacher, user?.id, user?.uid]
  );

  useEffect(() => {
    if (activeTeacherTab === "diaries" && isMathTeacher && user?.id) {
      loadGradedDiaries(false);
    }
  }, [activeTeacherTab, isMathTeacher, user?.id, loadGradedDiaries]);

  // Derived In-Memory Filtered Graded Diaries Archive
  const gradedDiaries = useMemo(() => {
    let items = [...rawGradedDiaries];
    if (gradedDiaryDateFilter) {
      items = items.filter(d => d.date === gradedDiaryDateFilter);
    } else {
      const nowObj = new Date();
      const sevenDaysAgoStr = new Date(nowObj.setDate(nowObj.getDate() - 7)).toISOString().split("T")[0];
      items = items.filter(d => !d.date || d.date >= sevenDaysAgoStr);
    }

    items.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    return items;
  }, [rawGradedDiaries, gradedDiaryDateFilter]);

  // Real-time Pending Vocab Submissions by Class Listener
  useEffect(() => {
    if (!user) return;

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
  }, [user?.id]);

  // Real-time Pending Task Submissions by Class Listener (Zero-cost: teacherId + status filter)
  useEffect(() => {
    if (!user?.id) return;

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
  }, [user?.id]);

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

  const handleOpenDiaryModal = (diary) => {
    const { mode } = getDiaryStudentMeta(diary);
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

  const handleGradeDiarySubmit = async (e) => {
    e.preventDefault();
    if (!selectedDiary) return;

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

      toast.success("Diary graded & feedback sent!");
      setIsDiaryModalOpen(false);
      setSelectedDiary(null);
      setDiaryFeedbackText("");
      setDiaryImageAnnotations({});
    } catch (err) {
      toast.error("Failed to grade diary: " + err.message);
    } finally {
      setIsGradingDiary(false);
    }
  };

  // Load students and sessions from Firestore to compute dashboard states
  const hasLoadedDashboardRef = useRef(false);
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

      if (hasLoadedDashboardRef.current) return;
      hasLoadedDashboardRef.current = true;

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
          async () => {
            const scopedSnap = await getDocs(
              query(
                collection(db, "users"),
                where("enrolledTeachers", "array-contains", user.id)
              )
            );
            if (!scopedSnap.empty) {
              return scopedSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
            }
            const legacySnap = await getDocs(
              query(collection(db, "users"), where("role", "==", "student"))
            );
            return legacySnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          }
        );
        const teacherPrefix = `${user.id}_`;

        const allStudents = rawStudents.filter(s => {
          const hasClassTag = Array.isArray(s.enrolledClasses) && s.enrolledClasses.some(tag => tag.startsWith(teacherPrefix));
          const hasTeacher = Array.isArray(s.enrolledTeachers) && s.enrolledTeachers.includes(user.id);
          const matchesClass = s.classId && classIds.includes(s.classId) && s.teacherId !== "unassigned";
          return hasClassTag || hasTeacher || s.teacherId === user.id || matchesClass;
        });

        // 2. Fetch Sessions for this teacher (shared cache across TeacherDashboard & Reports)
        const allSessions = await cachedQuery(
          `teacher_sessions_${user.id}`,
          async () => {
            const sessionsSnap = await getDocs(
              query(collection(db, "sessions"), where("teacherId", "==", user.id))
            );
            if (!sessionsSnap.empty || classIds.length === 0) {
              return sessionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
            }
            const legacyMap = new Map();
            for (let i = 0; i < classIds.length; i += 10) {
              const chunk = classIds.slice(i, i + 10);
              const legacySnap = await getDocs(
                query(collection(db, "sessions"), where("classId", "in", chunk))
              );
              legacySnap.docs.forEach((d) => {
                legacyMap.set(d.id, { id: d.id, ...d.data() });
              });
            }
            return Array.from(legacyMap.values());
          }
        );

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
  }, [teacherClasses.length, todayStr]);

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

  const todaysTimetable = teacherClasses
    .filter(c => {
      const days = c.daysOfWeek || c.scheduleDays || [];
      if (!Array.isArray(days) || days.length === 0) return true;
      return days.some(d => norm(d) === norm(todayWeekday));
    })
    .sort((a, b) => {
      if (!a.startTime) return 1;
      if (!b.startTime) return -1;
      return a.startTime.localeCompare(b.startTime);
    });

  const unscheduledOrOtherClasses = teacherClasses.filter(c => {
    const days = c.daysOfWeek || c.scheduleDays || [];
    if (!Array.isArray(days) || days.length === 0) return false;
    return !days.some(d => norm(d) === norm(todayWeekday));
  });

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header section */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between space-y-4 md:space-y-0">
        <div className="flex items-center space-x-4">
          <button
            type="button"
            onClick={() => setIsProfileModalOpen(true)}
            title="Update Profile Photo & Settings"
            className="relative group shrink-0 cursor-pointer"
          >
            <img
              src={user?.photoURL || user?.avatar}
              alt={user?.name || "Teacher"}
              className="h-14 w-14 rounded-2xl object-cover border-2 border-brand-200 dark:border-brand-700/70 bg-white dark:bg-slate-900 shadow-sm group-hover:border-brand-500 transition-colors"
            />
            <span className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-brand-600 text-white border-2 border-white dark:border-slate-950 shadow-md group-hover:scale-110 transition-transform">
              <Camera className="h-3 w-3" />
            </span>
          </button>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white font-heading transition-colors">
              Good day, {user?.name || "Teacher"}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 transition-colors">
              Here is your daily schedule, classroom assessments, and academic overview.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ActiveTermBadge variant="hero" />
          <div className="text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 rounded-xl px-4 py-2.5 shadow-sm flex items-center space-x-2 transition-colors">
            <Calendar className="h-4 w-4 text-brand-500" />
            <span>Today: {new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
          </div>
        </div>
      </div>

      {/* Math Teacher Portal Navigation Bar */}
      {isMathTeacher && (
        <div className="flex space-x-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <button
            onClick={() => setActiveTeacherTab("overview")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTeacherTab === "overview"
              ? "bg-slate-900 dark:bg-brand-600 text-white shadow-sm"
              : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50"
              }`}
          >
            Master Schedule & Overview
          </button>
          <button
            onClick={() => setActiveTeacherTab("diaries")}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTeacherTab === "diaries"
              ? "bg-slate-900 dark:bg-brand-600 text-white shadow-sm"
              : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50"
              }`}
          >
            <BookOpen className="h-4 w-4 text-brand-400" />
            <span>Diary Review</span>
            {pendingDiaries.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black">
                {pendingDiaries.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* TAB 2: MATH TEACHER DIARY REVIEW PORTAL */}
      {activeTeacherTab === "diaries" && isMathTeacher ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-heading">
                Student Daily Diaries
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                Read student entries, annotate drawings or photos, and send feedback.
              </p>
            </div>
            <span className="text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-3.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800 shrink-0">
              {pendingDiaries.length} Pending
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden">
            {isPendingDiariesLoading ? (
              <div className="py-16 text-center text-slate-400 text-xs">
                Loading pending diaries...
              </div>
            ) : pendingDiaries.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      <th className="px-6 py-3">Student</th>
                      <th className="px-6 py-3">Date</th>
                      <th className="px-6 py-3">Entry Preview</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-700 dark:text-slate-200">
                    {pendingDiaries.map((diary) => {
                      const imgCount = Array.isArray(diary.images) ? diary.images.length : 0;
                      const preview = richTextToPlainPreview(diary.text, 90);
                      const { gradeLabel, mode } = getDiaryStudentMeta(diary);
                      return (
                        <tr key={diary.id} className="hover:bg-slate-50/20 dark:hover:bg-slate-800/30">
                          <td className="px-6 py-4 font-bold text-slate-800 dark:text-slate-100">
                            <div>{diary.studentName}</div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {gradeLabel && <span className="text-[10px] font-semibold text-slate-400">{gradeLabel}</span>}
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase ${
                                mode === "essay"
                                  ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                                  : "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300"
                              }`}>
                                {mode === "essay" ? "Essay" : "Diary"}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4 font-mono text-slate-500">{diary.date}</td>
                          <td className="px-6 py-4 text-slate-600 dark:text-slate-300 max-w-md">
                            <div className="flex items-center gap-2">
                              <span className="truncate italic">
                                {preview || (imgCount > 0 ? "Photo / drawing attached" : "—")}
                              </span>
                              {imgCount > 0 && (
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                                  {imgCount} img
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => handleOpenDiaryModal(diary)}
                              className="inline-flex items-center space-x-1.5 px-4 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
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
              <div className="py-16 text-center text-slate-400 text-sm flex flex-col items-center justify-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                <span className="font-bold text-slate-700 dark:text-slate-300">All diaries reviewed!</span>
                <span className="text-xs text-slate-400">No pending diary entries right now.</span>
              </div>
            )}
          </div>

          {/* Graded Diaries Archive */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 font-heading">
                  Checked Diaries
                </h2>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  Review past entries or update your feedback.
                </p>
              </div>

              <div className="flex items-center space-x-2 shrink-0">
                <input
                  type="date"
                  value={gradedDiaryDateFilter}
                  onChange={(e) => setGradedDiaryDateFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                {gradedDiaryDateFilter ? (
                  <button
                    type="button"
                    onClick={() => setGradedDiaryDateFilter("")}
                    className="text-xs text-brand-600 dark:text-brand-400 font-bold hover:underline cursor-pointer"
                  >
                    Clear Filter (Last 7 Days)
                  </button>
                ) : (
                  <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                    Showing Last 7 Days
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => loadGradedDiaries(true)}
                  disabled={isGradedDiariesLoading}
                  title="Refresh graded archive"
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isGradedDiariesLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {isGradedDiariesLoading ? (
              <div className="py-12 text-center text-xs text-slate-400">Loading checked diaries...</div>
            ) : gradedDiaries.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/50 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 uppercase tracking-wider font-bold text-[10px]">
                    <tr>
                      <th className="px-6 py-3">Student</th>
                      <th className="px-6 py-3">Date</th>
                      <th className="px-6 py-3">Grade</th>
                      <th className="px-6 py-3">Entry</th>
                      <th className="px-6 py-3">Teacher Feedback</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                    {gradedDiaries.map((diary) => {
                      const gCfg = getDiaryGradeConfig(diary.letterGrade);
                      const { gradeLabel, mode } = getDiaryStudentMeta(diary);
                      return (
                      <tr key={diary.id} className="hover:bg-slate-50/20 dark:hover:bg-slate-800/30">
                        <td className="px-6 py-4 font-bold text-slate-800 dark:text-slate-100">
                          <div>{diary.studentName}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            {gradeLabel && <span className="text-[10px] font-semibold text-slate-400">{gradeLabel}</span>}
                            <span className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase ${
                              mode === "essay"
                                ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                                : "bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300"
                            }`}>
                              {mode === "essay" ? "Essay" : "Diary"}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-mono text-slate-500">{diary.date}</td>
                        <td className="px-6 py-4">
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
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-300 max-w-xs truncate italic">
                          {richTextToPlainPreview(diary.text, 80) || (Array.isArray(diary.images) && diary.images.length > 0 ? `${diary.images.length} photo/drawing` : "—")}
                        </td>
                        <td className="px-6 py-4 text-emerald-700 dark:text-emerald-300 max-w-xs truncate">
                          {richTextToPlainPreview(diary.feedback, 80) || "No feedback"}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            onClick={() => handleOpenDiaryModal(diary)}
                            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-brand-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit Grade & Feedback</span>
                          </button>
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-400 text-xs italic">
                No checked diaries found for this date.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB 1: MASTER SCHEDULE & OVERVIEW */
        <>
          {/* KPI Stats Grid */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="bg-white dark:bg-slate-900 p-6 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors">
                <BookOpen className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Assigned Classes</p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">{stats.totalClasses}</h3>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 rounded-xl transition-colors">
                <Users className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Total Enrolled</p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">{stats.totalStudents}</h3>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm flex items-center justify-between gap-3 transition-colors">
              <div className="flex items-center space-x-4 min-w-0">
                <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl transition-colors shrink-0">
                  <TrendingUp className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Avg Attendance</p>
                  <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                    {averageAttendance !== null ? `${averageAttendance}%` : "—"}
                  </h3>
                  {averageAttendance === null && !isDataLoading && (
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                      {attendanceScope === "TERM" ? `No logs yet in ${activeTermLabel}` : "No attendance logs yet"}
                    </p>
                  )}
                </div>
              </div>
              <div className="inline-flex flex-col rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 shrink-0 self-start">
                <button
                  type="button"
                  onClick={() => setAttendanceScope("TERM")}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                    attendanceScope === "TERM"
                      ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  {activeTermLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceScope("ALL")}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                    attendanceScope === "ALL"
                      ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  All Year
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm flex items-center space-x-4 transition-colors">
              <div className="p-3 bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-xl transition-colors">
                <Clock className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Pending Logs</p>
                <h3 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1 transition-colors">
                  {stats.pendingToday === 0 ? "All Clear" : `${stats.pendingToday} Classes`}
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
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
            {/* Left Side: Today's Timetable & Master Schedule (2/3 width) */}
            <div className="lg:col-span-2 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors">
                    📅 Today's Timetable ({todayWeekday})
                  </h2>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">Classes scheduled chronologically for today.</p>
                </div>
                {stats.pendingToday > 0 && (
                  <div className="flex items-center space-x-1.5 text-xs text-amber-600 dark:text-amber-500 font-semibold bg-amber-50 dark:bg-amber-900/30 px-2.5 py-1 rounded-lg transition-colors">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Log submission required</span>
                  </div>
                )}
              </div>

              {isDataLoading ? (
                <div className="py-12 text-center text-slate-450 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-6 shadow-sm transition-colors">
                  Loading active master schedule...
                </div>
              ) : todaysTimetable.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {todaysTimetable.map((classItem) => {
                    const isLogged = todaySessions.some(session => {
                      const sessionGrade = session.gradeLevel || session.grade;
                      const normSessionGrade = norm(sessionGrade);
                      const normClassGrade = norm(classItem.grade);
                      const normSessionSubj = norm(session.subject);
                      const normClassSubj = norm(classItem.subject);
                      const normClassId = norm(session.classId);
                      const normTargetTag = norm(`${user?.id}_${classItem.id}`);
                      const normTargetSlug = norm(classItem.id);

                      const matchesGradeSubject = normSessionGrade && normSessionSubj && normSessionGrade === normClassGrade && normSessionSubj === normClassSubj;
                      const matchesClassId = normClassId && (normClassId === normTargetSlug || normClassId === normTargetTag || normClassId.endsWith(`_${normTargetSlug}`));
                      return matchesClassId || matchesGradeSubject;
                    });

                    const startTimeStr = formatTime12Hour(classItem.startTime);
                    const endTimeStr = formatTime12Hour(classItem.endTime);
                    const timeSpan = startTimeStr && endTimeStr ? `${startTimeStr} - ${endTimeStr}` : startTimeStr || "Scheduled Today";

                    const classTag = `${user?.id}_${classItem.id}`;
                    const pendingVocabCount = pendingVocabsByClass[classTag] || pendingVocabsByClass[classItem.id] || 0;
                    const pendingTaskCount = pendingTasksByClass[classTag] || pendingTasksByClass[classItem.id] || 0;

                    return (
                      <div
                        key={classItem.id}
                        className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between hover:shadow-md transition-all duration-200 group text-left relative overflow-hidden"
                      >
                        <div className="absolute top-0 left-0 h-1 w-full bg-brand-500" />
                        <div>
                          <div className="flex items-center justify-between mb-4">
                            <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors">
                              {classItem.section}
                            </span>
                            {isLogged ? (
                              <span className="flex items-center space-x-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 rounded-lg transition-colors">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Attendance Saved</span>
                              </span>
                            ) : (
                              <span className="flex items-center space-x-1 text-xs font-bold text-amber-600 dark:text-amber-500 bg-amber-50 dark:bg-amber-900/30 px-2.5 py-1 rounded-lg transition-colors">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Attendance Pending</span>
                              </span>
                            )}
                          </div>

                          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                            {classItem.name}
                          </h3>

                          <div className="flex flex-wrap items-center gap-2 mt-3">
                            <div className="flex items-center space-x-2 text-xs text-brand-600 dark:text-brand-400 font-bold bg-brand-50/60 dark:bg-brand-900/30 border border-brand-100/50 dark:border-brand-800/50 px-3 py-1.5 rounded-xl w-fit transition-colors">
                              <Clock className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400 shrink-0" />
                              <span>{timeSpan}</span>
                            </div>

                            {pendingVocabCount > 0 && (
                              <Link
                                to={`/teacher/class/${classItem.id}?tab=vocabularies`}
                                title="Click to review pending vocabularies"
                                className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 text-xs font-bold transition-all hover:scale-105 hover:bg-amber-200 dark:hover:bg-amber-800/50 cursor-pointer shadow-2xs group/notif"
                              >
                                <Bell className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 group-hover/notif:rotate-12 transition-transform" />
                                <span>{pendingVocabCount} Pending Vocab{pendingVocabCount !== 1 ? "s" : ""}</span>
                              </Link>
                            )}

                            {pendingTaskCount > 0 && (
                              <Link
                                to={`/teacher/class/${classItem.id}?tab=tasks`}
                                title="Click to review pending task submissions"
                                className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-700/60 text-xs font-bold transition-all hover:scale-105 hover:bg-blue-200 dark:hover:bg-blue-800/50 cursor-pointer shadow-2xs group/notif"
                              >
                                <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0 group-hover/notif:scale-110 transition-transform" />
                                <span>{pendingTaskCount} Pending Task{pendingTaskCount !== 1 ? "s" : ""}</span>
                              </Link>
                            )}
                          </div>
                        </div>

                        <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between transition-colors">
                          <Link
                            to={`/teacher/reports?classId=${classItem.id}`}
                            className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-all"
                          >
                            View History
                          </Link>

                          <Link
                            to={`/teacher/class/${classItem.id}`}
                            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer bg-brand-600 dark:bg-brand-600 text-white shadow-md shadow-brand-100/60 dark:shadow-lg dark:shadow-blue-500/40 dark:hover:shadow-blue-500/60 hover:bg-brand-700 hover:translate-x-0.5"
                          >
                            <span>Enter Classroom</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col items-center space-y-2 transition-colors">
                  <Calendar className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <span className="font-bold text-slate-700 dark:text-slate-300">No classes scheduled for today ({todayWeekday}).</span>
                  <span className="text-slate-400 dark:text-slate-500 max-w-sm">Check your other master schedule classes below to log attendance.</span>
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
                          className="bg-slate-50/60 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800/60 rounded-xl p-4 flex items-center justify-between text-left hover:bg-white dark:hover:bg-slate-800 transition-all"
                        >
                          <div className="space-y-1">
                            <span className="font-bold text-xs text-slate-800 dark:text-slate-200 block transition-colors">{classItem.name}</span>
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold block transition-colors">
                              {formatScheduleString(classItem)}
                            </span>
                            {(pendingVocabCount > 0 || pendingTaskCount > 0) && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {pendingVocabCount > 0 && (
                                  <Link
                                    to={`/teacher/class/${classItem.id}?tab=vocabularies`}
                                    title="Review vocabulary submissions"
                                    className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 hover:bg-amber-200 dark:hover:bg-amber-800/50 text-[10px] font-bold transition-all hover:scale-105 cursor-pointer shadow-2xs"
                                  >
                                    <Bell className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                    <span>{pendingVocabCount} Pending Vocab{pendingVocabCount !== 1 ? "s" : ""}</span>
                                  </Link>
                                )}
                                {pendingTaskCount > 0 && (
                                  <Link
                                    to={`/teacher/class/${classItem.id}?tab=tasks`}
                                    title="Review task submissions"
                                    className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-700/60 hover:bg-blue-200 dark:hover:bg-blue-800/50 text-[10px] font-bold transition-all hover:scale-105 cursor-pointer shadow-2xs"
                                  >
                                    <CheckSquare className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                                    <span>{pendingTaskCount} Pending Task{pendingTaskCount !== 1 ? "s" : ""}</span>
                                  </Link>
                                )}
                              </div>
                            )}
                          </div>

                          <Link
                            to={`/teacher/class/${classItem.id}`}
                            className="inline-flex items-center space-x-1 text-xs font-bold text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-2xs hover:shadow-xs transition-all shrink-0 ml-2"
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

            {/* Right Side: At Risk Students (1/3 width) */}
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors">⚠️ At-Risk Students</h2>
                <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAttendanceScope("TERM")}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                      attendanceScope === "TERM"
                        ? "bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-400 shadow-2xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    {activeTermLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceScope("ALL")}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                      attendanceScope === "ALL"
                        ? "bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-400 shadow-2xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    All Year
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 transition-colors">
                {isDataLoading ? (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    Scanning logs...
                  </div>
                ) : atRiskStudents.length > 0 ? (
                  <div className="space-y-3.5 max-h-[460px] overflow-y-auto pr-1">
                    {atRiskStudents.map((student, index) => {
                      const isCritical =
                        student.badgeType === "critical" ||
                        String(student.reason || "").toLowerCase().includes("critical");
                      return (
                        <div
                          key={index}
                          className={`flex flex-col p-3 rounded-xl border text-left transition-all ${isCritical
                            ? "bg-red-50/50 dark:bg-red-900/20 border-red-100 dark:border-red-900/50"
                            : "bg-amber-50/50 dark:bg-amber-900/20 border-amber-100 dark:border-amber-900/50"
                            }`}
                        >
                          <div className="flex justify-between items-start">
                            <span className="font-bold text-slate-850 dark:text-slate-200 text-xs truncate max-w-[150px]">
                              {student.name}
                            </span>
                            <span className={`inline-flex px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider shrink-0 ${isCritical
                              ? "bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-400"
                              : "bg-amber-100 dark:bg-amber-900/50 text-amber-755 dark:text-amber-400"
                              }`}>
                              {isCritical ? "Critical" : "Warning"}
                            </span>
                          </div>

                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-1.5 flex items-center space-x-1">
                            <GraduationCap className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="truncate">{student.className}</span>
                          </span>

                          {student.communityCenter && (
                            <span className="text-[9px] text-slate-400 dark:text-slate-500 font-medium pl-4">
                              Center: {student.communityCenter}
                            </span>
                          )}

                          <div className="mt-2.5 pt-2 border-t border-slate-200/50 dark:border-slate-700/50 flex items-center justify-between text-[10px] font-bold">
                            <span className={isCritical ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-500"}>
                              {student.reason}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const teacherUid = user?.id || user?.uid || "";
                                const targetClassTag = student.enrolledClasses?.find(tag => (tag || "").startsWith(teacherUid)) || student.classId;
                                navigate("/teacher/reports", { state: { preselectedClass: targetClassTag } });
                              }}
                              className={`cursor-pointer hover:underline text-[10px] font-bold ${isCritical ? "text-red-700 dark:text-red-400" : "text-amber-850 dark:text-amber-400"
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
                  <div className="py-12 text-center text-slate-400 text-xs">
                    All students are on track in {attendanceScope === "TERM" ? activeTermLabel : "All Year"}.
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal: Math Teacher Diary Review */}
      {isDiaryModalOpen && selectedDiary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 animate-scale-up space-y-5">
            <button
              onClick={() => setIsDiaryModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl">
                <BookOpen className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white font-heading">
                  Review Student {diaryReviewMode === "essay" ? "Essay" : "Diary"}
                </h3>
                <p className="text-xs text-slate-400">
                  {selectedDiary.studentName} • {selectedDiary.date}
                  {getDiaryStudentMeta(selectedDiary).gradeLabel ? ` • ${getDiaryStudentMeta(selectedDiary).gradeLabel}` : ""}
                </p>
              </div>
            </div>

            {!isRichTextEmpty(selectedDiary.text) && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  Student Entry
                </label>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed max-h-60 overflow-y-auto">
                  <RichTextDisplay content={selectedDiary.text} />
                </div>
              </div>
            )}

            {Array.isArray(selectedDiary.images) && selectedDiary.images.length > 0 && (
              <div className="space-y-3">
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Photos & Drawings ({selectedDiary.images.length}) — Click Expand or draw directly to annotate
                </label>
                <div className="space-y-3">
                  {selectedDiary.images.map((img, iIdx) => {
                    const imgKey = img.key || img.url || `img-${iIdx}`;
                    if (isMediaExpired(img.expiresAt)) {
                      return (
                        <div key={imgKey} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-400">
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

            <form onSubmit={handleGradeDiarySubmit} className="space-y-4">
              {/* Quick Letter Grade Selector + Everyday-English Grading Guide */}
              {(() => {
                const modeGrades = getDiaryGradesForMode(diaryReviewMode);
                const activeCfg = getDiaryGradeConfig(diaryLetterGrade, diaryReviewMode) || modeGrades[1];
                const activeBucket = getDiaryGradeBucket(diaryLetterGrade);
                const modeTemplates = teacherTemplates[diaryReviewMode] || {};
                const bucketTemplates = modeTemplates[activeBucket] || [];

                return (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                            Quick Grade (A+ to F)
                          </label>
                          <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                            <button
                              type="button"
                              onClick={() => setDiaryReviewMode("diary")}
                              className={`px-2.5 py-0.5 rounded-lg transition-colors cursor-pointer ${
                                diaryReviewMode === "diary"
                                  ? "bg-white dark:bg-slate-700 text-teal-600 dark:text-teal-300 shadow-2xs"
                                  : "text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              Elementary Diary
                            </button>
                            <button
                              type="button"
                              onClick={() => setDiaryReviewMode("essay")}
                              className={`px-2.5 py-0.5 rounded-lg transition-colors cursor-pointer ${
                                diaryReviewMode === "essay"
                                  ? "bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-300 shadow-2xs"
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
                              className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                                isSelected
                                  ? `${g.badgeClass} ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-slate-900 scale-105 shadow-xs`
                                  : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-300"
                              }`}
                            >
                              {g.grade}
                            </button>
                          );
                        })}
                      </div>

                      <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border shrink-0 ${activeCfg.badgeClass}`}>
                          {activeCfg.grade} • {activeCfg.percent}%
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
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

                    {/* Quick Comment Templates (Clickable + Teacher-Editable per Mode) */}
                    <div className="space-y-2 p-3.5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center space-x-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <Sparkles className="h-3.5 w-3.5 text-brand-500" />
                          <span>
                            Quick Comments ({diaryReviewMode === "essay" ? "Essay" : "Diary"} • Group {activeBucket}) — click to add, then edit below
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsManagingTemplates((prev) => !prev)}
                          className="inline-flex items-center space-x-1 text-[11px] font-bold text-slate-500 hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-400 cursor-pointer"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          <span>{isManagingTemplates ? "Done Editing" : "Edit Templates"}</span>
                        </button>
                      </div>

                      {!isManagingTemplates ? (
                        <div className="flex flex-wrap gap-1.5">
                          {bucketTemplates.length > 0 ? (
                            bucketTemplates.map((tmpl, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleInsertTemplateComment(tmpl)}
                                className="text-left px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-brand-50 dark:hover:bg-brand-900/30 border border-slate-200 dark:border-slate-700 hover:border-brand-300 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                              >
                                + {tmpl}
                              </button>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400 italic">
                              No saved comments here yet. Click Edit Templates to add one.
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
                              placeholder={`Add a new comment for Group ${activeBucket}...`}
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
                              title="Reset this group back to default everyday comments"
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Reset</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
                  Teacher Feedback
                </label>
                <RichTextInput
                  variant="compact"
                  minHeight={96}
                  value={diaryFeedbackText}
                  onChange={setDiaryFeedbackText}
                  placeholder="Write your feedback or pick a quick comment above and edit it..."
                />
              </div>

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setIsDiaryModalOpen(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGradingDiary}
                  className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-5 py-2 text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  <span>{isGradingDiary ? "Saving..." : "Grade & Send Feedback"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Profile & Photo Settings Modal */}
      <ProfileSettingsModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />
    </div>
  );
}
