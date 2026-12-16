const ROMAN_NUMERAL_REGEX = /^(II|III|IV|VI|VII|VIII|IX|XI|XII)$/;

const titleCaseAsciiToken = (token) => {
  if (!token) return "";
  if (ROMAN_NUMERAL_REGEX.test(token)) return token;
  const hasUpper = /[A-Z]/.test(token);
  const hasLower = /[a-z]/.test(token);
  if (!hasUpper && !hasLower) return token;
  // Preserve intentional mixed-case words like McDonald or DeLaCruz
  if (hasUpper && hasLower) return token;
  // Title-case sub-parts separated by apostrophes (e.g., O'BRIEN -> O'Brien)
  return token
    .split(/(')/)
    .map((part) => {
      if (part === "'" || !/[A-Za-z]/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join("");
};

/**
 * Convert ALL-CAPS or all-lowercase names into clean Title Case while preserving
 * intentional mixed-case words (e.g., McDonald), Roman numerals, and non-Latin text.
 */
export const formatDisplayName = (rawName) => {
  if (rawName === null || rawName === undefined) return "";
  if (typeof rawName !== "string" && typeof rawName !== "number") return "";
  const normalized = String(rawName).trim().replace(/\s+/g, " ");
  if (!normalized) return "";

  return normalized
    .split(/([()\-\/\s]+)/)
    .map((segment) => {
      if (!segment || /^[()\-\/\s]+$/.test(segment)) return segment;
      return titleCaseAsciiToken(segment);
    })
    .join("");
};

/**
 * Extract and Title-Case a person's first name for warm greetings (e.g., "GABRIEL CARATIHAN" -> "Gabriel").
 */
export const formatFirstName = (rawName) => {
  const formatted = formatDisplayName(rawName);
  if (!formatted) return "";
  const withoutParens = formatted.replace(/\s*\([^)]*\)/g, " ").trim().replace(/\s+/g, " ");
  const source = withoutParens || formatted;
  return source.split(" ")[0] || "";
};

/**
 * Format a student's name nicely support ESL translations.
 * Format: International Name (National Name)
 */
export const formatStudentName = (student) => {
  if (!student) return "";

  const intl = formatDisplayName(student.internationalName);
  const nat = formatDisplayName(student.nationalName);
  const base = formatDisplayName(student.name);

  if (intl && nat && intl.toLowerCase() !== nat.toLowerCase()) {
    return `${intl} (${nat})`;
  }
  if (intl && base && intl.toLowerCase() !== base.toLowerCase()) {
    return `${intl} (${base})`;
  }

  return base || intl || nat || "Unknown Student";
};

/**
 * Format a YYYY-MM-DD date string into friendly human-readable copy without timezone shift.
 * Examples: "Dec 8, 2026" or (withWeekday: true, includeYear: false) "Mon, Dec 7".
 */
export const formatFriendlyDate = (ymdStr, { withWeekday = false, includeYear = true } = {}) => {
  if (ymdStr === null || ymdStr === undefined) return "";
  const raw = String(ymdStr).trim();
  if (!raw) return "";
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utc.getTime())) return raw;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(withWeekday ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
    ...(includeYear ? { year: "numeric" } : {})
  }).format(utc);
};

/**
 * Extract compact date tile parts ({ month: "DEC", day: "07", weekday: "Mon" }) from YYYY-MM-DD.
 * Returns null for invalid or empty dates.
 */
export const getDateTileParts = (ymdStr) => {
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
  const monthLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short"
  })
    .format(utc)
    .toUpperCase();
  const weekdayLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short"
  }).format(utc);
  return {
    month: monthLabel,
    day: String(day).padStart(2, "0"),
    weekday: weekdayLabel
  };
};

/**
 * Derive clean 2-letter avatar initials strictly from formatStudentName(student).
 * Strips parenthetical national names so "Choi Wonwoo" -> "CW", "Son Yejun (손예준)" -> "SY".
 */
