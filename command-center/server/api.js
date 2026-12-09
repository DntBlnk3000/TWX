import express from 'express';
import { config } from './config.js';
import { get, all, run, tx, insertRow, updateRow } from './db.js';
import { HttpError, parseBody, asyncH, nowIso, todayLocal, normalizeSchedule, isDate } from './util.js';
import { sendWebhook } from './webhook.js';

export const api = express.Router();

const JOB_STATUSES = ['active', 'closeout', 'upcoming', 'done'];
const PRIORITIES = ['low', 'normal', 'high'];
const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'];
const RUN_STATUSES = ['queued', 'sent', 'running', 'succeeded', 'failed', 'cancelled'];
const SKILL_STATUSES = ['draft', 'approved'];

/* ---------- schemas ---------- */
const jobSchema = {
  number: { t: 'str', req: true, max: 40 },
  name: { t: 'str', req: true, max: 200 },
  gc: { t: 'str', max: 200 },
  location: { t: 'str', max: 300 },
  status: { t: 'enum', values: JOB_STATUSES },
  contract_value: { t: 'num', nullable: true, min: 0 },
  percent_complete: { t: 'num', min: 0, max: 100 },
  key_dates: { t: 'keydates' },
  notes: { t: 'str', max: 20000 },
  dropbox_path: { t: 'str', max: 500 },
  procore_url: { t: 'str', max: 500 },
};
const contactSchema = {
  name: { t: 'str', req: true, max: 200 },
  company: { t: 'str', max: 200 },
  role: { t: 'str', max: 200 },
  email: { t: 'str', max: 200 },
  phone: { t: 'str', max: 60 },
  notes: { t: 'str', max: 20000 },
};
const todoSchema = {
  title: { t: 'str', req: true, max: 500 },
  notes: { t: 'str', max: 20000 },
  due_date: { t: 'date', nullable: true },
  priority: { t: 'enum', values: PRIORITIES },
  done: { t: 'bool' },
  assignee: { t: 'str', max: 200 },
};
const suggestionSchema = {
  title: { t: 'str', req: true, max: 500 },
  notes: { t: 'str', max: 20000 },
  due_date: { t: 'date', nullable: true },
  priority: { t: 'enum', values: PRIORITIES },
  assignee: { t: 'str', max: 200 },
  source: { t: 'str', max: 200 },
};
const taskSchema = {
  title: { t: 'str', req: true, max: 300 },
  frequency: { t: 'enum', req: true, values: FREQUENCIES },
  instructions: { t: 'str', max: 50000 },
  is_example: { t: 'bool' },
};

/* ---------- helpers ---------- */
const body = (req) => req.body ?? {};
const actorName = (req) => req.actor?.name || '';

function jobRow(ref) {
  if (ref === null || ref === undefined || ref === '') return null;
  const s = String(ref).trim();
  let row = get('SELECT * FROM jobs WHERE number = ?', s);
  if (!row && /^\d+$/.test(s)) row = get('SELECT * FROM jobs WHERE id = ?', Number(s));
  return row || null;
}
function needJob(ref) {
  const row = jobRow(ref);
  if (!row) throw new HttpError(404, `Job not found: ${ref}`);
  return row;
}

/** Reads job_id / job from a body. Returns undefined when absent, null for General, else the job id. */
function jobFromBody(b) {
  const has = 'job_id' in b ? 'job_id' : 'job' in b ? 'job' : null;
  if (!has) return undefined;
  const v = b[has];
  if (v === null || v === '' || String(v).toLowerCase() === 'general') return null;
  const ref = typeof v === 'object' ? (v.number ?? v.id) : v;
  const row = jobRow(ref);
  if (!row) throw new HttpError(400, `Unknown job: ${ref}`);
  return row.id;
}

function jobsFromBody(b, key = 'jobs', idsKey = 'job_ids') {
  const refs = b[key] ?? b[idsKey];
  if (refs === undefined) return undefined;
  if (!Array.isArray(refs)) throw new HttpError(400, `${key} must be an array of job numbers or ids`);
  const ids = [];
  const unknown = [];
  for (const r of refs) {
    const row = jobRow(typeof r === 'object' && r ? (r.number ?? r.id) : r);
    if (row) ids.push(row.id);
    else unknown.push(r);
  }
  return { ids: [...new Set(ids)], unknown };
}

const parseJson = (s, fallback = null) => {
  try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
};

function jobOut(r) {
  if (!r) return null;
  return { ...r, key_dates: parseJson(r.key_dates, []) };
}
const JOB_SELECT = `
  SELECT j.*,
    (SELECT COUNT(*) FROM todos t WHERE t.job_id = j.id AND t.done = 0) AS open_todos,
    (SELECT COUNT(*) FROM todos t WHERE t.job_id = j.id AND t.done = 0 AND t.due_date < ?) AS overdue_todos,
    (SELECT COUNT(*) FROM suggestions s WHERE s.job_id = j.id AND s.status = 'pending') AS pending_suggestions,
    (SELECT COUNT(*) FROM contact_jobs cj WHERE cj.job_id = j.id) AS contact_count
  FROM jobs j`;

function listJobs(where = '', ...params) {
  return all(`${JOB_SELECT} ${where} ORDER BY CASE j.status WHEN 'active' THEN 0 WHEN 'closeout' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, j.sort_order, j.number`, todayLocal(), ...params).map(jobOut);
}

function contactsOut(rows) {
  if (!rows.length) return [];
  const links = all(`SELECT cj.contact_id, j.id, j.number, j.name FROM contact_jobs cj JOIN jobs j ON j.id = cj.job_id ORDER BY j.number`);
  const by = new Map();
  for (const l of links) {
    if (!by.has(l.contact_id)) by.set(l.contact_id, []);
    by.get(l.contact_id).push({ id: l.id, number: l.number, name: l.name });
  }
  return rows.map((c) => {
    const jobs = by.get(c.id) || [];
    return { ...c, jobs, job_ids: jobs.map((j) => j.id), job_numbers: jobs.map((j) => j.number) };
  });
}

const TODO_SELECT = `SELECT t.*, j.number AS job_number, j.name AS job_name FROM todos t LEFT JOIN jobs j ON j.id = t.job_id`;
const todoOut = (r) => (r ? { ...r, done: !!r.done } : null);
const SUG_SELECT = `SELECT s.*, j.number AS job_number, j.name AS job_name FROM suggestions s LEFT JOIN jobs j ON j.id = s.job_id`;

