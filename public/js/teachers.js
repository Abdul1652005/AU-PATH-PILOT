let teachers = [];

function teacherButton(t) {
  return `<button data-t="${t.teacherId}" aria-label="View ${esc(t.name)} timetable">
    <span class="teacher-item-copy"><b>${esc(t.name)}</b><small>${esc(t.department || 'Creative Technologies')}</small></span>
    ${t.teachesStudent ? '<span class="teacher-badge">Your teacher</span>' : ''}
  </button>`;
}

function renderTeacherList() {
  const query = $('#teacherSearch').value.trim().toLocaleLowerCase();
  const matches = teachers.filter(t => `${t.name} ${t.department || ''}`.toLocaleLowerCase().includes(query));
  const yours = matches.filter(t => t.teachesStudent);
  const others = matches.filter(t => !t.teachesStudent);
  const groups = [];
  if (yours.length) groups.push(`<section class="teacher-list-group"><h3>Your teachers</h3>${yours.map(teacherButton).join('')}</section>`);
  if (others.length) groups.push(`<section class="teacher-list-group"><h3>Other CT teachers</h3>${others.map(teacherButton).join('')}</section>`);
  $('#teacherList').innerHTML = groups.length ? groups.join('') :
    `<p class="empty teacher-list-empty">${teachers.length ? 'No teachers match that search.' : 'No teacher timetables are available yet.'}</p>`;
}

async function showTeacher(id) {
  document.querySelectorAll('#teacherList button').forEach(button =>
    button.setAttribute('aria-current', button.dataset.t === String(id)));
  $('#teacherDetail').innerHTML = '<div class="empty" role="status">Loading timetable...</div>';
  try {
    const teacher = await api('/teachers/' + id);
    const classCount = teacher.sections.reduce((count, section) => count + section.slots.length, 0);
    const schedule = classCount ? `
      <section class="teacher-schedule-section">
        <div class="teacher-schedule-heading"><div><h3>Weekly timeline</h3>
          <p class="muted">${classCount} scheduled classes across all degrees and sections.</p></div></div>
        <p class="teacher-scroll-hint">Scroll horizontally to see the full timetable.</p>
        <div class="teacher-timeline">${timeline(teacher.sections, new Set(), { roomy: true })}</div>
      </section>` : '<p class="muted">No classes are assigned to this teacher yet.</p>';
    $('#teacherDetail').innerHTML = `<article class="card teacher-profile">
      <div class="teacher-profile-heading"><div><h2>${esc(teacher.name)}</h2>
        <p class="muted">${esc(teacher.department || 'Creative Technologies')}${teacher.email ? ', ' + esc(teacher.email) : ''}</p></div>
        <span class="tag">${teacher.teachesStudent ? 'Teaches your section' : 'CT timetable'}</span></div>
      <p><b>Subjects:</b> ${teacher.subjects.map(subject => esc(subject.name)).join('; ') || 'None assigned yet.'}</p>
      ${schedule}</article>`;
    bindPills($('#teacherDetail'), teacher.sections);
  } catch (e) {
    $('#teacherDetail').innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`;
  }
}

(async () => {
  if (!(await boot('student'))) return;
  try {
    teachers = await api('/teachers');
    renderTeacherList();
    $('#teacherSearch').addEventListener('input', renderTeacherList);
    $('#teacherList').onclick = event => {
      const button = event.target.closest('[data-t]');
      if (button) showTeacher(button.dataset.t);
    };
    const firstTeacher = teachers.find(teacher => teacher.teachesStudent) || teachers[0];
    if (firstTeacher) showTeacher(firstTeacher.teacherId);
  } catch (e) {
    $('#teacherList').innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`;
  }
})();
