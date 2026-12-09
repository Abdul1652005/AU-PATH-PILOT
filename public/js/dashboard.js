let user, subjects = [], additionalCourses = [], catalog = new Map(), picked = new Set(), choices = {}, savedSelection = {};
let recentlyAddedExtraId = null, recentlyAddedTimer = null, checkTimer = null, checkRevision = 0;
let conflictingSubjectIds = new Set();
let welcomeTimetable = null;
const MAX_EXTRA_CREDITS = 3;
const MAX_TOTAL_CREDITS = 22;

function sumCredits(ids) {
  let total = 0;
  for (const id of ids) {
    const course = catalog.get(Number(id));
    if (!course || course.creditHours === null || course.creditHours === undefined || !Number.isFinite(Number(course.creditHours))) return null;
    total += Number(course.creditHours);
  }
  return total;
}

function pickedExtraIds() {
  return [...picked].filter(id => additionalCourses.some(course => course.subjectId === Number(id)));
}

function selectionDiffersFromSaved(sections) {
  const proposed = new Map(sections.map(section => [Number(section.subjectId), Number(section.sectionId)]));
  const oldIds = Object.keys(savedSelection).map(Number);
  return proposed.size !== oldIds.length || [...proposed].some(([subjectId, sectionId]) => savedSelection[subjectId] !== sectionId);
}

function savedSections() {
  return Object.entries(savedSelection).map(([subjectId, sectionId]) => {
    const course = catalog.get(Number(subjectId));
    return course?.sections.find(section => Number(section.sectionId) === Number(sectionId));
  }).filter(Boolean);
}

function renderSavedTimetable(sections) {
  const root = $('#savedTimetable');
  root.innerHTML = sections.length
    ? timeline(sections, overlappingSlotIds(sections))
    : '<div class="empty">No timetable has been approved yet. Review your course selections to save one.</div>';
  bindPills(root, sections);
}

function overlappingSlotIds(sections) {
  const clashIds = new Set();
  const minute = value => { const [hour, minutes] = value.split(':').map(Number); return hour * 60 + minutes; };
  for (let i = 0; i < sections.length; i++) for (let j = i + 1; j < sections.length; j++) {
    for (const first of sections[i].slots || []) for (const second of sections[j].slots || []) {
      if (first.day !== second.day) continue;
      if (minute(first.startTime) < minute(second.endTime) && minute(second.startTime) < minute(first.endTime)) {
        clashIds.add(Number(first.timetableId));
        clashIds.add(Number(second.timetableId));
      }
    }
  }
  return clashIds;
}

async function reloadApprovedTimetable() {
  const [saved, sections] = await Promise.all([api('/selection'), api('/my-timetable')]);
  savedSelection = Object.fromEntries(saved.map(selection => [Number(selection.subjectId), Number(selection.sectionId)]));
  renderSavedTimetable(sections);
  welcomeTimetable = sections;
  renderWelcomeCard();
}

function courseCreditLabel(course) {
  return course.creditHours === null || course.creditHours === undefined
    ? 'Credit hours pending official list'
    : `${course.creditHours} ${Number(course.creditHours) === 1 ? 'credit hour' : 'credit hours'}`;
}

function isGeneratedPdfCode(course) {
  return /^PDF-/i.test(String(course.code || ''));
}

function setLimitNotice(message = '') {
  const notice = $('#courseLimitNotice');
  notice.textContent = message;
  notice.hidden = !message;
}