function taskOut(r) {
  if (!r) return null;
  const job = r.job_id ? get('SELECT id, number, name FROM jobs WHERE id = ?', r.job_id) : null;
  const last = get('SELECT id, kind, status, result, created_at, updated_at FROM runs WHERE task_id = ? AND kind = ? ORDER BY id DESC LIMIT 1', r.id, 'run');
  return {
    id: r.id,
    title: r.title,
    frequency: r.frequency,
    job_id: r.job_id,
    job_number: job?.number ?? null,
    job_name: job?.name ?? null,
    instructions: r.instructions,
    schedule: parseJson(r.schedule),
    is_example: !!r.is_example,
    last_run: last || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}
const needTask = (id) => {
  const r = get('SELECT * FROM recurring_tasks WHERE id = ?', Number(id));
  if (!r) throw new HttpError(404, `Recurring task not found: ${id}`);
  return r;
};

const RUN_SELECT = `SELECT r.id, r.task_id, r.skill_id, r.kind, r.task_title, r.status, r.requested_by, r.result, r.delivery_error, r.created_at, r.updated_at, r.completed_at FROM runs r`;
const runOut = (r, withPayload = false) => {
  if (!r) return null;
  if (withPayload) return { ...r, payload: parseJson(get('SELECT payload FROM runs WHERE id = ?', r.id)?.payload) };
  return r;
};

const id = (req) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n)) throw new HttpError(400, 'Invalid id');
  return n;
};
const many = (b) => (Array.isArray(b) ? b : Array.isArray(b?.items) ? b.items : null);

/* ---------- meta ---------- */
api.get('/me', (req, res) => res.json({ actor: req.actor, timezone: config.timezone, today: todayLocal() }));

/* ---------- jobs ---------- */
api.get('/jobs', (req, res) => {
  const { status } = req.query;
  if (status) {
    const list = String(status).split(',').filter((s) => JOB_STATUSES.includes(s));
    return res.json(listJobs(`WHERE j.status IN (${list.map(() => '?').join(',') || "''"})`, ...list));
  }
  res.json(listJobs());
});
api.post('/jobs', (req, res) => {
  const v = parseBody(jobSchema, body(req));
  if (get('SELECT 1 FROM jobs WHERE number = ?', v.number)) throw new HttpError(409, `Job ${v.number} already exists`);
  const max = get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM jobs').m;
  const newId = insertRow('jobs', { ...v, sort_order: max + 1 });
  res.status(201).json(listJobs('WHERE j.id = ?', newId)[0]);
});
api.get('/jobs/:ref', (req, res) => {
  const j = needJob(req.params.ref);
  res.json(listJobs('WHERE j.id = ?', j.id)[0]);
});
api.patch('/jobs/:ref', (req, res) => {
  const j = needJob(req.params.ref);
  const v = parseBody(jobSchema, body(req), { partial: true });
  if (v.number && v.number.toLowerCase() !== j.number.toLowerCase() && get('SELECT 1 FROM jobs WHERE number = ?', v.number)) {
    throw new HttpError(409, `Job ${v.number} already exists`);
  }
  updateRow('jobs', j.id, v);
  res.json(listJobs('WHERE j.id = ?', j.id)[0]);
});
api.delete('/jobs/:ref', (req, res) => {
  const j = needJob(req.params.ref);
  run('DELETE FROM jobs WHERE id = ?', j.id);
  res.json({ deleted: true, id: j.id });
});
api.get('/jobs/:ref/todos', (req, res) => {
  const j = needJob(req.params.ref);
  req.query.job = String(j.id);
  res.json(queryTodos(req.query));
});
api.post('/jobs/:ref/todos', (req, res) => {
  const j = needJob(req.params.ref);
  res.status(201).json(createTodo({ ...body(req), job_id: j.id }, req));
});
api.get('/jobs/:ref/contacts', (req, res) => {
  const j = needJob(req.params.ref);
  res.json(contactsOut(all('SELECT c.* FROM contacts c JOIN contact_jobs cj ON cj.contact_id = c.id WHERE cj.job_id = ? ORDER BY c.name COLLATE NOCASE', j.id)));
});

/* ---------- contacts ---------- */
function queryContacts(q) {
  const where = [];
  const p = [];
  if (q.q) {
    const like = `%${String(q.q).toLowerCase().replace(/[%_]/g, (m) => '\\' + m)}%`;
    where.push(`(LOWER(c.name) LIKE ? ESCAPE '\\' OR LOWER(c.company) LIKE ? ESCAPE '\\' OR LOWER(c.role) LIKE ? ESCAPE '\\' OR LOWER(c.email) LIKE ? ESCAPE '\\' OR LOWER(c.phone) LIKE ? ESCAPE '\\' OR LOWER(c.notes) LIKE ? ESCAPE '\\')`);
    p.push(like, like, like, like, like, like);
  }
  if (q.job) {
    const j = needJob(q.job);
    where.push('EXISTS (SELECT 1 FROM contact_jobs cj WHERE cj.contact_id = c.id AND cj.job_id = ?)');
    p.push(j.id);
  }
  if (q.company) {
    where.push('LOWER(c.company) = ?');
    p.push(String(q.company).toLowerCase());
  }
  return contactsOut(all(`SELECT c.* FROM contacts c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.name COLLATE NOCASE`, ...p));
}
const setContactJobs = (contactId, ids) => {
  run('DELETE FROM contact_jobs WHERE contact_id = ?', contactId);
  for (const jid of ids) run('INSERT OR IGNORE INTO contact_jobs (contact_id, job_id) VALUES (?, ?)', contactId, jid);
};
const addContactJobs = (contactId, ids) => {
  for (const jid of ids) run('INSERT OR IGNORE INTO contact_jobs (contact_id, job_id) VALUES (?, ?)', contactId, jid);
};
const oneContact = (cid) => contactsOut(all('SELECT * FROM contacts WHERE id = ?', cid))[0];

api.get('/contacts', (req, res) => res.json(queryContacts(req.query)));
api.post('/contacts', (req, res) => {
  const b = body(req);
  const v = parseBody(contactSchema, b);
  const jobs = jobsFromBody(b);
  if (jobs?.unknown.length) throw new HttpError(400, `Unknown job(s): ${jobs.unknown.join(', ')}`);
  const cid = tx(() => {
    const newId = insertRow('contacts', v);
    if (jobs) setContactJobs(newId, jobs.ids);
    return newId;
  });
  res.status(201).json(oneContact(cid));
});

function normName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

