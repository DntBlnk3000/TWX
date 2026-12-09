import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { nowIso } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(config.dataDir, 'twx.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  gc TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','closeout','upcoming','done')),
  contract_value REAL,
  percent_complete REAL NOT NULL DEFAULT 0,
  key_dates TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  dropbox_path TEXT NOT NULL DEFAULT '',
  procore_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email);

CREATE TABLE IF NOT EXISTS contact_jobs (
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  PRIMARY KEY (contact_id, job_id)
);

CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  assignee TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_todos_job ON todos(job_id, done);

CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  assignee TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed')),
  todo_id INTEGER REFERENCES todos(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_suggestions_status ON suggestions(status, job_id);

CREATE TABLE IF NOT EXISTS recurring_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  instructions TEXT NOT NULL DEFAULT '',
  schedule TEXT,
  is_example INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  trigger_phrases TEXT NOT NULL DEFAULT '[]',
  goal TEXT NOT NULL DEFAULT '',
  inputs TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '',
  expected_output TEXT NOT NULL DEFAULT '',
  example_result TEXT NOT NULL DEFAULT '',
  tools TEXT NOT NULL DEFAULT '[]',
  taught_by TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_status ON skills(status);

CREATE TABLE IF NOT EXISTS skill_jobs (
  skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  PRIMARY KEY (skill_id, job_id)
);

CREATE TABLE IF NOT EXISTS skill_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skill_versions_skill ON skill_versions(skill_id, version DESC);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER REFERENCES recurring_tasks(id) ON DELETE SET NULL,
  skill_id INTEGER REFERENCES skills(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'run' CHECK (kind IN ('run','schedule','skill')),
  task_title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  requested_by TEXT NOT NULL DEFAULT '',
  payload TEXT,
  result TEXT NOT NULL DEFAULT '',
  delivery_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_task ON runs(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_skill ON runs(skill_id, created_at);
`);

// Upgrade older databases whose runs table lacked skill_id or kind='skill'.
const runsCols = db.prepare('PRAGMA table_info(runs)').all();
if (!runsCols.some((c) => c.name === 'skill_id')) {
  db.exec(`
    PRAGMA foreign_keys = OFF;
    CREATE TABLE runs_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER REFERENCES recurring_tasks(id) ON DELETE SET NULL,
      skill_id INTEGER REFERENCES skills(id) ON DELETE SET NULL,
      kind TEXT NOT NULL DEFAULT 'run' CHECK (kind IN ('run','schedule','skill')),
      task_title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      requested_by TEXT NOT NULL DEFAULT '',
      payload TEXT,
      result TEXT NOT NULL DEFAULT '',
      delivery_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );
    INSERT INTO runs_new (id, task_id, kind, task_title, status, requested_by, payload, result, delivery_error, created_at, updated_at, completed_at)
      SELECT id, task_id, kind, task_title, status, requested_by, payload, result, delivery_error, created_at, updated_at, completed_at FROM runs;
    DROP TABLE runs;
    ALTER TABLE runs_new RENAME TO runs;
    CREATE INDEX IF NOT EXISTS idx_runs_task ON runs(task_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_runs_skill ON runs(skill_id, created_at);
    PRAGMA foreign_keys = ON;
  `);
}

export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function insertRow(table, values) {
  const t = nowIso();
  const noUpdatedAt = table === 'suggestions' || table === 'skill_versions';
  const data = { ...values, created_at: t, ...(noUpdatedAt ? {} : { updated_at: t }) };
  const cols = Object.keys(data);
  const r = run(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => data[c]));
  return Number(r.lastInsertRowid);
}

export function updateRow(table, id, values) {
  const data = { ...values };
  if (table !== 'suggestions' && table !== 'skill_versions') data.updated_at = nowIso();
  const cols = Object.keys(data);
  if (!cols.length) return;
  run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(',')} WHERE id = ?`, ...cols.map((c) => data[c]), id);
}

function resolveSeedPath() {
  if (config.seedFile) {
    const p = path.resolve(rootDir, config.seedFile);
    if (fs.existsSync(p)) return p;
  }
  const localPath = path.join(rootDir, 'seed.local.json');
  if (fs.existsSync(localPath)) return localPath;
  const samplePath = path.join(rootDir, 'seed.sample.json');
  if (fs.existsSync(samplePath)) return samplePath;
  return null;
}

function seed() {
  if (get("SELECT value FROM meta WHERE key = 'seeded'")) return;
  const seedPath = resolveSeedPath();
  if (!seedPath) {
    run("INSERT INTO meta (key, value) VALUES ('seeded', ?)", nowIso());
    return;
  }
  const data = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  tx(() => {
    const jobIdsByNumber = new Map();
    for (const [i, j] of (data.jobs || []).entries()) {
      const id = insertRow('jobs', {
        number: j.number,
        name: j.name,
        gc: j.gc || '',
        location: j.location || '',
        status: j.status || 'active',
        contract_value: j.contract_value ?? null,
        percent_complete: j.percent_complete ?? 0,
        key_dates: JSON.stringify(j.key_dates || []),
        notes: j.notes || '',
        dropbox_path: j.dropbox_path || '',
        procore_url: j.procore_url || '',
        sort_order: j.sort_order ?? i,
      });
      jobIdsByNumber.set(String(j.number).toLowerCase(), id);
    }

    for (const c of data.contacts || []) {
      const cid = insertRow('contacts', {
        name: c.name,
        company: c.company || '',
        role: c.role || '',
        email: c.email || '',
        phone: c.phone || '',
        notes: c.notes || '',
      });
      for (const jnum of c.jobs || []) {
        const jid = jobIdsByNumber.get(String(jnum).toLowerCase());
        if (jid) run('INSERT OR IGNORE INTO contact_jobs (contact_id, job_id) VALUES (?, ?)', cid, jid);
      }
    }

    for (const t of data.recurring_tasks || []) {
      const jid = t.job ? (jobIdsByNumber.get(String(t.job).toLowerCase()) ?? null) : null;
      insertRow('recurring_tasks', {
        title: t.title,
        frequency: t.frequency || 'weekly',
        job_id: jid,
        instructions: t.instructions || '',
        schedule: t.schedule ? JSON.stringify(t.schedule) : null,
        is_example: t.is_example ? 1 : 0,
      });
    }

    for (const s of data.skills || []) {
      const slug = s.slug || String(s.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
      const sid = insertRow('skills', {
        slug,
        name: s.name,
        trigger_phrases: JSON.stringify(s.trigger_phrases || []),
        goal: s.goal || '',
        inputs: s.inputs || '',
        rules: s.rules || '',
        expected_output: s.expected_output || '',
        example_result: s.example_result || '',
        tools: JSON.stringify(s.tools || []),
        taught_by: s.taught_by || '',
        status: s.status === 'approved' ? 'approved' : 'draft',
        version: 1,
      });
      for (const jnum of s.jobs || []) {
        const jid = jobIdsByNumber.get(String(jnum).toLowerCase());
        if (jid) run('INSERT OR IGNORE INTO skill_jobs (skill_id, job_id) VALUES (?, ?)', sid, jid);
      }
    }

    run("INSERT INTO meta (key, value) VALUES ('seeded', ?)", nowIso());
  });
}
seed();
