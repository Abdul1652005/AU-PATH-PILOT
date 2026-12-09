const ENT = {
  subjects: { label: 'Subjects', fields: [['code', 'Code'], ['name', 'Name'], ['creditHours', 'Credit hours', 'number'], ['program', 'Degree', 'select', ['BS Software Engineering', 'BS Data Science', 'BS Artificial Intelligence']], ['semester', 'Semester', 'number']] },
  teachers: { label: 'Teachers', fields: [['name', 'Name'], ['department', 'Department'], ['email', 'Email', 'email']] },
  classrooms: { label: 'Classrooms', fields: [['roomNumber', 'Room number'], ['department', 'Building or department']] },
  'academic-info': { label: 'Academic info', fields: [
    ['title', 'Title'],
    ['category', 'Category', 'select', ['academic', 'migration']],
    ['appliesTo', 'Applies to', 'textarea'],
    ['content', 'Content', 'textarea'],
    ['sourceTitle', 'Source title'],
    ['sourceUrl', 'Official source URL', 'url'],
    ['lastVerified', 'Last verified', 'date'],
  ] },
};
const TABS = [['sections', 'Sections and schedules'], ['subjects', 'Subjects'], ['teachers', 'Teachers'], ['classrooms', 'Classrooms'], ['academic-info', 'Academic info']];
const idOf = { subjects: 'subjectId', teachers: 'teacherId', classrooms: 'roomId', 'academic-info': 'infoId' };
const PAGE_SIZE = 12;
let tab = 'sections';
const dlg = () => $('#dlg'), form = () => $('#dlgForm');
const msg = (t, ok) => `<div class="${ok ? 'ok-msg' : 'err'}" role="${ok ? 'status' : 'alert'}">${t}</div>`;

function setButtonBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
  if (busy) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}

function drawTabs() {
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join('');
  $('#tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; drawTabs(); show(); } };
}
const show = () => (tab === 'sections' ? showSections() : showEntity(tab)).catch(e => ($('#panel').innerHTML = msg(esc(e.message))));

/* ---------- simple tables: subjects, teachers, classrooms, academic info ---------- */
async function showEntity(name) {
  const cfg = ENT[name], rows = await api('/admin/' + name);
  if (name === 'academic-info') return showAcademicInfo(rows);
  let query = '', page = 0;
  const draw = () => {
    const needle = query.trim().toLocaleLowerCase();
    const filtered = rows.filter(row => !needle || cfg.fields.some(([key]) =>
      String(row[key] ?? '').toLocaleLowerCase().includes(needle)));
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pageCount - 1);
    const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const start = filtered.length ? page * PAGE_SIZE + 1 : 0;
    const end = Math.min((page + 1) * PAGE_SIZE, filtered.length);
    const emptyMessage = needle ? 'No entries match your search.' : 'Nothing here yet.';
    const pageStart = pageCount <= 4 ? 0 : Math.min(Math.max(page - 1, 0), pageCount - 4);
    const pageNumbers = name === 'academic-info'
      ? Array.from({ length: Math.min(4, pageCount) }, (_, index) => pageStart + index)
      : [];
    const pagination = name === 'academic-info'
      ? `<button class="btn soft small" id="entityPrev" ${page === 0 ? 'disabled' : ''}>Previous</button>
        ${pageNumbers.map(number => `<button class="btn ${number === page ? '' : 'soft'} small" data-page="${number}" aria-current="${number === page ? 'page' : 'false'}" ${number === page ? 'disabled' : ''}>${number + 1}</button>`).join('')}
        <button class="btn soft small" id="entityNext" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>`
      : `<button class="btn soft small" id="entityPrev" ${page === 0 ? 'disabled' : ''}>Previous</button>
        <span class="muted">Page ${page + 1} of ${pageCount}</span>
        <button class="btn soft small" id="entityNext" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>`;

    $('#panel').innerHTML = `<div class="card ${name === 'academic-info' ? 'academic-info-admin' : ''}"><div class="head" style="margin-bottom:.6rem"><h2>${cfg.label}</h2><button class="btn" id="add">Add ${cfg.label.toLowerCase().replace(/s$/, '')}</button></div>
      <div class="admin-list-tools"><label class="admin-list-search">Search ${cfg.label.toLowerCase()}
        <span class="admin-search-control"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg><input type="search" id="entitySearch" value="${esc(query)}" placeholder="Search ${cfg.label.toLowerCase()}" autocomplete="off"></span></label>
        <span class="muted" role="status">${filtered.length} results</span></div>
      <div class="tbl"><table class="admin-table"><thead><tr>${cfg.fields.map(f => `<th>${f[1]}</th>`).join('')}<th></th></tr></thead><tbody>
      ${visible.map(r => `<tr>${cfg.fields.map(f => `<td>${esc(String(r[f[0]] ?? ''))}</td>`).join('')}<td style="white-space:nowrap"><button class="btn soft small" data-edit="${r[idOf[name]]}">Edit</button> <button class="btn danger small" data-del="${r[idOf[name]]}">Delete</button></td></tr>`).join('') || `<tr><td colspan="${cfg.fields.length + 1}" class="muted">${emptyMessage}</td></tr>`}
      </tbody></table></div>
      <div class="admin-pagination"><span class="muted">Showing ${start}-${end} of ${filtered.length}</span><div class="admin-pagination-controls">
        ${pagination}
      </div></div></div>`;
    $('#add').onclick = () => entityForm(name, null);
    $('#entitySearch').oninput = e => {
      const caret = e.currentTarget.selectionStart;
      query = e.currentTarget.value; page = 0; draw();
      const next = $('#entitySearch'); next.focus(); next.setSelectionRange(caret, caret);
    };
    $('#entityPrev').onclick = () => { page--; draw(); };
    $('#entityNext').onclick = () => { page++; draw(); };
    $('#panel').querySelectorAll('[data-page]').forEach(button => {
      button.onclick = () => { page = Number(button.dataset.page); draw(); };
    });
    $('#panel').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => entityForm(name, rows.find(r => String(r[idOf[name]]) === b.dataset.edit)));
    $('#panel').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Delete this item? Sections and timings linked to it may be removed too.')) return;
      setButtonBusy(b, true);
      try { await api(`/admin/${name}/${b.dataset.del}`, { method: 'DELETE' }); show(); }
      catch (e) { alert(e.message); }
      finally { setButtonBusy(b, false); }
    });
  };
  draw();
}