api.post('/contacts/import', (req, res) => {
  const b = body(req);
  const items = many(b) || b.contacts;
  if (!Array.isArray(items)) throw new HttpError(400, 'Send {"contacts": [...]} or a JSON array of contacts');
  if (items.length > 2000) throw new HttpError(400, 'Import at most 2000 contacts per request');
  const mode = (!Array.isArray(b) && b.on_duplicate) || 'merge';
  if (!['merge', 'skip', 'create'].includes(mode)) throw new HttpError(400, 'on_duplicate must be merge, skip or create');
  const out = { created: 0, updated: 0, skipped: 0, errors: 0, results: [], warnings: [] };
  tx(() => {
    items.forEach((item, index) => {
      try {
        const v = parseBody(contactSchema, item);
        const jobs = jobsFromBody(item);
        if (jobs?.unknown.length) out.warnings.push({ index, warning: `Unknown job(s) ignored: ${jobs.unknown.join(', ')}` });
        const jobIds = jobs?.ids || [];
        let existing = null;
        if (mode !== 'create') {
          const email = (v.email || '').toLowerCase();
          if (email) existing = get('SELECT * FROM contacts WHERE LOWER(email) = ?', email);
          if (!existing) {
            const same = all('SELECT * FROM contacts WHERE LOWER(name) = ?', normName(v.name));
            existing = same.find((c) => normName(c.company) === normName(v.company) && (!v.email || !c.email)) || null;
          }
        }
        if (existing) {
          if (mode === 'skip') {
            out.skipped++;
            out.results.push({ index, id: existing.id, action: 'skipped' });
            return;
          }
          const patch = {};
          for (const k of ['company', 'role', 'email', 'phone']) if (v[k] && !existing[k]) patch[k] = v[k];
          if (v.notes && !existing.notes.includes(v.notes)) patch.notes = existing.notes ? `${existing.notes}\n${v.notes}` : v.notes;
          if (Object.keys(patch).length) updateRow('contacts', existing.id, patch);
          addContactJobs(existing.id, jobIds);
          out.updated++;
          out.results.push({ index, id: existing.id, action: 'updated' });
        } else {
          const newId = insertRow('contacts', v);
          addContactJobs(newId, jobIds);
          out.created++;
          out.results.push({ index, id: newId, action: 'created' });
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        out.errors++;
        out.results.push({ index, action: 'error', error: [e.message, ...(e.details || [])].join(': ') });
      }
    });
  });
  res.status(out.errors && !out.created && !out.updated && !out.skipped ? 400 : 200).json(out);
});
api.get('/contacts/:id', (req, res) => {
  const c = oneContact(id(req));
  if (!c) throw new HttpError(404, 'Contact not found');
  res.json(c);
});
api.patch('/contacts/:id', (req, res) => {
  const cid = id(req);
  if (!get('SELECT 1 FROM contacts WHERE id = ?', cid)) throw new HttpError(404, 'Contact not found');
  const b = body(req);
  const v = parseBody(contactSchema, b, { partial: true });
  const jobs = jobsFromBody(b);
  const add = jobsFromBody(b, 'add_jobs', 'add_job_ids');
  const rem = jobsFromBody(b, 'remove_jobs', 'remove_job_ids');
  for (const g of [jobs, add, rem]) if (g?.unknown.length) throw new HttpError(400, `Unknown job(s): ${g.unknown.join(', ')}`);
  tx(() => {
    updateRow('contacts', cid, v);
    if (jobs) setContactJobs(cid, jobs.ids);
    if (add) addContactJobs(cid, add.ids);
    if (rem) for (const jid of rem.ids) run('DELETE FROM contact_jobs WHERE contact_id = ? AND job_id = ?', cid, jid);
  });
  res.json(oneContact(cid));
});
api.delete('/contacts/:id', (req, res) => {
  const cid = id(req);
  if (!get('SELECT 1 FROM contacts WHERE id = ?', cid)) throw new HttpError(404, 'Contact not found');
  run('DELETE FROM contacts WHERE id = ?', cid);
  res.json({ deleted: true, id: cid });
});

/* ---------- todos ---------- */
function queryTodos(q) {
  const where = [];
  const p = [];
  if (q.job !== undefined && q.job !== '') {
    if (String(q.job).toLowerCase() === 'general') where.push('t.job_id IS NULL');
    else { where.push('t.job_id = ?'); p.push(needJob(q.job).id); }
  }
  const status = q.status || 'open';
  if (status === 'open') where.push('t.done = 0');
  else if (status === 'done') where.push('t.done = 1');
  else if (status !== 'all') throw new HttpError(400, 'status must be open, done or all');
  const today = todayLocal();
  if (q.due === 'today') { where.push('t.due_date = ?'); p.push(today); }
  if (q.due === 'overdue') { where.push('t.done = 0 AND t.due_date < ?'); p.push(today); }
  if (q.due_before) { if (!isDate(q.due_before)) throw new HttpError(400, 'due_before must be YYYY-MM-DD'); where.push('t.due_date <= ?'); p.push(q.due_before); }
  if (q.priority) { where.push('t.priority = ?'); p.push(String(q.priority)); }
  if (q.assignee) { where.push('LOWER(t.assignee) = ?'); p.push(String(q.assignee).toLowerCase()); }
  if (q.q) { where.push('(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ?)'); const l = `%${String(q.q).toLowerCase()}%`; p.push(l, l); }
  const limit = Math.min(Number(q.limit) || 1000, 5000);
  return all(
    `${TODO_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.done, (t.due_date IS NULL), t.due_date, CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.id LIMIT ${limit}`,
    ...p,
  ).map(todoOut);
}
function createTodo(b, req) {
  const v = parseBody(todoSchema, b);
  const jid = jobFromBody(b);
  const row = { ...v, job_id: jid ?? null, created_by: b.created_by ? String(b.created_by).slice(0, 100) : actorName(req) };
  if (row.done) row.done_at = nowIso();
  return todoOut(get(`${TODO_SELECT} WHERE t.id = ?`, insertRow('todos', row)));
}
api.get('/todos', (req, res) => res.json(queryTodos(req.query)));
api.post('/todos', (req, res) => {
  const items = many(body(req));
  if (items) return res.status(201).json({ created: tx(() => items.map((i) => createTodo(i, req))) });
  res.status(201).json(createTodo(body(req), req));
});
api.get('/todos/:id', (req, res) => {
  const t = get(`${TODO_SELECT} WHERE t.id = ?`, id(req));
  if (!t) throw new HttpError(404, 'To-do not found');
  res.json(todoOut(t));
});
api.patch('/todos/:id', (req, res) => {
  const tid = id(req);
  const cur = get('SELECT * FROM todos WHERE id = ?', tid);
  if (!cur) throw new HttpError(404, 'To-do not found');
  const b = body(req);
  const v = parseBody(todoSchema, b, { partial: true });
  const jid = jobFromBody(b);
  if (jid !== undefined) v.job_id = jid;
  if ('done' in v && v.done !== cur.done) v.done_at = v.done ? nowIso() : null;
  updateRow('todos', tid, v);
  res.json(todoOut(get(`${TODO_SELECT} WHERE t.id = ?`, tid)));
});
api.delete('/todos/:id', (req, res) => {
  const tid = id(req);
  if (!get('SELECT 1 FROM todos WHERE id = ?', tid)) throw new HttpError(404, 'To-do not found');
  run('DELETE FROM todos WHERE id = ?', tid);
  res.json({ deleted: true, id: tid });
});

/* ---------- suggestions ---------- */
function createSuggestion(b, req) {
  const v = parseBody(suggestionSchema, b);
  const jid = jobFromBody(b) ?? null;
  const dup = get(
    `SELECT id FROM suggestions WHERE status = 'pending' AND job_id IS ? AND LOWER(title) = ?`,
    jid,
    v.title.toLowerCase(),
  );
  if (dup) return { ...get(`${SUG_SELECT} WHERE s.id = ?`, dup.id), duplicate: true };
  const row = { ...v, job_id: jid, source: v.source || actorName(req) };
  return get(`${SUG_SELECT} WHERE s.id = ?`, insertRow('suggestions', row));
}
api.get('/suggestions', (req, res) => {
  const where = [];
  const p = [];
  const status = req.query.status || 'pending';
  if (status !== 'all') { where.push('s.status = ?'); p.push(status); }
  if (req.query.job) {
    if (String(req.query.job).toLowerCase() === 'general') where.push('s.job_id IS NULL');
    else { where.push('s.job_id = ?'); p.push(needJob(req.query.job).id); }
  }
  res.json(all(`${SUG_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 1000`, ...p));
});
api.post('/suggestions', (req, res) => {
  const items = many(body(req));
  if (items) return res.status(201).json({ created: tx(() => items.map((i) => createSuggestion(i, req))) });
  const s = createSuggestion(body(req), req);
  res.status(s.duplicate ? 200 : 201).json(s);
});
api.get('/suggestions/:id', (req, res) => {
  const s = get(`${SUG_SELECT} WHERE s.id = ?`, id(req));
  if (!s) throw new HttpError(404, 'Suggestion not found');
  res.json(s);
});
api.post('/suggestions/:id/accept', (req, res) => {
  const sid = id(req);
  const s = get('SELECT * FROM suggestions WHERE id = ?', sid);
  if (!s) throw new HttpError(404, 'Suggestion not found');
  if (s.status !== 'pending') throw new HttpError(409, `Suggestion is already ${s.status}`);
  const b = body(req);
  const overrides = parseBody({ ...todoSchema, title: { t: 'str', max: 500 } }, b, { partial: true });
  const todo = tx(() => {
    const tid = insertRow('todos', {
      job_id: s.job_id,
      title: overrides.title || s.title,
      notes: overrides.notes ?? s.notes,
      due_date: overrides.due_date === undefined ? s.due_date : overrides.due_date,
      priority: overrides.priority || s.priority,
      assignee: overrides.assignee ?? s.assignee,
      created_by: s.source || actorName(req),
    });
    updateRow('suggestions', sid, { status: 'accepted', todo_id: tid, resolved_at: nowIso() });
    return todoOut(get(`${TODO_SELECT} WHERE t.id = ?`, tid));
  });
  res.json({ suggestion: get(`${SUG_SELECT} WHERE s.id = ?`, sid), todo });
});
api.post('/suggestions/:id/dismiss', (req, res) => {
  const sid = id(req);
  const s = get('SELECT * FROM suggestions WHERE id = ?', sid);
  if (!s) throw new HttpError(404, 'Suggestion not found');
  if (s.status === 'pending') updateRow('suggestions', sid, { status: 'dismissed', resolved_at: nowIso() });
  res.json(get(`${SUG_SELECT} WHERE s.id = ?`, sid));
});
api.delete('/suggestions/:id', (req, res) => {
  const sid = id(req);
  if (!get('SELECT 1 FROM suggestions WHERE id = ?', sid)) throw new HttpError(404, 'Suggestion not found');
  run('DELETE FROM suggestions WHERE id = ?', sid);
  res.json({ deleted: true, id: sid });
});

/* ---------- recurring tasks + runs ---------- */
function baseUrl(req) {
  return config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
}

async function dispatchRun(req, task, kind, requestedBy) {
  const job = task.job_id ? get('SELECT id, number, name FROM jobs WHERE id = ?', task.job_id) : null;
  const schedule = parseJson(task.schedule);
  const runId = insertRow('runs', {
    task_id: task.id,
    kind,
    task_title: task.title,
    status: 'queued',
    requested_by: requestedBy,
  });
  const payload = {
    event: kind === 'run' ? 'run_requested' : 'schedule_changed',
    run_id: runId,
    task_id: task.id,
    title: task.title,
    frequency: task.frequency,
    instructions: task.instructions,
    job,
    requested_by: requestedBy,
    schedule,
    requested_at: nowIso(),
    callback: {
      method: 'PATCH',
      url: `${baseUrl(req)}/api/runs/${runId}`,
      body: { status: 'running | succeeded | failed', result: 'text or markdown summary of what was done' },
    },
  };
  run('UPDATE runs SET payload = ? WHERE id = ?', JSON.stringify(payload), runId);
  const r = await sendWebhook(payload);
  if (r.ok) updateRow('runs', runId, { status: 'sent' });
  else updateRow('runs', runId, { status: r.configured ? 'delivery_failed' : 'not_configured', delivery_error: r.error });
  return runOut(get(`${RUN_SELECT} WHERE r.id = ?`, runId), true);
}

api.get('/recurring-tasks', (req, res) => {
  const where = [];
  const p = [];
  if (req.query.frequency) { where.push('frequency = ?'); p.push(String(req.query.frequency)); }
  if (req.query.job) { where.push('job_id = ?'); p.push(needJob(req.query.job).id); }
  res.json(all(`SELECT * FROM recurring_tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE frequency WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 WHEN 'monthly' THEN 2 ELSE 3 END, title COLLATE NOCASE`, ...p).map(taskOut));
});
api.post('/recurring-tasks', asyncH(async (req, res) => {
  const b = body(req);
  const v = parseBody(taskSchema, b);
  const jid = jobFromBody(b);
  const schedule = b.schedule ? normalizeSchedule(b.schedule) : null;
  const tid = insertRow('recurring_tasks', { ...v, job_id: jid ?? null, schedule: schedule ? JSON.stringify(schedule) : null });
  if (schedule) await dispatchRun(req, needTask(tid), 'schedule', actorName(req));
  res.status(201).json(taskOut(needTask(tid)));
}));
api.get('/recurring-tasks/:id', (req, res) => res.json(taskOut(needTask(req.params.id))));
api.patch('/recurring-tasks/:id', asyncH(async (req, res) => {
  const cur = needTask(req.params.id);
  const b = body(req);
  const v = parseBody(taskSchema, b, { partial: true });
  const jid = jobFromBody(b);
  if (jid !== undefined) v.job_id = jid;
  let scheduleChanged = false;
  if ('schedule' in b) {
    const s = b.schedule === null ? null : normalizeSchedule(b.schedule);
    const str = s ? JSON.stringify(s) : null;
    if (str !== cur.schedule) { v.schedule = str; scheduleChanged = true; }
  }
  updateRow('recurring_tasks', cur.id, v);
  if (scheduleChanged) await dispatchRun(req, needTask(cur.id), 'schedule', actorName(req));
  res.json(taskOut(needTask(cur.id)));
}));
api.delete('/recurring-tasks/:id', (req, res) => {
  const t = needTask(req.params.id);
  run('DELETE FROM recurring_tasks WHERE id = ?', t.id);
  res.json({ deleted: true, id: t.id });
});
async function setSchedule(req, res, clear) {
  const cur = needTask(req.params.id);
  const b = body(req);
  const input = clear ? null : 'schedule' in b ? b.schedule : b;
  const s = input === null ? null : normalizeSchedule(input);
  updateRow('recurring_tasks', cur.id, { schedule: s ? JSON.stringify(s) : null });
  const r = await dispatchRun(req, needTask(cur.id), 'schedule', b.requested_by || actorName(req));
  res.json({ task: taskOut(needTask(cur.id)), run: r });
}
api.put('/recurring-tasks/:id/schedule', asyncH((req, res) => setSchedule(req, res, false)));
api.delete('/recurring-tasks/:id/schedule', asyncH((req, res) => setSchedule(req, res, true)));
api.post('/recurring-tasks/:id/run', asyncH(async (req, res) => {
  const t = needTask(req.params.id);
  const by = body(req).requested_by ? String(body(req).requested_by).slice(0, 100) : actorName(req);
  const r = await dispatchRun(req, t, 'run', by);
  res.status(r.status === 'sent' ? 201 : 202).json(r);
}));
api.get('/recurring-tasks/:id/runs', (req, res) => {
  const t = needTask(req.params.id);
  res.json(all(`${RUN_SELECT} WHERE r.task_id = ? ORDER BY r.id DESC LIMIT 100`, t.id).map((r) => runOut(r)));
});

api.get('/runs', (req, res) => {
  const where = [];
  const p = [];
  if (req.query.status) { where.push('r.status = ?'); p.push(String(req.query.status)); }
  if (req.query.task_id) { where.push('r.task_id = ?'); p.push(Number(req.query.task_id)); }
  if (req.query.kind) { where.push('r.kind = ?'); p.push(String(req.query.kind)); }
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  res.json(all(`${RUN_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT ${limit}`, ...p));
});
api.get('/runs/:id', (req, res) => {
  const r = get(`${RUN_SELECT} WHERE r.id = ?`, id(req));
  if (!r) throw new HttpError(404, 'Run not found');
  res.json(runOut(r, true));
});
api.patch('/runs/:id', (req, res) => {
  const rid = id(req);
  if (!get('SELECT 1 FROM runs WHERE id = ?', rid)) throw new HttpError(404, 'Run not found');
  const b = body(req);
  const v = {};
  if (b.status !== undefined) {
    const s = String(b.status).toLowerCase();
    if (!RUN_STATUSES.includes(s)) throw new HttpError(400, `status must be one of: ${RUN_STATUSES.join(', ')}`);
    v.status = s;
    v.completed_at = ['succeeded', 'failed', 'cancelled'].includes(s) ? nowIso() : null;
  }
  if (b.result !== undefined) {
    const r = typeof b.result === 'string' ? b.result : JSON.stringify(b.result, null, 2);
    if (r.length > 100000) throw new HttpError(400, 'result is too long');
    v.result = r;
  }
  if (!Object.keys(v).length) throw new HttpError(400, 'Provide status and/or result');
  updateRow('runs', rid, v);
  res.json(runOut(get(`${RUN_SELECT} WHERE r.id = ?`, rid), true));
});
api.post('/runs/:id/resend', asyncH(async (req, res) => {
  const r = get('SELECT * FROM runs WHERE id = ?', id(req));
  if (!r) throw new HttpError(404, 'Run not found');
  const payload = parseJson(r.payload);
  if (!payload) throw new HttpError(409, 'Run has no stored payload');
  const out = await sendWebhook(payload);
  if (out.ok) updateRow('runs', r.id, { status: 'sent', delivery_error: '' });
  else updateRow('runs', r.id, { status: out.configured ? 'delivery_failed' : 'not_configured', delivery_error: out.error });
  res.json(runOut(get(`${RUN_SELECT} WHERE r.id = ?`, r.id), true));
}));
api.delete('/runs/:id', (req, res) => {
  const rid = id(req);
  run('DELETE FROM runs WHERE id = ?', rid);
  res.json({ deleted: true, id: rid });
});

/* ---------- skills ---------- */
const skillSchema = {
  name: { t: 'str', req: true, max: 200 },
  slug: { t: 'str', max: 120 },
  goal: { t: 'str', max: 5000 },
  inputs: { t: 'str', max: 5000 },
  rules: { t: 'str', max: 100000 },
  expected_output: { t: 'str', max: 10000 },
  example_result: { t: 'str', max: 50000 },
  taught_by: { t: 'str', max: 120 },
  status: { t: 'enum', values: SKILL_STATUSES },
};

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

function parseStringList(v, fieldName) {
  if (v === undefined) return undefined;
  if (v === null) return [];
  let items;
  if (Array.isArray(v)) items = v;
  else if (typeof v === 'string') items = v.split(/[\n,]+/);
  else throw new HttpError(400, `${fieldName} must be an array of strings`);
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const s = String(raw ?? '').trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s.slice(0, 200));
  }
  return out;
}