function additionalAddError(course) {
  if (!course.sections.some(section => section.shift === user.shift)) return 'This course is not available in your shift.';
  if (course.creditHours === null || course.creditHours === undefined || !Number.isFinite(Number(course.creditHours)))
    return 'Official credit hours are needed before adding this course.';
  const credits = Number(course.creditHours);
  if (credits <= 0) return 'This course needs a positive credit-hour value before it can be added.';
  const extraTotal = sumCredits(pickedExtraIds());
  if (extraTotal === null) return 'Official credit hours are needed for selected additional courses.';
  if (extraTotal + credits > MAX_EXTRA_CREDITS) return 'This would exceed the 3 additional credit-hour limit.';
  const total = sumCredits([...picked]);
  if (total === null) return 'Official credit hours are needed for your selected degree courses to check the 22-hour limit.';
  if (total + credits > MAX_TOTAL_CREDITS) return 'This would exceed the 22 credit-hour total limit.';
  return '';
}

function coreAddError(course) {
  if (course.creditHours === null || course.creditHours === undefined || !Number.isFinite(Number(course.creditHours))) return '';
  const total = sumCredits([...picked]);
  return total !== null && total + Number(course.creditHours) > MAX_TOTAL_CREDITS
    ? 'This would exceed the 22 credit-hour total limit.' : '';
}

function renderSubjects() {
  $('#subjects').innerHTML = subjects.length ? subjects.map((course, index) => {
    const on = picked.has(course.subjectId);
    const conflicting = conflictingSubjectIds.has(course.subjectId);
    const opts = course.sections.map(section => `<option value="${section.sectionId}" ${Number(choices[course.subjectId]) === section.sectionId ? 'selected' : ''}>Section ${esc(section.sectionLabel)}: ${esc(daySummary(section))}</option>`).join('');
    return `<article class="sc ${on ? 'is-selected' : ''} ${conflicting ? 'is-conflicting' : ''}" style="--c:${PALETTE[index % PALETTE.length]}">
      <div class="course-card-head"><label class="course-select-label"><input type="checkbox" data-subj="${course.subjectId}" ${on ? 'checked' : ''}><span class="course-copy"><span class="course-card-meta"><span>${esc(courseCreditLabel(course))}</span></span><b>${esc(course.name)}</b>${isGeneratedPdfCode(course) ? '' : `<small class="subject-code">${esc(course.code)}</small>`}</span></label>
        <span class="course-state ${conflicting ? 'is-conflicting' : ''}" aria-label="${conflicting ? 'Schedule conflict' : on ? 'Selected' : 'Not selected'}">${conflicting ? 'Clash' : on ? 'Selected' : 'Not selected'}</span></div>
      <label class="course-section-picker"><span class="course-section-label">Class section</span><select data-sec="${course.subjectId}" aria-label="Section for ${esc(course.name)}">${opts}</select></label>
    </article>`;
  }).join('') : '<div class="empty">No scheduled courses match your registered section.</div>';

  const credits = sumCredits([...picked]);
  const progress = $('#creditProgress');
  const progressValue = credits === null ? 0 : Math.min(credits, MAX_TOTAL_CREDITS);
  progress.style.setProperty('--credit-progress', `${progressValue / MAX_TOTAL_CREDITS * 100}%`);
  progress.setAttribute('aria-valuenow', String(progressValue));
  $('#creditProgressValue').textContent = credits === null ? '—' : String(credits);
  $('#credits').textContent = picked.size
    ? `${picked.size} classes selected · ${credits === null ? 'credit hours pending official list' : `${credits} of ${MAX_TOTAL_CREDITS} credit hours`}`
    : 'No classes selected';
  $('#check').disabled = picked.size === 0;
  renderAdditionalCourses();
}

function renderAdditionalFilters() {
  const programSelect = $('#additionalProgram'), semesterSelect = $('#additionalSemester');
  const programs = [...new Set(additionalCourses.map(course => course.program).filter(Boolean))].sort();
  const semesters = [...new Set(additionalCourses.map(course => Number(course.semester)).filter(Number.isFinite))].sort((a, b) => a - b);
  programSelect.innerHTML = '<option value="">All degrees</option>' + programs.map(program => `<option value="${esc(program)}">${esc(program)}</option>`).join('');
  semesterSelect.innerHTML = '<option value="">All semesters</option>' + semesters.map(semester => `<option value="${semester}">Semester ${semester}</option>`).join('');
}

