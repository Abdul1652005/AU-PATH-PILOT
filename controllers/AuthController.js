const bcrypt = require('bcryptjs');
const { db } = require('../db/repository');

// Which roles may use which resource (NFR-04: login + roles)
const ACCESS = { student: ['timetable', 'info'], admin: ['info', 'manage'] };
const INSTITUTION = 'Air University Islamabad';
const DEPARTMENT = 'Creative Technologies';
const DEGREES = ['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence'];

class AuthController {
  authenticate(identifier, password, role) {
    const normalizedIdentifier = String(identifier || '').trim().toLowerCase();
    const u = role === 'student'
      ? db.prepare(`SELECT * FROM users WHERE role='student'
          AND (lower(trim(email))=? OR lower(trim(studentId))=?) LIMIT 1`).get(normalizedIdentifier, normalizedIdentifier)
      : role === 'admin'
        ? db.prepare("SELECT * FROM users WHERE role='admin' AND lower(trim(email))=?").get(normalizedIdentifier)
        : db.prepare('SELECT * FROM users WHERE lower(trim(email)) = ?').get(normalizedIdentifier);
    if (!u || !bcrypt.compareSync(String(password || ''), u.passwordHash)) return null;
    return { userId: u.userId, name: u.name, email: u.email, role: u.role, studentId: u.studentId, program: u.program, semester: u.semester, section: u.section || null, shift: u.shift || 'I', institution: u.institution, department: u.department };
  }
  register(input = {}) {
    const name = String(input.name || '').trim();
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    const studentId = String(input.studentId || '').trim();
    const semester = Number(input.semester);
    const section = String(input.section || '').trim().toUpperCase();
    const shift = String(input.shift || '').trim().toUpperCase();
    const degree = String(input.degree || '');
    if (!name || !studentId || !email || !password) throw Object.assign(new Error('Complete all required fields.'), { status: 400 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('Enter a valid email address.'), { status: 400 });
    if (password.length < 8) throw Object.assign(new Error('Use a password with at least 8 characters.'), { status: 400 });
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) throw Object.assign(new Error('Choose a semester from 1 to 8.'), { status: 400 });
    if (!['A', 'B', 'C'].includes(section)) throw Object.assign(new Error('Choose a section from A, B, or C.'), { status: 400 });
    if (!['I', 'II'].includes(shift)) throw Object.assign(new Error('Choose the morning or evening shift.'), { status: 400 });
    if (input.institution !== INSTITUTION) throw Object.assign(new Error('Choose Air University Islamabad.'), { status: 400 });
    if (input.department !== DEPARTMENT) throw Object.assign(new Error('Choose Creative Technologies.'), { status: 400 });
    if (!DEGREES.includes(degree)) throw Object.assign(new Error('Choose one of the available Creative Technologies degrees.'), { status: 400 });
    if (!db.prepare(`SELECT 1 FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
      JOIN timetable_slots ts ON ts.sectionId=cs.sectionId
      WHERE s.program=? AND s.semester=? AND cs.sectionLabel=? AND cs.shift=? LIMIT 1`).get(degree, semester, section, shift))
      throw Object.assign(new Error('No timetable is available for that degree, semester, section, and shift.'), { status: 400 });
    if (db.prepare('SELECT 1 FROM users WHERE lower(trim(email)) = ?').get(email)) throw Object.assign(new Error('An account with this email already exists. Please log in.'), { status: 409 });
    if (db.prepare("SELECT 1 FROM users WHERE role='student' AND lower(trim(studentId)) = ?").get(studentId.toLowerCase()))
      throw Object.assign(new Error('An account with this student ID already exists. Please log in.'), { status: 409 });
    const userId = db.prepare('INSERT INTO users (name,email,passwordHash,role,studentId,program,semester,institution,department,section,shift) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(name, email, bcrypt.hashSync(password, 10), 'student', studentId, degree, semester, INSTITUTION, DEPARTMENT, section, shift).lastInsertRowid;
    return this.authenticate(email, password, 'student');
  }
  createSession(req, user) { req.session.user = user; req.session.attempts = 0; return req.sessionID; }
  checkAccess(user, resource) { return !!user && (ACCESS[user.role] || []).includes(resource); }
  require(resource) {
    return (req, res, next) => {
      const user = req.session.user;
      if (!user) return res.status(401).json({ error: 'Please log in first.' });
      if (!this.checkAccess(user, resource)) return res.status(403).json({ error: 'You do not have access to this feature.' });
      next();
    };
  }
}
module.exports = new AuthController();

