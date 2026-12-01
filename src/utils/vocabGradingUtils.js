/**
 * Pure Vocabulary Quick Grading Scale, Auto-Suggestion, Per-Word Quick Notes,
 * Everyday-English Guides, Comment Templates & E-Class Record Weighting.
 * Zero Firebase or browser-DOM imports so Node unit tests can import directly.
 */

export const VOCAB_LETTER_GRADES = [
  {
    grade: "A+",
    bucket: "A",
    percent: 100,
    shortLabel: "All Clear",
    guide: "Every word is used right in a clear sentence written in your own words.",
    badgeClass:
      "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700"
  },
  {
    grade: "A",
    bucket: "A",
    percent: 95,
    shortLabel: "Great Job",
    guide: "Words are used right in your own words, with only one tiny slip.",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  },
  {
    grade: "A-",
    bucket: "A",
    percent: 90,
    shortLabel: "Very Good",
    guide: "Strong sentences overall; one word could use a small grammar or meaning fix.",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  },
  {
    grade: "B+",
    bucket: "B",
    percent: 87,
    shortLabel: "Good Work",
    guide: "Most words are used well, with a couple of small fixes needed.",
    badgeClass:
      "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700"
  },
  {
    grade: "B",
    bucket: "B",
    percent: 84,
    shortLabel: "Nice Try",
    guide: "Good effort in your own words; a few sentences need clearer meaning or grammar.",
    badgeClass:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
  },
  {
    grade: "B-",
    bucket: "B",
    percent: 80,
    shortLabel: "Getting There",
    guide: "Several sentences are good, but a few words are unclear or too short.",
    badgeClass:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
  },
  {
    grade: "C+",
    bucket: "C",
    percent: 77,
    shortLabel: "Needs Fixes",
    guide: "Some sentences show the right meaning, but several need to be rewritten clearly.",
    badgeClass:
      "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700"
  },
  {
    grade: "C",
    bucket: "C",
    percent: 74,
    shortLabel: "Half Credit",
    guide: "About half of the words are missing clear context or use the wrong meaning.",
    badgeClass:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
  },
  {
    grade: "D",
    bucket: "D",
    percent: 65,
    shortLabel: "Needs Redo",
    guide: "Most words use the wrong meaning, are incomplete, or were not written clearly.",
    badgeClass:
      "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-900/50 dark:text-orange-200 dark:border-orange-700"
  },
  {
    grade: "F",
    bucket: "F",
    percent: 0,
    shortLabel: "No Credit",
    guide: "No credit: copied straight from online or AI, random text, or blank answers.",
    badgeClass:
      "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-200 dark:border-rose-700"
  }
];

export const VOCAB_WORD_QUICK_NOTES = {
  needs_review: [
    "Check grammar and spelling.",
    "Use the word in a complete sentence.",
    "Close! Make the meaning of the word clearer.",
    "Check capital letters and punctuation."
  ],
  copied_wrong: [
    "Copied from online or AI — please write in your own words.",
    "Wrong meaning for this word — check the definition and try again.",
    "Random text or incomplete answer — no credit.",
    "Missing the target word in the sentence."
  ]
};

export const DEFAULT_VOCAB_COMMENT_TEMPLATES = {
  A: [
    "Great job using every word naturally in your own words!",
    "Clear, thoughtful sentences—keep up the strong vocabulary work!",
    "Awesome effort today! Easy to read and every meaning makes sense."
  ],
  B: [
    "Good job overall! Read the notes above to polish a couple of sentences.",
    "Nice effort in your own words—just check small grammar or spelling slips.",
    "You understand most of the words well; make the marked sentences a bit clearer."
  ],
  C: [
    "Good start, though several sentences need clearer context or a quick rewrite.",
    "Some meanings are mixed up—check the highlighted words and notes above.",
    "Please take time to write full, clear sentences for every word next time."
  ],
  D: [
    "Most sentences need another try—check each word's meaning carefully.",
    "Too rushed or incomplete. Please write full sentences in your own words next time."
  ],
  F: [
    "No credit: these sentences look copied from online or AI. Write your own sentences next time.",
    "No credit: random text or missing answers. Please write real sentences in your own words.",
    "No credit: please ask me if you need help understanding the words instead of copying."
  ]
};

export function getVocabGradeConfig(grade) {
  const normalized = String(grade || "").trim().toUpperCase();
  if (!normalized) return null;
  return VOCAB_LETTER_GRADES.find((g) => g.grade === normalized) || null;
}

export function getVocabGradeBucket(grade) {
  const cfg = getVocabGradeConfig(grade);
  return cfg ? cfg.bucket : "A";
}

export function normalizeVocabSentenceStatus(status) {
  const raw = String(status || "").trim().toLowerCase();
  if (raw === "correct") return "correct";
  if (raw === "needs_review" || raw === "flagged") return "needs_review";
  if (raw === "copied_wrong" || raw === "copied" || raw === "wrong") return "copied_wrong";
  return "pending";
}

/**
 * Summarize sentence check statuses and auto-suggest an A+..F letter grade.
 */
