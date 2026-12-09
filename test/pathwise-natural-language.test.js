const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../controllers/AiController');

function fixture() {
  const tomorrow = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Karachi' })
    .format(new Date(Date.now() + 24 * 60 * 60 * 1000));
  const subjects = [
    { subjectId: 1, code: 'SCD', name: 'Software Construction and Development', creditHours: 3 },
    { subjectId: 2, code: 'MAT101', name: 'Applied Mathematics', creditHours: 3 },
  ];
  const section = (subject, sectionId, slots, teacher) => {
    const item = {
      sectionId, subject: { ...subject, program: 'BS Software Engineering', semester: 5 }, sectionLabel: 'A',
      teacher: { name: teacher, department: 'Computing' },
      slots: slots.map(([day, startTime, endTime]) => ({ day, startTime, endTime, classroom: { roomNumber: 'C-101' } })),
    };
    item.findOverlaps = other => item.slots.flatMap(slotA => other.slots.filter(slotB => slotA.day === slotB.day &&
      slotA.startTime < slotB.endTime && slotB.startTime < slotA.endTime).map(slotB => ({ day: slotA.day, slotA, slotB })));
    item.overlapsWith = other => item.findOverlaps(other).length > 0;
    return item;
  };
  const currentSections = [
    section(subjects[0], 11, [
      ['Mon', '09:00', '10:00'], ['Thu', '08:30', '09:30'], ['Thu', '11:00', '12:30'], [tomorrow, '08:00', '09:00'],
    ], 'Dr. Sana Ali'),
    section(subjects[1], 22, [['Thu', '09:00', '09:30']], 'Dr. Omar Khan'),
  ];
  const catalog = subjects.map(subject => ({
    ...subject,
    sections: currentSections.filter(item => item.subject.subjectId === subject.subjectId).map(item => ({
      sectionId: item.sectionId, subjectId: subject.subjectId, code: subject.code, subject: subject.name,
      creditHours: subject.creditHours, sectionLabel: item.sectionLabel, teacher: item.teacher,
      slots: item.slots,
    })),
  }));
  return {
    today: tomorrow, context: {
      hasSavedSelection: true, selectedSubjectIds: [1, 2], unavailableSelectedSubjectIds: [], subjects: catalog,
      currentSections, availableSections: currentSections, studentProfile: { program: 'BS Software Engineering', semester: 5, section: 'A' },
      currentTimetableClashes: [{ first: 'SCD Section A', second: 'MAT101 Section A', overlaps: [{ day: 'Thu', start: '09:00', end: '09:30' }] }],
      coursePath: [], classroomsInDatabase: [{ roomNumber: 'C-101' }],
      academicInfo: [{ title: 'Attendance and examinations', content: 'ESE: The End-Semester Exam is mandatory; missing it results in an XF grade.' }],
    },
  };
}

test('Pathwise interprets informal timetable questions and answers from saved classes', async () => {
  const { today, context } = fixture();
  const originalContext = ai.academicContext, originalGenerate = ai.generateGemini;
  ai.academicContext = () => context;
  ai.generateGemini = async prompt => {
    const question = prompt.split('Student question: ').at(-1).toLowerCase();
    if (question.includes('before 12')) return { query: { intent: 'classes_before', day: 'Thu', startTime: '12:00', confidence: 0.95 } };
    if (question.includes('from 8 to 12')) return { query: { intent: 'overlap_range', day: 'Thu', startTime: '08:00', endTime: '12:00', confidence: 0.95 } };
    if (question.includes('free after 2')) return { query: { intent: 'free_after', day: 'Mon', startTime: '14:00', confidence: 0.95 } };
    if (question.includes('first class tomorrow')) return { query: { intent: 'first_class', day: today, confidence: 0.95 } };
    if (question.includes('after lunch')) return { query: { intent: 'classes_after', day: 'Fri', startTime: '13:00', confidence: 0.95 } };
    if (question.includes('break')) return { query: { intent: 'breaks', confidence: 0.95 } };
    throw new Error('Unexpected interpretation request');
  };
  try {
    const before = await ai.chat({}, 'my any class before 12 on Thursday?');
    assert.match(before.answer, /classes starting before 12:00 PM on Thursday/i);
    assert.match(before.answer, /SCD/);
    assert.doesNotMatch(before.answer, /BEFORE12|TO12/);

    const range = await ai.chat({}, 'do i have any classes from 8 to 12 on thursday?');
    assert.match(range.answer, /overlapping 8:00 AM to 12:00 PM on Thursday/i);
    assert.match(range.answer, /MAT101/);

    const free = await ai.chat({}, 'am i free after 2 on monday?');
    assert.equal(free.answer, 'You are free after 2:00 PM on Monday.');

    const first = await ai.chat({}, 'what is my first class tomorrow?');
    assert.match(first.answer, new RegExp(`first class on ${today}`));
    assert.match(first.answer, /8:00 AM/);

    const lunch = await ai.chat({}, 'show classes after lunch on Friday');
    assert.match(lunch.answer, /after 1:00 PM on Friday/i);

    const breaks = await ai.chat({}, 'do I have a break between lectures?');
    assert.match(breaks.answer, /Breaks between your saved classes/i);
  } finally {
    ai.academicContext = originalContext;
    ai.generateGemini = originalGenerate;
  }
});

test('Pathwise answers teacher and exam questions with grounded, grammatical wording', async () => {
  const { context } = fixture();
  const originalContext = ai.academicContext;
  ai.academicContext = () => context;
  try {
    const teacher = await ai.chat({}, 'which teacher teach me SCD?');
    assert.equal(teacher.answer, 'Dr. Sana Ali teaches SCD Software Construction and Development, Section A.');
    const exam = await ai.chat({}, 'is missing ESE mandatory?');
    assert.match(exam.answer, /^Appearing in the ESE is mandatory\./);
    assert.match(exam.answer, /missing it results in an XF grade/i);
  } finally { ai.academicContext = originalContext; }
});

test('clash analysis stays in the backend and does not persist a schedule', async () => {
  const { context } = fixture();
  const originalContext = ai.academicContext;
  ai.academicContext = () => context;
  try {
    const result = await ai.chat({}, 'analyze my timetable and find clashes');
    assert.match(result.answer, /found 1 class overlap/i);
    assert.equal(result.timetable, null);
  } finally { ai.academicContext = originalContext; }
});
