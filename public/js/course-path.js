(async () => {
  const user = await boot('student'); if (!user) return;
  try {
    const p = await api('/course-path');
    if (!p.semesters.length) { $('#body').innerHTML = '<div class="empty">No course path has been added for your program yet. The administrator can import it.</div>'; return; }
    const all = p.semesters.flatMap(s => s.subjects.map(x => ({ ...x, sem: s.semester })));
    const total = all.reduce((a, x) => a + x.creditHours, 0), done = all.filter(x => x.sem < p.currentSemester).reduce((a, x) => a + x.creditHours, 0);
    $('#sub').textContent = `${p.program}. You are in semester ${p.currentSemester}.`;
    $('#body').innerHTML = `<div class="card"><h2>Credit hours done: ${done} of ${total}</h2><div class="progress" role="progressbar" aria-valuenow="${done}" aria-valuemax="${total}"><i style="width:${total ? done / total * 100 : 0}%"></i></div>
      <p class="muted" style="margin:0">Finished semesters are shaded green, your current semester is outlined in blue.</p></div>
      <div class="semgrid">${p.semesters.map(s => `<section class="sem ${s.semester === p.currentSemester ? 'now' : ''}"><h3>Semester ${s.semester}${s.semester === p.currentSemester ? '<span class="badge">Current</span>' : ''}</h3>
        ${s.subjects.map(x => `<div class="tile ${s.semester < p.currentSemester ? 'done' : s.semester === p.currentSemester ? 'cur' : ''}"><b>${esc(x.code)}</b> ${esc(x.name)}
        <small>${x.creditHours} credit hours${x.prerequisite ? ', needs ' + esc(x.prerequisite) : ''}${x.offered ? ', offered this term' : ''}</small></div>`).join('')}</section>`).join('')}</div>`;
  } catch (e) { $('#body').innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`; }
})();
