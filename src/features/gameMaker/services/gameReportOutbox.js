import { doc, serverTimestamp, Timestamp, writeBatch } from "firebase/firestore";
import { invalidateCache } from "../../../utils/firestoreCache.js";
import { asTimestamp, serializeForRtdb, toMillis } from "../utils/rtdbAdapter.js";
import { isQuotaError } from "../utils/firestoreFallback.js";

const OUTBOX_STORAGE_KEY = "wsi_pending_game_reports_v1";
const memoryFallback = new Map();

function readStore(storage) {
  if (storage) {
    try {
      const raw = storage.getItem(OUTBOX_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.from(memoryFallback.values());
}

function writeStore(list, storage) {
  if (storage) {
    try {
      storage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(list));
      return;
    } catch {
      // Fall back to in-memory map if localStorage is full/disabled.
    }
  }
  memoryFallback.clear();
  for (const item of list) {
    if (item?.id) memoryFallback.set(item.id, item);
  }
}

function resolveStorage(override) {
  if (override !== undefined) return override;
  try {
    return typeof globalThis !== "undefined" && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function normalizeBundle(bundle) {
  const plainSession = serializeForRtdb(bundle.session);
  const plainPlayers = (bundle.players || []).map((p) => ({
    studentId: p.studentId,
    displayName: p.displayName || "Player",
    avatarUrl: p.avatarUrl ?? null,
  }));
  const plainQuestions = serializeForRtdb(bundle.questions || []);
  return {
    id: bundle.id,
    hostId: bundle.hostId || plainSession?.hostId,
    queuedAt: bundle.queuedAt || Date.now(),
    session: plainSession,
    players: plainPlayers,
    questions: plainQuestions,
  };
}

function hydrateBundle(item) {
  if (!item) return null;
  const s = item.session || {};
  return {
    ...item,
    session: {
      ...s,
      id: item.id,
      createdAt: asTimestamp(s.createdAt) ?? Timestamp.fromMillis(item.queuedAt || Date.now()),
      updatedAt: asTimestamp(s.updatedAt) ?? Timestamp.fromMillis(item.queuedAt || Date.now()),
      finishedAt: asTimestamp(s.finishedAt) ?? Timestamp.fromMillis(item.queuedAt || Date.now()),
      expiresAt: asTimestamp(s.expiresAt) ?? Timestamp.fromMillis(Date.now() + 29 * 24 * 3600000),
      questionStartedAt: asTimestamp(s.questionStartedAt),
      closedAt: asTimestamp(s.closedAt),
      ...(s.raceStartAt != null && { raceStartAt: asTimestamp(s.raceStartAt) }),
    },
  };
}

/**
 * Queue a completed game report locally when Firestore cannot accept writes (e.g., quota exhausted).
 */
export function enqueuePendingReport(bundle, storage = resolveStorage()) {
  const normalized = normalizeBundle(bundle);
  if (!normalized.id || !normalized.hostId) return null;
  const current = readStore(storage).filter((entry) => entry?.id !== normalized.id);
  current.unshift(normalized);
  writeStore(current, storage);
  return normalized;
}

/**
 * Remove a report from the local Sync Outbox after it has been persisted to Firestore.
 */
export function removePendingReport(sessionId, storage = resolveStorage()) {
  if (!sessionId) return;
  const next = readStore(storage).filter((entry) => entry?.id !== sessionId);
  writeStore(next, storage);
}

/**
 * Check whether a session still has an unsynced local report waiting in the outbox.
 */
export function hasPendingReport(sessionId, storage = resolveStorage()) {
  if (!sessionId) return false;
  return readStore(storage).some((entry) => entry?.id === sessionId);
}

/**
 * List all unsynced local reports belonging to a teacher, newest first.
 */
export function listPendingReports(hostId, storage = resolveStorage()) {
  return readStore(storage)
    .filter((entry) => entry && (!hostId || entry.hostId === hostId))
    .map(hydrateBundle);
}

/**
 * Retrieve a single unsynced local report for a teacher by session ID.
 */
export function getPendingReport(hostId, sessionId, storage = resolveStorage()) {
  const match = readStore(storage).find(
    (entry) => entry?.id === sessionId && (!hostId || entry.hostId === hostId),
  );
  return hydrateBundle(match);
}

/**
 * Write a finished game report in a compact 2-document Firestore batch (session + private quiz + players).
 * Queues the bundle in localStorage if Firestore hits quota exhaustion or network outage.
 */
export async function archiveReportToFirestore(db, bundle, { storage = resolveStorage(), batchFactory } = {}) {
  const normalized = normalizeBundle(bundle);
  const s = normalized.session;
  const createdMs = toMillis(s.createdAt) ?? Date.now();
  const finishedMs = Math.max(createdMs, toMillis(s.finishedAt) ?? Date.now());
  const expiresMs = Math.max(Date.now() + 3600000, toMillis(s.expiresAt) ?? Date.now() + 29 * 24 * 3600000);
  const startedMs = toMillis(s.questionStartedAt);
  const closedMs = toMillis(s.closedAt);

  const sessionPayload = {
    schemaVersion: s.schemaVersion,
    gameType: s.gameType,
    gameId: s.gameId,
    sourceRevision: s.sourceRevision,
    hostId: normalized.hostId,
    classId: s.classId,
    classTag: s.classTag,
    className: s.className,
    title: s.title,
    settings: s.settings,
    status: "finished",
    phase: "finished",
    version: s.version,
    questionCount: s.questionCount,
    qIndex: s.qIndex,
    activeQuestion: s.activeQuestion ?? null,
    questionStartedAt: startedMs == null ? null : Timestamp.fromMillis(startedMs),
    acceptingAnswers: false,
    closedAt: closedMs == null ? null : Timestamp.fromMillis(closedMs),
    eligiblePlayerIds: s.eligiblePlayerIds || [],
    standings: s.standings || [],
    result: s.result ?? null,
    accuracy: s.accuracy || [],
    scoredThrough: s.scoredThrough,
    createdAt: Timestamp.fromMillis(createdMs),
    updatedAt: serverTimestamp(),
    finishedAt: Timestamp.fromMillis(finishedMs),
    expiresAt: Timestamp.fromMillis(expiresMs),
    ...(s.mode ? { mode: s.mode, modeSettings: s.modeSettings } : {}),
    ...(s.mode === "team_battle" ? { teamState: s.teamState || {} } : {}),
  };

  const privatePayload = {
    questions: normalized.questions,
    players: normalized.players,
    sourceRevision: s.sourceRevision,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(expiresMs + 24 * 3600000),
  };

  try {
    const batch = batchFactory ? batchFactory(db) : writeBatch(db);
    const sessionRef = doc(db, "gameSessions", normalized.id);
    const privateRef = doc(sessionRef, "private", "quiz");
    batch.set(sessionRef, sessionPayload);
    batch.set(privateRef, privatePayload);
    await batch.commit();
    removePendingReport(normalized.id, storage);
    invalidateCache("game-history:");
    return { synced: true, queued: false };
  } catch (err) {
    if (!isQuotaError(err) && (typeof navigator === "undefined" || navigator.onLine)) {
      // Queue on any write failure so completed classroom results are never lost.
      enqueuePendingReport(normalized, storage);
      return { synced: false, queued: true, error: err };
    }
    enqueuePendingReport(normalized, storage);
    return { synced: false, queued: true, error: err };
  }
}

/**
 * Attempt to flush all queued game reports for a teacher; stops early on quota errors.
 */
export async function flushPendingReports(db, hostId, { storage = resolveStorage(), batchFactory } = {}) {
  if (!db || !hostId) return { flushed: 0, remaining: 0 };
  const pending = readStore(storage).filter((entry) => entry?.hostId === hostId);
  let flushed = 0;
  for (const entry of pending) {
    const res = await archiveReportToFirestore(db, entry, { storage, batchFactory });
    if (res.synced) {
      flushed++;
    } else if (isQuotaError(res.error)) {
      break;
    }
  }
  const remaining = readStore(storage).filter((entry) => entry?.hostId === hostId).length;
  return { flushed, remaining };
}