function renderSelectedAdditionalCourses() {
  const selected = pickedExtraIds().map(id => catalog.get(Number(id))).filter(Boolean);
  const section = $('#selectedAdditionalSection');
  section.hidden = selected.length === 0;
  $('#selectedAdditionalCourses').innerHTML = selected.map(course => `<article class="selected-additional-course">
    <div class="selected-additional-copy"><b>${esc(course.name)}</b><small>${isGeneratedPdfCode(course) ? '' : `${esc(course.code)} · `}${esc(courseCreditLabel(course))}</small></div>
    <button type="button" class="btn soft" data-remove-extra="${course.subjectId}" aria-label="Remove ${esc(course.name)}">Remove</button>
  </article>`).join('');
}

function availableShiftLabel(course) {
  const shifts = [...new Set(course.sections.map(section => section.shift))];
  return shifts.map(shift => shift === 'II' ? 'Evening (Shift II)' : 'Morning (Shift I)').join(' / ') || 'No available shift';
}

function renderAdditionalCourses() {
  const query = $('#additionalSearch').value.trim().toLocaleLowerCase();
  const program = $('#additionalProgram').value;
  const semester = $('#additionalSemester').value;
  const filtered = additionalCourses.filter(course =>
    `${course.code} ${course.name} ${course.program} ${course.semester}`.toLocaleLowerCase().includes(query) &&
    (!program || course.program === program) &&
    (!semester || Number(course.semester) === Number(semester)));
  const extraIds = pickedExtraIds();
  const extraCredits = sumCredits(extraIds);
  const totalCredits = sumCredits([...picked]);
  const extraLimitMessage = extraCredits !== null && extraCredits >= MAX_EXTRA_CREDITS
    ? ' · Extra limit reached; remove an added course to make room.'
    : '';
  $('#additionalSummary').textContent =
    `${extraIds.length} added · ${extraCredits === null ? 'extra credits pending' : `${extraCredits}/${MAX_EXTRA_CREDITS} extra credits`} · ` +
    `${totalCredits === null ? 'total pending' : `${totalCredits}/${MAX_TOTAL_CREDITS} total credits`}${extraLimitMessage}`;
  $('#additionalResults').textContent = `${filtered.length} ${filtered.length === 1 ? 'course' : 'courses'} available`;
  renderSelectedAdditionalCourses();

  $('#additionalCourses').innerHTML = filtered.length ? filtered.map((course, index) => {
    const on = picked.has(Number(course.subjectId));
    const shiftAvailable = course.sections.some(section => section.shift === user.shift);
    const blocked = on ? '' : !shiftAvailable
      ? 'This course is not available in your shift.'
      : additionalAddError(course);
    const opts = course.sections.filter(section => section.shift === user.shift).map(section => {
      const selected = Number(choices[course.subjectId]) === section.sectionId;
      return `<option value="${section.sectionId}" ${selected ? 'selected' : ''}>Section ${esc(section.sectionLabel)} · ${esc(daySummary(section))}</option>`;
    }).join('');
    const justAdded = recentlyAddedExtraId === Number(course.subjectId);
    return `<article class="additional-course-option ${on ? 'is-selected' : ''} ${blocked ? 'course-blocked' : ''}" style="--c:${PALETTE[(index + 2) % PALETTE.length]}">
      <div class="additional-course-copy"><div class="additional-course-meta">${isGeneratedPdfCode(course) ? '' : `<span>${esc(course.code)}</span>`}<span>${esc(courseCreditLabel(course))}</span></div>
        <h3>${esc(course.name)}</h3><p>${esc(course.program || 'Degree not specified')} · Semester ${esc(course.semester)}</p>
        <span class="additional-shift">${esc(availableShiftLabel(course))} <small>· ${course.sections.length} ${course.sections.length === 1 ? 'section' : 'sections'} available</small></span></div>
      <div class="additional-course-actions">
        ${on ? `<label class="additional-section-picker">Available section<select data-extra-sec="${course.subjectId}" aria-label="Timetable section for ${esc(course.name)}">${opts}</select></label>` : ''}
        ${blocked ? `<small class="course-block-reason">${esc(blocked)}</small>` : ''}
        <button type="button" class="btn ${on ? 'soft is-added' : ''} additional-course-action${justAdded ? ' just-added' : ''}" data-extra-toggle="${course.subjectId}" aria-pressed="${on}" ${blocked ? 'disabled' : ''}>${on ? '<span class="success-check" aria-hidden="true">✓</span> Added' : 'Add course'}</button>
      </div>
    </article>`;
  }).join('') : `<div class="empty">${additionalCourses.length ? 'No courses match these filters.' : 'No additional CT course timetables are available for your shift.'}</div>`;
}

