export const modes = { live_quiz: "Live Quiz", speed_race: "Speed Race", team_battle: "Team Battle" };
export const teams = ["Inferno", "Tidal", "Venom", "Thunder"];
export const modeName = (s) => modes[s.mode] || modes.live_quiz;

export function modeFields(mode, count, questions, trackId = "island", kingdoms) {
  if (mode === "live_quiz") return {};
  const max = questions.reduce((sum, q, i) => sum + Math.round(q.points * (1 + Math.min(5, i) * 0.05)), 0);
  if (mode === "speed_race") {
    if (!["island", "volcano"].includes(trackId)) throw Error("Unknown track");
    return { mode, modeSettings: { max, trackId } };
  }
  if (mode !== "team_battle" || !Number.isInteger(count) || count < 2 || count > 4)
    throw Error("Invalid mode or team count.");
  if (
    kingdoms &&
    (!Array.isArray(kingdoms) ||
      kingdoms.length !== count ||
      new Set(kingdoms).size !== count ||
      kingdoms.some((i) => !Number.isInteger(i) || i < 0 || i >= teams.length))
  )
    throw Error("Choose a different kingdom for each team.");
  return { mode, modeSettings: { max, count, ...(kingdoms && { kingdoms }) }, teamState: {} };
}

export function joinOrder(players) {
  return players
    .filter((p) => p.state === "joined")
    .sort((a, b) => a.joinedAt.toMillis() - b.joinedAt.toMillis() || (a.studentId < b.studentId ? -1 : 1))
    .map((p) => p.studentId);
}

export function balance(s, ids, reset = false) {
  const map = reset ? {} : { ...s.teamState };
  const sizes = Array(s.modeSettings.count).fill(0);
  for (const id of ids) if (Object.hasOwn(map, id)) sizes[map[id]]++;
  for (const id of ids)
    if (!Object.hasOwn(map, id)) {
      const i = sizes.indexOf(Math.min(...sizes));
      map[id] = i;
      sizes[i]++;
    }
  return map;
}

export function scoreMode(s, patch) {
  if (!s.mode) return patch;
  const practice = !s.modeSettings.max;
  const rows = patch.standings;
  if (s.mode === "speed_race") {
    for (const row of rows) {
      const prior = s.standings.find((r) => r.studentId === row.studentId);
      row.previousRank = prior?.rank ?? row.rank;
      row.firstRank = prior?.firstRank ?? prior?.rank ?? row.rank;
      row.bestStreak = Math.max(prior?.bestStreak ?? 0, row.streak || 0);
      row.distance = (practice ? row.correctCount : row.score) / (s.modeSettings.max || s.questionCount);
    }
  } else {
    const build = [];
    const correct = new Set(patch.result?.correctIds ?? []);
    const values = teams.slice(0, s.modeSettings.count).map((_, i) => {
      const members = rows.filter(
        (r) => s.teamState[r.studentId] === i && s.eligiblePlayerIds.includes(r.studentId),
      );
      build.push(members.filter((r) => correct.has(r.studentId)).length / (members.length || 1));
      const points = members.reduce(
        (n, r) => n + (practice ? Number(patch.result.correctIds.includes(r.studentId)) * 100 : r.lastPoints),
        0,
      );
      return Math.round(points / (members.length || 1));
    });
    Object.assign(patch.accuracy.at(-1), { teamPoints: values, teamBuild: build });
  }
  return patch;
}

// Each scored round earns up to one unit per team, independent of speed or roster size.
export function construction(s, i) {
  const target = (s.questionCount || 1) * 0.6;
  const earned = s.accuracy.reduce((n, a) => n + (a.teamBuild?.[i] ?? 0), 0);
  const last = s.accuracy.at(-1)?.teamBuild?.[i] ?? 0;
  const progress = (n) => Math.min(100, Math.floor((n / target) * 100 + 1e-8));
  const percent = progress(earned);
  const level = Math.floor(percent / 25);
  return { percent, level, upgraded: level > Math.floor(progress(earned - last) / 25), last };
}

export function teamTable(s) {
  if (s.mode !== "team_battle") return [];
  const slots = s.modeSettings.kingdoms ?? teams.slice(0, s.modeSettings.count).map((_, i) => i);
  const table = slots.map((kingdom, i) => {
    const members = s.standings.filter((r) => s.teamState[r.studentId] === i);
    const sum = (key) => members.reduce((n, r) => n + r[key], 0);
    let score = 0,
      streak = 0,
      gain = 0;
    for (const { teamPoints: p } of s.accuracy) {
      gain = p[i];
      score += gain;
      streak = p.every((v, j) => j === i || v < gain) ? streak + 1 : 0;
    }
    return {
      name: teams[kingdom],
      kingdom,
      build: construction(s, i),
      i,
      members,
      score,
      streak,
      gain,
      accuracy: sum("correctCount") / (sum("attempts") || 1),
      time: sum("responses") ? sum("answeredMs") / sum("responses") : Number.MAX_SAFE_INTEGER,
    };
  });
  const compare = (a, b) => b.score - a.score || b.accuracy - a.accuracy || a.time - b.time;
  table.sort(compare);
  table.forEach((t, i) => {
    t.rank = i && !compare(t, table[i - 1]) ? table[i - 1].rank : i + 1;
  });
  return table;
}
