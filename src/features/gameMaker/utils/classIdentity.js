function normalizeClassPart(value) {
  return value.replace(/\s+/g, "-").toLowerCase();
}

export function getAssignedGameClasses(teacherId, assignments) {
  if (typeof teacherId !== "string" || !teacherId || teacherId.includes("/")) {
    throw new Error("A valid teacher ID is required.");
  }

  const counts = new Map();
  const classes = new Map();
  for (const assignment of Array.isArray(assignments) ? assignments : []) {
    const grade = assignment?.grade || assignment?.gradeLevel || "Grade 1";
    const subject = assignment?.subject;
    if (typeof grade !== "string" || typeof subject !== "string" || !subject.trim()) {
      continue;
    }
    const classId = `${normalizeClassPart(grade)}-${normalizeClassPart(subject)}`;
    const classTag = `${teacherId}_${classId}`;
    const className = `${grade} - ${subject}`;
    if (classTag.includes("/") || classId.length > 180 || className.length > 240) continue;

    counts.set(classTag, (counts.get(classTag) || 0) + 1);
    if (!classes.has(classTag)) classes.set(classTag, { teacherId, classId, classTag, className });
  }

  return [...classes.values()].map((item) => ({
    ...item,
    enabled: counts.get(item.classTag) === 1,
  }));
}
