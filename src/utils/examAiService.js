import { auth } from "../firebase/config";
import { normalizeAiParsedBlocks } from "./examDraftParser";
import {
  compressImageForUpload,
  getMediaWorkerUrl,
  isMediaWorkerConfigured
} from "./mediaUploadService";

export { normalizeAiParsedBlocks };

const MAX_PDF_BYTES = 6 * 1024 * 1024; // 6 MB inline PDF limit
const AI_REQUEST_TIMEOUT_MS = 60000;
const AUTO_KEY_BATCH_SIZE = 12;

export function isExamAiAvailable() {
  return isMediaWorkerConfigured();
}

async function fetchJsonWithTimeout(url, options, timeoutMs = AI_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(
        `AI request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function getBearerHeaders() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Please sign in before using AI exam tools.");
  }
  const token = await user.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`
  };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Convert an uploaded PDF or image file into a compact base64 payload for the Worker AI endpoint.
 */
export async function fileToAiPayload(file) {
  if (!file) throw new Error("No file selected.");

  const fileName = String(file.name || "worksheet");
  const lower = fileName.toLowerCase();
  const rawType = String(file.type || "").toLowerCase();

  const isPdf = rawType === "application/pdf" || lower.endsWith(".pdf");
  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error("PDF is too large for AI scanning (max 6 MB).");
    }
    const buf = await file.arrayBuffer();
    return {
      fileBase64: arrayBufferToBase64(buf),
      fileMimeType: "application/pdf",
      fileName
    };
  }

  const isImage =
    rawType.startsWith("image/") || /\.(?:jpe?g|png|webp)$/i.test(lower);
  if (!isImage) {
    throw new Error("Unsupported file type for AI scan. Please upload a PDF, JPG, PNG, or WebP.");
  }

  const compressed = await compressImageForUpload(file, {
    maxWidth: 1800,
    quality: 0.85
  });
  if (compressed.size > MAX_PDF_BYTES) {
    throw new Error("Image is too large even after compression (max 6 MB).");
  }
  const mime =
    compressed.type && compressed.type !== "image/gif"
      ? compressed.type
      : "image/jpeg";
  const buf = await compressed.arrayBuffer();

  return {
    fileBase64: arrayBufferToBase64(buf),
    fileMimeType: mime,
    fileName
  };
}

/**
 * Parse a messy exam draft, PDF, or worksheet photo via the zero-billing Worker AI endpoint.
 */
export async function parseExamWithAi({
  draftText = "",
  file = null,
  fallbackTitle = "",
  autoSolveKeys = true
}) {
  if (!isExamAiAvailable()) {
    throw new Error("AI endpoint is not configured (VITE_MEDIA_WORKER_URL missing).");
  }

  const headers = await getBearerHeaders();
  const payload = {
    draftText: String(draftText || ""),
    fallbackTitle: String(fallbackTitle || ""),
    autoSolveKeys: Boolean(autoSolveKeys)
  };

  if (file) {
    const filePayload = await fileToAiPayload(file);
    payload.fileBase64 = filePayload.fileBase64;
    payload.fileMimeType = filePayload.fileMimeType;
  }

  const { response, data } = await fetchJsonWithTimeout(
    `${getMediaWorkerUrl()}/api/ai/parse-exam`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    },
    AI_REQUEST_TIMEOUT_MS
  );
  if (!response.ok) {
    throw new Error(data?.error || `AI parsing failed (${response.status}).`);
  }

  const questions = normalizeAiParsedBlocks(data?.blocks || []);
  return {
    title: String(data?.title || fallbackTitle || "").trim(),
    description: String(data?.description || "").trim(),
    questions,
    provider: data?.provider || "",
    model: data?.model || ""
  };
}

/**
 * Solve missing answer keys and brief explanations/rubrics for unkeyed exam items in batches.
 */
export async function autoKeyQuestionsWithAi({
  title = "",
  questions = [],
  onProgress
}) {
  if (!isExamAiAvailable()) {
    throw new Error("AI endpoint is not configured (VITE_MEDIA_WORKER_URL missing).");
  }

  const targets = (Array.isArray(questions) ? questions : []).filter((q) => {
    if (!q) return false;
    if ((q.type === "multipleChoice" || q.type === "checkboxes") && q.answerKeyMissing) {
      return true;
    }
    if (q.type === "identification" && !String(q.correctAnswer || "").trim()) {
      return true;
    }
    return false;
  });

  if (targets.length === 0) {
    throw new Error("All questions already have answer keys!");
  }

  const headers = await getBearerHeaders();
  const answersById = new Map();
  let lastProvider = "";
  let lastModel = "";
  let partialError = "";
  let doneCount = 0;

  onProgress?.({ done: 0, total: targets.length });

  for (let i = 0; i < targets.length; i += AUTO_KEY_BATCH_SIZE) {
    const chunk = targets.slice(i, i + AUTO_KEY_BATCH_SIZE);
    try {
      const { response, data } = await fetchJsonWithTimeout(
        `${getMediaWorkerUrl()}/api/ai/auto-key`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            title: String(title || ""),
            questions: chunk.map((q) => ({
              id: String(q.id),
              type: q.type,
              prompt: q.prompt || q.text || "",
              options: Array.isArray(q.options) ? q.options : []
            }))
          })
        },
        AI_REQUEST_TIMEOUT_MS
      );

      if (!response.ok) {
        throw new Error(data?.error || `AI auto-key failed (${response.status}).`);
      }

      lastProvider = data?.provider || lastProvider;
      lastModel = data?.model || lastModel;

      (Array.isArray(data?.answers) ? data.answers : []).forEach((ans) => {
        if (ans && ans.id !== undefined && ans.id !== null) {
          answersById.set(String(ans.id), ans);
        }
      });

      doneCount += chunk.length;
      onProgress?.({ done: doneCount, total: targets.length });
    } catch (err) {
      if (answersById.size === 0) {
        throw err;
      }
      partialError = err?.message || "Stopped partway due to a temporary rate limit.";
      break;
    }
  }

  return {
    answersById,
    provider: lastProvider,
    model: lastModel,
    partialError
  };
}