function skillRow(ref) {
  if (ref === null || ref === undefined || ref === '') return null;
  const s = String(ref).trim();
  let row = get('SELECT * FROM skills WHERE slug = ?', s);
  if (!row && /^\d+$/.test(s)) row = get('SELECT * FROM skills WHERE id = ?', Number(s));
  return row || null;
}

function needSkill(ref) {
  const row = skillRow(ref);
  if (!row) throw new HttpError(404, `Skill not found: ${ref}`);
  return row;
}

const setSkillJobs = (skillId, ids) => {
  run('DELETE FROM skill_jobs WHERE skill_id = ?', skillId);
  for (const jid of ids) run('INSERT OR IGNORE INTO skill_jobs (skill_id, job_id) VALUES (?, ?)', skillId, jid);
};

function skillsOut(rows, { withVersions = false } = {}) {
  if (!rows.length) return [];
  const links = all('SELECT sj.skill_id, j.id, j.number, j.name FROM skill_jobs sj JOIN jobs j ON j.id = sj.job_id ORDER BY j.number');
  const jobsBySkill = new Map();
  for (const l of links) {
    if (!jobsBySkill.has(l.skill_id)) jobsBySkill.set(l.skill_id, []);
    jobsBySkill.get(l.skill_id).push({ id: l.id, number: l.number, name: l.name });
  }
  const versionsBySkill = new Map();
  if (withVersions) {
    const ids = rows.map((r) => r.id);
    const vrows = all(`SELECT * FROM skill_versions WHERE skill_id IN (${ids.map(() => '?').join(',')}) ORDER BY version DESC, id DESC`, ...ids);
    for (const v of vrows) {
      if (!versionsBySkill.has(v.skill_id)) versionsBySkill.set(v.skill_id, []);
      versionsBySkill.get(v.skill_id).push({
        id: v.id,
        version: v.version,
        snapshot: parseJson(v.snapshot, {}),
        edited_by: v.edited_by,
        created_at: v.created_at,
      });
    }
  }
  const versionCounts = new Map();
  for (const c of all('SELECT skill_id, COUNT(*) AS n FROM skill_versions GROUP BY skill_id')) versionCounts.set(c.skill_id, c.n);
  return rows.map((r) => {
    const sj = jobsBySkill.get(r.id) || [];
    const last = get('SELECT id, kind, status, result, created_at, updated_at FROM runs WHERE skill_id = ? ORDER BY id DESC LIMIT 1', r.id);
    const base = {
      id: r.id,
      slug: r.slug,
      name: r.name,
      trigger_phrases: parseJson(r.trigger_phrases, []),
      goal: r.goal,
      inputs: r.inputs,
      rules: r.rules,
      expected_output: r.expected_output,
      example_result: r.example_result,
      tools: parseJson(r.tools, []),
      jobs: sj,
      job_ids: sj.map((j) => j.id),
      job_numbers: sj.map((j) => j.number),
      taught_by: r.taught_by,
      status: r.status,
      version: r.version,
      version_count: versionCounts.get(r.id) || 0,
      last_run: last || null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
    if (withVersions) base.versions = versionsBySkill.get(r.id) || [];
    return base;
  });
}

const oneSkill = (sid, opts) => skillsOut(all('SELECT * FROM skills WHERE id = ?', sid), opts)[0];

function snapshotSkill(s) {
  return {
    slug: s.slug,
    name: s.name,
    trigger_phrases: s.trigger_phrases,
    goal: s.goal,
    inputs: s.inputs,
    rules: s.rules,
    expected_output: s.expected_output,
    example_result: s.example_result,
    tools: s.tools,
    job_numbers: s.job_numbers,
    taught_by: s.taught_by,
    status: s.status,
    updated_at: s.updated_at,
  };
}

function normPhrase(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function bigrams(s) {
  const set = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const bg = s.slice(i, i + 2);
    set.set(bg, (set.get(bg) || 0) + 1);
  }
  return set;
}

function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const ba = bigrams(a);
  const bb = bigrams(b);
  let overlap = 0;
  for (const [k, v] of ba) overlap += Math.min(v, bb.get(k) || 0);
  return (2 * overlap) / (a.length - 1 + b.length - 1);
}

