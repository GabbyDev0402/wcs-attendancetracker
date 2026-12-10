/**
 * Pure helpers for parsing, formatting, filtering, and grouping Vocabulary Archive & Lesson History.
 * Zero Firebase or browser-DOM imports so Node ESM unit tests can import directly.
 */

import { formatDisplayName, formatFriendlyDate, shiftYmdDate } from "./helpers.js";
import { getTodayManilaYmd } from "./academicCalendar.js";
import { richTextToPlainPreview } from "./richTextUtils.js";

/**
 * Convert a "YYYY-MM-DD", ISO timestamp, Date, or Firestore Timestamp into Asia/Manila "YYYY-MM-DD".
 */
export function extractYmdInManila(value) {
  if (!value) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getTodayManilaYmd(parsed);
    }
    const prefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    return prefix ? prefix[1] : "";
  }
  if (typeof value?.toDate === "function") {
    const dt = value.toDate();
    return dt && !Number.isNaN(dt.getTime()) ? getTodayManilaYmd(dt) : "";
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return getTodayManilaYmd(value);
  }
  return "";
}

/**
 * Strip HTML cleanly without premature truncation so full vocabulary sentences stay readable.
 */
function cleanSentenceText(val) {
  if (val === null || val === undefined) return "";
  return richTextToPlainPreview(String(val), 0).trim();
}

/**
 * Parse a single string like "[equinox] Day and night are nearly equal." into { word, text }.
 */
function parseBracketTaggedLine(rawLine) {
  const clean = cleanSentenceText(rawLine);
  if (!clean) return null;
  const match = clean.match(/^\[([^\]]+)\]\s*(.*)$/s);
  if (match) {
    return {
      word: String(match[1] || "").trim(),
      text: String(match[2] || "").trim()
    };
  }
  return { word: "", text: clean };
}

/**
 * Normalize stored vocabulary sentences (structured `{ word, sentence }` arrays, string arrays,
 * or legacy `[word] ...` concatenated strings) into crisp `[{ word, text }]` rows.
 */
export function parseVocabSentenceItems(rawSentences) {
  if (!rawSentences) return [];

  if (Array.isArray(rawSentences)) {
    const out = [];
    for (const item of rawSentences) {
      if (!item) continue;
      if (typeof item === "string") {
        const parsed = parseBracketTaggedLine(item);
        if (parsed && (parsed.word || parsed.text)) out.push(parsed);
        continue;
      }
      if (typeof item === "object") {
        const rawWord = String(item.word || "").trim();
        const rawText = item.sentence ?? item.text ?? item.content ?? "";
        const text = rawText
          ? cleanSentenceText(rawText)
          : Object.entries(item)
              .filter(([key, val]) => key !== "word" && key !== "status" && typeof val === "string")
              .map(([, val]) => cleanSentenceText(val))
              .filter(Boolean)
              .join(" ");
        if (rawWord || text) {
          out.push({ word: rawWord, text });
        }
        continue;
      }
      const fallbackText = cleanSentenceText(item);
      if (fallbackText) out.push({ word: "", text: fallbackText });
    }
    return out;
  }

  const normalized = cleanSentenceText(rawSentences);
  if (!normalized) return [];

  if (/\[\s*[^\]]+\s*\]/.test(normalized)) {
    return normalized
      .split(/(?=\[[^\]]+\])/)
      .map((chunk) => parseBracketTaggedLine(chunk))
      .filter((entry) => entry && (entry.word || entry.text));
  }

  return String(rawSentences)
    .split(/\r?\n+/)
    .map((line) => parseBracketTaggedLine(line))
    .filter((entry) => entry && (entry.word || entry.text));
}

/**
 * Format Lesson History pages pill text without duplicating "Pages" when already present.
 * Returns "" for empty or "N/A" entries.
 */
export function formatLessonPagesPillText(rawPages) {
  const cleaned = String(rawPages ?? "").trim();
  if (!cleaned || cleaned.toLowerCase() === "n/a") return "";
  if (/\bpages?\b|\bpp?\./i.test(cleaned)) {
    return cleaned;
  }
  return `pp. ${cleaned}`;
}

/**
 * Extract sorted unique students from graded vocabulary submissions for dropdown filtering.
 */
