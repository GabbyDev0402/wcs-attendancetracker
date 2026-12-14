export const DEFAULT_TTL_MS = 3 * 60 * 1000;

const cacheStore = new Map();
const inflightStore = new Map();

/**
 * Execute and cache an async Firestore read with TTL + concurrent in-flight deduplication.
 */
export async function cachedQuery(
  key,
  fetcher,
  { ttlMs = DEFAULT_TTL_MS, forceRefresh = false } = {}
) {
  if (!key) {
    return await fetcher();
  }

  const now = Date.now();
  if (!forceRefresh) {
    const cached = cacheStore.get(key);
    if (cached && now < cached.expiresAt) {
      return cached.data;
    }

    if (inflightStore.has(key)) {
      return inflightStore.get(key);
    }
  } else {
    cacheStore.delete(key);
  }

  // A refresh, logout or mutation may supersede a slow request.
  const promise = Promise.resolve().then(fetcher).then(data => {
    if (ttlMs > 0 && inflightStore.get(key) === promise) {
      cacheStore.set(key, { data, expiresAt: Date.now() + Math.max(0, ttlMs) });
    }
    return data;
  }).finally(() => {
    if (inflightStore.get(key) === promise) inflightStore.delete(key);
  });
  inflightStore.set(key, promise);
  return promise;
}

/** Read a narrower view of an existing query without extending its lifetime. */
export function cachedView(key, project) {
  const entry = cacheStore.get(key);
  if (entry && Date.now() < entry.expiresAt) return project(entry.data);
}

/**
 * Invalidate an exact cache key or all keys sharing a prefix.
 */
export function invalidateCache(prefixOrKey) {
  if (!prefixOrKey) return;
  for (const key of cacheStore.keys()) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      cacheStore.delete(key);
    }
  }
  for (const key of inflightStore.keys()) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      inflightStore.delete(key);
    }
  }
}

/**
 * Clear all cached Firestore reads (called on logout / auth reset).
 */
export function clearFirestoreCache() {
  cacheStore.clear();
  inflightStore.clear();
}
