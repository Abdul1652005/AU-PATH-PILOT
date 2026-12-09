async function api(url, opts = {}) {
  const r = await fetch('/api' + url, { credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    method: opts.method || 'GET', body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || 'Something went wrong. Try again.'); e.status = r.status; e.details = data.details; throw e; }
  return data;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const tmin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const dayOrder = d => DAYS.indexOf(d);
const slotText = s => `${s.day} ${s.startTime} to ${s.endTime}`;
const daySummary = sec => {
  const by = {};
  sec.slots.forEach(s => (by[s.day] = by[s.day] || []).push(`${s.startTime} to ${s.endTime}`));
  return Object.keys(by).sort((a, b) => dayOrder(a) - dayOrder(b)).map(d => `${d} ${by[d].join(', ')}`).join('; ');
};

const THEME_KEY = 'au-path-pilot-theme';
function updateThemeToggleLabels() {
  const dark = document.documentElement.dataset.theme === 'dark';
  document.querySelectorAll('[data-theme-toggle]').forEach(button => {
    const sun = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
    const moon = '<svg viewBox="0 0 24 24"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5a8.6 8.6 0 1 0 12 12z"/></svg>';
    button.innerHTML = `<span class="theme-toggle-track" aria-hidden="true"><span class="theme-toggle-icon theme-toggle-sun">${sun}</span><span class="theme-toggle-icon theme-toggle-moon">${moon}</span><span class="theme-toggle-thumb"></span></span>`;
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.setAttribute('title', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.setAttribute('aria-pressed', String(dark));
  });
}
function addThemeToggle(parent) {
  if (parent.querySelector('[data-theme-toggle]')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'theme-toggle';
  button.dataset.themeToggle = '';
  button.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); }
    catch (error) { console.error('Unable to save the theme preference:', error); }
    updateThemeToggleLabels();
  });
  parent.appendChild(button);
  updateThemeToggleLabels();
}
function initializeTheme() {
  let theme = document.documentElement.dataset.theme;
  if (theme !== 'light' && theme !== 'dark') {
    theme = 'light';
    try { theme = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; }
    catch (error) { console.error('Unable to load the theme preference:', error); }
  }
  document.documentElement.dataset.theme = theme;
  const welcomeBrand = document.querySelector('.welcome-brand');
  if (welcomeBrand) addThemeToggle(welcomeBrand);
  updateThemeToggleLabels();
}
initializeTheme();

/* ---------- shell: sidebar ---------- */
const IC = {
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
};
const NAV = {
  student: [['Student dashboard', 'dashboard.html', 'cal'], ['Teachers', 'teachers.html', 'users'], ['Rooms', 'rooms.html', 'book'], ['Ask AI', 'ask-ai.html', 'sliders'], ['Course path', 'course-path.html', 'route'], ['Academic info', 'academic.html', 'book']],
  admin: [['Admin dashboard', 'admin.html', 'sliders'], ['Data import', 'import.html', 'upload']],
};
const svg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;

function HeroAnimation() {
  const nodes = [
    [55, 74], [178, 44], [319, 82], [490, 116], [108, 184], [247, 163],
    [386, 214], [514, 268], [50, 323], [176, 302], [310, 332], [451, 382],
    [93, 458], [239, 466], [374, 526], [520, 570], [177, 618], [419, 654],
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6],
    [3, 7], [4, 5], [4, 8], [4, 9], [5, 6], [5, 9], [5, 10], [6, 7], [6, 10],
    [6, 11], [7, 11], [8, 9], [8, 12], [9, 10], [9, 12], [9, 13], [10, 11],
    [10, 13], [10, 14], [11, 14], [11, 15], [12, 13], [12, 16], [13, 14],
    [13, 16], [14, 15], [14, 17], [15, 17], [16, 17],
  ];
  const packetEdges = [1, 4, 7, 10, 14, 18, 22, 27, 31, 35];
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
  const root = document.createElement('div');
  root.className = 'hero-animation';
  root.setAttribute('aria-hidden', 'true');
  const paths = edges.map(([from, to], index) => {
    const [x1, y1] = nodes[from], [x2, y2] = nodes[to];
    return `<path id="network-edge-${index}" class="network-edge${index % 4 === 0 ? ' network-flow' : ''}" d="M${x1} ${y1} L${x2} ${y2}"/>`;
  }).join('');
  const dots = nodes.map(([cx, cy], index) => `<g class="network-node${index % 5 === 0 ? ' network-node-accent' : ''}"><circle class="network-node-halo" cx="${cx}" cy="${cy}" r="8"/><circle class="network-node-core" cx="${cx}" cy="${cy}" r="3.2"/></g>`).join('');
  const packets = reducedMotion ? '' : packetEdges.map((edgeIndex, index) => `<circle class="network-packet network-packet-${index % 4}" r="3.1"><animateMotion dur="${7 + index % 5}s" begin="-${index * 1.17}s" repeatCount="indefinite" rotate="auto"><mpath href="#network-edge-${edgeIndex}"/></animateMotion></circle>`).join('');
  root.innerHTML = `<div class="hero-animation-glow"></div>
    <div class="network-atmosphere" aria-hidden="true">
      <span class="network-shape network-circle"></span><span class="network-shape network-triangle"></span><span class="network-shape network-hexagon"></span>
      <span class="network-formula formula-sigma">∑ xᵢ</span><span class="network-formula formula-pi">π ≈ 3.14</span>
      <span class="network-formula formula-root">√(a² + b²)</span><span class="network-formula formula-square">x² + y²</span>
      <span class="network-formula formula-equal">f(x) = ∑ n</span>
    </div>
    <svg class="hero-network-svg${reducedMotion ? ' motion-reduced' : ''}" viewBox="0 0 560 700" preserveAspectRatio="xMidYMid meet" focusable="false" aria-hidden="true">
      <defs><radialGradient id="network-node-gradient"><stop offset="0%" stop-color="#d9fbff"/><stop offset="45%" stop-color="#71e9ff"/><stop offset="100%" stop-color="#8b8cff"/></radialGradient></defs>
      <g class="network-edges">${paths}</g><g class="network-packets">${packets}</g><g class="network-nodes">${dots}</g>
    </svg>`;
  return root;
}

