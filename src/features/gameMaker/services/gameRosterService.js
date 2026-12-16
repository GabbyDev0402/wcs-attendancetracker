import { collection, doc, query, where } from "firebase/firestore";
import { formatStudentName } from "../../../utils/helpers.js";
import {
  getDocsWithCacheFallback,
  getDocWithCacheFallback,
  isQuotaError,
  loadCachedRoster,
  saveCachedAccess,
  saveCachedRoster,
} from "../utils/firestoreFallback.js";

export const enrollmentQuery = (db, classTag) => query(
  collection(db, "users"),
  where("role", "==", "student"),
  where("enrolledClasses", "array-contains", classTag),
);

export async function getGameRoster(db, teacherId, classTag) {
  try {
    const access = (await getDocWithCacheFallback(doc(db, "gameClassAccess", classTag))).data();
    if (!access?.enabled || access.teacherId !== teacherId) {
      throw new Error("This class is unavailable in Game Maker.");
    }
    saveCachedAccess(classTag, access);
    const rows = rosterRows(await getDocsWithCacheFallback(enrollmentQuery(db, classTag)));
    saveCachedRoster(classTag, rows);
    return rows;
  } catch (err) {
    if (isQuotaError(err)) {
      const cached = loadCachedRoster(classTag);
      if (cached) return cached;
    }
    throw err;
  }
}

export function rosterRows(roster) {
  return roster.docs.map((student) => {
    const profile = student.data();
    return {
      studentId: student.id,
      displayName: formatStudentName(profile).slice(0, 160),
      avatarUrl: profile.photoURL || profile.avatar || null,
    };
  });
}