function scorePhrase(queryNorm, queryTokens, candidateRaw) {
  const candNorm = normPhrase(candidateRaw);
  if (!candNorm) return { score: 0, type: 'none' };
  if (candNorm === queryNorm) return { score: 1.0, type: 'exact' };
  if (candNorm.includes(queryNorm) || queryNorm.includes(candNorm)) {
    const ratio = Math.min(queryNorm.length, candNorm.length) / Math.max(queryNorm.length, candNorm.length);
    return { score: 0.72 + 0.23 * ratio, type: 'fuzzy' };
  }
  const candTokens = candNorm.split(' ').filter(Boolean);
  const candSet = new Set(candTokens);
  let shared = 0;
  for (const t of queryTokens) {
    if (candSet.has(t)) shared += 1;
    else if (t.length >= 3 && candTokens.some((ct) => ct.startsWith(t) || t.startsWith(ct))) shared += 0.75;
  }
  const union = new Set([...queryTokens, ...candTokens]).size || 1;
  const tokenScore = shared / union;
  const dice = diceSimilarity(queryNorm, candNorm);
  const combined = Math.max(tokenScore * 0.9, dice * 0.85, tokenScore * 0.6 + dice * 0.4);
  return { score: Number(combined.toFixed(4)), type: combined >= 0.3 ? 'fuzzy' : 'none' };
}

