let user = null;
let conversations = [];
let activeConversationId = '';
let busy = false;
let storageKey = '';
let renderQueued = false;
let picked = new Set();
let choices = {};
let savedTimetable = [];
const HISTORY_LIMIT = 30;
const oldStoragePrefix = 'au-path-pilot-ai-chat-';
const storagePrefix = 'au-pathwise-ai-conversations-';

const uid = () => globalThis.crypto?.randomUUID?.() || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const activeConversation = () => conversations.find(item => item.id === activeConversationId) || null;
const conversationTitle = text => String(text || '').trim().replace(/\s+/g, ' ').slice(0, 48) || 'New chat';

function saveConversations() {
  if (!storageKey) return;
  conversations = [...conversations].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, HISTORY_LIMIT);
  try {
    const saved = conversations.map(conversation => ({
      ...conversation,
      messages: conversation.messages.map(message => ({ ...message, timetable: [], saving: false })),
    }));
    localStorage.setItem(storageKey, JSON.stringify(saved));
    if (activeConversationId) localStorage.setItem(`${storageKey}-active`, activeConversationId);
  }
  catch (error) { console.error('Unable to save Pathwise AI conversations:', error); }
}

function loadConversations() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Array.isArray(saved)) {
      conversations = saved.filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages))
        .map(item => ({
          id: item.id,
          title: conversationTitle(item.title),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
          messages: item.messages.filter(message => message && ['user', 'assistant'].includes(message.role) && typeof message.text === 'string')
            .slice(-60).map(message => ({
              id: message.id || uid(), role: message.role, text: message.text.slice(0, 4000),
              note: String(message.note || '').slice(0, 1000), error: Boolean(message.error),
              streaming: false, feedback: message.feedback || '',
              suggestions: Array.isArray(message.suggestions) ? message.suggestions.slice(0, 4).map(s => String(s).slice(0, 120)) : [],
              dropped: Array.isArray(message.dropped) ? message.dropped.slice(0, 20) : [],
              timetable: [],
              subjectIds: Array.isArray(message.subjectIds) ? message.subjectIds.map(Number).filter(Number.isSafeInteger) : [],
              saved: Boolean(message.saved), rejected: Boolean(message.rejected), saving: false,
              expired: Boolean(message.expired || (!message.saved && !message.rejected && Array.isArray(message.timetable) && message.timetable.length)),
              applyError: String(message.applyError || '').slice(0, 500),
            })),
        }));
      const storedActiveId = localStorage.getItem(`${storageKey}-active`);
      activeConversationId = conversations.some(item => item.id === storedActiveId)
        ? storedActiveId
        : [...conversations].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0]?.id || '';
      saveConversations();
      return;
    }

    // Keep the previous single-thread chat available after this UI update.
    const old = JSON.parse(localStorage.getItem(oldStoragePrefix + user.userId) || '[]');
    if (Array.isArray(old) && old.length) {
      const messages = old.filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.text === 'string')
        .map(item => ({
          ...item,
          id: uid(),
          streaming: false,
          timetable: [],
          expired: Boolean(!item.saved && !item.rejected && Array.isArray(item.timetable) && item.timetable.length),
        }));
      const firstPrompt = messages.find(item => item.role === 'user')?.text;
      conversations = [{ id: uid(), title: conversationTitle(firstPrompt), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages }];
      activeConversationId = conversations[0].id;
      saveConversations();
    }
  } catch (error) {
    conversations = [];
    console.error('Unable to restore Pathwise AI conversations:', error);
  }
}

