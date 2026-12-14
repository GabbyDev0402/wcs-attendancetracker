import test from "node:test";
import assert from "node:assert/strict";
import { cachedQuery, cachedView, clearFirestoreCache, invalidateCache } from "../src/utils/firestoreCache.js";
import { resolveCountWithFallback } from "../src/utils/adminOverviewUtils.js";
import { studentClassSessions } from "../src/utils/studentSessionCache.js";

test.afterEach(clearFirestoreCache);

test("concurrent reads share work, while zero-TTL pages always revalidate on return", async () => {
  let reads = 0;
  const load = () => cachedQuery("games", () => ++reads, { ttlMs: 0 });
  assert.deepEqual(await Promise.all([load(), load()]), [1, 1]);
  assert.equal(await load(), 2);
});

test("logout, invalidation and refresh cannot be undone by older responses", async () => {
  for (const action of ["logout", "invalidate", "refresh"]) {
    const delayed = Promise.withResolvers();
    const old = cachedQuery("record", () => delayed.promise, { forceRefresh: true });
    if (action === "logout") clearFirestoreCache();
    if (action === "invalidate") invalidateCache("rec");
    if (action === "refresh") await cachedQuery("record", () => 2, { forceRefresh: true });
    delayed.resolve(1);
    await old;
    assert.equal(cachedView("record", x => x), action === "refresh" ? 2 : undefined);
  }
});

test("student class pages reuse only complete, same-user results, including empty classes", async () => {
  const variants = new Set(["t_math", "math", "t_art"]);
  const byClass = new Map([["t_math", [1]], ["math", [2]], ["other", [3]]]);
  await cachedQuery("student_sessions_alex", () => ({ variants, byClass }));
  let reads = 0;
  const load = (uid, ids, force = false) =>
    studentClassSessions(uid, ids[0], ids, () => [++reads + 10], force);
  assert.deepEqual(await load("alex", ["t_math", "math"]), [1, 2]);
  assert.deepEqual(await load("alex", ["t_art"]), []);
  assert.deepEqual(await load("alex", ["t_music", "music"]), [11]);
  assert.deepEqual(await load("sam", ["t_math", "math"]), [12]);
  assert.deepEqual(await load("alex", ["t_math", "math"], true), [13]);
  assert.deepEqual(await load("alex", ["t_math", "math"]), [13]);
  assert.equal(reads, 3);
});

test("quota exhaustion never fans out into document scans", async () => {
  const quota = Object.assign(new Error("limit"), {code:"resource-exhausted"});
  let fallbacks = 0;
  await assert.rejects(resolveCountWithFallback(() => { throw quota; }, [() => ++fallbacks]), quota);
  assert.equal(fallbacks, 0);
  const result = await resolveCountWithFallback(() => { throw Error("unsupported"); }, [() => ++fallbacks]);
  assert.equal(result.count, 1);
});
