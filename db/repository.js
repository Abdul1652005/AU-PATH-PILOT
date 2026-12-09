const db = require('./database');
const { Timetable, CourseSection } = require('../models/entities');

const isLabCourse = name => /(^|[^a-z0-9])(lab|laboratory)([^a-z0-9]|$)/i.test(String(name || ''));
const isAdvisory = name => /^advisory(?:$|[^a-z0-9])/i.test(String(name || ''));

function weeklyMeetingsBySubject() {
  const counts = new Map();
  db.prepare(`
    SELECT cs.subjectId, cs.sectionId, COUNT(ts.timetableId) AS meetingCount
    FROM course_sections cs LEFT JOIN timetable_slots ts ON ts.sectionId = cs.sectionId
    GROUP BY cs.sectionId
  `).all().forEach(row => {
    if (!row.meetingCount) return;
    if (!counts.has(row.subjectId)) counts.set(row.subjectId, []);
    counts.get(row.subjectId).push(Number(row.meetingCount));
  });
  const result = new Map();
  counts.forEach((meetings, subjectId) => {
    const frequencies = new Map();
    meetings.forEach(count => frequencies.set(count, (frequencies.get(count) || 0) + 1));
    const mostCommon = [...frequencies.entries()]
      .sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (mostCommon) result.set(subjectId, mostCommon[0]);
  });
  return result;
}

function resolveCreditHours(subject, meetingsBySubject = new Map()) {
  if (isAdvisory(subject.name)) return 0;
  if (isLabCourse(subject.name)) return 1;
  return meetingsBySubject.get(subject.subjectId) ?? null;
}

function loadSections(where = '', params = []) {
  const meetingsBySubject = weeklyMeetingsBySubject();
  const rows = db.prepare(`
    SELECT cs.sectionId, cs.sectionLabel, cs.shift, s.subjectId, s.code, s.name AS subjectName, s.program, s.semester,
           t.teacherId, t.name AS teacherName, t.department, t.email
    FROM course_sections cs JOIN subjects s ON s.subjectId = cs.subjectId
    LEFT JOIN teachers t ON t.teacherId = cs.teacherId ${where} ORDER BY s.code, cs.sectionLabel
  `).all(...params);
  const slotStmt = db.prepare(`
    SELECT ts.timetableId, ts.day, ts.startTime, ts.endTime, c.roomId, c.roomNumber, c.department AS roomDept
    FROM timetable_slots ts LEFT JOIN classrooms c ON c.roomId = ts.roomId
    WHERE ts.sectionId = ? ORDER BY ts.day, ts.startTime
  `);
  return rows.map(row => new CourseSection({
    sectionId: row.sectionId,
    sectionLabel: row.sectionLabel,
    shift: row.shift,
    subject: {
      subjectId: row.subjectId,
      code: row.code,
      name: row.subjectName,
      creditHours: resolveCreditHours({ subjectId: row.subjectId, name: row.subjectName }, meetingsBySubject),
      program: row.program,
      semester: row.semester,
    },
    teacher: row.teacherId ? {
      teacherId: row.teacherId,
      name: row.teacherName,
      department: row.department,
      email: row.email,
    } : null,
    slots: slotStmt.all(row.sectionId).map(slot => new Timetable({
      timetableId: slot.timetableId,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      classroom: slot.roomId ? {
        roomId: slot.roomId,
        roomNumber: slot.roomNumber,
        department: slot.roomDept,
      } : null,
    })),
  }));
}

module.exports = { db, loadSections, resolveCreditHours };