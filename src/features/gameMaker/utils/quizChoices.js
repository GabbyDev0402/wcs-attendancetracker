import { richTextToPlainPreview } from "../../../utils/richTextUtils.js";

export function plainToQuizHtml(text) {
  return text.split("\n").map((line) => "<p>" + (line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") || "<br>") + "</p>").join("");
}

export function quizHtml(text) {
  // Only the inline formats offered by the quiz toolbar and paragraph breaks.
  return text.replace(/<[^>]*>/g, (tag) => /^<\/?(?:p|br|strong|em|u|s|sub|sup)>$/i.test(tag) ? tag : "");
}

export function asRichQuestion(q) {
  if (q.richText) return q;
  return { ...q, richText: true, prompt: plainToQuizHtml(q.prompt),
    options: q.type === "true_false" ? q.options : q.options.map(plainToQuizHtml) };
}

export function choiceLines(text) {
  const lines = text.split(/\r?\n|\r/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const numbered = lines.every((line, i) => new RegExp(`^\\(?${i + 1}[.)]\\s+`).test(line));
  return lines.map((line) => {
    const item = line.replace(/^(?:[-•*▪]\s+|(?:\*\*)?\(?[A-D][.):](?:\*\*)?\s+)/i, "");
    return numbered ? item.replace(/^\(?\d+[.)]\s+/, "") : item;
  });
}

export function pasteChoices(question, start, lines) {
  if (lines.length > 4 - start) throw new Error(`Only ${4 - start} choices fit here. Paste fewer lines.`);
  const q = asRichQuestion(question);
  const options = [...q.options];
  lines.forEach((line, i) => { options[start + i] = plainToQuizHtml(line); });
  const images = options.map((_, i) => q.optionImages?.[i] ?? null);
  while (options.length > Math.max(2, start + lines.length) && !images.at(-1) && !richTextToPlainPreview(options.at(-1))) {
    options.pop();
    images.pop();
  }
  const keep = (i) => i < options.length && (i < start || i >= start + lines.length);
  return { ...q, options, optionImages: images, correctIndex: keep(q.correctIndex) ? q.correctIndex : null,
    ...(q.type === "multi_select" && { correctIndices: q.correctIndices.filter(keep) }) };
}

export function removeChoice(q, index) {
  const omit = (_, i) => i !== index;
  const shift = (i) => i > index ? i - 1 : i;
  return { options: q.options.filter(omit), optionImages: q.optionImages?.filter(omit) ?? q.options.filter(omit).map(() => null),
    correctIndex: q.correctIndex === index ? null : shift(q.correctIndex),
    ...(q.type === "multi_select" && { correctIndices: q.correctIndices.filter((i) => i !== index).map(shift) }) };
}
