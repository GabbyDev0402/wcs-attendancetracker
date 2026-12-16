import { Timestamp } from "firebase/firestore";

/**
 * Encode a key for Firebase Realtime Database paths, escaping periods and path characters.
 */
export function encodeRtdbKey(raw) {
  return encodeURIComponent(String(raw ?? "")).replace(/\./g, "%2E");
}

/**
 * Decode a previously encoded Firebase Realtime Database key.
 */
export function decodeRtdbKey(encoded) {
  return decodeURIComponent(String(encoded ?? ""));
}

/**
 * Extract epoch milliseconds from a number, Firestore Timestamp, or plain {seconds, nanoseconds} object.
 */
export function toMillis(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (value && typeof value === "object" && typeof value.seconds === "number") {
    return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
  }
  return null;
}

/**
 * Normalize a timestamp-like value into a Firestore Timestamp instance (or null).
 */
export function asTimestamp(value) {
  if (value == null) return null;
  if (typeof value?.toMillis === "function") return value;
  const ms = toMillis(value);
  return ms == null ? null : Timestamp.fromMillis(ms);
}

/**
 * Restore RTDB array/object maps back into dense JS arrays in numeric key order.
 */
export function toArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort((a, b) => Number(a) - Number(b))
      .map((key) => value[key]);
  }
  return [];
}

/**
 * Restore option alignment and sparse optionImages on a question loaded from RTDB.
 */
export function hydrateRtdbQuestion(q) {
  if (!q || typeof q !== "object") return null;
  const options = toArray(q.options);
  const rawImages = q.optionImages;
  const optionImages = rawImages
    ? Array.from({ length: options.length }, (_, i) => rawImages[i] ?? null)
    : undefined;
  return {
    ...q,
    options,
    ...(q.correctIndices !== undefined && { correctIndices: toArray(q.correctIndices) }),
    ...(optionImages && { optionImages }),
  };
}

/**
 * Hydrate an RTDB live session state snapshot into the Firestore-compatible session shape.
 */
export function hydrateRtdbSession(raw, id) {
  if (!raw || typeof raw !== "object") return null;
  const raceStartAt = asTimestamp(raw.raceStartAt);
  const accuracy = toArray(raw.accuracy).map((item) => ({
    ...item,
    ...(item?.distribution !== undefined && { distribution: toArray(item.distribution) }),
    ...(item?.teamPoints !== undefined && { teamPoints: toArray(item.teamPoints) }),
    ...(item?.teamBuild !== undefined && { teamBuild: toArray(item.teamBuild) }),
  }));
  const result = raw.result
    ? {
        ...raw.result,
        distribution: toArray(raw.result.distribution),
        answeredIds: toArray(raw.result.answeredIds),
        correctIds: toArray(raw.result.correctIds),
        ...(raw.result.correctIndices !== undefined && {
          correctIndices: toArray(raw.result.correctIndices),
        }),
      }
    : null;

  const hydrated = {
    ...raw,
    id: id ?? raw.id,
    eligiblePlayerIds: toArray(raw.eligiblePlayerIds),
    standings: toArray(raw.standings),
    accuracy,
    activeQuestion: hydrateRtdbQuestion(raw.activeQuestion),
    result,
    createdAt: asTimestamp(raw.createdAt),
    updatedAt: asTimestamp(raw.updatedAt),
    expiresAt: asTimestamp(raw.expiresAt),
    questionStartedAt: asTimestamp(raw.questionStartedAt),
    closedAt: asTimestamp(raw.closedAt),
    finishedAt: asTimestamp(raw.finishedAt),
  };

  if (raw.mode === "team_battle") {
    hydrated.teamState = raw.teamState && typeof raw.teamState === "object" ? raw.teamState : {};
  }
  if (raw.modeSettings) {
    hydrated.modeSettings = {
      ...raw.modeSettings,
      ...(raw.modeSettings.kingdoms !== undefined && {
        kingdoms: toArray(raw.modeSettings.kingdoms),
      }),
    };
  }
  if (raceStartAt) {
    hydrated.raceStartAt = raceStartAt;
  } else {
    delete hydrated.raceStartAt;
  }
  return hydrated;
}

/**
 * Hydrate an RTDB activeGames entry with Timestamp helpers.
 */
export function hydrateRtdbActiveGame(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    ...raw,
    createdAt: asTimestamp(raw.createdAt),
    expiresAt: asTimestamp(raw.expiresAt),
  };
}

/**
 * Convert an RTDB players map into an array of player records with hydrated timestamps.
 */
export function hydrateRtdbPlayers(rawMap) {
  if (!rawMap || typeof rawMap !== "object") return [];
  return Object.values(rawMap)
    .filter((p) => p && typeof p === "object")
    .map((p) => ({
      ...p,
      joinedAt: asTimestamp(p.joinedAt) ?? Timestamp.fromMillis(0),
      ...(p.expiresAt !== undefined && { expiresAt: asTimestamp(p.expiresAt) }),
    }));
}

/**
 * Convert an RTDB per-question answers map into an array of answer records.
 */
export function hydrateRtdbAnswers(rawMap, qIndex) {
  if (!rawMap || typeof rawMap !== "object") return [];
  return Object.values(rawMap)
    .filter((a) => a && typeof a === "object" && (qIndex === undefined || a.qIndex === qIndex))
    .map((a) => ({
      ...a,
      submittedAt: asTimestamp(a.submittedAt) ?? Timestamp.fromMillis(0),
      ...(a.selectedIndices !== undefined && { selectedIndices: toArray(a.selectedIndices) }),
    }));
}

/**
 * Recursively convert Firestore Timestamps into epoch milliseconds and strip undefined properties for RTDB.
 */
export function serializeForRtdb(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (Array.isArray(value)) {
    return value.map((item) => {
      const converted = serializeForRtdb(item);
      return converted === undefined ? null : converted;
    });
  }
  if (typeof value === "object") {
    if (".sv" in value) return value;
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      const converted = serializeForRtdb(val);
      if (converted !== undefined) out[key] = converted;
    }
    return out;
  }
  return value;
}
