const { db, loadSections } = require('../db/repository');
const { toMin } = require('../models/entities');

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const pad = t => (t.length === 4 ? '0' + t : t);
const fail = (msg, details, status = 400) => Object.assign(new Error(msg), { status, details });
const clean = v => (typeof v === 'string' ? v.trim() : v);

// Column names come only from this config (never from user input)
const TABLES = {
  subjects: { table: 'subjects', id: 'subjectId', cols: ['code', 'name', 'creditHours', 'program', 'semester'], req: ['code', 'name', 'creditHours'], order: 'code' },
  teachers: { table: 'teachers', id: 'teacherId', cols: ['name', 'department', 'email'], req: ['name'], order: 'name' },
  classrooms: { table: 'classrooms', id: 'roomId', cols: ['roomNumber', 'department'], req: ['roomNumber'], order: 'roomNumber' },
  'academic-info': {
    table: 'academic_info', id: 'infoId',
    cols: ['title', 'category', 'content', 'appliesTo', 'sourceTitle', 'sourceUrl', 'lastVerified'],
    req: ['title', 'category', 'content', 'appliesTo', 'sourceTitle', 'sourceUrl', 'lastVerified'],
    order: 'category, infoId',
  },
};

class AdminController {
  has(entity) { return !!TABLES[entity]; }
  list(entity) { const t = TABLES[entity]; return db.prepare(`SELECT * FROM ${t.table} ORDER BY ${t.order}`).all(); }

