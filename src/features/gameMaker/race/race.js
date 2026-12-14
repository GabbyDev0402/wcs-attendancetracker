export const vehicles = ["Blaze", "Thunder", "Bubble", "Frost", "Shadow", "Rocket", "Dino", "Comet"];
export const paints = ["#f51933", "#ff7216", "#ffcb12", "#51c52e", "#22deb9", "#249cff", "#983af5", "#ff66ae"];
export const paintNames = ["Crimson", "Orange", "Gold", "Lime", "Mint", "Blue", "Purple", "Pink"];
export const trackName = (key) => (key === "volcano" ? "Volcano Valley" : "Tropical Dash");

export function defaultCar(uid) {
  let n = 0;
  for (const c of uid) n = (31 * n + c.charCodeAt(0)) >>> 0;
  return { vehicleId: n % 8, paintId: (n >> 3) & 7 };
}
export function preferredCar(uid) {
  try {
    const value = JSON.parse(localStorage.getItem("turbo:" + uid));
    if (
      vehicles[value?.vehicleId] &&
      paints[value?.paintId] &&
      Number.isInteger(value.vehicleId) &&
      Number.isInteger(value.paintId)
    )
      return { vehicleId: value.vehicleId, paintId: value.paintId };
  } catch {
    /* Private browsing */
  }
  return defaultCar(uid);
}

// Session racing numbers come from server join order. No extra client-editable identity fields.
export function drivers(s, players) {
  const joined = players
    .filter((p) => p.state === "joined")
    .sort(
      (a, b) =>
        (a.joinedAt?.toMillis() ?? 0) - (b.joinedAt?.toMillis() ?? 0) || (a.studentId < b.studentId ? -1 : 1),
    );
  const rows = new Map(s.standings.map((r) => [r.studentId, r]));
  return joined
    .map((p, i) => ({ ...defaultCar(p.studentId), ...p, number: i + 1, ...rows.get(p.studentId) }))
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.number - b.number);
}

export function awards(rows, total) {
  const items = [];
  function best(label, list, score) {
    const max = Math.max(...list.map(score));
    if (max > 0)
      items.push([
        label,
        list
          .filter((r) => score(r) === max)
          .map((r) => r.displayName)
          .join(", "),
      ]);
  }
  best("Speed Champion", rows, (r) => Number(r.rank === 1));
  best(
    "Accuracy Ace",
    rows.filter((r) => r.attempts >= total / 2),
    (r) => r.correctCount / r.attempts,
  );
  best("Streak Master", rows, (r) => r.bestStreak ?? 0);
  best("Comeback Racer", rows, (r) => (r.firstRank ?? 0) - r.rank);
  return items;
}

// Perspective road coordinates measured on the two square illustrated courses.
// x,y are centerline positions. Third value is lateral room on each side.
const course = [
  [0.14, 0.835, 0.155],
  [0.26, 0.744, 0.147],
  [0.38, 0.655, 0.136],
  [0.51, 0.57, 0.117],
  [0.65, 0.49, 0.097],
  [0.79, 0.409, 0.075],
  [0.87, 0.344, 0.053],
  [0.877, 0.285, 0.044],
  [0.868, 0.236, 0.04],
];
export function position(index, total, distance, volcano) {
  const lanes = total <= 4 ? 1 : total <= 12 ? 2 : total <= 20 ? 3 : 5;
  const row = Math.floor(index / lanes),
    depth = Math.ceil(total / lanes);
  const side = lanes === 1 ? 0 : ((index % lanes) / (lanes - 1) - 0.5) * 2;
  // Keep closely scored cars separated on the projection. Rank orders grid slots,
  // while points advance the pack. The progress strip uses exact distance.
  const t = Math.max(
    0,
    Math.min(1, 0.06 + 0.58 * (depth === 1 ? 0.35 : 1 - row / (depth - 1)) + 0.3 * distance - 0.012 * side),
  );
  const p = t * (course.length - 1),
    k = Math.min(Math.floor(p), course.length - 2);
  const [x, y, room] = course[k].map((a, j) => a + (course[k + 1][j] - a) * (p - k));
  const d = side * room * (lanes === 2 ? 0.51 : 0.8);
  return {
    x: x + d * (0.95 + 0.25 * t),
    y: y + d * (0.85 - 0.68 * t) + (volcano ? 0.033 : 0),
    size:
      (total <= 4 ? 0.235 : total <= 6 ? 0.195 : total <= 12 ? 0.143 : total <= 20 ? 0.098 : 0.061) *
      (1 - t * 0.56),
    angle: -Math.max(0, t - 0.55) * 1.24,
  };
}
