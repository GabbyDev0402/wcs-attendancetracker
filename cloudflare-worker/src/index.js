/**
 * ============================================================================
 * WSI Media Worker — Cloudflare Worker + R2 Storage + Daily Auto-Cleanup Cron
 * ============================================================================
 *
 * WHAT THIS FILE DOES:
 * A Cloudflare Worker is a tiny serverless program that runs close to your users
 * on Cloudflare's edge network. This single file handles TWO jobs for WSI:
 *
 *   1. `fetch(request, env, ctx)` — Runs whenever your React app calls it over HTTP:
 *      - `GET  /health`            -> Quick health check.
 *      - `GET  /media/<key>`       -> Streams an uploaded photo, PDF, or DOCX from R2.
 *      - `POST /api/upload`        -> Verifies the user's Firebase login token, checks
 *                                     file type/size, and saves the file into your R2
 *                                     bucket ("washingtonschool").
 *      - `GET  /api/admin/storage` -> Summarizes how much space avatars, task diagrams,
 *                                     and student submissions are using in R2.
 *      - `POST /api/admin/cleanup` -> Manually runs the expired-submission cleaner.
 *
 *   2. `scheduled(event, env, ctx)` — Runs AUTOMATICALLY on a timer ("Cron Trigger"):
 *      - Configured in Cloudflare to run once a day at 2:00 AM Manila time (`0 18 * * *` UTC).
 *      - Scans ONLY the `submissions/` folder in R2, checks each file's `expiresAt`
 *        metadata (set to Term End Date + 14 days), and deletes expired student files
 *        so your account stays well inside Cloudflare's free 10 GB tier!
 *      - NEVER deletes `avatars/` (profile photos) or `task-media/` (quiz diagrams).
 */

// ----------------------------------------------------------------------------
// 1. SECURITY & ALLOWED ORIGINS (CORS)
// ----------------------------------------------------------------------------
// Only websites in this list (plus any extra URLs in env.ALLOWED_ORIGINS) can
// call upload or admin endpoints from a browser.
const DEFAULT_ALLOWED_ORIGINS = [
  "https://wcsattendancetracker.netlify.app",
  "http://localhost:5173",
  "http://localhost:4173"
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB for images
const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB for PDF & DOCX

const IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

const DOC_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

const EXT_FROM_MIME = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx"
};

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const extraOrigins = String(env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedSet = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extraOrigins]);

  // Allow any *.netlify.app preview deploy for this school, local dev ports, or exact allowlisted origins
  const isNetlifyPreview =
    origin.startsWith("https://") &&
    origin.endsWith(".netlify.app") &&
    origin.includes("wcsattendancetracker");
  const isLocalDev = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  const allowOrigin =
    allowedSet.has(origin) || isNetlifyPreview || isLocalDev ? origin : DEFAULT_ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

function jsonResponse(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders
    }
  });
}

// ----------------------------------------------------------------------------
// 2. DATE & KEY SANITIZATION HELPERS
// ----------------------------------------------------------------------------
export function getTodayManilaYmd(now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);
  } catch {
    return now.toISOString().split("T")[0];
  }
}

function sanitizeSegment(raw, fallback = "general") {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

function sanitizeFilename(rawName) {
  const base = String(rawName || "file")
    .split(/[/\\]/)
    .pop()
    .replace(/[^a-zA-Z0-9._ -]+/g, "_")
    .trim();
  return base || "file";
}

function detectMimeAndExtension(file) {
  const mime = String(file?.type || "").toLowerCase().trim();
  const lowerName = String(file?.name || "").toLowerCase();

  if (IMAGE_MIME_TYPES.has(mime)) {
    return { mime, ext: EXT_FROM_MIME[mime], kind: "image" };
  }
  if (DOC_MIME_TYPES.has(mime)) {
    return { mime, ext: EXT_FROM_MIME[mime], kind: mime.includes("pdf") ? "pdf" : "docx" };
  }
  // Fallback by filename extension when OS/browser omits MIME (common for .docx)
  if (lowerName.endsWith(".docx")) {
    return {
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ext: "docx",
      kind: "docx"
    };
  }
  if (lowerName.endsWith(".pdf")) {
    return { mime: "application/pdf", ext: "pdf", kind: "pdf" };
  }
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) {
    return { mime: "image/jpeg", ext: "jpg", kind: "image" };
  }
  if (lowerName.endsWith(".png")) {
    return { mime: "image/png", ext: "png", kind: "image" };
  }
  if (lowerName.endsWith(".webp")) {
    return { mime: "image/webp", ext: "webp", kind: "image" };
  }
  if (lowerName.endsWith(".gif")) {
    return { mime: "image/gif", ext: "gif", kind: "image" };
  }
  return null;
}

function buildStorageKeyAndMetadata({
  user,
  category,
  termKey,
  academicYear,
  expiresAt,
  originalName,
  ext,
  extraMetadata = {}
}) {
  const uuid = crypto.randomUUID();
  const safeOriginalName = sanitizeFilename(originalName || `upload.${ext}`);
  const safeYear = sanitizeSegment(academicYear || "SY2026-2027");

  let objectKey = "";
  if (category === "avatar") {
    objectKey = `avatars/${sanitizeSegment(user.uid)}/${uuid}.${ext}`;
  } else if (category === "task-media") {
    objectKey = `task-media/${sanitizeSegment(user.uid)}/${uuid}.${ext}`;
  } else {
    const safeTerm = sanitizeSegment(termKey || "TERM-CURRENT");
    objectKey = `submissions/${safeYear}/${safeTerm}/${sanitizeSegment(user.uid)}/${uuid}.${ext}`;
  }

  const customMetadata = {
    category,
    uploadedBy: user.uid,
    originalName: safeOriginalName,
    uploadedAt: new Date().toISOString(),
    ...extraMetadata
  };
  if (termKey) customMetadata.termKey = termKey;
  if (category === "submission" && /^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) {
    customMetadata.expiresAt = expiresAt;
  }

  return { objectKey, safeOriginalName, customMetadata };
}

