import { test } from "node:test";
import assert from "node:assert/strict";
import { awards, defaultCar, drivers, position } from "../../src/features/gameMaker/race/race.js";
import { modeFields, scoreMode } from "../../src/features/gameMaker/utils/modes.js";

test("both tracks fit 1 to 50 cars and movement follows progress", () => {
  for (const count of [1, 2, 5, 6, 8, 12, 20, 30, 50])
    for (const volcano of [false, true]) {
      for (let i = 0; i < count; i++) {
        const p = position(i, count, 0, volcano);
        const end = position(i, count, 1, volcano);
        assert.ok(p.x - p.size / 2 >= 0 && p.y < 1 && end.x + end.size / 2 <= 1 && end.y > 0);
        assert.ok(end.y < p.y);
      }
    }
  assert.throws(() => modeFields("speed_race", 2, [], "invalid"), /Unknown/);
});
test("selected paint survives ranking changes and removed players leave the grid", () => {
  const rows = drivers(
    {
      standings: [
        { studentId: "b", rank: 1 },
        { studentId: "a", rank: 2 },
      ],
    },
    ["a", "b", "c"].map((studentId, i) => ({
      studentId,
      joinedAt: { toMillis: () => i },
      state: i === 2 ? "removed" : "joined",
      ...(i ? {} : { vehicleId: 7, paintId: 1 }),
    })),
  );
  assert.deepEqual(
    rows.map((r) => r.number),
    [2, 1],
  );
  assert.equal(rows[1].vehicleId, 7);
  assert.equal(rows[1].paintId, 1);
  assert.equal(rows[0].paintId, defaultCar("b").paintId);
});
test("awards retain best streak, first rank and filter short participation", () => {
  const s = {
    ...modeFields("speed_race", 2, [{ points: 1000 }]),
    standings: [{ studentId: "a", rank: 3, bestStreak: 4, firstRank: 5 }],
  };
  const { standings } = scoreMode(s, {
    standings: [
      { studentId: "a", displayName: "A", rank: 1, score: 700, attempts: 4, correctCount: 3, streak: 1 },
    ],
  });
  const results = Object.fromEntries(
    awards([...standings, { displayName: "B", attempts: 1, correctCount: 1, rank: 2 }], 4),
  );
  assert.equal(standings[0].bestStreak, 4);
  assert.equal(standings[0].firstRank, 5);
  assert.equal(results["Accuracy Ace"], "A");
  assert.equal(results["Comeback Racer"], "A");
});