$('#subjects').addEventListener('change', event => {
  const target = event.target;
  if (target.dataset.subj) {
    const id = Number(target.dataset.subj), course = catalog.get(id);
    if (target.checked) {
      const error = coreAddError(course);
      if (error) { target.checked = false; setLimitNotice(error); return; }
      picked.add(id);
      if (!choices[id] && course.sections.length) choices[id] = course.sections[0].sectionId;
    } else {
      picked.delete(id);
      delete choices[id];
    }
    setLimitNotice();
    renderSubjects();
    refreshClashPreview();
  } else if (target.dataset.sec) {
    choices[Number(target.dataset.sec)] = Number(target.value);
    renderSubjects();
    refreshClashPreview();
  }
});

$('#additionalCourses').addEventListener('click', event => {
  const button = event.target.closest('[data-extra-toggle]');
  if (!button) return;
  const id = Number(button.dataset.extraToggle), course = catalog.get(id);
  if (picked.has(id)) {
    picked.delete(id);
    delete choices[id];
  } else {
    const error = additionalAddError(course);
    if (error) { setLimitNotice(error); return; }
    picked.add(id);
    if (!choices[id] && course.sections.length) choices[id] = course.sections[0].sectionId;
    recentlyAddedExtraId = id;
  }
  setLimitNotice();
  renderSubjects();
  refreshClashPreview();
  if (recentlyAddedExtraId === id) {
    window.clearTimeout(recentlyAddedTimer);
    recentlyAddedTimer = window.setTimeout(() => {
      document.querySelector(`[data-extra-toggle="${id}"]`)?.classList.remove('just-added');
      if (recentlyAddedExtraId === id) recentlyAddedExtraId = null;
    }, 420);
  }
});

$('#selectedAdditionalCourses').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-extra]');
  if (!button) return;
  const id = Number(button.dataset.removeExtra);
  if (!picked.has(id)) return;
  picked.delete(id);
  delete choices[id];
  setLimitNotice();
  renderSubjects();
  refreshClashPreview();
});

$('#additionalCourses').addEventListener('change', event => {
  const target = event.target;
  if (target.dataset.extraSec) {
    choices[Number(target.dataset.extraSec)] = Number(target.value);
    renderAdditionalCourses();
    refreshClashPreview();
  }
});

$('#additionalSearch').addEventListener('input', renderAdditionalCourses);
$('#additionalProgram').addEventListener('change', renderAdditionalCourses);
$('#additionalSemester').addEventListener('change', renderAdditionalCourses);
$('#toggleAdditional').addEventListener('click', event => {
  const button = event.currentTarget, content = $('#additionalCourseContent');
  const expanded = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!expanded));
  content.hidden = expanded;
  button.innerHTML = expanded
    ? 'Explore Additional Courses <span aria-hidden="true">⌄</span>'
    : 'Hide Additional Courses <span aria-hidden="true">⌃</span>';
});
$('#check').onclick = runCheck;

