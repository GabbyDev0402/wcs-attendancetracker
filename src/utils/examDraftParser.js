/**
 * Pure rule-based Exam & Quiz Draft Parser (zero AI, zero DOM/Firebase dependencies).
 * Converts organized .docx HTML or plain text drafts into WSI Portal Quiz JSON.
 */

export const SAMPLE_EXAM_DRAFT_TEXT = `Title: Unit 2 Check-Up Quiz
Description: Answer every question carefully. Choose the best answer for Multiple Choice items and write complete sentences for the Essay.

Section 1: Multiple Choice
Directions: Select the best answer for each item.

1. Which planet is known as the Red Planet? (1 pt)
A. Venus
*B. Mars
C. Jupiter
D. Saturn
Explanation: Iron oxide on the Martian surface gives Mars its reddish color.

2. Select all prime numbers below: [Checkboxes] (2 pts)
A. 2
B. 4
C. 5
D. 9
Answer: A, C

Section 2: Short Answer & Essay

3. What is the chemical symbol for water? [Short Answer] (2 pts)
Answer: H2O

[Text]
Reading Passage: Photosynthesis
Plants convert sunlight, water, and carbon dioxide into glucose and oxygen using chlorophyll inside their chloroplasts.

4. Explain in your own words why photosynthesis is essential for life on Earth. [Essay] (10 pts)
Rubric: Must mention oxygen production and food chain energy transfer.`;

const SUPERSCRIPT_MAP = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "(": "⁽",
  ")": "⁾"
};

const SUBSCRIPT_MAP = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋"
};

function decodeHtmlEntities(str = "") {
  return String(str || "")
    .replace(/&nbsp;|\u00a0/gi, " ")
    .replace(/&bull;/gi, "•")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTagsPlain(html = "") {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<\s*sup[^>]*>([\s\S]*?)<\s*\/\s*sup\s*>/gi, (_, inner) => {
        const plain = inner.replace(/<[^>]*>/g, "").trim();
        if (!plain) return "";
        const mapped = Array.from(plain)
          .map((ch) => SUPERSCRIPT_MAP[ch] || null);
        return mapped.every(Boolean) ? mapped.join("") : `^${plain}`;
      })
      .replace(/<\s*sub[^>]*>([\s\S]*?)<\s*\/\s*sub\s*>/gi, (_, inner) => {
        const plain = inner.replace(/<[^>]*>/g, "").trim();
        if (!plain) return "";
        const mapped = Array.from(plain).map((ch) => SUBSCRIPT_MAP[ch] || ch);
        return mapped.join("");
      })
      .replace(/<\s*br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  );
}

function isPredominantlyEmphasized(liHtml = "") {
  const withoutNested = String(liHtml || "").replace(/<(ol|ul)\b[\s\S]*$/i, "");
  const totalPlain = stripTagsPlain(withoutNested).trim();
  if (!totalPlain) return false;

  // Match bold, underline, highlight (<mark>), and inline style highlights/bold/underline
  const strippedEmph = withoutNested
    .replace(/<\s*(strong|b|u|mark)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, " ")
    .replace(
      /<\s*span\b[^>]*style\s*=\s*["'][^"']*(?:font-weight\s*:\s*(?:bold|[6-9]00)|text-decoration\s*:\s*underline|background(?:-color)?\s*:\s*(?!transparent\b|none\b|inherit\b|#fff(?:fff)?\b|white\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))[^;"']+)[^"']*["'][^>]*>([\s\S]*?)<\s*\/\s*span\s*>/gi,
      " "
    );

  const unemphasizedPlain = stripTagsPlain(strippedEmph).replace(/\s+/g, "").trim();
  const totalCompact = totalPlain.replace(/\s+/g, "");
  if (!totalCompact) return false;

  const emphasizedChars = Math.max(0, totalCompact.length - unemphasizedPlain.length);
  return emphasizedChars > 0 && emphasizedChars / totalCompact.length >= 0.85;
}

/**
 * Convert HTML (e.g., from mammoth.convertToHtml on a .docx file) into clean structured text
 * with numbered questions, lettered options, and bold/underlined answer detection.
 */
