const test = require('node:test');
const assert = require('node:assert/strict');
const suggester = require('../controllers/SectionSuggester');
const clashes = require('../controllers/ClashDetector');
const auth = require('../controllers/AuthController');
const timetable = require('../controllers/TimetableController');
const ai = require('../controllers/AiController');
const { db, loadSections } = require('../db/repository');

async function withSavedSelection(user, selection, callback) {
  let result;
  const rollback = new Error('rollback saved-selection AI test');
  const transaction = db.transaction(() => {
    const suffix = `ai-saved-${process.pid}-${Date.now()}-${Math.random()}`;
    const registered = auth.register({ name: 'AI Saved Selection Test', studentId: suffix, email: `${suffix}@test.local`, password: 'Test-password-123',
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: user.program,
      semester: user.semester, section: user.section, shift: user.shift });
    user.userId = registered.userId;
    const insert = db.prepare('INSERT INTO student_subjects(userId,subjectId,sectionId) VALUES (?,?,?)');
    selection.forEach(row => insert.run(user.userId, row.subjectId, row.sectionId));
    result = callback();
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
  return await result;
}

function section(sectionId, subjectId, code, day, startTime, endTime) {
  const toMinutes = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
  const item = { sectionId, sectionLabel: String.fromCharCode(64 + sectionId), subject: { subjectId, code, name: code }, slots: [{ day, startTime, endTime }] };
  item.overlapsWith = other => item.slots.some(a => other.slots.some(b => a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime)));
  item.findOverlaps = other => item.overlapsWith(other) ? [{ day, slotA: item.slots[0], slotB: other.slots[0] }] : [];
  return item;
}

test('optimizer resolves the AI Project and Expo clash with a verified section', () => {
  const project = section(1, 1, 'AI-PROJECT', 'Mon', '09:00', '11:00');
  const projectAlt = section(2, 1, 'AI-PROJECT', 'Tue', '09:00', '11:00');
  const expo = section(3, 2, 'EXPO', 'Mon', '10:00', '12:00');
  const result = suggester.generateClashFree([1, 2], [project, projectAlt, expo], [project, expo]);
  assert.ok(result);
  assert.equal(result.length, 2);
  assert.deepEqual(clashes.detectClashes(result), []);
  assert.equal(result.find(item => item.subject.subjectId === 2).sectionId, expo.sectionId);
});

test('optimizer rejects a replacement that clashes with another selected subject', () => {
  const project = section(1, 1, 'AI-PROJECT', 'Mon', '09:00', '11:00');
  const badAlt = section(2, 1, 'AI-PROJECT', 'Tue', '10:00', '12:00');
  const expo = section(3, 2, 'EXPO', 'Mon', '10:00', '12:00');
  const other = section(4, 3, 'OTHER', 'Tue', '11:00', '13:00');
  const goodAlt = section(5, 1, 'AI-PROJECT', 'Wed', '09:00', '11:00');
  const result = suggester.generateClashFree([1, 2, 3], [project, badAlt, goodAlt, expo, other], [project, expo, other]);
  assert.ok(result);
  assert.equal(result.find(item => item.subject.subjectId === 1).sectionId, goodAlt.sectionId);
  assert.deepEqual(clashes.detectClashes(result), []);
});

test('optimizer minimizes section changes before honoring schedule preferences', () => {
  const first = section(1, 1, 'FIRST', 'Mon', '09:00', '10:00');
  const firstAlt = section(2, 1, 'FIRST', 'Tue', '09:00', '10:00');
  const second = section(3, 2, 'SECOND', 'Mon', '09:30', '10:30');
  const secondAlt = section(4, 2, 'SECOND', 'Wed', '09:30', '10:30');
  const third = section(5, 3, 'THIRD', 'Wed', '10:00', '11:00');
  const thirdAlt = section(6, 3, 'THIRD', 'Thu', '10:00', '11:00');
  const result = suggester.generateMinimalChange(
    [1, 2, 3], [first, firstAlt, second, secondAlt, third, thirdAlt], [first, second, third], 'A',
    schedule => schedule.some(item => item.sectionId === secondAlt.sectionId) ? -1000 : 0);
  assert.deepEqual(result.map(item => item.sectionId), [firstAlt.sectionId, second.sectionId, third.sectionId]);
});

test('optimizer rejects a resolution that requires changing a non-conflicting subject', () => {
  const first = section(1, 1, 'FIRST', 'Mon', '09:00', '10:00');
  const firstAlt = section(2, 1, 'FIRST', 'Tue', '09:00', '10:00');
  const second = section(3, 2, 'SECOND', 'Mon', '09:30', '10:30');
  const unrelated = section(4, 3, 'UNRELATED', 'Tue', '09:30', '10:30');
  const unrelatedAlt = section(5, 3, 'UNRELATED', 'Wed', '09:30', '10:30');
  const unrestricted = suggester.generateMinimalChange(
    [1, 2, 3], [first, firstAlt, second, unrelated, unrelatedAlt], [first, second, unrelated]);
  assert.ok(unrestricted, 'a solution exists if the unrelated class is also changed');
  assert.equal(unrestricted.find(item => item.subject.subjectId === 3).sectionId, unrelatedAlt.sectionId);

  const restricted = suggester.generateMinimalChange(
    [1, 2, 3], [first, firstAlt, second, unrelated, unrelatedAlt], [first, second, unrelated], 'A', null, [1, 2]);
  assert.equal(restricted, null, 'the alternative conflicts with a non-conflicting subject that must stay fixed');
});

test('optimizer searches additional-course combinations while preserving every core section', () => {
  const coreOne = section(1, 1, 'CORE-ONE', 'Mon', '09:00', '10:00');
  const coreTwo = section(2, 2, 'CORE-TWO', 'Tue', '09:00', '10:00');
  const extraOne = section(3, 3, 'EXTRA-ONE', 'Mon', '09:00', '10:00');
  const extraOneBlocked = section(4, 3, 'EXTRA-ONE', 'Tue', '09:00', '10:00');
  const extraOneValid = section(5, 3, 'EXTRA-ONE', 'Wed', '09:00', '10:00');
  const extraTwo = section(6, 4, 'EXTRA-TWO', 'Tue', '09:00', '10:00');
  const extraTwoValid = section(7, 4, 'EXTRA-TWO', 'Thu', '09:00', '10:00');
  const result = suggester.generateMinimalChange(
    [1, 2, 3, 4],
    [coreOne, coreTwo, extraOne, extraOneBlocked, extraOneValid, extraTwo, extraTwoValid],
    [coreOne, coreTwo, extraOne, extraTwo],
    'A',
    null,
    [3, 4]);
  assert.ok(result);
  assert.deepEqual(result.map(item => item.sectionId), [
    coreOne.sectionId, coreTwo.sectionId, extraOneValid.sectionId, extraTwoValid.sectionId,
  ]);
  assert.deepEqual(clashes.detectClashes(result), []);
});

test('optimizer resolves multiple clashes across the full selected set', () => {
  const a = section(1, 1, 'A', 'Mon', '09:00', '10:00');
  const aAlt = section(2, 1, 'A', 'Wed', '09:00', '10:00');
  const b = section(3, 2, 'B', 'Mon', '09:30', '10:30');
  const bAlt = section(4, 2, 'B', 'Thu', '09:30', '10:30');
  const c = section(5, 3, 'C', 'Mon', '09:45', '10:15');
  const cAlt = section(6, 3, 'C', 'Fri', '09:45', '10:15');
  assert.equal(clashes.detectClashes([a, b, c]).length, 3);
  const result = suggester.generateClashFree([1, 2, 3], [a, aAlt, b, bAlt, c, cAlt], [a, b, c]);
  assert.ok(result);
  assert.equal(result.length, 3);
  assert.deepEqual(clashes.detectClashes(result), []);
});

test('optimizer reports no solution when no section combination is clash-free', () => {
  const a = section(1, 1, 'A', 'Mon', '09:00', '10:00');
  const b = section(2, 1, 'A', 'Mon', '10:00', '11:00');
  const c = section(3, 2, 'B', 'Mon', '09:30', '10:30');
  const d = section(4, 2, 'B', 'Mon', '09:30', '10:30');
  assert.equal(suggester.generateClashFree([1, 2], [a, b, c, d], [a, c]), null);
});

test('student approval persists a revalidated schedule and rejection leaves it unchanged', () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId
    WHERE s.program IN ('BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence')
      AND cs.sectionLabel IN ('A', 'B', 'C') AND cs.shift IN ('I', 'II')
    ORDER BY s.program, s.semester, cs.sectionLabel, cs.shift, s.code LIMIT 1`).get();
  const suffix = `optimizer-${process.pid}-${Date.now()}`;
  const rollback = new Error('rollback optimizer acceptance test');
  const transaction = db.transaction(() => {
    const user = auth.register({ name: 'Optimizer Test', studentId: suffix, email: `${suffix}@test.local`, password: `Test-${suffix}`,
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: offering.program,
      semester: offering.semester, section: offering.section, shift: offering.shift });
    const profileCourses = timetable.getSubjects(user);
    assert.ok(profileCourses.length, 'registered profile must have scheduled core subjects');
    const course = timetable.getAdditionalCourses(user)[0];
    assert.ok(course, 'registered profile must have an eligible additional course');
    assert.equal(course.program && ['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence'].includes(course.program), true);
    assert.ok(course.sections.length && course.sections.every(section => section.sectionId && section.subjectId === course.subjectId));
    const first = course.sections[0];
    assert.equal(loadSections().some(section => section.sectionId === first.sectionId &&
      section.subject.subjectId === course.subjectId && section.shift === user.shift), true,
    'additional selection must use a real eligible section');
    const accepted = timetable.acceptSuggestion(user, [course.subjectId], { [course.subjectId]: first.sectionId });
    assert.equal(accepted.status, 'ClashFree');
    assert.equal(timetable.getSelection(user.userId)[0].sectionId, first.sectionId);
    assert.throws(() => timetable.acceptSuggestion(user, [course.subjectId], { [course.subjectId]: Number.MAX_SAFE_INTEGER }), /Choose an available timetable section/);
    assert.equal(timetable.getSelection(user.userId)[0].sectionId, first.sectionId, 'a failed revalidation must keep the saved choice');

    const reportCount = db.prepare('SELECT COUNT(*) n FROM clash_reports WHERE userId=?').get(user.userId).n;
    assert.equal(timetable.acceptSuggestion(user, [course.subjectId], { [course.subjectId]: first.sectionId }).unchanged, true);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM clash_reports WHERE userId=?').get(user.userId).n, reportCount);

    const other = course.sections.find(section => section.sectionId !== first.sectionId);
    if (other) timetable.checkClashes(user, [course.subjectId], { [course.subjectId]: other.sectionId }, { persist: false });
    assert.equal(timetable.getSelection(user.userId)[0].sectionId, first.sectionId, 'rejecting a preview must retain the accepted section');
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
});

test('clash questions use the logged-in student selection and the backend database', async () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  const user = { userId: -99021, ...offering };
  const course = loadSections().find(section => section.slots.length && section.subject.program === user.program &&
    Number(section.subject.semester) === Number(user.semester) && section.sectionLabel === user.section && section.shift === user.shift);
  assert.ok(course, 'a scheduled course must exist');
  const answer = await withSavedSelection(user, [{ subjectId: course.subject.subjectId, sectionId: course.sectionId }],
    () => ai.chat(user, 'Do I have any clashes in my timetable?', [], [course.subject.subjectId], { [course.subject.subjectId]: course.sectionId }));
  assert.match(answer.answer, /checked the latest|checked your latest/i);
  assert.deepEqual(answer.timetable, null, 'a clash check must not invent or change timetable sections');
});

test('database-grounded subject questions bypass Gemini', async () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift, cs.subjectId, cs.sectionId, s.code
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  const user = { userId: -99022, ...offering };
  const providers = require('../services/AIProviderManager');
  const original = providers.generate;
  let calls = 0;
  providers.generate = async () => { calls++; throw new Error('Gemini should not be called'); };
  try {
    const result = await withSavedSelection(user, [{ subjectId: offering.subjectId, sectionId: offering.sectionId }],
      () => ai.chat(user, `How many credits is ${offering.code}?`));
    assert.match(result.answer, new RegExp(offering.code));
    assert.equal(calls, 0);
  } finally { providers.generate = original; }
});

test('schedule suggestions use saved data and do not persist before user approval', async () => {
  const offering = db.prepare(`SELECT s.program, s.semester, cs.sectionLabel AS section, cs.shift, cs.subjectId, cs.sectionId
    FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
    JOIN timetable_slots ts ON ts.sectionId=cs.sectionId LIMIT 1`).get();
  const user = { userId: -99023, ...offering };
  let response;
  const rollback = new Error('rollback preview-only AI test');
  const transaction = db.transaction(() => {
    const suffix = `ai-preview-${process.pid}-${Date.now()}`;
    const registered = auth.register({ name: 'AI Preview Test', studentId: suffix, email: `${suffix}@test.local`, password: 'Test-password-123',
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: user.program,
      semester: user.semester, section: user.section, shift: user.shift });
    user.userId = registered.userId;
    db.prepare('INSERT INTO student_subjects(userId,subjectId,sectionId) VALUES (?,?,?)').run(user.userId, offering.subjectId, offering.sectionId);
    response = ai.chat(user, 'Suggest a timetable', [], [offering.subjectId], { [offering.subjectId]: Number.MAX_SAFE_INTEGER });
    const saved = db.prepare('SELECT subjectId,sectionId FROM student_subjects WHERE userId=?').all(user.userId);
    assert.deepEqual(saved.map(row => [row.subjectId, row.sectionId]), [[offering.subjectId, offering.sectionId]]);
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
  const result = await response;
  assert.ok(result.timetable === null || Array.isArray(result.timetable));
  assert.match(result.answer, /No timetable changes have been made|review and accept/i);
});

test('Pathwise AI preserves core subjects and explains blocked alternatives', async () => {
  const sections = loadSections();
  const projectB = sections.find(section => section.subject.name === 'AI Project Design and Development Lab' &&
    section.subject.program === 'BS Artificial Intelligence' && section.subject.semester === 7 &&
    section.sectionLabel === 'B' && section.shift === 'I');
  const softwareA = sections.find(section => section.subject.name === 'Software Construction and Development Lab' &&
    section.subject.program === 'BS Software Engineering' && section.subject.semester === 5 &&
    section.sectionLabel === 'A' && section.shift === 'I');
  const writingA = sections.find(section => section.subject.name === 'Expository Writing' &&
    section.subject.program === 'BS Software Engineering' && section.subject.semester === 5 &&
    section.sectionLabel === 'A' && section.shift === 'I');
  const writingB = sections.find(section => section.subject.subjectId === writingA?.subject.subjectId &&
    section.sectionLabel === 'B' && section.shift === 'I');
  const softwareB = sections.find(section => section.subject.subjectId === softwareA?.subject.subjectId &&
    section.sectionLabel === 'B' && section.shift === 'I');
  assert.ok(projectB && softwareA && writingA && writingB && softwareB);

  const suffix = `ai-minimal-${process.pid}-${Date.now()}`;
  const rollback = new Error('rollback AI minimal-change test');
  let answerPromise;
  const transaction = db.transaction(() => {
    const user = auth.register({ name: 'AI Minimal Change Test', studentId: suffix, email: `${suffix}@test.local`, password: `Test-${suffix}`,
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: 'BS Software Engineering',
      semester: 5, section: 'A', shift: 'I' });
    const insert = db.prepare('INSERT INTO student_subjects(userId,subjectId,sectionId) VALUES (?,?,?)');
    insert.run(user.userId, softwareA.subject.subjectId, softwareA.sectionId);
    insert.run(user.userId, writingA.subject.subjectId, writingA.sectionId);
    insert.run(user.userId, projectB.subject.subjectId, projectB.sectionId);
    const subjectIds = [softwareA.subject.subjectId, writingA.subject.subjectId, projectB.subject.subjectId];
    const sectionChoices = {
      [softwareA.subject.subjectId]: softwareA.sectionId,
      [writingA.subject.subjectId]: writingA.sectionId,
      [projectB.subject.subjectId]: projectB.sectionId,
    };
    assert.throws(() => timetable.acceptSuggestion(user, subjectIds, {
      ...sectionChoices,
      [softwareA.subject.subjectId]: softwareB.sectionId,
      [writingA.subject.subjectId]: writingB.sectionId,
    }), /minimum-change timetable could not be verified/i);
    assert.deepEqual(timetable.getSelection(user.userId).map(row => [row.subjectId, row.sectionId]).sort(),
      [[softwareA.subject.subjectId, softwareA.sectionId], [writingA.subject.subjectId, writingA.sectionId],
        [projectB.subject.subjectId, projectB.sectionId]].sort());
    answerPromise = ai.chat(user, 'Check for clashes', [], subjectIds, sectionChoices);
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
  const answer = await answerPromise;
  assert.match(answer.answer, /found 1 class overlap/i);
  assert.equal(answer.timetable, null, 'the AI must not resolve the clash by changing a core subject section');
  assert.match(answer.answer, /core subject sections unchanged/i);
  assert.match(answer.answer, /AI Project.*Section A conflicts with .*Expository Writing Section A: Fri 14:00–15:00/i);
});

test('database and Pathwise AI alternatives change only the conflicting lab section', async () => {
  const sections = loadSections();
  const projectB = sections.find(section => section.subject.name === 'AI Project Design and Development Lab' &&
    section.subject.program === 'BS Artificial Intelligence' && section.subject.semester === 7 && section.sectionLabel === 'B' && section.shift === 'I');
  const softwareA = sections.find(section => section.subject.name === 'Software Construction and Development Lab' &&
    section.sectionLabel === 'A' && section.shift === 'I');
  assert.ok(projectB, 'AI Project Lab Section B must be available in the database');
  assert.ok(softwareA, 'Software Construction Lab Section A must be available in the database');
  assert.ok(sections.some(section => section.subject.subjectId === projectB.subject.subjectId && section.sectionLabel === 'A' &&
    section.slots.some(slot => slot.day === 'Fri' && slot.startTime === '14:00' && slot.endTime === '17:00')),
  'AI Project Lab Section A must exist on Friday 14:00–17:00');

  const user = { userId: -90117, program: softwareA.subject.program, semester: softwareA.subject.semester, section: 'A', shift: 'I' };
  const report = timetable.checkClashes(user, [softwareA.subject.subjectId, projectB.subject.subjectId], {
    [softwareA.subject.subjectId]: softwareA.sectionId,
    [projectB.subject.subjectId]: projectB.sectionId,
  }, { persist: false });
  assert.equal(report.status, 'Resolved');
  const proposedProject = report.suggestedTimetable.find(section => section.subjectId === projectB.subject.subjectId);
  const proposedSoftware = report.suggestedTimetable.find(section => section.subjectId === softwareA.subject.subjectId);
  assert.equal(proposedProject.sectionLabel, 'A');
  assert.equal(proposedSoftware.sectionId, softwareA.sectionId, 'the non-conflicting Section A assignment must remain fixed');
  assert.equal(report.suggestedTimetable.length, 2);
  assert.equal(require('../controllers/ClashDetector').detectClashes(report.suggestedTimetable.map(section =>
    sections.find(candidate => candidate.sectionId === section.sectionId))).length, 0);

  const choices = {
    [softwareA.subject.subjectId]: softwareA.sectionId,
    [projectB.subject.subjectId]: projectB.sectionId,
  };
  const answer = await withSavedSelection(user, Object.entries(choices).map(([subjectId, sectionId]) => ({ subjectId: Number(subjectId), sectionId })),
    () => ai.chat(user, 'Check for clashes', [], [softwareA.subject.subjectId, projectB.subject.subjectId], choices));
  assert.match(answer.answer, /found 1 class overlap/i);
  const aiChanges = answer.timetable.filter(section => choices[section.subjectId] !== section.sectionId);
  assert.deepEqual(aiChanges.map(section => section.subjectId), [projectB.subject.subjectId]);
  assert.equal(aiChanges[0].sectionLabel, 'A');

  const suggestion = await withSavedSelection(user, [
    { subjectId: softwareA.subject.subjectId, sectionId: softwareA.sectionId },
    { subjectId: projectB.subject.subjectId, sectionId: projectB.sectionId },
  ], () => ai.chat(user, 'suggest another section to resolve my clash'));
  assert.match(suggestion.answer, /review and accept/i);
  assert.ok(Array.isArray(suggestion.timetable));
  assert.equal(suggestion.timetable.find(item => item.subjectId === softwareA.subject.subjectId).sectionId, softwareA.sectionId,
    'suggestions must preserve the core section');
});

test('optimizer rejects an additional-course alternative that clashes with a saved core course', async () => {
  const sections = loadSections();
  const projectB = sections.find(section => section.subject.name === 'AI Project Design and Development Lab' &&
    section.subject.program === 'BS Artificial Intelligence' && section.subject.semester === 7 &&
    section.sectionLabel === 'B' && section.shift === 'I');
  const softwareA = sections.find(section => section.subject.name === 'Software Construction and Development Lab' &&
    section.sectionLabel === 'A' && section.shift === 'I');
  const writingA = sections.find(section => section.subject.name === 'Expository Writing' &&
    section.subject.program === 'BS Software Engineering' && section.subject.semester === 5 &&
    section.sectionLabel === 'A' && section.shift === 'I');
  const projectA = sections.find(section => section.subject.subjectId === projectB?.subject.subjectId &&
    section.sectionLabel === 'A' && section.shift === 'I');
  assert.ok(projectB && softwareA && writingA && projectA);
  assert.equal(clashes.detectClashes([softwareA, writingA, projectB]).length, 1);
  assert.ok(projectA.overlapsWith(writingA), 'the lab alternative conflicts with the unrelated saved writing course');

  const user = { userId: -90118, program: 'BS Software Engineering', semester: 5, section: 'A', shift: 'I' };
  const report = timetable.checkClashes(user, [softwareA.subject.subjectId, writingA.subject.subjectId, projectB.subject.subjectId], {
    [softwareA.subject.subjectId]: softwareA.sectionId,
    [writingA.subject.subjectId]: writingA.sectionId,
    [projectB.subject.subjectId]: projectB.sectionId,
  }, { persist: false });
  assert.equal(report.status, 'Unresolvable');
  assert.equal(report.suggestedTimetable, null);
  assert.ok(report.blockedAlternatives.some(alternative =>
    alternative.subjectId === projectB.subject.subjectId &&
    alternative.toSection === 'A' &&
    alternative.conflicts.some(conflict => conflict.subjectId === writingA.subject.subjectId &&
      conflict.overlap.day === 'Fri' && conflict.overlap.start === '14:00' && conflict.overlap.end === '15:00')));

  const selection = [
    { subjectId: softwareA.subject.subjectId, sectionId: softwareA.sectionId },
    { subjectId: writingA.subject.subjectId, sectionId: writingA.sectionId },
    { subjectId: projectB.subject.subjectId, sectionId: projectB.sectionId },
  ];
  const fix = await withSavedSelection(user, selection, () => ai.fixClashes(user, [
    softwareA.subject.subjectId, writingA.subject.subjectId, projectB.subject.subjectId,
  ], {
    [softwareA.subject.subjectId]: softwareA.sectionId,
    [writingA.subject.subjectId]: writingA.sectionId,
    [projectB.subject.subjectId]: projectB.sectionId,
  }));
  assert.equal(fix.timetable, null);
  assert.deepEqual(fix.dropped, []);
  assert.match(fix.explanation, /Software Construction and Development Lab Section A conflicts with AI Project Design and Development Lab Section B: Thu 14:00–17:00/);
  assert.match(fix.explanation, /AI Project Design and Development Lab Section A conflicts with Expository Writing Section A: Fri 14:00–15:00/);
  assert.match(fix.explanation, /No timetable changes were made/);
  assert.match(fix.explanation, /contact your department academic office or the course instructor/i);

  const answer = await withSavedSelection(user, selection, () => ai.chat(user, 'Check for clashes', [], [
    softwareA.subject.subjectId, writingA.subject.subjectId, projectB.subject.subjectId,
  ], {
    [softwareA.subject.subjectId]: softwareA.sectionId,
    [writingA.subject.subjectId]: writingA.sectionId,
    [projectB.subject.subjectId]: projectB.sectionId,
  }));
  assert.equal(answer.timetable, null);
  assert.match(answer.answer, /Expository Writing Section A: Fri 14:00–15:00/);
  assert.match(answer.answer, /keeping your core subject sections unchanged/i);
});

test('approval updates only AI Project Lab and verifies the saved timetable from the database', () => {
  const sections = loadSections();
  const projectB = sections.find(section => section.subject.name === 'AI Project Design and Development Lab' &&
    section.subject.program === 'BS Artificial Intelligence' && section.subject.semester === 7 && section.sectionLabel === 'B' && section.shift === 'I');
  const projectA = sections.find(section => section.subject.subjectId === projectB?.subject.subjectId && section.sectionLabel === 'A' && section.shift === 'I');
  const softwareA = sections.find(section => section.subject.name === 'Software Construction and Development Lab' && section.sectionLabel === 'A' && section.shift === 'I');
  assert.ok(projectB && projectA && softwareA);
  const suffix = `preserve-${process.pid}-${Date.now()}`;
  const rollback = new Error('rollback section-preservation test');
  const transaction = db.transaction(() => {
    const user = auth.register({ name: 'Section Preservation Test', studentId: suffix, email: `${suffix}@test.local`, password: `Test-${suffix}`,
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: softwareA.subject.program,
      semester: softwareA.subject.semester, section: 'A', shift: 'I' });
    const insert = db.prepare('INSERT INTO student_subjects(userId,subjectId,sectionId) VALUES (?,?,?)');
    insert.run(user.userId, softwareA.subject.subjectId, softwareA.sectionId);
    insert.run(user.userId, projectB.subject.subjectId, projectB.sectionId);
    const result = timetable.acceptSuggestion(user, [softwareA.subject.subjectId, projectB.subject.subjectId], {
      [softwareA.subject.subjectId]: softwareA.sectionId,
      [projectB.subject.subjectId]: projectA.sectionId,
    });
    assert.equal(result.status, 'ClashFree');
    assert.deepEqual(result.changedSubjectIds, [projectB.subject.subjectId]);
    const saved = new Map(timetable.getSelection(user.userId).map(row => [Number(row.subjectId), Number(row.sectionId)]));
    assert.equal(saved.get(softwareA.subject.subjectId), softwareA.sectionId);
    assert.equal(saved.get(projectB.subject.subjectId), projectA.sectionId);
    const savedTimetable = timetable.getStudentTimetable(user.userId);
    assert.equal(savedTimetable.length, 2);
    assert.equal(savedTimetable.find(section => section.subjectId === projectB.subject.subjectId).sectionLabel, 'A');
    const softwareB = sections.find(section => section.subject.subjectId === softwareA.subject.subjectId && section.sectionLabel === 'B' && section.shift === 'I');
    if (softwareB && !softwareB.overlapsWith(projectA)) {
      assert.throws(() => timetable.acceptSuggestion(user, [softwareA.subject.subjectId, projectB.subject.subjectId], {
        [softwareA.subject.subjectId]: softwareB.sectionId,
        [projectB.subject.subjectId]: projectA.sectionId,
      }), /changes more sections than necessary/i);
    }
    const verified = timetable.checkClashes(user, [...saved.keys()], Object.fromEntries(saved), { persist: false });
    assert.equal(verified.status, 'ClashFree');
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
});

test('approved removal deletes only the additional course and survives a fresh selection read', () => {
  const sections = loadSections();
  const core = sections.find(section => section.subject.program === 'BS Software Engineering' &&
    section.subject.semester === 5 && section.sectionLabel === 'A' && section.shift === 'I');
  assert.ok(core, 'a scheduled core section must be available');
  const extras = timetable.getAdditionalCourses({ program: 'BS Software Engineering', semester: 5, section: 'A', shift: 'I' });
  const availableExtra = extras.find(course => course.sections.some(extra =>
    !clashes.detectClashes([core, extra]).length));
  assert.ok(availableExtra, 'a clash-free additional course must be available');
  const extra = availableExtra.sections.find(candidate => !clashes.detectClashes([core, candidate]).length);
  const suffix = `remove-extra-${process.pid}-${Date.now()}`;
  const rollback = new Error('rollback additional removal persistence test');
  const transaction = db.transaction(() => {
    const user = auth.register({ name: 'Additional Removal Test', studentId: suffix, email: `${suffix}@test.local`, password: `Test-${suffix}`,
      institution: 'Air University Islamabad', department: 'Creative Technologies', degree: 'BS Software Engineering',
      semester: 5, section: 'A', shift: 'I' });
    const insert = db.prepare('INSERT INTO student_subjects(userId,subjectId,sectionId) VALUES (?,?,?)');
    insert.run(user.userId, core.subject.subjectId, core.sectionId);
    insert.run(user.userId, availableExtra.subjectId, extra.sectionId);
    const removed = timetable.acceptSuggestion(user, [core.subject.subjectId], { [core.subject.subjectId]: core.sectionId });
    assert.equal(removed.status, 'ClashFree');
    const freshRows = timetable.getSelection(user.userId);
    assert.deepEqual(freshRows.map(row => [Number(row.subjectId), Number(row.sectionId)]),
      [[Number(core.subject.subjectId), Number(core.sectionId)]]);
    assert.equal(timetable.getStudentTimetable(user.userId).some(row => Number(row.subjectId) === Number(availableExtra.subjectId)), false);
    throw rollback;
  });
  assert.throws(transaction, error => error === rollback);
});