  save(entity, id, body) {
    const t = TABLES[entity];
    const data = {}; t.cols.forEach(c => (data[c] = clean(body[c])));
    const errors = [];
    t.req.forEach(c => { if (data[c] === undefined || data[c] === null || data[c] === '') errors.push(`${c} is required.`); });
    if (entity === 'subjects') {
      data.creditHours = Number(data.creditHours);
      if (!Number.isInteger(data.creditHours) || data.creditHours < 1 || data.creditHours > 6) errors.push('Credit hours must be a whole number from 1 to 6.');
      data.semester = data.semester === '' || data.semester == null ? null : Number(data.semester);
      if (data.program && !['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence'].includes(data.program)) errors.push('Choose a supported Creative Technologies degree.');
      if (data.semester != null && (!Number.isInteger(data.semester) || data.semester < 1 || data.semester > 8)) errors.push('Semester must be a whole number from 1 to 8.');
    }
    if (entity === 'academic-info') {
      if (!['academic', 'migration'].includes(data.category)) errors.push('Category must be academic or migration.');
      let sourceUrl;
      try { sourceUrl = new URL(data.sourceUrl); }
      catch { errors.push('Source URL must be a valid HTTPS URL on an Air University domain.'); }
      if (sourceUrl && (sourceUrl.protocol !== 'https:' ||
        (sourceUrl.hostname !== 'au.edu.pk' && !sourceUrl.hostname.endsWith('.au.edu.pk')))) {
        errors.push('Source URL must be a valid HTTPS URL on an Air University domain.');
      }
      const verifiedDate = data.lastVerified;
      const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(verifiedDate || '')
        ? new Date(`${verifiedDate}T00:00:00.000Z`)
        : null;
      if (!parsedDate || Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== verifiedDate) {
        errors.push('Last verified must be a valid date in YYYY-MM-DD format.');
      }
    }
    if (errors.length) throw fail(errors[0], errors);
    if (entity === 'academic-info') data.lastUpdated = new Date().toISOString().slice(0, 10);
    const cols = Object.keys(data);
    try {
      if (id == null) {
        const r = db.prepare(`INSERT INTO ${t.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map(c => data[c]));
        return { [t.id]: Number(r.lastInsertRowid), ...data };
      }
      const r = db.prepare(`UPDATE ${t.table} SET ${cols.map(c => c + '=?').join(',')} WHERE ${t.id}=?`).run(...cols.map(c => data[c]), id);
      if (!r.changes) throw fail('Not found.', null, 404);
      return { [t.id]: id, ...data };
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw fail('That value already exists.');
      throw e;
    }
  }
  remove(entity, id) {
    const t = TABLES[entity];
    if (!db.prepare(`DELETE FROM ${t.table} WHERE ${t.id}=?`).run(id).changes) throw fail('Not found.', null, 404);
  }

  // ---- Sections and schedules (FR-11) ----
  listSections() { return loadSections().map(s => s.toJSON()); }

  /** Returns a list of error messages (empty list = schedule is fine) */
  validateSchedule(sectionId, teacherId, slots) {
    if (!Array.isArray(slots) || !slots.length) return ['Add at least one time slot.'];
    const errors = [], norm = [];
    slots.forEach((s, i) => {
      const n = i + 1, st = String(s.startTime || ''), en = String(s.endTime || '');
      if (!DAYS.includes(s.day)) errors.push(`Slot ${n}: choose a day.`);
      else if (!TIME.test(st) || !TIME.test(en)) errors.push(`Slot ${n}: enter a start and an end time.`);
      else if (toMin(pad(st)) >= toMin(pad(en))) errors.push(`Slot ${n}: the end time must be after the start time.`);
      else if (!s.roomId || !db.prepare('SELECT 1 FROM classrooms WHERE roomId=?').get(Number(s.roomId))) errors.push(`Slot ${n}: choose a room.`);
      else norm.push({ day: s.day, startTime: pad(st), endTime: pad(en), roomId: Number(s.roomId) });
    });
    if (errors.length) return errors;
    const clash = (a, b) => a.day === b.day && toMin(a.startTime) < toMin(b.endTime) && toMin(b.startTime) < toMin(a.endTime);
    for (let i = 0; i < norm.length; i++) for (let j = i + 1; j < norm.length; j++)
      if (clash(norm[i], norm[j])) errors.push(`Two slots of this section overlap on ${norm[i].day}.`);
    const others = db.prepare(`
      SELECT ts.day, ts.startTime, ts.endTime, ts.roomId, c.roomNumber, cs.sectionLabel, cs.teacherId, t.name AS teacherName, s.code
      FROM timetable_slots ts JOIN course_sections cs ON cs.sectionId = ts.sectionId JOIN subjects s ON s.subjectId = cs.subjectId
      LEFT JOIN classrooms c ON c.roomId = ts.roomId LEFT JOIN teachers t ON t.teacherId = cs.teacherId
      WHERE ts.sectionId != ?`).all(sectionId ?? -1);
    for (const n of norm) for (const o of others) {
      if (!clash(n, o)) continue;
      if (o.roomId === n.roomId) errors.push(`Room ${o.roomNumber} is already booked on ${o.day} ${o.startTime} to ${o.endTime} by ${o.code} (${o.sectionLabel}).`);
      if (teacherId && o.teacherId === teacherId) errors.push(`${o.teacherName} already teaches ${o.code} (${o.sectionLabel}) on ${o.day} ${o.startTime} to ${o.endTime}.`);
    }
    return [...new Set(errors)];
  }

  saveSection(sectionId, body) {
    const subjectId = Number(body.subjectId), label = clean(body.sectionLabel);
    const teacherId = body.teacherId ? Number(body.teacherId) : null;
    const shift = clean(body.shift || 'I');
    if (!subjectId || !db.prepare('SELECT 1 FROM subjects WHERE subjectId=?').get(subjectId)) throw fail('Choose a subject.');
    if (!label) throw fail('Enter a section name.');
    if (!['A', 'B', 'C'].includes(String(label).toUpperCase())) throw fail('Section must be A, B, or C.');
    if (!['I', 'II'].includes(shift)) throw fail('Choose Morning (Shift I) or Evening (Shift II).');
    const dup = db.prepare('SELECT sectionId FROM course_sections WHERE subjectId=? AND sectionLabel=? AND shift=?').get(subjectId, label, shift);
    if (dup && dup.sectionId !== sectionId) throw fail('This subject already has a section with that name.');
    const errors = this.validateSchedule(sectionId, teacherId, body.slots);
    if (errors.length) throw fail(errors[0], errors);
    let id = sectionId;
    db.transaction(() => {
      if (id) db.prepare('UPDATE course_sections SET teacherId=?, sectionLabel=?, shift=? WHERE sectionId=?').run(teacherId, label, shift, id);
      else id = Number(db.prepare('INSERT INTO course_sections (subjectId,teacherId,sectionLabel,shift) VALUES (?,?,?,?)').run(subjectId, teacherId, label, shift).lastInsertRowid);
      db.prepare('DELETE FROM timetable_slots WHERE sectionId=?').run(id);
      const ins = db.prepare('INSERT INTO timetable_slots (sectionId,roomId,day,startTime,endTime) VALUES (?,?,?,?,?)');
      body.slots.forEach(s => ins.run(id, Number(s.roomId), s.day, pad(String(s.startTime)), pad(String(s.endTime))));
    })();
    return loadSections('WHERE cs.sectionId = ?', [id])[0].toJSON();
  }
  removeSection(id) {
    if (!db.prepare('DELETE FROM course_sections WHERE sectionId=?').run(id).changes) throw fail('Not found.', null, 404);
  }
}
module.exports = new AdminController();