export function summarizeVocabSentences(sentences = []) {
  const list = Array.isArray(sentences) ? sentences : [];
  const total = list.length;

  let correct = 0;
  let needsReview = 0;
  let copiedWrong = 0;
  let pending = 0;

  for (const item of list) {
    const st = normalizeVocabSentenceStatus(item?.status);
    if (st === "correct") correct += 1;
    else if (st === "needs_review") needsReview += 1;
    else if (st === "copied_wrong") copiedWrong += 1;
    else pending += 1;
  }

  const checked = correct + needsReview + copiedWrong;

  if (total === 0 || checked === 0) {
    return {
      total,
      correct,
      needsReview,
      copiedWrong,
      pending,
      checked,
      ratioPercent: 0,
      suggestedGrade: null
    };
  }

  if (copiedWrong === checked) {
    return {
      total,
      correct,
      needsReview,
      copiedWrong,
      pending,
      checked,
      ratioPercent: 0,
      suggestedGrade: "F"
    };
  }

  const ratioPercent = Math.round(((correct * 1 + needsReview * 0.5) / total) * 10000) / 100;

  let suggestedGrade = "F";
  if (ratioPercent >= 98) suggestedGrade = "A+";
  else if (ratioPercent >= 93) suggestedGrade = "A";
  else if (ratioPercent >= 88) suggestedGrade = "A-";
  else if (ratioPercent >= 85) suggestedGrade = "B+";
  else if (ratioPercent >= 82) suggestedGrade = "B";
  else if (ratioPercent >= 78) suggestedGrade = "B-";
  else if (ratioPercent >= 75) suggestedGrade = "C+";
  else if (ratioPercent >= 70) suggestedGrade = "C";
  else if (ratioPercent >= 50) suggestedGrade = "D";

  return {
    total,
    correct,
    needsReview,
    copiedWrong,
    pending,
    checked,
    ratioPercent,
    suggestedGrade
  };
}

export function suggestVocabLetterGrade(sentences = []) {
  return summarizeVocabSentences(sentences).suggestedGrade;
}

/**
 * Convert a vocab_submission doc into a 0..1 credit weight for E-Class Record calculation.
 * Legacy graded or pending entries without a letterGrade keep full 1.0 credit so historical grades never drop.
 */
export function getVocabSubmissionWeight(sub) {
  if (!sub || typeof sub !== "object") return 0;
  const cfg = getVocabGradeConfig(sub.letterGrade);
  if (cfg) {
    return cfg.percent / 100;
  }
  return 1;
}

/**
 * Compute weighted Vocabulary PT score out of 50 for a student across expected term vocab sessions.
 */
export function computeWeightedVocabScore50(
  vocabSubs = [],
  studentUid = "",
  studentId = "",
  expectedVocabSessions = [],
  expectedVocabDates = []
) {
  if (!Array.isArray(expectedVocabSessions) || expectedVocabSessions.length === 0) {
    return 50;
  }

  const normalizedDates = new Set(
    [
      ...(Array.isArray(expectedVocabDates) ? expectedVocabDates : []),
      ...expectedVocabSessions.map((s) =>
        s?.date ? String(s.date) : s?.createdAt ? String(s.createdAt).split("T")[0] : ""
      )
    ].filter(Boolean)
  );

  const bySessionKey = new Map();

  for (const sub of vocabSubs || []) {
    const isMatch =
      (studentUid && sub?.studentId === studentUid) ||
      (studentId && sub?.studentId === studentId);
    if (!isMatch) continue;

    const subDate = sub?.date || (sub?.createdAt ? String(sub.createdAt).split("T")[0] : "");
    const matchedSession = expectedVocabSessions.find(
      (s) =>
        (sub?.sessionId && (s?.id === sub.sessionId || s?.firestoreId === sub.sessionId)) ||
        (subDate && (s?.date === subDate || (s?.createdAt && String(s.createdAt).split("T")[0] === subDate)))
    );

    if (!matchedSession && !(subDate && normalizedDates.has(subDate))) {
      continue;
    }

    const sessionKey = matchedSession
      ? matchedSession.id || matchedSession.firestoreId || matchedSession.date || subDate
      : subDate;

    bySessionKey.set(sessionKey, sub);
  }

  let earnedCredits = 0;
  bySessionKey.forEach((entry) => {
    earnedCredits += getVocabSubmissionWeight(entry);
  });

  const pct = Math.min(100, (earnedCredits / expectedVocabSessions.length) * 100);
  return Math.round(((pct / 100) * 50 + Number.EPSILON) * 100) / 100;
}

/**
 * Merge teacher's custom saved vocab comment templates { A..F } with defaults.
 * Preserves intentionally emptied buckets while falling back to defaults when unset.
 */
export function resolveTeacherVocabTemplates(savedTemplates = null) {
  const merged = {};
  for (const bucket of ["A", "B", "C", "D", "F"]) {
    const defaults = [...(DEFAULT_VOCAB_COMMENT_TEMPLATES[bucket] || [])];
    const customList =
      savedTemplates && Array.isArray(savedTemplates[bucket])
        ? savedTemplates[bucket].map((s) => String(s || "").trim()).filter(Boolean)
        : null;
    merged[bucket] = customList !== null ? customList : defaults;
  }
  return merged;
}
