import React, { useState, useEffect, useMemo, useCallback } from "react";
import { db } from "../firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { cachedQuery } from "../utils/firestoreCache";
import { toast } from "../context/FeedbackContext";
import { getTodayManilaYmd } from "../utils/academicCalendar";
import {
  MONTH_OPTIONS,
  computeSchoolMonthlyAttendanceSummary,
  buildMonthlyAttendanceCsv
} from "../utils/attendanceReportUtils";
import {
  ArrowLeft,
  ArrowDownToLine,
  Printer,
  RefreshCw,
  Search,
  TrendingUp,
  UserCheck,
  AlertTriangle,
  Clock,
  ChevronRight
} from "lucide-react";

/**
 * Automatic Monthly Attendance Reports view for Admin Console.
 * Pulls live from teachers' daily logged `sessions` scoped strictly to the selected Month & Year.
 */
export default function AdminAttendanceReportsTab({
  teachers = [],
  students = []
}) {
  const todayYmd = getTodayManilaYmd();
  const [defaultYear, defaultMonth] = todayYmd.split("-");

  const [selectedMonth, setSelectedMonth] = useState(defaultMonth || "12");
  const [selectedYear, setSelectedYear] = useState(defaultYear || "2026");
  const [selectedTeacherId, setSelectedTeacherId] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [monthSessions, setMonthSessions] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const yearOptions = useMemo(() => {
    const base = new Set(["2025", "2026", "2027", defaultYear].filter(Boolean));
    return Array.from(base).sort();
  }, [defaultYear]);

  const monthName =
    MONTH_OPTIONS.find((m) => m.val === selectedMonth)?.name || selectedMonth;

  const loadMonthSessions = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const startDate = `${selectedYear}-${selectedMonth}-01`;
        const endDate = `${selectedYear}-${selectedMonth}-31`;
        const cacheKey = `admin_monthly_sessions_${selectedYear}_${selectedMonth}`;

        const rows = await cachedQuery(
          cacheKey,
          async () => {
            const snap = await getDocs(
              query(
                collection(db, "sessions"),
                where("date", ">=", startDate),
                where("date", "<=", endDate)
              )
            );
            return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          },
          { forceRefresh }
        );
        setMonthSessions(rows || []);
      } catch (err) {
        console.error("Error loading admin monthly sessions:", err);
        toast.error("Could not load monthly attendance logs.");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [selectedYear, selectedMonth]
  );

  useEffect(() => {
    loadMonthSessions(false);
  }, [loadMonthSessions]);

  const { teacherReports, schoolStats } = useMemo(
    () =>
      computeSchoolMonthlyAttendanceSummary(
        teachers,
        students,
        monthSessions,
        selectedYear,
        selectedMonth
      ),
    [teachers, students, monthSessions, selectedYear, selectedMonth]
  );

  const activeTeacherReport = useMemo(() => {
    if (selectedTeacherId === "ALL") return null;
    return teacherReports.find((t) => t.teacherId === selectedTeacherId) || null;
  }, [teacherReports, selectedTeacherId]);

  const filteredTeacherReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return teacherReports;
    return teacherReports.filter(
      (t) =>
        t.teacherName.toLowerCase().includes(q) ||
        t.teacherEmail.toLowerCase().includes(q)
    );
  }, [teacherReports, searchQuery]);

  const activeKpis = useMemo(() => {
    if (activeTeacherReport) {
      return {
        avgRate: activeTeacherReport.avgRate,
        perfectCount: activeTeacherReport.perfectCount,
        atRiskCount: activeTeacherReport.atRiskCount,
        totalLogsCount: activeTeacherReport.totalLogsCount
      };
    }
    return schoolStats;
  }, [activeTeacherReport, schoolStats]);

  const handleExportCsv = () => {
    const csv = buildMonthlyAttendanceCsv({
      teacherReports,
      selectedTeacherId
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = activeTeacherReport
      ? activeTeacherReport.teacherName.replace(/\s+/g, "_")
      : "All_Teachers";
    link.href = url;
    link.download = `Monthly_Attendance_${safeName}_${selectedYear}_${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-fade-in print:space-y-4">
      {/* Formal Print Header */}
      <div className="hidden print:block text-center border-b border-slate-300 pb-4">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Washington School International (Online)
        </h1>
        <h2 className="text-base font-semibold text-slate-700 mt-1">
          Monthly Attendance Report —{" "}
          {activeTeacherReport ? activeTeacherReport.teacherName : "All Teachers"}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Period: {monthName} {selectedYear}
        </p>
      </div>

      {/* Header Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            {activeTeacherReport && (
              <button
                type="button"
                onClick={() => setSelectedTeacherId("ALL")}
                className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Teachers</span>
              </button>
            )}
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-heading">
                {activeTeacherReport
                  ? `${activeTeacherReport.teacherName} — Monthly Attendance`
                  : "Monthly Attendance Reports"}
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                Live attendance from teachers&apos; daily logs for {monthName} {selectedYear}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadMonthSessions(true)}
              disabled={isRefreshing || isLoading}
              className="inline-flex items-center space-x-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={isLoading || teacherReports.length === 0}
              className="inline-flex items-center space-x-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={isLoading || teacherReports.length === 0}
              className="inline-flex items-center space-x-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Report</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Teacher
            </label>
            <select
              value={selectedTeacherId}
              onChange={(e) => setSelectedTeacherId(e.target.value)}
              className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              <option value="ALL">All Teachers ({teacherReports.length})</option>
              {teacherReports.map((t) => (
                <option key={t.teacherId} value={t.teacherId}>
                  {t.teacherName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Month
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.val} value={m.val}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Year
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {selectedTeacherId === "ALL" && (
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Search Teacher
              </label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by teacher name..."
                  className="w-full pl-8 pr-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 print:hidden">
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Overall Attendance
            </div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5 font-heading">
              {activeKpis.avgRate !== null ? `${activeKpis.avgRate}%` : "—"}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Perfect Attendance
            </div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 font-heading">
              {activeKpis.perfectCount}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Flagged (&lt; 85%)
            </div>
            <div className="text-xl font-black text-rose-600 dark:text-rose-400 mt-0.5 font-heading">
              {activeKpis.atRiskCount}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Sessions Logged
            </div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5 font-heading">
              {activeKpis.totalLogsCount}
            </div>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl">
          Loading monthly attendance...
        </div>
      ) : selectedTeacherId === "ALL" ? (
        /* ALL TEACHERS OVERVIEW TABLE */
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading">
              Teachers Summary ({monthName} {selectedYear})
            </h3>
            <span className="text-xs font-semibold text-slate-400">
              {schoolStats.activeTeachersCount} of {schoolStats.totalTeachersCount} teachers with logs
            </span>
          </div>

          {filteredTeacherReports.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <th className="px-6 py-3">Teacher</th>
                    <th className="px-4 py-3 text-center">Classes Logged</th>
                    <th className="px-4 py-3 text-center">Sessions</th>
                    <th className="px-4 py-3">Attendance Rate</th>
                    <th className="px-4 py-3 text-center">Flagged</th>
                    <th className="px-6 py-3 text-right print:hidden">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTeacherReports.map((tr) => (
                    <tr
                      key={tr.teacherId}
                      onClick={() => setSelectedTeacherId(tr.teacherId)}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="px-6 py-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {tr.teacherName}
                        </div>
                        {tr.teacherEmail && (
                          <div className="text-[11px] text-slate-400">{tr.teacherEmail}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold text-slate-700 dark:text-slate-300">
                        {tr.activeClassesCount} / {tr.classCount}
                      </td>
                      <td className="px-4 py-3.5 text-center font-bold text-slate-800 dark:text-slate-200">
                        {tr.totalLogsCount}
                      </td>
                      <td className="px-4 py-3.5">
                        {tr.avgRate !== null ? (
                          <div className="flex items-center space-x-2 max-w-[160px]">
                            <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  tr.avgRate >= 90
                                    ? "bg-emerald-500"
                                    : tr.avgRate >= 80
                                    ? "bg-brand-500"
                                    : "bg-rose-500"
                                }`}
                                style={{ width: `${tr.avgRate}%` }}
                              />
                            </div>
                            <span className="font-bold text-slate-800 dark:text-slate-200 w-9 text-right">
                              {tr.avgRate}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">No logs yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        {tr.atRiskCount > 0 ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                            {tr.atRiskCount} Flagged
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right print:hidden">
                        <span className="inline-flex items-center space-x-1 text-brand-600 dark:text-brand-400 font-bold">
                          <span>View</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              No teachers match your search.
            </div>
          )}
        </div>
      ) : activeTeacherReport ? (
        /* SINGLE TEACHER DRILL-DOWN REPORT */
        <div className="space-y-6">
          {/* Class Comparison Bars */}
          {activeTeacherReport.classReports.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4 print:hidden">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading">
                  Class Attendance Comparison
                </h3>
                <span className="text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-lg px-2.5 py-0.5">
                  {monthName} {selectedYear}
                </span>
              </div>

              <div className="space-y-3">
                {activeTeacherReport.classReports.map((rep) => {
                  const pct = rep.stats.totalLogsCount > 0 ? rep.stats.avgRate ?? 0 : 0;
                  return (
                    <div key={rep.classInfo.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-700 dark:text-slate-200 truncate max-w-[260px]">
                          {rep.classInfo.name}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 font-bold">
                          {rep.stats.totalLogsCount > 0
                            ? `${pct}% (${rep.stats.totalLogsCount} session${rep.stats.totalLogsCount === 1 ? "" : "s"})`
                            : "No logs"}
                        </span>
                      </div>
                      <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            rep.stats.totalLogsCount === 0
                              ? "bg-slate-200 dark:bg-slate-700"
                              : pct >= 90
                              ? "bg-emerald-500"
                              : pct >= 80
                              ? "bg-brand-500"
                              : "bg-rose-500"
                          }`}
                          style={{ width: `${rep.stats.totalLogsCount > 0 ? pct : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Stacked Per-Class Student Tables */}
          {activeTeacherReport.classReports.map((rep) => {
            const hasLogs = rep.stats.totalLogsCount > 0;
            return (
              <div
                key={rep.classInfo.id}
                className={`bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden print:break-inside-avoid print:mb-5 print:border-slate-300 print:shadow-none ${
                  !hasLogs ? "print:hidden" : ""
                }`}
              >
                <div className="px-6 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-heading">
                      {rep.classInfo.name}
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {rep.stats.totalLogsCount} Sessions
                    </span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300">
                      Rate: {rep.stats.avgRate !== null ? `${rep.stats.avgRate}%` : "No logs"}
                    </span>
                    {rep.stats.atRiskCount > 0 && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300">
                        {rep.stats.atRiskCount} Flagged
                      </span>
                    )}
                  </div>
                </div>

                {!hasLogs ? (
                  <div className="px-6 py-5 text-xs text-slate-400 italic">
                    No attendance sessions logged for {rep.classInfo.name} in {monthName} {selectedYear}.
                  </div>
                ) : rep.students.length === 0 ? (
                  <div className="px-6 py-5 text-xs text-slate-400 italic">
                    No students enrolled in this class.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          <th className="px-6 py-2.5">Student</th>
                          <th className="px-3 py-2.5 text-center">Present</th>
                          <th className="px-3 py-2.5 text-center">Late</th>
                          <th className="px-3 py-2.5 text-center">Excused</th>
                          <th className="px-3 py-2.5 text-center">Absent</th>
                          <th className="px-3 py-2.5 text-center">Rate</th>
                          <th className="px-6 py-2.5 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {rep.students.map((st) => (
                          <tr key={st.id}>
                            <td className="px-6 py-2.5">
                              <span className="font-bold text-slate-800 dark:text-slate-100">
                                {st.name}
                              </span>
                              {st.studentCode && (
                                <span className="ml-2 font-mono text-[10px] text-slate-400">
                                  {st.studentCode}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-emerald-600 dark:text-emerald-400">
                              {st.present}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-amber-600 dark:text-amber-400">
                              {st.late}
                              {st.minutesLate > 0 ? ` (${st.minutesLate}m)` : ""}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-blue-600 dark:text-blue-400">
                              {st.excused}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-rose-600 dark:text-rose-400">
                              {st.absent}
                            </td>
                            <td className="px-3 py-2.5 text-center font-bold text-slate-800 dark:text-slate-100">
                              {st.total > 0 ? `${st.rate}%` : "—"}
                            </td>
                            <td className="px-6 py-2.5 text-right">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  st.status === "Excellent"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800"
                                    : st.status === "Good"
                                    ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800"
                                    : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800"
                                }`}
                              >
                                {st.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
