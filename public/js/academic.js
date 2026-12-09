(async () => {
  if (!(await boot('student'))) return;
  document.body.classList.add('academic-page');

  const info = $('#infoBody');
  const regulationUrl = 'https://webdata.au.edu.pk/Pages/Academics/assets/forms/AU_Regulation_2025_21_November.pdf';
  const calendarUrl = 'https://www.au.edu.pk/pdf/academic_calendar_2026_27_Updated.pdf';
  const migrationUrl = 'https://portals.au.edu.pk/aump';

  try {
    const items = await api('/academic-info');
    const escape = value => esc(String(value ?? ''));
    const trustedUrl = value => {
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'au.edu.pk' || url.hostname.endsWith('.au.edu.pk'))
          ? url.href : null;
      } catch { return null; }
    };
    const sourceFor = item => trustedUrl(item.sourceUrl);
    const linesFor = item => String(item.content || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      .filter(line => !(item.title === 'Academic calendar and regular-semester duration' && /^Regular semesters:/i.test(line)));
    const summaryFor = item => {
      const first = linesFor(item)[0] || 'Read the official source for current guidance.';
      const labeled = first.match(/^[^:]{1,42}:\s*(.*)$/);
      return labeled ? labeled[1] : first;
    };
    const renderDetails = item => {
      const lines = linesFor(item);
      const source = sourceFor(item);
      return `<details class="academic-accordion">
        <summary><span class="academic-accordion-copy"><strong>${escape(item.title)}</strong><span>${escape(summaryFor(item))}</span></span><span class="academic-chevron" aria-hidden="true"></span></summary>
        <div class="academic-accordion-body">
          <ul>${lines.map(line => {
            const pair = line.match(/^([^:]{1,42}):\s*(.*)$/);
            return `<li>${pair ? `<strong>${escape(pair[1])}:</strong> ${escape(pair[2])}` : escape(line)}</li>`;
          }).join('')}</ul>
          ${source ? `<p class="academic-source"><a href="${escape(source)}" target="_blank" rel="noopener noreferrer">${escape(item.sourceTitle || 'Official Air University source')} <span aria-hidden="true">↗</span></a></p>` : ''}
        </div>
      </details>`;
    };

    const official = items.filter(item => sourceFor(item) && item.sourceTitle && item.lastVerified &&
      !/sample text:|replace with official policy/i.test(item.content || ''));
    const academic = official.filter(item => item.category === 'academic');
    const migration = official.filter(item => item.category === 'migration');
    const groups = [
      ['calendar', 'Academic Calendar', ['Academic calendar and regular-semester duration']],
      ['registration', 'Course Registration', ['Course registration, prerequisites, credit hours and course load', 'Adding, dropping and withdrawing courses; summer semester']],
      ['attendance', 'Attendance & Examinations', ['Attendance, examinations and grading']],
      ['progress', 'Academic Progress', ['Course repetition, academic standing and degree completion', 'Academic advising and student support', 'Undergraduate scholarships and financial assistance']],
    ];
    const groupedPolicies = groups.map(([id, title, titles]) => {
      const matches = titles.map(name => academic.find(item => item.title === name)).filter(Boolean);
      if (id === 'calendar') {
        const match = matches[0];
        return `<section class="academic-policy-group" aria-labelledby="group-${id}">
          <h2 id="group-${id}"><span class="academic-group-icon" aria-hidden="true">▦</span>${title}</h2>
          ${match ? renderDetails(match) : '<p class="muted">Official information is unavailable.</p>'}
          <p class="academic-source academic-calendar-link"><a href="${calendarUrl}" target="_blank" rel="noopener noreferrer">Air University academic calendar <span aria-hidden="true">↗</span></a></p>
        </section>`;
      }
      return `<section class="academic-policy-group" aria-labelledby="group-${id}"><h2 id="group-${id}"><span class="academic-group-icon" aria-hidden="true">${id === 'registration' ? '＋' : id === 'attendance' ? '✓' : '↗'}</span>${title}</h2><div class="academic-accordions">${matches.length ? matches.map(renderDetails).join('') : '<p class="muted">Official information is unavailable.</p>'}</div></section>`;
    }).join('');

    const faqs = [
      ['Does AU Path Pilot register courses for me?', 'No. It helps you plan courses and review timetable conflicts. Complete registration through Air University’s official process.'],
      ['How do I change a section in the planner?', 'Select another section in your plan. The timetable and clash status update with your selection.'],
      ['How are timetable clashes shown?', 'Overlapping classes are flagged with the course, section, day and overlap time.'],
      ['Where does teacher information come from?', 'Teacher details and timetables are shown from the university schedule records available to AU Path Pilot.'],
    ];
    const faqMarkup = faqs.map(([question, answer]) => `<details class="academic-accordion"><summary><span class="academic-accordion-copy"><strong>${escape(question)}</strong></span><span class="academic-chevron" aria-hidden="true"></span></summary><div class="academic-accordion-body"><p>${escape(answer)}</p></div></details>`).join('');
    const tabs = [
      ['policies', 'Academic Policies'], ['migration', 'Migration'], ['faqs', 'FAQs'],
    ].map(([id, label], index) => `<button class="academic-tab" type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? '0' : '-1'}">${label}</button>`).join('');
    info.innerHTML = `<div class="academic-tabs" role="tablist" aria-label="Academic information sections">${tabs}</div>
      <section class="academic-tab-panel" role="tabpanel" id="panel-policies" aria-labelledby="tab-policies">${groupedPolicies}</section>
      <section class="academic-tab-panel" role="tabpanel" id="panel-migration" aria-labelledby="tab-migration" hidden><p class="academic-panel-intro">Eligibility, transferable credits and application timing. Confirm current requirements with AU before applying.</p><div class="academic-accordions">${migration.length ? migration.map(renderDetails).join('') : '<p class="muted">Official migration information is unavailable.</p>'}</div><p class="academic-source"><a href="${migrationUrl}" target="_blank" rel="noopener noreferrer">Open AU Migration Portal <span aria-hidden="true">↗</span></a></p></section>
      <section class="academic-tab-panel" role="tabpanel" id="panel-faqs" aria-labelledby="tab-faqs" hidden><p class="academic-panel-intro">Quick answers about AU Path Pilot and its planning tools.</p><div class="academic-accordions">${faqMarkup}</div></section>`;

    const tabButtons = [...info.querySelectorAll('[role="tab"]')];
    const selectTab = button => {
      tabButtons.forEach(tab => {
        const selected = tab === button;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
      });
      button.focus();
    };
    tabButtons.forEach((button, index) => {
      button.addEventListener('click', () => selectTab(button));
      button.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabButtons.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length;
        selectTab(tabButtons[next]);
      });
    });
  } catch (error) {
    info.innerHTML = `<div class="err" role="alert">${esc(error.message)}</div>`;
  }
})();
