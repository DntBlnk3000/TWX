import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = 3200 + Math.floor(Math.random() * 500);
const HOOK_PORT = PORT + 1000;
const TOKEN = 'test-token-0123456789abcdef';
const SECRET = 'hook-secret-xyz';
const base = `http://127.0.0.1:${PORT}`;
let proc;
let hookServer;
let ownerCookie = '';
const hookCalls = [];
let hookStatus = 200;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twx-test-'));

const call = async (method, p, body, { token = TOKEN, headers = {} } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, res };
};

before(async () => {
  hookServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      hookCalls.push({ headers: req.headers, raw, body: JSON.parse(raw) });
      res.statusCode = hookStatus;
      res.end('ok');
    });
  });
  await new Promise((r) => hookServer.listen(HOOK_PORT, r));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dir,
      SEED_FILE: 'seed.sample.json',
      OWNER_PASSWORD: 'owner-pass',
      API_TOKENS: `tester:${TOKEN}`,
      BOT_WEBHOOK_URL: `http://127.0.0.1:${HOOK_PORT}/hook`,
      BOT_WEBHOOK_SECRET: SECRET,
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/api/health')).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  proc?.kill();
  hookServer?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('API requires auth', async () => {
  assert.equal((await call('GET', '/api/jobs', null, { token: null })).status, 401);
  assert.equal((await call('GET', '/api/jobs', null, { token: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/api/skills', null, { token: null })).status, 401);
  assert.equal((await call('GET', '/api/jobs')).status, 200);
  assert.equal((await call('GET', '/api/health', null, { token: null })).status, 200);
  assert.equal((await call('GET', '/api/docs.md', null, { token: null })).status, 200);
});

test('session login sets a long-lived cookie and unlocks the API', async () => {
  assert.equal((await call('POST', '/api/login', { password: 'nope' }, { token: null })).status, 401);
  const r = await call('POST', '/api/login', { password: 'owner-pass' }, { token: null });
  assert.equal(r.status, 200);
  const cookie = r.res.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Max-Age=31536000/);
  ownerCookie = cookie.split(';')[0];
  const me = await call('GET', '/api/me', null, { token: null, headers: { Cookie: ownerCookie } });
  assert.equal(me.status, 200);
  assert.equal(me.json.actor.type, 'owner');
});

test('seeded sample jobs, example tasks, and sample skills', async () => {
  const jobs = (await call('GET', '/api/jobs')).json;
  assert.equal(jobs.length, 3);
  const sample1 = jobs.find((j) => j.number === 'EX1001');
  assert.equal(sample1.contract_value, 1000000);
  assert.equal(sample1.percent_complete, 50);
  const tasks = (await call('GET', '/api/recurring-tasks')).json;
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every((t) => t.is_example));
  const skills = (await call('GET', '/api/skills')).json;
  assert.equal(skills.length, 2);
  assert.ok(skills.some((s) => s.slug === 'file-crew-hotel-receipts' && s.status === 'approved'));
});

test('jobs CRUD by number', async () => {
  const c = await call('POST', '/api/jobs', { number: 'EX9999', name: 'Test Job', contract_value: '$1,000.50', key_dates: [{ label: 'Start', date: '2027-01-05' }] });
  assert.equal(c.status, 201);
  assert.equal(c.json.contract_value, 1000.5);
  assert.equal((await call('POST', '/api/jobs', { number: 'ex9999', name: 'Dup' })).status, 409);
  const p = await call('PATCH', '/api/jobs/ex9999', { status: 'closeout', percent_complete: 90 });
  assert.equal(p.json.status, 'closeout');
  assert.equal(p.json.key_dates[0].date, '2027-01-05');
  assert.equal((await call('PATCH', '/api/jobs/EX9999', { status: 'bogus' })).status, 400);
  assert.equal((await call('DELETE', '/api/jobs/EX9999')).status, 200);
  assert.equal((await call('GET', '/api/jobs/EX9999')).status, 404);
});

test('todos: general + per job, overdue filter, completion', async () => {
  const a = await call('POST', '/api/todos', { title: 'General thing' });
  assert.equal(a.status, 201);
  assert.equal(a.json.job_id, null);
  assert.equal(a.json.created_by, 'tester');
  const b = await call('POST', '/api/jobs/EX1002/todos', { title: 'Overdue one', due_date: '2020-01-01', priority: 'high' });
  assert.equal(b.json.job_number, 'EX1002');
  const overdue = (await call('GET', '/api/todos?due=overdue')).json;
  assert.ok(overdue.some((t) => t.id === b.json.id));
  const done = await call('PATCH', `/api/todos/${b.json.id}`, { done: true });
  assert.equal(done.json.done, true);
  assert.ok(done.json.done_at);
  assert.equal((await call('GET', '/api/todos?due=overdue')).json.some((t) => t.id === b.json.id), false);
  assert.equal((await call('GET', '/api/todos?job=general')).json.length >= 1, true);
  assert.equal((await call('POST', '/api/todos', { title: 'x', due_date: 'tomorrow' })).status, 400);
  assert.equal((await call('POST', '/api/todos', { title: 'x', job: 'NOPE' })).status, 400);
});

test('contacts: bulk import merges, filters and search', async () => {
  const body = {
    contacts: [
      { name: 'Alex Sample', company: 'Acme', role: 'PM', email: 'Alex@example.com', jobs: ['EX1001'] },
      { name: 'Taylor Demo', company: 'Example Co', jobs: ['EX1003', 'EX0000'] },
      { name: '' },
    ],
  };
  const r = await call('POST', '/api/contacts/import', body);
  assert.equal(r.json.created, 2);
  assert.equal(r.json.errors, 1);
  assert.equal(r.json.warnings.length, 1);
  const r2 = await call('POST', '/api/contacts/import', { contacts: [{ name: 'Alex S.', email: 'alex@example.com', phone: '555-0101', jobs: ['EX1002'], notes: 'hi' }] });
  assert.equal(r2.json.updated, 1);
  const alex = (await call('GET', '/api/contacts?q=acme')).json[0];
  assert.equal(alex.phone, '555-0101');
  assert.deepEqual(alex.job_numbers.sort(), ['EX1001', 'EX1002']);
  assert.equal((await call('GET', '/api/contacts?job=EX1003')).json.length, 1);
  const patched = await call('PATCH', `/api/contacts/${alex.id}`, { remove_jobs: ['EX1002'] });
  assert.deepEqual(patched.json.job_numbers, ['EX1001']);
});

test('suggestions: dedupe, accept creates a todo, dismiss', async () => {
  const s = await call('POST', '/api/suggestions', { job: 'EX1001', title: 'Follow up RFI', due_date: '2026-12-20' });
  assert.equal(s.status, 201);
  assert.equal(s.json.source, 'tester');
  const dup = await call('POST', '/api/suggestions', { job: 'EX1001', title: 'follow up rfi' });
  assert.equal(dup.json.duplicate, true);
  assert.equal(dup.json.id, s.json.id);
  const acc = await call('POST', `/api/suggestions/${s.json.id}/accept`, {});
  assert.equal(acc.json.todo.title, 'Follow up RFI');
  assert.equal(acc.json.todo.job_number, 'EX1001');
  assert.equal((await call('POST', `/api/suggestions/${s.json.id}/accept`, {})).status, 409);
  const s2 = await call('POST', '/api/suggestions', [{ title: 'A' }, { title: 'B', job: 'EX1002' }]);
  assert.equal(s2.json.created.length, 2);
  await call('POST', `/api/suggestions/${s2.json.created[0].id}/dismiss`, {});
  assert.equal((await call('GET', '/api/suggestions')).json.length, 1);
});

test('run now posts to the webhook with secret header and bots can report results', async () => {
  hookCalls.length = 0;
  const task = (await call('GET', '/api/recurring-tasks')).json[0];
  const r = await call('POST', `/api/recurring-tasks/${task.id}/run`, { requested_by: 'Owner' });
  assert.equal(r.status, 201);
  assert.equal(r.json.status, 'sent');
  assert.equal(hookCalls.length, 1);
  const h = hookCalls[0];
  assert.equal(h.headers['x-twx-secret'], SECRET);
  const sig = 'sha256=' + crypto.createHmac('sha256', SECRET).update(h.raw).digest('hex');
  assert.equal(h.headers['x-twx-signature'], sig);
  assert.equal(h.body.task_id, task.id);
  assert.equal(h.body.title, task.title);
  assert.equal(h.body.requested_by, 'Owner');
  assert.equal(h.body.job.number, 'EX1001');
  assert.ok(h.body.instructions.length > 10);
  assert.equal(h.body.schedule, null);
  assert.match(h.body.callback.url, new RegExp(`/api/runs/${r.json.id}$`));
  const upd = await call('PATCH', `/api/runs/${r.json.id}`, { status: 'succeeded', result: 'Filed 3 receipts' });
  assert.equal(upd.json.status, 'succeeded');
  assert.ok(upd.json.completed_at);
  assert.equal((await call('PATCH', `/api/runs/${r.json.id}`, { status: 'weird' })).status, 400);
  assert.equal((await call('GET', `/api/recurring-tasks/${task.id}`)).json.last_run.result, 'Filed 3 receipts');
});

test('schedule changes post to the webhook; failures are recorded and resendable', async () => {
  hookCalls.length = 0;
  const task = (await call('GET', '/api/recurring-tasks')).json[1];
  const r = await call('PUT', `/api/recurring-tasks/${task.id}/schedule`, { frequency: 'weekly', days: ['fri', 'mon'], time: '15:30' });
  assert.equal(r.status, 200);
  assert.equal(r.json.task.schedule.cron, '30 15 * * 1,5');
  assert.equal(r.json.task.schedule.description, 'Monday, Friday at 3:30 PM CT');
  assert.equal(hookCalls[0].body.event, 'schedule_changed');
  assert.equal(hookCalls[0].body.schedule.time, '15:30');
  assert.equal((await call('PUT', `/api/recurring-tasks/${task.id}/schedule`, { frequency: 'weekly', time: '25:00' })).status, 400);

  hookStatus = 500;
  const bad = await call('POST', `/api/recurring-tasks/${task.id}/run`, {});
  assert.equal(bad.status, 202);
  assert.equal(bad.json.status, 'delivery_failed');
  assert.match(bad.json.delivery_error, /500/);
  hookStatus = 200;
  const again = await call('POST', `/api/runs/${bad.json.id}/resend`);
  assert.equal(again.json.status, 'sent');

  const cleared = await call('DELETE', `/api/recurring-tasks/${task.id}/schedule`);
  assert.equal(cleared.json.task.schedule, null);
  assert.equal(hookCalls.at(-1).body.schedule, null);
});

test('skills CRUD, versioning, approve, filters, and delete', async () => {
  const created = await call('POST', '/api/skills', {
    name: 'Weekly Submittal Audit',
    trigger_phrases: ['submittal audit', 'check open submittals'],
    goal: 'Check Procore for overdue submittals and notify PM.',
    inputs: 'Job number',
    rules: '1. Open Procore submittals.\n2. Filter by Ball in Court.',
    expected_output: 'Markdown table of overdue submittals.',
    example_result: '2 overdue submittals found on EX1002.',
    tools: ['Procore', 'Outlook'],
    jobs: ['EX1002'],
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.slug, 'weekly-submittal-audit');
  assert.equal(created.json.status, 'draft');
  assert.equal(created.json.taught_by, 'tester');
  assert.equal(created.json.version, 1);
  assert.deepEqual(created.json.job_numbers, ['EX1002']);
  assert.deepEqual(created.json.tools, ['Procore', 'Outlook']);

  // Duplicate explicit slug returns 409
  const dup = await call('POST', '/api/skills', { name: 'Other', slug: 'weekly-submittal-audit' });
  assert.equal(dup.status, 409);

  // PUT creates new version and preserves previous snapshot with timestamp
  const updated = await call('PUT', '/api/skills/weekly-submittal-audit', {
    rules: '1. Open Procore submittals.\n2. Filter by Ball in Court > 7 days.\n3. Draft reminder email.',
    trigger_phrases: ['submittal audit', 'check open submittals', 'overdue submittals'],
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.version, 2);
  assert.equal(updated.json.versions.length, 1);
  assert.equal(updated.json.versions[0].version, 1);
  assert.ok(updated.json.versions[0].created_at);
  assert.match(updated.json.versions[0].snapshot.rules, /Filter by Ball in Court\./);

  // Approve transitions draft -> approved and keeps version history
  const approved = await call('POST', '/api/skills/weekly-submittal-audit/approve', {});
  assert.equal(approved.status, 200);
  assert.equal(approved.json.status, 'approved');
  assert.equal(approved.json.version, 3);
  assert.equal(approved.json.versions.length, 2);

  // Filtering by status, job, tool, and search q
  assert.ok((await call('GET', '/api/skills?status=approved')).json.some((s) => s.slug === 'weekly-submittal-audit'));
  assert.ok((await call('GET', '/api/skills?job=EX1002')).json.some((s) => s.slug === 'weekly-submittal-audit'));
  assert.ok((await call('GET', '/api/skills?tool=Procore')).json.some((s) => s.slug === 'weekly-submittal-audit'));
  assert.ok((await call('GET', '/api/skills?q=overdue')).json.some((s) => s.slug === 'weekly-submittal-audit'));

  // Delete cleans up
  assert.equal((await call('DELETE', '/api/skills/weekly-submittal-audit')).status, 200);
  assert.equal((await call('GET', '/api/skills/weekly-submittal-audit')).status, 404);
});

test('skills match-by-phrase: exact first, then fuzzy, then none', async () => {
  assert.equal((await call('GET', '/api/skills/match')).status, 400);

  // Exact match (case & punctuation insensitive)
  const exact = await call('GET', '/api/skills/match?q=File+Hotel+Receipts!');
  assert.equal(exact.status, 200);
  assert.equal(exact.json.match_type, 'exact');
  assert.equal(exact.json.score, 1);
  assert.equal(exact.json.match.slug, 'file-crew-hotel-receipts');

  // Fuzzy match
  const fuzzy = await call('GET', '/api/skills/match?q=chase+rfi');
  assert.equal(fuzzy.status, 200);
  assert.equal(fuzzy.json.match_type, 'fuzzy');
  assert.equal(fuzzy.json.match.slug, 'draft-rfi-follow-up');
  assert.ok(fuzzy.json.score > 0.3);

  // No match
  const none = await call('GET', '/api/skills/match?q=zzzz+unrelated+quantum+flux');
  assert.equal(none.status, 200);
  assert.equal(none.json.match_type, 'none');
  assert.equal(none.json.match, null);
});

test('skill run posts to webhook and records run', async () => {
  hookCalls.length = 0;
  const r = await call('POST', '/api/skills/file-crew-hotel-receipts/run', { trigger: 'file hotel receipts' });
  assert.equal(r.status, 201);
  assert.equal(r.json.status, 'sent');
  assert.equal(r.json.kind, 'skill');
  assert.equal(hookCalls.length, 1);
  const p = hookCalls[0].body;
  assert.equal(p.event, 'skill_run_requested');
  assert.equal(p.slug, 'file-crew-hotel-receipts');
  assert.equal(p.trigger, 'file hotel receipts');
  assert.ok(p.rules.includes('Outlook'));
  assert.match(p.callback.url, new RegExp(`/api/runs/${r.json.id}$`));
});

test('skills export/import is owner-only and round-trips', async () => {
  // Bot token is forbidden (403)
  assert.equal((await call('GET', '/api/skills/export')).status, 403);
  assert.equal((await call('POST', '/api/skills/import', { skills: [] })).status, 403);

  // Owner session can export
  const exp = await call('GET', '/api/skills/export', null, { token: null, headers: { Cookie: ownerCookie } });
  assert.equal(exp.status, 200);
  assert.ok(exp.json.skills.length >= 2);

  // Owner session can import (upsert existing + create new)
  const imp = await call(
    'POST',
    '/api/skills/import',
    {
      skills: [
        {
          slug: 'imported-backup-skill',
          name: 'Imported Backup Skill',
          trigger_phrases: ['backup test'],
          rules: '1. Verify backup.',
          tools: ['Dropbox'],
          status: 'approved',
        },
      ],
    },
    { token: null, headers: { Cookie: ownerCookie } },
  );
  assert.equal(imp.status, 200);
  assert.equal(imp.json.created, 1);
  const fetched = await call('GET', '/api/skills/imported-backup-skill');
  assert.equal(fetched.status, 200);
  assert.equal(fetched.json.status, 'approved');
});

test('snapshot returns everything including skills', async () => {
  const s = (await call('GET', '/api/snapshot')).json;
  for (const k of ['generated_at', 'today', 'summary', 'jobs', 'contacts', 'todos', 'suggestions', 'recurring_tasks', 'skills', 'runs']) assert.ok(k in s, k);
  assert.equal(s.timezone, 'America/Chicago');
  assert.equal(s.jobs.length, 3);
  assert.ok(s.skills.length >= 3);
  assert.equal(s.summary.skills, s.skills.length);
  assert.ok(s.runs.length >= 3);
  assert.equal(s.summary.pending_suggestions, s.suggestions.length);
  assert.equal(s.config.webhook_configured, true);
});
