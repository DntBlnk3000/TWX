import { renderMarkdown } from './md.js';

const TZ = 'America/Chicago';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $app = document.getElementById('app');

const S = {
  snap: null,
  owner: 'Micah',
  f: { jobStatus: 'active', todoJob: 'all', showDone: false, contactJob: '', contactQ: '', taskFreq: 'all', skillStatus: 'all', skillJob: '', skillTool: '', skillQ: '' },
  skillDetail: null,
  focusSel: null,
};

/* ---------- icons ---------- */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  jobs: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2"/><path d="M3 13h18"/>',
  todos: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2.2.7 3.5 2.6 3.5 5.5"/>',
  tasks: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
  logout: '<path d="M9 4H5a2 2 0 00-2 2v12a2 2 0 002 2h4"/><path d="M16 8l4 4-4 4M20 12H9"/>',
  book: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 19V5"/>',
  skills: '<path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z"/>',
  download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/>',
  upload: '<path d="M12 15V3m0 0l-4 4m4-4l4 4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ---------- dates & formatting ---------- */
const fmtParts = (opts, d = new Date()) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...opts }).format(d);
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dateObj = (s) => new Date(s + 'T12:00:00Z');
const addDays = (s, n) => {
  const d = dateObj(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fmtDate = (s, withYear = false) =>
  s ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }).format(dateObj(s)) : '';
const fmtDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return fmtParts({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, d);
};
const money = (n, compact = false) => {
  if (n === null || n === undefined) return '—';
  if (compact) {
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: compact ? 0 : 2 }).format(n);
};
const pct = (n) => `${Math.round((n ?? 0) * 10) / 10}%`;

/* ---------- api ---------- */
async function api(method, path, body) {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/login')) {
    showLogin();
    throw new Error('Signed out');
  }
  if (!res.ok) throw new Error([data.error || res.statusText, ...(data.details || [])].join(': '));
  return data;
}