function setThemeButton() {
  const toolbar = $('#appToolbar');
  if (!toolbar) return;
  toolbar.classList.add('pathwise-toolbar');
  toolbar.insertAdjacentHTML('afterbegin', `<button class="pathwise-sidebar-toggle" id="sidebarToggle" type="button" aria-controls="side" aria-expanded="true" aria-label="Collapse sidebar" title="Collapse sidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M14 9l-3 3 3 3"/></svg></button>
    <div class="pathwise-topbar-brand"><b>Pathwise AI</b><span>Your Academic Companion at Air University</span></div>
    <span class="pathwise-service-status"><i aria-hidden="true"></i> Academic assistant</span>
    <button class="pathwise-clear-button" id="clearConversation" type="button" title="Clear all messages in this chat" aria-label="Clear chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg><span>Clear chat</span></button>`);
  const toggle = $('#sidebarToggle');
  toggle.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 760px)').matches) {
      document.body.classList.toggle('pathwise-mobile-nav-open');
      $('#sidebarScrim').hidden = !document.body.classList.contains('pathwise-mobile-nav-open');
    } else {
      document.body.classList.toggle('pathwise-collapsed');
    }
    syncSidebarToggle();
  });
  window.addEventListener('resize', () => {
    if (!window.matchMedia('(max-width: 760px)').matches) {
      document.body.classList.remove('pathwise-mobile-nav-open');
      $('#sidebarScrim').hidden = true;
    }
    syncSidebarToggle();
  }, { passive: true });
  syncSidebarToggle();
  $('#sidebarScrim').addEventListener('click', closeMobileSidebar);
  $('#clearConversation').addEventListener('click', clearConversation);
  $('#logout').classList.add('pathwise-logout');
}

function syncSidebarToggle() {
  const toggle = $('#sidebarToggle');
  if (!toggle) return;
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  const expanded = mobile
    ? document.body.classList.contains('pathwise-mobile-nav-open')
    : !document.body.classList.contains('pathwise-collapsed');
  const label = mobile ? (expanded ? 'Close sidebar' : 'Open sidebar') : (expanded ? 'Collapse sidebar' : 'Expand sidebar');
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('title', label);
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M${expanded ? '14 9l-3 3 3 3' : '10 9l3 3-3 3'}"/></svg>`;
}

function closeMobileSidebar() {
  const wasOpen = document.body.classList.contains('pathwise-mobile-nav-open');
  document.body.classList.remove('pathwise-mobile-nav-open');
  $('#sidebarScrim').hidden = true;
  syncSidebarToggle();
  if (wasOpen) $('#sidebarToggle')?.focus();
}

function renderSidebar() {
  const side = $('#side');
  if (!side || !user) return;
  side.innerHTML = `<div class="pathwise-sidebar-inner">
    <a class="pathwise-brand" href="/dashboard.html" aria-label="Pathwise AI, AU Path Pilot home">
      <span class="pathwise-brand-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M10 37V11h11c7 0 11 3.4 11 9.4 0 5.7-4.1 9.2-11 9.2h-3.6M24 37l8-7 7 7"/></svg></span>
      <span class="pathwise-brand-copy"><b>Pathwise AI</b><small>Air University</small></span>
    </a>
    <a class="pathwise-back-link" id="backToWorkspace" href="/dashboard.html" title="Back to your student workspace">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 18-6-6 6-6M8 12h12"/></svg><span>Back to workspace</span>
    </a>
    <button class="pathwise-new-chat" id="newChat" type="button" aria-label="New chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>New chat</span><kbd>Ctrl ⇧ O</kbd></button>
    <label class="pathwise-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><span class="sr-only">Search conversations</span><input id="conversationSearch" type="search" placeholder="Search conversations…" autocomplete="off"></label>
    <div class="pathwise-history-heading"><span>Recent</span><span id="conversationCount" aria-live="polite"></span></div>
    <div class="pathwise-conversation-list" id="conversationList" role="list" aria-label="Recent conversations"></div>
    <div class="pathwise-sidebar-bottom">
      <div class="pathwise-profile-avatar" aria-hidden="true">${esc((user.name || 'S').trim()[0] || 'S')}</div>
      <span class="pathwise-profile-copy"><b>${esc(user.name || 'Student')}</b><small>${esc(user.program || 'Air University')}${user.semester ? ` · Semester ${esc(user.semester)}` : ''}</small></span>
      <button class="pathwise-profile-menu" id="profileMenuButton" type="button" aria-label="Log out" title="Log out"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9"/></svg></button>
    </div>
  </div>`;
  $('#newChat').addEventListener('click', createConversation);
  $('#backToWorkspace').addEventListener('click', closeMobileSidebar);
  $('#conversationSearch').addEventListener('input', renderConversationList);
  $('#profileMenuButton').addEventListener('click', () => $('#logout').click());
  renderConversationList();
}

