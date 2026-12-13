import { useEffect, useRef, useState } from "react";
import { soundCue } from "../utils/sessionTiming";

const notes = {
  start: [440, 660],
  tick: [880],
  reveal: [659, 784, 988],
  leaderboard: [523, 784],
  finished: [523, 659, 784, 1047, 1319],
};

function play(ctx, cue) {
  const length = cue === "tick" ? 0.08 : 0.28;
  notes[cue].forEach((frequency, i) => {
    const start = ctx.currentTime + i * 0.11;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.07, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(gain).connect(ctx.destination);
    tone.start(start);
    tone.stop(start + length);
  });
}

export function useHostSound(session, seconds, paused) {
  const audio = useRef(null);
  const last = useRef(null);
  const [muted, setMuted] = useState(false);
  const enabled = session?.settings.soundEnabled;
  useEffect(() => {
    if (!enabled || !window.AudioContext) return;
    // Browsers allow playback after a host gesture, including after a refresh.
    const unlock = () => {
      try {
        audio.current ??= new AudioContext();
        if (audio.current.state === "suspended") audio.current.resume().catch(() => {});
      } catch { /* Gameplay works without audio. */ }
    };
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => {
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    if (!session) return;
    const cue = soundCue(session, seconds);
    const key = session.qIndex + "/" + cue + (cue === "tick" ? seconds : "");
    const previous = last.current;
    last.current = key;
    if (!previous || previous === key || !cue || muted || paused || document.hidden ||
        audio.current?.state !== "running") return;
    play(audio.current, cue);
  }, [session, seconds, paused, muted]);
  return { muted, toggleMute: () => setMuted(value => !value) };
}