export function getVocabArchiveStudents(submissions = []) {
  if (!Array.isArray(submissions)) return [];
  const seen = new Map();
  for (const sub of submissions) {
    if (!sub?.studentName) continue;
    const label = formatDisplayName(sub.studentName) || String(sub.studentName).trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, { key, label });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Filter graded vocabulary submissions by range ("7days" | "30days" | "all"), exact date,
 * student dropdown filter, and search query, then sort by lesson date or student name.
 */
export function filterAndSortGradedVocabSubmissions({
  submissions = [],
  rangeFilter = "7days",
  dateFilter = "",
  searchQuery = "",
  studentFilter = "ALL",
  sortBy = "date",
  todayStr = getTodayManilaYmd()
} = {}) {
  const safeList = Array.isArray(submissions) ? [...submissions] : [];

  let items = safeList;
  if (dateFilter) {
    items = items.filter((sub) => {
      if (!sub) return false;
      const lessonYmd = extractYmdInManila(sub.date);
      const gradedYmd = extractYmdInManila(sub.gradedAt);
      return lessonYmd === dateFilter || gradedYmd === dateFilter;
    });
  } else if (rangeFilter === "7days" || rangeFilter === "30days") {
    const daysBack = rangeFilter === "30days" ? -30 : -7;
    const cutoff = shiftYmdDate(todayStr, daysBack);
    if (cutoff) {
      items = items.filter((sub) => {
        if (!sub) return false;
        const lessonYmd = extractYmdInManila(sub.date);
        const gradedYmd = extractYmdInManila(sub.gradedAt);
        if (!lessonYmd && !gradedYmd) return true;
        return (lessonYmd && lessonYmd >= cutoff) || (gradedYmd && gradedYmd >= cutoff);
      });
    }
  }

  const normalizedStudentFilter =
    studentFilter && studentFilter !== "ALL" ? String(studentFilter).trim().toLowerCase() : "";
  if (normalizedStudentFilter) {
    items = items.filter((sub) => {
      if (!sub) return false;
      const display = formatDisplayName(sub.studentName || "").toLowerCase();
      const raw = String(sub.studentName || "").trim().toLowerCase();
      return display === normalizedStudentFilter || raw === normalizedStudentFilter;
    });
  }

  const normalizedSearch = String(searchQuery || "").trim().toLowerCase();
  if (normalizedSearch) {
    items = items.filter((sub) => {
      if (!sub) return false;
      const display = formatDisplayName(sub.studentName || "").toLowerCase();
      const raw = String(sub.studentName || "").trim().toLowerCase();
      return display.includes(normalizedSearch) || raw.includes(normalizedSearch);
    });
  }

  items.sort((a, b) => {
    const nameA = formatDisplayName(a?.studentName || "") || String(a?.studentName || "");
    const nameB = formatDisplayName(b?.studentName || "") || String(b?.studentName || "");
    const dateA = extractYmdInManila(a?.date) || extractYmdInManila(a?.gradedAt) || "";
    const dateB = extractYmdInManila(b?.date) || extractYmdInManila(b?.gradedAt) || "";

    if (sortBy === "student") {
      const nameCmp = nameA.localeCompare(nameB);
      if (nameCmp !== 0) return nameCmp;
      return dateB.localeCompare(dateA);
    }

    const dateCmp = dateB.localeCompare(dateA);
    if (dateCmp !== 0) return dateCmp;
    return nameA.localeCompare(nameB);
  });

  return items;
}

/**
 * Group an already-sorted list of vocabulary submissions into contiguous date sections
 * with friendly weekday headers like "Wed, Dec 9".
 */
export function groupVocabSubmissionsByDate(submissions = []) {
  if (!Array.isArray(submissions) || submissions.length === 0) return [];
  const groups = [];
  let currentGroup = null;

  for (const sub of submissions) {
    if (!sub) continue;
    const dateKey = extractYmdInManila(sub.date) || extractYmdInManila(sub.gradedAt) || "unknown";
    if (!currentGroup || currentGroup.dateKey !== dateKey) {
      const label =
        dateKey === "unknown"
          ? "Undated"
          : formatFriendlyDate(dateKey, { withWeekday: true, includeYear: false });
      currentGroup = { dateKey, label, items: [] };
      groups.push(currentGroup);
    }
    currentGroup.items.push(sub);
  }

  return groups;
}

/**
 * Trim long vocabulary word labels or paragraph entries cleanly at a word boundary
 * for compact card previews without squeezing layout columns.
 */
export function truncateVocabPreviewText(text = "", maxChars = 220) {
  const str = String(text || "").trim();
  if (!maxChars || str.length <= maxChars) return { text: str, truncated: false };
  const slice = str.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  const clean = lastSpace > Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
  return { text: `${clean.trimEnd()}…`, truncated: true };
}
