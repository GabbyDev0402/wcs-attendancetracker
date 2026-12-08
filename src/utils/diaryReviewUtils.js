/**
 * Pure utilities for Diary Review Inbox formatting, preview parsing, queue sorting, and grading UI.
 * Zero Firebase or browser-DOM imports so Node ESM unit tests can import directly.
 */

import { formatDisplayName, shiftYmdDate } from "./helpers.js";
import { getTodayManilaYmd } from "./academicCalendar.js";
import { isRichTextEmpty, richTextToPlainPreview } from "./richTextUtils.js";
import { getDiaryGradeBucket } from "./diaryGradingUtils.js";
import { isMediaExpired } from "./mediaUtils.js";

function parseUtcYmd(ymdStr) {
  if (typeof ymdStr !== "string") return null;
  const match = ymdStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(utc.getTime()) ||
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

/**
 * Format "YYYY-MM-DD" into compact month + day ("Dec 2") in UTC.
 */
export function formatCompactShortDate(ymdStr) {
  const utc = parseUtcYmd(ymdStr);
  if (!utc) return ymdStr ? String(ymdStr) : "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric"
  }).format(utc);
}

/**
 * Compute relative waiting time ("Today", "Yesterday", "6d ago", "5w ago") between entry date and todayStr.
 */
export function formatRelativeWaitingTime(ymdStr, todayStr = getTodayManilaYmd()) {
  const entryUtc = parseUtcYmd(ymdStr);
  const todayUtc = parseUtcYmd(todayStr);
  if (!entryUtc || !todayUtc) return "";
  const diffDays = Math.round((todayUtc.getTime() - entryUtc.getTime()) / 86400000);
  if (diffDays < 0) return "";
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return `${Math.floor(diffDays / 7)}w ago`;
}

/**
 * Count visible words inside a rich-text HTML or plain-text student entry.
 */