export function docxHtmlToStructuredText(html = "") {
  if (!html) return "";

  // First handle nested <ol>/<ul> lists deterministically by scanning tokens
  const tokenRegex = /<\/?(ol|ul|li)\b[^>]*>/gi;
  const listStack = [];
  const liBufferStack = [];
  let output = "";
  let lastIdx = 0;
  let match;

  const appendText = (chunk) => {
    if (liBufferStack.length > 0) {
      liBufferStack[liBufferStack.length - 1].raw += chunk;
    } else {
      output += chunk;
    }
  };

  while ((match = tokenRegex.exec(html)) !== null) {
    appendText(html.slice(lastIdx, match.index));
    lastIdx = tokenRegex.lastIndex;

    const fullTag = match[0];
    const tagName = match[1].toLowerCase();
    const isClosing = fullTag.startsWith("</");

    if (tagName === "ol" || tagName === "ul") {
      if (!isClosing) {
        listStack.push({ type: tagName, count: 0 });
      } else {
        listStack.pop();
        if (listStack.length === 0) {
          output += "\n";
        }
      }
    } else if (tagName === "li") {
      if (!isClosing) {
        const currentList = listStack[listStack.length - 1];
        if (currentList) currentList.count += 1;
        liBufferStack.push({
          raw: "",
          depth: listStack.length,
          listType: currentList?.type || "ul",
          rootListType: listStack[0]?.type || "ul",
          index: currentList?.count || 1
        });
      } else {
        const item = liBufferStack.pop();
        if (item) {
          const cleanHtml = item.raw.replace(/^(?:\s*<\s*p[^>]*>)|(?:<\s*\/\s*p\s*>\s*)$/gi, "");
          const plain = stripTagsPlain(cleanHtml).replace(/[^\S\n]+/g, " ").trim();
          const emphasized = isPredominantlyEmphasized(cleanHtml);
          let line = "";
          if (item.depth === 1 && item.listType === "ol") {
            const alreadyNumbered =
              /^(?:(?:Question|Problem|Item|Exercise)\s+|Q)?\d+\s*[.):]|^(?:Section|Part)\b/i.test(
                plain
              );
            line = alreadyNumbered ? plain : `${item.index}. ${plain}`;
          } else if (item.depth === 1 && item.listType === "ul") {
            const alreadyLetteredOpt = /^(?:\*\s*)?(?:\([A-Ha-h]\)|[A-Ha-h][.)])\s+/.test(plain);
            const alreadyBulleted = /^[•●◦▪■▸►\-–—]\s+/.test(plain);
            if (alreadyLetteredOpt) {
              line = emphasized && !plain.startsWith("*") ? `*${plain}` : plain;
            } else if (alreadyBulleted) {
              line = plain;
            } else if (plain) {
              line = `• ${plain}`;
            }
          } else if (item.depth >= 2) {
            if (item.listType === "ul" && item.rootListType === "ul") {
              const alreadyBulleted = /^[•●◦▪■▸►\-–—]\s+/.test(plain);
              line = alreadyBulleted ? plain : plain ? `• ${plain}` : "";
            } else {
              const letter = String.fromCharCode(64 + Math.min(26, Math.max(1, item.index)));
              const alreadyLettered = /^(?:\*\s*)?\(?[A-Ha-h][.)]/i.test(plain);
              if (alreadyLettered) {
                line = emphasized && !plain.startsWith("*") ? `*${plain}` : plain;
              } else {
                line = `${emphasized ? "*" : ""}${letter}. ${plain}`;
              }
            }
          } else {
            line = plain;
          }
          if (line) {
            const prefix = "\n";
            if (liBufferStack.length > 0) {
              liBufferStack[liBufferStack.length - 1].raw += `${prefix}${line}`;
            } else {
              output += `${prefix}${line}`;
            }
          }
        }
      }
    }
  }
  appendText(html.slice(lastIdx));

  // Flush any unclosed fragments cleanly
  while (liBufferStack.length > 0) {
    const item = liBufferStack.pop();
    const plain = stripTagsPlain(item.raw).trim();
    if (plain) output += `\n${plain}`;
  }

  // Mark predominantly bold/underlined/highlighted option paragraphs (e.g., <p><strong>B) Answer</strong></p>)
  output = output.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, innerHtml) => {
    const segments = String(innerHtml || "").split(/<\s*br\s*\/?\s*>/gi);
    const processed = segments.map((seg) => {
      const plain = stripTagsPlain(seg).replace(/[^\S\n]+/g, " ").trim();
      if (
        plain &&
        /^(?:\([A-Ha-h]\)|[A-Ha-h][.)])\s+.+/.test(plain) &&
        !plain.startsWith("*") &&
        isPredominantlyEmphasized(seg)
      ) {
        return `*${seg}`;
      }
      return seg;
    });
    return `\n${processed.join("<br />")}\n`;
  });

  const structured = stripTagsPlain(
    output
      .replace(/<\/\s*(?:p|div|h[1-6]|tr)\s*>/gi, "\n")
      .replace(/<\s*(?:td|th)\b[^>]*>/gi, "  ")
      .replace(/<\s*br\s*\/?\s*>/gi, "\n")
  );

  return structured
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function detectSectionTypeHint(sectionTitle = "") {
  const s = String(sectionTitle || "").toLowerCase();
  if (/checkbox|multi[-\s]?select/.test(s)) return "checkboxes";
  if (/multiple\s*choice|\bmc\b/.test(s)) return "multipleChoice";
  if (/identification|short\s*answer|fill[-\s]?in/.test(s)) return "identification";
  if (
    /essay|open[-\s]?ended|free\s*response|constructed|written|step[-\s]?by[-\s]?step|problem\s*solving|long\s*answer|paragraph|challenges?/.test(
      s
    )
  ) {
    return "essay";
  }
  return null;
}

