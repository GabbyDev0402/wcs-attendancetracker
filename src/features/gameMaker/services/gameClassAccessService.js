import {
  collection, doc, getDocsFromServer, query, runTransaction, serverTimestamp, where,
} from "firebase/firestore";
import { ref as rtdbRef, update as rtdbUpdate } from "firebase/database";
import { getAssignedGameClasses } from "../utils/classIdentity.js";
import { encodeRtdbKey } from "../utils/rtdbAdapter.js";

export async function reconcileAllTeachers(db, admin, rtdb = null) {
  if (admin?.role !== "admin" || !admin.id) throw new Error("Administrator access is required.");
  const [teachers, records] = await Promise.all([
    getDocsFromServer(query(collection(db, "users"), where("role", "==", "teacher"))),
    getDocsFromServer(collection(db, "gameClassAccess")),
  ]);
  const byTeacher = new Map();
  for (const record of records.docs) {
    const data = record.data();
    if (!byTeacher.has(data.teacherId)) byTeacher.set(data.teacherId, new Map());
    byTeacher.get(data.teacherId).set(record.id, data);
  }
  const result = { total: teachers.size, completed: 0, changed: 0, duplicates: [], failed: [] };
  for (const teacher of teachers.docs) {
    const label = teacher.data().name || teacher.id;
    try {
      const desired = getAssignedGameClasses(teacher.id, teacher.data().assignments);
      const existing = byTeacher.get(teacher.id) ?? new Map();
      const tags = new Set(desired.map(item => item.classTag));
      const mismatch = desired.some(item => Object.entries(item).some(([key, value]) =>
        existing.get(item.classTag)?.[key] !== value));
      if (mismatch || [...existing].some(([tag, data]) => data.enabled && !tags.has(tag))) {
        // Re-read inside the transaction so a concurrent assignment edit wins.
        const { changed } = await reconcileGameClassAccess(db, admin, teacher.id, undefined, rtdb);
        result.changed += changed;
      }
      if (desired.some(item => !item.enabled)) result.duplicates.push(label);
    } catch (error) {
      result.failed = [...result.failed, label + " (" + (error.code || error.message) + ")"];
    }
    result.completed++;
  }
  return result;
}

export async function reconcileGameClassAccess(db, admin, teacherId, assignments, rtdb = null) {
  if (admin?.role !== "admin" || !admin.id) throw new Error("Administrator access is required.");

  const teacherRef = doc(db, "users", teacherId);
  const existing = await getDocsFromServer(query(
    collection(db, "gameClassAccess"), where("teacherId", "==", teacherId),
  ));

  const revokedTags = [];
  const result = await runTransaction(db, async (transaction) => {
    const teacher = (await transaction.get(teacherRef)).data();
    if (teacher?.role !== "teacher") throw new Error("The teacher profile is unavailable.");

    const previous = getAssignedGameClasses(teacherId, teacher.assignments);
    const desired = getAssignedGameClasses(teacherId, assignments ?? teacher.assignments);
    const desiredByTag = new Map(desired.map((item) => [item.classTag, item]));
    // Include the current profile's tags to handle assignment edits made after the outer query.
    const tags = new Set([...existing.docs.map(({ id }) => id), ...previous.map(({ classTag }) => classTag), ...desiredByTag.keys()]);
    if (tags.size > 150) {
      throw new Error("This teacher has too many class records for an atomic sync. Ask the Firebase administrator to reconcile them.");
    }
    const accesses = await Promise.all([...tags].map((tag) =>
      transaction.get(doc(db, "gameClassAccess", tag))));
    const changes = [];
    for (const access of accesses) {
      const before = access.data();
      const after = desiredByTag.get(access.id) ?? (before && {
        teacherId, classId: before.classId, classTag: access.id, className: before.className, enabled: false,
      });
      if (!after || (before && Object.entries(after).every(([key, value]) => before[key] === value))) continue;
      if (before?.enabled === true && !after.enabled) revokedTags.push(access.id);
      changes.push({ ref: access.ref, after, revoke: before?.enabled === true && !after.enabled });
    }

    const revocations = await Promise.all(changes.filter(({ revoke }) => revoke).map(async ({ after }) => {
      const lock = await transaction.get(doc(db, "activeGames", after.classTag));
      const active = lock.data();
      if (active?.hostId !== teacherId || active.classTag !== after.classTag) return null;
      const session = await transaction.get(doc(db, "gameSessions", active.sessionId));
      const state = session.data();
      if (state && (state.hostId !== teacherId || state.classTag !== after.classTag)) return null;
      return { lock, session };
    }));

    if (assignments !== undefined) transaction.update(teacherRef, { assignments });
    for (const { ref, after } of changes) transaction.set(ref, { ...after, updatedAt: serverTimestamp() });
    for (const revocation of revocations) {
      if (!revocation) continue;
      const { lock, session } = revocation;
      const state = session.data();
      if (state?.status === "active") {
        transaction.update(session.ref, {
          status: "abandoned",
          acceptingAnswers: false,
          version: state.version + 1,
          updatedAt: serverTimestamp(),
          finishedAt: serverTimestamp(),
        });
      }
      transaction.delete(lock.ref);
    }
    return { changed: changes.length, ambiguous: desired.filter(({ enabled }) => !enabled).length };
  });

  if (rtdb && revokedTags.length) {
    try {
      const patch = {};
      for (const revokedTag of revokedTags) {
        const encoded = encodeRtdbKey(revokedTag);
        patch[`activeGames/${encoded}`] = null;
        patch[`hostActiveGames/${teacherId}/${encoded}`] = null;
      }
      await rtdbUpdate(rtdbRef(rtdb), patch);
    } catch {
      // Best-effort cleanup of RTDB active locks; admin may not have RTDB lock ownership.
    }
  }
  return result;
}
