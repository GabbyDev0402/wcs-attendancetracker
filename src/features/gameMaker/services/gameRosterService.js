import { collection, doc, getDocFromServer, getDocsFromServer, query, where } from "firebase/firestore";
import { formatStudentName } from "../../../utils/helpers.js";

export async function getGameRoster(db, teacherId, classTag) {
  const access = (await getDocFromServer(doc(db, "gameClassAccess", classTag))).data();
  if (!access?.enabled || access.teacherId !== teacherId) {
    throw new Error("This class is unavailable in Game Maker.");
  }
  const roster = await getDocsFromServer(query(
    collection(db, "users"),
    where("role", "==", "student"),
    where("enrolledClasses", "array-contains", classTag),
  ));
  return roster.docs.map((student) => {
    const profile = student.data();
    return {
      studentId: student.id,
      displayName: formatStudentName(profile).slice(0, 160),
      avatarUrl: profile.photoURL || profile.avatar || null,
    };
  });
}