function extractQuestionTagsAndPoints(rawPrompt = "") {
  let text = String(rawPrompt || "").trim();
  let points = null;
  let explicitType = null;
  let required = true;

  // Points patterns like "(2 pts)", "[5 points]", "(1 pt)"
  const ptsRegex = /[\[(]\s*(\d+)\s*(?:pts?|points?)\s*[\])]/gi;
  let ptsMatch;
  while ((ptsMatch = ptsRegex.exec(text)) !== null) {
    const val = parseInt(ptsMatch[1], 10);
    if (val > 0) points = val;
  }
  text = text.replace(ptsRegex, " ");

  const typePatterns = [
    { re: /[\[(]\s*(?:multiple\s*choice|mc)\s*[\])]/gi, type: "multipleChoice" },
    { re: /[\[(]\s*(?:checkboxes?|multi[-\s]?select|select\s+all(?:\s+that\s+apply)?)\s*[\])]/gi, type: "checkboxes" },
    { re: /[\[(]\s*(?:short\s*answer|identification|fill\s+in(?:\s+the\s+blank)?|id)\s*[\])]/gi, type: "identification" },
    { re: /[\[(]\s*(?:essay|paragraph|long\s*answer)\s*[\])]/gi, type: "essay" }
  ];

  for (const pat of typePatterns) {
    if (pat.re.test(text)) {
      explicitType = pat.type;
      text = text.replace(pat.re, " ");
    }
  }

  const optRegex = /[\[(]\s*optional\s*[\])]/gi;
  if (optRegex.test(text)) {
    required = false;
    text = text.replace(optRegex, " ");
  }

  return {
    text: text.replace(/\s+/g, " ").trim(),
    points,
    explicitType,
    required
  };
}

function cleanOptionText(rawOpt = "") {
  let text = String(rawOpt || "").trim();
  let isMarkedCorrect = false;

  if (/^(?:\*\s*|✓\s*|✔\s*)/.test(text)) {
    isMarkedCorrect = true;
    text = text.replace(/^(?:\*\s*|✓\s*|✔\s*)+/, "").trim();
  }
  if (/(?:\s*\*|\s*✓|\s*✔|\s*[\[(]\s*correct\s*[\])])$/i.test(text)) {
    isMarkedCorrect = true;
    text = text.replace(/(?:\s*\*|\s*✓|\s*✔|\s*[\[(]\s*correct\s*[\])])$/i, "").trim();
  }

  return { text, isMarkedCorrect };
}

function resolveOptionIndicesFromAnswerKey(answerStr = "", options = []) {
  const clean = String(answerStr || "").trim();
  if (!clean || options.length === 0) return [];

  // Match option text verbatim if single full-text answer matches an option
  const lowerClean = clean.toLowerCase();
  const exactTextIdx = options.findIndex((o) => o.toLowerCase() === lowerClean);
  if (exactTextIdx !== -1) return [exactTextIdx];

  // Parse comma / & / "and" / space separated single-letter tokens (e.g. "B", "A, C", "A & D")
  const tokens = clean
    .replace(/\band\b/gi, ",")
    .split(/[\s,;/&]+/)
    .map((t) => t.replace(/[.)]/g, "").trim().toUpperCase())
    .filter(Boolean);

  if (tokens.length > 0 && tokens.every((t) => /^[A-H]$/.test(t))) {
    const indices = tokens
      .map((t) => t.charCodeAt(0) - 65)
      .filter((idx) => idx >= 0 && idx < options.length);
    return Array.from(new Set(indices)).sort((a, b) => a - b);
  }

  return [];
}

function extractOptionKeyAndNote(raw = "", options = []) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { indices: [], note: "" };

  const direct = resolveOptionIndicesFromAnswerKey(trimmed, options);
  if (direct.length > 0) return { indices: direct, note: "" };

  const m = trimmed.match(
    /^([A-Ha-h](?:\s*(?:,|&|\band\b)\s*[A-Ha-h])*)\s*(?:[.):\-–—(]\s*(.+?)\s*\)?)?$/i
  );
  if (m) {
    const indices = resolveOptionIndicesFromAnswerKey(m[1], options);
    return { indices, note: (m[2] || "").trim() };
  }

  return { indices: [], note: "" };
}

/**
 * Parse an organized teacher exam/quiz draft into WSI Portal Quiz JSON + diagnostics.
 */