async function runCheck() {
  window.clearTimeout(checkTimer);
  const revision = ++checkRevision;
  const button = $('#check');
  button.disabled = true;
  button.classList.add('is-loading');
  button.setAttribute('aria-busy', 'true');
  button.textContent = 'Updating…';
  try {
    // Treat the database as the source of truth whenever the student explicitly
    // reviews the week; this also picks up approvals made in another tab/session.
    const [latestRows, latestTimetable] = await Promise.all([api('/selection'), api('/my-timetable')]);
    if (revision !== checkRevision) return;
    savedSelection = Object.fromEntries(latestRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
    renderSavedTimetable(latestTimetable);
    welcomeTimetable = latestTimetable;
    renderWelcomeCard();
    latestRows.forEach(row => {
      const id = Number(row.subjectId);
      if (subjects.some(course => Number(course.subjectId) === id)) {
        picked.add(id);
        choices[id] = Number(row.sectionId);
      }
    });
    renderSubjects();
    const report = await api('/save-timetable-selection', {
      method: 'POST',
      body: { subjectIds: [...picked], sectionChoices: { ...choices } },
    });
    if (revision !== checkRevision) return;
    const [confirmedRows, confirmedTimetable] = await Promise.all([api('/selection'), api('/my-timetable')]);
    if (revision !== checkRevision) return;
    savedSelection = Object.fromEntries(confirmedRows.map(row => [Number(row.subjectId), Number(row.sectionId)]));
    picked = new Set(confirmedRows.map(row => Number(row.subjectId)));
    choices = { ...savedSelection };
    renderSavedTimetable(confirmedTimetable);
    welcomeTimetable = confirmedTimetable;
    renderWelcomeCard();
    renderSubjects();
    renderReport(report);
    try { localStorage.setItem('au-path-pilot-timetable-updated', JSON.stringify({ userId: user.userId, updatedAt: Date.now() })); }
    catch (error) { console.error('Unable to notify other tabs about the reviewed timetable:', error); }
  } catch (error) {
    if (revision === checkRevision) $('#result').innerHTML = `<div class="err" role="alert">${esc(error.message)}</div>`;
  } finally {
    if (revision === checkRevision) {
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      button.disabled = picked.size === 0;
      button.textContent = 'Update timetable';
    }
  }
}

function refreshClashPreview() {
  window.clearTimeout(checkTimer);
  const revision = ++checkRevision;
  $('#check').classList.remove('is-loading');
  $('#check').removeAttribute('aria-busy');
  $('#check').disabled = picked.size === 0;
  conflictingSubjectIds = new Set();
  renderSubjects();
  if (!picked.size) {
    conflictingSubjectIds = new Set();
    $('#result').innerHTML = '<div class="empty">Select courses to review clash status.</div>';
    renderSubjects();
    return;
  }
  $('#result').innerHTML = '<div class="empty" role="status">Updating clash status…</div>';
  checkTimer = window.setTimeout(async () => {
    try {
      const report = await api('/preview-clashes', {
        method: 'POST', body: { subjectIds: [...picked], sectionChoices: { ...choices } },
      });
      if (revision === checkRevision) renderReport(report);
    } catch (error) {
      if (revision === checkRevision) $('#result').innerHTML = `<div class="err" role="alert">${esc(error.message)}</div>`;
    }
  }, 100);
}

function overlapWindow(overlap) {
  const start = Math.max(tmin(overlap.slotA.startTime), tmin(overlap.slotB.startTime));
  const end = Math.min(tmin(overlap.slotA.endTime), tmin(overlap.slotB.endTime));
  const format = minute => String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
  return `${overlap.day} ${format(start)} to ${format(end)}`;
}

function renderReport(report) {
  const count = report.clashes.length;
  const bySection = Object.fromEntries(report.selected.map(section => [section.sectionId, section]));
  conflictingSubjectIds = new Set(report.clashes.flatMap(conflict => [
    bySection[conflict.a]?.subjectId, bySection[conflict.b]?.subjectId,
  ]).filter(Number.isFinite));
  renderSubjects();
  const status = report.status === 'ClashFree'
    ? ['ok', 'No clashes', 'Every selected class fits in your saved timetable.']
    : ['bad', `${count} ${count === 1 ? 'clash' : 'clashes'} found`, report.status === 'Resolved'
      ? 'Your selected timetable is saved with clashes. Choose an alternative section below, then review again.'
      : 'Your selected timetable is saved with clashes. Try another listed section to resolve them.'];

  let html = `<div class="banner ${status[0]}" role="status"><h2>${status[1]}</h2><p>${status[2]}</p></div>`;
  if (count) {
    html += `<div class="grid2" style="margin-bottom:18px">
      <div class="card"><h2>Conflicting classes</h2>${report.clashes.map(conflict => {
        const first = bySection[conflict.a], second = bySection[conflict.b];
        return `<div class="item"><b>${esc(first?.code || '')} ${esc(first?.subjectName || '')} (Section ${esc(first?.sectionLabel || '')}) conflicts with ${esc(second?.code || '')} ${esc(second?.subjectName || '')} (Section ${esc(second?.sectionLabel || '')})</b><br><span class="muted">${[...new Set(conflict.overlaps.map(overlapWindow))].map(esc).join('; ')}</span></div>`;
      }).join('')}</div>
      <div class="card"><h2>Other sections you could take</h2>${Object.keys(report.alternatives).map(id => {
        const section = bySection[id], alternatives = report.alternatives[id];
        return `<div class="item"><b>${esc(section.code)} (Section ${esc(section.sectionLabel)})</b>` +
          (alternatives.length ? alternatives.map(alternative =>
            `<div class="alt-row"><span>Section ${esc(alternative.sectionLabel)}: ${esc(daySummary(alternative))}</span>
              <button class="btn soft small" data-use="${section.subjectId}:${alternative.sectionId}">Use this section</button></div>`).join('') :
            '<div class="muted">No other section fits without a clash.</div>') + '</div>';
      }).join('')}</div></div>`;
  }
  if (!count) html += '<p class="muted">Your reviewed timetable is clash-free and saved.</p>';

  const root = $('#result');
  root.innerHTML = html;
  root.querySelectorAll('[data-use]').forEach(button => {
    button.onclick = () => {
      const [subjectId, sectionId] = button.dataset.use.split(':');
      choices[subjectId] = Number(sectionId);
      runCheck();
    };
  });
}

function renderWelcomeCard() {
  if (!user) return;
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour >= 5 && hour < 12 ? ['Good morning', '\u{1F305}']
    : hour >= 12 && hour < 17 ? ['Good afternoon', '\u{2600}\uFE0F'] : ['Good evening', '\u{1F319}'];
  const name = String(user.name || '');
  $('#welcomeTitle').innerHTML = `${greeting[0]}, ${esc(name)} <span aria-hidden="true">${greeting[1]}</span>`;
  const dateText = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(now);
  $('#tag').innerHTML = `<span aria-hidden="true">&#x1F4C5;</span> ${esc(dateText)}`;

  const weekdayKeys = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let next = null;
  if (Array.isArray(welcomeTimetable)) {
    for (let offset = 0; offset < 7 && !next; offset++) {
      const date = new Date(now);
      date.setDate(now.getDate() + offset);
      const weekday = weekdayKeys[date.getDay()];
      const candidates = welcomeTimetable.flatMap(section => (section.slots || [])
        .filter(slot => slot.day === weekday)
        .map(slot => ({ section, slot }))
        .filter(({ slot }) => {
          const [startHour, startMinute] = slot.startTime.split(':').map(Number);
          return offset > 0 || startHour * 60 + startMinute > hour * 60 + now.getMinutes() + now.getSeconds() / 60;
        }))
        .sort((a, b) => a.slot.startTime.localeCompare(b.slot.startTime));
      if (candidates.length) next = { ...candidates[0], date, offset };
    }
  }

  if (welcomeTimetable === null) {
    $('#sub').innerHTML = '<span class="welcome-next-class"><span class="welcome-next-kicker"><span aria-hidden="true">&#x1F552;</span> Next class</span><span class="welcome-next-time">Loading saved timetable…</span></span>';
  } else if (!next) {
    $('#sub').innerHTML = '<span class="welcome-next-class"><span class="welcome-next-kicker"><span aria-hidden="true">&#x1F552;</span> Next class</span><span class="welcome-next-time">No upcoming classes in your saved timetable</span></span>';
  } else {
    const classTime = new Date(next.date);
    const [startHour, startMinute] = next.slot.startTime.split(':').map(Number);
    classTime.setHours(startHour, startMinute, 0, 0);
    const timeText = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(classTime);
    const dayText = next.offset === 0 ? 'Today' : new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(next.date);
    const sectionText = next.section.sectionLabel ? ` · Section ${esc(next.section.sectionLabel)}` : '';
    $('#sub').innerHTML = `<span class="welcome-next-class"><span class="welcome-next-kicker"><span aria-hidden="true">&#x1F552;</span> Next class</span><strong>${esc(next.section.subjectName || next.section.name || 'Class')}</strong><span class="welcome-next-time">${esc(dayText)} · ${esc(timeText)}${sectionText}</span></span>`;
  }
}

 (async () => {
  user = await boot('student');
  if (!user) return;
  window.addEventListener('storage', event => {
    if (event.key !== 'au-path-pilot-timetable-updated' || !event.newValue) return;
    try {
      if (JSON.parse(event.newValue).userId !== user.userId) return;
      reloadApprovedTimetable().catch(error => {
        $('#savedTimetable').innerHTML = `<div class="err" role="alert">${esc(error.message || 'The saved timetable could not be refreshed.')}</div>`;
      });
    } catch (error) {
      console.error('Unable to read the timetable update notification:', error);
    }
  });
  renderWelcomeCard();
  window.setInterval(renderWelcomeCard, 60_000);
  $('#overviewProgram').textContent = user.program;
  $('#overviewSemester').textContent = `Semester ${user.semester} · Section ${user.section}`;
  try {
    [subjects, additionalCourses] = await Promise.all([api('/subjects'), api('/additional-courses')]);
    catalog = new Map([...subjects, ...additionalCourses].map(course => [Number(course.subjectId), course]));
    renderAdditionalFilters();
    const [saved, savedTimetable] = await Promise.all([api('/selection'), api('/my-timetable')]);
    welcomeTimetable = savedTimetable;
    renderWelcomeCard();
    $('#overviewClasses').textContent = String(savedTimetable.length);
    renderSavedTimetable(savedTimetable);
    savedSelection = Object.fromEntries(saved.map(selection => [Number(selection.subjectId), Number(selection.sectionId)]));
    if (saved.length) {
      saved.forEach(selection => {
        const course = catalog.get(Number(selection.subjectId));
        if (!course) return;
        picked.add(Number(selection.subjectId));
        choices[selection.subjectId] = course.sections.some(section => section.sectionId === selection.sectionId)
          ? selection.sectionId : course.sections[0]?.sectionId;
      });
    } else {
      subjects.forEach(course => {
        picked.add(course.subjectId);
        if (course.sections.length) choices[course.subjectId] = course.sections[0].sectionId;
      });
    }
    renderSubjects();
    if (picked.size) runCheck();
  } catch (error) {
    $('#subjects').innerHTML = `<div class="err" role="alert">${esc(error.message)}</div>`;
    $('#additionalCourses').innerHTML = '<div class="empty">The CT course catalog could not be loaded.</div>';
    $('#additionalSummary').textContent = 'Course options are unavailable.';
  }
})();
