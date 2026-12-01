/**
 * Pure Diary & Essay Letter Grading Scale, Everyday-English Guides & Comment Templates.
 * Supports Elementary (Grades 1-5, E1-E5 = "diary") vs. Middle & High School (Grades 6-12, M1-M5, H1-H5 = "essay").
 * Zero Firebase or browser-DOM imports so Node unit tests can import directly.
 */

export function resolveWritingModeForGrade(gradeLevel = "") {
  const s = String(gradeLevel || "").trim().toLowerCase();
  if (!s) return "diary";

  if (/\besl\s*[-–—]?\s*[mh][1-5]\b|\b[mh][1-5]\b/.test(s)) return "essay";
  if (/\besl\s*[-–—]?\s*e[1-5]\b|\be[1-5]\b/.test(s)) return "diary";
  if (s.includes("kinder") || s.includes("prep") || s.includes("elementary")) return "diary";
  if (s.includes("middle") || s.includes("high") || s.includes("senior")) return "essay";

  const gradeNumMatch = s.match(/grade\s*(\d+)/);
  if (gradeNumMatch) {
    const num = Number(gradeNumMatch[1]);
    return num >= 6 ? "essay" : "diary";
  }

  return "diary";
}

export const DIARY_LETTER_GRADES = [
  {
    grade: "A+",
    bucket: "A",
    percent: 100,
    shortLabel: "Outstanding",
    diaryShortLabel: "Super Effort!",
    essayShortLabel: "Outstanding",
    diaryGuide: "Great job! You shared clearly about your day and feelings in your own words.",
    essayGuide: "Full effort in your own words. Clear, thoughtful, and answers every part of the prompt.",
    guide: "Full effort in your own words. Clear, thoughtful, and answers every part of the day's prompt.",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700"
  },
  {
    grade: "A",
    bucket: "A",
    percent: 95,
    shortLabel: "Great Job",
    diaryShortLabel: "Great Sharing",
    essayShortLabel: "Great Job",
    diaryGuide: "Nice writing! You wrote full sentences about your day in your own words.",
    essayGuide: "Clear ideas in your own words with good details from the topic or lesson.",
    guide: "Clear ideas in your own words with good details from your day or lesson.",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  },
  {
    grade: "A-",
    bucket: "A",
    percent: 90,
    shortLabel: "Very Good",
    diaryShortLabel: "Very Good",
    essayShortLabel: "Very Good",
    diaryGuide: "Good work sharing your day! Add one more detail next time to make it shine.",
    essayGuide: "Solid entry in your own words. Just a tiny bit more detail would make it stand out.",
    guide: "Solid entry in your own words. Just a tiny bit more detail would make it stand out.",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  },
  {
    grade: "B+",
    bucket: "B",
    percent: 87,
    shortLabel: "Good",
    diaryShortLabel: "Good Try",
    essayShortLabel: "Good",
    diaryGuide: "Nice job! Try writing a couple more sentences about what happened today.",
    essayGuide: "Good effort overall, though some parts feel a little brief or rush past key details.",
    guide: "Good effort overall, though some parts feel a little brief or rush past key details.",
    badgeClass: "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700"
  },
  {
    grade: "B",
    bucket: "B",
    percent: 84,
    shortLabel: "Nice Try",
    diaryShortLabel: "Nice Story",
    essayShortLabel: "Nice Try",
    diaryGuide: "Good start! Tell us a little more about what you learned or how you felt.",
    essayGuide: "Covers the basics well, but needs clearer examples or more complete sentences.",
    guide: "Covers the basics well, but needs clearer examples or more complete sentences.",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
  },
  {
    grade: "B-",
    bucket: "B",
    percent: 80,
    shortLabel: "Okay",
    diaryShortLabel: "A Bit Short",
    essayShortLabel: "Okay",
    diaryGuide: "Good try, but a little short. Next time write 2–3 full sentences in your own words.",
    essayGuide: "On the right track, but too short or only answers part of the prompt.",
    guide: "On the right track, but too short or only answers part of the prompt.",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
  },
  {
    grade: "C+",
    bucket: "C",
    percent: 77,
    shortLabel: "Needs Detail",
    diaryShortLabel: "Write More",
    essayShortLabel: "Needs Detail",
    diaryGuide: "Very quick note! Take a moment to tell us one full story from your day.",
    essayGuide: "Very short or hurried. Take time to explain your ideas more clearly.",
    guide: "Very short or hurried. Take time to explain what you learned or how your day went.",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700"
  },
  {
    grade: "C",
    bucket: "C",
    percent: 74,
    shortLabel: "Incomplete",
    diaryShortLabel: "Too Short",
    essayShortLabel: "Incomplete",
    diaryGuide: "Only a few words written. Please write full sentences about your day next time.",
    essayGuide: "Barely answers the prompt or misses the main topic. Needs clearer writing next time.",
    guide: "Barely answers the prompt or misses the main topic. Needs clearer writing next time.",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
  },
  {
    grade: "D",
    bucket: "D",
    percent: 65,
    shortLabel: "Low Effort",
    diaryShortLabel: "Very Rushed",
    essayShortLabel: "Low Effort",
    diaryGuide: "Too rushed or off-topic. Slow down and tell us something real about your day.",
    essayGuide: "Off-topic, mostly rushed, or just a few words that do not answer the prompt.",
    guide: "Off-topic, mostly rushed, or just a few words that do not really share your thoughts.",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-900/50 dark:text-orange-200 dark:border-orange-700"
  },
  {
    grade: "F",
    bucket: "F",
    percent: 0,
    shortLabel: "No Credit",
    diaryShortLabel: "No Credit",
    essayShortLabel: "No Credit",
    diaryGuide: "No credit: random letters, silly filler words, or copied text. Write your own real diary.",
    essayGuide: "No credit: random letters/words, blank filler, or copied straight from AI or online. Write in your own words.",
    guide: "No credit: random letters/words, blank filler, or copied straight from AI or online. Write in your own words.",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-200 dark:border-rose-700"
  }
];

