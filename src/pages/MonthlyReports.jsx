import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSearchParams, useLocation } from "react-router-dom";
import { db } from "../firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { cachedQuery } from "../utils/firestoreCache";
import { useAuth } from "../context/AuthContext";
import { formatStudentName, formatCommunityCenter } from "../utils/helpers";
import {
  Calendar,
  ArrowDownToLine,
  Printer,
  TrendingUp,
  UserCheck,
  AlertTriangle,
  FileSpreadsheet,
  Clock,
  Building2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
  Filter,
  X
} from "lucide-react";

const MONTHS = [
  { val: "01", name: "January" },
  { val: "02", name: "February" },
  { val: "03", name: "March" },
  { val: "04", name: "April" },
  { val: "05", name: "May" },
  { val: "06", name: "June" },
  { val: "07", name: "July" },
  { val: "08", name: "August" },
  { val: "09", name: "September" },
  { val: "10", name: "October" },
  { val: "11", name: "November" },
  { val: "12", name: "December" }
];

const hasStudentException = (student) =>
  student.absent > 0 || student.late > 0 || student.excused > 0;

const isStudentAtRisk = (student) =>
  student.rate < 85 && student.total > 0;

export default function MonthlyReports() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();

  const classId = searchParams.get("classId") || "";
  const initialClassId = location.state?.preselectedClass || classId || "ALL";
  const [selectedClassId, setSelectedClassId] = useState(initialClassId);
  const now = new Date();
  const currentMonthVal = (now.getMonth() + 1).toString().padStart(2, "0");
  const currentYearVal = now.getFullYear().toString();

  const [selectedMonth, setSelectedMonth] = useState(currentMonthVal);
  const [selectedYear, setSelectedYear] = useState(currentYearVal);
  const [reportData, setReportData] = useState([]);
  const [multiClassReports, setMultiClassReports] = useState([]);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [classStats, setClassStats] = useState({
    avgRate: 0,
    perfectCount: 0,
    totalStudentsCount: 0,
    atRiskCount: 0,
    totalLogsCount: 0
  });

  const [classList, setClassList] = useState([]);
  const [activeClass, setActiveClass] = useState(null);
  const [rawStudents, setRawStudents] = useState([]);
  const [rawSessions, setRawSessions] = useState([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [rosterFilter, setRosterFilter] = useState("all"); // "all" | "exceptions" | "atRisk"
  const [collapsedClassIds, setCollapsedClassIds] = useState({});
  const [highlightedClassId, setHighlightedClassId] = useState(null);

  const rosterSectionRef = useRef(null);
  const classCardRefs = useRef({});
  const highlightTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Parse classes from teacher's assignments using V2 classTag schema
  useEffect(() => {
    if (!user) return;

    const teacherClasses = (user.assignments || []).map((asg) => {
      const g = asg.grade || asg.gradeLevel || "Grade 1";
      const classSlug = `${g.replace(/\s+/g, "-").toLowerCase()}-${asg.subject.replace(/\s+/g, "-").toLowerCase()}`;
      const classTag = `${user.id}_${classSlug}`;

      const gradeNum = parseInt(g.replace(/\D/g, ""), 10);
      let section = "Elementary";
      if (!isNaN(gradeNum)) {
        if (gradeNum > 8) section = "High School";
        else if (gradeNum > 5) section = "Middle School";
      }

      return {
        id: classTag,
        tag: classTag,
        slug: classSlug,
        name: `${g} - ${asg.subject}`,
        grade: g,
        subject: asg.subject,
        section
      };
    });

    setClassList(teacherClasses);

    const preselected = location.state?.preselectedClass || classId || "";

    if (preselected && preselected !== "ALL") {
      const matched = teacherClasses.find(
        (c) =>
          c.tag === preselected ||
          c.slug === preselected ||
          c.tag === `${user.id}_${preselected}` ||
          c.id === preselected
      );
      if (matched) {
        setSelectedClassId(matched.tag);
      } else {
        setSelectedClassId(preselected);
      }
    } else if (preselected === "ALL") {
      setSelectedClassId("ALL");
    } else if (!selectedClassId) {
      setSelectedClassId("ALL");
    }
  }, [user, classId, location.state]);

  // Listen for navigation state preselectedClass
  useEffect(() => {
    if (location.state?.preselectedClass) {
      const target = location.state.preselectedClass;
      if (target === "ALL") {
        setSelectedClassId("ALL");
      } else {
        const matched = classList.find(
          (c) =>
            c.tag === target ||
            c.slug === target ||
            c.id === target ||
            c.tag === `${user?.id}_${target}`
        );
        setSelectedClassId(matched ? matched.tag : target);
      }
    }
  }, [location.state, classList, user]);

  // Sync active class information
  useEffect(() => {
    if (!selectedClassId) return;
    if (selectedClassId === "ALL") {
      setActiveClass({
        id: "ALL",
        tag: "ALL",
        slug: "ALL",
        name: "All Assigned Classes",
        grade: "All Grades",
        subject: "All Subjects",
        section: "All Sections"
      });
      return;
    }
    const found = classList.find(
      (c) => c.tag === selectedClassId || c.id === selectedClassId || c.slug === selectedClassId
    );
    setActiveClass(found || null);
  }, [selectedClassId, classList]);

  // Reset roster filter when changing class or period
  useEffect(() => {
    setRosterFilter("all");
  }, [selectedClassId, selectedMonth, selectedYear]);

  // Helper function: compute report statistics for a single class
  const computeSingleClassReport = useCallback(
    (targetClass, allStudents, allSessions, year, month) => {
      // 1. Filter enrolled students for targetClass
      const enrolledStudents = allStudents.filter((s) => {
        if (Array.isArray(s.enrolledClasses)) {
          return s.enrolledClasses.includes(targetClass.id) || s.enrolledClasses.includes(targetClass.tag);
        }
        // Legacy fallback
        const isEnrolledByTeacher =
          (Array.isArray(s.enrolledTeachers) && s.enrolledTeachers.includes(user?.id)) ||
          s.teacherId === user?.id;
        const matchesClass =
          s.classId === targetClass.slug || s.classId === targetClass.tag || s.classId === targetClass.id;
        return isEnrolledByTeacher && matchesClass;
      });

      // 2. Filter sessions for targetClass and selected month/year
      const prefix = `${year}-${month}`;
      const filteredSessions = allSessions.filter((s) => {
        if (!s.date || !s.date.startsWith(prefix)) return false;

        const sessionClassTag = `${s.teacherId}_${s.classId}`;
        const matchesTag =
          sessionClassTag === targetClass.tag ||
          s.classId === targetClass.tag ||
          sessionClassTag === targetClass.id;
        const matchesSlug = s.classId === targetClass.slug;
        const matchesGradeSubj = s.grade === targetClass.grade && s.subject === targetClass.subject;

        return matchesTag || matchesSlug || matchesGradeSubj;
      });

      // 3. Aggregate student stats
      const studentStats = enrolledStudents.map((student) => ({
        id: student.id || student.uid,
        studentCode: student.studentCode || "",
        name: formatStudentName(student),
        studentObj: student,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        minutesLate: 0,
        total: 0
      }));

      const getRecord = (session, stId) => {
        if (Array.isArray(session.records)) {
          return session.records.find((r) => r.studentId === stId || r.id === stId);
        }
        if (session.attendance && typeof session.attendance === "object") {
          const val = session.attendance[stId];
          if (typeof val === "object" && val !== null) return val;
          if (typeof val === "string") return { status: val, minutesLate: 0 };
        }
        return null;
      };

      filteredSessions.forEach((session) => {
        studentStats.forEach((stat) => {
          const rec = getRecord(session, stat.id);
          if (rec) {
            const status = typeof rec === "object" ? rec.status : rec;
            const mins = Number(rec.minutesLate) || 0;

            if (status === "present") stat.present++;
            else if (status === "late") {
              stat.late++;
              stat.minutesLate += mins;
            } else if (status === "absent") stat.absent++;
            else if (status === "excused") stat.excused++;

            stat.total++;
          }
        });
      });

      // Format display values and calculate attendance rate % (At Risk aligned to < 85%)
      const formattedData = studentStats.map((stat) => {
        const attended = stat.present + stat.late + stat.excused;
        const rate = stat.total > 0 ? Math.round((attended / stat.total) * 100) : 100;
        return {
          ...stat,
          rate,
          status: rate >= 90 ? "Excellent" : rate >= 85 ? "Good" : "At Risk"
        };
      });

      const loggedStudents = formattedData.filter((s) => s.total > 0);
      const totalRates = loggedStudents.reduce((acc, curr) => acc + curr.rate, 0);
      const avgRate = loggedStudents.length > 0 ? Math.round(totalRates / loggedStudents.length) : 0;
      const perfectCount = loggedStudents.filter((s) => s.absent === 0).length;
      const atRiskCount = loggedStudents.filter((s) => s.rate < 85).length;
      const exceptionCount = formattedData.filter(hasStudentException).length;

      return {
        classInfo: targetClass,
        students: formattedData,
        stats: {
          avgRate,
          perfectCount,
          loggedCount: loggedStudents.length,
          atRiskCount,
          exceptionCount,
          totalLogsCount: filteredSessions.length
        }
      };
    },
    [user?.id]
  );

  const userRef = useRef(user);
  userRef.current = user;
  const teacherUid = user?.id;

  // Fetch base students & sessions ONCE per teacher (shared cache with TeacherDashboard)
  const loadBaseReportData = useCallback(
    async (forceRefresh = false) => {
      const currentUser = userRef.current;
      if (!currentUser?.id) return;

      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsDataLoading(true);
      }

      try {
        const uid = currentUser.id;
        const [allStudents, allSessions] = await Promise.all([
          cachedQuery(
            `teacher_students_${uid}`,
            async () => {
              const scopedSnap = await getDocs(
                query(collection(db, "users"), where("enrolledTeachers", "array-contains", uid))
              );
              if (!scopedSnap.empty) {
                return scopedSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
              }
              const legacySnap = await getDocs(
                query(collection(db, "users"), where("role", "==", "student"))
              );
              return legacySnap.docs.map((d) => ({ id: d.id, ...d.data() }));
            },
            { forceRefresh }
          ),
          cachedQuery(
            `teacher_sessions_${uid}`,
            async () => {
              const snapSessions = await getDocs(
                query(collection(db, "sessions"), where("teacherId", "==", uid))
              );
              return snapSessions.docs.map((d) => ({ id: d.id, ...d.data() }));
            },
            { forceRefresh }
          )
        ]);

        setRawStudents(allStudents);
        setRawSessions(allSessions);
      } catch (err) {
        console.error("Error loading monthly report data:", err);
      } finally {
        setIsDataLoading(false);
        setIsRefreshing(false);
      }
    },
    [teacherUid]
  );

  useEffect(() => {
    loadBaseReportData(false);
  }, [loadBaseReportData]);

  // Recompute filtered report purely in memory when class/month/year filters change (0 reads)
  // Keep multiClassReports & reportData unfiltered so Export CSV and Print always emit complete rosters.
  useEffect(() => {
    if (!user) return;
    if (selectedClassId !== "ALL" && !activeClass) return;

    if (selectedClassId === "ALL") {
      const reports = classList.map((cls) =>
        computeSingleClassReport(cls, rawStudents, rawSessions, selectedYear, selectedMonth)
      );
      setMultiClassReports(reports);

      // Seed smart default collapse state: expand classes with exceptions/at-risk, collapse 100% spotless classes
      const nextCollapsed = {};
      reports.forEach((r) => {
        if (r.stats.totalLogsCount > 0 && r.students.length > 0) {
          if (r.stats.exceptionCount === 0 && r.stats.atRiskCount === 0) {
            nextCollapsed[r.classInfo.id] = true;
          }
        }
      });
      setCollapsedClassIds(nextCollapsed);

      const allClassesStudents = reports.flatMap((r) => r.students);
      const loggedRows = allClassesStudents.filter((s) => s.total > 0);
      const totalRates = loggedRows.reduce((acc, curr) => acc + curr.rate, 0);
      const avgRate = loggedRows.length > 0 ? Math.round(totalRates / loggedRows.length) : 0;

      // Deduplicate student KPIs by unique student ID across all assigned classes
      const studentMap = new Map();
      loggedRows.forEach((row) => {
        const existing = studentMap.get(row.id);
        if (!existing) {
          studentMap.set(row.id, {
            absent: row.absent,
            hasAtRiskClass: row.rate < 85
          });
        } else {
          existing.absent += row.absent;
          if (row.rate < 85) existing.hasAtRiskClass = true;
        }
      });

      const uniqueLoggedStudents = Array.from(studentMap.values());
      const perfectCount = uniqueLoggedStudents.filter((s) => s.absent === 0).length;
      const atRiskCount = uniqueLoggedStudents.filter((s) => s.hasAtRiskClass).length;

      const prefix = `${selectedYear}-${selectedMonth}`;
      const teacherMonthSessions = rawSessions.filter((s) => s.date && s.date.startsWith(prefix));

      setReportData(allClassesStudents);
      setClassStats({
        avgRate,
        perfectCount,
        totalStudentsCount: uniqueLoggedStudents.length,
        atRiskCount,
        totalLogsCount: teacherMonthSessions.length
      });
    } else if (activeClass) {
      const singleReport = computeSingleClassReport(
        activeClass,
        rawStudents,
        rawSessions,
        selectedYear,
        selectedMonth
      );
      setMultiClassReports([singleReport]);
      setCollapsedClassIds({});
      setReportData(singleReport.students);
      setClassStats({
        ...singleReport.stats,
        totalStudentsCount: singleReport.stats.loggedCount
      });
    }
  }, [
    user,
    rawStudents,
    rawSessions,
    selectedClassId,
    selectedMonth,
    selectedYear,
    activeClass,
    classList,
    computeSingleClassReport
  ]);

  // Dynamic year options from current year, prior 2 years, selectedYear, and logged sessions
  const yearOptions = useMemo(() => {
    const curYr = Number(currentYearVal);
    const yrs = new Set([
      currentYearVal,
      String(curYr - 1),
      String(curYr - 2),
      selectedYear
    ]);
    (rawSessions || []).forEach((s) => {
      if (s?.date && /^\d{4}/.test(s.date)) {
        yrs.add(s.date.slice(0, 4));
      }
    });
    return Array.from(yrs)
      .filter(Boolean)
      .sort((a, b) => Number(b) - Number(a));
  }, [currentYearVal, selectedYear, rawSessions]);

  const isCurrentOrFutureMonth =
    Number(selectedYear) > Number(currentYearVal) ||
    (Number(selectedYear) === Number(currentYearVal) &&
      Number(selectedMonth) >= Number(currentMonthVal));

  const isViewingCurrentMonth =
    selectedMonth === currentMonthVal && selectedYear === currentYearVal;

  const stepMonth = (delta) => {
    const mIdx = Number(selectedMonth) - 1 + delta;
    const d = new Date(Number(selectedYear), mIdx, 1);
    const nextYear = d.getFullYear().toString();
    const nextMonth = (d.getMonth() + 1).toString().padStart(2, "0");
    if (
      Number(nextYear) > Number(currentYearVal) ||
      (Number(nextYear) === Number(currentYearVal) &&
        Number(nextMonth) > Number(currentMonthVal))
    ) {
      return;
    }
    setSelectedYear(nextYear);
    setSelectedMonth(nextMonth);
  };

  const resetToCurrentMonth = () => {
    setSelectedYear(currentYearVal);
    setSelectedMonth(currentMonthVal);
  };

  const matchesRosterFilter = useCallback(
    (student) => {
      if (rosterFilter === "exceptions") return hasStudentException(student);
      if (rosterFilter === "atRisk") return isStudentAtRisk(student);
      return true;
    },
    [rosterFilter]
  );

  // Aggregate counts for Roster Breakdown toolbar
  const loggedClassReports = useMemo(
    () => multiClassReports.filter((r) => r.stats.totalLogsCount > 0 && r.students.length > 0),
    [multiClassReports]
  );

  const {
    totalRowCount,
    totalExceptionRowCount,
    totalAtRiskRowCount,
    matchingTotalCount
  } = useMemo(() => {
    let allCount = 0;
    let excCount = 0;
    let riskCount = 0;
    let matchCount = 0;
    loggedClassReports.forEach((r) => {
      r.students.forEach((s) => {
        allCount += 1;
        if (hasStudentException(s)) excCount += 1;
        if (isStudentAtRisk(s)) riskCount += 1;
        if (matchesRosterFilter(s)) matchCount += 1;
      });
    });
    return {
      totalRowCount: allCount,
      totalExceptionRowCount: excCount,
      totalAtRiskRowCount: riskCount,
      matchingTotalCount: matchCount
    };
  }, [loggedClassReports, matchesRosterFilter]);

  const anyLoggedClassCollapsed = useMemo(
    () => loggedClassReports.some((r) => Boolean(collapsedClassIds[r.classInfo.id])),
    [loggedClassReports, collapsedClassIds]
  );

  const handleToggleAllClasses = () => {
    if (anyLoggedClassCollapsed) {
      setCollapsedClassIds({});
    } else {
      const next = {};
      loggedClassReports.forEach((r) => {
        next[r.classInfo.id] = true;
      });
      setCollapsedClassIds(next);
    }
  };

  const toggleClassCollapse = (targetClassId) => {
    if (rosterFilter !== "all") return;
    setCollapsedClassIds((prev) => ({
      ...prev,
      [targetClassId]: !prev[targetClassId]
    }));
  };

  const handleToggleAtRiskFilter = () => {
    setRosterFilter((prev) => {
      const next = prev === "atRisk" ? "all" : "atRisk";
      if (next === "atRisk") {
        setCollapsedClassIds((prevCollapsed) => {
          const updated = { ...prevCollapsed };
          multiClassReports.forEach((r) => {
            if (r.stats.atRiskCount > 0) {
              updated[r.classInfo.id] = false;
            }
          });
          return updated;
        });
        setTimeout(() => {
          rosterSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
      }
      return next;
    });
  };

  const handleJumpToClass = (targetClassId) => {
    const targetReport = multiClassReports.find((r) => r.classInfo.id === targetClassId);
    if (
      rosterFilter !== "all" &&
      targetReport &&
      targetReport.students.filter(matchesRosterFilter).length === 0
    ) {
      setRosterFilter("all");
    }

    setCollapsedClassIds((prev) => ({
      ...prev,
      [targetClassId]: false
    }));

    setHighlightedClassId(targetClassId);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedClassId(null);
    }, 1800);

    setTimeout(() => {
      classCardRefs.current[targetClassId]?.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }, 60);
  };

  // Export CSV Action (always full unfiltered dataset)
  const handleExportCSV = () => {
    if (selectedClassId === "ALL") {
      const classesWithStudents = multiClassReports.filter((r) => r.students.length > 0);
      if (classesWithStudents.length === 0) return;

      const headers = [
        "Class",
        "Student ID",
        "Name",
        "Present",
        "Tardy (Late)",
        "Excused",
        "Absent",
        "Instruction Lost (mins)",
        "Attendance Rate %",
        "Status",
        "Community Center"
      ];

      const rows = [];
      classesWithStudents.forEach((report) => {
        report.students.forEach((s) => {
          rows.push([
            `"${report.classInfo.name}"`,
            s.studentCode || s.id,
            `"${formatStudentName(s.studentObj)}"`,
            s.present,
            s.late,
            s.excused,
            s.absent,
            s.minutesLate,
            `${s.rate}%`,
            s.status,
            `"${s.studentObj.communityName || s.studentObj.communityCenter || ""}"`
          ]);
        });
      });

      const csvContent =
        "data:text/csv;charset=utf-8," +
        [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute(
        "download",
        `Attendance_Report_All_Classes_${selectedYear}_${selectedMonth}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      if (!activeClass) return;

      const headers = [
        "Student ID",
        "Name",
        "Present",
        "Tardy (Late)",
        "Excused",
        "Absent",
        "Instruction Lost (mins)",
        "Attendance Rate %",
        "Status",
        "Community Center"
      ];

      const rows = reportData.map((s) => [
        s.studentCode || s.id,
        `"${formatStudentName(s.studentObj)}"`,
        s.present,
        s.late,
        s.excused,
        s.absent,
        s.minutesLate,
        `${s.rate}%`,
        s.status,
        `"${s.studentObj.communityName || s.studentObj.communityCenter || ""}"`
      ]);

      const csvContent =
        "data:text/csv;charset=utf-8," +
        [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute(
        "download",
        `Attendance_Report_${activeClass.name.replace(/\s+/g, "_")}_${selectedYear}_${selectedMonth}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const selectedMonthName =
    MONTHS.find((m) => m.val === selectedMonth)?.name || selectedMonth;

  const hasAnyData =
    selectedClassId === "ALL"
      ? multiClassReports.some((r) => r.students.length > 0)
      : reportData.length > 0;

  const sortedSingleClassDistribution = useMemo(() => {
    if (selectedClassId === "ALL") return [];
    return [...reportData]
      .sort((a, b) => {
        if (a.rate !== b.rate) return a.rate - b.rate;
        if (b.absent !== a.absent) return b.absent - a.absent;
        return b.late - a.late;
      })
      .slice(0, 6);
  }, [selectedClassId, reportData]);

  return (
    <div className="space-y-7 animate-fade-in print:p-0 print:space-y-4">
      {/* Printable Institutional Header (Visible only on print preview / paper) */}
      <div className="hidden print:block mb-6 text-center border-b border-slate-300 pb-4">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Washington School International (Online)
        </h1>
        <h2 className="text-base font-semibold text-slate-700 mt-1">
          Monthly Attendance Report —{" "}
          {selectedClassId === "ALL" ? "All Assigned Classes" : activeClass?.name}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Instructor: {user?.name || "Teacher"} &bull; Period: {selectedMonthName}{" "}
          {selectedYear}
        </p>
      </div>

      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white font-heading transition-colors">
            Monthly Attendance Reports
          </h1>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 transition-colors">
            Monthly class attendance summary, exception review, CSV export, and printable reports.
          </p>
        </div>

        {/* Action Panel */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadBaseReportData(true)}
            disabled={isRefreshing || isDataLoading}
            className="inline-flex items-center space-x-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={!hasAnyData || isDataLoading}
            className="inline-flex items-center space-x-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all disabled:opacity-50 cursor-pointer"
          >
            <ArrowDownToLine className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!hasAnyData || isDataLoading}
            className="inline-flex items-center space-x-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 dark:bg-brand-600 dark:hover:bg-brand-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all disabled:opacity-50 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Filter Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-end print:hidden transition-colors">
        {/* Class Selector */}
        <div className="flex-1 min-w-[220px]">
          <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading transition-colors">
            Select Class
          </label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full text-sm font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 outline-none focus:border-brand-500 transition-colors cursor-pointer"
          >
            <option value="ALL">All Assigned Classes ({classList.length})</option>
            {classList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Unified ‹ [Month] [Year] › Period Switcher */}
        <div className="flex flex-col">
          <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 font-heading transition-colors">
            Report Period
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label="Previous month"
                title="Previous Month"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="flex items-center px-1.5 gap-1">
                <select
                  aria-label="Select month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-sm font-bold text-slate-800 dark:text-slate-100 px-1.5 py-1 rounded-lg outline-none focus:bg-white dark:focus:bg-slate-800 cursor-pointer"
                >
                  {MONTHS.map((m) => (
                    <option
                      key={m.val}
                      value={m.val}
                      className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      {m.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-transparent text-sm font-bold text-slate-800 dark:text-slate-100 px-1.5 py-1 rounded-lg outline-none focus:bg-white dark:focus:bg-slate-800 cursor-pointer"
                >
                  {yearOptions.map((y) => (
                    <option
                      key={y}
                      value={y}
                      className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => stepMonth(1)}
                disabled={isCurrentOrFutureMonth}
                aria-label="Next month"
                title={isCurrentOrFutureMonth ? "Current month reached" : "Next Month"}
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer disabled:opacity-35 disabled:pointer-events-none"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={resetToCurrentMonth}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-colors cursor-pointer"
              >
                This Month
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Stats Summary Cards */}
      {activeClass && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 print:grid-cols-4 print:gap-3 print:mb-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center space-x-4 transition-colors print:bg-white print:border-slate-300 print:shadow-none print:p-3">
            <div className="p-3 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-xl transition-colors print:bg-slate-100 print:text-slate-700">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors print:text-slate-500">
                {selectedClassId === "ALL" ? "Overall Attendance" : "Class Attendance"}
              </span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5 transition-colors print:text-slate-900">
                {classStats.avgRate}%
              </h4>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center space-x-4 transition-colors print:bg-white print:border-slate-300 print:shadow-none print:p-3">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl transition-colors print:bg-slate-100 print:text-slate-700">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors print:text-slate-500">
                Perfect Attendance
              </span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5 transition-colors print:text-slate-900">
                {classStats.totalStudentsCount > 0
                  ? `${classStats.perfectCount} / ${classStats.totalStudentsCount} Students`
                  : "0 Students"}
              </h4>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleAtRiskFilter}
            aria-pressed={rosterFilter === "atRisk"}
            className={`text-left w-full rounded-2xl p-5 shadow-sm flex items-center space-x-4 transition-all cursor-pointer print:cursor-default print:bg-white print:border print:border-slate-300 print:shadow-none print:ring-0 print:p-3 ${
              rosterFilter === "atRisk"
                ? "bg-red-50/40 dark:bg-red-950/20 border border-red-300 dark:border-red-700 ring-2 ring-red-500"
                : "bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 hover:border-red-300 dark:hover:border-red-700 hover:shadow-md"
            }`}
          >
            <div className="p-3 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 rounded-xl transition-colors print:bg-slate-100 print:text-slate-700 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors print:text-slate-500 block">
                At-Risk Students
              </span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5 transition-colors print:text-slate-900">
                {classStats.atRiskCount} Flagged
              </h4>
              {(rosterFilter === "atRisk" || classStats.atRiskCount > 0) && (
                <span className="block text-[10px] font-semibold text-red-600 dark:text-red-400 mt-0.5 print:hidden">
                  {rosterFilter === "atRisk" ? "Filtering • Click to clear" : "Click to filter"}
                </span>
              )}
            </div>
          </button>

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center space-x-4 transition-colors print:bg-white print:border-slate-300 print:shadow-none print:p-3">
            <div className="p-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl transition-colors print:bg-slate-100 print:text-slate-700">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors print:text-slate-500">
                {selectedClassId === "ALL" ? "Total Sessions Logged" : "Total Days Logged"}
              </span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5 transition-colors print:text-slate-900">
                {classStats.totalLogsCount} {selectedClassId === "ALL" ? "Sessions" : "Days"}
              </h4>
            </div>
          </div>
        </div>
      )}

      {/* Main Report Table & Chart */}
      {activeClass && (
        <div className="grid grid-cols-1 gap-6">
          {isDataLoading ? (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500 text-xs transition-colors">
              Loading report...
            </div>
          ) : hasAnyData ? (
            <>
              {/* Visual Trend chart (Screen only) */}
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-6 shadow-sm print:hidden transition-colors">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading transition-colors">
                      {selectedClassId === "ALL"
                        ? "Class Attendance Comparison"
                        : "Attendance Distribution Chart"}
                    </h3>
                    {selectedClassId === "ALL" && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Click any class bar to jump straight to its roster breakdown.
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded px-2 py-0.5 transition-colors shrink-0">
                    {selectedMonthName} {selectedYear}
                  </span>
                </div>

                {selectedClassId === "ALL" ? (
                  <div className="flex flex-col space-y-1">
                    {multiClassReports.map((report) => {
                      const hasLogs = report.stats.totalLogsCount > 0;
                      const barColor = !hasLogs
                        ? "bg-slate-300 dark:bg-slate-700"
                        : report.stats.avgRate < 85
                        ? "bg-red-500"
                        : report.stats.atRiskCount > 0 || report.stats.avgRate < 100
                        ? "bg-amber-500"
                        : "bg-emerald-500";

                      return (
                        <button
                          key={report.classInfo.id}
                          type="button"
                          onClick={() => handleJumpToClass(report.classInfo.id)}
                          title={`Jump to ${report.classInfo.name}`}
                          className="w-full flex items-center space-x-3 sm:space-x-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl px-2.5 py-2 -mx-2.5 transition-colors cursor-pointer text-left group"
                        >
                          <span
                            title={report.classInfo.name}
                            className="text-xs font-semibold text-slate-600 dark:text-slate-300 group-hover:text-brand-600 dark:group-hover:text-brand-400 w-44 sm:w-64 md:w-72 shrink-0 truncate transition-colors"
                          >
                            {report.classInfo.name}
                          </span>
                          <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded-full h-3 overflow-hidden transition-colors">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                              style={{ width: `${hasLogs ? report.stats.avgRate : 0}%` }}
                            />
                          </div>
                          <div className="w-32 sm:w-36 shrink-0 flex items-center justify-end gap-2">
                            {report.stats.atRiskCount > 0 ? (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/60">
                                {report.stats.atRiskCount} flagged
                              </span>
                            ) : report.stats.exceptionCount > 0 && hasLogs ? (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/50">
                                {report.stats.exceptionCount} exc.
                              </span>
                            ) : null}
                            <span
                              className={`text-xs font-bold w-12 text-right transition-colors ${
                                !hasLogs
                                  ? "text-slate-400 dark:text-slate-500 font-medium"
                                  : report.stats.avgRate < 85
                                  ? "text-red-600 dark:text-red-400"
                                  : report.stats.avgRate < 100
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-slate-700 dark:text-slate-200"
                              }`}
                            >
                              {hasLogs ? `${report.stats.avgRate}%` : "No logs"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col space-y-4">
                    {sortedSingleClassDistribution.map((student) => (
                      <div key={student.id} className="flex items-center space-x-4">
                        <span
                          title={formatStudentName(student.studentObj)}
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 w-44 sm:w-52 shrink-0 truncate transition-colors"
                        >
                          {formatStudentName(student.studentObj)}
                        </span>
                        <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded-full h-3 overflow-hidden transition-colors">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              student.rate >= 90
                                ? "bg-emerald-500"
                                : student.rate >= 85
                                ? "bg-brand-500"
                                : "bg-red-500"
                            }`}
                            style={{ width: `${student.rate}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 w-10 text-right transition-colors">
                          {student.rate}%
                        </span>
                      </div>
                    ))}
                    {reportData.length > 6 && (
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium text-center pt-2 transition-colors">
                        Showing lowest 6 attendance rates first. Export CSV for full class details.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Roster Breakdown Section Toolbar */}
              <div
                ref={rosterSectionRef}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 scroll-mt-24 print:hidden"
              >
                <div className="flex items-center space-x-2">
                  <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading">
                    Roster Breakdown
                  </h3>
                  {rosterFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setRosterFilter("all")}
                      className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer transition-colors"
                    >
                      <X className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {/* 3-State Segmented Filter Pill */}
                  <div
                    role="group"
                    aria-label="Filter roster students"
                    className="inline-flex items-center bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200/70 dark:border-slate-700/70"
                  >
                    <button
                      type="button"
                      onClick={() => setRosterFilter("all")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        rosterFilter === "all"
                          ? "bg-brand-600 text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      All Students ({totalRowCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRosterFilter("exceptions")}
                      className={`inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        rosterFilter === "exceptions"
                          ? "bg-brand-600 text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      <Filter className="h-3 w-3" />
                      <span>Exceptions ({totalExceptionRowCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRosterFilter("atRisk")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        rosterFilter === "atRisk"
                          ? "bg-red-600 text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400"
                      }`}
                    >
                      At-Risk Only ({totalAtRiskRowCount})
                    </button>
                  </div>

                  {/* Expand All / Collapse All */}
                  {selectedClassId === "ALL" &&
                    loggedClassReports.length > 1 &&
                    rosterFilter === "all" && (
                      <button
                        type="button"
                        onClick={handleToggleAllClasses}
                        className="inline-flex items-center space-x-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <ChevronsUpDown className="h-3.5 w-3.5" />
                        <span>{anyLoggedClassCollapsed ? "Expand All" : "Collapse All"}</span>
                      </button>
                    )}
                </div>
              </div>

              {/* Empty Filter Banner (Screen only) */}
              {rosterFilter !== "all" && matchingTotalCount === 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 print:hidden">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No students match the{" "}
                    <span className="font-bold">
                      {rosterFilter === "atRisk" ? "At-Risk Only" : "Exceptions"}
                    </span>{" "}
                    filter for {selectedMonthName} {selectedYear}.
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    All logged students in this selection have spotless attendance.
                  </p>
                  <button
                    type="button"
                    onClick={() => setRosterFilter("all")}
                    className="inline-flex items-center px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Show All Students
                  </button>
                </div>
              )}

              {/* Stacked Roster Tables */}
              <div className="space-y-5">
                {multiClassReports.map((report) => {
                  const hasLogs = report.stats.totalLogsCount > 0 && report.students.length > 0;

                  // In "ALL" mode, if a class has 0 logs, render compact on-screen notification and hide in print:
                  if (!hasLogs) {
                    if (selectedClassId === "ALL") {
                      return (
                        <div
                          key={report.classInfo.id}
                          ref={(el) => {
                            classCardRefs.current[report.classInfo.id] = el;
                          }}
                          className={`scroll-mt-24 bg-white dark:bg-slate-900 border rounded-2xl p-4 shadow-sm print:hidden transition-all ${
                            rosterFilter !== "all" ? "hidden" : ""
                          } ${
                            highlightedClassId === report.classInfo.id
                              ? "ring-2 ring-brand-500 border-brand-300 dark:border-brand-600"
                              : "border-slate-100 dark:border-slate-800"
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center space-x-2.5">
                              <FileSpreadsheet className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                              <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 font-heading">
                                {report.classInfo.name}
                              </h3>
                            </div>
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              No attendance sessions recorded for {selectedMonthName} {selectedYear}
                            </span>
                          </div>
                        </div>
                      );
                    } else {
                      // Single class selected with no logs
                      return (
                        <div
                          key={report.classInfo.id}
                          className="py-16 text-center text-slate-400 dark:text-slate-500 text-sm flex flex-col items-center justify-center space-y-2 transition-colors"
                        >
                          <FileSpreadsheet className="h-8 w-8 text-slate-300 dark:text-slate-600 transition-colors" />
                          <span>
                            No attendance logs found for this class in {selectedMonthName}{" "}
                            {selectedYear}.
                          </span>
                          <span className="text-xs text-slate-400 dark:text-slate-500 transition-colors">
                            Please take attendance first for dates in this month.
                          </span>
                        </div>
                      );
                    }
                  }

                  const matchingStudentsCount = report.students.filter(matchesRosterFilter).length;
                  const hideCardOnScreen = rosterFilter !== "all" && matchingStudentsCount === 0;
                  const isExpanded =
                    rosterFilter !== "all" || !collapsedClassIds[report.classInfo.id];
                  const isHighlighted = highlightedClassId === report.classInfo.id;

                  // Active class with logs and students
                  return (
                    <div
                      key={report.classInfo.id}
                      ref={(el) => {
                        classCardRefs.current[report.classInfo.id] = el;
                      }}
                      className={`scroll-mt-24 bg-white dark:bg-slate-900 border rounded-2xl shadow-sm overflow-hidden transition-all print:break-inside-avoid print:mb-6 print:border print:border-slate-300 print:shadow-none print:rounded-lg print:bg-white ${
                        hideCardOnScreen ? "hidden print:block" : ""
                      } ${
                        isHighlighted
                          ? "ring-2 ring-brand-500 border-brand-300 dark:border-brand-600"
                          : "border-slate-100 dark:border-slate-800"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleClassCollapse(report.classInfo.id)}
                        aria-expanded={isExpanded}
                        className={`w-full text-left px-6 py-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/50 print:bg-slate-100 transition-colors ${
                          isExpanded
                            ? "border-b border-slate-100 dark:border-slate-800 print:border-slate-300"
                            : "print:border-b print:border-slate-300"
                        } ${rosterFilter === "all" ? "cursor-pointer hover:bg-slate-100/60 dark:hover:bg-slate-800/80" : "cursor-default"}`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <span className="text-slate-400 dark:text-slate-500 print:hidden">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </span>
                          <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading print:text-slate-900 transition-colors">
                            {report.classInfo.name}
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-800 print:border-slate-300 print:text-slate-700">
                            {report.classInfo.section}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {report.stats.atRiskCount > 0 ? (
                            <span className="text-[11px] font-bold bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/60 rounded-lg px-2.5 py-1 print:border-slate-400 print:text-slate-800">
                              {report.stats.atRiskCount} Flagged
                            </span>
                          ) : report.stats.exceptionCount > 0 ? (
                            <span className="text-[11px] font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1 print:border-slate-400 print:text-slate-800">
                              {report.stats.exceptionCount}{" "}
                              {report.stats.exceptionCount === 1 ? "Exception" : "Exceptions"}
                            </span>
                          ) : null}

                          <span className="text-[11px] font-semibold bg-slate-100/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-lg px-2.5 py-1 print:hidden">
                            {report.students.length}{" "}
                            {report.students.length === 1 ? "Student" : "Students"}
                          </span>

                          <span className="text-[11px] font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 print:border-slate-400 print:text-slate-800 transition-colors">
                            Attendance:{" "}
                            <span
                              className={`font-black ${
                                report.stats.avgRate < 85
                                  ? "text-red-600 dark:text-red-400"
                                  : report.stats.avgRate < 100
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {report.stats.avgRate}%
                            </span>
                          </span>

                          <span className="text-[11px] font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 print:border-slate-400 print:text-slate-800 transition-colors">
                            Logged: {report.stats.totalLogsCount} Days
                          </span>
                        </div>
                      </button>

                      <div
                        className={`${isExpanded ? "block" : "hidden print:block"} overflow-x-auto font-sans`}
                      >
                        <table className="w-full border-collapse text-left print:text-xs">
                          <thead>
                            <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider print:bg-slate-50 print:text-slate-600 print:border-slate-300 transition-colors">
                              <th className="px-6 py-3">Student Name</th>
                              <th className="px-6 py-3 text-center">Present</th>
                              <th className="px-6 py-3 text-center">Tardy (Late)</th>
                              <th className="px-6 py-3 text-center">Excused</th>
                              <th className="px-6 py-3 text-center">Absent</th>
                              <th className="px-6 py-3 text-center">Instruction Lost</th>
                              <th className="px-6 py-3 text-center">Rate</th>
                              <th className="px-6 py-3 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 print:divide-slate-200 print:text-slate-800 transition-colors">
                            {report.students.map((student) => {
                              const isRowVisibleOnScreen = matchesRosterFilter(student);
                              const rawCenter =
                                student.studentObj.communityName ||
                                student.studentObj.communityCenter;
                              const formattedCenter = formatCommunityCenter(rawCenter);

                              return (
                                <tr
                                  key={student.id}
                                  className={`${
                                    isRowVisibleOnScreen ? "" : "hidden print:table-row"
                                  } hover:bg-slate-50/40 dark:hover:bg-slate-800/50 print:hover:bg-transparent transition-all`}
                                >
                                  <td className="px-6 py-3.5 text-slate-800 text-left">
                                    <div className="flex flex-col">
                                      <span className="font-bold text-slate-800 dark:text-slate-200 print:text-slate-900 transition-colors">
                                        {formatStudentName(student.studentObj)}
                                      </span>
                                      {formattedCenter && (
                                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium inline-flex items-center space-x-1 mt-0.5 transition-colors">
                                          <Building2 className="h-2.5 w-2.5 shrink-0" />
                                          <span>{formattedCenter}</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-6 py-3.5 text-center transition-colors">
                                    {student.present > 0 ? (
                                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                        {student.present}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-600 font-normal">
                                        –
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-6 py-3.5 text-center transition-colors">
                                    {student.late > 0 ? (
                                      <span className="text-amber-600 dark:text-amber-400 font-bold">
                                        {student.late}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-600 font-normal">
                                        –
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-6 py-3.5 text-center transition-colors">
                                    {student.excused > 0 ? (
                                      <span className="text-blue-600 dark:text-blue-400 font-bold">
                                        {student.excused}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-600 font-normal">
                                        –
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-6 py-3.5 text-center transition-colors">
                                    {student.absent > 0 ? (
                                      <span className="text-red-600 dark:text-red-400 font-bold">
                                        {student.absent}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-600 font-normal">
                                        –
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-6 py-3.5 text-center">
                                    {student.minutesLate > 0 ? (
                                      <span className="inline-flex items-center space-x-1 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border border-amber-100 dark:border-amber-800/50 px-2 py-0.5 rounded font-bold text-[10px] transition-colors">
                                        <Clock className="h-3 w-3" />
                                        <span>{student.minutesLate} mins</span>
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-600 font-normal transition-colors">
                                        —
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    className={`px-6 py-3.5 text-center font-bold print:text-slate-900 transition-colors ${
                                      student.rate < 85
                                        ? "text-red-600 dark:text-red-400"
                                        : student.rate < 100
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-slate-900 dark:text-slate-100"
                                    }`}
                                  >
                                    {student.rate}%
                                  </td>
                                  <td className="px-6 py-3.5 text-right">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                                        student.status === "Excellent"
                                          ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 print:bg-emerald-100 print:text-emerald-800"
                                          : student.status === "Good"
                                          ? "bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 print:bg-blue-100 print:text-blue-800"
                                          : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-100 dark:border-red-800/50 print:bg-red-100 print:text-red-800"
                                      }`}
                                    >
                                      {student.status}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500 text-sm flex flex-col items-center justify-center space-y-2 transition-colors">
              <FileSpreadsheet className="h-8 w-8 text-slate-300 dark:text-slate-600 transition-colors" />
              <span>
                {selectedClassId === "ALL"
                  ? `No attendance logs found for any assigned classes in ${selectedMonthName} ${selectedYear}.`
                  : `No attendance logs found for this class in ${selectedMonthName} ${selectedYear}.`}
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500 transition-colors">
                Please take attendance first for dates in this month.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