function matchSkills(query, allSkills) {
  const qNorm = normPhrase(query);
  if (!qNorm) return { query, match: null, matched_phrase: null, match_type: 'none', score: 0, candidates: [] };
  const qTokens = qNorm.split(' ').filter(Boolean);
  const scored = [];
  for (const s of allSkills) {
    let best = { score: 0, type: 'none', phrase: null };
    for (const p of s.trigger_phrases) {
      const r = scorePhrase(qNorm, qTokens, p);
      if (r.score > best.score) best = { ...r, phrase: p };
    }
    const nameScore = scorePhrase(qNorm, qTokens, s.name);
    if (nameScore.type === 'exact' && best.type !== 'exact') {
      best = { score: 0.98, type: 'exact', phrase: s.name };
    } else if (nameScore.score * 0.92 > best.score) {
      best = { score: Number((nameScore.score * 0.92).toFixed(4)), type: nameScore.score * 0.92 >= 0.3 ? 'fuzzy' : 'none', phrase: s.name };
    }
    const slugScore = scorePhrase(qNorm, qTokens, s.slug.replace(/-/g, ' '));
    if (slugScore.type === 'exact' && best.type !== 'exact') {
      best = { score: 0.98, type: 'exact', phrase: s.slug };
    } else if (slugScore.score * 0.9 > best.score) {
      best = { score: Number((slugScore.score * 0.9).toFixed(4)), type: slugScore.score * 0.9 >= 0.3 ? 'fuzzy' : 'none', phrase: s.slug };
    }
    if (best.type !== 'none' && best.score >= 0.3) {
      scored.push({ skill: s, score: best.score, match_type: best.type, matched_phrase: best.phrase });
    }
  }
  scored.sort((a, b) => {
    if (a.match_type === 'exact' && b.match_type !== 'exact') return -1;
    if (b.match_type === 'exact' && a.match_type !== 'exact') return 1;
    if (Math.abs(b.score - a.score) > 0.02) return b.score - a.score;
    if (a.skill.status !== b.skill.status) return a.skill.status === 'approved' ? -1 : 1;
    return a.skill.name.localeCompare(b.skill.name);
  });
  const top = scored[0] || null;
  return {
    query,
    match: top ? top.skill : null,
    matched_phrase: top ? top.matched_phrase : null,
    match_type: top ? top.match_type : 'none',
    score: top ? top.score : 0,
    candidates: scored.slice(0, 5).map((c) => ({
      slug: c.skill.slug,
      name: c.skill.name,
      status: c.skill.status,
      score: c.score,
      match_type: c.match_type,
      matched_phrase: c.matched_phrase,
    })),
  };
}