function mountHeroAnimation(target, options) {
  if (target && !target.querySelector('.hero-animation')) target.prepend(HeroAnimation(options));
}

async function logoutCurrentUser() {
  await api('/logout', { method: 'POST' });
  location.href = '/index.html';
}

async function boot(role) {
  if (role === 'student') document.body.classList.add('student-workspace');
  if (role === 'admin') document.body.classList.add('admin-workspace');
  const side = $('#side'), main = $('#main');
  if (!side || !main || !NAV[role]) {
    console.error('Unable to render the application shell: a required mount point or role is missing.');
    return null;
  }
  const here = location.pathname.split('/').pop();
  side.innerHTML = `<div class="logo"><img class="app-brand-logo" src="/au-path-pilot-logo.svg" alt=""><span class="app-brand-name">AU Path Pilot</span></div>
    <nav class="nav" aria-label="Main">${NAV[role].map(([t, h, i]) => `<a href="/${h}" ${h === here ? 'aria-current="page"' : ''}>${svg(i)}${t}</a>`).join('')}</nav>
    <div class="account-area">
      <button class="me account-trigger" id="accountSummary" type="button" aria-controls="accountMenu" aria-expanded="false" disabled>
        <span class="av" aria-hidden="true">…</span><span class="account-copy"><b>Loading account</b><small>Verifying session</small></span>
        <svg class="account-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
      </button>
      <div class="account-menu" id="accountMenu" aria-label="Account options" hidden></div>
    </div>`;
  let toolbar = $('#appToolbar');
  if (!toolbar) {
    toolbar = document.createElement('div');
    toolbar.id = 'appToolbar';
    toolbar.className = 'app-toolbar';
    const dashboardHead = document.getElementById('dashboardHead');
    if (dashboardHead && document.body.classList.contains('student-dashboard')) dashboardHead.before(toolbar);
    else main.insertAdjacentElement('afterbegin', toolbar);
  }
  addThemeToggle(toolbar);
  if (!toolbar.querySelector('#logout')) toolbar.insertAdjacentHTML('beforeend', `<button id="logout" class="btn danger small" type="button">Log out ${svg('out')}</button>`);
  $('#logout').onclick = logoutCurrentUser;
  updateThemeToggleLabels();

  if (role === 'student') {
    const dashboardHead = document.getElementById('dashboardHead');
    const dashboardSpacer = document.querySelector('.dashboard-top-spacer');
    const dashboardSide = document.getElementById('side');
    if (dashboardHead && dashboardSpacer) {
      const syncDashboardHeaderOffset = () => {
        document.documentElement.style.setProperty('--dashboard-toolbar-height', `${toolbar.getBoundingClientRect().height}px`);
        document.documentElement.style.setProperty('--dashboard-head-height', `${dashboardHead.getBoundingClientRect().height}px`);
        if (dashboardSide) document.documentElement.style.setProperty('--dashboard-side-height', `${dashboardSide.getBoundingClientRect().height}px`);
      };
      syncDashboardHeaderOffset();
      if ('ResizeObserver' in window) {
        const headerObserver = new ResizeObserver(syncDashboardHeaderOffset);
        headerObserver.observe(toolbar);
        headerObserver.observe(dashboardHead);
        if (dashboardSide) headerObserver.observe(dashboardSide);
      } else window.addEventListener('resize', syncDashboardHeaderOffset);
    }
  }

  let user;
  try { user = await api('/me'); }
  catch (error) {
    console.error('Unable to verify the session for the application navigation:', error);
    location.href = '/';
    return null;
  }
  if (user.role !== role) { location.href = user.role === 'admin' ? '/admin.html' : '/dashboard.html'; return null; }
  const initial = esc((user.name || '?').trim()[0] || '?');
  const roleLabel = role === 'admin' ? 'Administrator' : 'Student';
  const identity = role === 'admin' ? roleLabel : `${roleLabel} · ${esc(user.studentId || '')}`;
  $('#accountSummary').innerHTML = `<span class="av" aria-hidden="true">${initial}</span><span class="account-copy"><b>${esc(user.name)}</b><small>${role === 'admin' ? roleLabel : esc(user.studentId)}</small></span>
    <svg class="account-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>`;
  $('#accountSummary').disabled = false;
  $('#accountMenu').innerHTML = `<div class="account-menu-person"><span class="av account-menu-avatar" aria-hidden="true">${initial}</span><span class="account-menu-copy"><b>${esc(user.name)}</b><small>${identity}</small></span></div>
    <div class="account-menu-divider"></div><button class="account-logout" id="accountLogout" type="button">${svg('out')}<span>Log out</span></button>`;
  const accountButton = $('#accountSummary'), accountMenu = $('#accountMenu'), accountArea = accountButton.closest('.account-area');
  const closeAccountMenu = (restoreFocus = false) => {
    accountMenu.hidden = true;
    accountButton.setAttribute('aria-expanded', 'false');
    if (restoreFocus) accountButton.focus();
  };
  accountButton.onclick = () => {
    const open = accountButton.getAttribute('aria-expanded') === 'true';
    accountMenu.hidden = open;
    accountButton.setAttribute('aria-expanded', String(!open));
  };
  accountMenu.querySelector('#accountLogout').onclick = logoutCurrentUser;
  document.addEventListener('click', event => {
    if (!accountArea.contains(event.target)) closeAccountMenu();
  });
  accountArea.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !accountMenu.hidden) {
      event.preventDefault();
      closeAccountMenu(true);
    }
  });
  return user;
}

