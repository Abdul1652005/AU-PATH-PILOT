// Entity classes from the UML class diagram (Figure 1.1)
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

class Timetable {
  constructor({ timetableId, day, startTime, endTime, classroom = null }) {
    this.timetableId = timetableId; this.day = day;
    this.startTime = startTime; this.endTime = endTime; this.classroom = classroom;
  }
  overlapsWith(o) {
    return this.day === o.day && toMin(this.startTime) < toMin(o.endTime) && toMin(o.startTime) < toMin(this.endTime);
  }
  getClassroom() { return this.classroom; }
  getDuration() { return toMin(this.endTime) - toMin(this.startTime); }
  toJSON() {
    return { timetableId: this.timetableId, day: this.day, startTime: this.startTime, endTime: this.endTime,
             roomId: this.classroom?.roomId ?? null, roomNumber: this.classroom?.roomNumber ?? null };
  }
}

class CourseSection {
  constructor({ sectionId, sectionLabel, shift = 'I', subject, teacher, slots }) {
    this.sectionId = sectionId; this.sectionLabel = sectionLabel;
    this.shift = shift;
    this.subject = subject; this.teacher = teacher; this.slots = slots;
  }
  getTimetableSlots() { return this.slots; }
  getTeacher() { return this.teacher; }
  /** All pairs of slots that overlap between this section and another one. */
  findOverlaps(o) {
    const out = [];
    for (const a of this.slots) for (const b of o.slots) if (a.overlapsWith(b)) out.push({ day: a.day, slotA: a.toJSON(), slotB: b.toJSON() });
    return out;
  }
  overlapsWith(o) { return this.findOverlaps(o).length > 0; }
  get label() { return `${this.subject.code.startsWith('PDF-') ? this.subject.name : this.subject.code} (${this.sectionLabel})`; }
  toJSON() {
    return { sectionId: this.sectionId, sectionLabel: this.sectionLabel, shift: this.shift,
             subjectId: this.subject.subjectId, code: this.subject.code, subjectName: this.subject.name,
             creditHours: this.subject.creditHours, program: this.subject.program ?? null, semester: this.subject.semester ?? null,
             teacher: this.teacher ? { teacherId: this.teacher.teacherId, name: this.teacher.name } : null,
             slots: this.slots.map(s => s.toJSON()) };
  }
}

class ClashReport {
  constructor() {
    this.reportId = null; this.generatedAt = new Date().toISOString();
    this.status = 'Created';            // Created | ClashFree | ClashDetected | Resolved | Unresolvable
    this.selectedSections = []; this.conflictingSections = []; this.suggestedTimetable = null;
    this.clashes = []; this.alternatives = {}; this.blockedAlternatives = [];
  }
  addClash(a, b, overlaps) {
    this.clashes.push({ a, b, overlaps });
    for (const s of [a, b]) if (!this.conflictingSections.includes(s)) this.conflictingSections.push(s);
  }
  hasClash() { return this.clashes.length > 0; }
  getClashes() {
    return this.clashes.map(c => `${c.a.label} clashes with ${c.b.label} on ${[...new Set(c.overlaps.map(o => o.day))].join(', ')}`);
  }
  getSuggestedTimetable() { return this.suggestedTimetable; }
  toJSON() {
    return {
      reportId: this.reportId, generatedAt: this.generatedAt, status: this.status,
      selected: this.selectedSections.map(s => s.toJSON()),
      clashes: this.clashes.map(c => ({ a: c.a.sectionId, b: c.b.sectionId, overlaps: c.overlaps,
        text: `${c.a.label} clashes with ${c.b.label}` })),
      alternatives: Object.fromEntries(Object.entries(this.alternatives).map(([id, list]) => [id, list.map(s => s.toJSON())])),
      blockedAlternatives: this.blockedAlternatives,
      suggestedTimetable: this.suggestedTimetable ? this.suggestedTimetable.map(s => s.toJSON()) : null,
    };
  }
}

module.exports = { Timetable, CourseSection, ClashReport, toMin };
