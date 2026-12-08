/**
 * Pure utilities for Assignments & Tasks Studio, Quiz Builder blocks, and unified row grouping.
 * Zero Firebase imports so unit tests can import directly in Node ESM.
 */

import {
  DEFAULT_ACADEMIC_CALENDAR,
  doesTermMatchFilter,
  normalizeTermLabel
} from "./academicCalendar.js";
import { formatDisplayName } from "./helpers.js";

export const NON_GRADED_BLOCK_TYPES = ["section", "info", "image"];

export function isNonGradedBlock(item) {
  return Boolean(item && NON_GRADED_BLOCK_TYPES.includes(item.type));
}

export function getGradedQuestions(questions = []) {
  return (Array.isArray(questions) ? questions : []).filter(
    (q) => q && !isNonGradedBlock(q)
  );
}

export function calculateTaskQuizPoints(questions = []) {
  return getGradedQuestions(questions).reduce(
    (sum, q) => sum + (Number(q.points) || 0),
    0
  );
}

export const IMAGE_BLOCK_SIZE_OPTIONS = [
  { value: "compact", label: "Compact" },
  { value: "medium", label: "Medium" },
  { value: "full", label: "Full" }
];

export function getImageBlockSizeClasses(size = "medium") {
  if (size === "compact") {
    return {
      containerClass: "max-w-sm mx-auto",
      imgClass: "max-h-52 w-auto object-contain"
    };
  }
  if (size === "full") {
    return {
      containerClass: "w-full",
      imgClass: "max-h-[40rem] w-full object-contain"
    };
  }
  return {
    containerClass: "max-w-2xl mx-auto",
    imgClass: "max-h-96 w-auto object-contain"
  };
}

export function formatTaskModeLabel(mode) {
  if (mode === "external") return "External Link";
  if (mode === "manual") return "Manual Score";
  return "In-App Quiz";
}

function resolveTaskRowMetrics({
  id,
  title,
  category,
  mode,
  termLabel,
  dueDate,
  createdAt,
  maxScore,
  task,
  submissions,
  enrolledCount,
  isArchivedLegacy
}) {
  const sortedSubs = [...(submissions || [])].sort((a, b) =>
    formatDisplayName(a?.studentName || "Student").localeCompare(
      formatDisplayName(b?.studentName || "Student")
    )
  );
  const gradedSubmissions = sortedSubs.filter((s) => s.status === "graded");
  const pendingSubmissions = sortedSubs.filter((s) => s.status !== "graded");
  const gradedCount = gradedSubmissions.length;
  const pendingCount = pendingSubmissions.length;
  const totalStudents = Math.max(0, Number(enrolledCount) || 0);
  const progressPercent =
    totalStudents > 0
      ? Math.min(100, Math.round((gradedCount / totalStudents) * 100))
      : gradedCount > 0
      ? 100
      : 0;
  const isFullyGraded = totalStudents > 0 && gradedCount >= totalStudents;
  const needsGrading =
    pendingCount > 0 ||
    (!isArchivedLegacy && totalStudents > 0 && gradedCount < totalStudents);

  return {
    id,
    title,
    category: category || "Written Task",
    mode: mode || "inApp",
    termLabel,
    dueDate: dueDate || "",
    createdAt: createdAt || "",
    maxScore: Number(maxScore) || 50,
    task: task || null,
    isArchivedLegacy: Boolean(isArchivedLegacy),
    submissions: sortedSubs,
    gradedSubmissions,
    pendingSubmissions,
    gradedCount,
    pendingCount,
    enrolledCount: totalStudents,
    progressPercent,
    isFullyGraded,
    needsGrading
  };
}

/**
 * Unify active tasks and orphan/legacy graded submissions into one deduplicated,
 * term-scoped list for the Assignments tab, with category filter counts.
 */
