import { useEffect, useRef, useState } from "react";
import { construction } from "../utils/modes";
import { soundCue } from "../utils/sessionTiming";
import { startMusic } from "../utils/quizMusic";

const notes = {
  start: [440, 660],
  tick: [880],
  upgrade: [523,659,784,1047,1319,1568],
  reveal: [659, 784, 988],
  leaderboard: [523, 784],
  finished: [523, 659, 784, 1047, 1319],
};

function play(ctx, cue, game) {
  const length = cue === "tick" ? 0.08 : 0.28;
  notes[cue].forEach((frequency, i) => {
    const start = ctx.currentTime + i * 0.11;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = frequency * (game==="team_battle"?.75:1);
    if(game==="speed_race" && cue==="leaderboard"){
      tone.type="triangle";
      tone.frequency.value=110;
      tone.frequency.exponentialRampToValueAtTime(frequency*1.5,start+length);
    }
    if(game==="team_battle")tone.type="triangle";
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
  const [music, setMusic] = useState(false);
  const [volume, setVolume] = useState(()=>{
    try { return Math.max(0,Math.min(100,Number(localStorage.getItem("quiz-volume")??40))); }
    catch { return 40; }
  });
  useEffect(()=>{
    try { localStorage.setItem("quiz-volume",String(volume)); } catch { /* Session only */ }
  },[volume]);
  const track = useRef(null);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!window.AudioContext) return;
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
  }, []);

  const mode = !music || muted || paused || hidden || session?.status !== "active" ? null :
    session.phase === "lobby" ? "lobby" : session.phase === "question" && session.acceptingAnswers && seconds > 0 ? "round" : null;
  useEffect(() => {
    if (!mode || !audio.current) return;
    track.current = startMusic(audio.current, mode, session?.mode);
    return () => { track.current?.stop(); track.current = null; };
  }, [mode,session?.mode]);
  const duck = mode === "round" && seconds <= 3;
  useEffect(() => {
    track.current?.volume(volume / 100 * (duck ? 0.25 : 1));
  }, [mode, volume, duck]);

  useEffect(() => {
    if (!session) return;
    const cue = soundCue(session, seconds);
    const key = session.qIndex + "/" + cue + (cue === "tick" ? seconds : "");
    const previous = last.current;
    last.current = key;
    if (!previous || previous === key || !cue || muted || paused || document.hidden ||
        audio.current?.state !== "running") return;
    const upgrade=cue==="reveal"&&session.teamState&&Array.from({length:session.modeSettings.count},(_,i)=>construction(session,i).upgraded).some(Boolean);
    play(audio.current, upgrade?"upgrade":cue,session.mode);
  }, [session, seconds, paused, muted]);
  return { muted, toggleMute: () => setMuted(value => !value), music, volume, setVolume,
    toggleMusic: () => setMusic(value => !value) };
}
