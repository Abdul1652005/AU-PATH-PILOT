const test = require('node:test');
const assert = require('node:assert/strict');
const admin = require('../controllers/AdminController');
const info = require('../controllers/InfoController');
const { db } = require('../db/repository');

test('official academic information records include source and applicability metadata', () => {
  const rows = admin.list('academic-info');
  const sourced = rows.filter(row => row.sourceTitle && row.sourceUrl && row.lastVerified);
  const studentRows = info.getAcademicInfo().filter(row => row.sourceTitle && row.sourceUrl && row.lastVerified);
  const migrationRows = studentRows.filter(row => row.category === 'migration');

  assert.ok(sourced.length >= 7);
  assert.ok(sourced.some(row => row.title === 'Course registration, prerequisites, credit hours and course load'));
  assert.ok(sourced.every(row => row.appliesTo));
  assert.ok(studentRows.length >= 7);
  assert.ok(studentRows.every(row => row.appliesTo));
  assert.equal(migrationRows.length, 2);
  assert.match(migrationRows[0].content, /2\.50/);
  assert.match(migrationRows[0].content, /50%/);
  assert.match(migrationRows[0].content, /B-/);
  assert.match(migrationRows[1].content, /5 July to 5 August/);
  assert.match(migrationRows[1].content, /30 November to 31 December/);
  assert.ok(migrationRows.every(row => row.sourceUrl.startsWith('https://') && row.lastVerified));
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM academic_info
    WHERE instr(lower(content), 'sample text: replace with official policy.') > 0`).get().count, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM academic_info
    WHERE title IN ('Registering for courses','Adding and dropping subjects','Migrating from another university')
      AND sourceTitle=''`).get().count, 0);
});

test('admin academic information saves full content and rejects non-university sources', () => {
  const rollback = new Error('rollback academic info test');
  const content = 'Verified policy text.'.repeat(300);
  const transaction = db.transaction(() => {
    const saved = admin.save('academic-info', null, {
      title: 'Temporary test policy',
      category: 'academic',
      content,
      appliesTo: 'Islamabad Main Campus undergraduate programmes',
      sourceTitle: 'Air University test source',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/',
      lastVerified: '2026-12-04',
    });
    const stored = db.prepare('SELECT * FROM academic_info WHERE infoId=?').get(saved.infoId);

    assert.equal(stored.content, content);
    assert.equal(stored.sourceUrl, 'https://webdata.au.edu.pk/Pages/Academics/');
    assert.throws(() => admin.save('academic-info', null, {
      title: 'Invalid source test',
      category: 'academic',
      content: 'Policy text',
      appliesTo: 'Islamabad Main Campus',
      sourceTitle: 'External source',
      sourceUrl: 'https://au.edu.pk.example.com/policy',
      lastVerified: '2026-12-04',
    }), /Air University domain/);

    throw rollback;
  });

  assert.throws(transaction, error => error === rollback);
});