function renderConversationList() {
  const root = $('#conversationList');
  if (!root) return;
  const query = ($('#conversationSearch')?.value || '').trim().toLocaleLowerCase();
  const filtered = [...conversations].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).filter(item =>
    !query || item.title.toLocaleLowerCase().includes(query) || item.messages.some(message => message.text.toLocaleLowerCase().includes(query)));
  $('#conversationCount').textContent = conversations.length ? String(conversations.length) : '';
  root.innerHTML = filtered.map(item => `<div class="pathwise-conversation-row${item.id === activeConversationId ? ' is-active' : ''}" role="listitem">
    <button class="pathwise-conversation-select" type="button" data-open-chat="${esc(item.id)}" title="${esc(item.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.4-.8L4 20l1.5-4.1A7.5 7.5 0 1 1 20 11.5Z"/></svg><span>${esc(item.title)}</span></button>
    <button class="pathwise-delete-chat" type="button" data-delete-chat="${esc(item.id)}" aria-label="Delete conversation: ${esc(item.title)}" title="Delete conversation"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg></button>
  </div>`).join('') || `<p class="pathwise-empty-history">${query ? 'No matching conversations.' : 'Your conversations will appear here.'}</p>`;
  root.querySelectorAll('[data-open-chat]').forEach(button => button.addEventListener('click', () => {
    activeConversationId = button.dataset.openChat;
    saveConversations();
    closeMobileSidebar();
    render();
  }));
  root.querySelectorAll('[data-delete-chat]').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    deleteConversation(button.dataset.deleteChat);
  }));
}