export function parseExamDraftText(rawText = "", options = {}) {
  const { fallbackTitle = "" } = options || {};
  const lines = String(rawText || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");

  const baseId = Date.now();
  let seqCounter = 1;
  const nextId = () => baseId + seqCounter++ * 10;

  let title = "";
  let description = "";
  const blocks = [];
  const warnings = [];
  const answerKeyMap = new Map();

  let activeSectionTypeHint = null;
  let activeSectionBlock = null;
  let activeInfoBlock = null;
  let activeQuestion = null;
  let readingHeaderDesc = false;
  let inAnswerKeyMode = false;
  let activeAnswerKeyNum = null;

  const finalizeActiveQuestion = () => {
    if (!activeQuestion) return;
    const q = activeQuestion;
    activeQuestion = null;

    const cleanPrompt = q.textLines.join("\n").trim();
    const hasOptions = q.options.length >= 2;
    const hasBulletSubParts = q.textLines.some((l) =>
      /^[•●◦▪■▸►\-–—]\s+/.test(l)
    );
    const baseQuestion = {
      id: nextId(),
      type: "multipleChoice",
      text: cleanPrompt,
      prompt: cleanPrompt,
      points: q.explicitPoints ?? 1,
      required: q.required,
      rationale: q.rationale || "",
      options: [""],
      correctOptionIndex: 0,
      correctOptionIndices: [0],
      correctAnswer: "",
      vocabularyPairs: [{ id: `t-vp-${nextId()}`, word: "", definition: "" }],
      rubric: q.rubric || "",
      minWordCount: q.minWordCount || 50,
      title: "",
      description: "",
      content: "",
      answerKeyMissing: false,
      sourceNum: q.num
    };

    if (hasOptions) {
      const keyIndices = resolveOptionIndicesFromAnswerKey(q.rawAnswerKey, q.options);
      const mergedIndices = Array.from(new Set([...q.markedIndices, ...keyIndices])).sort(
        (a, b) => a - b
      );
      const isMulti =
        q.explicitType === "checkboxes" || mergedIndices.length > 1;

      baseQuestion.options = q.options;
      if (isMulti) {
        baseQuestion.type = "checkboxes";
        baseQuestion.correctOptionIndices =
          mergedIndices.length > 0 ? mergedIndices : [0];
      } else {
        baseQuestion.type = "multipleChoice";
        baseQuestion.correctOptionIndex =
          mergedIndices.length > 0 ? mergedIndices[0] : 0;
      }

      baseQuestion.answerKeyMissing = mergedIndices.length === 0;
    } else {
      let resolvedType = q.explicitType;
      if (!resolvedType || resolvedType === "multipleChoice" || resolvedType === "checkboxes") {
        if (q.rubric) {
          resolvedType = "essay";
        } else if (q.rawAnswerKey) {
          resolvedType = "identification";
        } else if (
          activeSectionTypeHint === "essay" ||
          activeSectionTypeHint === "identification"
        ) {
          resolvedType = activeSectionTypeHint;
        } else if (
          q.isWrittenProblem ||
          hasBulletSubParts ||
          (q.explicitPoints !== null && q.explicitPoints >= 3 && !q.rawAnswerKey) ||
          /\b(explain|discuss|describe|elaborate|write\s+(?:a\s+)?(?:short\s+)?(?:essay|paragraph)|why\s+do\s+you\s+think|compare\s+and\s+contrast|in\s+your\s+own\s+words|show\s+your\s+work|step[-\s]?by[-\s]?step|evaluate\s+this|justify|prove)\b/i.test(
            cleanPrompt
          )
        ) {
          resolvedType = "essay";
        } else {
          resolvedType = "identification";
        }
      }

      baseQuestion.type = resolvedType;
      if (resolvedType === "essay") {
        baseQuestion.points = q.explicitPoints ?? 5;
      } else {
        baseQuestion.type = "identification";
        baseQuestion.points = q.explicitPoints ?? 1;
        baseQuestion.correctAnswer = q.rawAnswerKey || "";
        baseQuestion.answerKeyMissing = !baseQuestion.correctAnswer;
      }
    }

    blocks.push(baseQuestion);
  };

  const finalizeActiveInfo = () => {
    if (!activeInfoBlock) return;
    const cleanTitle = activeInfoBlock.title || "";
    const cleanContent = activeInfoBlock.lines.join("\n").trim();
    activeInfoBlock = null;
    if (!cleanTitle && !cleanContent) return;
    blocks.push({
      id: nextId(),
      type: "info",
      title: cleanTitle,
      content: cleanContent,
      points: 0,
      required: false
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      readingHeaderDesc = false;
      if (activeInfoBlock && activeInfoBlock.lines.length > 0) {
        finalizeActiveInfo();
      }
      continue;
    }

    // Strip standalone Word paper-exam writing lines / dividers (keep inline math blanks like "1 / ___ = ___")
    if (/^[_\-–—.…\s]{4,}$/.test(line)) {
      continue;
    }

    const isBulletLine = /^[•●◦▪■▸►\-–—]\s+/.test(line);

    // End-of-document Answer Key header detection
    const answerKeyHeaderMatch = !isBulletLine
      ? line.match(
          /^(?:(?:PART|SECTION)\s+[IVXLC\dA-Z]+\s*[:.\-–—]?\s*)?(?:TEACHER['’]?S?\s+)?(?:ANSWER\s+KEY|KEY\s+TO\s+CORRECTION|ANSWERS\s+KEY|MARKING\s+SCHEME|SOLUTIONS?\s+KEY)(?:\s*[:(\-–—].*)?$/i
        )
      : null;
    if (answerKeyHeaderMatch) {
      finalizeActiveQuestion();
      finalizeActiveInfo();
      readingHeaderDesc = false;
      inAnswerKeyMode = true;
      activeAnswerKeyNum = null;
      continue;
    }

    // Consume Answer Key entries without creating student questions or sections
    if (inAnswerKeyMode) {
      const isAkSubSection =
        /^(?:Section|Part)\s+(?:[IVXLC]+|\d+|[A-Z])(?:\s*[:.\-–—]\s*|\s+).+$/i.test(line) ||
        /^(I{1,3}|IV|V|VI{0,3}|IX|X)\.\s+[A-Z]/.test(line);
      if (isAkSubSection) {
        activeAnswerKeyNum = null;
        continue;
      }

      // Multi-pair row, e.g. "1. B  2. C  3. A" or "1-B  2-C"
      const multiPairRegex =
        /(?:^|[\s|,;]+)(?:Q)?(\d{1,3})\s*[.):\-–—]\s*([A-Ha-h])(?=[.)]?(?:$|[\s|,;]))/g;
      const multiPairs = [];
      let mp;
      while ((mp = multiPairRegex.exec(line)) !== null) {
        multiPairs.push({
          num: parseInt(mp[1], 10),
          letter: mp[2].toUpperCase()
        });
      }
      if (multiPairs.length >= 2) {
        multiPairs.forEach((pair) => {
          answerKeyMap.set(pair.num, { raw: pair.letter, extraLines: [] });
        });
        activeAnswerKeyNum = null;
        continue;
      }

      const singleAkMatch = line.match(
        /^(?:(?:Question|Problem|Item|Exercise)\s+|Q)?(\d{1,3})\s*[.):\-–—]\s*(.*)$/i
      );
      if (singleAkMatch) {
        const akNum = parseInt(singleAkMatch[1], 10);
        activeAnswerKeyNum = akNum;
        answerKeyMap.set(akNum, {
          raw: singleAkMatch[2].trim(),
          extraLines: []
        });
        continue;
      }

      if (activeAnswerKeyNum !== null && answerKeyMap.has(activeAnswerKeyNum)) {
        answerKeyMap.get(activeAnswerKeyNum).extraLines.push(line);
      }
      continue;
    }

    // Top-level Title before first question
    if (!title && blocks.length === 0 && !activeQuestion && !activeInfoBlock) {
      const titleMatch = line.match(/^(?:Quiz|Exam|Assignment)?\s*Title\s*:\s*(.+)$/i);
      if (titleMatch) {
        title = titleMatch[1].trim();
        readingHeaderDesc = false;
        continue;
      }
    }

    // Description / Directions line
    const descMatch = line.match(/^(?:Description|Directions?|Instructions?)\s*:\s*(.*)$/i);
    if (descMatch && !activeQuestion && !activeInfoBlock) {
      const val = descMatch[1].trim();
      if (activeSectionBlock && !activeSectionBlock.hasQuestionsYet) {
        activeSectionBlock.description = activeSectionBlock.description
          ? `${activeSectionBlock.description}\n${val}`.trim()
          : val;
      } else {
        description = description ? `${description}\n${val}`.trim() : val;
        readingHeaderDesc = true;
      }
      continue;
    }

    // Text / Reading Passage block start
    const infoMatch = line.match(
      /^(?:\[(?:Text|Passage|Info)\]|(?:Reading\s+)?Passage\s*:|Info\s*:)\s*(.*)$/i
    );
    if (infoMatch) {
      const nextInfoTitle = infoMatch[1].replace(/^Reading\s+Passage\s*:\s*/i, "").trim();
      if (activeInfoBlock && !activeInfoBlock.title && activeInfoBlock.lines.length === 0) {
        activeInfoBlock.title = nextInfoTitle;
        continue;
      }
      finalizeActiveQuestion();
      finalizeActiveInfo();
      activeInfoBlock = {
        title: nextInfoTitle,
        lines: []
      };
      readingHeaderDesc = false;
      continue;
    }

    // If inside an active question, check Option lines (e.g. "C. Jupiter") BEFORE Roman-numeral section detection
    const optionCandidate = activeQuestion
      ? line.match(/^(\*\s*)?(?:\(([A-Ha-h])\)|([A-Ha-h])[.)])\s+(.+)$/)
      : null;
    if (optionCandidate && activeQuestion) {
      const hasStarPrefix = Boolean(optionCandidate[1]);
      const cleaned = cleanOptionText(optionCandidate[4]);
      const idx = activeQuestion.options.length;
      activeQuestion.options.push(cleaned.text);
      if (hasStarPrefix || cleaned.isMarkedCorrect) {
        activeQuestion.markedIndices.push(idx);
      }
      continue;
    }

    // Section Header detection (explicit "Section/Part ..." OR standalone Roman numeral like "I." / "II." when not inside options)
    // Never classify bullet items or sub-parts inside an active written question (e.g. "Part A (1 Point...): ...") as Page Break sections
    const isSubPartInQuestion = Boolean(
      activeQuestion &&
        activeQuestion.options.length === 0 &&
        /^Part\s+[A-Z]\b/i.test(line) &&
        (/\(\s*\d+\s*(?:pts?|points?)/i.test(line) ||
          line.includes("?") ||
          activeQuestion.isWrittenProblem)
    );
    const explicitColonSection =
      !isBulletLine && !isSubPartInQuestion
        ? line.match(/^(?:Section|Part)\s+(?:[IVXLC]+|\d+|[A-Z])\s*[:.\-–—]\s*(.+)$/i)
        : null;
    const explicitSpaceSection =
      !isBulletLine &&
      !isSubPartInQuestion &&
      !activeQuestion &&
      !line.includes("?") &&
      line.length <= 80
        ? line.match(/^(?:Section|Part)\s+(?:[IVXLC]+|\d+|[A-Z])\s+(?!\()(.+)$/i)
        : null;
    const romanSectionMatch =
      !isBulletLine && !activeQuestion
        ? line.match(/^(I{1,3}|IV|V|VI{0,3}|IX|X)\.\s+([A-Z][A-Za-z0-9\s,&/\-–—():]+)$/)
        : null;
    const explicitSectionMatch = explicitColonSection || explicitSpaceSection;
    if (explicitSectionMatch || romanSectionMatch) {
      const sectionHeading = (
        explicitSectionMatch?.[1] ||
        romanSectionMatch?.[2] ||
        ""
      ).trim();
      finalizeActiveQuestion();
      finalizeActiveInfo();
      readingHeaderDesc = false;
      const secObj = {
        id: nextId(),
        type: "section",
        title: sectionHeading,
        description: "",
        points: 0,
        required: false,
        hasQuestionsYet: false
      };
      activeSectionTypeHint = detectSectionTypeHint(sectionHeading);
      activeSectionBlock = secObj;
      blocks.push(secObj);
      continue;
    }

    // Numbered Question start: "1. ...", "1) ...", "Q1: ...", "Question 1: ...", "Problem 36: ..."
    const prefixedQMatch = !isBulletLine
      ? line.match(
          /^(?:(?:Question|Problem|Item|Exercise)\s+|Q)(\d{1,3})\s*[.):\-–—]\s+(.+)$/i
        )
      : null;
    const bareQMatch = !isBulletLine
      ? line.match(/^(\d{1,3})\s*[.):]\s+(.+)$/)
      : null;
    const qStartMatch = prefixedQMatch || bareQMatch;
    if (qStartMatch) {
      finalizeActiveQuestion();
      finalizeActiveInfo();
      readingHeaderDesc = false;
      if (activeSectionBlock) activeSectionBlock.hasQuestionsYet = true;

      const parsedPrompt = extractQuestionTagsAndPoints(qStartMatch[2]);
      activeQuestion = {
        num: parseInt(qStartMatch[1], 10),
        isWrittenProblem: /^(?:Problem|Exercise)\b/i.test(line),
        textLines: parsedPrompt.text ? [parsedPrompt.text] : [],
        explicitPoints: parsedPrompt.points,
        explicitType: parsedPrompt.explicitType,
        required: parsedPrompt.required,
        options: [],
        markedIndices: [],
        rawAnswerKey: "",
        rationale: "",
        rubric: "",
        minWordCount: 50
      };
      continue;
    }

    // Auto-title detection from leading heading line (when no explicit "Title:" prefix exists)
    const isStudentMetaLine =
      /^(?:Student\s+)?(?:Name|Date|Score|Section|Grade|Class|Teacher|Instructor|Subject|Period|Time|Duration|Total\s+Points?)\s*:/i.test(
        line
      );
    if (
      !title &&
      !readingHeaderDesc &&
      !isBulletLine &&
      !isStudentMetaLine &&
      blocks.length === 0 &&
      !activeQuestion &&
      !activeInfoBlock &&
      line.length <= 140
    ) {
      title = line;
      continue;
    }

    // Inside active Reading Passage block
    if (activeInfoBlock) {
      if (!activeInfoBlock.title && /^Title\s*:\s*/i.test(line)) {
        activeInfoBlock.title = line.replace(/^Title\s*:\s*/i, "").trim();
      } else {
        activeInfoBlock.lines.push(line);
      }
      continue;
    }

    // Inside active Question
    if (activeQuestion) {
      // Metadata lines: Answer / Explanation / Rubric / Points / Min Words
      const ansMatch = line.match(/^(?:Correct\s+Answer|Answer\s+Key|Answer|Ans|Key)\s*[:\-]\s*(.+)$/i);
      if (ansMatch) {
        activeQuestion.rawAnswerKey = ansMatch[1].trim();
        continue;
      }

      const ratMatch = line.match(/^(?:Explanation|Rationale|Feedback)\s*:\s*(.+)$/i);
      if (ratMatch) {
        activeQuestion.rationale = ratMatch[1].trim();
        continue;
      }

      const rubMatch = line.match(/^(?:Rubric|Grading\s+Notes?)\s*:\s*(.+)$/i);
      if (rubMatch) {
        activeQuestion.rubric = rubMatch[1].trim();
        continue;
      }

      const ptsLineMatch = line.match(/^(?:Points?|Pts?)\s*:\s*(\d+)/i);
      if (ptsLineMatch) {
        activeQuestion.explicitPoints = parseInt(ptsLineMatch[1], 10) || activeQuestion.explicitPoints;
        continue;
      }

      // Option line: "*A. ...", "A. ...", "(A) ...", "a) ..."
      const optMatch = line.match(/^(\*\s*)?(?:\(([A-Ha-h])\)|([A-Ha-h])[.)])\s+(.+)$/);
      if (optMatch) {
        const hasStarPrefix = Boolean(optMatch[1]);
        const cleaned = cleanOptionText(optMatch[4]);
        const idx = activeQuestion.options.length;
        activeQuestion.options.push(cleaned.text);
        if (hasStarPrefix || cleaned.isMarkedCorrect) {
          activeQuestion.markedIndices.push(idx);
        }
        continue;
      }

      // Multi-line prompt continuation before options start
      if (activeQuestion.options.length === 0 && !activeQuestion.rawAnswerKey) {
        const isSubPartOrBullet =
          isBulletLine || /^(?:Part|Step)\s+[A-Za-z0-9]\b/i.test(line);
        if (isSubPartOrBullet || activeQuestion.explicitPoints !== null) {
          // Preserve bullet sub-parts ("• Part A (1 Point...)") and parent points intact
          activeQuestion.textLines.push(line);
        } else {
          const inlineMeta = extractQuestionTagsAndPoints(line);
          if (inlineMeta.points !== null) activeQuestion.explicitPoints = inlineMeta.points;
          if (inlineMeta.explicitType) activeQuestion.explicitType = inlineMeta.explicitType;
          if (!inlineMeta.required) activeQuestion.required = false;
          if (inlineMeta.text) activeQuestion.textLines.push(inlineMeta.text);
        }
        continue;
      }

      continue;
    }

    // Multiline header description continuation
    if (readingHeaderDesc) {
      description = description ? `${description}\n${line}` : line;
    }
  }

  finalizeActiveQuestion();
  finalizeActiveInfo();

  if (!title && fallbackTitle) {
    title = String(fallbackTitle).trim();
  }

  // Post-pass: Apply consolidated end-of-document Answer Key entries back to questions
  let answerKeyAppliedCount = 0;
  let seqNum = 0;
  const missingMc = [];
  const missingId = [];

  blocks.forEach((b) => {
    if (b.type === "section" || b.type === "info" || b.type === "image") return;
    seqNum += 1;

    const ak =
      (b.sourceNum ? answerKeyMap.get(b.sourceNum) : null) ||
      answerKeyMap.get(seqNum) ||
      null;

    if (ak) {
      const fullAkText = [ak.raw, ...(ak.extraLines || [])]
        .filter(Boolean)
        .join("\n")
        .trim();

      if (b.type === "multipleChoice" || b.type === "checkboxes") {
        const { indices, note } = extractOptionKeyAndNote(ak.raw, b.options);
        if (indices.length > 0) {
          if (indices.length > 1 || b.type === "checkboxes") {
            b.type = "checkboxes";
            b.correctOptionIndices = indices;
          } else {
            b.type = "multipleChoice";
            b.correctOptionIndex = indices[0];
          }
          b.answerKeyMissing = false;
          answerKeyAppliedCount += 1;
          const firstOptText = (b.options[indices[0]] || "").trim().toLowerCase();
          if (note && !b.rationale && note.toLowerCase() !== firstOptText) {
            b.rationale = note;
          }
        }
      } else if (b.type === "identification") {
        if (!b.correctAnswer && fullAkText) {
          b.correctAnswer = fullAkText;
          b.answerKeyMissing = false;
          answerKeyAppliedCount += 1;
        }
      } else if (b.type === "essay") {
        if (fullAkText) {
          b.rubric = b.rubric ? `${b.rubric}\n${fullAkText}` : fullAkText;
          answerKeyAppliedCount += 1;
        }
      }
    }

    if ((b.type === "multipleChoice" || b.type === "checkboxes") && b.answerKeyMissing) {
      missingMc.push({ num: b.sourceNum || seqNum, prompt: b.text });
    } else if (b.type === "identification" && !b.correctAnswer) {
      missingId.push({ num: b.sourceNum || seqNum, prompt: b.text });
    }
  });

  if (missingMc.length > 5) {
    warnings.push(
      `${missingMc.length} Multiple Choice / Checkbox questions have no answer key in this draft — choices will be left unmarked in Google Forms so Option A isn't falsely graded as correct.`
    );
  } else {
    missingMc.forEach((m) => {
      warnings.push(
        `Q${m.num} ("${m.prompt.slice(0, 42)}...") has no answer key marked — choices will export unmarked in Google Forms.`
      );
    });
  }

  if (missingId.length > 5) {
    warnings.push(
      `${missingId.length} Short Answer questions have no Answer key yet.`
    );
  } else {
    missingId.forEach((m) => {
      warnings.push(
        `Q${m.num} ("${m.prompt.slice(0, 42)}...") is Short Answer with no Answer key yet.`
      );
    });
  }

  // Strip internal helper properties before returning
  const questions = blocks.map((b) => {
    if (b.type === "section") {
      const { hasQuestionsYet, ...rest } = b;
      return rest;
    }
    const { sourceNum, ...rest } = b;
    return rest;
  });

  const byType = {
    multipleChoice: 0,
    checkboxes: 0,
    identification: 0,
    essay: 0,
    section: 0,
    info: 0
  };
  let questionCount = 0;
  let totalPoints = 0;

  questions.forEach((q) => {
    if (byType[q.type] !== undefined) byType[q.type] += 1;
    if (q.type !== "section" && q.type !== "info" && q.type !== "image") {
      questionCount += 1;
      totalPoints += Number(q.points) || 0;
    }
  });

  return {
    title,
    description,
    questions,
    stats: {
      totalBlocks: questions.length,
      questionCount,
      totalPoints,
      answerKeyAppliedCount,
      byType
    },
    warnings
  };
}

