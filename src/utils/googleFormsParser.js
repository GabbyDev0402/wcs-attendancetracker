/**
 * Pure URL & public Google Forms HTML parser (Zero Firebase / Vite env imports).
 */

let formBlockSeq = 1;
function nextFormBlockId() {
  formBlockSeq += 1;
  return Date.now() * 10 + (formBlockSeq % 100) + Math.floor(Math.random() * 1000);
}

/**
 * Normalize a Google Forms link or raw Form ID into { kind, formId, normalizedUrl }.
 */
export function parseGoogleFormUrl(rawInput = "") {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    return { kind: "empty", formId: null, normalizedUrl: "", error: "" };
  }

  // Raw Form ID pasted directly (e.g. "1pUMQafkO6K9uxeELux10SQvizCUnl4XoUdGl5mL8SSU")
  if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return {
      kind: "edit",
      formId: trimmed,
      normalizedUrl: `https://docs.google.com/forms/d/${trimmed}/edit`,
      error: ""
    };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    return {
      kind: "invalid",
      formId: null,
      normalizedUrl: "",
      error: "Please enter a valid URL or Google Form ID."
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      kind: "invalid",
      formId: null,
      normalizedUrl: "",
      error: "Google Forms links must use https://."
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "forms.gle") {
    return {
      kind: "public",
      formId: null,
      normalizedUrl: `https://forms.gle${parsed.pathname}`,
      error: ""
    };
  }

  if (host !== "docs.google.com" || !parsed.pathname.startsWith("/forms/")) {
    return {
      kind: "invalid",
      formId: null,
      normalizedUrl: "",
      error: "Please paste a valid Google Forms link (docs.google.com/forms/... or forms.gle/...)."
    };
  }

  // Public responder URL: /forms/d/e/<LONG_ID>/viewform
  if (/^\/forms\/d\/e\/[a-zA-Z0-9_-]+/i.test(parsed.pathname)) {
    return {
      kind: "public",
      formId: null,
      normalizedUrl: parsed.toString(),
      error: ""
    };
  }

  // Direct/edit Form ID URL: /forms/d/<FORM_ID>/...
  const editMatch = parsed.pathname.match(/^\/forms\/d\/([a-zA-Z0-9_-]{10,})(?:\/|$)/i);
  if (editMatch && editMatch[1] && editMatch[1] !== "e") {
    return {
      kind: "edit",
      formId: editMatch[1],
      normalizedUrl: parsed.toString(),
      error: ""
    };
  }

  return {
    kind: "public",
    formId: null,
    normalizedUrl: parsed.toString(),
    error: ""
  };
}

/**
 * Scan HTML after `marker` to extract the full JS array literal `[...]` safely,
 * respecting strings and backslash escapes so `];` inside text doesn't truncate it.
 */
export function extractJsArrayLiteralAfter(html = "", marker = "var FB_PUBLIC_LOAD_DATA_") {
  const source = String(html || "");
  const markerIdx = source.indexOf(marker);
  if (markerIdx === -1) return null;

  const eqIdx = source.indexOf("=", markerIdx);
  if (eqIdx === -1) return null;

  const startBracket = source.indexOf("[", eqIdx);
  if (startBracket === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = startBracket; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startBracket, i + 1);
      }
    }
  }

  return null;
}

function stripLeadingQuestionNumber(text = "") {
  return String(text || "")
    .replace(/^(?:(?:Question|Problem|Item|Exercise|Q)\s*)?\d+\s*[.):\-–—]\s+/i, "")
    .trim();
}

function parseChoiceList(rawChoices = []) {
  if (!Array.isArray(rawChoices)) return [];
  const opts = [];
  rawChoices.forEach((choice) => {
    if (!Array.isArray(choice)) return;
    const label = String(choice[0] ?? "").trim();
    const isOther = choice[4] === 1;
    if (label) {
      opts.push(label);
    } else if (isOther) {
      opts.push("Other");
    }
  });
  return opts;
}

/**
 * Parse raw FB_PUBLIC_LOAD_DATA_ array from a public Google Form HTML page
 * into WSI Portal exam blocks.
 */
