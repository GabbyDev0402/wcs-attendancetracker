import {
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
} from "firebase/firestore";

const ROSTER_STORAGE_PREFIX = "wsi_game_roster_v1:";
const ACCESS_STORAGE_PREFIX = "wsi_game_access_v1:";

/**
 * Return true when a Firestore error indicates quota exhaustion or transient unavailability.
 */
export function isQuotaError(err) {
  return err?.code === "resource-exhausted" || err?.code === "unavailable";
}

/**
 * Read a single Firestore document with automatic IndexedDB cache fallback when quota is exceeded.
 */
export async function getDocWithCacheFallback(docRef, { preferServer = true } = {}) {
  try {
    return await (preferServer ? getDocFromServer(docRef) : getDoc(docRef));
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    try {
      const cached = await getDocFromCache(docRef);
      if (cached.exists()) return cached;
    } catch {
      // Cache miss; surface original quota/network error.
    }
    throw err;
  }
}

/**
 * Run a Firestore query with automatic IndexedDB cache fallback when quota is exceeded.
 */
export async function getDocsWithCacheFallback(q, { preferServer = true } = {}) {
  try {
    return await (preferServer ? getDocsFromServer(q) : getDocs(q));
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    try {
      return await getDocsFromCache(q);
    } catch {
      throw err;
    }
  }
}

function getStorage() {
  try {
    return typeof globalThis !== "undefined" && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Save a compact class roster snapshot in localStorage for offline/quota-blackout launches.
 */
export function saveCachedRoster(classTag, rows) {
  const storage = getStorage();
  if (!storage || !classTag || !Array.isArray(rows)) return;
  try {
    storage.setItem(ROSTER_STORAGE_PREFIX + classTag, JSON.stringify(rows));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

/**
 * Load a previously cached class roster snapshot from localStorage.
 */
export function loadCachedRoster(classTag) {
  const storage = getStorage();
  if (!storage || !classTag) return null;
  try {
    const raw = storage.getItem(ROSTER_STORAGE_PREFIX + classTag);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Save verified gameClassAccess metadata for blackout game launches.
 */
export function saveCachedAccess(classTag, access) {
  const storage = getStorage();
  if (!storage || !classTag || !access) return;
  try {
    storage.setItem(ACCESS_STORAGE_PREFIX + classTag, JSON.stringify(access));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

/**
 * Load cached gameClassAccess metadata from localStorage.
 */
export function loadCachedAccess(classTag) {
  const storage = getStorage();
  if (!storage || !classTag) return null;
  try {
    const raw = storage.getItem(ACCESS_STORAGE_PREFIX + classTag);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
