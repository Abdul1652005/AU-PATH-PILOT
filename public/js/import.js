const TYPES = {
  rooms: { title: 'Room timetables', help: 'One row per class in a room.', cols: 'room,day,start,end,subject_code,subject_name,credit_hours,section,teacher', sample: '304,Mon,09:00,10:30,SE-301,Software Construction and Development,3,A,Dr. Ahmed Raza' },
  teachers: { title: 'Teacher schedules', help: 'One row per class a teacher takes.', cols: 'teacher,department,day,start,end,subject_code,subject_name,credit_hours,section,room', sample: 'Dr. Ahmed Raza,Software Engineering,Mon,09:00,10:30,SE-301,Software Construction and Development,3,A,304' },
  'course-path': { title: 'Course path', help: 'Replaces the existing path of each program in the file.', cols: 'program,semester,code,name,credit_hours,prerequisite', sample: 'BS Software Engineering,5,SE-301,Software Construction and Development,3,CS-102' },
};
let pending = null;

function setButtonBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
  if (busy) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}

// Small CSV reader so CSV files work without any library (Excel files use SheetJS)
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x.trim())) rows.push(row);
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

$('#uploads').innerHTML = Object.entries(TYPES).map(([k, t]) => `<div class="card import-card"><h2>${t.title}</h2><p class="muted">${t.help}</p>
  <div class="drop"><label>Choose a CSV or Excel file<input type="file" accept=".csv,.xlsx,.xls" data-type="${k}"></label></div>
  <p class="import-template"><button class="btn soft small" data-tpl="${k}">Download template</button></p></div>`).join('');

document.addEventListener('click', e => {
  const b = e.target.closest('[data-tpl]'); if (!b) return;
  const t = TYPES[b.dataset.tpl], url = URL.createObjectURL(new Blob([t.cols + '\n' + t.sample + '\n'], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `${b.dataset.tpl}-template.csv` }).click(); URL.revokeObjectURL(url);
});
document.addEventListener('change', async e => {
  const inp = e.target.closest('input[type=file]'); if (!inp || !inp.files[0]) return;
  const type = inp.dataset.type, file = inp.files[0], box = $('#preview'); box.hidden = false; box.innerHTML = '<p class="muted">Reading file...</p>'; pending = null;
  try {
    let rows;
    if (/\.csv$/i.test(file.name)) rows = parseCsv(await file.text());
    else {
      if (typeof XLSX === 'undefined') throw new Error('The Excel reader could not load (no internet?). Save the file as CSV and try again.');
      const wb = XLSX.read(await file.arrayBuffer()); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    }
    const r = await api(`/admin/import/${type}/preview`, { method: 'POST', body: { rows } });
    const head = Object.keys(rows[0] || {}), ok = r.errorCount === 0;
    box.innerHTML = `<h2>Import preview: ${TYPES[type].title}</h2><p class="muted">${esc(file.name)}, first 5 rows</p>
      <div class="tbl"><table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.slice(0, 5).map(x => `<tr>${head.map(h => `<td>${esc(x[h])}</td>`).join('')}</tr>`).join('')}</table></div>
      <div style="margin-top:12px">${ok ? `<div class="ok-msg">${r.total} rows ready.</div>` : `<div class="err"><b>${r.errorCount} problem${r.errorCount > 1 ? 's' : ''} found. Fix the file and upload it again.</b><br>${r.errors.slice(0, 20).map(x => `Row ${x.row}: ${esc(x.message)}`).join('<br>')}</div>`}</div>
      <div class="bar"><span></span><button class="btn" id="confirm" ${ok ? '' : 'disabled'}>Confirm import</button></div><div id="done"></div>`;
    if (ok) { pending = { type, rows }; $('#confirm').onclick = commit; }
  } catch (x) { box.innerHTML = `<div class="err" role="alert">${esc(x.message)}</div>`; }
});
async function commit() {
  const message = pending.type === 'course-path'
    ? `This replaces the existing course path for ${[...new Set(pending.rows.map(row => row.program || 'BS Software Engineering'))].join(', ')}. Continue?`
    : 'This import adds schedule rows and updates matching subject, section, day, and start-time entries. Other schedules are retained. Continue?';
  if (!window.confirm(message)) return;
  const button = $('#confirm');
  setButtonBusy(button, true);
  try {
    const c = await api(`/admin/import/${pending.type}/commit`, { method: 'POST', body: { rows: pending.rows } });
    const parts = [['subjectsAdded', 'subjects added'], ['sectionsAdded', 'sections added'], ['teachersAdded', 'teachers added'], ['roomsAdded', 'rooms added'], ['slotsAdded', 'time slots added'], ['slotsUpdated', 'time slots updated'], ['courseRows', 'course path rows saved']]
      .filter(([k]) => c[k]).map(([k, l]) => `${c[k]} ${l}`);
    $('#done').innerHTML = `<div class="ok-msg" role="status" style="margin-top:12px">Import finished: ${parts.join(', ') || 'nothing changed'}.</div>`; pending = null;
  } catch (x) { $('#done').innerHTML = `<div class="err" role="alert" style="margin-top:12px">${esc(x.message)}</div>`; $('#confirm').disabled = false; }
  finally {
    button.classList.remove('is-loading');
    button.removeAttribute('aria-busy');
  }
}
(async () => { await boot('admin'); })();
