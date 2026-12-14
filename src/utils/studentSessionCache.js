import { cachedQuery, cachedView, invalidateCache } from "./firestoreCache.js";

// Share dashboard results only when they cover every class ID in the detailed query.
// A manual refresh replaces the detail data and invalidates the wider dashboard view.
export function studentClassSessions(uid, classTag, ids, fetcher, forceRefresh) {
  const dashboard = `student_sessions_${uid}`;
  const key = `class_sessions_${uid}_${classTag}`;
  if (forceRefresh) {
    invalidateCache(dashboard);
  } else {
    const rows = cachedView(dashboard, ({ byClass, variants }) =>
      ids.every(id => variants.has(id))
        ? ids.flatMap(id => byClass.get(id) ?? [])
        : undefined
    );
    if (rows) return Promise.resolve(rows);
  }
  return cachedQuery(key, fetcher, { forceRefresh });
}