export function parsePublicGoogleFormPayload(rawData) {
  const formBody = Array.isArray(rawData?.[1]) ? rawData[1] : [];
  const title = String(formBody?.[8] || rawData?.[3] || "Imported Google Form").trim();
  const description = String(formBody?.[0] || "").trim();
  const entries = Array.isArray(formBody?.[1]) ? formBody[1] : [];

  const questions = [];
  const warnings = [];
  let hasMediaNote = false;

  entries.forEach((entry) => {
    if (!Array.isArray(entry)) return;
    const typeCode = Number(entry[3]);
    const rawTitle = String(entry[1] || "").trim();
    const helpText = String(entry[2] || "").trim();
    const fieldSpecs = Array.isArray(entry[4]) ? entry[4] : [];

    // 8 = Section / Page Break
    if (typeCode === 8) {
      questions.push({
        type: "section",
        title: rawTitle || "Section",
        description: helpText,
        points: 0,
        required: false,
        answerKeyMissing: false
      });
      return;
    }

    // 6 = Title & Description (Info / Reading Passage)
    if (typeCode === 6) {
      questions.push({
        type: "info",
        title: rawTitle || "Instructions / Passage",
        content: helpText,
        points: 0,
        required: false,
        answerKeyMissing: false
      });
      return;
    }

    // 11 = Image, 12 = Video
    if (typeCode === 11 || typeCode === 12) {
      hasMediaNote = true;
      const kindLabel = typeCode === 11 ? "Form Image" : "Form Video";
      questions.push({
        type: "info",
        title: rawTitle ? `[${kindLabel}: ${rawTitle}]` : `[${kindLabel}]`,
        content:
          helpText ||
          "Embedded Google Forms media cannot be extracted from public viewform links. Use Direct Drive Script to preserve form images inside Google Docs.",
        points: 0,
        required: false,
        answerKeyMissing: false
      });
      return;
    }

    // 7 = Multiple Choice Grid / Checkbox Grid
    if (typeCode === 7) {
      questions.push({
        type: "section",
        title: rawTitle || "Matching / Grid Question",
        description: helpText,
        points: 0,
        required: false,
        answerKeyMissing: false
      });
      fieldSpecs.forEach((rowSpec) => {
        if (!Array.isArray(rowSpec)) return;
        const rowLabelRaw = Array.isArray(rowSpec[3]) ? rowSpec[3][0] : rowSpec[3];
        const rowLabel = String(rowLabelRaw || "").trim() || "Grid Row";
        const cols = parseChoiceList(rowSpec[1]);
        const isCheckboxGrid = Array.isArray(rowSpec[11]) && rowSpec[11][0] === 1;
        questions.push({
          type: isCheckboxGrid ? "checkboxes" : "multipleChoice",
          prompt: rowLabel,
          options: cols.length > 0 ? cols : ["Column 1", "Column 2"],
          points: 1,
          required: rowSpec[2] === 1,
          answerKeyMissing: true
        });
      });
      return;
    }

    const firstSpec = Array.isArray(fieldSpecs[0]) ? fieldSpecs[0] : [];
    const required = firstSpec[2] === 1;
    const basePrompt = stripLeadingQuestionNumber(rawTitle) || rawTitle || "Untitled Question";
    const fullPrompt = helpText ? `${basePrompt}\n${helpText}` : basePrompt;

    // 0 = Short Answer
    if (typeCode === 0) {
      questions.push({
        type: "identification",
        prompt: fullPrompt,
        points: 1,
        required,
        correctAnswer: "",
        answerKeyMissing: true
      });
      return;
    }

    // 1 = Paragraph / Essay
    if (typeCode === 1) {
      questions.push({
        type: "essay",
        prompt: fullPrompt,
        points: 5,
        required,
        answerKeyMissing: false
      });
      return;
    }

    // 2 = Multiple Choice, 3 = Dropdown
    if (typeCode === 2 || typeCode === 3) {
      const options = parseChoiceList(firstSpec[1]);
      questions.push({
        type: "multipleChoice",
        prompt: fullPrompt,
        options: options.length > 0 ? options : ["Option 1", "Option 2"],
        points: 1,
        required,
        answerKeyMissing: true
      });
      return;
    }

    // 4 = Checkboxes
    if (typeCode === 4) {
      const options = parseChoiceList(firstSpec[1]);
      questions.push({
        type: "checkboxes",
        prompt: fullPrompt,
        options: options.length > 0 ? options : ["Option 1", "Option 2"],
        points: 1,
        required,
        answerKeyMissing: true
      });
      return;
    }

    // 5 = Linear Scale
    if (typeCode === 5) {
      const options = parseChoiceList(firstSpec[1]);
      const lowHigh = Array.isArray(firstSpec[3]) ? firstSpec[3] : [];
      const lowLabel = String(lowHigh[0] || "").trim();
      const highLabel = String(lowHigh[1] || "").trim();
      const scaleNote =
        lowLabel || highLabel
          ? `\n(Scale: ${options[0] || "1"} = ${lowLabel || "Low"} to ${
              options[options.length - 1] || "5"
            } = ${highLabel || "High"})`
          : "";
      questions.push({
        type: "multipleChoice",
        prompt: `${fullPrompt}${scaleNote}`,
        options: options.length > 0 ? options : ["1", "2", "3", "4", "5"],
        points: 1,
        required,
        answerKeyMissing: true
      });
      return;
    }

    // 9 = Date, 10 = Time, 13 = File Upload
    if (typeCode === 9 || typeCode === 10 || typeCode === 13) {
      const suffix =
        typeCode === 9 ? "[Date]" : typeCode === 10 ? "[Time]" : "[File Upload]";
      questions.push({
        type: "identification",
        prompt: `${fullPrompt} ${suffix}`.trim(),
        points: 1,
        required,
        correctAnswer: "",
        answerKeyMissing: true
      });
      return;
    }

    // Fallback for any unfamiliar item type
    questions.push({
      type: "identification",
      prompt: fullPrompt,
      points: 1,
      required,
      correctAnswer: "",
      answerKeyMissing: true
    });
  });

  if (hasMediaNote) {
    warnings.push(
      "Embedded Form images/videos are noted as placeholders because public Google Form pages do not expose Quiz images cleanly. Use Direct Drive Script to preserve images."
    );
  }

  return {
    title,
    description,
    questions,
    warnings
  };
}

