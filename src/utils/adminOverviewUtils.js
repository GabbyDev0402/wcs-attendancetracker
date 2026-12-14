/**
 * Pure Admin Overview statistics & resilient count resolution helpers.
 * Zero Firebase or browser-DOM imports so Node ESM unit tests can import directly.
 */

/**
 * Return true when an admin_stats payload is missing or contains all-zero school counts,
 * triggering an automatic self-heal recompute on first load.
 */
export function isAdminStatsEmpty(stats) {
  if (!stats || typeof stats !== "object") return true;
  return (
    Number(stats.totalTeachers || 0) === 0 &&
    Number(stats.totalClasses || 0) === 0 &&
    Number(stats.totalStudents || 0) === 0
  );
}

/**
 * Execute a primary count query (e.g. getCountFromServer) and fall back sequentially
 * through backup query functions (e.g. getDocs size or in-memory count) if needed.
 */
export async function resolveCountWithFallback(primaryCountFn, fallbackCountFns = []) {
  try {
    const val = await primaryCountFn();
    return { count: Math.max(0, Number(val) || 0), succeeded: true, source: "primary" };
  } catch (primaryErr) {
    if (primaryErr?.code === "resource-exhausted") throw primaryErr;
    let lastErr = primaryErr;
    const fallbacks = Array.isArray(fallbackCountFns) ? fallbackCountFns : [fallbackCountFns];
    for (const fn of fallbacks) {
      if (typeof fn !== "function") continue;
      try {
        const val = await fn();
        return { count: Math.max(0, Number(val) || 0), succeeded: true, source: "fallback" };
      } catch (err) {
        if (err?.code === "resource-exhausted") throw err;
        lastErr = err;
      }
    }
    return { count: 0, succeeded: false, source: "error", error: lastErr };
  }
}
