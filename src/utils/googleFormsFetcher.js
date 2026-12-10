import { auth } from "../firebase/config";
import { getMediaWorkerUrl, isMediaWorkerConfigured } from "./mediaUploadService";
import {
  parseGoogleFormUrl,
  extractJsArrayLiteralAfter,
  parsePublicGoogleFormPayload,
  normalizeFetchedFormQuestions
} from "./googleFormsParser";

export {
  parseGoogleFormUrl,
  extractJsArrayLiteralAfter,
  parsePublicGoogleFormPayload,
  normalizeFetchedFormQuestions
};

const FORM_FETCH_TIMEOUT_MS = 20000;

export function isPublicFormFetchAvailable() {
  return isMediaWorkerConfigured();
}

/**
 * Fetch and parse a public Google Form via the WSI Cloudflare Worker proxy.
 */
export async function fetchPublicGoogleForm(rawUrl) {
  if (!isPublicFormFetchAvailable()) {
    throw new Error("Form fetch service is not configured (VITE_MEDIA_WORKER_URL missing).");
  }

  const parsedUrl = parseGoogleFormUrl(rawUrl);
  if (parsedUrl.kind === "empty" || parsedUrl.kind === "invalid") {
    throw new Error(parsedUrl.error || "Please paste a Google Forms URL.");
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error("Please sign in to fetch Google Forms.");
  }
  const token = await user.getIdToken();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FORM_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(`${getMediaWorkerUrl()}/api/forms/fetch-public`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ url: parsedUrl.normalizedUrl }),
      signal: controller.signal
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error || `Failed to fetch Google Form (${response.status}).`);
    }

    if (!data?.ok) {
      const err = new Error(
        data?.error || "Could not read this Google Form publicly."
      );
      err.requiresAuth = Boolean(data?.requiresAuth);
      err.formId = data?.formId || parsedUrl.formId || null;
      throw err;
    }

    return {
      ok: true,
      formId: data.formId || parsedUrl.formId || null,
      sourceUrl: data.sourceUrl || parsedUrl.normalizedUrl,
      title: String(data.title || "Imported Google Form").trim(),
      description: String(data.description || "").trim(),
      questions: normalizeFetchedFormQuestions(data.questions),
      warnings: Array.isArray(data.warnings) ? data.warnings : []
    };
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Fetching Google Form timed out. Please try again or use Direct Drive Script.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
