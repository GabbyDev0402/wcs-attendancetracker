/**
 * Pure date-window and index-fallback helpers for Firestore session queries.
 * Zero Firebase or DOM imports so Node ESM tests can import directly.
 */

import {
  DEFAULT_ACADEMIC_CALENDAR,
  getActiveTermKey,
  getTodayManilaYmd,
  normalizeCalendar
} from "./academicCalendar.js";
import { shiftYmdDate } from "./helpers.js";

/**
 * Compute the inclusive YYYY-MM-DD lower bound for current-term session queries.
 * Uses the earlier of active term startDate or 14 days before today so recent
 * cross-term lessons remain visible without loading the entire school year.
 */
export function getTermSessionCutoffYmd(
  calendar = DEFAULT_ACADEMIC_CALENDAR,
  todayYmd = getTodayManilaYmd()
) {
  const cal = normalizeCalendar(calendar);
  const safeToday = String(todayYmd || "").trim() || getTodayManilaYmd();
  const activeKey = getActiveTermKey(cal, safeToday);
  const termStart = String(cal.terms?.[activeKey]?.startDate || "").trim();
  const recentWindow = safeToday ? shiftYmdDate(safeToday, -14) : "";

  if (termStart && recentWindow) {
    return termStart <= recentWindow ? termStart : recentWindow;
  }
  return termStart || recentWindow || "";
}

/**
 * Execute a date-scoped Firestore query when the composite index is available,
 * falling back cleanly to the full-history query only on missing-index errors
 * (never on quota exhaustion).
 */
export async function runDateScopedQueryWithFallback({
  indexAvailable = true,
  runScoped,
  runFull,
  onIndexMissing
} = {}) {
  if (!indexAvailable || typeof runScoped !== "function") {
    return { data: await runFull(), isFullHistory: true };
  }

  try {
    const data = await runScoped();
    return { data, isFullHistory: false };
  } catch (err) {
    if (err?.code === "resource-exhausted") {
      throw err;
    }
    const msg = String(err?.message || "").toLowerCase();
    if (err?.code === "failed-precondition" || msg.includes("requires an index")) {
      if (typeof onIndexMissing === "function") {
        onIndexMissing(err);
      }
      return { data: await runFull(), isFullHistory: true };
    }
    throw err;
  }
}