let toastTimer;
function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  el.innerHTML = `<div class="toast ${isErr ? 'err' : ''}" role="status">${esc(msg)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.innerHTML = ''), isErr ? 6000 : 3000);
}

async function refresh({ quiet = false } = {}) {
  const snap = await api('GET', '/snapshot');
  const changed = JSON.stringify(snap.jobs) + JSON.stringify(snap.todos) + JSON.stringify(snap.suggestions) + JSON.stringify(snap.contacts) + JSON.stringify(snap.recurring_tasks) + JSON.stringify(snap.skills) + JSON.stringify(snap.runs);
  const prev = S.sig;
  S.snap = snap;
  S.sig = changed;
  if (quiet && prev === changed) return;
  if (quiet && (document.querySelector('.backdrop') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''))) return;
  render();
}

async function mutate(fn, okMsg) {
  try {
    const r = await fn();
    await refresh();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(e.message, true);
    return null;
  }
}

/* ---------- lookups ---------- */
const jobs = () => S.snap?.jobs || [];
const jobById = (id) => jobs().find((j) => j.id === Number(id));
const jobByNumber = (n) => jobs().find((j) => j.number.toLowerCase() === String(n).toLowerCase());
const jobTag = (t) => (t.job_number ? `<span class="tag job">${esc(t.job_number)}</span>` : `<span class="tag">General</span>`);
const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function dueTag(t) {
  if (!t.due_date) return '';
  const today = todayStr();
  if (t.done) return `<span class="tag">${esc(fmtDate(t.due_date))}</span>`;
  if (t.due_date < today) return `<span class="tag red">Overdue · ${esc(fmtDate(t.due_date))}</span>`;
  if (t.due_date === today) return `<span class="tag amber">Today</span>`;
  if (t.due_date === addDays(today, 1)) return `<span class="tag blue">Tomorrow</span>`;
  return `<span class="tag">${esc(fmtDate(t.due_date))}</span>`;
}

const STATUS_LABEL = { active: 'Active', closeout: 'Closeout', upcoming: 'Upcoming', done: 'Done' };
const statusTag = (s) => `<span class="tag ${s === 'active' ? 'green' : s === 'closeout' ? 'amber' : s === 'upcoming' ? 'blue' : ''}">${STATUS_LABEL[s] || s}</span>`;
const RUN_LABEL = { queued: 'Queued', sent: 'Sent to bot', running: 'Running', succeeded: 'Succeeded', failed: 'Failed', delivery_failed: 'Not delivered', not_configured: 'No webhook', cancelled: 'Cancelled' };
const RUN_COLOR = { queued: '', sent: 'blue', running: 'amber', succeeded: 'green', failed: 'red', delivery_failed: 'red', not_configured: 'amber', cancelled: '' };
const runTag = (s) => `<span class="tag ${RUN_COLOR[s] || ''}">${esc(RUN_LABEL[s] || s)}</span>`;

/* ---------- routing ---------- */
function route() {
  const h = decodeURIComponent(location.hash.replace(/^#/, '') || '/');
  const parts = h.split('/').filter(Boolean);
  return { name: parts[0] || 'home', arg: parts[1] };
}

/* ---------- components ---------- */
function todoRow(t, { showJob = true } = {}) {
  return `<div class="todo ${t.done ? 'done' : ''}">
    <button class="check p-${esc(t.priority)}" data-act="toggle-todo" data-id="${t.id}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}"><span>${icon('check')}</span></button>
    <button class="todo-body" data-act="edit-todo" data-id="${t.id}">
      <span class="t-title">${esc(t.title)}</span>
      <span class="t-meta">${showJob ? jobTag(t) : ''}${dueTag(t)}${t.priority === 'high' ? '<span class="tag red">High</span>' : t.priority === 'low' ? '<span class="tag">Low</span>' : ''}${t.assignee ? `<span class="tag blue">${esc(t.assignee)}</span>` : ''}${t.notes ? '<span class="tag">Notes</span>' : ''}</span>
    </button>
    ${t.done ? `<button class="btn sm ghost todo-skill-btn" data-act="todo-to-skill" data-id="${t.id}" title="Save as skill">${icon('skills')}<span class="only-wide">Save as skill</span></button>` : ''}
  </div>`;
}

function groupedTodos(list, opts) {
  const today = todayStr();
  const open = list.filter((t) => !t.done);
  const groups = [
    ['Overdue', open.filter((t) => t.due_date && t.due_date < today), 'red'],
    ['Today', open.filter((t) => t.due_date === today), ''],
    ['Upcoming', open.filter((t) => t.due_date && t.due_date > today), ''],
    ['No date', open.filter((t) => !t.due_date), ''],
  ].filter((g) => g[1].length);
  return groups.map(([label, items, cls]) => `<div class="group-title ${cls}">${label} · ${items.length}</div>${items.map((t) => todoRow(t, opts)).join('')}`).join('');
}

function quickAdd(jobId, { selectJob = false, today = false } = {}) {
  return `<form class="quick" data-form="quick-todo" data-job="${jobId ?? ''}" data-today="${today ? '1' : ''}">
    <input type="text" name="title" placeholder="${today ? 'Add a to-do for today…' : 'Add a to-do…'}" autocomplete="off" enterkeyhint="done" aria-label="New to-do title">
    ${selectJob ? `<select name="job" style="max-width:150px" aria-label="Job"><option value="">General</option>${jobs().filter((j) => j.status !== 'done').map((j) => `<option value="${j.id}">${esc(j.number)}</option>`).join('')}</select>` : ''}
    <button class="btn primary" type="submit" aria-label="Add to-do">${icon('plus')}<span class="only-wide">Add</span></button>
  </form>`;
}

function suggCard(s) {
  return `<div class="sugg">
    <div>
      <div style="font-weight:650">${esc(s.title)}</div>
      ${s.notes ? `<div class="muted small" style="margin-top:2px">${esc(s.notes)}</div>` : ''}
      <div class="t-meta" style="margin-top:6px">${jobTag(s)}${dueTag(s)}${s.priority === 'high' ? '<span class="tag red">High</span>' : ''}${s.assignee ? `<span class="tag blue">${esc(s.assignee)}</span>` : ''}</div>
      ${s.source ? `<div class="src" style="margin-top:6px">Suggested by ${esc(s.source)} · ${esc(fmtDateTime(s.created_at))}</div>` : ''}
    </div>
    <div class="actions">
      <button class="btn primary sm" data-act="accept-sugg" data-id="${s.id}">${icon('plus')} Add</button>
      <button class="btn sm" data-act="dismiss-sugg" data-id="${s.id}">Dismiss</button>
    </div>
  </div>`;
}

function suggList(list, emptyMsg) {
  if (!list.length) return `<div class="empty">${emptyMsg}</div>`;
  return `<div class="list">${list.map(suggCard).join('')}</div>`;
}

function jobCard(j, compact = false) {
  const od = j.overdue_todos;
  const bar = `<div class="bar ${compact ? '' : 'grow'} ${j.percent_complete >= 100 ? 'done' : ''}"><i style="width:${Math.min(100, j.percent_complete)}%"></i></div>`;
  return `<a class="card job-card ${compact ? 'compact' : ''}" href="#/jobs/${encodeURIComponent(j.number)}">
    <div class="row between"><span class="num">${esc(j.number)}</span>${compact ? `<span class="pct">${pct(j.percent_complete)}</span>` : j.status !== 'active' ? statusTag(j.status) : ''}</div>
    <div class="name">${esc(j.name)}</div>
    ${compact ? bar : `<div class="row">${bar}<span class="pct">${pct(j.percent_complete)}</span></div>`}
    <div class="foot">
      <span>${money(j.contract_value, true)}</span>
      ${compact && j.status !== 'active' ? statusTag(j.status) : ''}
      <span class="right row" style="gap:6px">
        ${od ? `<span class="tag red">${od} overdue</span>` : ''}
        ${j.open_todos ? `<span class="tag">${j.open_todos} to-do${j.open_todos > 1 ? 's' : ''}</span>` : ''}
        ${j.pending_suggestions ? `<span class="tag job">${j.pending_suggestions} suggested</span>` : ''}
      </span>
    </div>
  </a>`;
}

function runRow(r) {
  const prefix = r.kind === 'schedule' ? 'Schedule change · ' : r.kind === 'skill' ? 'Skill · ' : '';
  return `<button class="row-item" data-act="open-run" data-id="${r.id}">
    <div class="grow">
      <div style="font-weight:650" class="ellipsis">${prefix}${esc(r.task_title)}</div>
      <div class="muted small ellipsis">${esc(r.requested_by || 'unknown')} · ${esc(fmtDateTime(r.created_at))}${r.result ? ' · ' + esc(r.result.replace(/[*#`>_-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)) : ''}</div>
    </div>${runTag(r.status)}
  </button>`;
}

/* ---------- views ---------- */
function viewDashboard() {
  const { snap } = S;
  const today = todayStr();
  const active = jobs().filter((j) => j.status === 'active' || j.status === 'closeout');
  const open = snap.todos.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due_date && t.due_date < today);
  const dueToday = open.filter((t) => t.due_date === today);
  const focus = [...overdue, ...dueToday];
  const sugg = snap.suggestions;
  const runs = snap.runs.filter((r) => r.kind === 'run' || r.kind === 'skill').slice(0, 6);
  const hour = Number(fmtParts({ hour: 'numeric', hourCycle: 'h23' }));
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return `
    ${topbar(`${greet}, ${esc(S.owner)}`, fmtParts({ weekday: 'long', month: 'long', day: 'numeric' }))}
    <div class="stats">
      <a class="card stat" href="#/jobs"><div class="num">${jobs().filter((j) => j.status === 'active').length}</div><div class="lbl">Active jobs</div></a>
      <a class="card stat ${overdue.length ? 'warn' : ''}" href="#/todos"><div class="num">${overdue.length}</div><div class="lbl">Overdue to-dos</div></a>
      <a class="card stat" href="#/todos"><div class="num">${dueToday.length}</div><div class="lbl">Due today</div></a>
      <a class="card stat ${sugg.length ? 'hot' : ''}" href="#/todos"><div class="num">${sugg.length}</div><div class="lbl">Suggestions</div></a>
    </div>
    <section class="section">
      <div class="card-head"><h2>Active jobs</h2><a class="link-btn" href="#/jobs">All jobs</a></div>
      <div class="job-grid dash">${active.map((j) => jobCard(j, true)).join('') || '<div class="card empty">No active jobs.</div>'}</div>
    </section>
    <div class="cols">
      <div>
        <section class="section">
          <div class="card-head"><h2>Today &amp; overdue</h2><a class="link-btn" href="#/todos">All to-dos</a></div>
          <div class="card">${quickAdd(null, { today: true })}${focus.length ? `<div class="list">${focus.map((t) => todoRow(t)).join('')}</div>` : `<div class="empty">Nothing due today. Nice.</div>`}</div>
        </section>
        <section class="section">
          <div class="card-head"><h2>Suggested by bots</h2></div>
          <div class="card">${suggList(sugg.slice(0, 6), 'No pending suggestions.')}${sugg.length > 6 ? `<div class="empty"><a href="#/todos">+${sugg.length - 6} more in To-dos</a></div>` : ''}</div>
        </section>
      </div>
      <div>
        <section class="section">
          <div class="card-head"><h2>Recent bot runs</h2><a class="link-btn" href="#/tasks">Tasks</a></div>
          <div class="card">${runs.length ? `<div class="list">${runs.map(runRow).join('')}</div>` : `<div class="empty">No runs yet. Use “Run now” on a recurring task.</div>`}</div>
        </section>
      </div>
    </div>`;
}

function topbar(title, sub, actions = '', back = '') {
  return `<div class="topbar">${back}<div class="grow"><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${actions}<button class="btn icon ghost only-narrow" data-act="menu" aria-label="Menu">${icon('more')}</button></div>`;
}

function viewJobs() {
  const counts = {};
  for (const j of jobs()) counts[j.status] = (counts[j.status] || 0) + 1;
  const list = S.f.jobStatus === 'all' ? jobs() : jobs().filter((j) => j.status === S.f.jobStatus);
  const chip = (k, label, n) => `<button class="chip ${S.f.jobStatus === k ? 'on' : ''}" data-act="job-status" data-v="${k}">${label} <span class="n">${n}</span></button>`;
  return `${topbar('Jobs', `${jobs().length} total`, `<button class="btn primary" data-act="new-job">${icon('plus')} New job</button>`)}
    <div class="chips">${chip('active', 'Active', counts.active || 0)}${chip('closeout', 'Closeout', counts.closeout || 0)}${chip('upcoming', 'Upcoming', counts.upcoming || 0)}${chip('done', 'Done', counts.done || 0)}${chip('all', 'All', jobs().length)}</div>
    <div class="job-grid wide">${list.map(jobCard).join('') || '<div class="card empty" style="grid-column:1/-1">No jobs here.</div>'}</div>`;
}

function viewJob(number) {
  const j = jobByNumber(number);
  if (!j) return `${topbar('Job not found', '', '', `<a class="btn icon ghost" href="#/jobs" aria-label="Back">${icon('back')}</a>`)}<div class="card empty">No job “${esc(number)}”.</div>`;
  const todos = S.snap.todos.filter((t) => t.job_id === j.id);
  const sugg = S.snap.suggestions.filter((s) => s.job_id === j.id);
  const contacts = S.snap.contacts.filter((c) => c.job_ids.includes(j.id));
  const tasks = S.snap.recurring_tasks.filter((t) => t.job_id === j.id);
  const done = todos.filter((t) => t.done);
  const today = todayStr();
  const dropUrl = j.dropbox_path ? (/^https?:/.test(j.dropbox_path) ? j.dropbox_path : 'https://www.dropbox.com/home' + (j.dropbox_path.startsWith('/') ? '' : '/') + encodeURI(j.dropbox_path)) : '';
  const procoreUrl = j.procore_url && /^https?:/.test(j.procore_url) ? j.procore_url : '';
  const kd = j.key_dates.slice().sort((a, b) => a.date.localeCompare(b.date));
  return `
    ${topbar(esc(j.name), `${esc(j.number)} · ${statusTag(j.status)}${j.location ? ' · ' + esc(j.location) : ''}`, `<button class="btn" data-act="edit-job" data-id="${j.id}">${icon('edit')}<span class="only-wide">Edit</span></button>`, `<a class="btn icon ghost" href="#/jobs" aria-label="Back to jobs">${icon('back')}</a>`)}
    <div class="card pad section">
      <div class="row between" style="margin-bottom:8px"><span class="muted small">Percent complete</span><span class="pct" style="font-size:20px">${pct(j.percent_complete)}</span></div>
      <div class="bar big ${j.percent_complete >= 100 ? 'done' : ''}"><i style="width:${Math.min(100, j.percent_complete)}%"></i></div>
      <div class="row between wrap" style="margin-top:12px"><div><div class="muted small">Contract value</div><div style="font-weight:750;font-size:20px">${money(j.contract_value)}</div></div>
      <div style="text-align:right"><div class="muted small">Open to-dos</div><div style="font-weight:750;font-size:20px">${j.open_todos}${j.overdue_todos ? ` <span class="tag red">${j.overdue_todos} overdue</span>` : ''}</div></div></div>
    </div>
    <div class="cols">
      <div>
        ${sugg.length ? `<section class="section"><div class="card-head"><h2>Suggested</h2><span class="tag job">${sugg.length}</span></div><div class="card">${suggList(sugg, '')}</div></section>` : ''}
        <section class="section">
          <div class="card-head"><h2>To-dos</h2></div>
          <div class="card">${quickAdd(j.id)}${todos.some((t) => !t.done) ? `<div class="list">${groupedTodos(todos, { showJob: false })}</div>` : '<div class="empty">No open to-dos for this job.</div>'}
          ${done.length ? `<div style="padding:4px 16px;border-top:1px solid var(--border)"><button class="link-btn" data-act="toggle-done-list">${S.f.showDone ? 'Hide' : 'Show'} completed (${done.length})</button></div>${S.f.showDone ? `<div class="list">${done.map((t) => todoRow(t, { showJob: false })).join('')}</div>` : ''}` : ''}
          </div>
        </section>
      </div>
      <div>
        <section class="section">
          <div class="card-head"><h2>Details</h2></div>
          <div class="card"><dl class="kv" style="padding-top:12px">
            <dt>GC / customer</dt><dd>${j.gc ? esc(j.gc) : '<span class="muted">—</span>'}</dd>
            <dt>Location</dt><dd>${j.location ? esc(j.location) : '<span class="muted">—</span>'}</dd>
            <dt>Key dates</dt><dd>${kd.length ? kd.map((k) => `<div>${esc(k.label || 'Date')}: <strong>${esc(fmtDate(k.date, true))}</strong></div>`).join('') : '<span class="muted">—</span>'}</dd>
            <dt>Dropbox</dt><dd>${j.dropbox_path ? `<div style="overflow-wrap:anywhere">${esc(j.dropbox_path)}</div><div class="row" style="margin-top:6px"><button class="btn sm" data-act="copy" data-v="${esc(j.dropbox_path)}">${icon('copy')} Copy path</button><a class="btn sm" href="${esc(dropUrl)}" target="_blank" rel="noopener">Open</a></div>` : '<span class="muted">—</span>'}</dd>
            <dt>Procore</dt><dd>${j.procore_url ? (procoreUrl ? `<a class="btn sm" href="${esc(procoreUrl)}" target="_blank" rel="noopener">Open in Procore</a>` : esc(j.procore_url)) : '<span class="muted">—</span>'}</dd>
            <dt>Notes</dt><dd>${j.notes ? `<div class="md">${renderMarkdown(j.notes)}</div>` : '<span class="muted">—</span>'}</dd>
          </dl></div>
        </section>
        <section class="section">
          <div class="card-head"><h2>Contacts</h2><button class="btn sm" data-act="new-contact" data-job="${j.id}">${icon('plus')} Add</button></div>
          <div class="card">${contacts.length ? `<div class="list">${contacts.map(contactRow).join('')}</div>` : '<div class="empty">No contacts tagged to this job.</div>'}</div>
        </section>
        ${tasks.length ? `<section class="section"><div class="card-head"><h2>Recurring tasks</h2></div><div class="card"><div class="list">${tasks.map((t) => `<a class="row-item" href="#/tasks"><div class="grow"><div style="font-weight:650">${esc(t.title)}</div><div class="muted small">${esc(t.schedule?.description || 'Not scheduled')}</div></div>${t.is_example ? '<span class="tag example">Example</span>' : ''}</a>`).join('')}</div></div></section>` : ''}
        <div class="muted small" style="text-align:center;margin-top:-6px">${j.id ? `Job #${j.id} · bots can use “${esc(j.number)}” as the job key` : ''}</div>
      </div>
    </div>`;
}

function viewTodos() {
  const f = S.f.todoJob;
  let list = S.snap.todos;
  if (f === 'general') list = list.filter((t) => !t.job_id);
  else if (f !== 'all') list = list.filter((t) => t.job_id === Number(f));
  let sugg = S.snap.suggestions;
  if (f === 'general') sugg = sugg.filter((s) => !s.job_id);
  else if (f !== 'all') sugg = sugg.filter((s) => s.job_id === Number(f));
  const open = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done);
  const countFor = (pred) => S.snap.todos.filter((t) => !t.done && pred(t)).length;
  const chip = (k, label, n) => `<button class="chip ${String(f) === String(k) ? 'on' : ''}" data-act="todo-job" data-v="${k}">${esc(label)} <span class="n">${n}</span></button>`;
  const jobChips = jobs().filter((j) => j.status !== 'done').map((j) => chip(j.id, j.number, countFor((t) => t.job_id === j.id))).join('');
  const jobId = f === 'all' || f === 'general' ? null : Number(f);
  return `${topbar('To-dos', `${S.snap.summary.open_todos} open`, `<button class="btn primary only-wide" data-act="new-todo">${icon('plus')} New to-do</button>`)}
    <div class="chips">${chip('all', 'All', countFor(() => true))}${chip('general', 'General', countFor((t) => !t.job_id))}${jobChips}</div>
    ${sugg.length ? `<section class="section"><div class="card-head"><h2>Suggested</h2><span class="tag job">${sugg.length}</span></div><div class="card">${suggList(sugg, '')}</div></section>` : ''}
    <div class="card">
      ${quickAdd(jobId, { selectJob: f === 'all' })}
      ${open.length ? `<div class="list">${groupedTodos(list, { showJob: f === 'all' })}</div>` : '<div class="empty">All clear. Add something above.</div>'}
      ${done.length ? `<div style="padding:4px 16px;border-top:1px solid var(--border)"><button class="link-btn" data-act="toggle-done-list">${S.f.showDone ? 'Hide' : 'Show'} completed (${done.length})</button></div>${S.f.showDone ? `<div class="list">${done.map((t) => todoRow(t, { showJob: f === 'all' })).join('')}</div>` : ''}` : ''}
    </div>`;
}

function contactRow(c) {
  return `<div class="contact-row">
    <button class="row-item" data-act="edit-contact" data-id="${c.id}">
      <span class="avatar">${esc(initials(c.name))}</span>
      <span class="grow"><div style="font-weight:650" class="ellipsis">${esc(c.name)}</div>
      <div class="muted small ellipsis">${esc([c.role, c.company].filter(Boolean).join(' · ') || c.email || c.phone || '')}</div>
      ${c.jobs.length ? `<div class="t-meta" style="margin-top:4px">${c.jobs.slice(0, 4).map((j) => `<span class="tag job">${esc(j.number)}</span>`).join('')}${c.jobs.length > 4 ? `<span class="tag">+${c.jobs.length - 4}</span>` : ''}</div>` : ''}</span>
    </button>
    <div class="acts">${c.phone ? `<a class="btn icon sm" href="tel:${esc(c.phone)}" aria-label="Call ${esc(c.name)}">${icon('phone')}</a>` : ''}${c.email ? `<a class="btn icon sm" href="mailto:${esc(c.email)}" aria-label="Email ${esc(c.name)}">${icon('mail')}</a>` : ''}</div>
  </div>`;
}

function filteredContacts() {
  const q = S.f.contactQ.trim().toLowerCase();
  return S.snap.contacts.filter((c) => {
    if (S.f.contactJob && !c.job_ids.includes(Number(S.f.contactJob))) return false;
    if (!q) return true;
    return [c.name, c.company, c.role, c.email, c.phone, c.notes, ...c.jobs.map((j) => j.number)].join(' ').toLowerCase().includes(q);
  });
}
function contactListHtml() {
  const list = filteredContacts();
  return list.length ? `<div class="list">${list.map(contactRow).join('')}</div>` : `<div class="empty">${S.snap.contacts.length ? 'No contacts match.' : 'No contacts yet. Bots can bulk-import them with POST /api/contacts/import.'}</div>`;
}
function viewContacts() {
  return `${topbar('Contacts', `${S.snap.contacts.length} total`, `<button class="btn primary" data-act="new-contact">${icon('plus')} <span class="only-wide">New contact</span><span class="only-narrow">New</span></button>`)}
    <div class="row" style="margin-bottom:12px;flex-wrap:wrap">
      <input type="search" id="contact-q" placeholder="Search contacts…" value="${esc(S.f.contactQ)}" style="flex:2;min-width:200px" aria-label="Search contacts">
      <select id="contact-job" style="flex:1;min-width:150px" aria-label="Filter by job"><option value="">All jobs</option>${jobs().map((j) => `<option value="${j.id}" ${String(j.id) === String(S.f.contactJob) ? 'selected' : ''}>${esc(j.number)} · ${esc(j.name)}</option>`).join('')}</select>
    </div>
    <div class="card" id="contact-list">${contactListHtml()}</div>`;
}

function taskCard(t) {
  const lr = t.last_run;
  return `<div class="card task">
    <div class="row wrap" style="gap:8px">${t.is_example ? '<span class="tag example">Example</span>' : ''}<span class="tag">${esc(t.frequency)}</span>${t.job_number ? `<a class="tag job" href="#/jobs/${encodeURIComponent(t.job_number)}" style="text-decoration:none">${esc(t.job_number)}</a>` : ''}</div>
    <h3>${esc(t.title)}</h3>
    <div class="row wrap muted small" style="gap:8px">${icon('clock')}<span>${esc(t.schedule?.description || 'Not scheduled')}</span>${lr ? `<span>·</span><button class="link-btn" style="padding:0;min-height:0;font-size:13px" data-act="open-run" data-id="${lr.id}">Last run ${esc(fmtDateTime(lr.created_at))}</button>${runTag(lr.status)}` : ''}</div>
    ${t.instructions ? `<details><summary>Instructions</summary><div class="md" style="padding-top:6px">${renderMarkdown(t.instructions)}</div></details>` : ''}
    <div class="btns">
      <button class="btn primary" data-act="run-task" data-id="${t.id}">${icon('play')} Run now</button>
      <button class="btn" data-act="schedule-task" data-id="${t.id}">${icon('clock')} Schedule</button>
      <button class="btn" data-act="task-to-skill" data-id="${t.id}">${icon('skills')} Save as skill</button>
      <button class="btn ghost" data-act="edit-task" data-id="${t.id}">${icon('edit')} Edit</button>
    </div>
  </div>`;
}
function viewTasks() {
  const f = S.f.taskFreq;
  const tasks = S.snap.recurring_tasks.filter((t) => f === 'all' || t.frequency === f);
  const counts = (k) => S.snap.recurring_tasks.filter((t) => t.frequency === k).length;
  const chip = (k, label, n) => `<button class="chip ${f === k ? 'on' : ''}" data-act="task-freq" data-v="${k}">${label} <span class="n">${n}</span></button>`;
  const runs = S.snap.runs.slice(0, 12);
  return `${topbar('Recurring tasks', 'Bots pick these up from your webhook', `<button class="btn primary" data-act="new-task">${icon('plus')} <span class="only-wide">New task</span><span class="only-narrow">New</span></button>`)}
    ${S.snap.config?.webhook_configured ? '' : '<div class="banner">Bot webhook is not configured yet. Run and schedule requests are recorded here but not delivered. Set BOT_WEBHOOK_URL and BOT_WEBHOOK_SECRET on the server.</div>'}
    <div class="chips">${chip('all', 'All', S.snap.recurring_tasks.length)}${chip('daily', 'Daily', counts('daily'))}${chip('weekly', 'Weekly', counts('weekly'))}${chip('monthly', 'Monthly', counts('monthly'))}${chip('yearly', 'Yearly', counts('yearly'))}</div>
    <div class="cols">
      <div class="stack">${tasks.map(taskCard).join('') || '<div class="card empty">No tasks in this category.</div>'}</div>
      <section><div class="card-head" style="padding-left:2px"><h2>Run requests</h2></div>
        <div class="card">${runs.length ? `<div class="list">${runs.map(runRow).join('')}</div>` : '<div class="empty">No run requests yet.</div>'}</div></section>
    </div>`;
}

/* ---------- skills ---------- */
const COMMON_TOOLS = ['Procore', 'Dropbox', 'Outlook', 'Excel', 'AAPro', 'Calendar', 'SMS'];
const skillsList = () => S.snap?.skills || [];
const skillBySlug = (slug) => skillsList().find((s) => s.slug.toLowerCase() === String(slug).toLowerCase());
const skillStatusTag = (st) => `<span class="tag ${st === 'approved' ? 'green' : 'amber'}">${st === 'approved' ? 'Approved' : 'Draft'}</span>`;

function allSkillTools() {
  const set = new Set();
  for (const s of skillsList()) for (const t of s.tools || []) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b));
}

function filteredSkills() {
  const q = S.f.skillQ.trim().toLowerCase();
  return skillsList().filter((s) => {
    if (S.f.skillStatus !== 'all' && s.status !== S.f.skillStatus) return false;
    if (S.f.skillJob && !s.job_ids.includes(Number(S.f.skillJob))) return false;
    if (S.f.skillTool && !s.tools.some((t) => t.toLowerCase() === S.f.skillTool.toLowerCase())) return false;
    if (!q) return true;
    return [s.name, s.slug, s.goal, s.inputs, s.rules, s.expected_output, s.taught_by, ...s.trigger_phrases, ...s.tools, ...s.job_numbers]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}

function skillCard(s) {
  return `<div class="card skill-card">
    <div class="s-head">
      <div class="grow" style="min-width:0">
        <a class="s-title" href="#/skills/${encodeURIComponent(s.slug)}">${esc(s.name)}</a>
        <div class="t-meta" style="margin-top:6px">
          ${skillStatusTag(s.status)}
          <span class="tag">v${s.version}</span>
          ${s.taught_by ? `<span class="tag">by ${esc(s.taught_by)}</span>` : ''}
          ${s.jobs.map((j) => `<span class="tag job">${esc(j.number)}</span>`).join('')}
          ${s.tools.map((t) => `<span class="tag blue">${esc(t)}</span>`).join('')}
        </div>
      </div>
    </div>
    ${s.goal ? `<div class="s-goal">${esc(s.goal)}</div>` : ''}
    ${s.trigger_phrases.length ? `<div class="row wrap" style="gap:6px">${s.trigger_phrases.slice(0, 4).map((p) => `<span class="trigger-pill">“${esc(p)}”</span>`).join('')}${s.trigger_phrases.length > 4 ? `<span class="muted small">+${s.trigger_phrases.length - 4}</span>` : ''}</div>` : ''}
    <div class="row wrap" style="gap:8px;margin-top:auto;padding-top:4px">
      <button class="btn primary sm" data-act="run-skill" data-slug="${esc(s.slug)}">${icon('play')} Run</button>
      ${s.status === 'draft' ? `<button class="btn sm" data-act="approve-skill" data-slug="${esc(s.slug)}">${icon('check')} Approve</button>` : ''}
      <a class="btn sm ghost" href="#/skills/${encodeURIComponent(s.slug)}">Open</a>
      <button class="btn sm ghost right" data-act="edit-skill" data-slug="${esc(s.slug)}">${icon('edit')} Edit</button>
    </div>
  </div>`;
}

function skillGridHtml() {
  const list = filteredSkills();
  return list.length
    ? `<div class="skill-grid">${list.map(skillCard).join('')}</div>`
    : `<div class="card empty">${skillsList().length ? 'No skills match your filters.' : 'No skills yet. Teach a bot a task and save how it was done so any bot can repeat it.'}</div>`;
}

function viewSkills() {
  const allS = skillsList();
  const approved = allS.filter((s) => s.status === 'approved').length;
  const draft = allS.filter((s) => s.status === 'draft').length;
  const chip = (k, label, n) => `<button class="chip ${S.f.skillStatus === k ? 'on' : ''}" data-act="skill-status" data-v="${k}">${label} <span class="n">${n}</span></button>`;
  const tools = allSkillTools();
  return `${topbar('Skills Library', `${approved} approved · ${draft} draft`, `<button class="btn primary" data-act="new-skill">${icon('plus')} <span class="only-wide">New skill</span><span class="only-narrow">New</span></button>`)}
    ${S.snap.config?.webhook_configured ? '' : '<div class="banner">Bot webhook is not configured yet. Skill Run requests are recorded here but not delivered.</div>'}
    <div class="row wrap between" style="margin-bottom:8px;gap:8px">
      <div class="chips" style="margin:0;padding-bottom:0">${chip('all', 'All', allS.length)}${chip('approved', 'Approved', approved)}${chip('draft', 'Draft', draft)}</div>
      <div class="row" style="gap:8px">
        <button class="btn sm" data-act="export-skills">${icon('download')} Export JSON</button>
        <button class="btn sm" data-act="import-skills">${icon('upload')} Import JSON</button>
      </div>
    </div>
    <div class="row wrap" style="margin-bottom:14px;gap:8px">
      <input type="search" id="skill-q" placeholder="Search skills, triggers, rules…" value="${esc(S.f.skillQ)}" style="flex:2;min-width:200px" aria-label="Search skills">
      <select id="skill-job" style="flex:1;min-width:140px" aria-label="Filter by job"><option value="">All jobs</option>${jobs().map((j) => `<option value="${j.id}" ${String(j.id) === String(S.f.skillJob) ? 'selected' : ''}>${esc(j.number)} · ${esc(j.name)}</option>`).join('')}</select>
      <select id="skill-tool" style="flex:1;min-width:140px" aria-label="Filter by tool"><option value="">All tools</option>${tools.map((t) => `<option value="${esc(t)}" ${t.toLowerCase() === S.f.skillTool.toLowerCase() ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
    </div>
    <div id="skill-list">${skillGridHtml()}</div>`;
}

async function loadSkillDetail(slug) {
  try {
    const full = await api('GET', `/skills/${encodeURIComponent(slug)}`);
    S.skillDetail = full;
    if (route().name === 'skills' && route().arg?.toLowerCase() === full.slug.toLowerCase()) render();
  } catch {}
}

function viewSkill(slug) {
  const base = skillBySlug(slug);
  const s = S.skillDetail && S.skillDetail.slug.toLowerCase() === String(slug).toLowerCase() ? S.skillDetail : base;
  if (!s) return `${topbar('Skill not found', '', '', `<a class="btn icon ghost" href="#/skills" aria-label="Back">${icon('back')}</a>`)}<div class="card empty">No skill “${esc(slug)}”.</div>`;
  if (!S.skillDetail || S.skillDetail.slug.toLowerCase() !== s.slug.toLowerCase() || S.skillDetail.version !== s.version) {
    loadSkillDetail(s.slug);
  }
  const versions = s.versions || [];
  const lr = s.last_run;
  return `
    ${topbar(
      esc(s.name),
      `<code>${esc(s.slug)}</code> · ${skillStatusTag(s.status)} · v${s.version}${s.taught_by ? ' · taught by ' + esc(s.taught_by) : ''}`,
      `<button class="btn primary" data-act="run-skill" data-slug="${esc(s.slug)}">${icon('play')}<span class="only-wide">Run</span></button>${s.status === 'draft' ? `<button class="btn" data-act="approve-skill" data-slug="${esc(s.slug)}">${icon('check')}<span class="only-wide">Approve</span></button>` : ''}<button class="btn" data-act="edit-skill" data-slug="${esc(s.slug)}">${icon('edit')}<span class="only-wide">Edit</span></button>`,
      `<a class="btn icon ghost" href="#/skills" aria-label="Back to skills">${icon('back')}</a>`,
    )}
    <div class="cols">
      <div>
        <section class="section">
          <div class="card-head"><h2>Step-by-step rules &amp; instructions</h2></div>
          <div class="card pad md">${s.rules ? renderMarkdown(s.rules) : '<div class="muted">No instructions written yet.</div>'}</div>
        </section>
        ${s.example_result ? `<section class="section"><div class="card-head"><h2>Example approved result</h2></div><div class="card pad md">${renderMarkdown(s.example_result)}</div></section>` : ''}
        <section class="section">
          <div class="card-head"><h2>Version history</h2><span class="tag">${versions.length} previous</span></div>
          <div class="card">
            ${versions.length
              ? `<div class="list">${versions
                  .map(
                    (v) => `<div class="ver-item">
                    <div class="row between wrap" style="gap:6px">
                      <strong>v${v.version}</strong>
                      <span class="muted small">${esc(v.edited_by || 'unknown')} · ${esc(fmtDateTime(v.created_at))}</span>
                    </div>
                    <details><summary>View snapshot</summary>
                      <div class="stack" style="padding-top:6px;gap:8px">
                        <div class="t-meta">${skillStatusTag(v.snapshot.status || 'draft')}${(v.snapshot.trigger_phrases || []).map((p) => `<span class="trigger-pill">“${esc(p)}”</span>`).join('')}</div>
                        ${v.snapshot.goal ? `<div class="small"><strong>Goal:</strong> ${esc(v.snapshot.goal)}</div>` : ''}
                        ${v.snapshot.rules ? `<div class="md" style="background:var(--surface-2);padding:10px 12px;border-radius:10px">${renderMarkdown(v.snapshot.rules)}</div>` : ''}
                      </div>
                    </details>
                  </div>`,
                  )
                  .join('')}</div>`
              : '<div class="empty">No previous versions yet. Every edit saves a timestamped snapshot here.</div>'}
          </div>
        </section>
      </div>
      <div>
        <section class="section">
          <div class="card-head"><h2>Overview</h2></div>
          <div class="card"><dl class="kv" style="padding-top:12px">
            <dt>Triggers</dt><dd>${s.trigger_phrases.length ? `<div class="row wrap" style="gap:6px">${s.trigger_phrases.map((p) => `<span class="trigger-pill">“${esc(p)}”</span>`).join('')}</div>` : '<span class="muted">—</span>'}</dd>
            <dt>Goal / use</dt><dd>${s.goal ? esc(s.goal) : '<span class="muted">—</span>'}</dd>
            <dt>Inputs</dt><dd>${s.inputs ? esc(s.inputs) : '<span class="muted">—</span>'}</dd>
            <dt>Expected</dt><dd>${s.expected_output ? esc(s.expected_output) : '<span class="muted">—</span>'}</dd>
            <dt>Tools</dt><dd>${s.tools.length ? `<div class="t-meta">${s.tools.map((t) => `<span class="tag blue">${esc(t)}</span>`).join('')}</div>` : '<span class="muted">—</span>'}</dd>
            <dt>Jobs</dt><dd>${s.jobs.length ? `<div class="t-meta">${s.jobs.map((j) => `<a class="tag job" href="#/jobs/${encodeURIComponent(j.number)}" style="text-decoration:none">${esc(j.number)} · ${esc(j.name)}</a>`).join('')}</div>` : '<span class="muted">Any / general</span>'}</dd>
            <dt>Taught by</dt><dd>${s.taught_by ? esc(s.taught_by) : '<span class="muted">—</span>'}</dd>
            <dt>Last run</dt><dd>${lr ? `<button class="link-btn" style="padding:0;min-height:0" data-act="open-run" data-id="${lr.id}">${esc(fmtDateTime(lr.created_at))}</button> ${runTag(lr.status)}` : '<span class="muted">Never</span>'}</dd>
            <dt>Created</dt><dd class="small">${esc(fmtDateTime(s.created_at))}</dd>
            <dt>Updated</dt><dd class="small">${esc(fmtDateTime(s.updated_at))}</dd>
          </dl></div>
        </section>
      </div>
    </div>`;
}

/* ---------- shell ---------- */
function themeIcon() {
  const t = localStorage.getItem('twx-theme') || 'auto';
  return t === 'dark' ? icon('moon') : icon('sun');
}
function themeLabel() {
  return { auto: 'Theme: auto', light: 'Theme: light', dark: 'Theme: dark' }[localStorage.getItem('twx-theme') || 'auto'];
}

function render() {
  if (!S.snap) return;
  const y = window.scrollY;
  const r = route();
  const s = S.snap.summary;
  const links = [
    ['home', '#/', 'Home', 'home', 0],
    ['jobs', '#/jobs', 'Jobs', 'jobs', 0],
    ['todos', '#/todos', 'To-dos', 'todos', s.overdue_todos + s.due_today],
    ['contacts', '#/contacts', 'Contacts', 'contacts', 0],
    ['tasks', '#/tasks', 'Tasks', 'tasks', 0],
    ['skills', '#/skills', 'Skills', 'skills', 0],
  ];
  let view;
  if (r.name === 'jobs' && r.arg) view = viewJob(r.arg);
  else if (r.name === 'jobs') view = viewJobs();
  else if (r.name === 'todos') view = viewTodos();
  else if (r.name === 'contacts') view = viewContacts();
  else if (r.name === 'tasks') view = viewTasks();
  else if (r.name === 'skills' && r.arg) view = viewSkill(r.arg);
  else if (r.name === 'skills') view = viewSkills();
  else view = viewDashboard();
  const active = r.name === 'home' || !links.some((l) => l[0] === r.name) ? 'home' : r.name;
  $app.innerHTML = `<div class="shell">
    <nav class="nav" aria-label="Main">
      <div class="brand"><img class="logo" src="/icon.svg" alt=""><div>TWX Command<small>Timber Wolf Excavating</small></div></div>
      <div class="nav-links">${links.map(([k, href, label, ic, badge]) => `<a class="link ${active === k ? 'on' : ''}" href="${href}" ${active === k ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${badge ? `<span class="badge-dot">${badge}</span>` : ''}</a>`).join('')}</div>
      <div class="nav-foot only-wide">
        <button class="btn ghost" data-act="theme" style="justify-content:flex-start">${themeIcon()} ${themeLabel()}</button>
        <a class="btn ghost" href="/api/docs" target="_blank" rel="noopener" style="justify-content:flex-start">${icon('book')} API docs</a>
        <button class="btn ghost" data-act="logout" style="justify-content:flex-start">${icon('logout')} Sign out</button>
      </div>
    </nav>
    <main class="main">${view}</main>
  </div>
  ${r.name === 'contacts' || r.name === 'tasks' || r.name === 'skills' ? '' : `<button class="fab only-narrow" data-act="new-todo" aria-label="New to-do">${icon('plus')}</button>`}`;
  window.scrollTo(0, y);
  if (S.focusSel) {
    const el = document.querySelector(S.focusSel);
    if (el) el.focus({ preventScroll: true });
    S.focusSel = null;
  }
}

/* ---------- sheets ---------- */
function openSheet(title, bodyHtml, { wide = false } = {}) {
  closeSheet();
  const el = document.createElement('div');
  el.className = 'backdrop';
  el.innerHTML = `<div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-head"><h2>${esc(title)}</h2><button class="btn icon ghost" data-act="close-sheet" aria-label="Close">${icon('x')}</button></div>${bodyHtml}</div>`;
  el.addEventListener('mousedown', (e) => { if (e.target === el) closeSheet(); });
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  const first = el.querySelector('[autofocus]');
  if (first) setTimeout(() => first.focus(), 60);
  return el;
}
function closeSheet() {
  document.querySelectorAll('.backdrop').forEach((b) => b.remove());
  document.body.style.overflow = '';
}

const field = (label, inner, cls = '') => `<label class="field ${cls}">${label}${inner}</label>`;
const seg = (name, opts, cur) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-act="seg" data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}<input type="hidden" name="${name}" value="${esc(cur)}"></div>`;
const jobOptions = (cur, general = 'General (no job)') => `<option value="">${general}</option>${jobs().map((j) => `<option value="${j.id}" ${Number(cur) === j.id ? 'selected' : ''}>${esc(j.number)} · ${esc(j.name)}</option>`).join('')}`;

function todoSheet(t, defaults = {}) {
  const isNew = !t;
  const v = t || { title: '', notes: '', due_date: '', priority: 'normal', assignee: '', job_id: defaults.job_id ?? null, done: false };
  const el = openSheet(isNew ? 'New to-do' : 'Edit to-do', `
    <form data-form="todo" data-id="${t?.id ?? ''}" class="form-grid">
      ${field('Title', `<input type="text" name="title" value="${esc(v.title)}" required autofocus autocomplete="off" enterkeyhint="done">`, 'span2')}
      ${field('Job', `<select name="job">${jobOptions(v.job_id)}</select>`)}
      ${field('Assignee (optional)', `<input type="text" name="assignee" value="${esc(v.assignee)}" autocomplete="off">`)}
      <div class="span2"><div class="field" style="margin-bottom:6px">Due date</div>
        <div class="row wrap"><input type="date" name="due_date" value="${esc(v.due_date || '')}" style="flex:1;min-width:150px">
        <button type="button" class="chip" data-act="set-due" data-v="0">Today</button><button type="button" class="chip" data-act="set-due" data-v="1">Tomorrow</button><button type="button" class="chip" data-act="set-due" data-v="7">Next week</button><button type="button" class="chip" data-act="set-due" data-v="">None</button></div></div>
      <div class="span2"><div class="field" style="margin-bottom:6px">Priority</div>${seg('priority', [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']], v.priority)}</div>
      ${field('Notes', `<textarea name="notes" rows="3">${esc(v.notes)}</textarea>`, 'span2')}
      <div class="sheet-foot span2" style="margin-top:4px">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-todo" data-id="${t.id}" style="flex:none">Delete</button>`}
        ${!isNew && t.done ? `<button type="button" class="btn" data-act="todo-to-skill" data-id="${t.id}" style="flex:none">${icon('skills')} Save as skill</button>` : ''}
        <button type="submit" class="btn primary">${isNew ? 'Add to-do' : 'Save'}</button>
      </div>
    </form>`);
  return el;
}

function jobSheet(j) {
  const isNew = !j;
  const v = j || { number: '', name: '', gc: '', location: '', status: 'active', contract_value: '', percent_complete: 0, key_dates: [], notes: '', dropbox_path: '', procore_url: '' };
  const kdRow = (k = { label: '', date: '' }) => `<div class="row keydate"><input type="text" name="kd_label" placeholder="Label (e.g. Substantial completion)" value="${esc(k.label)}" style="flex:2"><input type="date" name="kd_date" value="${esc(k.date)}" style="flex:1.2"><button type="button" class="btn icon ghost" data-act="rm-row" aria-label="Remove date">${icon('x')}</button></div>`;
  openSheet(isNew ? 'New job' : `Edit ${v.number}`, `
    <form data-form="job" data-id="${j?.id ?? ''}" class="form-grid two">
      ${field('Job number', `<input type="text" name="number" value="${esc(v.number)}" required placeholder="EX1004" autocapitalize="characters" autocomplete="off">`)}
      <div><div class="field" style="margin-bottom:6px">Status</div>${seg('status', [['active', 'Active'], ['closeout', 'Closeout'], ['upcoming', 'Upcoming'], ['done', 'Done']], v.status)}</div>
      ${field('Job name', `<input type="text" name="name" value="${esc(v.name)}" required autocomplete="off" ${isNew ? 'autofocus' : ''}>`, 'span2')}
      ${field('GC / customer', `<input type="text" name="gc" value="${esc(v.gc)}" autocomplete="off">`)}
      ${field('Location', `<input type="text" name="location" value="${esc(v.location)}" autocomplete="off">`)}
      ${field('Contract value ($)', `<input type="text" inputmode="decimal" name="contract_value" value="${v.contract_value ?? ''}" placeholder="0.00">`)}
      ${field('% complete', `<input type="number" inputmode="decimal" name="percent_complete" value="${v.percent_complete}" min="0" max="100" step="any">`)}
      <div class="span2"><div class="field" style="margin-bottom:6px">Key dates</div><div class="stack" id="kd-rows" style="gap:8px">${v.key_dates.map(kdRow).join('')}</div>
        <button type="button" class="link-btn" data-act="add-keydate">+ Add key date</button></div>
      ${field('Dropbox folder path', `<input type="text" name="dropbox_path" value="${esc(v.dropbox_path)}" placeholder="/Company/Jobs/EX1001 Sample Site" autocomplete="off">`, 'span2')}
      ${field('Procore project URL', `<input type="url" name="procore_url" value="${esc(v.procore_url)}" placeholder="https://app.procore.com/…" autocomplete="off">`, 'span2')}
      ${field('Notes (markdown)', `<textarea name="notes" rows="4">${esc(v.notes)}</textarea>`, 'span2')}
      <div class="sheet-foot span2">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-job" data-id="${j.id}" style="flex:none">Delete</button>`}
        <button type="submit" class="btn primary">${isNew ? 'Create job' : 'Save'}</button>
      </div>
    </form>`);
  S.kdRow = kdRow;
}

function contactSheet(c, defaults = {}) {
  const isNew = !c;
  const v = c || { name: '', company: '', role: '', email: '', phone: '', notes: '', job_ids: defaults.job_id ? [defaults.job_id] : [] };
  openSheet(isNew ? 'New contact' : 'Edit contact', `
    <form data-form="contact" data-id="${c?.id ?? ''}" class="form-grid two">
      ${field('Name', `<input type="text" name="name" value="${esc(v.name)}" required autofocus autocomplete="off">`, 'span2')}
      ${field('Company', `<input type="text" name="company" value="${esc(v.company)}" autocomplete="off">`)}
      ${field('Role', `<input type="text" name="role" value="${esc(v.role)}" autocomplete="off">`)}
      ${field('Email', `<input type="email" name="email" value="${esc(v.email)}" autocomplete="off" autocapitalize="off">`)}
      ${field('Phone', `<input type="tel" name="phone" value="${esc(v.phone)}" autocomplete="off">`)}
      <div class="span2"><div class="field" style="margin-bottom:6px">Jobs (tap to tag)</div>
        <div class="chips wrapchips" id="job-tags">${jobs().map((j) => `<button type="button" class="chip ${v.job_ids.includes(j.id) ? 'on' : ''}" data-act="toggle-chip" data-job="${j.id}">${esc(j.number)}</button>`).join('')}</div></div>
      ${field('Notes', `<textarea name="notes" rows="3">${esc(v.notes)}</textarea>`, 'span2')}
      <div class="sheet-foot span2">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-contact" data-id="${c.id}" style="flex:none">Delete</button>`}
        <button type="submit" class="btn primary">${isNew ? 'Add contact' : 'Save'}</button>
      </div>
    </form>`);
}

function taskSheet(t) {
  const isNew = !t;
  const v = t || { title: '', frequency: 'weekly', job_id: null, instructions: '', is_example: false };
  openSheet(isNew ? 'New recurring task' : 'Edit task', `
    <form data-form="task" data-id="${t?.id ?? ''}" class="form-grid">
      ${field('Title', `<input type="text" name="title" value="${esc(v.title)}" required autofocus autocomplete="off" placeholder="Weekly: …">`)}
      <div><div class="field" style="margin-bottom:6px">Frequency</div>${seg('frequency', [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']], v.frequency)}</div>
      ${field('Job (optional)', `<select name="job">${jobOptions(v.job_id, 'No specific job')}</select>`)}
      ${field('Step-by-step instructions (markdown)', `<textarea name="instructions" rows="9" placeholder="1. First step&#10;2. Second step">${esc(v.instructions)}</textarea>`)}
      <label class="row" style="min-height:44px"><input type="checkbox" name="is_example" ${v.is_example ? 'checked' : ''} style="width:22px;height:22px"> Mark as an example</label>
      <div class="sheet-foot">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-task" data-id="${t.id}" style="flex:none">Delete</button>`}
        <button type="submit" class="btn primary">${isNew ? 'Create task' : 'Save'}</button>
      </div>
    </form>`);
}

const DAYS = [['sun', 'S', 'Sun'], ['mon', 'M', 'Mon'], ['tue', 'T', 'Tue'], ['wed', 'W', 'Wed'], ['thu', 'T', 'Thu'], ['fri', 'F', 'Fri'], ['sat', 'S', 'Sat']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function scheduleSheet(t) {
  const s = t.schedule;
  const freq = s?.frequency || 'off';
  const days = s?.days || (t.frequency === 'weekly' ? ['mon'] : DAYS.map((d) => d[0]));
  openSheet('Schedule', `
    <p class="muted" style="margin:-6px 0 14px">${esc(t.title)}<br><span class="small">Times are Central (America/Chicago). Saving sends the schedule to your bot webhook.</span></p>
    <form data-form="schedule" data-id="${t.id}" class="form-grid">
      <div><div class="field" style="margin-bottom:6px">How often</div>${seg('frequency', [['off', 'Off'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']], freq === 'off' && !s ? 'off' : freq)}</div>
      <div data-show="daily weekly"><div class="field" style="margin-bottom:6px">Days</div>
        <div class="chips wrapchips" id="day-chips">${DAYS.map(([k, , lab]) => `<button type="button" class="chip ${days.includes(k) ? 'on' : ''}" data-act="toggle-day" data-day="${k}" style="min-width:64px;justify-content:center">${lab}</button>`).join('')}</div>
        <div class="row"><button type="button" class="link-btn" data-act="days-preset" data-v="weekdays">Weekdays</button><button type="button" class="link-btn" data-act="days-preset" data-v="all">Every day</button></div></div>
      <div class="form-grid two" data-show="monthly yearly" style="gap:14px">
        <label class="field" data-show="yearly">Month<select name="month">${MONTHS.map((m, i) => `<option value="${i + 1}" ${(s?.month || 1) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        <label class="field">Day of month<select name="day_of_month">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${(s?.day_of_month ?? 1) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}<option value="last" data-show-only="monthly" ${s?.day_of_month === 'last' ? 'selected' : ''}>Last day</option></select></label>
      </div>
      <label class="field" data-show="daily weekly monthly yearly">Time (Central)<input type="time" name="time" value="${esc(s?.time || '08:00')}" required></label>
      <div class="sheet-foot"><button type="submit" class="btn primary">Save schedule</button></div>
    </form>`);
  syncSchedule();
}
function syncSchedule() {
  const form = document.querySelector('form[data-form="schedule"]');
  if (!form) return;
  const f = form.querySelector('input[name="frequency"]').value;
  form.querySelectorAll('[data-show]').forEach((el) => el.classList.toggle('hidden', !el.dataset.show.split(' ').includes(f)));
  const last = form.querySelector('option[value="last"]');
  if (last) {
    last.hidden = f !== 'monthly';
    last.disabled = f !== 'monthly';
    if (f !== 'monthly' && form.querySelector('[name="day_of_month"]').value === 'last') form.querySelector('[name="day_of_month"]').value = '1';
  }
}

async function runSheet(runId) {
  try {
    const r = await api('GET', `/runs/${runId}`);
    const p = r.payload;
    openSheet(r.kind === 'schedule' ? 'Schedule change' : 'Run request', `
      <div class="stack">
        <div><div style="font-weight:700;font-size:17px">${esc(r.task_title)}</div>
        <div class="row wrap" style="margin-top:6px">${runTag(r.status)}<span class="muted small">${esc(r.requested_by || 'unknown')} · ${esc(fmtDateTime(r.created_at))}${r.completed_at ? ' · finished ' + esc(fmtDateTime(r.completed_at)) : ''}</span></div></div>
        ${r.delivery_error ? `<div class="banner" style="margin:0">${esc(r.delivery_error)}</div>` : ''}
        ${r.result ? `<div><div class="field" style="margin-bottom:6px">Result from bot</div><div class="card pad md">${renderMarkdown(r.result)}</div></div>` : '<div class="muted">No result reported by the bot yet.</div>'}
        ${p ? `<details><summary style="min-height:44px;display:flex;align-items:center;color:var(--accent);font-weight:650;cursor:pointer">Payload sent to webhook</summary><pre class="md" style="background:var(--surface-2);padding:12px;border-radius:10px;overflow:auto;font-size:12px"><code>${esc(JSON.stringify(p, null, 2))}</code></pre></details>` : ''}
        <div class="sheet-foot" style="margin-top:0">${['delivery_failed', 'not_configured'].includes(r.status) ? `<button class="btn" data-act="resend-run" data-id="${r.id}">Resend</button>` : ''}<button class="btn" data-act="close-sheet">Close</button></div>
      </div>`, { wide: true });
  } catch (e) {
    toast(e.message, true);
  }
}

function menuSheet() {
  openSheet('Menu', `<div class="stack">
    <button class="btn" data-act="theme">${themeIcon()} ${themeLabel()}</button>
    <a class="btn" href="/api/docs" target="_blank" rel="noopener">${icon('book')} API docs</a>
    <button class="btn danger" data-act="logout">${icon('logout')} Sign out</button>
  </div>`);
}

function skillSheet(s, defaults = {}) {
  const isNew = !s;
  const v = s || {
    name: defaults.name || '',
    slug: defaults.slug || '',
    trigger_phrases: defaults.trigger_phrases || [],
    goal: defaults.goal || '',
    inputs: defaults.inputs || '',
    rules: defaults.rules || '',
    expected_output: defaults.expected_output || '',
    example_result: defaults.example_result || '',
    tools: defaults.tools || [],
    job_ids: defaults.job_ids || [],
    taught_by: defaults.taught_by || S.owner,
    status: defaults.status || 'draft',
  };
  const selectedToolsLower = new Set((v.tools || []).map((t) => t.toLowerCase()));
  const extraTools = (v.tools || []).filter((t) => !COMMON_TOOLS.some((c) => c.toLowerCase() === t.toLowerCase()));
  openSheet(
    isNew ? 'New skill' : `Edit skill · v${v.version}`,
    `<form data-form="skill" data-slug="${esc(s?.slug || '')}" class="form-grid two">
      ${field('Skill name', `<input type="text" name="name" value="${esc(v.name)}" required autofocus autocomplete="off" placeholder="e.g. File Weekly Crew Hotel Receipts">`, 'span2')}
      ${field('Slug (auto if blank)', `<input type="text" name="slug" value="${esc(v.slug)}" autocomplete="off" autocapitalize="off" placeholder="file-crew-hotel-receipts">`)}
      <div><div class="field" style="margin-bottom:6px">Status</div>${seg('status', [['draft', 'Draft'], ['approved', 'Approved']], v.status)}</div>
      ${field('Trigger phrases (comma or new line)', `<textarea name="trigger_phrases" rows="2" placeholder="file hotel receipts, crew lodging receipts">${esc((v.trigger_phrases || []).join('\n'))}</textarea>`, 'span2')}
      ${field('Goal / when to use', `<textarea name="goal" rows="2" placeholder="When should a bot use this skill?">${esc(v.goal)}</textarea>`, 'span2')}
      ${field('Inputs needed', `<textarea name="inputs" rows="2" placeholder="Job number, date range, etc.">${esc(v.inputs)}</textarea>`, 'span2')}
      ${field('Step-by-step rules & instructions (markdown)', `<textarea name="rules" rows="8" placeholder="1. First step&#10;2. Second step">${esc(v.rules)}</textarea>`, 'span2')}
      ${field('Expected output', `<textarea name="expected_output" rows="2" placeholder="What does done look like?">${esc(v.expected_output)}</textarea>`, 'span2')}
      ${field('Example of an approved result (text, markdown or link)', `<textarea name="example_result" rows="3" placeholder="Paste an example summary or link to a result you liked">${esc(v.example_result)}</textarea>`, 'span2')}
      <div class="span2"><div class="field" style="margin-bottom:6px">Tools / systems involved</div>
        <div class="chips wrapchips" id="skill-tools">${COMMON_TOOLS.map((t) => `<button type="button" class="chip ${selectedToolsLower.has(t.toLowerCase()) ? 'on' : ''}" data-act="toggle-chip" data-tool="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <input type="text" name="extra_tools" value="${esc(extraTools.join(', '))}" placeholder="Other tools (comma-separated)" style="margin-top:8px" autocomplete="off"></div>
      <div class="span2"><div class="field" style="margin-bottom:6px">Related jobs (optional, tap to tag)</div>
        <div class="chips wrapchips" id="skill-jobs">${jobs().map((j) => `<button type="button" class="chip ${(v.job_ids || []).includes(j.id) ? 'on' : ''}" data-act="toggle-chip" data-job="${j.id}">${esc(j.number)}</button>`).join('')}</div></div>
      ${field('Taught by (bot or person)', `<input type="text" name="taught_by" value="${esc(v.taught_by)}" autocomplete="off" placeholder="${esc(S.owner)}">`, 'span2')}
      <div class="sheet-foot span2">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-skill" data-slug="${esc(s.slug)}" style="flex:none">Delete</button>`}
        <button type="submit" class="btn primary">${isNew ? 'Create skill' : 'Save new version'}</button>
      </div>
    </form>`,
    { wide: true },
  );
}

function skillImportSheet() {
  openSheet('Import skills JSON', `
    <p class="muted" style="margin:-6px 0 12px">Upload an exported skills JSON file or paste JSON below. Existing slugs are updated with a new version.</p>
    <form data-form="skill-import" class="form-grid">
      <label class="field">Choose JSON file<input type="file" id="skill-import-file" accept=".json,application/json"></label>
      ${field('Or paste JSON', `<textarea name="json" id="skill-import-json" rows="8" placeholder='{"skills": [...]}'></textarea>`)}
      <div class="sheet-foot"><button type="submit" class="btn primary">Import skills</button></div>
    </form>`);
}

/* ---------- login ---------- */
function showLogin(msg = '') {
  S.snap = null;
  closeSheet();
  $app.innerHTML = `<div class="login"><form class="card" data-form="login">
    <img class="logo" src="/icon.svg" alt="">
    <h1>TWX Command Center</h1>
    <p class="muted" style="margin:0 0 18px">Timber Wolf Excavating</p>
    <label class="field">Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
    <div class="err-text" id="login-err" style="margin-top:8px">${esc(msg)}</div>
    <button class="btn primary" type="submit" style="width:100%;margin-top:6px">Sign in</button>
  </form></div>`;
}

/* ---------- actions ---------- */
const findTodo = (id) => S.snap.todos.find((t) => t.id === Number(id));
const findContact = (id) => S.snap.contacts.find((c) => c.id === Number(id));
const findTask = (id) => S.snap.recurring_tasks.find((t) => t.id === Number(id));

const actions = {
  'close-sheet': () => closeSheet(),
  'toggle-todo': async (el) => {
    const t = findTodo(el.dataset.id);
    if (!t) return;
    t.done = !t.done;
    t.done_at = t.done ? new Date().toISOString() : null;
    render();
    try {
      await api('PATCH', `/todos/${t.id}`, { done: t.done });
      await refresh();
    } catch (e) {
      toast(e.message, true);
      refresh();
    }
  },
  'edit-todo': (el) => todoSheet(findTodo(el.dataset.id)),
  'new-todo': () => {
    const r = route();
    const j = r.name === 'jobs' && r.arg ? jobByNumber(r.arg) : null;
    const f = S.f.todoJob;
    todoSheet(null, { job_id: j?.id ?? (r.name === 'todos' && f !== 'all' && f !== 'general' ? Number(f) : null) });
  },
  'delete-todo': async (el) => {
    if (!confirm('Delete this to-do?')) return;
    closeSheet();
    await mutate(() => api('DELETE', `/todos/${el.dataset.id}`), 'Deleted');
  },
  'set-due': (el) => {
    const input = el.closest('form').querySelector('[name="due_date"]');
    input.value = el.dataset.v === '' ? '' : addDays(todayStr(), Number(el.dataset.v));
  },
  seg: (el) => {
    const wrap = el.closest('.seg');
    wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
    wrap.querySelector('input[type="hidden"]').value = el.dataset.v;
    if (wrap.closest('form')?.dataset.form === 'schedule') syncSchedule();
  },
  'accept-sugg': async (el) => {
    await mutate(() => api('POST', `/suggestions/${el.dataset.id}/accept`, {}), 'Added to to-dos');
  },
  'dismiss-sugg': async (el) => {
    await mutate(() => api('POST', `/suggestions/${el.dataset.id}/dismiss`, {}), 'Dismissed');
  },
  'job-status': (el) => { S.f.jobStatus = el.dataset.v; render(); },
  'todo-job': (el) => { S.f.todoJob = el.dataset.v; render(); },
  'task-freq': (el) => { S.f.taskFreq = el.dataset.v; render(); },
  'skill-status': (el) => { S.f.skillStatus = el.dataset.v; render(); },
  'new-skill': () => skillSheet(null),
  'edit-skill': (el) => skillSheet(skillBySlug(el.dataset.slug)),
  'delete-skill': async (el) => {
    const s = skillBySlug(el.dataset.slug);
    if (!s || !confirm(`Delete skill “${s.name}”?`)) return;
    closeSheet();
    S.skillDetail = null;
    if (route().name === 'skills' && route().arg) location.hash = '#/skills';
    await mutate(() => api('DELETE', `/skills/${encodeURIComponent(s.slug)}`), 'Skill deleted');
  },
  'approve-skill': async (el) => {
    const slug = el.dataset.slug;
    const updated = await mutate(() => api('POST', `/skills/${encodeURIComponent(slug)}/approve`, {}), 'Skill approved');
    if (updated) {
      S.skillDetail = updated;
      render();
    }
  },
  'run-skill': async (el) => {
    el.disabled = true;
    try {
      const r = await api('POST', `/skills/${encodeURIComponent(el.dataset.slug)}/run`, { requested_by: S.owner });
      await refresh();
      if (r.status === 'sent') toast('Skill sent to bot. Results will show up in Runs.');
      else if (r.status === 'not_configured') toast('Recorded, but no bot webhook is configured yet.', true);
      else toast(`Recorded, but delivery failed: ${r.delivery_error}`, true);
    } catch (e) {
      toast(e.message, true);
    } finally {
      el.disabled = false;
    }
  },
  'export-skills': async () => {
    try {
      const data = await api('GET', '/skills/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `twx-skills-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Exported ${data.skills.length} skill(s)`);
    } catch (e) {
      toast(e.message, true);
    }
  },
  'import-skills': () => skillImportSheet(),
  'todo-to-skill': (el) => {
    const t = findTodo(el.dataset.id);
    if (!t) return;
    skillSheet(null, {
      name: t.title,
      trigger_phrases: [t.title.toLowerCase()],
      goal: `Repeat task: ${t.title}`,
      rules: t.notes || `1. ${t.title}`,
      job_ids: t.job_id ? [t.job_id] : [],
      taught_by: S.owner,
      status: 'draft',
    });
  },
  'task-to-skill': (el) => {
    const t = findTask(el.dataset.id);
    if (!t) return;
    const cleanName = t.title.replace(/^(daily|weekly|monthly|yearly):\s*/i, '').trim() || t.title;
    skillSheet(null, {
      name: cleanName,
      trigger_phrases: [cleanName.toLowerCase()],
      goal: `Recurring (${t.frequency}): ${cleanName}`,
      rules: t.instructions || '',
      job_ids: t.job_id ? [t.job_id] : [],
      taught_by: S.owner,
      status: 'draft',
    });
  },
  'toggle-done-list': () => { S.f.showDone = !S.f.showDone; render(); },
  'new-job': () => jobSheet(null),
  'edit-job': (el) => jobSheet(jobById(el.dataset.id)),
  'delete-job': async (el) => {
    const j = jobById(el.dataset.id);
    if (!confirm(`Delete ${j.number} and all of its to-dos? Contacts stay but lose this tag.`)) return;
    closeSheet();
    location.hash = '#/jobs';
    await mutate(() => api('DELETE', `/jobs/${j.id}`), 'Job deleted');
  },
  'add-keydate': () => document.getElementById('kd-rows').insertAdjacentHTML('beforeend', S.kdRow()),
  'rm-row': (el) => el.closest('.keydate').remove(),
  'new-contact': (el) => contactSheet(null, { job_id: el.dataset.job ? Number(el.dataset.job) : null }),
  'edit-contact': (el) => contactSheet(findContact(el.dataset.id)),
  'delete-contact': async (el) => {
    if (!confirm('Delete this contact?')) return;
    closeSheet();
    await mutate(() => api('DELETE', `/contacts/${el.dataset.id}`), 'Contact deleted');
  },
  'toggle-chip': (el) => el.classList.toggle('on'),
  'new-task': () => taskSheet(null),
  'edit-task': (el) => taskSheet(findTask(el.dataset.id)),
  'delete-task': async (el) => {
    if (!confirm('Delete this recurring task and its schedule?')) return;
    closeSheet();
    await mutate(() => api('DELETE', `/recurring-tasks/${el.dataset.id}`), 'Task deleted');
  },
  'schedule-task': (el) => scheduleSheet(findTask(el.dataset.id)),
  'toggle-day': (el) => el.classList.toggle('on'),
  'days-preset': (el) => {
    const set = el.dataset.v === 'weekdays' ? ['mon', 'tue', 'wed', 'thu', 'fri'] : DAYS.map((d) => d[0]);
    document.querySelectorAll('#day-chips .chip').forEach((c) => c.classList.toggle('on', set.includes(c.dataset.day)));
  },
  'run-task': async (el) => {
    el.disabled = true;
    try {
      const r = await api('POST', `/recurring-tasks/${el.dataset.id}/run`, { requested_by: S.owner });
      await refresh();
      if (r.status === 'sent') toast('Sent to bot. Results will show up here.');
      else if (r.status === 'not_configured') toast('Recorded, but no bot webhook is configured yet.', true);
      else toast(`Recorded, but delivery failed: ${r.delivery_error}`, true);
    } catch (e) {
      toast(e.message, true);
      el.disabled = false;
    }
  },
  'open-run': (el) => runSheet(el.dataset.id),
  'resend-run': async (el) => {
    const r = await mutate(() => api('POST', `/runs/${el.dataset.id}/resend`), null);
    if (r) { toast(r.status === 'sent' ? 'Sent to bot' : r.delivery_error, r.status !== 'sent'); runSheet(r.id); }
  },
  copy: async (el) => {
    try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast('Copy failed', true); }
  },
  menu: () => menuSheet(),
  theme: () => {
    const order = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(localStorage.getItem('twx-theme') || 'auto') + 1) % 3];
    if (next === 'auto') { localStorage.removeItem('twx-theme'); document.documentElement.removeAttribute('data-theme'); }
    else { localStorage.setItem('twx-theme', next); document.documentElement.setAttribute('data-theme', next); }
    closeSheet();
    render();
  },
  logout: async () => {
    await api('POST', '/logout').catch(() => {});
    closeSheet();
    showLogin();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'contact-q') {
    S.f.contactQ = e.target.value;
    document.getElementById('contact-list').innerHTML = contactListHtml();
  }
  if (e.target.id === 'skill-q') {
    S.f.skillQ = e.target.value;
    document.getElementById('skill-list').innerHTML = skillGridHtml();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'contact-job') {
    S.f.contactJob = e.target.value;
    document.getElementById('contact-list').innerHTML = contactListHtml();
  }
  if (e.target.id === 'skill-job') {
    S.f.skillJob = e.target.value;
    document.getElementById('skill-list').innerHTML = skillGridHtml();
  }
  if (e.target.id === 'skill-tool') {
    S.f.skillTool = e.target.value;
    document.getElementById('skill-list').innerHTML = skillGridHtml();
  }
  if (e.target.id === 'skill-import-file' && e.target.files?.[0]) {
    e.target.files[0].text().then((txt) => {
      const ta = document.getElementById('skill-import-json');
      if (ta) ta.value = txt;
    });
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', () => { closeSheet(); if (S.snap) { render(); window.scrollTo(0, 0); } });

const nullIfEmpty = (v) => (v === '' ? null : v);
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  const fd = Object.fromEntries(new FormData(form));
  const id = form.dataset.id;
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    if (kind === 'login') {
      try {
        await api('POST', '/login', { password: fd.password });
        await boot();
      } catch (err) {
        document.getElementById('login-err').textContent = err.message;
        if (btn) btn.disabled = false;
      }
      return;
    }
    if (kind === 'quick-todo') {
      const title = fd.title.trim();
      if (!title) { if (btn) btn.disabled = false; return; }
      const job = form.dataset.job || fd.job || null;
      const sel = form.dataset.job ? `form[data-form="quick-todo"][data-job="${form.dataset.job}"] input[name="title"]` : 'form[data-form="quick-todo"] input[name="title"]';
      form.querySelector('input[name="title"]').value = '';
      S.focusSel = sel;
      await mutate(() => api('POST', '/todos', { title, job_id: job ? Number(job) : null, ...(form.dataset.today ? { due_date: todayStr() } : {}) }), null);
      return;
    }
    if (kind === 'todo') {
      const payload = { title: fd.title, notes: fd.notes, due_date: nullIfEmpty(fd.due_date), priority: fd.priority, assignee: fd.assignee, job_id: fd.job ? Number(fd.job) : null };
      closeSheet();
      await mutate(() => (id ? api('PATCH', `/todos/${id}`, payload) : api('POST', '/todos', payload)), id ? 'Saved' : 'Added');
      return;
    }
    if (kind === 'job') {
      const key_dates = [...form.querySelectorAll('.keydate')].map((r) => ({ label: r.querySelector('[name="kd_label"]').value, date: r.querySelector('[name="kd_date"]').value })).filter((k) => k.date);
      const payload = {
        number: fd.number, name: fd.name, gc: fd.gc, location: fd.location, status: fd.status,
        contract_value: nullIfEmpty(fd.contract_value.trim()), percent_complete: fd.percent_complete === '' ? 0 : Number(fd.percent_complete),
        key_dates, notes: fd.notes, dropbox_path: fd.dropbox_path, procore_url: fd.procore_url,
      };
      const saved = await api(id ? 'PATCH' : 'POST', id ? `/jobs/${id}` : '/jobs', payload);
      closeSheet();
      await refresh();
      toast(id ? 'Saved' : 'Job created');
      if (!id) location.hash = `#/jobs/${encodeURIComponent(saved.number)}`;
      else if (route().arg && route().arg.toLowerCase() !== saved.number.toLowerCase()) location.hash = `#/jobs/${encodeURIComponent(saved.number)}`;
      return;
    }
    if (kind === 'contact') {
      const job_ids = [...form.querySelectorAll('#job-tags .chip.on')].map((c) => Number(c.dataset.job));
      const payload = { name: fd.name, company: fd.company, role: fd.role, email: fd.email, phone: fd.phone, notes: fd.notes, job_ids };
      closeSheet();
      await mutate(() => (id ? api('PATCH', `/contacts/${id}`, payload) : api('POST', '/contacts', payload)), id ? 'Saved' : 'Contact added');
      return;
    }
    if (kind === 'task') {
      const payload = { title: fd.title, frequency: fd.frequency, instructions: fd.instructions, job_id: fd.job ? Number(fd.job) : null, is_example: !!fd.is_example };
      closeSheet();
      await mutate(() => (id ? api('PATCH', `/recurring-tasks/${id}`, payload) : api('POST', '/recurring-tasks', payload)), id ? 'Saved' : 'Task created');
      return;
    }
    if (kind === 'skill') {
      const curSlug = form.dataset.slug;
      const chipTools = [...form.querySelectorAll('#skill-tools .chip.on')].map((c) => c.dataset.tool);
      const extraTools = String(fd.extra_tools || '').split(',').map((s) => s.trim()).filter(Boolean);
      const job_ids = [...form.querySelectorAll('#skill-jobs .chip.on')].map((c) => Number(c.dataset.job));
      const payload = {
        name: fd.name,
        ...(fd.slug.trim() ? { slug: fd.slug.trim() } : {}),
        trigger_phrases: fd.trigger_phrases,
        goal: fd.goal,
        inputs: fd.inputs,
        rules: fd.rules,
        expected_output: fd.expected_output,
        example_result: fd.example_result,
        tools: [...chipTools, ...extraTools],
        job_ids,
        taught_by: fd.taught_by,
        status: fd.status,
      };
      const saved = await api(curSlug ? 'PUT' : 'POST', curSlug ? `/skills/${encodeURIComponent(curSlug)}` : '/skills', payload);
      S.skillDetail = saved;
      closeSheet();
      await refresh();
      toast(curSlug ? `Saved v${saved.version}` : 'Skill created');
      location.hash = `#/skills/${encodeURIComponent(saved.slug)}`;
      return;
    }
    if (kind === 'skill-import') {
      let parsed;
      try { parsed = JSON.parse(fd.json); } catch { throw new Error('Invalid JSON'); }
      const r = await api('POST', '/skills/import', parsed);
      S.skillDetail = null;
      closeSheet();
      await refresh();
      toast(`Imported: ${r.created} created, ${r.updated} updated${r.errors ? `, ${r.errors} errors` : ''}`);
      return;
    }
    if (kind === 'schedule') {
      const task = findTask(id);
      let r;
      if (fd.frequency === 'off') {
        if (!task.schedule) { closeSheet(); return; }
        r = await api('DELETE', `/recurring-tasks/${id}/schedule`);
      } else {
        const body = { frequency: fd.frequency, time: fd.time, requested_by: S.owner };
        if (fd.frequency === 'daily' || fd.frequency === 'weekly') body.days = [...form.querySelectorAll('#day-chips .chip.on')].map((c) => c.dataset.day);
        if (fd.frequency === 'monthly') body.day_of_month = fd.day_of_month;
        if (fd.frequency === 'yearly') { body.month = Number(fd.month); body.day_of_month = Number(fd.day_of_month); }
        r = await api('PUT', `/recurring-tasks/${id}/schedule`, body);
      }
      closeSheet();
      await refresh();
      const st = r.run.status;
      if (st === 'sent') toast('Schedule saved and sent to bot');
      else if (st === 'not_configured') toast('Schedule saved. No bot webhook configured yet.', true);
      else toast(`Schedule saved, but delivery failed: ${r.run.delivery_error}`, true);
      return;
    }
  } catch (err) {
    toast(err.message, true);
    if (btn) btn.disabled = false;
  }
});

/* ---------- boot ---------- */
async function boot() {
  const sess = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ authenticated: false }));
  if (!sess.authenticated) return showLogin();
  S.owner = sess.owner || 'Micah';
  await refresh();
}

boot();
setInterval(() => { if (S.snap && !document.hidden) refresh({ quiet: true }).catch(() => {}); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.snap) refresh({ quiet: true }).catch(() => {}); });
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
