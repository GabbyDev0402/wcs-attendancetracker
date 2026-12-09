import React from "react";
import {
  Users,
  BookOpen,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ArrowRight,
  FileSpreadsheet,
  ShieldAlert,
  UserPlus,
  BarChart3,
  HardDrive,
  Calendar,
  Pencil
} from "lucide-react";
import AdminTooltip from "./AdminTooltip";
import { getActiveTermMetadata } from "../utils/academicCalendar";

export default function AdminOverviewTab({
  stats = { totalTeachers: 0, totalClasses: 0, totalStudents: 0, unassignedStudents: 0 },
  isLoadingOverview = false,
  hasLoadedOverview = false,
  isRecountingStats = false,
  pendingLessonPlansCount = 0,
  pendingVocabCount = 0,
  pendingDiaryCount = 0,
  academicCalendar,
  onNavigateTab,
  onOpenUnassignedModal,
  onOpenAddTeacher,
  onOpenAddStudent,
  onOpenTermCalendar,
  onOpenStorageModal,
  onRecountStats
}) {
  const termMeta = getActiveTermMetadata(academicCalendar);
  const totalPendingCompliance = Number(pendingVocabCount || 0) + Number(pendingDiaryCount || 0);
  const unassignedCount = Number(stats.unassignedStudents || 0);
  const isInitialLoading = isLoadingOverview && !hasLoadedOverview;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Bar: Counter Summary Label & Recount Action */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            School Snapshot
          </h2>
          {isLoadingOverview && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              <RefreshCw className="h-3 w-3 animate-spin" />
              <span>Syncing...</span>
            </span>
          )}
        </div>
        <AdminTooltip label="Recount all teachers, classes, and students" align="right" position="top">
          <button
            type="button"
            onClick={onRecountStats}
            disabled={isRecountingStats || isLoadingOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRecountingStats ? "animate-spin" : ""}`} />
            <span>{isRecountingStats ? "Recounting..." : "Refresh Counts"}</span>
          </button>
        </AdminTooltip>
      </div>

      {/* Section A: 4 Clickable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Teachers Card */}
        <button
          type="button"
          onClick={() => onNavigateTab("teachers")}
          className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-brand-300 dark:hover:border-brand-700 rounded-2xl p-5 shadow-xs hover:shadow-md flex items-center justify-between transition-all text-left cursor-pointer"
        >
          <div className="flex items-center space-x-4">
            <div className="p-3 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 rounded-xl transition-colors">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Teachers
              </span>
              <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                {isInitialLoading ? "—" : stats.totalTeachers}
              </h3>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600 group-hover:text-brand-600 dark:group-hover:text-brand-400 group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>

        {/* Classes Card */}
        <button
          type="button"
          onClick={() => onNavigateTab("teachers")}
          className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-300 dark:hover:border-teal-700 rounded-2xl p-5 shadow-xs hover:shadow-md flex items-center justify-between transition-all text-left cursor-pointer"
        >
          <div className="flex items-center space-x-4">
            <div className="p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 rounded-xl transition-colors">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Classes
              </span>
              <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                {isInitialLoading ? "—" : stats.totalClasses}
              </h3>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600 group-hover:text-teal-600 dark:group-hover:text-teal-400 group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>

        {/* Students Card */}
        <button
          type="button"
          onClick={() => onNavigateTab("students")}
          className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 rounded-2xl p-5 shadow-xs hover:shadow-md flex items-center justify-between transition-all text-left cursor-pointer"
        >
          <div className="flex items-center space-x-4">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 rounded-xl transition-colors">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Students
              </span>
              <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                {isInitialLoading ? "—" : stats.totalStudents}
              </h3>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>

        {/* Unassigned Card (Green Check when 0, Red Alert when > 0) */}
        <div
          className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 shadow-xs flex items-center justify-between transition-colors ${
            unassignedCount > 0
              ? "border-red-200 dark:border-red-900/60"
              : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex items-center space-x-4">
            <div
              className={`p-3 rounded-xl transition-colors ${
                unassignedCount > 0
                  ? "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400"
                  : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {unassignedCount > 0 ? (
                <AlertCircle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Unassigned
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">
                  {isInitialLoading ? "—" : unassignedCount}
                </h3>
                {!isInitialLoading && unassignedCount === 0 && (
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    All assigned
                  </span>
                )}
              </div>
            </div>
          </div>
          {unassignedCount > 0 && (
            <button
              type="button"
              onClick={onOpenUnassignedModal}
              className="text-xs font-bold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/30 hover:bg-red-100 dark:hover:bg-red-900/50 border border-red-200 dark:border-red-800/50 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-xs shrink-0"
            >
              Reassign
            </button>
          )}
        </div>
      </div>

      {/* Section B: Pending Attention Panel + Quick Actions & Active Term */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pending Attention Panel (2 cols) */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 font-heading">
                Pending Attention
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Items currently waiting for review or assignment.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {/* Lesson Plans Awaiting Review */}
            <div className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/40 dark:hover:bg-slate-800/20 transition-colors">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 shrink-0">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                    Lesson Plans Awaiting Review
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Weekly IB lesson plans submitted by teachers
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {isInitialLoading ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    Checking...
                  </span>
                ) : pendingLessonPlansCount > 0 ? (
                  <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-xs font-extrabold">
                    {pendingLessonPlansCount} Pending
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-bold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    All caught up
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateTab("lesson-plans")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-300 dark:hover:border-brand-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
                >
                  <span>Review</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Pending Grading & Compliance */}
            <div className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/40 dark:hover:bg-slate-800/20 transition-colors">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 shrink-0">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                    Pending Grading &amp; Compliance
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {isInitialLoading
                      ? "Checking pending items..."
                      : `${pendingVocabCount} Vocab · ${pendingDiaryCount} Diaries awaiting teacher grading`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {isInitialLoading ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    Checking...
                  </span>
                ) : totalPendingCompliance > 0 ? (
                  <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-xs font-extrabold">
                    {totalPendingCompliance} Pending
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-bold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    All clear
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateTab("compliance")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-300 dark:hover:border-brand-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
                >
                  <span>Inspect</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Unassigned Students Row */}
            <div className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/40 dark:hover:bg-slate-800/20 transition-colors">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`p-2.5 rounded-xl shrink-0 ${
                    unassignedCount > 0
                      ? "bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400"
                      : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {unassignedCount > 0 ? (
                    <AlertCircle className="h-4 w-4" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                    Unassigned Students
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Students without any active classroom enrollment
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {isInitialLoading ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    Checking...
                  </span>
                ) : unassignedCount > 0 ? (
                  <>
                    <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold">
                      {unassignedCount} Unassigned
                    </span>
                    <button
                      type="button"
                      onClick={onOpenUnassignedModal}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      <span>Reassign</span>
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-bold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    0 Unassigned
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Active Term Card & Quick Actions */}
        <div className="space-y-5">
          {/* Active Academic Term Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 shrink-0">
                  <Calendar className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                    Active Academic Term
                  </span>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                    {termMeta.label} • {termMeta.academicYear}
                  </h4>
                  {termMeta.dateRangeLabel && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {termMeta.dateRangeLabel}
                    </p>
                  )}
                </div>
              </div>
              <AdminTooltip label="Edit Academic Term Calendar" align="right" position="top">
                <button
                  type="button"
                  onClick={onOpenTermCalendar}
                  aria-label="Edit Academic Term Calendar"
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-200 dark:hover:border-brand-700 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </AdminTooltip>
            </div>
          </div>

          {/* Quick Actions Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Quick Actions
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onOpenAddTeacher}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/60 dark:hover:bg-brand-900/20 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer text-left"
              >
                <UserPlus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                <span className="truncate">Add Teacher</span>
              </button>
              <button
                type="button"
                onClick={onOpenAddStudent}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/60 dark:hover:bg-emerald-900/20 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer text-left"
              >
                <UserPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Add Student</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab("attendance")}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-teal-300 dark:hover:border-teal-700 hover:bg-teal-50/60 dark:hover:bg-teal-900/20 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer text-left"
              >
                <BarChart3 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span className="truncate">Attendance</span>
              </button>
              <button
                type="button"
                onClick={onOpenStorageModal}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-purple-300 dark:hover:border-purple-700 hover:bg-purple-50/60 dark:hover:bg-purple-900/20 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer text-left"
              >
                <HardDrive className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                <span className="truncate">Storage</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
