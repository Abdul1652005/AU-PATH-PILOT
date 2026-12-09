// Finds other sections of a subject and builds a clash-free combination
class SectionSuggester {
  /** Explain which selected classes block each alternative to a changeable subject. */
  findBlockedAlternatives(subjectIds, allSections, currentSections, changeableSubjectIds) {
    const changeable = new Set(changeableSubjectIds.map(Number));
    const currentBySubject = new Map(currentSections.map(section => [Number(section.subject.subjectId), section]));
    const formatOverlap = overlap => {
      const start = overlap.slotA.startTime > overlap.slotB.startTime ? overlap.slotA.startTime : overlap.slotB.startTime;
      const end = overlap.slotA.endTime < overlap.slotB.endTime ? overlap.slotA.endTime : overlap.slotB.endTime;
      return { day: overlap.day, start, end };
    };
    const blocked = [];
    for (const id of subjectIds) {
      if (!changeable.has(Number(id))) continue;
      const current = currentBySubject.get(Number(id));
      if (!current) continue;
      for (const alternative of allSections.filter(section =>
        Number(section.subject.subjectId) === Number(id) && Number(section.sectionId) !== Number(current.sectionId))) {
        const conflicts = currentSections
          .filter(section => Number(section.subject.subjectId) !== Number(id))
          .flatMap(section => alternative.findOverlaps(section).map(formatOverlap).map(overlap => ({
            subjectId: Number(section.subject.subjectId),
            code: section.subject.code,
            subjectName: section.subject.name,
            sectionLabel: section.sectionLabel,
            overlap,
          })));
        if (conflicts.length) blocked.push({
          subjectId: Number(id),
          code: alternative.subject.code,
          subjectName: alternative.subject.name,
          fromSection: current.sectionLabel,
          toSection: alternative.sectionLabel,
          conflicts,
        });
      }
    }
    return blocked;
  }

  /** Find a clash-free schedule while changing the fewest assignments. */
  generateMinimalChange(subjectIds, allSections, currentSections, preferredSectionLabel = 'A', scoreSchedule = null, changeableSubjectIds = null) {
    const current = new Map(currentSections.map(section => [section.subject.subjectId, section.sectionId]));
    const changeable = changeableSubjectIds ? new Set(changeableSubjectIds.map(Number)) : null;
    const options = subjectIds.map(id => allSections.filter(section => section.subject.subjectId === id)
      .filter(section => !changeable || changeable.has(Number(id)) ||
        !current.has(Number(id)) || current.get(Number(id)) === section.sectionId)
      .sort((a, b) => {
        const aCurrent = a.sectionId === current.get(id), bCurrent = b.sectionId === current.get(id);
        if (aCurrent !== bCurrent) return Number(bCurrent) - Number(aCurrent);
        const aPreferred = a.sectionLabel === preferredSectionLabel, bPreferred = b.sectionLabel === preferredSectionLabel;
        return Number(bPreferred) - Number(aPreferred) || a.sectionId - b.sectionId;
      }));
    if (options.some(list => !list.length)) return null;
    let best = null, bestChanged = Infinity, bestNonPreferred = Infinity, bestPreference = Infinity;
    const chosen = [];
    const search = index => {
      if (index === options.length) {
        const changed = chosen.filter(section => current.get(section.subject.subjectId) !== section.sectionId).length;
        const nonPreferred = chosen.filter(section => current.get(section.subject.subjectId) !== section.sectionId && section.sectionLabel !== preferredSectionLabel).length;
        const preference = typeof scoreSchedule === 'function' ? scoreSchedule(chosen) : 0;
        if (changed < bestChanged ||
            (changed === bestChanged && nonPreferred < bestNonPreferred) ||
            (changed === bestChanged && nonPreferred === bestNonPreferred && preference < bestPreference)) {
          best = [...chosen];
          bestChanged = changed;
          bestNonPreferred = nonPreferred;
          bestPreference = preference;
        }
        return;
      }
      for (const section of options[index]) {
        const changedSoFar = chosen.filter(item => current.get(item.subject.subjectId) !== item.sectionId).length;
        if (changedSoFar > bestChanged) continue;
        if (chosen.some(existing => existing.overlapsWith(section))) continue;
        chosen.push(section); search(index + 1); chosen.pop();
      }
    };
    search(0);
    return best;
  }

  /** Other sections of the same subject that do not clash with the rest of the selection */
  findAlternatives(section, selected, allSections, preferredSectionLabel = 'A') {
    const others = selected.filter(s => s.subject.subjectId !== section.subject.subjectId);
    return allSections.filter(c => c.subject.subjectId === section.subject.subjectId
      && c.sectionId !== section.sectionId && !others.some(o => o.overlapsWith(c)))
      .sort((a, b) => Number(b.sectionLabel === preferredSectionLabel) - Number(a.sectionLabel === preferredSectionLabel) ||
        String(a.sectionLabel).localeCompare(String(b.sectionLabel)) || a.sectionId - b.sectionId);
  }

  /** Backtracking: one section per subject, no overlaps. Preferred sections are tried first. */
  generateClashFree(subjectIds, allSections, preferred = [], scoreSchedule = null) {
    const prefIds = new Set(preferred.map(s => s.sectionId));
    const options = subjectIds.map(id =>
      allSections.filter(s => s.subject.subjectId === id).sort((a, b) => prefIds.has(b.sectionId) - prefIds.has(a.sectionId)));
    if (options.some(o => o.length === 0)) return null;
    const chosen = [];
    if (typeof scoreSchedule === 'function') {
      let best = null, bestScore = Infinity, visited = 0;
      const maxVisited = 50000;
      const search = i => {
        if (i === options.length) {
          const candidate = [...chosen], score = scoreSchedule(candidate);
          if (score < bestScore) { best = candidate; bestScore = score; }
          return bestScore === 0;
        }
        for (const section of options[i]) {
          if (++visited > maxVisited) return false;
          if (chosen.some(existing => existing.overlapsWith(section))) continue;
          chosen.push(section);
          const done = search(i + 1);
          chosen.pop();
          if (done) return true;
        }
        return false;
      };
      search(0);
      return best;
    }
    const solve = i => {
      if (i === options.length) return true;
      for (const c of options[i]) {
        if (chosen.some(x => x.overlapsWith(c))) continue;
        chosen.push(c);
        if (solve(i + 1)) return true;
        chosen.pop();
      }
      return false;
    };
    return solve(0) ? [...chosen] : null;
  }
}
module.exports = new SectionSuggester();