/**
 * Validate external HTTPS image URLs and block SSRF targets (localhost, private IPs, credentials, non-443 ports).
 */
export function validateExternalImageUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { valid: false, error: "Please enter a valid HTTPS image URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Only HTTPS image links are allowed for security." };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Image links cannot contain embedded credentials." };
  }

  if (parsed.port && parsed.port !== "443") {
    return { valid: false, error: "Custom ports are not allowed in image links." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("[") ||
    host.includes(":")
  ) {
    return { valid: false, error: "Private or local network links cannot be imported." };
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((n) => n < 0 || n > 255)) {
      return { valid: false, error: "Invalid IP host in image link." };
    }
    const [a, b] = octets;
    const isPrivateIpv4 =
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168);
    if (isPrivateIpv4) {
      return { valid: false, error: "Private or loopback IP addresses are not allowed." };
    }
  }

  return { valid: true, url: parsed.toString() };
}

// ----------------------------------------------------------------------------
// 3. FIREBASE ID TOKEN VERIFICATION (ZERO-SECRETS AUTH)
// ----------------------------------------------------------------------------
// Google publishes Firebase's public signing keys at this public URL.
// Our Worker downloads those public keys once an hour and checks the JWT
// signature so only real signed-in teachers, students, and admins can upload.
const GOOGLE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let cachedJwks = null;
let cachedJwksFetchedAt = 0;

