import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  getCountFromServer,
  serverTimestamp
} from "firebase/firestore";
import { db } from "../firebase/config";
import { cachedQuery, invalidateCache } from "./firestoreCache";
import { formatDisplayName, formatStudentName } from "./helpers";
import { isAdminStatsEmpty, resolveCountWithFallback } from "./adminOverviewUtils";

export const ADMIN_STATS_CACHE_KEY = "settings_admin_stats";
export const ADMIN_PENDING_COUNTS_CACHE_KEY = "admin_pending_counts";
export const ADMIN_TEACHERS_CACHE_KEY = "admin_teachers_list";
export const ADMIN_STUDENTS_CACHE_KEY = "admin_students_list";
export const ADMIN_ACADEMIC_CACHE_KEY = "admin_academic_data";
export const ADMIN_COMPLIANCE_CACHE_KEY = "admin_compliance_data";

export const ADMIN_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Compute aggregate Admin KPI stats from already-fetched teachers & students arrays.
 */
export function computeAdminStatsFromLists(teachers = [], students = []) {
  const totalTeachers = teachers.length;
  const totalClasses = teachers.reduce(
    (acc, t) => acc + (Array.isArray(t.assignments) ? t.assignments.length : 0),
    0
  );
  const activeStudents = students.filter((u) => u.role === "student");
  const totalStudents = activeStudents.length;
  const unassignedStudents = activeStudents.filter(
    (s) => !Array.isArray(s.enrolledClasses) || s.enrolledClasses.length === 0
  ).length;

  return {
    totalTeachers,
    totalClasses,
    totalStudents,
    unassignedStudents
  };
}

/**
 * Persist Admin KPI counter document to settings/admin_stats and refresh its cache.
 */