export const DEFAULT_WRITING_COMMENT_TEMPLATES = {
  diary: {
    A: [
      "What a lovely diary entry! I enjoyed hearing about your day.",
      "Awesome job writing full, clear sentences about what you did today!",
      "Thank you for sharing your real thoughts and feelings—keep it up!"
    ],
    B: [
      "Good try! Next time, tell me one more fun or interesting detail from your day.",
      "Nice start! Check your capitals and periods so every sentence is complete.",
      "Good story! Tell me more about how you felt today next time."
    ],
    C: [
      "A little too short today—try writing 3 full sentences about your day next time.",
      "Good start, just slow down and share one complete thought about what happened today."
    ],
    D: [
      "This looks very rushed. Please take time to write something real about your day.",
      "Please write full sentences about your own day instead of just a couple of words."
    ],
    F: [
      "No credit: please don't type random letters or silly filler. Tell me something real from your day!",
      "No credit: please write your diary yourself in your own words—don't copy from online or AI."
    ]
  },
  essay: {
    A: [
      "Great job sharing your own ideas clearly! Strong examples and thoughtful writing.",
      "Awesome essay! Your points follow the prompt well and are easy to follow.",
      "Thank you for putting real effort into writing this in your own words—keep it up!"
    ],
    B: [
      "Good start! Next time, add one or two more examples or explain your reasons a bit more.",
      "Nice effort today. Re-read your sentences once to polish small grammar or spelling slips.",
      "You're on the right track! Make sure every paragraph connects back to today's topic."
    ],
    C: [
      "A bit too short today—please expand your ideas with clear, complete sentences.",
      "Please make sure your writing stays on the prompt instead of drifting off-topic.",
      "You have good ideas, so take extra time to explain *why* and support your answer."
    ],
    D: [
      "This entry is off-topic or incomplete. Please read the prompt carefully and try again.",
      "Please put more effort into writing clear, original sentences that answer the question."
    ],
    F: [
      "No credit: this looks like random text or blank filler. Please write a real response.",
      "No credit: this appears copied straight from AI or online. Write your own honest thoughts.",
      "Please take your work seriously and write in your own words next time—ask me if you need help."
    ]
  }
};