function showAcademicInfo(rows) {
  let query = '', page = 0;
  const draw = () => {
    const needle = query.trim().toLocaleLowerCase();
    const filtered = rows.filter(row => !needle || ENT['academic-info'].fields.some(([key]) =>
      String(row[key] ?? '').toLocaleLowerCase().includes(needle)));
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pageCount - 1);
    const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const start = filtered.length ? page * PAGE_SIZE + 1 : 0;
    const end = Math.min((page + 1) * PAGE_SIZE, filtered.length);
    const pageStart = pageCount <= 4 ? 0 : Math.min(Math.max(page - 1, 0), pageCount - 4);
    const pages = Array.from({ length: Math.min(4, pageCount) }, (_, index) => pageStart + index);
    const emptyMessage = needle ? 'No entries match your search.' : 'No academic information yet.';

    $('#panel').innerHTML = `<section class="card academic-info-admin">
      <div class="head" style="margin-bottom:.6rem"><h2>Academic info</h2><button class="btn" id="add">Add academic info</button></div>
      <div class="admin-list-tools"><label class="admin-list-search">Search academic info
        <span class="admin-search-control"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg><input type="search" id="entitySearch" value="${esc(query)}" placeholder="Search title, programme, source, or content" autocomplete="off"></span></label>
        <span class="muted" role="status">${filtered.length} ${filtered.length === 1 ? 'record' : 'records'}</span></div>
      <div class="academic-info-record-list" role="list">
        ${visible.map(row => {
          const category = row.category === 'migration' ? 'Migration' : 'Academic';
          return `<article class="academic-info-record" role="listitem">
            <div class="academic-info-record-main">
              <div class="academic-info-record-heading"><button class="academic-info-record-title" type="button" data-open="${row.infoId}" aria-haspopup="dialog" aria-label="View details for ${esc(row.title)}"><span>${esc(row.title)}</span><span class="academic-info-open-cue">View details <span aria-hidden="true">↗</span></span></button><span class="badge">${category}</span></div>
              <div class="academic-info-record-meta">
                <div class="academic-info-record-meta-item"><span class="academic-info-record-label">Verified</span><span>${esc(row.lastVerified || 'Not verified')}</span></div>
              </div>
            </div>
            <div class="academic-info-record-actions">
              <button class="btn soft small" data-edit="${row.infoId}" aria-label="Edit ${esc(row.title)}">Edit</button>
              <button class="btn danger small" data-del="${row.infoId}" aria-label="Delete ${esc(row.title)}">Delete</button>
            </div>
          </article>`;
        }).join('') || `<p class="muted academic-info-empty">${emptyMessage}</p>`}
      </div>
      <div class="admin-pagination"><span class="muted">Showing ${start}-${end} of ${filtered.length}</span><div class="admin-pagination-controls">
        <button class="btn soft small" id="entityPrev" ${page === 0 ? 'disabled' : ''}>Previous</button>
        ${pages.map(number => `<button class="btn ${number === page ? '' : 'soft'} small" data-page="${number}" aria-current="${number === page ? 'page' : 'false'}" ${number === page ? 'disabled' : ''}>${number + 1}</button>`).join('')}
        <button class="btn soft small" id="entityNext" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>
      </div></div>
    </section>`;

    $('#add').onclick = () => entityForm('academic-info', null);
    $('#entitySearch').oninput = event => {
      const caret = event.currentTarget.selectionStart;
      query = event.currentTarget.value; page = 0; draw();
      const input = $('#entitySearch'); input.focus(); input.setSelectionRange(caret, caret);
    };
    $('#entityPrev').onclick = () => { page--; draw(); };
    $('#entityNext').onclick = () => { page++; draw(); };
    $('#panel').querySelectorAll('[data-page]').forEach(button => {
      button.onclick = () => { page = Number(button.dataset.page); draw(); };
    });
    $('#panel').querySelectorAll('[data-open]').forEach(button => {
      button.onclick = () => {
        const row = rows.find(record => String(record.infoId) === button.dataset.open);
        if (row) showAcademicInfoDetail(row);
      };
    });
    $('#panel').querySelectorAll('[data-edit]').forEach(button => {
      button.onclick = () => {
        const row = rows.find(record => String(record.infoId) === button.dataset.edit);
        if (row) entityForm('academic-info', row);
      };
    });
    $('#panel').querySelectorAll('[data-del]').forEach(button => {
      button.onclick = async () => {
        if (!confirm('Delete this academic information record?')) return;
        setButtonBusy(button, true);
        try { await api(`/admin/academic-info/${button.dataset.del}`, { method: 'DELETE' }); show(); }
        catch (error) { alert(error.message); }
        finally { setButtonBusy(button, false); }
      };
    });
  };
  draw();
}

