const { db, loadSections } = require('../db/repository');
const { ClashReport } = require('../models/entities');
const clashDetector = require('./ClashDetector');
const sectionSuggester = require('./SectionSuggester');

const CT_PROGRAMS = new Set(['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence']);

const isProfileCourse = (section, user) =>
  section.subject.program === user.program &&
  Number(section.subject.semester) === Number(user.semester) && section.shift === user.shift;

function packCourse(sections) {
  const first = sections[0];
  return {
    subjectId: first.subject.subjectId,
    code: first.subject.code,
    name: first.subject.name,
    creditHours: first.subject.creditHours,
    program: first.subject.program,
    semester: first.subject.semester,
    sections: sections.map(section => section.toJSON()),
  };
}

function groupCourses(sections) {
  const grouped = new Map();
  sections.forEach(section => {
    const id = section.subject.subjectId;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(section);
  });
  return [...grouped.values()].map(packCourse)
    .sort((a, b) => a.name.localeCompare(b.name) || String(a.program || '').localeCompare(String(b.program || '')) || Number(a.semester || 0) - Number(b.semester || 0));
}

function creditTotal(sections) {
  let total = 0;
  for (const section of sections) {
    const credits = section.subject.creditHours;
    if (credits === null || credits === undefined || !Number.isFinite(Number(credits))) return null;
    total += Number(credits);
  }
  return total;
}

class TimetableController {
  getAvailableSections(program, semester, shift) {
    return db.prepare(`SELECT DISTINCT cs.sectionLabel FROM course_sections cs JOIN subjects s ON s.subjectId=cs.subjectId
      JOIN timetable_slots ts ON ts.sectionId=cs.sectionId
      WHERE s.program=? AND s.semester=? AND cs.shift=? ORDER BY cs.sectionLabel`).all(program, Number(semester), shift).map(r => r.sectionLabel);
  }

  getSubjects(user) {
    const sections = loadSections().filter(section => isProfileCourse(section, user) && section.slots.length);
    return groupCourses(sections);
  }

  getAdditionalCourses(user) {
    const profileIds = new Set(this.getSubjects(user).map(course => course.subjectId));
    const sections = loadSections().filter(section =>
      section.slots.length &&
      CT_PROGRAMS.has(section.subject.program) &&
      section.shift === user.shift &&
      !profileIds.has(section.subject.subjectId) &&
      !/^advisory$/i.test(section.subject.name));
    return groupCourses(sections);
  }