export const DEFAULT_DIARY_COMMENT_TEMPLATES = DEFAULT_WRITING_COMMENT_TEMPLATES.diary;

export function getDiaryGradesForMode(mode = "diary") {
  const isEssay = mode === "essay";
  return DIARY_LETTER_GRADES.map((g) => ({
    ...g,
    shortLabel: isEssay ? g.essayShortLabel : g.diaryShortLabel,
    guide: isEssay ? g.essayGuide : g.diaryGuide
  }));
}

export function getDiaryGradeConfig(grade, mode = null) {
  const normalized = String(grade || "").trim().toUpperCase();
  if (!normalized) return null;
  const list = mode ? getDiaryGradesForMode(mode) : DIARY_LETTER_GRADES;
  return list.find((g) => g.grade === normalized) || null;
}

export function getDiaryGradeBucket(grade) {
  const cfg = getDiaryGradeConfig(grade);
  return cfg ? cfg.bucket : "A";
}

/**
 * Convert a diary/essay entry into a 0..1 credit weight for E-Class Record calculation.
 * Legacy entries without a letterGrade or pending entries keep full 1.0 credit until graded.
 */
export function getDiaryGradeWeight(diary) {
  if (!diary || typeof diary !== "object") return 0;
  const cfg = getDiaryGradeConfig(diary.letterGrade);
  if (cfg) {
    return cfg.percent / 100;
  }
  return 1;
}

/**
 * Compute weighted Math Diary score out of 50 for a student across unique term session dates.
 */
export function computeWeightedDiaryScore50(
  diaries = [],
  studentUid = "",
  studentId = "",
  termSessionDates = []
) {
  if (!Array.isArray(termSessionDates) || termSessionDates.length === 0) {
    return 50;
  }

  const byDate = new Map();
  for (const sub of diaries || []) {
    const isMatch =
      (studentUid && sub?.studentId === studentUid) ||
      (studentId && sub?.studentId === studentId);
    if (!isMatch) continue;

    const subDate = sub?.date || (sub?.createdAt ? String(sub.createdAt).split("T")[0] : "");
    if (!subDate || !termSessionDates.includes(subDate)) continue;

    byDate.set(subDate, sub);
  }

  let earnedCredits = 0;
  byDate.forEach((entry) => {
    earnedCredits += getDiaryGradeWeight(entry);
  });

  const pct = Math.min(100, (earnedCredits / termSessionDates.length) * 100);
  return Math.round(((pct / 100) * 50 + Number.EPSILON) * 100) / 100;
}

function mergeBuckets(savedBucketObj, defaultBucketObj) {
  const merged = {};
  for (const bucket of ["A", "B", "C", "D", "F"]) {
    const defaults = [...(defaultBucketObj[bucket] || [])];
    const customList =
      savedBucketObj && Array.isArray(savedBucketObj[bucket])
        ? savedBucketObj[bucket].map((s) => String(s || "").trim()).filter(Boolean)
        : null;
    merged[bucket] = customList !== null ? customList : defaults;
  }
  return merged;
}

/**
 * Resolve separate { diary: { A..F }, essay: { A..F } } templates cleanly.
 * Migrates any legacy flat { A..F } templates into essay while keeping diary defaults.
 */
export function resolveTeacherCommentTemplates(savedTemplates = null) {
  if (savedTemplates && (savedTemplates.diary || savedTemplates.essay)) {
    return {
      diary: mergeBuckets(savedTemplates.diary, DEFAULT_WRITING_COMMENT_TEMPLATES.diary),
      essay: mergeBuckets(savedTemplates.essay, DEFAULT_WRITING_COMMENT_TEMPLATES.essay)
    };
  }

  const hasLegacyFlat =
    savedTemplates && ["A", "B", "C", "D", "F"].some((b) => Array.isArray(savedTemplates[b]));

  return {
    diary: mergeBuckets(null, DEFAULT_WRITING_COMMENT_TEMPLATES.diary),
    essay: mergeBuckets(hasLegacyFlat ? savedTemplates : null, DEFAULT_WRITING_COMMENT_TEMPLATES.essay)
  };
}