function createConversation() {
  if (busy) return;
  const item = { id: uid(), title: 'New chat', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
  conversations.unshift(item);
  activeConversationId = item.id;
  saveConversations();
  closeMobileSidebar();
  render();
  $('#aiWish').focus();
}

function deleteConversation(id) {
  const item = conversations.find(conversation => conversation.id === id);
  if (!item || !window.confirm(`Delete “${item.title}”?`)) return;
  conversations = conversations.filter(conversation => conversation.id !== id);
  if (activeConversationId === id) activeConversationId = conversations[0]?.id || '';
  saveConversations();
  render();
}

function clearConversation() {
  const item = activeConversation();
  if (!item || !item.messages.length || busy) return;
  if (!window.confirm('Clear all messages in this conversation?')) return;
  item.messages = [];
  item.title = 'New chat';
  item.updatedAt = new Date().toISOString();
  saveConversations();
  render();
  $('#aiWish').focus();
}

function inlineMarkdown(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function markdown(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue; }
    if (lines[i].trim().startsWith('```')) {
      const language = lines[i].trim().slice(3).toLowerCase().replace(/[^a-z0-9_+-]/g, '').slice(0, 20);
      i++;
      const code = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      if (i < lines.length) i++;
      out.push(`<pre><button class="pathwise-copy-code" type="button" data-copy-code aria-label="Copy code"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg><span>Copy</span></button><code${language ? ` class="language-${language}"` : ''}>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(lines[i])) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(`<li>${inlineMarkdown(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`);
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(lines[i])) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(`<li>${inlineMarkdown(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))}</li>`);
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (/^#{1,3}\s+/.test(lines[i])) {
      const match = /^(#{1,3})\s+(.*)$/.exec(lines[i++]);
      const tag = `h${match[1].length + 2}`;
      out.push(`<${tag}>${inlineMarkdown(match[2])}</${tag}>`);
      continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !lines[i].trim().startsWith('```') && !/^\s*[-*]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i]) && !/^#{1,3}\s+/.test(lines[i])) paragraph.push(lines[i++]);
    out.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`);
  }
  return out.join('');
}

function renderMessage(message, index, messages) {
  const isUser = message.role === 'user';
  const body = message.streaming && !message.text
    ? '<div class="pathwise-markdown pathwise-streaming-text"><span class="pathwise-thinking"><i></i><i></i><i></i><span>Thinking</span></span></div>'
    : message.streaming
      ? `<div class="pathwise-markdown pathwise-streaming-text">${esc(message.text).replace(/\n/g, '<br>')}<span class="pathwise-stream-caret" aria-hidden="true"></span></div>`
      : `<div class="pathwise-markdown">${markdown(message.text)}</div>`;
  let html = `<article class="pathwise-message ${isUser ? 'pathwise-user-message' : 'pathwise-assistant-message'}${message.error ? ' is-error' : ''}" data-message-id="${esc(message.id)}">
    ${isUser ? '' : '<span class="pathwise-assistant-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M10 37V11h11c7 0 11 3.4 11 9.4 0 5.7-4.1 9.2-11 9.2h-3.6M24 37l8-7 7 7"/></svg></span>'}
    <div class="pathwise-message-content"><div class="pathwise-message-label">${isUser ? 'You' : 'Pathwise AI'}</div>${body}`;
  if (!isUser && message.note) html += `<p class="pathwise-note">${esc(message.note)}</p>`;
  if (!isUser && message.dropped?.length) html += `<p class="pathwise-note">Subjects to review: ${message.dropped.map(item => esc(`${item.code || ''} ${item.name || ''}`.trim())).join(', ')}</p>`;
  if (!isUser && message.saved) {
    html += '<p class="pathwise-note" role="status">Approved timetable changes were confirmed from your saved records.</p>';
  } else if (!isUser && message.rejected) {
    html += '<p class="pathwise-note" role="status">Proposal rejected. No timetable changes were submitted.</p>';
  } else if (!isUser && message.expired) {
    html += '<p class="pathwise-note" role="status">This preview expired when the conversation was restored. Ask for a fresh clash check before using a suggestion.</p>';
  } else if (!isUser && message.timetable?.length && !message.rejected) {
    const original = new Map(savedTimetable.map(section => [Number(section.subjectId), section]));
    const changes = message.timetable.filter(section =>
      original.get(Number(section.subjectId))?.sectionId !== Number(section.sectionId));
    html += `<section class="ai-schedule-card" aria-label="Temporary timetable change preview">
      <div class="ai-schedule-heading"><b>Review proposed changes</b><span class="ai-clash-status">Database-verified, zero clashes</span></div>
      ${changes.length ? changes.map(section => {
        const before = original.get(Number(section.subjectId));
        return `<div class="optimizer-change"><span>${esc(section.code)} ${esc(section.subjectName)}</span>
          <span>${before ? `Section ${esc(before.sectionLabel)}` : 'Not currently saved'}
          <i aria-hidden="true">→</i> <strong>Section ${esc(section.sectionLabel)}</strong></span></div>`;
      }).join('') : '<p class="muted">No section changes are needed.</p>'}
      <div class="ai-schedule-actions"><button class="btn" type="button" data-accept-ai="${index}" ${message.saving || busy ? 'disabled' : ''}>Accept Changes</button>
      <button class="btn soft" type="button" data-reject-ai="${index}" ${message.saving || busy ? 'disabled' : ''}>Reject Changes</button></div>
      ${message.applyError ? `<p class="pathwise-inline-error" role="alert">${esc(message.applyError)}</p>` : ''}</section>`;
  }
  if (!isUser && !message.streaming) {
    html += `<div class="pathwise-message-actions" aria-label="Message actions">
      <button type="button" data-copy-message="${esc(message.id)}" aria-label="Copy response" title="Copy response"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button>
      <button type="button" data-regenerate="${esc(message.id)}" aria-label="Regenerate response" title="Regenerate response" ${busy ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.4-3"/></svg></button>
      <button type="button" data-feedback="up" data-message="${esc(message.id)}" aria-label="Helpful response" aria-pressed="${message.feedback === 'up'}" title="Helpful"><svg viewBox="0 0 24 24"><path d="M7 10v11H4V10h3Zm0 0 4-7 1 .5c1 .6 1.5 1.8 1.2 3L12.5 10H19a2 2 0 0 1 1.9 2.6l-2 7A2 2 0 0 1 17 21H7"/></svg></button>
      <button type="button" data-feedback="down" data-message="${esc(message.id)}" aria-label="Unhelpful response" aria-pressed="${message.feedback === 'down'}" title="Not helpful"><svg viewBox="0 0 24 24"><path d="M7 14V3H4v11h3Zm0 0 4 7 1-.5c1-.6 1.5-1.8 1.2-3L12.5 14H19a2 2 0 0 0 1.9-2.6l-2-7A2 2 0 0 0 17 3H7"/></svg></button>
    </div>`;
  }
  const suggestions = !isUser && !message.streaming && index === messages.length - 1 ? message.suggestions || [] : [];
  if (suggestions.length) html += `<div class="pathwise-followups" aria-label="Suggested follow-up questions">${suggestions.map(suggestion => `<button type="button" data-prompt="${esc(suggestion)}">${esc(suggestion)}</button>`).join('')}</div>`;
  return html + '</div></article>';
}

function render() {
  renderConversationList();
  const conversation = activeConversation();
  const messages = conversation?.messages || [];
  const welcome = $('#welcome'), thread = $('#aiThread');
  welcome.hidden = Boolean(messages.length);
  thread.hidden = !messages.length;
  $('#clearConversation').disabled = !messages.length || busy;
  if (!messages.length) {
    $('#welcomeHeading').textContent = user?.name ? `What can I help you with today, ${user.name.split(/\s+/)[0]}?` : 'What can I help you with today?';
  }
  thread.innerHTML = messages.map((message, index) => renderMessage(message, index, messages)).join('');
  const known = messages.flatMap(message => message.timetable || []);
  bindPills(thread, known);
  thread.querySelectorAll('[data-prompt]').forEach(button => button.addEventListener('click', () => submitPrompt(button.dataset.prompt)));
  thread.querySelectorAll('[data-accept-ai]').forEach(button => button.addEventListener('click', async () => applyTimetable(Number(button.dataset.acceptAi))));
  thread.querySelectorAll('[data-reject-ai]').forEach(button => button.addEventListener('click', () => rejectTimetable(Number(button.dataset.rejectAi))));
  thread.scrollTop = thread.scrollHeight;
  $('#askAiButton').disabled = busy || !$('#aiWish').value.trim();
  $('#aiWish').disabled = busy;
  const mobileNav = window.matchMedia('(max-width: 760px)').matches;
  syncSidebarToggle();
}

function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    const latest = activeConversation()?.messages.at(-1);
    const thread = $('#aiThread');
    const article = latest?.streaming && thread ? [...thread.querySelectorAll('[data-message-id]')].find(node => node.dataset.messageId === latest.id) : null;
    if (article) {
      const content = article.querySelector('.pathwise-message-content');
      let body = content?.querySelector('.pathwise-markdown');
      if (content && !body) {
        body = document.createElement('div');
        body.className = 'pathwise-markdown pathwise-streaming-text';
        content.appendChild(body);
      }
      if (body) body.innerHTML = latest.text ? `${esc(latest.text).replace(/\n/g, '<br>')}<span class="pathwise-stream-caret" aria-hidden="true"></span>` : '<span class="pathwise-thinking"><i></i><i></i><i></i><span>Thinking</span></span>';
      thread.scrollTop = thread.scrollHeight;
      return;
    }
    render();
  });
}

function submitPrompt(prompt) {
  if (busy) return;
  $('#aiWish').value = prompt;
  $('#aiWish').focus();
  $('#aiForm').requestSubmit();
}

function parseSseBlock(block, onEvent) {
  let event = 'message';
  const data = [];
  block.split(/\r?\n/).forEach(line => {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  });
  if (!data.length) return;
  let payload;
  try { payload = JSON.parse(data.join('\n')); }
  catch (error) { console.error('Unable to parse assistant stream event:', error); return; }
  onEvent(event, payload);
}

async function requestAssistant(prompt, priorMessages, conversation) {
  const assistant = { id: uid(), role: 'assistant', text: '', streaming: true, suggestions: [], timetable: [], dropped: [] };
  conversation.messages.push(assistant);
  busy = true;
  $('#aiWish').value = '';
  $('#aiWish').style.height = 'auto';
  render();
  try {
    const response = await fetch('/api/ai-chat/stream', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: prompt, history: priorMessages.slice(-12), selectedSubjectIds: [...picked], sectionChoices: choices }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'The Academic Assistant could not answer right now.');
    }
    if (!response.body) throw new Error('Streaming is unavailable in this browser. Please reload the page and try again.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '', completed = false;
    const onEvent = (event, data) => {
      if (event === 'delta' && typeof data.text === 'string') {
        assistant.text += data.text;
        queueRender();
      } else if (event === 'complete') {
        Object.assign(assistant, data, { id: assistant.id, role: 'assistant', streaming: false, text: String(data.answer || assistant.text || '') });
        completed = true;
        conversation.updatedAt = new Date().toISOString();
        saveConversations();
        render();
      } else if (event === 'error') throw new Error(data.message || 'The Academic Assistant could not answer right now.');
    };
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '');
        parseSseBlock(block, onEvent);
      }
      if (done) break;
    }
    if (buffer.trim()) parseSseBlock(buffer, onEvent);
    if (!completed) throw new Error('The Academic Assistant stream ended before the response was complete.');
  } catch (error) {
    assistant.streaming = false;
    assistant.error = true;
    assistant.text = error instanceof TypeError && /fetch|network|load/i.test(error.message || '')
      ? 'I lost the connection to AU Path Pilot while sending that message. Check your connection and try again.'
      : error.message || 'Something went wrong. Please try again.';
    saveConversations();
    render();
  } finally {
    busy = false;
    conversation.updatedAt = new Date().toISOString();
    saveConversations();
    render();
    $('#aiWish').focus();
  }
}

async function sendMessage(text) {
  const prompt = String(text || '').trim().slice(0, 1200);
  if (!prompt || busy) return;
  let conversation = activeConversation();
  if (!conversation) {
    conversation = { id: uid(), title: 'New chat', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
    conversations.unshift(conversation);
    activeConversationId = conversation.id;
  }
  const priorMessages = conversation.messages.map(message => ({ role: message.role, text: message.text }));
  conversation.messages.push({ id: uid(), role: 'user', text: prompt });
  if (conversation.title === 'New chat') conversation.title = conversationTitle(prompt);
  conversation.updatedAt = new Date().toISOString();
  saveConversations();
  requestAssistant(prompt, priorMessages, conversation);
}

function regenerateMessage(id) {
  if (busy) return;
  const conversation = activeConversation();
  if (!conversation) return;
  const assistantIndex = conversation.messages.findIndex(message => message.id === id);
  const userIndex = conversation.messages.slice(0, assistantIndex).map(message => message.role).lastIndexOf('user');
  if (assistantIndex < 0 || userIndex < 0) return;
  const prompt = conversation.messages[userIndex].text;
  const prior = conversation.messages.slice(0, userIndex).map(message => ({ role: message.role, text: message.text }));
  conversation.messages = conversation.messages.slice(0, userIndex + 1);
  saveConversations();
  requestAssistant(prompt, prior, conversation);
}

async function applyTimetable(index) {
  const conversation = activeConversation();
  const message = conversation?.messages[index];
  if (!message || busy || message.saving || message.saved || message.rejected) return;
  message.saving = true;
  message.applyError = '';
  render();
  try {
    const dropped = new Set((message.dropped || []).map(item => Number(item.subjectId)));
    const subjectIds = message.subjectIds.filter(id => !dropped.has(Number(id)));
    const sectionChoices = Object.fromEntries(message.timetable.map(section => [section.subjectId, section.sectionId]));
    const preview = await api('/preview-clashes', { method: 'POST', body: { subjectIds, sectionChoices } });
    if (preview.status !== 'ClashFree') throw new Error('This schedule now conflicts with timetable records. Ask Pathwise AI to find another option.');
    const saved = await api('/accept-timetable-suggestion', { method: 'POST', body: { subjectIds, sectionChoices } });
    if (saved.status !== 'ClashFree') throw new Error('The backend could not confirm a clash-free save. Please review your timetable.');
    const persistedTimetable = await api('/my-timetable');
    const persisted = new Map(persistedTimetable.map(section => [Number(section.subjectId), Number(section.sectionId)]));
    if (persisted.size !== saved.selected.length ||
        saved.selected.some(section => persisted.get(Number(section.subjectId)) !== Number(section.sectionId))) {
      throw new Error('The database could not confirm the approved timetable. Please retry.');
    }
    savedTimetable = persistedTimetable;
    message.saved = true;
    message.timetable = [];
    message.applyError = '';
    try {
      localStorage.setItem('au-path-pilot-timetable-updated', JSON.stringify({ userId: user.userId, updatedAt: Date.now() }));
    } catch (error) {
      console.error('Unable to notify other tabs about the saved timetable:', error);
    }
  } catch (error) { message.applyError = error.message; }
  finally { message.saving = false; }
  saveConversations();
  render();
}

function rejectTimetable(index) {
  const message = activeConversation()?.messages[index];
  if (!message || message.saving || message.saved) return;
  message.timetable = [];
  message.rejected = true;
  message.applyError = '';
  saveConversations();
  render();
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    button.classList.add('is-copied');
    const label = button.querySelector('span');
    if (label) label.textContent = 'Copied';
    window.setTimeout(() => { button.classList.remove('is-copied'); if (label?.isConnected) label.textContent = 'Copy'; }, 1400);
  } catch { button.title = 'Copy is unavailable in this browser'; }
}

$('#aiThread').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-copy-code')) {
    const code = button.closest('pre')?.querySelector('code')?.textContent || '';
    copyText(code, button);
  } else if (button.dataset.copyMessage) {
    const message = activeConversation()?.messages.find(item => item.id === button.dataset.copyMessage);
    if (message) copyText(message.text, button);
  } else if (button.dataset.regenerate) regenerateMessage(button.dataset.regenerate);
  else if (button.dataset.feedback) {
    const message = activeConversation()?.messages.find(item => item.id === button.dataset.message);
    if (message) { message.feedback = message.feedback === button.dataset.feedback ? '' : button.dataset.feedback; saveConversations(); render(); }
  }
});

$('#aiForm').addEventListener('submit', event => { event.preventDefault(); sendMessage($('#aiWish').value); });
$('#aiWish').addEventListener('input', event => {
  event.target.style.height = 'auto';
  event.target.style.height = `${Math.min(event.target.scrollHeight, 220)}px`;
  $('#askAiButton').disabled = busy || !event.target.value.trim();
});
$('#aiWish').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  if (event.isComposing || event.keyCode === 229) return;
  $('#aiForm').requestSubmit();
});
$('#welcomePrompts').addEventListener('click', event => {
  const button = event.target.closest('[data-prompt]');
  if (button) submitPrompt(button.dataset.prompt);
});
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'o') {
    event.preventDefault();
    createConversation();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (window.matchMedia('(max-width: 760px)').matches && !document.body.classList.contains('pathwise-mobile-nav-open')) {
      document.body.classList.add('pathwise-mobile-nav-open');
      $('#sidebarScrim').hidden = false;
      syncSidebarToggle();
    }
    $('#conversationSearch').focus();
  }
  if (event.key === 'Escape') closeMobileSidebar();
});

(async () => {
  user = await boot('student');
  if (!user) return;
  storageKey = storagePrefix + user.userId;
  try {
    const firstVisitKey = `au-pathwise-ai-first-visit-${user.userId}`;
    if (localStorage.getItem(firstVisitKey) !== '1') {
      document.body.classList.add('pathwise-first-visit');
      localStorage.setItem(firstVisitKey, '1');
    }
  } catch (error) { console.error('Unable to save the Pathwise AI first-visit marker:', error); }
  loadConversations();
  setThemeButton();
  renderSidebar();
  render();
  try {
    const [selection, currentTimetable] = await Promise.all([api('/selection'), api('/my-timetable')]);
    savedTimetable = currentTimetable;
    selection.forEach(selection => {
      picked.add(Number(selection.subjectId));
      if (selection.sectionId) choices[selection.subjectId] = selection.sectionId;
    });
    render();
  } catch (error) { console.error('Unable to load the student’s selected courses:', error); }
})();
