/**
 * Pure Wikimedia Commons image search, clipboard image extraction, and URL helpers.
 * Zero Firebase or DOM imports so Node unit tests can import directly.
 */

export const QUICK_IMAGE_SEARCH_TOPICS = [
  "Solar system",
  "Plant cell",
  "World map",
  "Volcano",
  "Water cycle",
  "Butterfly"
];

const SUPPORTED_RASTER_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

function stripHtmlSimple(raw = "") {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanDisplayTitle(fileTitle = "") {
  return String(fileTitle || "")
    .replace(/^File:/i, "")
    .replace(/\.(jpe?g|png|webp|gif|svg|tiff?)$/i, "")
    .replace(/_/g, " ")
    .trim();
}

/**
 * Build a CORS-enabled Wikimedia Commons API URL for educational bitmap images.
 */
export function buildWikimediaSearchUrl(query = "", { limit = 18, thumbWidth = 420 } = {}) {
  const cleanQuery = String(query || "").trim();
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${cleanQuery} filetype:bitmap`.trim(),
    gsrlimit: String(limit),
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: String(thumbWidth),
    format: "json",
    origin: "*"
  });
  return `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
}

/**
 * Parse Wikimedia Commons search JSON into crisp raster photo/diagram items ready for R2 import.
 */
export function parseWikimediaSearchResponse(data, { maxImportWidth = 1200 } = {}) {
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== "object") return [];

  return Object.values(pagesObj)
    .sort((a, b) => (Number(a?.index) || 999) - (Number(b?.index) || 999))
    .map((page) => {
      const ii = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
      if (!ii) return null;

      const mime = String(ii.mime || "").toLowerCase().trim();
      if (!SUPPORTED_RASTER_MIMES.has(mime)) return null;
      if (!ii.thumburl || !ii.url) return null;

      const width = Number(ii.width) || 0;
      const height = Number(ii.height) || 0;
      const size = Number(ii.size) || 0;

      // Keep imported images fast and cleanly under Worker 5 MB cap
      const needsResize = width > maxImportWidth || size > 4_000_000;
      const importUrl = needsResize ? ii.thumburl : ii.url;

      const displayName = cleanDisplayTitle(page.title) || "Wikimedia Image";
      const author = stripHtmlSimple(ii.extmetadata?.Artist?.value || "");
      const license = stripHtmlSimple(ii.extmetadata?.LicenseShortName?.value || "");

      return {
        id: String(page.pageid || page.title || importUrl),
        title: page.title || displayName,
        displayName,
        suggestedName: displayName.slice(0, 60).replace(/[^a-zA-Z0-9._ -]+/g, "_").trim() || "wikimedia-image",
        thumbUrl: ii.thumburl,
        resizeWidth: needsResize ? maxImportWidth : null,
        importUrl,
        width,
        height,
        mime,
        author,
        license
      };
    })
    .filter(Boolean);
}

/**
 * Search Wikimedia Commons live from the browser.
 */
export async function searchWikimediaImages(query, options = {}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];

  const apiUrl = buildWikimediaSearchUrl(cleanQuery, options);
  const resp = await fetch(apiUrl, { method: "GET" });
  if (!resp.ok) {
    throw new Error(`Could not search images right now (HTTP ${resp.status}).`);
  }
  const data = await resp.json();
  return parseWikimediaSearchResponse(data, options);
}

// Commons uses discrete thumbnail sizes. Ask for the selected file only,
// preserving the working preview if a larger rendition is unavailable.
export async function resolveWikimediaImport(item) {
  if (!item.resizeWidth || !item.title) return item.importUrl;
  const params = new URLSearchParams({
    action: "query", titles: item.title, prop: "imageinfo", iiprop: "url",
    iiurlwidth: String(item.resizeWidth), format: "json", origin: "*"
  });
  try {
    const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      signal: AbortSignal.timeout(5000)
    });
    if (response.ok) {
      const data = await response.json();
      const info = Object.values(data.query.pages)[0]?.imageinfo?.[0];
      if (info?.thumburl && info.thumburl !== info.url) return info.thumburl;
    }
  } catch {
    // The search result already contains a usable Commons thumbnail.
  }
  return item.importUrl;
}

/**
 * Return a trimmed single HTTPS URL if the pasted/dropped text looks like an image link, else "".
 */
export function extractImageUrlFromText(text = "") {
  const trimmed = String(text || "").trim();
  if (!trimmed || /\s/.test(trimmed)) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Extract File objects from a browser ClipboardData object (screenshots, copied Google images, files).
 */
export function extractFilesFromClipboardData(clipboardData, { imagesOnly = false } = {}) {
  if (!clipboardData) return [];

  const collected = [];
  const items = Array.from(clipboardData.items || []);
  for (const item of items) {
    if (item?.kind === "file") {
      const f = item.getAsFile?.();
      if (f) collected.push(f);
    }
  }

  const rawFiles = collected.length > 0 ? collected : Array.from(clipboardData.files || []);
  const stamp = Date.now();

  return rawFiles
    .filter((file) => {
      if (!file) return false;
      if (!imagesOnly) return true;
      return String(file.type || "").toLowerCase().startsWith("image/");
    })
    .map((file, idx) => {
      if (file.name && file.name !== "image.png") return file;
      const mime = String(file.type || "image/png").toLowerCase();
      const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "png";
      return new File([file], `pasted-image-${stamp}-${idx + 1}.${ext}`, {
        type: mime || "image/png",
        lastModified: stamp
      });
    });
}