function querySkills(q = {}) {
  const where = [];
  const p = [];
  if (q.status && q.status !== 'all') {
    if (!SKILL_STATUSES.includes(String(q.status).toLowerCase())) throw new HttpError(400, 'status must be draft, approved or all');
    where.push('s.status = ?');
    p.push(String(q.status).toLowerCase());
  }
  if (q.job) {
    const j = needJob(q.job);
    where.push('EXISTS (SELECT 1 FROM skill_jobs sj WHERE sj.skill_id = s.id AND sj.job_id = ?)');
    p.push(j.id);
  }
  let rows = skillsOut(all(`SELECT s.* FROM skills s ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE s.status WHEN 'approved' THEN 0 ELSE 1 END, s.name COLLATE NOCASE`, ...p));
  if (q.tool) {
    const want = String(q.tool).trim().toLowerCase();
    rows = rows.filter((s) => s.tools.some((t) => t.toLowerCase() === want));
  }
  if (q.q) {
    const needle = String(q.q).trim().toLowerCase();
    rows = rows.filter((s) =>
      [s.name, s.slug, s.goal, s.inputs, s.rules, s.expected_output, s.taught_by, ...s.trigger_phrases, ...s.tools, ...s.job_numbers]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }
  return rows;
}

function requireOwner(req) {
  if (req.actor?.type !== 'owner') throw new HttpError(403, 'Owner session required for this action');
}

api.get('/skills', (req, res) => res.json(querySkills(req.query)));

api.get('/skills/match', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) throw new HttpError(400, 'Query parameter q is required');
  const statusFilter = req.query.status && SKILL_STATUSES.includes(String(req.query.status).toLowerCase()) ? String(req.query.status).toLowerCase() : null;
  const list = statusFilter ? querySkills({ status: statusFilter }) : querySkills();
  res.json(matchSkills(q, list));
});

api.get('/skills/export', (req, res) => {
  requireOwner(req);
  const list = skillsOut(all('SELECT * FROM skills ORDER BY name COLLATE NOCASE'), { withVersions: true });
  res.json({
    exported_at: nowIso(),
    format_version: 1,
    skills: list.map((s) => ({
      slug: s.slug,
      name: s.name,
      trigger_phrases: s.trigger_phrases,
      goal: s.goal,
      inputs: s.inputs,
      rules: s.rules,
      expected_output: s.expected_output,
      example_result: s.example_result,
      tools: s.tools,
      jobs: s.job_numbers,
      taught_by: s.taught_by,
      status: s.status,
      version: s.version,
      versions: s.versions,
      created_at: s.created_at,
      updated_at: s.updated_at,
    })),
  });
});