  checkClashes(user, subjectIds, sectionChoices = {}, { persist = true } = {}) {
    const ids = [...new Set((subjectIds || []).map(Number))];
    if (ids.length === 0) throw Object.assign(new Error('Select at least one subject.'), { status: 400 });
    if (persist) return this.acceptSuggestion(user, ids, sectionChoices);

    const profileIds = new Set(this.getSubjects(user).map(course => course.subjectId));
    const eligible = loadSections().filter(section => section.slots.length && CT_PROGRAMS.has(section.subject.program) && section.shift === user.shift);
    const extraIds = new Set(eligible
      .filter(section => !profileIds.has(section.subject.subjectId) && !/^advisory$/i.test(section.subject.name))
      .map(section => section.subject.subjectId));
    const optionsBySubject = new Map();
    const selected = [];

    for (const id of ids) {
      if (!profileIds.has(id) && !extraIds.has(id)) {
        throw Object.assign(new Error(`Course ${id} is not available in your shift.`), { status: 404 });
      }
      const options = eligible.filter(section => section.subject.subjectId === id &&
        (!profileIds.has(id) || isProfileCourse(section, user)));
      if (!options.length) throw Object.assign(new Error(`Course ${id} has no available timetable section.`), { status: 404 });
      optionsBySubject.set(id, options);
      const wanted = Number(sectionChoices[id]);
      const chosen = wanted
        ? options.find(section => section.sectionId === wanted)
        : options.find(section => section.sectionLabel === user.section) || options[0];
      if (!chosen) throw Object.assign(new Error(`Choose an available timetable section for course ${id}.`), { status: 400 });
      selected.push(chosen);
    }

    const extras = selected.filter(section => !profileIds.has(section.subject.subjectId));
    const total = creditTotal(selected);
    if (extras.length) {
      const extraCredits = creditTotal(extras);
      if (extraCredits === null || extras.some(section => Number(section.subject.creditHours) <= 0)) {
        throw Object.assign(new Error('Official credit hours are required for every additional course.'), { status: 400 });
      }
      if (extraCredits > 3) {
        throw Object.assign(new Error('Additional courses may add no more than 3 credit hours.'), { status: 400 });
      }
      if (total === null) {
        throw Object.assign(new Error('Official credit hours are needed for your selected degree courses to enforce the 22 credit-hour limit.'), { status: 400 });
      }
      if (total > 22) {
        throw Object.assign(new Error('Your selected courses exceed the 22 credit-hour limit.'), { status: 400 });
      }
    } else if (total !== null && total > 22) {
      throw Object.assign(new Error('Your selected courses exceed the 22 credit-hour limit.'), { status: 400 });
    }

    const report = new ClashReport();
    report.selectedSections = selected;
    clashDetector.detectClashes(selected).forEach(conflict => report.addClash(conflict.a, conflict.b, conflict.overlaps));

    if (!report.hasClash()) {
      report.status = 'ClashFree';
      report.suggestedTimetable = selected;
    } else {
      report.status = 'ClashDetected';
      report.conflictingSections.forEach(section => {
        report.alternatives[section.sectionId] = profileIds.has(Number(section.subject.subjectId))
          ? []
          : sectionSuggester.findAlternatives(
            section, selected, optionsBySubject.get(section.subject.subjectId) || [], user.section || 'A');
      });
      const validOptions = [...new Map([...optionsBySubject.values()].flat()
        .map(section => [section.sectionId, section])).values()];
      const changeableSubjectIds = [...new Set(report.conflictingSections
        .map(section => Number(section.subject.subjectId))
        .filter(subjectId => !profileIds.has(subjectId)))];
      report.blockedAlternatives = sectionSuggester.findBlockedAlternatives(
        ids, validOptions, selected, changeableSubjectIds);
      const suggestion = sectionSuggester.generateMinimalChange(
        ids, validOptions, selected, user.section || 'A', null, changeableSubjectIds);
      report.suggestedTimetable = suggestion;
      report.status = suggestion ? 'Resolved' : 'Unresolvable';
    }

    return report.toJSON();
  }

  getSelection(userId) {
    return db.prepare('SELECT subjectId, sectionId FROM student_subjects WHERE userId = ?').all(userId);
  }

  getStudentTimetable(userId) {
    const saved = this.getSelection(userId);
    if (!saved.length) return [];
    const sectionIds = new Set(saved.map(row => Number(row.sectionId)).filter(Number.isSafeInteger));
    const subjectBySection = new Map(saved.map(row => [Number(row.sectionId), Number(row.subjectId)]));
    return loadSections().filter(section =>
      sectionIds.has(Number(section.sectionId)) &&
      subjectBySection.get(Number(section.sectionId)) === Number(section.subject.subjectId) &&
      section.slots.length).map(section => section.toJSON());
  }

