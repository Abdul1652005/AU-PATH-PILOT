const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };

function makeRoomTimelineSections(room, rows) {
  return rows.map((row, index) => ({
    sectionId: index + 1,
    sectionLabel: row.sectionLabel,
    shift: row.shift,
    subjectName: row.subjectName,
    slots: [{
      timetableId: index + 1,
      day: row.day,
      startTime: row.startTime,
      endTime: row.endTime,
      roomNumber: room.roomNumber,
    }],
  }));
}

function showRoomSlot(row) {
  document.getElementById('pop')?.remove();
  const popup = document.createElement('div');
  popup.className = 'pop';
  popup.id = 'pop';
  popup.innerHTML = `<button class="x" aria-label="Close">&times;</button><h3>${esc(row.subjectName)}</h3>
    <span class="tag">Section ${esc(row.sectionLabel)} · ${row.shift === 'II' ? 'Evening' : 'Morning'}</span>
    <dl><dt>Degree</dt><dd>${esc(row.program || 'Not set')}</dd><dt>Semester</dt><dd>${esc(row.semester || 'Not set')}</dd>
      <dt>Day</dt><dd>${esc(DAY_NAMES[row.day] || row.day)}</dd><dt>Time</dt><dd>${esc(row.startTime)} to ${esc(row.endTime)}</dd>
      <dt>Room</dt><dd>${esc(row.roomNumber || 'Not set')}</dd><dt>Teacher</dt><dd>${esc(row.teacherName || 'Not set')}</dd></dl>`;
  document.body.appendChild(popup);
  popup.querySelector('.x').onclick = () => popup.remove();
}

function bindRoomTimeline(root, rows) {
  root.querySelectorAll('.pill').forEach(button => {
    button.onclick = () => {
      const row = rows[Number(button.dataset.s) - 1];
      if (row) showRoomSlot(row);
    };
  });
}

function renderRoomSchedule(room, rows) {
  const timelineSections = makeRoomTimelineSections(room, rows);
  const html = `
    <section class="room-visual-timetable">
      <div class="room-section-heading"><div><h3>Weekly timeline</h3>
        <p class="muted">Select a class block for its details.</p></div></div>
      <div class="room-timeline">${timeline(timelineSections)}</div>
    </section>`;
  return { html, timelineSections };
}

async function showRoom(id) {
  document.querySelectorAll('#roomChips .chip').forEach(button =>
    button.setAttribute('aria-pressed', button.dataset.r === String(id)));
  $('#roomDetail').innerHTML = '<div class="empty" role="status">Loading room timetable...</div>';
  try {
    const room = await api('/classrooms/' + id);
    const rows = room.schedule.slice().sort((a, b) =>
      dayOrder(a.day) - dayOrder(b.day) || tmin(a.startTime) - tmin(b.startTime));
    const rendered = rows.length ? renderRoomSchedule(room, rows) : null;
    $('#roomDetail').innerHTML = `
      <div class="room-detail-heading"><div><h2>Room ${esc(room.roomNumber)}</h2>
        <p class="muted">${esc(room.department || 'Creative Technologies')}</p></div></div>
      ${rendered ? rendered.html : '<p class="muted room-empty">No classes are scheduled in this room.</p>'}`;
    if (rendered) bindRoomTimeline($('#roomDetail'), rows);
  } catch (e) {
    $('#roomDetail').innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`;
  }
}

(async () => {
  if (!(await boot('student'))) return;
  try {
    const rooms = (await api('/classrooms')).filter(room => /^40[1-7]$/.test(room.roomNumber));
    $('#roomChips').innerHTML = rooms.length
      ? rooms.map(room => `<button class="chip" data-r="${room.roomId}" aria-pressed="false">Room ${esc(room.roomNumber)}</button>`).join('')
      : '<p class="muted">No rooms are available yet.</p>';
    $('#roomChips').onclick = event => {
      const button = event.target.closest('[data-r]');
      if (button) showRoom(button.dataset.r);
    };
    if (rooms.length) showRoom(rooms[0].roomId);
  } catch (e) {
    $('#roomChips').innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`;
  }
})();