export function buildUnifiedAssignmentRows({
  tasks = [],
  submissions = [],
  termFilter = "ALL",
  categoryFilter = "all",
  enrolledCount = 0,
  academicCalendar = DEFAULT_ACADEMIC_CALENDAR,
  todayStr = ""
} = {}) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeSubs = Array.isArray(submissions) ? submissions : [];

  const allTasksById = new Map();
  safeTasks.forEach((t) => {
    if (!t) return;
    if (t.firestoreId) allTasksById.set(t.firestoreId, t);
    if (t.id) allTasksById.set(t.id, t);
  });

  const activeRows = [];
  safeTasks.forEach((task) => {
    if (!task) return;
    const taskDocId = task.firestoreId || task.id;
    const taskTermLabel = normalizeTermLabel(
      task.term || task.quarter,
      task.dueDate || task.createdAt || todayStr,
      academicCalendar
    );

    if (
      termFilter !== "ALL" &&
      !doesTermMatchFilter(taskTermLabel, termFilter)
    ) {
      return;
    }

    const matchingSubs = safeSubs.filter(
      (sub) => sub && (sub.taskId === taskDocId || sub.taskId === task.id)
    );

    activeRows.push(
      resolveTaskRowMetrics({
        id: taskDocId,
        title: task.title || "Untitled Task",
        category: task.category || "Written Task",
        mode: task.mode || "inApp",
        termLabel: taskTermLabel,
        dueDate: task.dueDate || "",
        createdAt: task.createdAt || "",
        maxScore: task.totalPoints || task.maxScore || 50,
        task,
        submissions: matchingSubs,
        enrolledCount,
        isArchivedLegacy: false
      })
    );
  });

  // Group orphan submissions whose parent task no longer exists in `tasks`
  const orphanGroups = new Map();
  safeSubs.forEach((sub) => {
    if (!sub) return;
    if (sub.taskId && allTasksById.has(sub.taskId)) return;

    const legacyTerm = normalizeTermLabel(
      sub.term || sub.quarter,
      sub.submittedAt || sub.gradedAt || todayStr,
      academicCalendar
    );

    if (termFilter !== "ALL" && !doesTermMatchFilter(legacyTerm, termFilter)) {
      return;
    }

    const key = sub.taskId || sub.taskTitle || "unknown";
    if (!orphanGroups.has(key)) {
      orphanGroups.set(key, {
        id: key,
        title: sub.taskTitle || "Untitled Task",
        category: sub.category || "Written Task",
        mode: sub.mode || "inApp",
        termLabel: legacyTerm,
        maxScore: Number(sub.maxScore) || 50,
        submissions: []
      });
    }
    orphanGroups.get(key).submissions.push(sub);
  });

  const legacyRows = Array.from(orphanGroups.values()).map((grp) =>
    resolveTaskRowMetrics({
      ...grp,
      dueDate: "",
      createdAt: "",
      task: null,
      enrolledCount,
      isArchivedLegacy: true
    })
  );

  activeRows.sort((a, b) => {
    const dateA = a.dueDate || a.createdAt || "";
    const dateB = b.dueDate || b.createdAt || "";
    if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
    if (dateA !== dateB) return dateB ? 1 : -1;
    return a.title.localeCompare(b.title);
  });

  legacyRows.sort((a, b) => a.title.localeCompare(b.title));

  const allTermRows = [...activeRows, ...legacyRows];

  const counts = {
    all: allTermRows.length,
    written: allTermRows.filter((r) => r.category === "Written Task").length,
    performance: allTermRows.filter((r) => r.category === "Performance Task").length,
    needsGrading: allTermRows.filter((r) => r.needsGrading).length
  };

  const rows = allTermRows.filter((row) => {
    if (categoryFilter === "written") return row.category === "Written Task";
    if (categoryFilter === "performance") return row.category === "Performance Task";
    if (categoryFilter === "needs_grading") return row.needsGrading;
    return true;
  });

  const allGradedSubsForTerm = allTermRows.flatMap((row) => row.gradedSubmissions);

  return {
    rows,
    allTermRows,
    counts,
    allGradedSubsForTerm
  };
}
