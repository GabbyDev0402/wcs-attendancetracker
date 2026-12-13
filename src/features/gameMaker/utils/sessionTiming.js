export function remainingMs(start, durationSec, now, offset) {
  const duration = durationSec * 1000;
  if (offset == null) return duration;
  return Math.max(0, Math.min(duration, start + duration - now - offset));
}

export function automaticAction(session, seconds, blocked) {
  if (blocked || session?.status !== "active" || session.phase !== "question") return null;
  if (!session.acceptingAnswers) return session.closedAt && session.scoredThrough < session.qIndex ? "score" : null;
  return seconds === 0 ? "close" : null;
}

export function soundCue(session, seconds) {
  if (!session?.settings.soundEnabled || session.status === "abandoned") return null;
  if (session.phase === "question") {
    if (!session.acceptingAnswers || seconds <= 0) return null;
    return seconds <= 3 ? "tick" : "start";
  }
  return ["reveal", "leaderboard", "finished"].includes(session.phase) ? session.phase : null;
}
