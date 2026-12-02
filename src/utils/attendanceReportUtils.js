/**
 * Pure Monthly Attendance Report aggregation and CSV helpers
 * shared by Teacher MonthlyReports and Admin Attendance Reports tab.
 * Zero Firebase or browser-DOM imports so Node unit tests can import directly.
 */

import { formatStudentName } from "./helpers.js";

export const MONTH_OPTIONS = [
  { val: "01", name: "January" },
  { val: "02", name: "February" },
  { val: "03", name: "March" },
  { val: "04", name: "April" },
  { val: "05", name: "May" },
  { val: "06", name: "June" },
  { val: "07", name: "July" },
  { val: "08", name: "August" },
  { val: "09", name: "September" },
  { val: "10", name: "October" },
  { val: "11", name: "November" },
  { val: "12", name: "December" }
];

export function buildTeacherClassList(teacher = {}) {
  const teacherId = teacher?.id || teacher?.uid || "";
  if (!teacherId) return [];

  const seenTags = new Set();
  const list = [];

  for (const asg of teacher?.assignments || []) {
    if (!asg || !asg.subject) continue;
    const g = asg.grade || asg.gradeLevel || "Grade 1";
    const classSlug = `${g.replace(/\s+/g, "-").toLowerCase()}-${asg.subject
      .replace(/\s+/g, "-")
      .toLowerCase()}`;
    const classTag = `${teacherId}_${classSlug}`;
    if (seenTags.has(classTag)) continue;
    seenTags.add(classTag);

    const gradeNum = parseInt(g.replace(/\D/g, ""), 10);
    let section = "Elementary";
    if (!isNaN(gradeNum)) {
      if (gradeNum > 8) section = "High School";
      else if (gradeNum > 5) section = "Middle School";
    }

    list.push({
      id: classTag,
      tag: classTag,
      slug: classSlug,
      name: `${g} - ${asg.subject}`,
      grade: g,
      subject: asg.subject,
      section
    });
  }

  return list;
}

function getStudentSessionRecord(session, student) {
  const primaryId = student?.id || student?.uid || "";
  const altId = student?.uid && student.uid !== primaryId ? student.uid : "";

  if (Array.isArray(session?.records)) {
    return (
      session.records.find(
        (r) =>
          r?.studentId === primaryId ||
          r?.id === primaryId ||
          (altId && (r?.studentId === altId || r?.id === altId))
      ) || null
    );
  }

  if (session?.attendance && typeof session.attendance === "object") {
    const val = session.attendance[primaryId] ?? (altId ? session.attendance[altId] : undefined);
    if (typeof val === "object" && val !== null) return val;
    if (typeof val === "string") return { status: val, minutesLate: 0 };
  }

  return null;
}

function doesStudentBelongToClass(student, targetClass, teacherId) {
  if (Array.isArray(student?.enrolledClasses)) {
    return (
      student.enrolledClasses.includes(targetClass.id) ||
      student.enrolledClasses.includes(targetClass.tag)
    );
  }

  const isEnrolledByTeacher =
    (Array.isArray(student?.enrolledTeachers) && student.enrolledTeachers.includes(teacherId)) ||
    student?.teacherId === teacherId;
  const matchesClass =
    student?.classId === targetClass.slug ||
    student?.classId === targetClass.tag ||
    student?.classId === targetClass.id;
  return isEnrolledByTeacher && matchesClass;
}

function doesSessionBelongToTeacherClass(session, targetClass, teacherId, monthPrefix) {
  if (!session?.date || !String(session.date).startsWith(monthPrefix)) return false;
  if (session.teacherId && session.teacherId !== teacherId) return false;

  const sessionClassTag = `${session.teacherId || teacherId}_${session.classId || ""}`;
  const matchesTag =
    sessionClassTag === targetClass.tag ||
    session.classId === targetClass.tag ||
    sessionClassTag === targetClass.id;
  const matchesSlug = session.classId === targetClass.slug;
  const matchesGradeSubj =
    session.grade === targetClass.grade && session.subject === targetClass.subject;

  return matchesTag || matchesSlug || matchesGradeSubj;
}

export function computeSingleClassMonthlyReport(
  targetClass,
  teacherId,
  allStudents = [],
  allSessions = [],
  year,
  month
) {
  const prefix = `${year}-${month}`;
  const enrolledStudents = (allStudents || []).filter((s) =>
    doesStudentBelongToClass(s, targetClass, teacherId)
  );
  const filteredSessions = (allSessions || []).filter((s) =>
    doesSessionBelongToTeacherClass(s, targetClass, teacherId, prefix)
  );

  const studentStats = enrolledStudents.map((student) => ({
    id: student.id || student.uid,
    studentCode: student.studentCode || "",
    name: formatStudentName(student),
    present: 0,
    late: 0,
    absent: 0,
    excused: 0,
    minutesLate: 0,
    total: 0
  }));

  filteredSessions.forEach((session) => {
    enrolledStudents.forEach((student, idx) => {
      const rec = getStudentSessionRecord(session, student);
      if (!rec) return;
      const stat = studentStats[idx];
      const status = typeof rec === "object" ? rec.status : rec;
      const mins = Number(rec?.minutesLate) || 0;

      if (status === "present") stat.present += 1;
      else if (status === "late") {
        stat.late += 1;
        stat.minutesLate += mins;
      } else if (status === "absent") stat.absent += 1;
      else if (status === "excused") stat.excused += 1;

      stat.total += 1;
    });
  });

  const formattedData = studentStats.map((stat) => {
    const attended = stat.present + stat.late + stat.excused;
    const rate = stat.total > 0 ? Math.round((attended / stat.total) * 100) : 100;
    return {
      ...stat,
      rate,
      status: rate >= 90 ? "Excellent" : rate >= 80 ? "Good" : "At Risk"
    };
  });

  const loggedStudents = formattedData.filter((s) => s.total > 0);
  const avgRate =
    loggedStudents.length > 0
      ? Math.round(loggedStudents.reduce((acc, curr) => acc + curr.rate, 0) / loggedStudents.length)
      : null;
  const perfectCount = formattedData.filter((s) => s.absent === 0 && s.total > 0).length;
  const atRiskCount = formattedData.filter((s) => s.rate < 85 && s.total > 0).length;

  return {
    classInfo: targetClass,
    students: formattedData,
    matchedSessionIds: filteredSessions.map((s) => s.id || `${s.classId}_${s.date}`),
    stats: {
      avgRate,
      perfectCount,
      atRiskCount,
      totalLogsCount: filteredSessions.length
    }
  };
}

