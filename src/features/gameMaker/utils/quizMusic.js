// Original eight-bar patterns. Each step is an eighth note.
const tracks = {
  lobby: {
    bpm: 94, roots: [48, 45, 41, 43, 48, 45, 41, 43],
    melody: [76, 0, 79, 0, 81, 79, 0, 76, 72, 0, 76, 0, 0, 74, 72, 0,
      69, 72, 0, 76, 0, 72, 69, 0, 71, 0, 74, 0, 79, 0, 0, 0],
  },
  round: {
    bpm: 124, roots: [45, 41, 48, 43, 45, 41, 43, 40],
    melody: [72, 76, 81, 76, 72, 0, 76, 79, 77, 72, 69, 72, 76, 0, 72, 0,
      79, 76, 72, 76, 79, 0, 81, 79, 74, 71, 74, 79, 0, 74, 0, 71],
  },
};

export function startMusic(ctx, mode, game) {
  const track = tracks[mode];
  const race = game==="speed_race";
  const bpm = track.bpm + (race ? 18 : game ? 6 : 0);
  const roots = race ? [48,48,43,46,48,51,43,46] : game ? [41,48,44,46,41,44,48,43] : track.roots;
  const melody = race ? track.melody.map((v,i)=>v&&v+(i%4===0?7:0)) : game ? [...track.melody].reverse() : track.melody;
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  const step = 30 / bpm;
  let time = ctx.currentTime + 0.04;
  let beat = 0;
  function note(midi, length, level, type = "sine") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
    osc.connect(gain).connect(bus);
    osc.start(time);
    osc.stop(time + length);
  }
  function schedule() {
    if (time < ctx.currentTime) time = ctx.currentTime + 0.02;
    while (time < ctx.currentTime + 0.18) {
      const root = roots[Math.floor(beat / 8)];
      const pitch = melody[beat % 32];
      if (pitch) note(pitch - (beat >= 32 ? 12 : 0), step * 1.7, 0.042);
      if (beat % 4 === 0) note(root, step * 3.8, 0.065, "triangle");
      if (beat % 4 === 2) note(root + 7, step * 1.6, 0.035);
      if (mode === "round" && beat % 2 === 0) note(36, 0.13, 0.075);
      time += step;
      beat = (beat + 1) % 64;
    }
  }
  schedule();
  const timer = setInterval(schedule, 80);
  return {
    volume(value) { bus.gain.setTargetAtTime(value, ctx.currentTime, 0.035); },
    stop() {
      clearInterval(timer);
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      setTimeout(() => bus.disconnect(), 150);
    },
  };
}
