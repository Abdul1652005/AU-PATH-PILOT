const { db, loadSections } = require('../db/repository');

class InfoController {
  studentSections(user) {
    return loadSections('WHERE s.program = ? AND s.semester = ? AND cs.sectionLabel = ? AND cs.shift = ?',
      [user.program, user.semester, user.section, user.shift]).filter(s => s.teacher);
  }

  listTeachers(user) {
    const myTeacherIds = new Set(this.studentSections(user).map(s => s.teacher.teacherId));
    const unique = new Map();
    loadSections().filter(s => s.teacher && s.slots.length).forEach(s => {
      const id = s.teacher.teacherId;
      if (!unique.has(id)) unique.set(id, {
        teacherId: id,
        name: s.teacher.name,
        department: s.teacher.department,
        teachesStudent: myTeacherIds.has(id),
      });
    });
    return [...unique.values()].sort((a, b) =>
      Number(b.teachesStudent) - Number(a.teachesStudent) || a.name.localeCompare(b.name));
  }

  getTeacherInfo(id, user) {
    const teacherId = Number(id);
    if (!Number.isInteger(teacherId) || teacherId < 1) return null;
    const t = db.prepare('SELECT * FROM teachers WHERE teacherId = ?').get(teacherId);
    if (!t) return null;
    const sections = loadSections('WHERE cs.teacherId = ?', [teacherId])
      .filter(s => s.slots.length).map(s => s.toJSON());
    if (!sections.length) return null;
    const ownTeacherIds = new Set(this.studentSections(user).map(s => s.teacher.teacherId));
    return {
      ...t,
      teachesStudent: ownTeacherIds.has(teacherId),
      sections,
      subjects: [...new Map(sections.map(s => [
        s.subjectId, { subjectId: s.subjectId, code: s.code, name: s.subjectName },
      ])).values()],
    };
  }

  listClassrooms() { return db.prepare('SELECT * FROM classrooms ORDER BY roomNumber').all(); }

  getClassroomInfo(roomId) {
    const room = db.prepare('SELECT * FROM classrooms WHERE roomId = ?').get(roomId);
    if (!room) return null;
    const schedule = db.prepare(`
      SELECT ts.day, ts.startTime, ts.endTime, s.code, s.name AS subjectName, s.program, s.semester,
             cs.sectionLabel, cs.shift, t.name AS teacherName
      FROM timetable_slots ts JOIN course_sections cs ON cs.sectionId = ts.sectionId
      JOIN subjects s ON s.subjectId = cs.subjectId LEFT JOIN teachers t ON t.teacherId = cs.teacherId
      WHERE ts.roomId = ?`).all(roomId);
    return { ...room, schedule };
  }

  getCoursePath(user) {
    const rows = db.prepare('SELECT * FROM course_path WHERE program = ? ORDER BY semester, code').all(user.program || '');
    const offered = new Set(db.prepare('SELECT code FROM subjects').all().map(s => s.code));
    const sems = {};
    rows.forEach(r => (sems[r.semester] = sems[r.semester] || []).push({ code: r.code, name: r.name, creditHours: r.creditHours, prerequisite: r.prerequisite, offered: offered.has(r.code) }));
    return { program: user.program, currentSemester: user.semester,
             semesters: Object.keys(sems).map(Number).sort((a, b) => a - b).map(n => ({ semester: n, subjects: sems[n] })) };
  }

  getAcademicInfo(category) {
    return category
      ? db.prepare('SELECT * FROM academic_info WHERE category = ? ORDER BY infoId').all(category)
      : db.prepare('SELECT * FROM academic_info ORDER BY category, infoId').all();
  }
}
module.exports = new InfoController();