api.post('/skills/import', (req, res) => {
  requireOwner(req);
  const b = body(req);
  const items = Array.isArray(b) ? b : Array.isArray(b.skills) ? b.skills : null;
  if (!items) throw new HttpError(400, 'Send {"skills": [...]} or a JSON array of skills');
  if (items.length > 500) throw new HttpError(400, 'Import at most 500 skills per request');
  const out = { created: 0, updated: 0, errors: 0, results: [] };
  tx(() => {
    items.forEach((item, index) => {
      try {
        const v = parseBody(skillSchema, item);
        const slug = slugify(v.slug || v.name);
        if (!slug) throw new HttpError(400, 'Skill slug cannot be empty');
        const triggers = parseStringList(item.trigger_phrases, 'trigger_phrases') ?? [];
        const tools = parseStringList(item.tools, 'tools') ?? [];
        const jobs = jobsFromBody(item);
        const existing = get('SELECT * FROM skills WHERE slug = ?', slug);
        if (existing) {
          const prev = oneSkill(existing.id);
          insertRow('skill_versions', {
            skill_id: existing.id,
            version: existing.version,
            snapshot: JSON.stringify(snapshotSkill(prev)),
            edited_by: actorName(req),
          });
          updateRow('skills', existing.id, {
            name: v.name,
            trigger_phrases: JSON.stringify(triggers),
            goal: v.goal ?? '',
            inputs: v.inputs ?? '',
            rules: v.rules ?? '',
            expected_output: v.expected_output ?? '',
            example_result: v.example_result ?? '',
            tools: JSON.stringify(tools),
            taught_by: v.taught_by ?? existing.taught_by,
            status: v.status ?? existing.status,
            version: existing.version + 1,
          });
          if (jobs) setSkillJobs(existing.id, jobs.ids);
          out.updated++;
          out.results.push({ index, slug, id: existing.id, action: 'updated' });
        } else {
          const newId = insertRow('skills', {
            slug,
            name: v.name,
            trigger_phrases: JSON.stringify(triggers),
            goal: v.goal ?? '',
            inputs: v.inputs ?? '',
            rules: v.rules ?? '',
            expected_output: v.expected_output ?? '',
            example_result: v.example_result ?? '',
            tools: JSON.stringify(tools),
            taught_by: v.taught_by || actorName(req),
            status: v.status || 'draft',
            version: Number.isInteger(item.version) && item.version >= 1 ? item.version : 1,
          });
          if (jobs) setSkillJobs(newId, jobs.ids);
          if (Array.isArray(item.versions)) {
            for (const ver of item.versions) {
              if (!ver || !ver.snapshot) continue;
              run(
                'INSERT INTO skill_versions (skill_id, version, snapshot, edited_by, created_at) VALUES (?, ?, ?, ?, ?)',
                newId,
                Number(ver.version) || 1,
                typeof ver.snapshot === 'string' ? ver.snapshot : JSON.stringify(ver.snapshot),
                String(ver.edited_by || ''),
                ver.created_at || nowIso(),
              );
            }
          }
          out.created++;
          out.results.push({ index, slug, id: newId, action: 'created' });
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        out.errors++;
        out.results.push({ index, action: 'error', error: [e.message, ...(e.details || [])].join(': ') });
      }
    });
  });
  res.status(out.errors && !out.created && !out.updated ? 400 : 200).json(out);
});

api.get('/skills/:slug', (req, res) => {
  const s = needSkill(req.params.slug);
  res.json(oneSkill(s.id, { withVersions: true }));
});

api.post('/skills', (req, res) => {
  const b = body(req);
  const v = parseBody(skillSchema, b);
  let slug = v.slug ? slugify(v.slug) : slugify(v.name);
  if (!slug) throw new HttpError(400, 'Could not derive a valid slug from name');
  if (v.slug && get('SELECT 1 FROM skills WHERE slug = ?', slug)) {
    throw new HttpError(409, `Skill with slug "${slug}" already exists`);
  }
  if (!v.slug) {
    let candidate = slug;
    let n = 2;
    while (get('SELECT 1 FROM skills WHERE slug = ?', candidate)) candidate = `${slug}-${n++}`;
    slug = candidate;
  }
  const triggers = parseStringList(b.trigger_phrases, 'trigger_phrases') ?? [];
  const tools = parseStringList(b.tools, 'tools') ?? [];
  const jobs = jobsFromBody(b);
  if (jobs?.unknown.length) throw new HttpError(400, `Unknown job(s): ${jobs.unknown.join(', ')}`);
  const sid = tx(() => {
    const newId = insertRow('skills', {
      slug,
      name: v.name,
      trigger_phrases: JSON.stringify(triggers),
      goal: v.goal ?? '',
      inputs: v.inputs ?? '',
      rules: v.rules ?? '',
      expected_output: v.expected_output ?? '',
      example_result: v.example_result ?? '',
      tools: JSON.stringify(tools),
      taught_by: v.taught_by || actorName(req),
      status: v.status || 'draft',
      version: 1,
    });
    if (jobs) setSkillJobs(newId, jobs.ids);
    return newId;
  });
  res.status(201).json(oneSkill(sid, { withVersions: true }));
});

function updateSkillHandler(req, res) {
  const cur = needSkill(req.params.slug);
  const b = body(req);
  const v = parseBody(skillSchema, b, { partial: true });
  if (v.slug !== undefined) {
    v.slug = slugify(v.slug);
    if (!v.slug) throw new HttpError(400, 'slug cannot be empty');
    if (v.slug.toLowerCase() !== cur.slug.toLowerCase() && get('SELECT 1 FROM skills WHERE slug = ?', v.slug)) {
      throw new HttpError(409, `Skill with slug "${v.slug}" already exists`);
    }
  }
  const triggers = 'trigger_phrases' in b ? parseStringList(b.trigger_phrases, 'trigger_phrases') : undefined;
  const tools = 'tools' in b ? parseStringList(b.tools, 'tools') : undefined;
  const jobs = jobsFromBody(b);
  if (jobs?.unknown.length) throw new HttpError(400, `Unknown job(s): ${jobs.unknown.join(', ')}`);

  const prev = oneSkill(cur.id);
  tx(() => {
    insertRow('skill_versions', {
      skill_id: cur.id,
      version: cur.version,
      snapshot: JSON.stringify(snapshotSkill(prev)),
      edited_by: actorName(req),
    });
    const patch = { ...v, version: cur.version + 1 };
    if (triggers !== undefined) patch.trigger_phrases = JSON.stringify(triggers);
    if (tools !== undefined) patch.tools = JSON.stringify(tools);
    updateRow('skills', cur.id, patch);
    if (jobs) setSkillJobs(cur.id, jobs.ids);
  });
  res.json(oneSkill(cur.id, { withVersions: true }));
}

api.put('/skills/:slug', updateSkillHandler);
api.patch('/skills/:slug', updateSkillHandler);

api.post('/skills/:slug/approve', (req, res) => {
  const cur = needSkill(req.params.slug);
  if (cur.status !== 'approved') {
    const prev = oneSkill(cur.id);
    tx(() => {
      insertRow('skill_versions', {
        skill_id: cur.id,
        version: cur.version,
        snapshot: JSON.stringify(snapshotSkill(prev)),
        edited_by: actorName(req),
      });
      updateRow('skills', cur.id, { status: 'approved', version: cur.version + 1 });
    });
  }
  res.json(oneSkill(cur.id, { withVersions: true }));
});

api.post('/skills/:slug/run', asyncH(async (req, res) => {
  const cur = needSkill(req.params.slug);
  const s = oneSkill(cur.id);
  const b = body(req);
  const by = b.requested_by ? String(b.requested_by).slice(0, 100) : actorName(req);
  const trigger = b.trigger ? String(b.trigger).slice(0, 200) : (s.trigger_phrases[0] || s.slug);
  const runId = insertRow('runs', {
    task_id: null,
    skill_id: s.id,
    kind: 'skill',
    task_title: s.name,
    status: 'queued',
    requested_by: by,
  });
  const payload = {
    event: 'skill_run_requested',
    run_id: runId,
    skill_id: s.id,
    slug: s.slug,
    name: s.name,
    trigger,
    trigger_phrases: s.trigger_phrases,
    goal: s.goal,
    inputs: b.inputs !== undefined ? b.inputs : s.inputs,
    rules: s.rules,
    expected_output: s.expected_output,
    tools: s.tools,
    jobs: s.jobs,
    status: s.status,
    version: s.version,
    requested_by: by,
    requested_at: nowIso(),
    callback: {
      method: 'PATCH',
      url: `${baseUrl(req)}/api/runs/${runId}`,
      body: { status: 'running | succeeded | failed', result: 'text or markdown summary of what was done' },
    },
  };
  run('UPDATE runs SET payload = ? WHERE id = ?', JSON.stringify(payload), runId);
  const r = await sendWebhook(payload);
  if (r.ok) updateRow('runs', runId, { status: 'sent' });
  else updateRow('runs', runId, { status: r.configured ? 'delivery_failed' : 'not_configured', delivery_error: r.error });
  const out = runOut(get(`${RUN_SELECT} WHERE r.id = ?`, runId), true);
  res.status(out.status === 'sent' ? 201 : 202).json(out);
}));

api.delete('/skills/:slug', (req, res) => {
  const cur = needSkill(req.params.slug);
  run('DELETE FROM skills WHERE id = ?', cur.id);
  res.json({ deleted: true, id: cur.id, slug: cur.slug });
});

/* ---------- snapshot ---------- */
api.get('/snapshot', (req, res) => {
  const today = todayLocal();
  const doneCutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const includeAllDone = req.query.include_done === 'all';
  const todos = all(
    `${TODO_SELECT} WHERE t.done = 0 ${includeAllDone ? 'OR t.done = 1' : 'OR (t.done = 1 AND t.done_at >= ?)'}
     ORDER BY t.done, (t.due_date IS NULL), t.due_date, CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.id`,
    ...(includeAllDone ? [] : [doneCutoff]),
  ).map(todoOut);
  const open = todos.filter((t) => !t.done);
  const suggestions = all(`${SUG_SELECT} WHERE s.status = 'pending' ORDER BY s.id DESC`);
  const tasks = all(`SELECT * FROM recurring_tasks ORDER BY CASE frequency WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 WHEN 'monthly' THEN 2 ELSE 3 END, title COLLATE NOCASE`).map(taskOut);
  const skills = querySkills();
  res.json({
    generated_at: nowIso(),
    timezone: config.timezone,
    today,
    config: { webhook_configured: !!config.webhookUrl },
    summary: {
      jobs: get('SELECT COUNT(*) AS n FROM jobs').n,
      active_jobs: get("SELECT COUNT(*) AS n FROM jobs WHERE status = 'active'").n,
      open_todos: open.length,
      overdue_todos: open.filter((t) => t.due_date && t.due_date < today).length,
      due_today: open.filter((t) => t.due_date === today).length,
      pending_suggestions: suggestions.length,
      contacts: get('SELECT COUNT(*) AS n FROM contacts').n,
      recurring_tasks: tasks.length,
      skills: skills.length,
      approved_skills: skills.filter((s) => s.status === 'approved').length,
      draft_skills: skills.filter((s) => s.status === 'draft').length,
    },
    jobs: listJobs(),
    contacts: contactsOut(all('SELECT * FROM contacts ORDER BY name COLLATE NOCASE')),
    todos,
    suggestions,
    recurring_tasks: tasks,
    skills,
    runs: all(`${RUN_SELECT} ORDER BY r.id DESC LIMIT 50`),
  });
});