export function computeTeacherMonthlyReport(
  teacher = {},
  allStudents = [],
  allSessions = [],
  year,
  month
) {
  const teacherId = teacher?.id || teacher?.uid || "";
  const teacherName = teacher?.name || teacher?.email || "Teacher";
  const classList = buildTeacherClassList(teacher);
  const classReports = classList.map((cls) =>
    computeSingleClassMonthlyReport(cls, teacherId, allStudents, allSessions, year, month)
  );

  const prefix = `${year}-${month}`;
  const uniqueSessionKeys = new Set();
  (allSessions || []).forEach((s) => {
    if (s?.teacherId === teacherId && s?.date && String(s.date).startsWith(prefix)) {
      uniqueSessionKeys.add(s.id || `${s.classId}_${s.date}`);
    }
  });
  classReports.forEach((cr) => {
    (cr.matchedSessionIds || []).forEach((k) => uniqueSessionKeys.add(k));
  });

  const activeReports = classReports.filter((r) => r.stats.totalLogsCount > 0);
  const loggedStudentRows = activeReports.flatMap((r) => r.students.filter((s) => s.total > 0));
  const avgRate =
    loggedStudentRows.length > 0
      ? Math.round(loggedStudentRows.reduce((sum, s) => sum + s.rate, 0) / loggedStudentRows.length)
      : null;

  const uniqueEnrolled = new Set();
  classReports.forEach((cr) => cr.students.forEach((s) => uniqueEnrolled.add(s.id)));

  return {
    teacherId,
    teacherName,
    teacherEmail: teacher?.email || "",
    classCount: classList.length,
    activeClassesCount: activeReports.length,
    enrolledCount: uniqueEnrolled.size,
    totalLogsCount: uniqueSessionKeys.size,
    avgRate,
    perfectCount: loggedStudentRows.filter((s) => s.absent === 0).length,
    atRiskCount: loggedStudentRows.filter((s) => s.rate < 85).length,
    classReports
  };
}

export function computeSchoolMonthlyAttendanceSummary(
  teachers = [],
  allStudents = [],
  allSessions = [],
  year,
  month
) {
  const sortedTeachers = [...(teachers || [])]
    .filter((t) => !t?.role || t.role === "teacher")
    .sort((a, b) => (a?.name || "").localeCompare(b?.name || ""));

  const teacherReports = sortedTeachers.map((t) =>
    computeTeacherMonthlyReport(t, allStudents, allSessions, year, month)
  );

  const loggedStudentRows = teacherReports.flatMap((tr) =>
    tr.classReports
      .filter((cr) => cr.stats.totalLogsCount > 0)
      .flatMap((cr) => cr.students.filter((s) => s.total > 0))
  );

  const avgRate =
    loggedStudentRows.length > 0
      ? Math.round(loggedStudentRows.reduce((sum, s) => sum + s.rate, 0) / loggedStudentRows.length)
      : null;

  const schoolStats = {
    avgRate,
    perfectCount: teacherReports.reduce((sum, t) => sum + t.perfectCount, 0),
    atRiskCount: teacherReports.reduce((sum, t) => sum + t.atRiskCount, 0),
    totalLogsCount: teacherReports.reduce((sum, t) => sum + t.totalLogsCount, 0),
    activeTeachersCount: teacherReports.filter((t) => t.totalLogsCount > 0).length,
    totalTeachersCount: teacherReports.length
  };

  return { teacherReports, schoolStats };
}

function escapeCsvCell(value) {
  const s = String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildMonthlyAttendanceCsv({
  teacherReports = [],
  selectedTeacherId = "ALL"
}) {
  const targetTeachers =
    selectedTeacherId === "ALL"
      ? teacherReports
      : teacherReports.filter((t) => t.teacherId === selectedTeacherId);

  const headers = [
    "Teacher",
    "Class",
    "Student Name",
    "Student Code",
    "Present",
    "Late",
    "Excused",
    "Absent",
    "Minutes Late",
    "Total Sessions",
    "Attendance Rate (%)",
    "Status"
  ];

  const rows = [];
  for (const tr of targetTeachers) {
    for (const cr of tr.classReports || []) {
      if (cr.students.length === 0) continue;
      for (const st of cr.students) {
        rows.push([
          escapeCsvCell(tr.teacherName),
          escapeCsvCell(cr.classInfo?.name || ""),
          escapeCsvCell(st.name),
          escapeCsvCell(st.studentCode),
          st.present,
          st.late,
          st.excused,
          st.absent,
          st.minutesLate,
          st.total,
          cr.stats.totalLogsCount > 0 ? st.rate : "N/A",
          escapeCsvCell(cr.stats.totalLogsCount > 0 ? st.status : "No logs")
        ]);
      }
    }
  }

  return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
}
