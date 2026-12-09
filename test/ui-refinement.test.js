const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../controllers/AiController');
const auth = require('../controllers/AuthController');
const importer = require('../controllers/ImportController');
const timetable = require('../controllers/TimetableController');
const { db } = require('../db/repository');

function section(sectionId, subjectId, day, startTime, endTime) {
  const slots = [{ day, startTime, endTime }];
  return {
    sectionId,
    subject: { subjectId, code: `T${subjectId}`, name: `Test ${subjectId}`, creditHours: 3 },
    slots,
    overlapsWith(other) {
      return slots.some(a => other.slots.some(b =>
        a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime));
    },
    toJSON() { return { sectionId, subjectId }; },
  };
}

test('built-in assistant prefers a Friday-free schedule when requested', () => {
  const friday = section(1, 1, 'Fri', '09:00', '10:00');
  const monday = section(2, 1, 'Mon', '09:00', '10:00');
  const result = ai.builtIn([1], [friday, monday], [friday], 'Keep Friday free if possible');
  assert.deepEqual(result.timetable.map(item => item.sectionId), [2]);
});

test('built-in assistant prefers morning sections when requested', () => {
  const afternoon = section(3, 1, 'Mon', '13:00', '14:00');
  const morning = section(4, 1, 'Mon', '09:00', '10:00');
  const result = ai.builtIn([1], [afternoon, morning], [afternoon], 'Prefer morning classes');
  assert.deepEqual(result.timetable.map(item => item.sectionId), [4]);
});

test('built-in assistant minimizes long gaps when requested', () => {
  const firstEarly = section(5, 1, 'Mon', '09:00', '10:00');
  const firstLate = section(6, 1, 'Mon', '14:00', '15:00');
  const secondAdjacent = section(7, 2, 'Mon', '10:00', '11:00');
  const secondLate = section(8, 2, 'Mon', '16:00', '17:00');
  const result = ai.builtIn(
    [1, 2],
    [firstEarly, firstLate, secondAdjacent, secondLate],
    [firstEarly, secondLate],
    'Avoid long gaps between classes',
  );
  assert.deepEqual(result.timetable.map(item => item.sectionId), [5, 7]);
});

test('built-in clash advice never suggests dropping courses without a verified schedule', () => {
  const first = section(9, 1, 'Mon', '09:00', '10:00');
  const second = section(10, 2, 'Mon', '09:30', '10:30');
  const result = ai.builtIn([1, 2], [first, second], [first, second]);
  assert.equal(result.timetable, null);
  assert.deepEqual(result.dropped, []);
  assert.match(result.explanation, /No timetable changes were made/);
  assert.doesNotMatch(result.explanation, /\b(drop|remove|without)\b/i);
  assert.equal(ai.verify({ drop: [1], assignments: [] }, [1], [first]), null);
});

test('assistant responds to a casual greeting without invoking timetable generation', async () => {
  const result = await ai.fixClashes(null, [], {}, 'hello hy');
  assert.match(result.explanation, /^Hi!/);
  assert.equal(result.timetable, null);
});

test('assistant requires a saved selection before suggesting timetable changes', async () => {
  const user = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  const result = await ai.fixClashes(user, [Number.MAX_SAFE_INTEGER], {}, 'Find a clash-free timetable');
  assert.match(result.explanation, /save your reviewed subject selection/i);
  assert.equal(result.timetable, null);
});

function importRow(overrides = {}) {
  return {
    room: `QA-Room-${process.pid}`,
    teacher: `QA Teacher ${process.pid}`,
    day: 'Mon',
    start: '09:00',
    end: '10:00',
    subject_code: `QA-${Date.now()}-${Math.random()}`,
    subject_name: 'Validation-only course',
    section: 'A',
    ...overrides,
  };
}

test('import preview reports duplicate timetable rows', () => {
  const row = importRow();
  const result = importer.validate('rooms', [row, { ...row }]);
  assert.ok(result.errors.some(error => /Duplicate time slot/.test(error.message)));
});