/* ---------- timeline: days as rows, time across (used by dashboard and teachers) ---------- */
const PALETTE = ['#f6b73c', '#4fb3e8', '#ef6b6b', '#5ccf9b', '#9a7cea', '#f08cb0'];
function timeline(sections, clash = new Set(), options = {}) {
  let min = Infinity, max = -Infinity; const days = DAYS.slice(0, 5);
  sections.forEach(s => s.slots.forEach(sl => { min = Math.min(min, tmin(sl.startTime)); max = Math.max(max, tmin(sl.endTime)); if (!days.includes(sl.day)) days.push(sl.day); }));
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 8 * 60; max = 17 * 60; }
  min = Math.floor(min / 60) * 60; max = Math.ceil(max / 60) * 60;
  const span = max - min, pct = m => (m - min) / span * 100;
  const ticks = []; for (let m = min; m <= max; m += 60) ticks.push(`<span style="left:${pct(m)}%">${String(m / 60).padStart(2, '0')}:00</span>`);
  const rows = days.map(d => {
    const items = [];
    sections.forEach((s, si) => s.slots.filter(sl => sl.day === d).forEach(sl => items.push({ s, sl, si })));
    items.sort((a, b) => tmin(a.sl.startTime) - tmin(b.sl.startTime));
    const lanes = [];
    items.forEach(it => { let l = lanes.findIndex(e => e <= tmin(it.sl.startTime)); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = tmin(it.sl.endTime); it.lane = l; });
    const laneHeight = options.roomy ? 76 : 54;
    const blockHeight = options.roomy ? 68 : 46;
    const h = Math.max(1, lanes.length) * laneHeight + 8;
    const blocks = items.map(({ s, sl, si, lane }) => `<button class="pill ${options.roomy ? 'pill-roomy' : ''} ${clash.has(sl.timetableId) ? 'bad' : ''}" data-s="${s.sectionId}" data-t="${sl.timetableId}"
      aria-haspopup="dialog" aria-expanded="false"
      style="--c:${PALETTE[si % PALETTE.length]};--pill-height:${blockHeight}px;left:calc(${pct(tmin(sl.startTime))}% + 2px);width:calc(${(tmin(sl.endTime) - tmin(sl.startTime)) / span * 100}% - 4px);top:${4 + lane * laneHeight}px"
      title="${esc(s.subjectName)} (Section ${esc(s.sectionLabel)}), ${esc(sl.startTime)} to ${esc(sl.endTime)}${s.teacher?.name ? ', Teacher ' + esc(s.teacher.name) : ''}${sl.roomNumber ? ', Room ' + esc(sl.roomNumber) : ''}"><span class="nm">${esc(s.subjectName)} (Section ${esc(s.sectionLabel)})</span><span class="sb">${sl.roomNumber ? 'Room ' + esc(sl.roomNumber) + ', ' : ''}${esc(sl.startTime)}</span></button>`).join('');
    return `<div class="tl-row"><div class="tl-day">${d}</div><div class="tl-track" style="height:${h}px;background-size:${100 / (span / 60)}% 100%">${blocks}</div></div>`;
  }).join('');
  return `<div class="timeline-shell"><div class="tl-scroll"><div class="tl"><div class="tl-head"><div></div><div class="tl-axis">${ticks.join('')}</div></div>${rows}</div></div>
    <div class="legend"><span>Class (click for details)</span><span class="x">Clashing class</span></div></div>`;
}
function bindPills(root, sections) {
  closeClassPopup();
  root.querySelectorAll('.pill').forEach(b => b.onclick = () => {
    const s = sections.find(x => String(x.sectionId) === b.dataset.s); const sl = s?.slots.find(x => String(x.timetableId) === b.dataset.t);
    if (s && sl) showPop(s, sl, b);
  });
}
let activeClassPill = null;
let activeClassPopupCleanup = null;
function closeClassPopup(restoreFocus = false) {
  activeClassPopupCleanup?.();
  document.getElementById('pop')?.remove();
  if (activeClassPill) {
    activeClassPill.setAttribute('aria-expanded', 'false');
    activeClassPill.removeAttribute('aria-controls');
    if (restoreFocus && activeClassPill.isConnected) activeClassPill.focus();
  }
  activeClassPill = null;
  activeClassPopupCleanup = null;
}
function showPop(s, sl, anchor) {
  if (activeClassPill === anchor) {
    closeClassPopup(true);
    return;
  }
  closeClassPopup();
  const el = document.createElement('div'); el.className = 'pop'; el.id = 'pop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Class details');
  el.innerHTML = `<button class="x" aria-label="Close">&times;</button><h3>${esc(s.subjectName)}</h3><span class="tag">Section ${esc(s.sectionLabel)} · ${s.shift === 'II' ? 'Evening' : 'Morning'}</span>
    <dl><dt>Degree</dt><dd>${esc(s.program || 'Not set')}</dd><dt>Semester</dt><dd>${esc(s.semester || 'Not set')}</dd><dt>Shift</dt><dd>${s.shift === 'II' ? 'Evening' : 'Morning'}</dd>
    <dt>Day</dt><dd>${esc(sl.day)}</dd><dt>Time</dt><dd>${esc(sl.startTime)} to ${esc(sl.endTime)}</dd><dt>Room</dt><dd>${esc(sl.roomNumber || 'Not set')}</dd>
    <dt>Teacher</dt><dd>${esc(s.teacher?.name || 'Not set')}</dd><dt>Credits</dt><dd>${esc(s.creditHours)} credit hours</dd></dl>`;
  const width = Math.min(300, window.innerWidth - 24);
  el.style.width = `${width}px`;
  el.style.left = '0px';
  el.style.right = 'auto';
  el.style.top = '0px';
  document.body.appendChild(el);

  const anchorRect = anchor.getBoundingClientRect();
  const popupRect = el.getBoundingClientRect();
  const margin = 12;
  const left = Math.max(margin, Math.min(anchorRect.left, window.innerWidth - popupRect.width - margin));
  const top = Math.max(margin, Math.min(anchorRect.top, window.innerHeight - popupRect.height - margin));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;

  activeClassPill = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  anchor.setAttribute('aria-controls', 'pop');
  const onOutsidePointerDown = event => {
    if (!el.contains(event.target) && !anchor.contains(event.target)) closeClassPopup();
  };
  const onEscape = event => {
    if (event.key === 'Escape') closeClassPopup(true);
  };
  const onScroll = () => closeClassPopup();
  const onResize = () => closeClassPopup();
  const scrollContainer = anchor.closest('.tl-scroll');
  document.addEventListener('pointerdown', onOutsidePointerDown);
  document.addEventListener('keydown', onEscape);
  window.addEventListener('scroll', onScroll);
  scrollContainer?.addEventListener('scroll', onScroll);
  window.addEventListener('resize', onResize);
  activeClassPopupCleanup = () => {
    document.removeEventListener('pointerdown', onOutsidePointerDown);
    document.removeEventListener('keydown', onEscape);
    window.removeEventListener('scroll', onScroll);
    scrollContainer?.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
  };
  el.querySelector('.x').onclick = () => closeClassPopup(true);
}




