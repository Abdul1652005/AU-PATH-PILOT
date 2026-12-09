// Only job: find overlapping pairs among sections
class ClashDetector {
  detectClashes(sections) {
    const found = [];
    for (let i = 0; i < sections.length; i++)
      for (let j = i + 1; j < sections.length; j++) {
        const overlaps = sections[i].findOverlaps(sections[j]);
        if (overlaps.length) found.push({ a: sections[i], b: sections[j], overlaps });
      }
    return found;
  }
}
module.exports = new ClashDetector();