/**
 * Normalize parsed Google Form blocks into LiveCardEditor question items.
 */
export function normalizeFetchedFormQuestions(rawQuestions = []) {
  return (Array.isArray(rawQuestions) ? rawQuestions : []).map((q) => {
    const id = nextFormBlockId();
    const type = q?.type || "multipleChoice";
    if (type === "section") {
      return {
        id,
        type: "section",
        title: String(q.title || "Section").trim(),
        description: String(q.description || "").trim(),
        points: 0,
        required: false,
        answerKeyMissing: false
      };
    }
    if (type === "info") {
      return {
        id,
        type: "info",
        title: String(q.title || "Passage").trim(),
        content: String(q.content || "").trim(),
        points: 0,
        required: false,
        answerKeyMissing: false
      };
    }
    const prompt = String(q.prompt || q.text || "").trim();
    const options =
      Array.isArray(q.options) && q.options.length > 0
        ? q.options.map((o) => String(o || "").trim()).filter(Boolean)
        : ["Option 1", "Option 2"];

    return {
      id,
      type,
      text: prompt,
      prompt,
      points: Number(q.points) || (type === "essay" ? 5 : 1),
      required: q.required !== false,
      options: type === "multipleChoice" || type === "checkboxes" ? options : [""],
      correctOptionIndex: 0,
      correctOptionIndices: [],
      correctAnswer: String(q.correctAnswer || ""),
      rationale: "",
      rubric: "",
      minWordCount: 50,
      vocabularyPairs: [{ id: `f-vp-${id}`, word: "", definition: "" }],
      answerKeyMissing: type !== "essay",
      aiKeyGenerated: false
    };
  });
}