  saveSelection(user, subjectIds, sectionChoices = {}) {
    return db.transaction(() => {
      const requested = [...new Set((subjectIds || []).map(Number).filter(Number.isSafeInteger))];
      const existingRows = this.getSelection(user.userId);
      const profileIds = new Set(this.getSubjects(user).map(course => Number(course.subjectId)));
      const existing = new Map(existingRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      const coreIds = [...existing.keys()].filter(id => profileIds.has(id));
      const ids = [...new Set([...coreIds, ...requested])];
      if (!ids.length) throw Object.assign(new Error('Select at least one subject.'), { status: 400 });
      const choices = Object.fromEntries(existingRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      Object.assign(choices, sectionChoices || {});
      const report = this.checkClashes(user, ids, choices, { persist: false });
      const selected = report.selected || [];
      const selectedById = new Map(selected.map(section => [Number(section.subjectId), section]));
      if (selectedById.size !== ids.length) {
        throw Object.assign(new Error('One or more selected sections could not be verified. Nothing was saved.'), { status: 409 });
      }

      const upsert = db.prepare(`INSERT INTO student_subjects (userId,subjectId,sectionId) VALUES (?,?,?)
        ON CONFLICT(userId,subjectId) DO UPDATE SET sectionId=excluded.sectionId`);
      selected.forEach(section => upsert.run(user.userId, section.subjectId, section.sectionId));
      const keep = new Set(ids);
      const remove = db.prepare('DELETE FROM student_subjects WHERE userId=? AND subjectId=?');
      [...existing.keys()].filter(id => !profileIds.has(id) && !keep.has(id)).forEach(id => remove.run(user.userId, id));

      const rows = this.getSelection(user.userId);
      const persisted = new Map(rows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      if (persisted.size !== ids.length || selected.some(section => persisted.get(Number(section.subjectId)) !== Number(section.sectionId))) {
        throw Object.assign(new Error('The database did not confirm the reviewed selection. Changes were rolled back.'), { status: 409 });
      }
      const verified = this.checkClashes(user, rows.map(row => Number(row.subjectId)),
        Object.fromEntries(rows.map(row => [Number(row.subjectId), Number(row.sectionId)])), { persist: false });
      verified.changedSubjectIds = selected.filter(section => existing.get(Number(section.subjectId)) !== Number(section.sectionId))
        .map(section => Number(section.subjectId));
      verified.removedSubjectIds = [...existing.keys()].filter(id => !profileIds.has(id) && !keep.has(id));
      return verified;
    })();
  }

  acceptSuggestion(user, subjectIds, sectionChoices = {}) {
    const accept = db.transaction(() => {
      const requested = [...new Set((subjectIds || []).map(Number).filter(Number.isSafeInteger))];
      const existingRows = this.getSelection(user.userId);
      const profileIds = new Set(this.getSubjects(user).map(course => Number(course.subjectId)));
      const existing = new Map(existingRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      // Core course rows are owned by the student's registered programme and are never
      // removed or changed by an additional-course selection save.
      const coreIds = [...existing.keys()].filter(id => profileIds.has(id));
      const requestedExtras = requested.filter(id => !profileIds.has(id));
      const completeIds = [...new Set([...coreIds, ...requestedExtras])];
      if (!completeIds.length) throw Object.assign(new Error('Select at least one subject.'), { status: 400 });
      const choices = Object.fromEntries(existingRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      Object.assign(choices, sectionChoices || {});

      // Revalidate the proposed rows together with every saved assignment before writing.
      const checked = this.checkClashes(user, completeIds, choices, { persist: false });
      if (checked.status !== 'ClashFree') {
        throw Object.assign(new Error('This timetable no longer passes the full clash check. No assignments were changed.'), { status: 409 });
      }
      const selectedBySubject = new Map(checked.selected.map(section => [Number(section.subjectId), section]));
      const eligible = loadSections().filter(section => section.slots.length &&
        CT_PROGRAMS.has(section.subject.program) && section.shift === user.shift);
      const alternatives = [...new Map(
        completeIds.flatMap(subjectId => eligible.filter(section =>
          Number(section.subject.subjectId) === Number(subjectId) &&
          (!profileIds.has(Number(subjectId)) || isProfileCourse(section, user)))
        ).map(section => [Number(section.sectionId), section])).values()];
      const baseline = completeIds.map(subjectId => {
        const savedSectionId = existing.get(Number(subjectId));
        const selectedSectionId = selectedBySubject.get(Number(subjectId))?.sectionId;
        const sectionId = savedSectionId === undefined ? Number(selectedSectionId) : savedSectionId;
        return alternatives.find(section => Number(section.subject.subjectId) === Number(subjectId) &&
          Number(section.sectionId) === sectionId);
      }).filter(Boolean);
      if (baseline.length !== completeIds.length) {
        throw Object.assign(new Error('A saved section is no longer available. No assignments were changed.'), { status: 409 });
      }
      const changeableSubjectIds = new Set(clashDetector.detectClashes(baseline)
        .flatMap(conflict => [conflict.a, conflict.b])
        .map(section => Number(section.subject.subjectId))
        .filter(subjectId => !profileIds.has(subjectId)));
      const minimum = sectionSuggester.generateMinimalChange(
        completeIds, alternatives, baseline, user.section || 'A', null, [...changeableSubjectIds]);
      if (!minimum || minimum.length !== completeIds.length) {
        throw Object.assign(new Error('A minimum-change timetable could not be verified. No assignments were changed.'), { status: 409 });
      }
      const baselineBySubject = new Map(baseline.map(section => [Number(section.subject.subjectId), Number(section.sectionId)]));
      const minimumChanges = minimum.filter(section => baselineBySubject.get(Number(section.subject.subjectId)) !== Number(section.sectionId));
      const proposedChanges = checked.selected.filter(section =>
        baselineBySubject.get(Number(section.subjectId)) !== Number(section.sectionId));
      const minimumNonPreferred = minimumChanges.filter(section => section.sectionLabel !== (user.section || 'A')).length;
      const proposedNonPreferred = proposedChanges.filter(section => section.sectionLabel !== (user.section || 'A')).length;
      const changedUnrelatedSubject = proposedChanges.some(section =>
        existing.has(Number(section.subjectId)) && !changeableSubjectIds.has(Number(section.subjectId)));
      if (changedUnrelatedSubject ||
          proposedChanges.length !== minimumChanges.length || proposedNonPreferred !== minimumNonPreferred) {
        throw Object.assign(new Error('This proposal changes more sections than necessary or ignores a valid section in your assigned section. No assignments were changed.'), { status: 409 });
      }
      const desiredIds = new Set(completeIds);
      const removedExtras = [...existing.keys()].filter(id => !profileIds.has(id) && !desiredIds.has(id));
      const changed = checked.selected.filter(section => existing.get(Number(section.subjectId)) !== Number(section.sectionId));
      if (!changed.length && !removedExtras.length) { checked.unchanged = true; return checked; }

      const upsert = db.prepare(`INSERT INTO student_subjects (userId,subjectId,sectionId) VALUES (?,?,?)
        ON CONFLICT(userId,subjectId) DO UPDATE SET sectionId=excluded.sectionId`);
      changed.forEach(section => upsert.run(user.userId, section.subjectId, section.sectionId));
      const remove = db.prepare('DELETE FROM student_subjects WHERE userId=? AND subjectId=?');
      removedExtras.forEach(id => remove.run(user.userId, id));

      // Re-read the stored schedule and verify again before reporting success.
      const savedRows = this.getSelection(user.userId);
      const savedChoices = Object.fromEntries(savedRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      const verified = this.checkClashes(user, savedRows.map(row => Number(row.subjectId)), savedChoices, { persist: false });
      if (verified.status !== 'ClashFree') {
        throw Object.assign(new Error('The saved timetable failed final clash verification. Changes were rolled back.'), { status: 409 });
      }
      const persisted = new Map(savedRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
      if (verified.selected.length !== savedRows.length ||
          verified.selected.some(section => persisted.get(Number(section.subjectId)) !== Number(section.sectionId))) {
        throw Object.assign(new Error('The saved timetable does not match the approved proposal. Changes were rolled back.'), { status: 409 });
      }
      verified.changedSubjectIds = [...changed.map(section => Number(section.subjectId)), ...removedExtras];
      verified.reportId = db.prepare('INSERT INTO clash_reports (userId,generatedAt,status,payload) VALUES (?,?,?,?)')
        .run(user.userId, verified.generatedAt, verified.status, JSON.stringify(verified)).lastInsertRowid;
      return verified;
    });
    return accept();
  }
}
module.exports = new TimetableController();