function base64UrlToUint8Array(base64Url) {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(base64Url.length / 4) * 4,
    "="
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart(base64Url) {
  const bytes = base64UrlToUint8Array(base64Url);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getGoogleJwks() {
  const now = Date.now();
  if (cachedJwks && now - cachedJwksFetchedAt < 30 * 60 * 1000) {
    return cachedJwks;
  }
  const resp = await fetch(GOOGLE_JWKS_URL, { cf: { cacheTtl: 1800 } });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS (HTTP ${resp.status})`);
  }
  const data = await resp.json();
  cachedJwks = Array.isArray(data?.keys) ? data.keys : [];
  cachedJwksFetchedAt = now;
  return cachedJwks;
}

async function verifyFirebaseToken(authHeader, projectId) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Missing Bearer Authorization token.");
  }
  if (!projectId) {
    throw new Error("Worker FIREBASE_PROJECT_ID variable is not configured.");
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed Firebase JWT.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtPart(headerB64);
  const payload = decodeJwtPart(payloadB64);

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported JWT algorithm.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error("Token audience does not match this Firebase project.");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token issuer mismatch.");
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("Token missing user UID (sub).");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Token has expired. Please refresh and sign in again.");
  }
  if (typeof payload.iat === "number" && payload.iat > nowSec + 300) {
    throw new Error("Token issued-at timestamp is invalid.");
  }

  const jwks = await getGoogleJwks();
  const matchingKey = jwks.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new Error("Signing key not found in Google JWKS.");
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    matchingKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(sigB64);
  const isValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signatureBytes,
    signingInput
  );

  if (!isValid) {
    throw new Error("Invalid Firebase token signature.");
  }

  return {
    uid: payload.sub,
    email: payload.email || ""
  };
}

// ----------------------------------------------------------------------------
// 4. TERM-END AUTO-DELETE CLEANUP LOGIC (SHARED BY CRON & ADMIN ENDPOINT)
// ----------------------------------------------------------------------------
/**
 * Scans ONLY objects inside `submissions/` (never `avatars/` or `task-media/`).
 * Any file whose `customMetadata.expiresAt` ("YYYY-MM-DD") is strictly before
 * `todayYmd` gets deleted (unless `dryRun: true`, which only previews counts).
 */
export async function purgeExpiredSubmissions(
  bucket,
  { todayYmd = getTodayManilaYmd(), dryRun = false } = {}
) {
  if (!bucket) {
    throw new Error("R2 bucket binding MEDIA_BUCKET is missing.");
  }

  let cursor = undefined;
  let checkedCount = 0;
  let freedBytes = 0;
  const expiredKeys = [];

  do {
    const page = await bucket.list({
      prefix: "submissions/",
      include: ["customMetadata"],
      cursor
    });

    for (const obj of page.objects || []) {
      checkedCount++;
      const expiresAt = String(obj?.customMetadata?.expiresAt || "").trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) && expiresAt < todayYmd) {
        expiredKeys.push(obj.key);
        freedBytes += Number(obj.size) || 0;
      }
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  if (!dryRun && expiredKeys.length > 0) {
    // R2 supports deleting up to 1000 keys per call; chunk safely at 100
    for (let i = 0; i < expiredKeys.length; i += 100) {
      const chunk = expiredKeys.slice(i, i + 100);
      await bucket.delete(chunk);
    }
  }

  return {
    todayYmd,
    dryRun,
    checkedCount,
    deletedCount: dryRun ? 0 : expiredKeys.length,
    expiredFoundCount: expiredKeys.length,
    freedBytes
  };
}

/**
 * Safely delete one or more R2 objects with ownership & staff checks.
 * - Students (@students.wcs.edu) can only delete files they uploaded (`uploadedBy === user.uid`).
 * - Staff (teachers/admins) can delete their own uploads plus student `submissions/` and `task-media/`.
 */
export async function deleteMediaObjects(bucket, rawKeys = [], user = {}) {
  if (!bucket) {
    throw new Error("R2 bucket binding MEDIA_BUCKET is missing.");
  }

  const inputKeys = Array.isArray(rawKeys) ? rawKeys : [rawKeys];
  const uniqueKeys = [...new Set(inputKeys.map((k) => String(k || "").trim()).filter(Boolean))].slice(0, 100);
  const validPrefixes = ["avatars/", "task-media/", "submissions/"];
  const isStudentAccount = String(user?.email || "").toLowerCase().endsWith("@students.wcs.edu");

  const allowedToDelete = [];
  const forbiddenKeys = [];
  let alreadyMissingCount = 0;

  for (const key of uniqueKeys) {
    if (key.includes("..") || key.startsWith("/") || !validPrefixes.some((p) => key.startsWith(p))) {
      forbiddenKeys.push(key);
      continue;
    }

    const headObj = await bucket.head(key);
    if (!headObj) {
      alreadyMissingCount++;
      continue;
    }

    const uploadedBy = String(headObj?.customMetadata?.uploadedBy || "");
    const isOwner = Boolean(user?.uid && uploadedBy === user.uid);
    const isStaffManagedFolder = !isStudentAccount && (key.startsWith("submissions/") || key.startsWith("task-media/"));

    if (isOwner || isStaffManagedFolder) {
      allowedToDelete.push(key);
    } else {
      forbiddenKeys.push(key);
    }
  }

  if (allowedToDelete.length > 0) {
    for (let i = 0; i < allowedToDelete.length; i += 100) {
      await bucket.delete(allowedToDelete.slice(i, i + 100));
    }
  }

  return {
    deletedCount: allowedToDelete.length,
    deletedKeys: allowedToDelete,
    alreadyMissingCount,
    forbiddenKeys
  };
}

async function computeR2StorageSummary(bucket, todayYmd = getTodayManilaYmd()) {
  const byCategory = {
    avatars: { count: 0, bytes: 0 },
    taskMedia: { count: 0, bytes: 0 },
    submissions: { count: 0, bytes: 0 },
    other: { count: 0, bytes: 0 }
  };
  let totalFiles = 0;
  let totalBytes = 0;
  let expiredCount = 0;
  let expiredBytes = 0;

  let cursor = undefined;
  do {
    const page = await bucket.list({
      include: ["customMetadata"],
      cursor
    });

    for (const obj of page.objects || []) {
      const size = Number(obj.size) || 0;
      totalFiles++;
      totalBytes += size;

      if (obj.key.startsWith("avatars/")) {
        byCategory.avatars.count++;
        byCategory.avatars.bytes += size;
      } else if (obj.key.startsWith("task-media/")) {
        byCategory.taskMedia.count++;
        byCategory.taskMedia.bytes += size;
      } else if (obj.key.startsWith("submissions/")) {
        byCategory.submissions.count++;
        byCategory.submissions.bytes += size;
        const expiresAt = String(obj?.customMetadata?.expiresAt || "").trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) && expiresAt < todayYmd) {
          expiredCount++;
          expiredBytes += size;
        }
      } else {
        byCategory.other.count++;
        byCategory.other.bytes += size;
      }
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return {
    bucket: "washingtonschool",
    todayManila: todayYmd,
    totalFiles,
    totalBytes,
    byCategory,
    expiredSubmissions: {
      count: expiredCount,
      bytes: expiredBytes
    }
  };
}

// ----------------------------------------------------------------------------
// 4B. ZERO-BILLING AI HELPERS (GEMINI FREE TIER -> WORKERS AI FALLBACK)
// ----------------------------------------------------------------------------
const MAX_AI_TEXT_CHARS = 60000;
const MAX_AI_BASE64_CHARS = 9 * 1024 * 1024; // ~6.7 MB binary file
const ALLOWED_AI_FILE_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp"
]);

const EXAM_PARSE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Exam or quiz title without 'Title:' prefix." },
    description: { type: "string", description: "General exam directions or subtitle, if any." },
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["section", "info", "multipleChoice", "checkboxes", "identification", "essay"]
          },
          title: { type: "string" },
          description: { type: "string" },
          content: { type: "string" },
          prompt: { type: "string" },
          points: { type: "number" },
          required: { type: "boolean" },
          options: { type: "array", items: { type: "string" } },
          correctOptionIndices: { type: "array", items: { type: "integer" } },
          correctAnswer: { type: "string" },
          rationale: { type: "string" },
          rubric: { type: "string" },
          keySource: {
            type: "string",
            enum: ["explicit", "ai", "none"]
          }
        },
        required: ["type"]
      }
    }
  },
  required: ["title", "blocks"]
};

const AUTO_KEY_SCHEMA = {
  type: "object",
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          correctOptionIndices: { type: "array", items: { type: "integer" } },
          correctAnswer: { type: "string" },
          rationale: { type: "string" },
          rubric: { type: "string" }
        },
        required: ["id"]
      }
    }
  },
  required: ["answers"]
};

function parseJsonSafely(rawText = "") {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) {
    throw new Error("AI model returned an empty response.");
  }
  return JSON.parse(cleaned);
}

function extractGeminiInteractionText(payload) {
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const trailingModelTexts = [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type === "model_output" && Array.isArray(step?.content)) {
      const textParts = step.content
        .filter((c) => c?.type === "text" && typeof c.text === "string")
        .map((c) => c.text);
      if (textParts.length > 0) {
        trailingModelTexts.unshift(textParts.join(""));
        continue;
      }
    }
    if (trailingModelTexts.length > 0) break;
  }
  if (trailingModelTexts.length > 0) {
    return trailingModelTexts.join("\n");
  }

  const outputs = Array.isArray(payload?.outputs) ? payload.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i -= 1) {
    if (typeof outputs[i]?.text === "string") return outputs[i].text;
  }

  const candParts = payload?.candidates?.[0]?.content?.parts;
  if (Array.isArray(candParts)) {
    const joined = candParts
      .filter((p) => typeof p?.text === "string")
      .map((p) => p.text)
      .join("\n");
    if (joined) return joined;
  }

  return "";
}

async function fetchWithTimeout(url, init, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      const timeoutErr = new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s`);
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiStructured({
  apiKey,
  model,
  systemPrompt,
  inputParts,
  schema,
  thinkingLevel = "low",
  timeoutMs = 30000
}) {
  const body = {
    model,
    input: inputParts,
    store: false,
    generation_config: {
      thinking_level: thinkingLevel,
      max_output_tokens: 16384
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema
    }
  };
  if (systemPrompt) {
    body.system_instruction = systemPrompt;
  }

  const res = await fetchWithTimeout(
    "https://generativelanguage.googleapis.com/v1/interactions",
    {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    },
    timeoutMs
  );

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      `Gemini request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  const rawText = extractGeminiInteractionText(payload);
  return parseJsonSafely(rawText);
}

async function runWithTimeout(promise, timeoutMs, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
          timeoutErr.status = 504;
          reject(timeoutErr);
        }, timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAiStructured({
  aiBinding,
  systemPrompt,
  userText,
  schema,
  timeoutMs = 25000,
  attempts = []
}) {
  const models = [
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-3.1-8b-instruct-fast"
  ];
  let lastError = null;

  for (const model of models) {
    try {
      const result = await runWithTimeout(
        aiBinding.run(model, {
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userText }
          ],
          max_tokens: 8192,
          response_format: {
            type: "json_schema",
            json_schema: schema
          }
        }),
        timeoutMs,
        model
      );

      const raw = result?.response ?? result;
      const data = typeof raw === "string" ? parseJsonSafely(raw) : raw;
      if (data && typeof data === "object") {
        return { data, provider: "cloudflare-workers-ai", model };
      }
      throw new Error("Empty or non-object Workers AI response");
    } catch (err) {
      lastError = err;
      attempts.push(`${model}: ${err?.status || "err"} ${err?.message || "failed"}`);
    }
  }

  throw lastError || new Error("Workers AI request failed.");
}

async function runZeroBillingAiChain({
  env,
  mode = "parse",
  systemPrompt,
  userText,
  filePart,
  schema
}) {
  const geminiKey = String(env?.GEMINI_API_KEY || "").trim();
  const attempts = [];
  let lastErr = null;
  const geminiTimeoutMs = mode === "autokey" ? 22000 : 30000;

  if (geminiKey) {
    const geminiPlan = [
      { model: "gemini-4-hydrogen", thinkingLevel: "low" },
      { model: "gemini-3.8-flash", thinkingLevel: "low" },
      {
        model: "gemini-3.5-flash-lite",
        thinkingLevel: mode === "autokey" ? "low" : "minimal"
      }
    ];
    const inputParts = [
      { type: "text", text: userText || "Process the attached exam." },
      ...(filePart ? [filePart] : [])
    ];

    for (const step of geminiPlan) {
      try {
        const data = await callGeminiStructured({
          apiKey: geminiKey,
          model: step.model,
          systemPrompt,
          inputParts,
          schema,
          thinkingLevel: step.thinkingLevel,
          timeoutMs: geminiTimeoutMs
        });
        return { data, provider: "gemini-free-tier", model: step.model };
      } catch (err) {
        lastErr = err;
        attempts.push(
          `${step.model}: ${err?.status || "err"} ${String(err?.message || "failed").slice(0, 140)}`
        );
        console.warn(
          JSON.stringify({
            event: "ai_gemini_fallback",
            model: step.model,
            thinkingLevel: step.thinkingLevel,
            status: err?.status || 500,
            message: err?.message || "failed"
          })
        );
      }
    }
  } else {
    attempts.push("gemini: GEMINI_API_KEY secret missing");
  }

  if (!filePart && env?.AI) {
    try {
      return await callWorkersAiStructured({
        aiBinding: env.AI,
        systemPrompt,
        userText,
        schema,
        timeoutMs: 25000,
        attempts
      });
    } catch (workersErr) {
      const summary = attempts.join(" | ");
      const err = new Error(`All AI providers failed (${summary})`);
      err.status = lastErr?.status || workersErr?.status || 503;
      throw err;
    }
  }

  if (filePart) {
    const msg = geminiKey
      ? `PDF/photo AI scan failed (${attempts.join(" | ")})`
      : "PDF & worksheet photo scanning requires GEMINI_API_KEY configured as a secret on wsi-media-worker.";
    const err = new Error(msg);
    err.status = lastErr?.status === 429 ? 429 : lastErr?.status === 504 ? 504 : 503;
    throw err;
  }

  const err = new Error(
    attempts.length > 0
      ? `AI unavailable (${attempts.join(" | ")})`
      : "No AI provider configured on wsi-media-worker. Set GEMINI_API_KEY or enable the Workers AI binding."
  );
  err.status = lastErr?.status === 429 ? 429 : lastErr?.status === 504 ? 504 : 503;
  throw err;
}

// ----------------------------------------------------------------------------
// 4B. PUBLIC GOOGLE FORMS HTML PARSER (FOR VIEWFORM / FORMS.GLE CONVERSION)
// ----------------------------------------------------------------------------
function extractGoogleFormEditId(rawUrl = "") {
  try {
    const u = new URL(String(rawUrl || "").trim());
    const match = u.pathname.match(/^\/forms\/d\/([a-zA-Z0-9_-]{10,})(?:\/|$)/i);
    if (match && match[1] && match[1] !== "e") {
      return match[1];
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

function extractJsArrayLiteralAfter(html = "", marker = "var FB_PUBLIC_LOAD_DATA_") {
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

function parseFormChoiceList(rawChoices = []) {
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

function parsePublicGoogleFormPayload(rawData) {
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
        const cols = parseFormChoiceList(rowSpec[1]);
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

    if (typeCode === 2 || typeCode === 3) {
      const options = parseFormChoiceList(firstSpec[1]);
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

    if (typeCode === 4) {
      const options = parseFormChoiceList(firstSpec[1]);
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

    if (typeCode === 5) {
      const options = parseFormChoiceList(firstSpec[1]);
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

  return { title, description, questions, warnings };
}

// ----------------------------------------------------------------------------
// 5. CLOUDFLARE WORKER ENTRYPOINTS: `fetch` (HTTP) + `scheduled` (CRON)
// ----------------------------------------------------------------------------
export default {
  /**
   * Handles incoming HTTP requests from your web app (uploads, file reads, admin checks).
   */
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);

    // Respond cleanly to browser CORS preflight checks
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      // --- ROUTE 1: Health Check ---
      if (request.method === "GET" && (pathname === "/" || pathname === "/health")) {
        return jsonResponse(
          {
            ok: true,
            service: "wsi-media-worker",
            bucket: "washingtonschool",
            todayManila: getTodayManilaYmd()
          },
          200,
          corsHeaders
        );
      }

      // --- ROUTE 2: Stream Media from R2 (GET /media/<key>) ---
      if (request.method === "GET" && pathname.startsWith("/media/")) {
        const rawKey = pathname.slice("/media/".length);
        const key = decodeURIComponent(rawKey);

        if (!key || key.includes("..") || key.startsWith("/")) {
          return jsonResponse({ error: "Invalid file key." }, 400, corsHeaders);
        }

        const obj = await env.MEDIA_BUCKET.get(key);
        if (!obj) {
          // Return 410 Gone so the React portal immediately knows the file expired or was cleaned up
          return jsonResponse(
            {
              error: "This file is no longer available (expired after term end).",
              expired: true,
              key
            },
            410,
            corsHeaders
          );
        }

        const headers = new Headers(corsHeaders);
        obj.writeHttpMetadata(headers);
        if (!headers.get("Content-Type")) {
          headers.set("Content-Type", "application/octet-stream");
        }
        if (obj.httpEtag) {
          headers.set("ETag", obj.httpEtag);
        }

        const origName = sanitizeFilename(obj.customMetadata?.originalName || key.split("/").pop());
        const forceDownload = url.searchParams.get("download") === "1";
        const contentType = headers.get("Content-Type") || "";
        const isDocx = contentType.includes("wordprocessingml") || origName.toLowerCase().endsWith(".docx");

        headers.set(
          "Content-Disposition",
          `${forceDownload || isDocx ? "attachment" : "inline"}; filename="${origName}"`
        );
        headers.set("Cache-Control", "public, max-age=31536000, immutable");

        return new Response(obj.body, { status: 200, headers });
      }

      // --- ROUTE 3: Authenticated Upload (POST /api/upload) ---
      if (request.method === "POST" && pathname === "/api/upload") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );

        const formData = await request.formData();
        const file = formData.get("file");
        const rawCategory = String(formData.get("category") || "submission").trim().toLowerCase();
        const category =
          rawCategory === "avatar" || rawCategory === "task-media" ? rawCategory : "submission";

        if (!file || typeof file.stream !== "function") {
          return jsonResponse({ error: "Missing file in form data." }, 400, corsHeaders);
        }

        const detected = detectMimeAndExtension(file);
        if (!detected) {
          return jsonResponse(
            { error: "Unsupported file type. Allowed: JPG, PNG, WebP, GIF, PDF, DOCX." },
            400,
            corsHeaders
          );
        }

        if (category === "avatar" && detected.kind !== "image") {
          return jsonResponse(
            { error: "Profile photos must be images (JPG, PNG, WebP, GIF)." },
            400,
            corsHeaders
          );
        }

        const maxAllowed = detected.kind === "image" ? MAX_IMAGE_BYTES : MAX_DOC_BYTES;
        if (file.size > maxAllowed) {
          return jsonResponse(
            {
              error: `File too large (${Math.round((file.size / 1024 / 1024) * 10) / 10} MB). Max is ${
                maxAllowed / 1024 / 1024
              } MB.`
            },
            413,
            corsHeaders
          );
        }

        const termKey = String(formData.get("termKey") || "").trim();
        const academicYear = String(formData.get("academicYear") || "SY2026-2027").trim();
        const expiresAt = String(formData.get("expiresAt") || "").trim();

        const { objectKey, safeOriginalName, customMetadata } = buildStorageKeyAndMetadata({
          user,
          category,
          termKey,
          academicYear,
          expiresAt,
          originalName: file.name || `upload.${detected.ext}`,
          ext: detected.ext
        });

        // Stream file directly to R2 without buffering whole file into Worker RAM
        await env.MEDIA_BUCKET.put(objectKey, file.stream(), {
          httpMetadata: { contentType: detected.mime },
          customMetadata
        });

        return jsonResponse(
          {
            key: objectKey,
            url: `${url.origin}/media/${objectKey}`,
            name: safeOriginalName,
            contentType: detected.mime,
            kind: detected.kind,
            size: file.size,
            category,
            termKey: termKey || "",
            expiresAt: customMetadata.expiresAt || ""
          },
          200,
          corsHeaders
        );
      }

      // --- ROUTE 3B: Authenticated External Image URL Import (POST /api/import-url) ---
      if (request.method === "POST" && pathname === "/api/import-url") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );

        const body = await request.json().catch(() => ({}));
        const initialCheck = validateExternalImageUrl(body?.imageUrl);
        if (!initialCheck.valid) {
          return jsonResponse({ error: initialCheck.error }, 400, corsHeaders);
        }

        const rawCategory = String(body?.category || "submission").trim().toLowerCase();
        const category =
          rawCategory === "avatar" || rawCategory === "task-media" ? rawCategory : "submission";

        const upstream = await fetch(initialCheck.url, {
          method: "GET",
          redirect: "follow",
          headers: {
            "User-Agent": "WSI-School-Portal/1.0 (+https://wcsattendancetracker.netlify.app)",
            Accept: "image/jpeg,image/png,image/webp,image/gif,*/*;q=0.8"
          }
        });

        const redirectedCheck = validateExternalImageUrl(upstream.url || initialCheck.url);
        if (!redirectedCheck.valid) {
          return jsonResponse({ error: redirectedCheck.error }, 400, corsHeaders);
        }

        if (!upstream.ok) {
          return jsonResponse(
            {
              error: `Could not download that image link (HTTP ${upstream.status}). Try copying and pasting the image instead.`
            },
            400,
            corsHeaders
          );
        }

        const contentType = String(upstream.headers.get("Content-Type") || "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (!IMAGE_MIME_TYPES.has(contentType)) {
          return jsonResponse(
            {
              error: "That link does not point to a JPG, PNG, WebP, or GIF image."
            },
            400,
            corsHeaders
          );
        }

        const arrayBuffer = await upstream.arrayBuffer();
        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
          return jsonResponse({ error: "Downloaded image was empty." }, 400, corsHeaders);
        }
        if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
          return jsonResponse(
            {
              error: `Remote image is too large (${Math.round((arrayBuffer.byteLength / 1024 / 1024) * 10) / 10} MB). Max is 5 MB.`
            },
            413,
            corsHeaders
          );
        }

        const ext = EXT_FROM_MIME[contentType] || "jpg";
        const urlPathName = decodeURIComponent(new URL(redirectedCheck.url).pathname.split("/").pop() || "");
        const fallbackName = body?.suggestedName || urlPathName || `imported-image.${ext}`;
        const termKey = String(body?.termKey || "").trim();
        const academicYear = String(body?.academicYear || "SY2026-2027").trim();
        const expiresAt = String(body?.expiresAt || "").trim();

        const { objectKey, safeOriginalName, customMetadata } = buildStorageKeyAndMetadata({
          user,
          category,
          termKey,
          academicYear,
          expiresAt,
          originalName: fallbackName.includes(".") ? fallbackName : `${fallbackName}.${ext}`,
          ext,
          extraMetadata: {
            sourceUrl: redirectedCheck.url.slice(0, 300)
          }
        });

        await env.MEDIA_BUCKET.put(objectKey, arrayBuffer, {
          httpMetadata: { contentType },
          customMetadata
        });

        return jsonResponse(
          {
            key: objectKey,
            url: `${url.origin}/media/${objectKey}`,
            name: safeOriginalName,
            contentType,
            kind: "image",
            size: arrayBuffer.byteLength,
            category,
            termKey: termKey || "",
            expiresAt: customMetadata.expiresAt || ""
          },
          200,
          corsHeaders
        );
      }

      // --- ROUTE 4: Authenticated Media Delete (POST /api/delete or DELETE /media/<key>) ---
      if (request.method === "POST" && pathname === "/api/delete") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const body = await request.json().catch(() => ({}));
        const result = await deleteMediaObjects(env.MEDIA_BUCKET, body?.keys || [], user);
        console.log(JSON.stringify({ event: "media_delete", by: user.uid, ...result }));
        return jsonResponse(result, 200, corsHeaders);
      }

      if (request.method === "DELETE" && (pathname.startsWith("/media/") || pathname.startsWith("/api/media/"))) {
        const prefix = pathname.startsWith("/api/media/") ? "/api/media/" : "/media/";
        const key = decodeURIComponent(pathname.slice(prefix.length));
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const result = await deleteMediaObjects(env.MEDIA_BUCKET, [key], user);
        console.log(JSON.stringify({ event: "media_delete_single", by: user.uid, ...result }));
        return jsonResponse(result, 200, corsHeaders);
      }

      // --- ROUTE 5: Admin Storage Summary (GET /api/admin/storage) ---
      if (request.method === "GET" && pathname === "/api/admin/storage") {
        await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const summary = await computeR2StorageSummary(env.MEDIA_BUCKET, getTodayManilaYmd());
        return jsonResponse(summary, 200, corsHeaders);
      }

      // --- ROUTE 5: Admin Manual / Dry-Run Cleanup (POST /api/admin/cleanup) ---
      if (request.method === "POST" && pathname === "/api/admin/cleanup") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const body = await request.json().catch(() => ({}));
        const dryRun = Boolean(body?.dryRun);
        const result = await purgeExpiredSubmissions(env.MEDIA_BUCKET, {
          todayYmd: getTodayManilaYmd(),
          dryRun
        });
        console.log(JSON.stringify({ event: "admin_cleanup", by: user.uid, ...result }));
        return jsonResponse(result, 200, corsHeaders);
      }

      // --- ROUTE 6: AI Parse / Digitize Messy Exam Draft, PDF, or Photo (POST /api/ai/parse-exam) ---
      if (request.method === "POST" && pathname === "/api/ai/parse-exam") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const body = await request.json().catch(() => ({}));
        const draftText = String(body?.draftText || "").slice(0, MAX_AI_TEXT_CHARS).trim();
        const fallbackTitle = String(body?.fallbackTitle || "").slice(0, 140).trim();
        const autoSolveKeys = body?.autoSolveKeys !== false;
        const fileBase64 = String(body?.fileBase64 || "").trim();
        const fileMimeType = String(body?.fileMimeType || "").trim().toLowerCase();

        if (!draftText && !fileBase64) {
          return jsonResponse(
            { error: "Provide draft text or a PDF/image file to parse." },
            400,
            corsHeaders
          );
        }

        let filePart = null;
        if (fileBase64) {
          if (!ALLOWED_AI_FILE_MIMES.has(fileMimeType)) {
            return jsonResponse(
              { error: "Unsupported file type for AI scan. Use PDF, JPEG, PNG, or WebP." },
              400,
              corsHeaders
            );
          }
          if (fileBase64.length > MAX_AI_BASE64_CHARS) {
            return jsonResponse(
              { error: "File is too large for AI scanning (max ~6 MB)." },
              413,
              corsHeaders
            );
          }
          filePart = {
            type: fileMimeType === "application/pdf" ? "document" : "image",
            data: fileBase64,
            mime_type: fileMimeType
          };
        }

        const systemPrompt = [
          "You convert teacher exams, quizzes, PDFs, or worksheet photos into structured quiz JSON blocks.",
          "Return ONLY valid JSON conforming strictly to the schema.",
          "Rules:",
          "- Preserve EVERY question and intended PART/Section heading in exact order. Omit student Name/Date/Score header blanks.",
          "- Strip numbered prefixes ('1.', 'Q2:', 'Problem 36:') from question prompts and strip option letters ('A)', 'B.') from options strings.",
          "- Keep multi-part written challenges (like 'Problem 36' with bulleted Part A / Part B / Part C sub-prompts) as ONE single 'essay' block with all bullet lines and inline math blanks (e.g. '1 / ___ = ___') preserved inside prompt.",
          "- Strip long standalone paper-exam underscore blank lines ('_______') from prompts.",
          "- If a section header specifies total points shared across items (e.g. 'Essay (5 Points)' for 2 questions), distribute points realistically instead of giving every item 5 pts unless each item says (5 Points).",
          "- Remove any bottom ANSWER KEY section from the blocks array, and instead map its answers back onto the matching question blocks with keySource: 'explicit'.",
          "- For choices marked by '*', bold, or inline Answer, set 0-based correctOptionIndices and keySource: 'explicit'.",
          autoSolveKeys
            ? "- If a Multiple Choice, Checkboxes, or Short Answer item has NO answer key in the source, solve it accurately, fill correctOptionIndices or correctAnswer, add a brief 1-sentence rationale, and set keySource: 'ai'. For Essays without a rubric, optionally draft a concise grading rubric."
            : "- If an item has NO answer key in the source, leave correctOptionIndices as [] and correctAnswer as '' and set keySource: 'none'. Do NOT invent answers."
        ].join("\n");

        const userText = [
          fallbackTitle ? `Suggested Filename Title: ${fallbackTitle}` : "",
          draftText ? `EXAM DRAFT TEXT:\n${draftText}` : "Extract the complete exam from the attached document/image."
        ]
          .filter(Boolean)
          .join("\n\n");

        const result = await runZeroBillingAiChain({
          env,
          mode: "parse",
          systemPrompt,
          userText,
          filePart,
          schema: EXAM_PARSE_SCHEMA
        });

        const blocks = Array.isArray(result?.data?.blocks) ? result.data.blocks : [];
        console.log(
          JSON.stringify({
            event: "ai_parse_exam",
            by: user.uid,
            provider: result.provider,
            model: result.model,
            hasFile: Boolean(filePart),
            blockCount: blocks.length
          })
        );

        return jsonResponse(
          {
            title: String(result?.data?.title || fallbackTitle || "").trim(),
            description: String(result?.data?.description || "").trim(),
            blocks,
            provider: result.provider,
            model: result.model
          },
          200,
          corsHeaders
        );
      }

      // --- ROUTE 7: AI Auto-Key & Explanations for Unkeyed Questions (POST /api/ai/auto-key) ---
      if (request.method === "POST" && pathname === "/api/ai/auto-key") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const body = await request.json().catch(() => ({}));
        const examTitle = String(body?.title || "").slice(0, 140).trim();
        const inputQuestions = Array.isArray(body?.questions) ? body.questions.slice(0, 80) : [];

        if (inputQuestions.length === 0) {
          return jsonResponse(
            { error: "No questions provided for auto-keying." },
            400,
            corsHeaders
          );
        }

        const systemPrompt = [
          "You are an expert subject teacher generating verified answer keys for exam questions.",
          "For each input question object (with id, type, prompt, options):",
          "- multipleChoice: return correctOptionIndices with the single best 0-based option index and a concise 1-sentence rationale.",
          "- checkboxes: return correctOptionIndices with all correct 0-based indices and a concise rationale.",
          "- identification: return the concise, exact expected correctAnswer string and a brief rationale.",
          "- essay: return a concise grading rubric (key concepts expected).",
          "Keep every id identical to the input id."
        ].join("\n");

        const compactPayload = inputQuestions.map((q) => ({
          id: String(q.id),
          type: q.type,
          prompt: String(q.prompt || q.text || "").slice(0, 1200),
          options: Array.isArray(q.options) ? q.options.slice(0, 10) : []
        }));

        const result = await runZeroBillingAiChain({
          env,
          mode: "autokey",
          systemPrompt,
          userText: `${examTitle ? `Exam: ${examTitle}\n` : ""}Questions JSON:\n${JSON.stringify(compactPayload)}`,
          filePart: null,
          schema: AUTO_KEY_SCHEMA
        });

        const answers = Array.isArray(result?.data?.answers) ? result.data.answers : [];
        console.log(
          JSON.stringify({
            event: "ai_auto_key",
            by: user.uid,
            provider: result.provider,
            model: result.model,
            count: answers.length
          })
        );

        return jsonResponse(
          {
            answers,
            provider: result.provider,
            model: result.model
          },
          200,
          corsHeaders
        );
      }

      // --- ROUTE 8: Public Google Form Fetch & Parser (POST /api/forms/fetch-public) ---
      if (request.method === "POST" && pathname === "/api/forms/fetch-public") {
        const user = await verifyFirebaseToken(
          request.headers.get("Authorization") || "",
          env.FIREBASE_PROJECT_ID || "wcs-attendance-tracker"
        );
        const body = await request.json().catch(() => ({}));
        const rawUrl = String(body?.url || "").trim();

        let parsedInput;
        try {
          parsedInput = new URL(rawUrl);
        } catch {
          return jsonResponse(
            { error: "Please provide a valid Google Forms URL." },
            400,
            corsHeaders
          );
        }

        const inputHost = parsedInput.hostname.toLowerCase();
        const isGoogleFormHost =
          (inputHost === "docs.google.com" && parsedInput.pathname.startsWith("/forms/")) ||
          inputHost === "forms.gle";

        if (parsedInput.protocol !== "https:" || !isGoogleFormHost) {
          return jsonResponse(
            { error: "Only https://docs.google.com/forms/... and https://forms.gle/... links are allowed." },
            400,
            corsHeaders
          );
        }

        const formId = extractGoogleFormEditId(parsedInput.toString());
        const fetchTarget =
          formId && !parsedInput.pathname.endsWith("/viewform")
            ? `https://docs.google.com/forms/d/${formId}/viewform`
            : parsedInput.toString();

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        let response;
        let html = "";
        try {
          response = await fetch(fetchTarget, {
            method: "GET",
            redirect: "follow",
            headers: {
              Accept: "text/html,application/xhtml+xml",
              "User-Agent": "Mozilla/5.0 (compatible; WSIPortal/1.0)"
            },
            signal: controller.signal
          });
          html = await response.text();
        } catch (fetchErr) {
          const isTimeout = fetchErr?.name === "AbortError";
          return jsonResponse(
            {
              ok: false,
              requiresAuth: false,
              formId,
              error: isTimeout
                ? "Google Forms timed out. Try again or use Direct Drive Script."
                : "Could not reach Google Forms. Check the link and try again."
            },
            200,
            corsHeaders
          );
        } finally {
          clearTimeout(timer);
        }

        let finalHost = "";
        try {
          finalHost = new URL(response.url || fetchTarget).hostname.toLowerCase();
        } catch {
          finalHost = inputHost;
        }

        if (
          finalHost === "accounts.google.com" ||
          response.status === 401 ||
          response.status === 403
        ) {
          return jsonResponse(
            {
              ok: false,
              requiresAuth: true,
              formId,
              error:
                "This Google Form requires sign-in (private/restricted). Use the Direct Drive Script option to convert it straight from your Google Drive with all Answer Keys & Points preserved."
            },
            200,
            corsHeaders
          );
        }

        if (finalHost !== "docs.google.com") {
          return jsonResponse(
            { error: "The provided link did not resolve to a Google Form." },
            400,
            corsHeaders
          );
        }

        const arrayLiteral = extractJsArrayLiteralAfter(html, "var FB_PUBLIC_LOAD_DATA_");
        if (!arrayLiteral) {
          return jsonResponse(
            {
              ok: false,
              requiresAuth: true,
              formId,
              error:
                "Could not read public form data (the form may be closed or restricted). Use the Direct Drive Script option instead."
            },
            200,
            corsHeaders
          );
        }

        let rawData;
        try {
          rawData = JSON.parse(arrayLiteral);
        } catch {
          return jsonResponse(
            { error: "Failed to decode Google Form structure." },
            502,
            corsHeaders
          );
        }

        const parsed = parsePublicGoogleFormPayload(rawData);
        console.log(
          JSON.stringify({
            event: "fetch_public_form",
            by: user.uid,
            formId,
            questionCount: parsed.questions.length
          })
        );

        return jsonResponse(
          {
            ok: true,
            formId,
            sourceUrl: response.url || fetchTarget,
            ...parsed
          },
          200,
          corsHeaders
        );
      }

      return jsonResponse({ error: "Not found" }, 404, corsHeaders);
    } catch (err) {
      const msg = err?.message || "Worker request failed";
      const isAuthErr =
        msg.includes("Token") || msg.includes("Bearer") || msg.includes("JWT") || msg.includes("Signing");
      const statusCode = isAuthErr
        ? 401
        : Number(err?.status) >= 400 && Number(err?.status) < 600
        ? Number(err.status)
        : 500;
      console.error(JSON.stringify({ event: "worker_error", pathname, message: msg, statusCode }));
      return jsonResponse({ error: msg }, statusCode, corsHeaders);
    }
  },

  /**
   * Cron Trigger Handler — Automatically called once a day by Cloudflare!
   * Configured schedule: "0 18 * * *" (18:00 UTC = 2:00 AM Asia/Manila).
   */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const todayYmd = getTodayManilaYmd();
        const result = await purgeExpiredSubmissions(env.MEDIA_BUCKET, {
          todayYmd,
          dryRun: false
        });
        console.log(
          JSON.stringify({
            event: "cron_term_cleanup",
            cron: event?.cron || "0 18 * * *",
            ...result
          })
        );
      })()
    );
  }
};