test('import preview detects room conflicts inside the file', () => {
  const room = `QA-Room-${process.pid}`;
  const result = importer.validate('rooms', [
    importRow({ room, teacher: 'QA Teacher One', subject_code: `QA-ONE-${Date.now()}` }),
    importRow({ room, teacher: 'QA Teacher Two', start: '09:30', end: '10:30', subject_code: `QA-TWO-${Date.now()}` }),
  ]);
  assert.ok(result.errors.some(error => /Room .* overlaps with another imported class/.test(error.message)));
});

test('import preview detects teacher conflicts inside the file', () => {
  const teacher = `QA Shared Teacher ${process.pid}`;
  const result = importer.validate('teachers', [
    importRow({ teacher, room: `QA-Room-One-${process.pid}`, subject_code: `QA-THREE-${Date.now()}` }),
    importRow({ teacher, room: `QA-Room-Two-${process.pid}`, start: '09:30', end: '10:30', subject_code: `QA-FOUR-${Date.now()}` }),
  ]);
  assert.ok(result.errors.some(error => /overlapping imported classes/.test(error.message)));
});

test('clash previews evaluate a selected section without saving draft choices', () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  assert.ok(offering, 'a scheduled offering is required for a preview');
  const user = { userId: -90210, ...offering };
  const extra = timetable.getAdditionalCourses(user).find(course =>
    course.sections.length > 1 && Number(course.creditHours) > 0 && Number(course.creditHours) <= 3);
  assert.ok(extra, 'an additional course with multiple available sections is required');
  const beforeSelection = db.prepare('SELECT COUNT(*) n FROM student_subjects WHERE userId=?').get(user.userId).n;
  const beforeReports = db.prepare('SELECT COUNT(*) n FROM clash_reports WHERE userId=?').get(user.userId).n;
  let report;
  for (const section of extra.sections.slice(0, 2)) {
    report = timetable.checkClashes(user, [extra.subjectId], { [extra.subjectId]: section.sectionId }, { persist: false });
    assert.equal(report.selected[0].sectionId, section.sectionId);
    assert.equal(report.status, 'ClashFree');
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM student_subjects WHERE userId=?').get(user.userId).n, beforeSelection);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM clash_reports WHERE userId=?').get(user.userId).n, beforeReports);
});

test('student registration enforces unique identifiers and supports student-ID sign-in', () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  assert.ok(offering, 'a scheduled offering is required for registration');

  const suffix = `${process.pid}-${Date.now()}`;
  const studentId = `QA-${suffix}`;
  const email = `qa-${suffix}@students.au.edu.pk`;
  const password = `Test-${suffix}`;
  const rollback = new Error('rollback registration test');
  const transaction = db.transaction(() => {
    const user = auth.register({
      name: 'Registration Test',
      studentId,
      email,
      password,
      institution: 'Air University Islamabad',
      department: 'Creative Technologies',
      degree: offering.program,
      semester: offering.semester,
      section: offering.section,
      shift: offering.shift,
    });

    assert.equal(auth.authenticate(studentId, password, 'student').userId, user.userId);
    assert.equal(auth.authenticate(email, password, 'student').userId, user.userId);
    assert.equal(auth.authenticate(email, password, 'admin'), null);
    assert.throws(() => auth.register({
      name: 'Duplicate ID',
      studentId: studentId.toLowerCase(),
      email: `other-${suffix}@students.au.edu.pk`,
      password,
      institution: 'Air University Islamabad',
      department: 'Creative Technologies',
      degree: offering.program,
      semester: offering.semester,
      section: offering.section,
      shift: offering.shift,
    }), error => error.status === 409 && /student ID already exists/i.test(error.message));
    assert.throws(() => auth.register({
      name: 'Duplicate email',
      studentId: `OTHER-${suffix}`,
      email: email.toUpperCase(),
      password,
      institution: 'Air University Islamabad',
      department: 'Creative Technologies',
      degree: offering.program,
      semester: offering.semester,
      section: offering.section,
      shift: offering.shift,
    }), error => error.status === 409 && /email already exists/i.test(error.message));

    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
});
