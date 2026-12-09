// Database layer: schema + sample data (maps to the Entity classes in the UML)
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'data.sqlite'));
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  userId INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  passwordHash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student','admin')),
  studentId TEXT, program TEXT, semester INTEGER, adminId TEXT,
  institution TEXT, department TEXT, section TEXT, shift TEXT
);
CREATE TABLE IF NOT EXISTS teachers (
  teacherId INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, department TEXT, email TEXT
);
CREATE TABLE IF NOT EXISTS classrooms (
  roomId INTEGER PRIMARY KEY AUTOINCREMENT,
  roomNumber TEXT NOT NULL UNIQUE, department TEXT
);
CREATE TABLE IF NOT EXISTS subjects (
  subjectId INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, creditHours INTEGER NOT NULL,
  program TEXT, semester INTEGER
);
-- Subject 1 --composition--> 1..* CourseSection
CREATE TABLE IF NOT EXISTS course_sections (
  sectionId INTEGER PRIMARY KEY AUTOINCREMENT,
  subjectId INTEGER NOT NULL REFERENCES subjects(subjectId) ON DELETE CASCADE,
  teacherId INTEGER REFERENCES teachers(teacherId) ON DELETE SET NULL,
  sectionLabel TEXT NOT NULL, shift TEXT NOT NULL DEFAULT 'I'
);
-- CourseSection 1 --composition--> 1..* Timetable ; Classroom --aggregation--> Timetable
CREATE TABLE IF NOT EXISTS timetable_slots (
  timetableId INTEGER PRIMARY KEY AUTOINCREMENT,
  sectionId INTEGER NOT NULL REFERENCES course_sections(sectionId) ON DELETE CASCADE,
  roomId INTEGER REFERENCES classrooms(roomId) ON DELETE SET NULL,
  day TEXT NOT NULL, startTime TEXT NOT NULL, endTime TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS student_subjects (
  userId INTEGER NOT NULL REFERENCES users(userId) ON DELETE CASCADE,
  subjectId INTEGER NOT NULL REFERENCES subjects(subjectId) ON DELETE CASCADE,
  sectionId INTEGER REFERENCES course_sections(sectionId) ON DELETE SET NULL,
  PRIMARY KEY (userId, subjectId)
);
CREATE TABLE IF NOT EXISTS clash_reports (
  reportId INTEGER PRIMARY KEY AUTOINCREMENT,
  userId INTEGER NOT NULL REFERENCES users(userId) ON DELETE CASCADE,
  generatedAt TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS course_path (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program TEXT NOT NULL, semester INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  creditHours INTEGER NOT NULL, prerequisite TEXT
);
CREATE TABLE IF NOT EXISTS academic_info (
  infoId INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, category TEXT NOT NULL, content TEXT NOT NULL, lastUpdated TEXT NOT NULL,
  appliesTo TEXT NOT NULL DEFAULT '', sourceTitle TEXT NOT NULL DEFAULT '',
  sourceUrl TEXT NOT NULL DEFAULT '', lastVerified TEXT NOT NULL DEFAULT ''
);
`);

const academicInfoColumns = new Set(db.pragma('table_info(academic_info)').map(column => column.name));
if (!academicInfoColumns.has('appliesTo')) db.exec("ALTER TABLE academic_info ADD COLUMN appliesTo TEXT NOT NULL DEFAULT ''");
if (!academicInfoColumns.has('sourceTitle')) db.exec("ALTER TABLE academic_info ADD COLUMN sourceTitle TEXT NOT NULL DEFAULT ''");
if (!academicInfoColumns.has('sourceUrl')) db.exec("ALTER TABLE academic_info ADD COLUMN sourceUrl TEXT NOT NULL DEFAULT ''");
if (!academicInfoColumns.has('lastVerified')) db.exec("ALTER TABLE academic_info ADD COLUMN lastVerified TEXT NOT NULL DEFAULT ''");

// Scope offered subjects to a degree and semester where the source timetable provides one.
const subjectColumns = new Set(db.pragma('table_info(subjects)').map(column => column.name));
if (!subjectColumns.has('program')) db.exec('ALTER TABLE subjects ADD COLUMN program TEXT');
if (!subjectColumns.has('semester')) db.exec('ALTER TABLE subjects ADD COLUMN semester INTEGER');

// Add student institution details to databases created by earlier versions.
const userColumns = new Set(db.pragma('table_info(users)').map(column => column.name));
if (!userColumns.has('institution')) db.exec("ALTER TABLE users ADD COLUMN institution TEXT NOT NULL DEFAULT 'Air University Islamabad'");
if (!userColumns.has('department')) db.exec("ALTER TABLE users ADD COLUMN department TEXT NOT NULL DEFAULT 'Creative Technologies'");
if (!userColumns.has('section')) db.exec('ALTER TABLE users ADD COLUMN section TEXT');
if (!userColumns.has('shift')) db.exec("ALTER TABLE users ADD COLUMN shift TEXT NOT NULL DEFAULT 'I'");
db.prepare("UPDATE users SET section='A' WHERE role='student' AND (section IS NULL OR section='')").run();
db.prepare("UPDATE users SET shift='I' WHERE role='student' AND (shift IS NULL OR shift='')").run();
const sectionColumns = new Set(db.pragma('table_info(course_sections)').map(column => column.name));
if (!sectionColumns.has('shift')) db.exec("ALTER TABLE course_sections ADD COLUMN shift TEXT NOT NULL DEFAULT 'I'");
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_email_normalized_unique ON users(lower(trim(email)));
  CREATE UNIQUE INDEX IF NOT EXISTS users_student_id_normalized_unique
  ON users(lower(trim(studentId))) WHERE role='student' AND studentId IS NOT NULL AND trim(studentId)<>'';`);
function seed() {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return;
  const tx = db.transaction(() => {
    const addUser = db.prepare(`INSERT INTO users (name,email,passwordHash,role,studentId,program,semester,adminId) VALUES (?,?,?,?,?,?,?,?)`);
    addUser.run('Abo Bakr Awan', 'student@au.edu.pk', bcrypt.hashSync('student123', 10), 'student', '242233', 'BS Software Engineering', 5, null);
    addUser.run('Timetable Admin', 'admin@au.edu.pk', bcrypt.hashSync('admin123', 10), 'admin', null, null, null, 'ADM-001');

    const T = db.prepare('INSERT INTO teachers (name,department,email) VALUES (?,?,?)');
    const teachers = [
      ['Dr. Ahmed Raza', 'Software Engineering', 'ahmed.raza@au.edu.pk'],
      ['Ms. Sana Iqbal', 'Computer Science', 'sana.iqbal@au.edu.pk'],
      ['Dr. Bilal Khan', 'Computer Science', 'bilal.khan@au.edu.pk'],
      ['Mr. Usman Tariq', 'Mathematics', 'usman.tariq@au.edu.pk'],
      ['Dr. Hina Farooq', 'Computer Networks', 'hina.farooq@au.edu.pk'],
      ['Ms. Ayesha Malik', 'Humanities', 'ayesha.malik@au.edu.pk'],
    ].map(t => T.run(...t).lastInsertRowid);

    const R = db.prepare('INSERT INTO classrooms (roomNumber,department) VALUES (?,?)');
    const rooms = {};
    [['304', 'Main Block'], ['404', 'Main Block'], ['201', 'Main Block'], ['305', 'Main Block'], ['410', 'Main Block'], ['112', 'Computer Lab Block']]
      .forEach(([n, d]) => { rooms[n] = R.run(n, d).lastInsertRowid; });

    const S = db.prepare('INSERT INTO subjects (code,name,creditHours,program,semester) VALUES (?,?,?,?,?)');
    const SEC = db.prepare('INSERT INTO course_sections (subjectId,teacherId,sectionLabel) VALUES (?,?,?)');
    const SLOT = db.prepare('INSERT INTO timetable_slots (sectionId,roomId,day,startTime,endTime) VALUES (?,?,?,?,?)');

    // [code, name, credits, teacherIdx, [ [label, [ [day,start,end,room], ... ] ], ... ]]
    const data = [
      ['SE-301', 'Software Construction and Development', 3, 0, [
        ['A', [['Mon', '09:00', '10:30', '304'], ['Wed', '09:00', '10:30', '304']]],
        ['B', [['Tue', '11:00', '12:30', '404'], ['Thu', '11:00', '12:30', '404']]]]],
      ['CS-302', 'Operating Systems', 3, 1, [
        ['A', [['Mon', '10:00', '11:30', '201'], ['Wed', '10:00', '11:30', '201']]],
        ['B', [['Tue', '09:00', '10:30', '305'], ['Thu', '09:00', '10:30', '305']]]]],
      ['CS-303', 'Database Systems', 3, 2, [
        ['A', [['Mon', '12:00', '13:30', '112'], ['Wed', '12:00', '13:30', '112']]],
        ['B', [['Tue', '11:30', '13:00', '410'], ['Thu', '11:30', '13:00', '410']]]]],
      ['MT-304', 'Linear Algebra', 3, 3, [
        ['A', [['Tue', '14:00', '15:30', '304'], ['Thu', '14:00', '15:30', '304']]],
        ['B', [['Mon', '14:00', '15:30', '404'], ['Wed', '14:00', '15:30', '404']]]]],
      ['CS-305', 'Computer Networks', 3, 4, [
        ['A', [['Mon', '09:30', '11:00', '410'], ['Wed', '09:30', '11:00', '410']]],
        ['B', [['Fri', '09:00', '12:00', '305']]]]],
      ['HU-306', 'Technical Writing', 2, 5, [
        ['A', [['Fri', '13:00', '15:00', '201']]],
        ['B', [['Fri', '10:00', '12:00', '201']]]]],
    ];
    data.forEach(([code, name, cr, ti, secs]) => {
      const sid = S.run(code, name, cr, 'BS Software Engineering', 5).lastInsertRowid;
      secs.forEach(([label, slots]) => {
        const secId = SEC.run(sid, teachers[ti], label).lastInsertRowid;
        slots.forEach(([d, s, e, r]) => SLOT.run(secId, rooms[r], d, s, e));
      });
    });

  });
  tx();
}
seed();
db.prepare("UPDATE users SET section='A' WHERE role='student' AND (section IS NULL OR section='')").run();
db.prepare("UPDATE users SET shift='I' WHERE role='student' AND (shift IS NULL OR shift='')").run();

// Sample course path (replace through Data Import with the real one)
function seedCoursePath() {
  if (db.prepare('SELECT COUNT(*) c FROM course_path').get().c > 0) return;
  const P = 'BS Software Engineering';
  const sem = {
    1: [['CS-101','Programming Fundamentals',3],['MT-101','Calculus',3],['HU-101','English Composition',3],['PH-101','Applied Physics',3],['IS-101','Islamic Studies',2]],
    2: [['CS-102','Object Oriented Programming',3,'CS-101'],['MT-102','Discrete Mathematics',3],['HU-102','Communication Skills',3],['EE-102','Digital Logic Design',3]],
    3: [['CS-201','Data Structures',3,'CS-102'],['MT-201','Probability and Statistics',3],['SE-201','Software Engineering',3],['CS-203','Computer Organization',3]],
    4: [['CS-202','Algorithms',3,'CS-201'],['CS-204','Theory of Automata',3,'MT-102'],['SE-202','Software Requirements',3,'SE-201'],['HU-201','Pakistan Studies',2]],
    5: [['SE-301','Software Construction and Development',3,'CS-102'],['CS-302','Operating Systems',3,'CS-201'],['CS-303','Database Systems',3,'CS-201'],['MT-304','Linear Algebra',3],['CS-305','Computer Networks',3],['HU-306','Technical Writing',2]],
    6: [['SE-302','Software Design and Architecture',3,'SE-301'],['SE-303','Software Testing',3,'SE-301'],['CS-306','Web Engineering',3,'CS-303'],['CS-307','Artificial Intelligence',3,'CS-202']],
    7: [['SE-401','Project Management',3],['SE-402','Final Year Project I',3],['CS-401','Information Security',3,'CS-305'],['SE-403','Elective I',3]],
    8: [['SE-404','Final Year Project II',3,'SE-402'],['SE-405','Elective II',3],['HU-401','Entrepreneurship',2]],
  };
  const ins = db.prepare('INSERT INTO course_path (program,semester,code,name,creditHours,prerequisite) VALUES (?,?,?,?,?,?)');
  db.transaction(() => Object.entries(sem).forEach(([n, list]) => list.forEach(([c, nm, cr, pre]) => ins.run(P, Number(n), c, nm, cr, pre || null))))();
}
seedCoursePath();
db.exec(`UPDATE subjects SET program = (SELECT cp.program FROM course_path cp WHERE cp.code = subjects.code ORDER BY cp.semester LIMIT 1),
  semester = (SELECT cp.semester FROM course_path cp WHERE cp.code = subjects.code ORDER BY cp.semester LIMIT 1)
  WHERE (program IS NULL OR semester IS NULL) AND EXISTS (SELECT 1 FROM course_path cp WHERE cp.code = subjects.code)`);

function seedOfficialSchedules() {
  db.exec('CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY)');
  const version = 'fall26-classwise-v3';
  if (db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(version)) return;
  const rows = require('./timetable-data');
  const degree = { SE: 'BS Software Engineering', AI: 'BS Artificial Intelligence', DS: 'BS Data Science' };
  const roomId = room => {
    if (!room) return null;
    let row = db.prepare('SELECT roomId FROM classrooms WHERE roomNumber=?').get(room);
    if (!row) row = { roomId: db.prepare('INSERT INTO classrooms (roomNumber) VALUES (?)').run(room).lastInsertRowid };
    return Number(row.roomId);
  };
  db.transaction(() => {
    db.prepare("DELETE FROM subjects WHERE code LIKE 'PDF-%'").run();
    // Remove the original assignment's placeholder schedule before loading the official classwise timetable.
    db.prepare("DELETE FROM subjects WHERE code IN ('SE-301','CS-302','CS-303','MT-304','CS-305','HU-306')").run();
    const addSubject = db.prepare('INSERT INTO subjects (code,name,creditHours,program,semester) VALUES (?,?,?,?,?)');
    const addSection = db.prepare('INSERT INTO course_sections (subjectId,teacherId,sectionLabel,shift) VALUES (?,?,?,?)');
    const addSlot = db.prepare('INSERT INTO timetable_slots (sectionId,roomId,day,startTime,endTime) VALUES (?,?,?,?,?)');
    const subjects = new Map(), teachers = new Map(), sections = new Map();
    for (const [programCode, semester, label, shift, dayIndex, startHour, endHour, name, teacherName, room] of rows) {
      const program = degree[programCode];
      const slug = name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
      const code = `PDF-${programCode}-${semester}-${slug}`;
      const subjectKey = `${programCode}|${semester}|${slug}`;
      let subjectId = subjects.get(subjectKey);
      if (!subjectId) {
        subjectId = Number(addSubject.run(code, name, 0, program, semester).lastInsertRowid);
        subjects.set(subjectKey, subjectId);
      }
      const teacherKey = teacherName.toLowerCase();
      let teacherId = teachers.get(teacherKey);
      if (!teacherId) {
        const existing = db.prepare('SELECT teacherId FROM teachers WHERE lower(name)=lower(?) LIMIT 1').get(teacherName);
        teacherId = existing ? Number(existing.teacherId) : Number(db.prepare('INSERT INTO teachers (name,department) VALUES (?,?)').run(teacherName, null).lastInsertRowid);
        teachers.set(teacherKey, teacherId);
      }
      const sectionKey = `${subjectId}|${label}|${shift}`;
      let sectionId = sections.get(sectionKey);
      if (!sectionId) {
        sectionId = Number(addSection.run(subjectId, teacherId, label, shift).lastInsertRowid);
        sections.set(sectionKey, sectionId);
      }
      addSlot.run(sectionId, roomId(room), ['Mon','Tue','Wed','Thu','Fri'][dayIndex], `${String(startHour).padStart(2,'0')}:00`, `${String(endHour).padStart(2,'0')}:00`);
    }
    for (let n = 401; n <= 407; n++) db.prepare('INSERT OR IGNORE INTO classrooms (roomNumber,department) VALUES (?,?)').run(String(n), 'Creative Technologies');
    db.prepare(`UPDATE teachers SET department=NULL WHERE department='Creative Technologies' AND teacherId IN (
      SELECT DISTINCT cs.teacherId FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId WHERE s.code LIKE 'PDF-%')`).run();
    db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(version);
  })();
}
seedOfficialSchedules();

function seedOfficialAcademicInfo() {
  const version = 'official-academic-info-2025-v1';
  const verifiedAt = '2026-12-05';
  const policies = [
    {
      title: 'Academic calendar and regular-semester duration',
      content: "Semester dates: Check AU's current calendar for registration, classes, exams and results.\nRegular semesters: Fall and Spring have 16 teaching weeks, followed by 1-2 weeks for exams and results.\nScope: The calendar also lists MBBS events, which do not apply to other undergraduate programmes.",
      appliesTo: 'Islamabad Main Campus undergraduate programmes other than MBBS; check the current calendar for programme-specific dates.',
      sourceTitle: 'Air University Academic Calendar 2026-27',
      sourceUrl: 'https://www.au.edu.pk/pdf/academic_calendar_2026_27_Updated.pdf',
    },
    {
      title: 'Course registration, prerequisites, credit hours and course load',
      content: 'Prerequisites: Follow the approved roadmap for your programme and intake.\nTypical course load: 15-18 credit hours per regular semester.\nMaximum load: Up to 21 credits only when the programme requires it; a standard single-major degree is 120-144 credits total.',
      appliesTo: 'Islamabad Main Campus undergraduate/equivalent programmes; prerequisites, course credits and some degree ranges vary by programme and intake.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Adding, dropping and withdrawing courses; summer semester',
      content: 'Adding courses: Eligible students from semester 3 onward may add courses within the first 10 calendar days.\nDropping courses: Up to 2 courses, with Class Advisor recommendation and Chair Department approval.\nSummer: Undergraduate summer courses are for repeating previously taken subjects, not new subjects.\nDeadlines: Check the current calendar and your department for dates and approvals.',
      appliesTo: 'Islamabad Main Campus undergraduate/equivalent programmes; semester dates and approval depend on the programme and current academic calendar.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Attendance, examinations and grading',
      content: 'Attendance: At least 75% in each subject and Advisory Class is required to sit the final exam.\nMSE: Missing the Mid-Semester Exam means zero marks for it.\nESE: The End-Semester Exam is mandatory; missing it results in an XF grade.\nExam details: Check your course instructions for duration and grading.',
      appliesTo: 'Islamabad Main Campus undergraduate/equivalent programmes; examination mode and programme-specific grading provisions may vary.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Course repetition, academic standing and degree completion',
      content: "Minimum degree CGPA: 2.00/4.00 for undergraduate programmes.\nFailed courses: Repeat F or XF courses before graduation; only the highest attempt counts toward CGPA.\nDegree duration: A standard Bachelor's degree is normally 4 years, with a 6-year maximum.\nStanding rules: Warning and probation thresholds vary by programme and intake.",
      appliesTo: 'Islamabad Main Campus undergraduate/equivalent programmes; standing thresholds and degree roadmaps vary by programme and intake.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Academic advising and student support',
      content: 'Course advice: Ask your Class Advisor about prerequisites and course choices.\nApprovals: Course drops require the advisor recommendation and Chair Department approval.\nReminder: AU Path Pilot helps with planning; it does not approve academic changes.',
      appliesTo: 'Islamabad Main Campus undergraduate/equivalent programmes; contact the relevant Class Advisor or department.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Undergraduate scholarships and financial assistance',
      content: 'Need-based aid: Funding and eligibility depend on current availability and AU requirements.\nFresh entrants: Apply during Fall admission; submit requested documents within 15 days of semester start.\nMerit awards: Top-three undergraduate awards require at least 3.5 SGPA and a full regular-semester load; exclusions apply.\nCheck with the Islamabad Financial Aid Office for current awards and deadlines.',
      appliesTo: 'Air University undergraduate applicants/students; this page is university-wide, and campus-specific awards are excluded unless explicitly applicable to Islamabad.',
      sourceTitle: 'Air University Scholarships and Financial Aid',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Admission/Scholarship.aspx',
    },
  ];

  const insert = db.prepare(`INSERT INTO academic_info
    (title,category,content,lastUpdated,appliesTo,sourceTitle,sourceUrl,lastVerified)
    VALUES (?,?,?,?,?,?,?,?)`);
  if (!db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(version)) {
    db.transaction(() => {
      db.prepare(`DELETE FROM academic_info
        WHERE category IN ('academic','migration')
        AND instr(lower(content), 'sample text: replace with official policy.') > 0`).run();
      for (const policy of policies) {
        insert.run(policy.title, 'academic', policy.content, verifiedAt, policy.appliesTo,
          policy.sourceTitle, policy.sourceUrl, verifiedAt);
      }
      db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(version);
    })();
  }

  const revision = 'official-academic-info-2025-v2';
  if (!db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(revision)) {
    const degreeRequirementTitle = 'Course repetition, academic standing and degree completion';
    const scholarshipTitle = 'Undergraduate scholarships and financial assistance';
    const oldDegreeContent = 'A student must repeat each F or XF course before graduation, normally the next time it is offered. All attempts appear on the transcript, while only the highest grade is counted in CGPA. The regulation gives programme- and year-specific warning, probation and dismissal tables; there is no single dismissal cutoff that should be applied to every programme. The minimum CGPA for the undergraduate degree is 2.00/4.00. A standard Bachelor’s degree has a normal duration of four academic years and a maximum completion period of six years; the standard single-major credit-hour range is 120–144. Check the approved roadmap and the applicable standing table for the student’s programme and intake.';
    const oldScholarshipContent = 'Air University’s official scholarship page describes need-based grants and undergraduate merit scholarships. Fresh entrants may apply for financial grants during Fall admission; after admission confirmation, supporting documents are due to the Financial Aid Office within 15 days of semester commencement. Students admitted in Spring may apply in the next Fall. Need-based financial grants are limited by available funding; the page states that open-merit admission and good conduct are required, and continuation of the Air University need-based grant requires a CGPA of at least 2.0. Undergraduate merit awards require at least 3.5 SGPA, full-time enrolment with a full regular-semester load, and are not awarded in Summer or the graduating semester. The page lists a separate incentive grant for Multan; it is not included here as an Islamabad benefit. Confirm current funds, deadlines and eligibility with the Islamabad Financial Aid Office.';
    const updateCopy = db.prepare(`UPDATE academic_info SET content=?, lastUpdated=?
      WHERE title=? AND category='academic' AND sourceTitle=? AND sourceUrl=?
        AND lastUpdated=? AND lastVerified=? AND content=?`);
    db.transaction(() => {
      for (const [title, oldContent] of [
        [degreeRequirementTitle, oldDegreeContent],
        [scholarshipTitle, oldScholarshipContent],
      ]) {
        const current = policies.find(policy => policy.title === title);
        updateCopy.run(current.content, verifiedAt, title, current.sourceTitle, current.sourceUrl,
          verifiedAt, verifiedAt, oldContent);
      }
      db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(revision);
    })();
  }

  const cleanup = 'official-academic-info-2025-v3';
  const removeLegacySample = db.prepare(`DELETE FROM academic_info
    WHERE title=? AND category=? AND content=?
      AND appliesTo='' AND sourceTitle='' AND sourceUrl='' AND lastVerified=''`);
  if (!db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(cleanup)) {
    db.transaction(() => {
      for (const [title, category, content] of [
        ['Registering for courses', 'academic', 'Choose your subjects, check your timetable for clashes and fix them before registration ends.'],
        ['Adding and dropping subjects', 'academic', 'Subjects can be changed during the add/drop window announced by the department.'],
        ['Migrating from another university', 'migration', 'Students moving to Air University should contact the admissions office with their transcripts so that credit transfer can be reviewed.'],
      ]) {
        removeLegacySample.run(title, category, content);
      }
      db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(cleanup);
    })();
  }

  const migrationRevision = 'academic-info-concise-migration-2026-v2';
  if (db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(migrationRevision)) return;
  const conciseUpdates = [
    ['Academic calendar and regular-semester duration', 'https://www.au.edu.pk/pdf/academic_calendar_2026_27_Updated.pdf', 'Semester dates: Check AU\'s current calendar for registration, classes, exams and results.\nRegular semesters: Fall and Spring have 16 teaching weeks, followed by 1-2 weeks for exams and results.\nScope: The calendar also lists MBBS events, which do not apply to other undergraduate programmes.'],
    ['Course registration, prerequisites, credit hours and course load', 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf', 'Prerequisites: Follow the approved roadmap for your programme and intake.\nTypical course load: 15-18 credit hours per regular semester.\nMaximum load: Up to 21 credits only when the programme specifically requires it; the standard single-major degree total is 120-144 credits.'],
    ['Adding, dropping and withdrawing courses; summer semester', 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf', 'Adding courses: Eligible students from semester 3 onward may add courses within the first 10 calendar days.\nDropping courses: Up to 2 courses, with Class Advisor recommendation and Chair Department approval.\nSummer: Undergraduate summer courses are for repeating previously taken subjects, not new subjects.\nDeadlines: Check the current calendar and your department for dates and approvals.'],
    ['Attendance, examinations and grading', 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf', 'Attendance: At least 75% in each subject and Advisory Class is required to sit the final exam.\nMSE: Missing the Mid-Semester Exam means zero marks for it.\nESE: The End-Semester Exam is mandatory; missing it results in an XF grade.\nExam details: Check your course instructions for duration and grading.'],
    ['Course repetition, academic standing and degree completion', 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf', 'Minimum degree CGPA: 2.00/4.00 for undergraduate programmes.\nFailed courses: Repeat F or XF courses before graduation; only the highest attempt counts toward CGPA.\nDegree duration: A standard Bachelor\'s degree is normally 4 years, with a 6-year maximum.\nStanding rules: Warning and probation thresholds vary by programme and intake.'],
    ['Academic advising and student support', 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf', 'Course advice: Ask your Class Advisor about prerequisites and course choices.\nApprovals: Course drops require the advisor recommendation and Chair Department approval.\nReminder: AU Path Pilot helps with planning; it does not approve academic changes.'],
    ['Undergraduate scholarships and financial assistance', 'https://webdata.au.edu.pk/Pages/Admission/Scholarship.aspx', 'Need-based aid: Funding and eligibility depend on current availability and AU requirements.\nFresh entrants: Apply during Fall admission; submit requested documents within 15 days of semester start.\nMerit awards: Top-three undergraduate awards require at least 3.5 SGPA and a full regular-semester load; exclusions apply.\nCheck with the Islamabad Financial Aid Office for current awards and deadlines.'],
  ];
  const migrationPolicies = [
    {
      title: 'Migration eligibility and credit transfer',
      content: 'Eligibility: A minimum CGPA of 2.50 is required to be considered; AU admission and programme requirements also apply.\nTransferable courses: Courses below B- cannot be transferred.\nDegree completion: Complete at least 50% of required credit hours at AU.\nApproval: AU reviews course equivalence and confirms which credits may transfer.',
      appliesTo: 'Students applying to migrate from another institution to Air University; programme requirements and approval apply.',
      sourceTitle: 'Air University Academic Regulations 2025 (21 November 2025)',
      sourceUrl: 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf',
    },
    {
      title: 'Migration application window and semester intake',
      content: 'Fall applications: 5 July to 5 August.\nSpring applications: 30 November to 31 December.\nComputing and engineering: Spring intake targets semesters 2 and 4; Fall intake targets semesters 3 and 5.\nAvailability: Intake depends on programme seats. Check the AU Migration Portal for current dates and guidelines.',
      appliesTo: 'Applicants to Air University Islamabad; available semesters depend on programme and seats.',
      sourceTitle: 'AU Migration Portal - Air University Islamabad',
      sourceUrl: 'https://portals.au.edu.pk/aump',
    },
  ];
  const updateCopy = db.prepare(`UPDATE academic_info SET content=?, lastUpdated=?, lastVerified=?
    WHERE title=? AND sourceUrl=? AND category='academic' AND lastUpdated='2026-12-04'`);
  const refreshVerification = db.prepare(`UPDATE academic_info SET lastVerified=?
    WHERE title=? AND sourceUrl=? AND content=? AND category='academic' AND lastUpdated=?`);
  const insertMigration = db.prepare(`INSERT INTO academic_info
    (title,category,content,lastUpdated,appliesTo,sourceTitle,sourceUrl,lastVerified)
    VALUES (?,'migration',?,?,?,?,?,?)`);
  db.transaction(() => {
    for (const [title, sourceUrl, content] of conciseUpdates) {
      updateCopy.run(content, verifiedAt, verifiedAt, title, sourceUrl);
      refreshVerification.run(verifiedAt, title, sourceUrl, content, verifiedAt);
    }
    for (const policy of migrationPolicies) {
      const exists = db.prepare('SELECT 1 FROM academic_info WHERE title=? AND category=?').get(policy.title, 'migration');
      if (!exists) insertMigration.run(policy.title, policy.content, verifiedAt, policy.appliesTo,
        policy.sourceTitle, policy.sourceUrl, verifiedAt);
    }
    db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(migrationRevision);
  })();
}
seedOfficialAcademicInfo();

module.exports = db;