export async function saveAdminStats(statsObj, updatedBy = "") {
  const payload = {
    totalTeachers: Number(statsObj?.totalTeachers || 0),
    totalClasses: Number(statsObj?.totalClasses || 0),
    totalStudents: Number(statsObj?.totalStudents || 0),
    unassignedStudents: Number(statsObj?.unassignedStudents || 0)
  };

  try {
    await setDoc(
      doc(db, "settings", "admin_stats"),
      {
        ...payload,
        updatedBy: String(updatedBy || ""),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Could not persist settings/admin_stats:", err);
  }

  invalidateCache(ADMIN_STATS_CACHE_KEY);
  return payload;
}

/**
 * Fetch and cache all active teachers sorted alphabetically by display name.
 */
export async function loadAdminTeachers(forceRefresh = false) {
  return cachedQuery(
    ADMIN_TEACHERS_CACHE_KEY,
    async () => {
      const qTeachers = query(collection(db, "users"), where("role", "==", "teacher"));
      const snapTeachers = await getDocs(qTeachers);
      const list = snapTeachers.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) =>
        (formatDisplayName(a.name) || "").localeCompare(
          formatDisplayName(b.name) || "",
          undefined,
          { sensitivity: "base" }
        )
      );
      return list;
    },
    { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
  );
}

/**
 * Fetch and cache all active students sorted alphabetically by formatted student name.
 */
export async function loadAdminStudents(forceRefresh = false) {
  return cachedQuery(
    ADMIN_STUDENTS_CACHE_KEY,
    async () => {
      const qStudents = query(collection(db, "users"), where("role", "==", "student"));
      const snapStudents = await getDocs(qStudents);
      const list = snapStudents.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => {
        const nameA = (formatStudentName(a) || a.internationalName || a.name || "").trim();
        const nameB = (formatStudentName(b) || b.internationalName || b.name || "").trim();
        return nameA.localeCompare(nameB, undefined, { sensitivity: "base" });
      });
      return list;
    },
    { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
  );
}

/**
 * Recompute KPI stats from teachers & students (fetching if omitted or forceFetch=true)
 * and persist to settings/admin_stats.
 */
export async function recomputeAndSaveAdminStats({
  teachers = null,
  students = null,
  updatedBy = "",
  forceFetch = false
} = {}) {
  const [resolvedTeachers, resolvedStudents] = await Promise.all([
    teachers !== null && !forceFetch ? Promise.resolve(teachers) : loadAdminTeachers(forceFetch),
    students !== null && !forceFetch ? Promise.resolve(students) : loadAdminStudents(forceFetch)
  ]);

  const stats = computeAdminStatsFromLists(resolvedTeachers, resolvedStudents);
  await saveAdminStats(stats, updatedBy);

  return {
    stats,
    teachers: resolvedTeachers,
    students: resolvedStudents
  };
}

/**
 * Fetch and cache pending queue counts (Lesson Plans, Vocabs, Diaries) using server aggregation
 * with automatic getDocs fallbacks so transient aggregation failures never stick at 0.
 */
export async function loadAdminPendingCounts(forceRefresh = false) {
  return cachedQuery(
    ADMIN_PENDING_COUNTS_CACHE_KEY,
    async () => {
      const [lpRes, vocabRes, diaryRes] = await Promise.all([
        resolveCountWithFallback(
          async () => {
            const snap = await getCountFromServer(
              query(collection(db, "lessonPlans"), where("status", "==", "submitted"))
            );
            return snap.data().count;
          },
          [
            async () => {
              const snap = await getDocs(
                query(collection(db, "lessonPlans"), where("status", "==", "submitted"))
              );
              return snap.size;
            }
          ]
        ),
        resolveCountWithFallback(
          async () => {
            const snap = await getCountFromServer(
              query(collection(db, "vocab_submissions"), where("status", "==", "pending"))
            );
            return snap.data().count;
          },
          [
            async () => {
              const snap = await getDocs(
                query(collection(db, "vocab_submissions"), where("status", "==", "pending"))
              );
              return snap.size;
            }
          ]
        ),
        resolveCountWithFallback(
          async () => {
            const snap = await getCountFromServer(
              query(collection(db, "diaries"), where("status", "==", "pending"))
            );
            return snap.data().count;
          },
          [
            async () => {
              const snap = await getDocs(
                query(collection(db, "diaries"), where("status", "==", "pending"))
              );
              return snap.size;
            }
          ]
        )
      ]);

      if (!lpRes.succeeded && !vocabRes.succeeded && !diaryRes.succeeded) {
        throw lpRes.error || vocabRes.error || diaryRes.error || new Error("Failed to load pending queue counts.");
      }

      return {
        pendingLessonPlansCount: lpRes.count,
        pendingVocabCount: vocabRes.count,
        pendingDiaryCount: diaryRes.count
      };
    },
    { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
  );
}

/**
 * Load lightweight Admin Overview metrics:
 * - settings/admin_stats (self-healing from directory if missing, unreadable, or all-zero)
 * - Resilient pending queue counts for Lesson Plans, Vocabs, and Diaries
 */
export async function loadAdminOverviewMetrics(forceRefresh = false, updatedBy = "") {
  let bootstrappedTeachers = null;
  let bootstrappedStudents = null;

  const [statsOutcome, pendingOutcome] = await Promise.allSettled([
    cachedQuery(
      ADMIN_STATS_CACHE_KEY,
      async () => {
        try {
          const snap = await getDoc(doc(db, "settings", "admin_stats"));
          if (snap.exists()) {
            const d = snap.data() || {};
            const parsed = {
              totalTeachers: Number(d.totalTeachers || 0),
              totalClasses: Number(d.totalClasses || 0),
              totalStudents: Number(d.totalStudents || 0),
              unassignedStudents: Number(d.unassignedStudents || 0)
            };
            if (!isAdminStatsEmpty(parsed)) {
              return parsed;
            }
          }
        } catch (err) {
          if (err.code === "resource-exhausted") throw err;
          console.warn("Could not read settings/admin_stats, recomputing from directory:", err);
        }

        const rebuilt = await recomputeAndSaveAdminStats({ updatedBy, forceFetch: forceRefresh });
        bootstrappedTeachers = rebuilt.teachers;
        bootstrappedStudents = rebuilt.students;
        return rebuilt.stats;
      },
      { ttlMs: ADMIN_CACHE_TTL_MS, forceRefresh }
    ),
    loadAdminPendingCounts(forceRefresh)
  ]);

  for (const result of [statsOutcome, pendingOutcome]) {
    if (result.status === "rejected" && result.reason?.code === "resource-exhausted") throw result.reason;
  }
  const fallbackStats = {
    totalTeachers: 0,
    totalClasses: 0,
    totalStudents: 0,
    unassignedStudents: 0
  };
  const stats = statsOutcome.status === "fulfilled" ? statsOutcome.value : fallbackStats;
  const pendingCounts =
    pendingOutcome.status === "fulfilled"
      ? pendingOutcome.value
      : { pendingLessonPlansCount: 0, pendingVocabCount: 0, pendingDiaryCount: 0 };

  return {
    stats,
    pendingLessonPlansCount: pendingCounts.pendingLessonPlansCount,
    pendingVocabCount: pendingCounts.pendingVocabCount,
    pendingDiaryCount: pendingCounts.pendingDiaryCount,
    bootstrappedTeachers,
    bootstrappedStudents
  };
}

export function invalidateTeachersCache() {
  invalidateCache(ADMIN_TEACHERS_CACHE_KEY);
}

export function invalidateStudentsCache() {
  invalidateCache(ADMIN_STUDENTS_CACHE_KEY);
}

export function invalidateAdminStatsCache() {
  invalidateCache(ADMIN_STATS_CACHE_KEY);
  invalidateCache(ADMIN_PENDING_COUNTS_CACHE_KEY);
}

export function invalidateAdminDirectoryCache() {
  invalidateCache(ADMIN_TEACHERS_CACHE_KEY);
  invalidateCache(ADMIN_STUDENTS_CACHE_KEY);
  invalidateCache(ADMIN_STATS_CACHE_KEY);
  invalidateCache(ADMIN_PENDING_COUNTS_CACHE_KEY);
  invalidateCache(ADMIN_COMPLIANCE_CACHE_KEY);
  invalidateCache(ADMIN_ACADEMIC_CACHE_KEY);
}