function formatAcademicInfoContent(content) {
  const items = String(content || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!items.length) return '<p class="muted">No complete content is available.</p>';
  return `<ul class="academic-info-content-list">${items.map(line => {
    const text = line.replace(/^(?:[•*-]|\d+[.)])\s*/, '');
    const labeled = text.match(/^([^:]{2,70}):\s*(.*)$/);
    return `<li>${labeled ? `<strong>${esc(labeled[1])}:</strong>${labeled[2] ? ` ${esc(labeled[2])}` : ''}` : esc(text)}</li>`;
  }).join('')}</ul>`;
}

function showAcademicInfoDetail(row) {
  const detail = $('#academicInfoDetail');
  detail.innerHTML = `<section class="academic-info-detail-shell" aria-labelledby="academicInfoDetailTitle">
    <header class="academic-info-detail-header">
      <div><span class="badge">${row.category === 'migration' ? 'Migration' : 'Academic'}</span><h2 id="academicInfoDetailTitle">${esc(row.title)}</h2></div>
      <button class="btn soft small" type="button" data-close-detail>Close</button>
    </header>
    <div class="academic-info-detail-body">
      <dl class="academic-info-detail-meta">
        <div><dt>Last verified</dt><dd>${esc(row.lastVerified || 'Not verified')}</dd></div>
      </dl>
      <section class="academic-info-detail-content" aria-labelledby="academicInfoContentTitle">
        <h3 id="academicInfoContentTitle">Complete content</h3>
        <div class="academic-info-full-content">${formatAcademicInfoContent(row.content)}</div>
      </section>
    </div>
    <footer class="academic-info-detail-actions">
      <button class="btn soft" type="button" data-edit-detail>Edit</button>
      <button class="btn danger" type="button" data-delete-detail>Delete</button>
    </footer>
  </section>`;
  detail.showModal();
  detail.querySelector('[data-close-detail]').onclick = () => detail.close();
  detail.querySelector('[data-edit-detail]').onclick = () => {
    detail.close();
    entityForm('academic-info', row);
  };
  detail.querySelector('[data-delete-detail]').onclick = async event => {
    if (!confirm('Delete this academic information record?')) return;
    const button = event.currentTarget;
    setButtonBusy(button, true);
    try {
      await api(`/admin/academic-info/${row.infoId}`, { method: 'DELETE' });
      detail.close();
      show();
    } catch (error) {
      alert(error.message);
    } finally {
      setButtonBusy(button, false);
    }
  };
}

