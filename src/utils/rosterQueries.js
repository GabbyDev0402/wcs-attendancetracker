import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase/config";
import { getAssignedGameClasses } from "../features/gameMaker/utils/classIdentity";

// Legacy profiles may carry a teacherId, a class slug, or a full enrollment tag.
// Preserve these fallback paths without downloading the entire school directory.
export async function teacherStudents(teacher) {
  const users = collection(db, "users");
  const uid = teacher.id;
  const scoped = await getDocs(query(users, where("enrolledTeachers", "array-contains", uid)));
  const profile = d => ({id: d.id, ...d.data()});
  if (!scoped.empty) return scoped.docs.map(profile);

  const classes = getAssignedGameClasses(uid, teacher.assignments);
  const constraints = [where("teacherId", "==", uid)];
  for (let i = 0; i < classes.length; i += 10) {
    const group = classes.slice(i, i + 10);
    constraints.push(where("enrolledClasses", "array-contains-any", group.map(c => c.classTag)));
    constraints.push(where("classId", "in", group.flatMap(c => [c.classId, c.classTag])));
  }
  const rows = new Map();
  for (const filter of constraints) {
    const snapshot = await getDocs(query(users, filter));
    snapshot.forEach(d => {
      if (d.data().role === "student") rows.set(d.id, profile(d));
    });
  }
  return Array.from(rows.values());
}