export const getStudentInitials = (student) => {
  if (!student || (!student.name && !student.internationalName && !student.nationalName)) {
    return "ST";
  }
  const display = formatStudentName(student);
  const withoutParens = display.replace(/\s*\([^)]*\)/g, " ").trim();
  const words = withoutParens
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token));
  if (words.length >= 2) {
    return `${words[0].charAt(0)}${words[1].charAt(0)}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].substring(0, 2).toUpperCase();
  }
  return "ST";
};

/**
 * Return the student's uploaded profile photo URL, ignoring default Dicebear avatars.
 */
export const getStudentPhotoUrl = (student) => {
  if (!student) return "";
  const candidates = [student.photoURL, student.avatar];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (trimmed && !trimmed.includes("api.dicebear.com")) {
      return trimmed;
    }
  }
  return "";
};

/**
 * Shift a YYYY-MM-DD date string by `deltaDays` using UTC date math (zero timezone drift).
 */
export const shiftYmdDate = (ymdStr, deltaDays = 0) => {
  if (typeof ymdStr !== "string") return "";
  const match = ymdStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, month - 1, day + Number(deltaDays || 0)));
  if (Number.isNaN(utc.getTime())) return "";
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const COMPACT_DAY_PILL_MAP = {
  monday: "M",
  mon: "M",
  m: "M",
  tuesday: "T",
  tue: "T",
  tues: "T",
  t: "T",
  wednesday: "W",
  wed: "W",
  w: "W",
  thursday: "Th",
  thu: "Th",
  thur: "Th",
  thurs: "Th",
  th: "Th",
  friday: "F",
  fri: "F",
  f: "F",
  saturday: "Sa",
  sat: "Sa",
  sa: "Sa",
  sunday: "Su",
  sun: "Su",
  su: "Su"
};

/**
 * Convert an array of schedule weekdays into crisp mini pill labels (e.g. ["M", "T", "W", "Th"]).
 */
export const getCompactDayPills = (daysOfWeek = []) => {
  if (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0) return [];
  return daysOfWeek
    .map((day) => {
      const key = String(day || "").trim().toLowerCase();
      if (!key) return "";
      return COMPACT_DAY_PILL_MAP[key] || String(day).trim().substring(0, 2);
    })
    .filter(Boolean);
};

const KNOWN_COMMUNITY_ACRONYMS = new Set(["LIS", "WSI", "ESL"]);

/**
 * Format community center names in Title Case while preserving known acronyms (LIS, WSI, ESL).
 */
export const formatCommunityCenter = (raw) => {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .split(/\s+/)
    .map((word) => {
      const upper = word.toUpperCase();
      if (KNOWN_COMMUNITY_ACRONYMS.has(upper)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
};

/**
 * Convert 24-hour time string ("09:00", "14:30") to 12-hour AM/PM format ("09:00 AM", "02:30 PM")
 */
export const formatTime12Hour = (time24) => {
  if (!time24) return "";
  const [hoursStr, minutesStr] = time24.split(":");
  let hours = parseInt(hoursStr, 10);
  if (isNaN(hours)) return time24;
  
  const minutes = minutesStr || "00";
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12; // 0 becomes 12
  const formattedHours = hours < 10 ? `0${hours}` : `${hours}`;
  
  return `${formattedHours}:${minutes} ${ampm}`;
};

/**
 * Format days of week array into concise abbreviation (e.g. ["Monday", "Wednesday", "Friday"] -> "MWF")
 */
export const formatDaysShort = (daysOfWeek = []) => {
  if (!daysOfWeek || daysOfWeek.length === 0) return "";
  
  const dayAbbrMap = {
    "Monday": "M",
    "Tuesday": "T",
    "Wednesday": "W",
    "Thursday": "Th",
    "Friday": "F"
  };

  if (daysOfWeek.length === 5) return "Mon-Fri";

  return daysOfWeek.map(d => dayAbbrMap[d] || d.substring(0, 3)).join("");
};

/**
 * Format schedule display string e.g. "(MWF, 09:00 AM)" or "(Mon-Fri, 09:00 AM - 10:00 AM)"
 */
export const formatScheduleString = (assignment) => {
  if (!assignment) return "(Unscheduled)";
  const days = formatDaysShort(assignment.daysOfWeek);
  const start = formatTime12Hour(assignment.startTime);
  const end = formatTime12Hour(assignment.endTime);

  if (days && start) {
    return `(${days}, ${start})`;
  } else if (days && start && end) {
    return `(${days}, ${start} - ${end})`;
  } else if (start && end) {
    return `(${start} - ${end})`;
  } else if (days) {
    return `(${days})`;
  }
  return "(Unscheduled)";
};

/**
 * Partition task questions into pages based on Google Forms style "section" breaks.
 * Questions prior to the first section header block belong to Section 1 (page 0).
 * Each item with type === 'section' creates a new page with its title and description.
 */
export const computeTaskPages = (questions = [], defaultTitle = "Assignment / Quiz", defaultDescription = "") => {
  if (!questions || questions.length === 0) {
    return [{
      pageIndex: 0,
      title: defaultTitle || "Section 1",
      description: defaultDescription || "",
      items: []
    }];
  }

  const hasSections = questions.some(q => q && q.type === "section");
  if (!hasSections) {
    return [{
      pageIndex: 0,
      title: defaultTitle || "Section 1",
      description: defaultDescription || "",
      items: questions
    }];
  }

  const pages = [];
  let currentPage = null;

  questions.forEach((item) => {
    if (!item) return;
    if (item.type === "section") {
      currentPage = {
        pageIndex: pages.length,
        title: item.title?.trim() || `Section ${pages.length + 1}`,
        description: item.description || "",
        items: []
      };
      pages.push(currentPage);
    } else {
      if (!currentPage) {
        currentPage = {
          pageIndex: 0,
          title: defaultTitle || "Section 1",
          description: defaultDescription || "",
          items: []
        };
        pages.push(currentPage);
      }
      currentPage.items.push(item);
    }
  });

  return pages.length > 0 ? pages : [{
    pageIndex: 0,
    title: defaultTitle || "Section 1",
    description: defaultDescription || "",
    items: []
  }];
};
