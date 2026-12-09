const { db } = require('../db/repository');
const { toMin } = require('../models/entities');

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REQUIRED = {
  rooms: ['room', 'day', 'start', 'end', 'subject_code', 'section'],
  teachers: ['teacher', 'day', 'start', 'end', 'subject_code', 'section'],
  'course-path': ['semester', 'code', 'name', 'credit_hours'],
};
const key = k => String(k).trim().toLowerCase().replace(/[\s\-]+/g, '_');
const parseDay = v => DAYS.find(d => d.toLowerCase() === String(v).trim().slice(0, 3).toLowerCase());
const norm = value => String(value || '').trim().toLocaleLowerCase();
const overlaps = (aStart, aEnd, bStart, bEnd) => toMin(aStart) < toMin(bEnd) && toMin(bStart) < toMin(aEnd);
function parseTime(v) {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?$/i.exec(String(v).trim());
  if (!m) return null;
  let h = +m[1]; const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || +m[2] > 59) return null;
  return String(h).padStart(2, '0') + ':' + m[2];
}

class ImportController {
  /** Checks every row. Returns { total, errors:[{row,message}], rows } where rows are cleaned. */
  validate(type, raw) {
    if (!REQUIRED[type]) throw Object.assign(new Error('Unknown import type.'), { status: 400 });
    if (!Array.isArray(raw) || !raw.length) throw Object.assign(new Error('The file has no rows.'), { status: 400 });
    if (raw.length > 5000) throw Object.assign(new Error('Too many rows (limit is 5000).'), { status: 400 });
    const rows = raw.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [key(k), String(v ?? '').trim()])));
    const errors = [], known = new Set(db.prepare('SELECT code FROM subjects').all().map(s => s.code.toUpperCase()));
    const missingCols = REQUIRED[type].filter(c => !(c in rows[0]));
    if (missingCols.length) return { total: rows.length, errors: [{ row: 1, message: `Missing column(s): ${missingCols.join(', ')}.` }], rows };
    rows.forEach((r, i) => {
      const n = i + 2, err = m => errors.push({ row: n, message: m });
      const empty = REQUIRED[type].filter(c => !r[c]);
      if (empty.length) return err(`Missing value for ${empty.join(', ')}.`);
      const program = r.program || r.degree || '';
      if (program && !['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence'].includes(program)) err(`Degree "${program}" is not a supported Creative Technologies degree.`);
      if (r.semester && (!Number.isInteger(Number(r.semester)) || Number(r.semester) < 1 || Number(r.semester) > 8)) err('Semester must be a number from 1 to 8.');
      if (type === 'course-path') {
        const sem = Number(r.semester), cr = Number(r.credit_hours);
        if (!Number.isInteger(sem) || sem < 1 || sem > 12) err('Semester must be a number from 1 to 12.');
        if (!Number.isInteger(cr) || cr < 1 || cr > 6) err('Credit hours must be a number from 1 to 6.');
        return;
      }
      const shiftText = (r.shift || 'I').toUpperCase().replace(/^SHIFT\s*/, '').replace(/^MORNING$/, 'I').replace(/^EVENING$/, 'II');
      if (!['I', 'II'].includes(shiftText)) err('Shift must be Morning (I) or Evening (II).');
      if (!['A', 'B', 'C'].includes(r.section.toUpperCase())) err('Section must be A, B, or C.');
      const day = parseDay(r.day), st = parseTime(r.start), en = parseTime(r.end);
      if (!day) return err(`"${r.day}" is not a day (use Mon, Tue, Wed, Thu, Fri or Sat).`);
      if (!st || !en) return err('Start and end must be times like 09:00.');
      if (toMin(st) >= toMin(en)) return err('End time is before the start time.');
      if (!known.has(r.subject_code.toUpperCase()) && !r.subject_name) err(`Subject ${r.subject_code} is new: add its subject_name.`);
      Object.assign(r, { _day: day, _start: st, _end: en, _shift: shiftText, section: r.section.toUpperCase() });
    });

    if (type !== 'course-path') {
      const duplicateSlots = new Map(), incoming = [];
      const findTarget = db.prepare(`SELECT cs.sectionId, cs.teacherId, t.name AS teacherName
        FROM subjects s JOIN course_sections cs ON cs.subjectId=s.subjectId
        LEFT JOIN teachers t ON t.teacherId=cs.teacherId
        WHERE upper(s.code)=? AND upper(cs.sectionLabel)=? AND cs.shift=?`);
      rows.forEach((r, i) => {
        if (!r._day || !r._start || !r._end || !r._shift) return;
        const code = r.subject_code.toUpperCase(), section = r.section.toUpperCase();
        const slotKey = [code, section, r._shift, r._day, r._start].join('|');
        if (duplicateSlots.has(slotKey)) {
          errors.push({ row: i + 2, message: `Duplicate time slot; it is also listed on row ${duplicateSlots.get(slotKey)}.` });
        } else duplicateSlots.set(slotKey, i + 2);

        const target = findTarget.get(code, section, r._shift);
        incoming.push({
          row: i + 2, code, section, shift: r._shift, targetKey: [code, section, r._shift].join('|'),
          day: r._day, start: r._start, end: r._end,
          room: r.room || '', teacher: r.teacher || target?.teacherName || '',
          sectionId: target?.sectionId ?? null,
        });
      });

      const existing = db.prepare(`SELECT ts.sectionId, ts.day, ts.startTime, ts.endTime, s.code,
          cs.sectionLabel, cs.shift, t.name AS teacherName, c.roomNumber
        FROM timetable_slots ts JOIN course_sections cs ON cs.sectionId=ts.sectionId
        JOIN subjects s ON s.subjectId=cs.subjectId
        LEFT JOIN teachers t ON t.teacherId=cs.teacherId
        LEFT JOIN classrooms c ON c.roomId=ts.roomId`).all();
      incoming.forEach(item => {
        existing.forEach(slot => {
          if (slot.day !== item.day || !overlaps(item.start, item.end, slot.startTime, slot.endTime)) return;
          if (item.sectionId === slot.sectionId && item.start === slot.startTime) return;
          const label = `${slot.code} (Section ${slot.sectionLabel}) on ${slot.day} ${slot.startTime}-${slot.endTime}`;
          if (item.sectionId === slot.sectionId) {
            errors.push({ row: item.row, message: `This section already has an overlapping time slot with ${label}.` });
            return;
          }
          if (item.room && norm(item.room) === norm(slot.roomNumber))
            errors.push({ row: item.row, message: `Room ${item.room} is already booked by ${label}.` });
          if (item.teacher && norm(item.teacher) === norm(slot.teacherName))
            errors.push({ row: item.row, message: `${item.teacher} already teaches ${label}.` });
        });
      });
      for (let i = 0; i < incoming.length; i++) for (let j = i + 1; j < incoming.length; j++) {
        const a = incoming[i], b = incoming[j];
        if (a.day !== b.day || !overlaps(a.start, a.end, b.start, b.end)) continue;
        if (a.targetKey === b.targetKey)
          errors.push({ row: b.row, message: `This section overlaps with another imported time slot on row ${a.row}.` });
        else {
          if (a.room && norm(a.room) === norm(b.room))
            errors.push({ row: b.row, message: `Room ${b.room} overlaps with another imported class on row ${a.row}.` });
          if (a.teacher && norm(a.teacher) === norm(b.teacher))
            errors.push({ row: b.row, message: `${b.teacher} has overlapping imported classes with row ${a.row}.` });
        }
      }
    }
    return { total: rows.length, errors, rows };
  }

  commit(type, raw) {
    const { errors, rows } = this.validate(type, raw);
    if (errors.length) throw Object.assign(new Error('Fix the errors in the file first.'), { status: 400, details: errors });
    const c = { subjectsAdded: 0, sectionsAdded: 0, teachersAdded: 0, roomsAdded: 0, slotsAdded: 0, slotsUpdated: 0, courseRows: 0 };
    db.transaction(() => {
      if (type === 'course-path') {
        const programs = [...new Set(rows.map(r => r.program || 'BS Software Engineering'))];
        programs.forEach(p => db.prepare('DELETE FROM course_path WHERE program=?').run(p));
        const ins = db.prepare('INSERT INTO course_path (program,semester,code,name,creditHours,prerequisite) VALUES (?,?,?,?,?,?)');
        rows.forEach(r => { ins.run(r.program || 'BS Software Engineering', Number(r.semester), r.code.toUpperCase(), r.name, Number(r.credit_hours), r.prerequisite || null); c.courseRows++; });
        return;
      }
      rows.forEach(r => {
        const code = r.subject_code.toUpperCase();
        let sub = db.prepare('SELECT subjectId FROM subjects WHERE code=?').get(code);
        const program = r.program || r.degree || null, semester = Number(r.semester) || null;
        if (!sub) { sub = { subjectId: Number(db.prepare('INSERT INTO subjects (code,name,creditHours,program,semester) VALUES (?,?,?,?,?)').run(code, r.subject_name || code, Number(r.credit_hours) || 3, program, semester).lastInsertRowid) }; c.subjectsAdded++; }
        else if (program || semester) db.prepare('UPDATE subjects SET program=COALESCE(?,program), semester=COALESCE(?,semester) WHERE subjectId=?').run(program, semester, sub.subjectId);
        let sec = db.prepare('SELECT sectionId FROM course_sections WHERE subjectId=? AND sectionLabel=? AND shift=?').get(sub.subjectId, r.section, r._shift);
        if (!sec) { sec = { sectionId: Number(db.prepare('INSERT INTO course_sections (subjectId,sectionLabel,shift) VALUES (?,?,?)').run(sub.subjectId, r.section, r._shift).lastInsertRowid) }; c.sectionsAdded++; }
        if (r.teacher) {
          let t = db.prepare('SELECT teacherId FROM teachers WHERE lower(name)=lower(?)').get(r.teacher);
          if (!t) { t = { teacherId: Number(db.prepare('INSERT INTO teachers (name,department) VALUES (?,?)').run(r.teacher, r.department || null).lastInsertRowid) }; c.teachersAdded++; }
          db.prepare('UPDATE course_sections SET teacherId=? WHERE sectionId=?').run(t.teacherId, sec.sectionId);
        }
        let roomId = null;
        if (r.room) {
          let room = db.prepare('SELECT roomId FROM classrooms WHERE roomNumber=?').get(r.room);
          if (!room) { room = { roomId: Number(db.prepare('INSERT INTO classrooms (roomNumber) VALUES (?)').run(r.room).lastInsertRowid) }; c.roomsAdded++; }
          roomId = room.roomId;
        }
        const slot = db.prepare('SELECT timetableId FROM timetable_slots WHERE sectionId=? AND day=? AND startTime=?').get(sec.sectionId, r._day, r._start);
        if (slot) {
          db.prepare('UPDATE timetable_slots SET endTime=?, roomId=COALESCE(?,roomId) WHERE timetableId=?').run(r._end, roomId, slot.timetableId); c.slotsUpdated++;
        } else {
          db.prepare('INSERT INTO timetable_slots (sectionId,roomId,day,startTime,endTime) VALUES (?,?,?,?,?)').run(sec.sectionId, roomId, r._day, r._start, r._end); c.slotsAdded++;
        }
      });
    })();
    return c;
  }
}
module.exports = new ImportController();
