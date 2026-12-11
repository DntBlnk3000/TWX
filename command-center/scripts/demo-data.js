// Loads obviously fake sample to-dos, contacts, suggestions and runs through the public API.
// Usage: BASE_URL=http://localhost:3000 API_TOKEN=... npm run demo
const base = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const token = process.env.API_TOKEN;
if (!token) {
  console.error('Set API_TOKEN to a valid bearer token.');
  process.exit(1);
}

async function call(method, path, body) {
  const res = await fetch(base + '/api' + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const today = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()) + 'T12:00:00Z');
const d = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);

await call('POST', '/todos', {
  items: [
    { job: 'EX1001', title: 'Submit pay app backup to GC', due_date: d(-2), priority: 'high' },
    { job: 'EX1001', title: 'Confirm pad compaction test reports', due_date: d(0), notes: 'Need density reports before footing pour.' },
    { job: 'EX1002', title: 'Collect crew hotel receipts', due_date: d(0) },
    { job: 'EX1002', title: 'Review change order request for storm line', due_date: d(3), priority: 'high' },
    { job: 'EX1003', title: 'Punch list walk with owner rep', due_date: d(1) },
    { title: 'Check insurance certificate requests', due_date: d(0), assignee: 'Owner' },
  ],
});

await call('POST', '/contacts/import', {
  contacts: [
    { name: 'Alex Sample', company: 'Acme General Contractors', role: 'Superintendent', email: 'alex@example.com', phone: '555-0142', jobs: ['EX1001'] },
    { name: 'Pat Demo', company: 'Acme General Contractors', role: 'Project Manager', email: 'pat@example.com', phone: '555-0177', jobs: ['EX1001', 'EX1002'] },
    { name: 'Sam Example', company: 'Example Civil Engineering', role: 'Engineer of Record', email: 'sam@example.com', phone: '555-0110', jobs: ['EX1002'] },
    { name: 'Casey Test', company: 'Demo Construction Co', role: 'Owner Rep', email: 'casey@example.com', jobs: ['EX1003'] },
  ],
});

await call('POST', '/suggestions', [
  { job: 'EX1001', title: 'Follow up on RFI 14 response', notes: 'Submitted last week, no reply yet.', due_date: d(2), source: 'hermes' },
  { job: 'EX1002', title: 'Send updated look-ahead schedule', source: 'hermes' },
  { title: 'Schedule quarterly equipment inspections', due_date: d(10), source: 'scout' },
]);

const tasks = await call('GET', '/recurring-tasks');
const hotel = tasks.find((t) => /hotel/i.test(t.title));
const snaps = tasks.find((t) => /snapshots/i.test(t.title));
if (hotel) {
  const r1 = await call('POST', `/recurring-tasks/${hotel.id}/run`, { requested_by: 'Owner' });
  await call('PATCH', `/runs/${r1.id}`, { status: 'succeeded', result: 'Filed **4** receipts to EX1001 / Accounting / Travel Receipts.\n\n- 1 night with no folio: Dec 3' });
}
if (snaps) {
  const r2 = await call('POST', `/recurring-tasks/${snaps.id}/run`, { requested_by: 'Owner' });
  await call('PATCH', `/runs/${r2.id}`, { status: 'running', result: 'Pulled progress reports for 2 of 3 sample jobs.' });
  await call('PUT', `/recurring-tasks/${snaps.id}/schedule`, { frequency: 'weekly', days: ['fri'], time: '15:00' });
}

console.log('Demo data loaded.');
