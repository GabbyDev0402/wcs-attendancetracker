/**
 * Pure rich-text HTML helpers shared by Student Diary, Vocabulary, and Teacher Feedback.
 * Zero browser-DOM or Firebase dependencies so Node unit tests can import directly.
 */

export function hasHtmlTags(value = "") {
  return /<[a-z][\s\S]*>/i.test(String(value || ""));
}

export function getRgbLuminance({ r = 0, g = 0, b = 0 } = {}) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Parse hex, rgb(), rgba(), or basic named CSS colors into { r, g, b, a },
 * including extracting color tokens inside CSS `background` shorthands.
 */
export function parseCssColorToRgb(value = "") {
  const s = String(value || "")
    .replace(/!important/gi, "")
    .trim()
    .toLowerCase();
  if (!s) return null;

  if (/\bwhite\b/.test(s)) return { r: 255, g: 255, b: 255, a: 1 };
  if (/\bblack\b/.test(s)) return { r: 0, g: 0, b: 0, a: 1 };
  if (/\btransparent\b/.test(s)) return { r: 0, g: 0, b: 0, a: 0 };

  const hexMatch = s.match(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgbMatch = s.match(
    /rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+%?))?\s*\)/
  );
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
    const g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
    const b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith("%") ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
    }
    return { r, g, b, a: Number.isFinite(a) ? a : 1 };
  }

  return null;
}

/**
 * Detect neutral white, near-white, or very bright pale web background tints pasted from websites.
 * Preserves intentional colored highlights (#ffff00, #facccc, #ffebcc, #cce8cc, #cce0f5, etc.).
 */
export function isNeutralWebBgColor(value = "") {
  const s = String(value || "")
    .replace(/!important/gi, "")
    .trim()
    .toLowerCase();
  if (!s) return false;
  if (["transparent", "white", "inherit", "initial", "unset", "none"].includes(s)) return true;

  const rgb = parseCssColorToRgb(s);
  if (!rgb) return false;
  if (rgb.a <= 0.05) return true;

  const maxC = Math.max(rgb.r, rgb.g, rgb.b);
  const minC = Math.min(rgb.r, rgb.g, rgb.b);
  const lum = getRgbLuminance(rgb);
  return lum >= 225 && maxC - minC <= 45;
}

/**
 * Detect neutral black / dark-charcoal web text colors pasted from light-mode websites.
 * Preserves intentional colored text (red, blue, green, purple, etc.).
 */
export function isNeutralWebTextColor(value = "") {
  const s = String(value || "")
    .replace(/!important/gi, "")
    .trim()
    .toLowerCase();
  if (!s) return false;
  if (["black", "inherit", "initial", "unset", "currentcolor"].includes(s)) return true;

  const rgb = parseCssColorToRgb(s);
  if (!rgb) return false;

  const maxC = Math.max(rgb.r, rgb.g, rgb.b);
  const minC = Math.min(rgb.r, rgb.g, rgb.b);
  return rgb.r <= 65 && rgb.g <= 65 && rgb.b <= 65 && maxC - minC <= 20;
}

function stripNeutralInlineStyles(styleValue = "") {
  let keptBgRgb = null;
  let hasExplicitColor = false;
  const cleanedParts = [];

  for (const rawDecl of String(styleValue || "").split(";")) {
    const decl = rawDecl.trim();
    if (!decl) continue;
    const colonIdx = decl.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();

    if (prop === "background-color" || prop === "background") {
      if (isNeutralWebBgColor(val)) {
        continue;
      }
      const parsedBg = parseCssColorToRgb(val);
      if (parsedBg) keptBgRgb = parsedBg;
      cleanedParts.push(decl);
      continue;
    }

    if (prop === "color") {
      if (isNeutralWebTextColor(val)) {
        continue;
      }
      hasExplicitColor = true;
      cleanedParts.push(decl);
      continue;
    }

    cleanedParts.push(decl);
  }

  // Guarantee readable contrast on any kept highlight background in both Day and Night mode
  if (keptBgRgb && !hasExplicitColor) {
    cleanedParts.push(
      getRgbLuminance(keptBgRgb) >= 150 ? "color: #0f172a" : "color: #f8fafc"
    );
  }

  return cleanedParts.join("; ");
}

/**
 * Strip dangerous tags/attributes and neutral pasted web background/text styles while preserving safe Quill formatting.
 */
export function sanitizeRichHtml(input = "") {
  let html = String(input || "").trim();
  if (!html) return "";

  // Remove dangerous elements along with their inner content
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|form|svg)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ""
  );
  // Remove self-closing / unclosed dangerous tags
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|form|input|button|meta|link|base)\b[^>]*\/?>/gi,
    ""
  );

  // Strip inline event handlers (onclick=..., onerror=..., etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Neutralize javascript:/vbscript:/data: URIs in href/src attributes
  html = html.replace(
    /\s(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*'|(?:javascript|vbscript|data):[^\s>]*)/gi,
    ' $1="#"'
  );

  // Strip neutral white/charcoal inline web paste styles while preserving intentional colors
  html = html.replace(/\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_match, dbl, sgl) => {
    const rawStyle = dbl !== undefined ? dbl : sgl || "";
    const filtered = stripNeutralInlineStyles(rawStyle);
    return filtered ? ` style="${filtered}"` : "";
  });

  // Ensure external links open safely in a new tab
  html = html.replace(/<a\b(?![^>]*\btarget\s*=)([^>]*)>/gi, '<a target="_blank" rel="noopener noreferrer"$1>');

  // Normalize non-breaking spaces so paragraphs wrap cleanly at word boundaries instead of mid-word
  html = html.replace(/&nbsp;|\u00a0/gi, " ");

  return html;
}

/**
 * Return true when rich HTML or plain text contains no visible characters.
 */
export function isRichTextEmpty(input = "") {
  const plain = String(input || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length === 0;
}

/**
 * Convert HTML or plain text to a clean single-line plain preview string.
 */
export function richTextToPlainPreview(input = "", maxLength = 140) {
  const raw = String(input || "")
    .replace(/<\s*br\s*\/?\s*>/gi, " ")
    .replace(/<\/\s*(p|div|li|blockquote|h[1-6])\s*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&bull;/gi, "•")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();

  if (!maxLength || raw.length <= maxLength) return raw;
  return `${raw.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}