function entityForm(name, row) {
  const cfg = ENT[name];
  form().innerHTML = `<h2>${row ? 'Edit' : 'Add'} ${cfg.label.toLowerCase().replace(/s$/, '')}</h2><div id="fe"></div>` + cfg.fields.map(([k, l, type, opts]) => `<label>${l}${
    type === 'select' ? `<select name="${k}">${opts.map(o => `<option ${row?.[k] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`
    : type === 'textarea' ? `<textarea name="${k}" rows="4" data-autoresize>${esc(row?.[k] ?? '')}</textarea>`
    : `<input name="${k}" type="${type || 'text'}" value="${esc(row?.[k] ?? '')}">`}</label>`).join('')
    + `<div class="bar"><button type="button" class="btn soft" id="cancel">Cancel</button><button class="btn" id="save">Save</button></div>`;
  const autoResize = form().querySelectorAll('textarea[data-autoresize]');
  autoResize.forEach(area => {
    area.addEventListener('input', () => {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
    });
  });
  $('#cancel').onclick = () => dlg().close();
  $('#save').onclick = async e => {
    e.preventDefault(); const body = Object.fromEntries(new FormData(form()));
    const button = $('#save');
    setButtonBusy(button, true);
    try { await api(`/admin/${name}` + (row ? '/' + row[idOf[name]] : ''), { method: row ? 'PUT' : 'POST', body }); dlg().close(); show(); }
    catch (x) { $('#fe').innerHTML = msg(esc(x.message)); }
    finally { setButtonBusy(button, false); }
  };
  dlg().showModal();
  autoResize.forEach(area => {
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  });
}

/* ---------- sections and schedules ---------- */
async function showSections() {
  const secs = await api('/admin/sections');
  let query = '', page = 0;
  const draw = () => {
    const needle = query.trim().toLocaleLowerCase();
    const filtered = secs.filter(s => !needle || [
      s.code, s.subjectName, s.sectionLabel, s.shift, s.teacher?.name,
      ...s.slots.map(slot => `${slotText(slot)} ${slot.roomNumber || ''}`),
    ].join(' ').toLocaleLowerCase().includes(needle));
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pageCount - 1);
    const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const start = filtered.length ? page * PAGE_SIZE + 1 : 0;
    const end = Math.min((page + 1) * PAGE_SIZE, filtered.length);
    const emptyMessage = needle ? 'No sections match your search.' : 'No sections yet.';

    $('#panel').innerHTML = `<div class="card"><div class="head" style="margin-bottom:.6rem"><h2>Sections and schedules</h2><button class="btn" id="add">Add section</button></div>
      <div class="admin-list-tools"><label class="admin-list-search">Search by subject, section, teacher, day, time, or room
        <span class="admin-search-control"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg><input type="search" id="sectionSearch" value="${esc(query)}" placeholder="Search schedules" autocomplete="off"></span></label>
        <span class="muted" role="status">${filtered.length} ${filtered.length === 1 ? 'section' : 'sections'}</span></div>
      <div class="tbl"><table class="admin-table"><thead><tr><th>Subject</th><th>Section</th><th>Shift</th><th>Teacher</th><th>Day, time and room</th><th></th></tr></thead><tbody>
      ${visible.map(s => `<tr><td><b>${esc(s.code)}</b> ${esc(s.subjectName)}</td><td>${esc(s.sectionLabel)}</td><td>${s.shift === 'II' ? 'Evening' : 'Morning'}</td><td>${esc(s.teacher?.name || '-')}</td>
        <td>${s.slots.map(sl => `${esc(slotText(sl))}${sl.roomNumber ? ', room ' + esc(sl.roomNumber) : ''}`).join('<br>')}</td>
        <td style="white-space:nowrap"><button class="btn soft small" data-edit="${s.sectionId}">Edit</button> <button class="btn danger small" data-del="${s.sectionId}">Delete</button></td></tr>`).join('') || `<tr><td colspan="6" class="muted">${emptyMessage}</td></tr>`}
      </tbody></table></div>
      <div class="admin-pagination"><span class="muted">Showing ${start}-${end} of ${filtered.length}</span><div class="admin-pagination-controls">
        <button class="btn soft small" id="sectionPrev" ${page === 0 ? 'disabled' : ''}>Previous</button>
        <span class="muted">Page ${page + 1} of ${pageCount}</span>
        <button class="btn soft small" id="sectionNext" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>
      </div></div></div>`;
    $('#add').onclick = () => sectionForm(null);
    $('#sectionSearch').oninput = e => {
      const caret = e.currentTarget.selectionStart;
      query = e.currentTarget.value; page = 0; draw();
      const next = $('#sectionSearch'); next.focus(); next.setSelectionRange(caret, caret);
    };
    $('#sectionPrev').onclick = () => { page--; draw(); };
    $('#sectionNext').onclick = () => { page++; draw(); };
    $('#panel').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => sectionForm(secs.find(s => String(s.sectionId) === b.dataset.edit)));
    $('#panel').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Delete this section and its timings?')) return;
      try { await api('/admin/sections/' + b.dataset.del, { method: 'DELETE' }); show(); } catch (e) { alert(e.message); }
    });
  };
  draw();
}
async function sectionForm(sec) {
  const [subs, teachers, rooms] = await Promise.all([api('/admin/subjects'), api('/admin/teachers'), api('/admin/classrooms')]);
  const slotRow = (s = {}) => `<div class="slot-row"><label>Day<select data-f="day">${DAYS.map(d => `<option ${s.day === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
    <label>Start<input type="time" data-f="startTime" value="${esc(s.startTime || '')}"></label><label>End<input type="time" data-f="endTime" value="${esc(s.endTime || '')}"></label>
    <label>Room<select data-f="roomId"><option value="">Choose</option>${rooms.map(r => `<option value="${r.roomId}" ${s.roomId === r.roomId ? 'selected' : ''}>${esc(r.roomNumber)}</option>`).join('')}</select></label>
    <button type="button" class="btn danger small" data-rm aria-label="Remove slot">Remove</button></div>`;
  form().innerHTML = `<h2>${sec ? 'Edit' : 'Add'} section</h2><div id="fe"></div>
    <label>Subject<select name="subjectId" ${sec ? 'disabled' : ''}>${subs.map(s => `<option value="${s.subjectId}" ${sec?.subjectId === s.subjectId ? 'selected' : ''}>${esc(s.code)} ${esc(s.name)}</option>`).join('')}</select></label>
    <label>Section name<input name="sectionLabel" value="${esc(sec?.sectionLabel || '')}" placeholder="A"></label>
    <label>Shift<select name="shift"><option value="I" ${sec?.shift !== 'II' ? 'selected' : ''}>Morning (Shift I)</option><option value="II" ${sec?.shift === 'II' ? 'selected' : ''}>Evening (Shift II)</option></select></label>
    <label>Teacher<select name="teacherId"><option value="">Not assigned</option>${teachers.map(t => `<option value="${t.teacherId}" ${sec?.teacher?.teacherId === t.teacherId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    <div><b>Time slots</b><div id="slots" class="form-grid" style="margin-top:.5rem">${(sec?.slots.length ? sec.slots : [{}]).map(slotRow).join('')}</div>
    <button type="button" class="btn soft small" id="addSlot" style="margin-top:.6rem">Add time slot</button></div>
    <div class="bar"><button type="button" class="btn soft" id="cancel">Cancel</button><button class="btn" id="save">Save schedule</button></div>`;
  const bindRm = () => form().querySelectorAll('[data-rm]').forEach(b => b.onclick = () => b.closest('.slot-row').remove());
  bindRm();
  $('#addSlot').onclick = () => { $('#slots').insertAdjacentHTML('beforeend', slotRow()); bindRm(); };
  $('#cancel').onclick = () => dlg().close();
  $('#save').onclick = async e => {
    e.preventDefault();
    const slots = [...form().querySelectorAll('.slot-row')].map(r => Object.fromEntries([...r.querySelectorAll('[data-f]')].map(i => [i.dataset.f, i.value])));
    const body = { subjectId: sec ? sec.subjectId : form().elements.subjectId.value, sectionLabel: form().elements.sectionLabel.value, shift: form().elements.shift.value, teacherId: form().elements.teacherId.value, slots };
    const button = $('#save');
    setButtonBusy(button, true);
    try { await api('/admin/sections' + (sec ? '/' + sec.sectionId : ''), { method: sec ? 'PUT' : 'POST', body }); dlg().close(); show(); }
    catch (x) { $('#fe').innerHTML = msg((x.details?.length ? x.details : [x.message]).map(esc).join('<br>')); }
    finally { setButtonBusy(button, false); }
  };
  dlg().showModal();
}

(async () => { if (await boot('admin')) { drawTabs(); show(); } })();
