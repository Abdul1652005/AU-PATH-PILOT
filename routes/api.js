const express = require('express');
const auth = require('../controllers/AuthController');
const timetable = require('../controllers/TimetableController');
const info = require('../controllers/InfoController');
const admin = require('../controllers/AdminController');
const importer = require('../controllers/ImportController');
const ai = require('../controllers/AiController');

const router = express.Router();
const MAX_ATTEMPTS = 3, LOCK_MS = 30000;

router.get('/timetable-sections', (req, res) => {
  const { program, semester, shift } = req.query;
  if (!['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence'].includes(program) ||
      !/^[1-8]$/.test(String(semester || '')) || !['I', 'II'].includes(shift)) return res.json([]);
  res.json(timetable.getAvailableSections(program, semester, shift));
});

// ---- Auth (FR-01) ----
router.post('/login', (req, res) => {
  const s = req.session;
  if (s.lockUntil && Date.now() < s.lockUntil)
    return res.status(429).json({ error: `Too many attempts. Try again in ${Math.ceil((s.lockUntil - Date.now()) / 1000)} seconds.` });
  const requestedRole = req.body.role;
  if (requestedRole !== undefined && !['student', 'admin'].includes(requestedRole))
    return res.status(400).json({ error: 'Choose Student or Admin to sign in.' });
  const user = auth.authenticate(req.body.identifier ?? req.body.email, req.body.password, requestedRole);
  if (!user) {
    s.attempts = (s.attempts || 0) + 1;
    if (s.attempts >= MAX_ATTEMPTS) { s.lockUntil = Date.now() + LOCK_MS; s.attempts = 0; }
    return res.status(401).json({ error: 'Invalid credentials. Check your email and password.' });
  }
  s.lockUntil = null;
  auth.createSession(req, user);
  res.json({ user, redirect: user.role === 'admin' ? '/admin.html' : '/dashboard.html' });
});
router.post('/register', (req, res) => {
  try {
    const user = auth.register(req.body || {});
    res.status(201).json({
      user: { name: user.name, email: user.email, studentId: user.studentId },
      message: 'Account created successfully. Sign in with your university email or student ID.',
    });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
router.get('/me', (req, res) => req.session.user ? res.json(req.session.user) : res.status(401).json({ error: 'Not logged in.' }));

// ---- Student: subjects and clash checking (FR-02 to FR-07) ----
router.get('/subjects', auth.require('timetable'), (req, res) => res.json(timetable.getSubjects(req.session.user)));
router.get('/additional-courses', auth.require('timetable'), (req, res) => res.json(timetable.getAdditionalCourses(req.session.user)));
router.get('/selection', auth.require('timetable'), (req, res) => res.json(timetable.getSelection(req.session.user.userId)));
router.get('/my-timetable', auth.require('timetable'), (req, res) => res.json(timetable.getStudentTimetable(req.session.user.userId)));
router.post('/check-clashes', auth.require('timetable'), (req, res) => {
  try { res.json(timetable.acceptSuggestion(req.session.user, req.body.subjectIds, req.body.sectionChoices)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.post('/preview-clashes', auth.require('timetable'), (req, res) => {
  try { res.json(timetable.checkClashes(req.session.user, req.body.subjectIds, req.body.sectionChoices, { persist: false })); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.post('/save-timetable-selection', auth.require('timetable'), (req, res) => {
  try { res.json(timetable.saveSelection(req.session.user, req.body.subjectIds, req.body.sectionChoices)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message || 'The reviewed timetable could not be saved.' }); }
});
router.post('/accept-timetable-suggestion', auth.require('timetable'), (req, res) => {
  try { res.json(timetable.acceptSuggestion(req.session.user, req.body.subjectIds, req.body.sectionChoices)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message || 'The timetable could not be saved. Your current selections are unchanged.' }); }
});

// ---- Teacher, classroom, academic info (FR-08 to FR-10, FR-12) ----
router.get('/teachers', auth.require('info'), (req, res) => res.json(info.listTeachers(req.session.user)));
router.get('/teachers/:id', auth.require('info'), (req, res) => {
  const t = info.getTeacherInfo(Number(req.params.id), req.session.user);
  t ? res.json(t) : res.status(404).json({ error: 'Teacher not found.' });
});
router.get('/classrooms', auth.require('info'), (req, res) => res.json(info.listClassrooms()));
router.get('/classrooms/:id', auth.require('info'), (req, res) => {
  const c = info.getClassroomInfo(Number(req.params.id));
  c ? res.json(c) : res.status(404).json({ error: 'Classroom not found.' });
});
router.get('/academic-info', auth.require('info'), (req, res) => res.json(info.getAcademicInfo(req.query.category)));

router.get('/course-path', auth.require('timetable'), (req, res) => res.json(info.getCoursePath(req.session.user)));

// ---- AI clash fixing ----
router.post('/ai-chat', auth.require('timetable'), async (req, res) => {
  try {
    res.json(await ai.chat(
      req.session.user,
      req.body.question,
      req.body.history,
      req.body.selectedSubjectIds,
      req.body.sectionChoices,
    ));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.post('/ai-chat/stream', auth.require('timetable'), async (req, res) => {
  res.status(200);
  res.set({ 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.flushHeaders?.();
  const send = (event, data) => {
    if (!res.writableEnded && !req.aborted) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    const result = await ai.chat(
      req.session.user,
      req.body.question,
      req.body.history,
      req.body.selectedSubjectIds,
      req.body.sectionChoices,
      text => send('delta', { text }),
    );
    send('complete', result);
  } catch (e) {
    send('error', { message: e.userMessage || 'The Academic Assistant could not complete that request.' });
  } finally {
    if (!res.writableEnded) res.end();
  }
});
router.post('/ai-fix', auth.require('timetable'), async (req, res) => {
  try { res.json(await ai.fixClashes(req.session.user, req.body.subjectIds, req.body.sectionChoices, req.body.wish)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// ---- Administrator (FR-11) ----
const guard = fn => (req, res) => {
  try { res.json(fn(req) ?? { ok: true }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message, details: e.details }); }
};
const A = auth.require('manage');
router.get('/admin/sections', A, guard(() => admin.listSections()));
router.post('/admin/sections', A, guard(req => admin.saveSection(null, req.body)));
router.put('/admin/sections/:id', A, guard(req => admin.saveSection(Number(req.params.id), req.body)));
router.delete('/admin/sections/:id', A, guard(req => admin.removeSection(Number(req.params.id))));
router.post('/admin/import/:type/preview', A, guard(req => { const r = importer.validate(req.params.type, req.body.rows); return { total: r.total, errors: r.errors.slice(0, 50), errorCount: r.errors.length }; }));
router.post('/admin/import/:type/commit', A, guard(req => importer.commit(req.params.type, req.body.rows)));
router.use('/admin/:entity', A, (req, res, next) => (admin.has(req.params.entity) ? next() : res.status(404).json({ error: 'Not found.' })));
router.get('/admin/:entity', guard(req => admin.list(req.params.entity)));
router.post('/admin/:entity', guard(req => admin.save(req.params.entity, null, req.body)));
router.put('/admin/:entity/:id', guard(req => admin.save(req.params.entity, Number(req.params.id), req.body)));
router.delete('/admin/:entity/:id', guard(req => admin.remove(req.params.entity, Number(req.params.id))));

module.exports = router;