/**
 * Normalize raw blocks returned by an AI parser into deterministic WSI Quiz JSON items.
 */
export function normalizeAiParsedBlocks(rawBlocks = []) {
  const baseId = Date.now();
  let seq = 1;
  const nextId = () => baseId + seq++ * 10;

  return (Array.isArray(rawBlocks) ? rawBlocks : [])
    .filter((b) => b && typeof b === "object")
    .map((b) => {
      const id = nextId();
      const rawType = String(b.type || "").trim();

      if (rawType === "section") {
        return {
          id,
          type: "section",
          title: String(b.title || b.prompt || "Section").trim(),
          description: String(b.description || "").trim(),
          points: 0,
          required: false
        };
      }

      if (rawType === "info") {
        return {
          id,
          type: "info",
          title: String(b.title || "").trim(),
          content: String(b.content || b.description || "").trim(),
          points: 0,
          required: false
        };
      }

      const prompt = String(b.prompt || b.text || "").trim();
      const rawOptions = Array.isArray(b.options)
        ? b.options.map((o) => String(o || "").trim()).filter(Boolean)
        : [];

      let type = ["multipleChoice", "checkboxes", "identification", "essay"].includes(rawType)
        ? rawType
        : rawOptions.length >= 2
        ? "multipleChoice"
        : "identification";

      if ((type === "multipleChoice" || type === "checkboxes") && rawOptions.length === 0) {
        type = "identification";
      }

      const baseItem = {
        id,
        type,
        text: prompt,
        prompt,
        points: Number(b.points) > 0 ? Number(b.points) : type === "essay" ? 5 : 1,
        required: b.required !== false,
        rationale: String(b.rationale || "").trim(),
        options: [""],
        correctOptionIndex: 0,
        correctOptionIndices: [0],
        correctAnswer: "",
        vocabularyPairs: [{ id: `t-vp-${id}`, word: "", definition: "" }],
        rubric: String(b.rubric || "").trim(),
        minWordCount: 50,
        title: "",
        description: "",
        content: "",
        answerKeyMissing: false,
        aiKeyGenerated: false
      };

      if (type === "multipleChoice" || type === "checkboxes") {
        const opts = rawOptions.length >= 2 ? rawOptions : [rawOptions[0] || "Option 1", "Option 2"];
        const validIndices = Array.from(
          new Set(
            (Array.isArray(b.correctOptionIndices) ? b.correctOptionIndices : [])
              .map((n) => parseInt(n, 10))
              .filter((n) => !Number.isNaN(n) && n >= 0 && n < opts.length)
          )
        ).sort((a, b2) => a - b2);

        const isMulti = type === "checkboxes" || validIndices.length > 1;
        const missing = validIndices.length === 0 || b.keySource === "none";

        baseItem.type = isMulti ? "checkboxes" : "multipleChoice";
        baseItem.options = opts;
        baseItem.answerKeyMissing = missing;
        baseItem.aiKeyGenerated = !missing && b.keySource === "ai";

        if (isMulti) {
          baseItem.correctOptionIndices = !missing ? validIndices : [0];
          baseItem.correctOptionIndex = baseItem.correctOptionIndices[0];
        } else {
          baseItem.correctOptionIndex = !missing ? validIndices[0] : 0;
          baseItem.correctOptionIndices = [baseItem.correctOptionIndex];
        }
        return baseItem;
      }

      if (type === "identification") {
        const correctAnswer = String(b.correctAnswer || "").trim();
        const missing = !correctAnswer || b.keySource === "none";
        baseItem.correctAnswer = missing ? "" : correctAnswer;
        baseItem.answerKeyMissing = missing;
        baseItem.aiKeyGenerated = !missing && b.keySource === "ai";
        return baseItem;
      }

      // essay
      baseItem.type = "essay";
      baseItem.aiKeyGenerated = Boolean(baseItem.rubric) && b.keySource === "ai";
      return baseItem;
    });
}
