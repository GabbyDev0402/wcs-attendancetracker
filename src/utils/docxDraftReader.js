import mammoth from "mammoth/mammoth.browser.js";
import { docxHtmlToStructuredText } from "./examDraftParser";

/**
 * Convert an uploaded draft filename (e.g. "1st_Quarterly_Exam.docx") into a clean fallback title.
 */
export function fileNameToSuggestedTitle(fileName = "") {
  return String(fileName || "")
    .replace(/\.(?:docx|txt|md)$/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extract structured plain text from an uploaded .docx, .txt, or .md exam draft file.
 * Runs 100% locally in the browser with zero server/AI calls.
 */
export async function extractDraftTextFromFile(file) {
  if (!file) {
    throw new Error("No file selected.");
  }

  const fileName = String(file.name || "draft");
  const lower = fileName.toLowerCase();
  const suggestedTitle = fileNameToSuggestedTitle(fileName);

  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    const text = await file.text();
    return {
      text: String(text || "").trim(),
      fileName,
      suggestedTitle
    };
  }

  if (lower.endsWith(".docx")) {
    const mammothApi = mammoth?.convertToHtml
      ? mammoth
      : mammoth?.default?.convertToHtml
      ? mammoth.default
      : null;

    if (!mammothApi) {
      throw new Error("Word (.docx) reader could not be initialized.");
    }

    const arrayBuffer = await file.arrayBuffer();
    const result = await mammothApi.convertToHtml({ arrayBuffer });
    const structured = docxHtmlToStructuredText(result?.value || "");
    if (!structured) {
      throw new Error(
        "No readable text found inside this .docx file. Try copy-pasting the questions directly."
      );
    }
    return {
      text: structured,
      fileName,
      suggestedTitle
    };
  }

  throw new Error(
    "Unsupported file type. Please upload a .docx or .txt file, or paste your draft directly."
  );
}
