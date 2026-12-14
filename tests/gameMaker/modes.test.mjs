import test from "node:test";
import assert from "node:assert/strict";
import {
  construction,
  balance,
  modeFields,
  scoreMode,
  teamTable,
  modeName,
} from "../../src/features/gameMaker/utils/modes.js";

test("default mode preserves the legacy session and team sizes stay balanced up to 50", () => {
  assert.equal(modeName({}), "Live Quiz");
  for (const count of [2, 3, 4]) {
    const s = modeFields("team_battle", count, [{ points: 1000 }]);
    const ids = Array.from({ length: 50 }, (_, i) => String(i));
    s.teamState = balance(s, ids.slice(0, 49));
    const map = balance(s, ids);
    const sizes = Array.from({ length: count }, (_, i) => Object.values(map).filter((v) => v === i).length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    assert.deepEqual(balance({ ...s, teamState: map }, ids.reverse()), map);
  }
});

test("team averages include skips and share exact ties", () => {
  const s = {
    ...modeFields("team_battle", 2, [{ points: 1000 }]),
    teamState: { a: 0, b: 0, c: 1 },
    eligiblePlayerIds: ["a", "b", "c"],
  };
  const standings = [1000, 0, 500].map((lastPoints, i) => ({
    studentId: s.eligiblePlayerIds[i],
    lastPoints,
    correctCount: 0,
    responses: 0,
    attempts: 1,
    answeredMs: 0,
  }));
  const patch = scoreMode(s, { standings, accuracy: [{}] });
  assert.deepEqual(patch.accuracy[0].teamPoints, [500, 500]);
  assert.deepEqual(
    teamTable({ ...s, ...patch }).map((t) => t.rank),
    [1, 1],
  );
  s.modeSettings.max = 0;
  scoreMode(s, { ...patch, result: { correctIds: ["a", "c"] } });
  assert.deepEqual(patch.accuracy[0].teamPoints, [50, 100]);
});

test("practice races use correct counts and scored races account for streak maximum", () => {
  const s = { ...modeFields("speed_race", 2, [{ points: 0 }]), questionCount: 2, standings: [] };
  const patch = { standings: [{ correctCount: 1, score: 0, rank: 1 }] };
  assert.equal(scoreMode(s, patch).standings[0].distance, 0.5);
  assert.equal(modeFields("speed_race", 2, [{ points: 1000 }, { points: 2000 }]).modeSettings.max, 3100);
});

test("Castle Clash keeps the selected identities in reports, including non-default pairs", () => {
  const s = { ...modeFields("team_battle", 2, [], undefined, [3, 2]), accuracy: [], standings: [] };
  assert.deepEqual(
    teamTable(s).map((t) => t.name),
    ["Thunder", "Venom"],
  );
  for (const invalid of [[1, 1], [1, 4], [1], [1, "2"]])
    assert.throws(() => modeFields("team_battle", 2, [], undefined, invalid), /kingdom/);
  delete s.modeSettings.kingdoms;
  assert.deepEqual(
    teamTable(s).map((t) => t.name),
    ["Inferno", "Tidal"],
  );
});
test("Construction uses eligible players, counts skips, excludes late joins and ignores speed and points", () => {
  for (const points of [0, 1000]) {
    const s = {
      ...modeFields("team_battle", 2, [{ points }]),
      questionCount: 1,
      teamState: { a: 0, b: 0, c: 0, d: 1, e: 1, f: 1, g: 1 },
      eligiblePlayerIds: ["a", "b", "d", "e", "f", "g"],
    };
    const patch = scoreMode(s, {
      standings: Object.keys(s.teamState).map((studentId) => ({
        studentId,
        lastPoints: studentId === "a" ? 1000 : 0,
      })),
      accuracy: [{}],
      result: { correctIds: ["a", "d", "e"] },
    });
    assert.deepEqual(patch.accuracy[0].teamBuild, [0.5, 0.5]);
  }
});
test("Four upgrades use the original quiz length, survive reloads and cap at 60 percent average", () => {
  const s = { questionCount: 10, accuracy: [{ teamPoints: [0, 0] }] };
  assert.equal(construction(s, 0).level, 0);
  for (let i = 1; i <= 8; i++) {
    s.accuracy.push({ teamBuild: [0.75, 0] });
    const stage = construction(JSON.parse(JSON.stringify(s)), 0);
    assert.equal(stage.level, Math.floor(i / 2));
    assert.equal(stage.upgraded, i % 2 === 0);
  }
  s.accuracy.push({ teamBuild: [1, 1] });
  assert.equal(construction(s, 0).percent, 100);
  assert.equal(construction(s, 0).upgraded, false);
  assert.equal(construction(s, 1).percent, 16);
});
