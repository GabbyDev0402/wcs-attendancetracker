import {
  collection, doc, getDocsFromServer, query, runTransaction, serverTimestamp, where,
} from "firebase/firestore";
import { getAssignedGameClasses } from "../utils/classIdentity.js";

// Enable after merging and verifying the rules against the portal's deployed configuration.
export const isGameClassAccessSyncEnabled = import.meta.env?.VITE_GAME_MAKER_ACCESS_SYNC === "true";

export async function reconcileAllTeachers(db, admin, progress = () => {}) {
  if (admin?.role !== "admin" || !admin.id) throw new Error("Administrator access is required.");
  const teachers = await getDocsFromServer(query(collection(db, "users"), where("role", "==", "teacher")));
  const result = { total: teachers.size, completed: 0, changed: 0, duplicates: [], failed: [] };
  progress({ ...result });
  for (const teacher of teachers.docs) {
    const label = teacher.data().name || teacher.id;
    try {
      const { changed, ambiguous } = await reconcileGameClassAccess(db, admin, teacher.id);
      result.changed += changed;
      if (ambiguous) result.duplicates = [...result.duplicates, label];
    } catch (error) {
      result.failed = [...result.failed, label + " (" + (error.code || error.message) + ")"];
    }
    result.completed++;
    progress({ ...result });
  }
  return result;
}

export async function reconcileGameClassAccess(db, admin, teacherId, assignments) {
  if (admin?.role !== "admin" || !admin.id) throw new Error("Administrator access is required.");

  const teacherRef = doc(db, "users", teacherId);
  const existing = await getDocsFromServer(query(
    collection(db, "gameClassAccess"), where("teacherId", "==", teacherId),
  ));

  return runTransaction(db, async (transaction) => {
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
}