export function countRichTextWords(input = "") {
  if (!input || isRichTextEmpty(input)) return 0;
  const plain = richTextToPlainPreview(input, 0);
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

/**
 * Separate pasted "Topic: ... • The Prompt: ..." headers into a muted eyebrow line
 * so the 2-line preview surfaces the actual prompt/student writing cleanly.
 */
export function parseDiaryEntryPreview(rawText = "", maxBodyLength = 180) {
  const plain = richTextToPlainPreview(rawText, 0);
  if (!plain) {
    return { topicEyebrow: "", bodyPreview: "" };
  }

  let topicEyebrow = "";
  let bodySource = plain;

  const topicMatch = plain.match(
    /^Topic\s*:\s*([^•|\n]+?)(?:\s*[•|]\s*(?:The\s+Prompt\s*:\s*)?|\s+The\s+Prompt\s*:\s*)(.*)$/i
  );
  if (topicMatch) {
    const cleanTopic = topicMatch[1].trim();
    const rest = topicMatch[2].replace(/^(?:The\s+)?Prompt\s*:\s*/i, "").trim();
    if (cleanTopic && rest) {
      topicEyebrow = `Topic: ${cleanTopic}`;
      bodySource = rest;
    }
  }

  const bodyPreview =
    !maxBodyLength || bodySource.length <= maxBodyLength
      ? bodySource
      : `${bodySource.slice(0, Math.max(1, maxBodyLength - 1)).trimEnd()}…`;

  return { topicEyebrow, bodyPreview };
}

/**
 * Classify entry writing vs. attached drawings/photos and return the first active thumbnail URL.
 */
export function detectDiaryEntryType(diary = {}, writingMode = "diary") {
  const images = Array.isArray(diary?.images) ? diary.images : [];
  const hasText = !isRichTextEmpty(diary?.text);
  const writingKind = writingMode === "essay" ? "essay" : "diary";

  const hasSketch = images.some(
    (img) =>
      img?.source === "sketch" ||
      /sketch|draw/i.test(String(img?.name || ""))
  );
  const mediaKind = images.length > 0 ? (hasSketch ? "drawing" : "photo") : null;
  const activeImage = images.find((img) => img?.url && !isMediaExpired(img?.expiresAt));

  return {
    primaryKind: hasText ? writingKind : mediaKind || writingKind,
    writingKind,
    mediaKind,
    hasText,
    hasImages: images.length > 0,
    imageCount: images.length,
    primaryThumbnailUrl: activeImage?.url || ""
  };
}

/**
 * Check whether a quick comment template is already present in Teacher Feedback HTML.
 */
export function isQuickCommentAdded(feedbackHtml = "", templateText = "") {
  const cleanTmpl = richTextToPlainPreview(templateText, 0).toLowerCase().trim();
  if (!cleanTmpl) return false;
  const cleanFeedback = richTextToPlainPreview(feedbackHtml, 0).toLowerCase().trim();
  if (!cleanFeedback) return false;
  return cleanFeedback.includes(cleanTmpl);
}

/**
 * Color-code active Quick Grade pill buttons by tier (Emerald / Indigo / Amber / Rose).
 */
export function getDiaryGradeTierActiveClasses(grade) {
  const bucket = getDiaryGradeBucket(grade);
  if (bucket === "A") {
    return "bg-emerald-600 text-white border-emerald-600 ring-2 ring-emerald-500/30 shadow-xs";
  }
  if (bucket === "B") {
    return "bg-indigo-600 text-white border-indigo-600 ring-2 ring-indigo-500/30 shadow-xs";
  }
  if (bucket === "C") {
    return "bg-amber-600 text-white border-amber-600 ring-2 ring-amber-500/30 shadow-xs";
  }
  return "bg-rose-600 text-white border-rose-600 ring-2 ring-rose-500/30 shadow-xs";
}

/**
 * Filter & sort Pending (oldest-first) or Checked (newest-first, 7d/30d/all/date) diary lists.
 */
export function filterAndSortDiaries({
  diaries = [],
  tab = "pending",
  searchQuery = "",
  gradeFilter = "ALL",
  rangeFilter = "7days",
  dateFilter = "",
  todayStr = getTodayManilaYmd(),
  resolveGradeLabel = (d) => d?.gradeLevel || ""
} = {}) {
  const q = String(searchQuery || "").trim().toLowerCase();
  const safeGradeFilter = String(gradeFilter || "ALL").trim();

  let items = (Array.isArray(diaries) ? diaries : []).filter((d) => {
    if (!d) return false;
    if (q) {
      const rawName = String(d.studentName || "").toLowerCase();
      const dispName = formatDisplayName(d.studentName || "").toLowerCase();
      if (!rawName.includes(q) && !dispName.includes(q)) return false;
    }
    if (safeGradeFilter && safeGradeFilter !== "ALL") {
      const g = String(resolveGradeLabel(d) || "").trim();
      if (g !== safeGradeFilter) return false;
    }
    return true;
  });

  if (tab === "checked") {
    if (dateFilter) {
      items = items.filter((d) => d.date === dateFilter);
    } else if (rangeFilter === "7days") {
      const cutoff = shiftYmdDate(todayStr, -7);
      if (cutoff) items = items.filter((d) => !d.date || d.date >= cutoff);
    } else if (rangeFilter === "30days") {
      const cutoff = shiftYmdDate(todayStr, -30);
      if (cutoff) items = items.filter((d) => !d.date || d.date >= cutoff);
    }

    items.sort((a, b) => {
      const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
      if (dateCmp !== 0) return dateCmp;
      return formatDisplayName(a.studentName || "").localeCompare(
        formatDisplayName(b.studentName || "")
      );
    });
    return items;
  }

  // Pending queue: oldest-first so waiting students are reviewed first
  items.sort((a, b) => {
    const dateA = a.date || "9999-99-99";
    const dateB = b.date || "9999-99-99";
    const dateCmp = dateA.localeCompare(dateB);
    if (dateCmp !== 0) return dateCmp;
    return formatDisplayName(a.studentName || "").localeCompare(
      formatDisplayName(b.studentName || "")
    );
  });
  return items;
}
