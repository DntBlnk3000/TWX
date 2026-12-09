// End-to-end UI walkthrough. Starts its own server + mock webhook, drives the UI with Playwright,
// asserts the main flows, and records a video. Usage: CHROME=/usr/local/bin/google-chrome node scripts/e2e.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const PORT = 3150;
const HOOK = 3151;
const TOKEN = 'e2e-token-0123456789abcdef';
const base = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twx-e2e-'));
const videoDir = process.env.VIDEO_DIR || path.join(os.tmpdir(), 'twx-video');
fs.mkdirSync(videoDir, { recursive: true });
const hooks = [];

const hook = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => { hooks.push({ headers: req.headers, body: JSON.parse(raw) }); res.end('ok'); });
});
await new Promise((r) => hook.listen(HOOK, r));
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, SEED_FILE: 'seed.sample.json', OWNER_PASSWORD: 'e2e-pass', API_TOKENS: `hermes:${TOKEN}`, BOT_WEBHOOK_URL: `http://127.0.0.1:${HOOK}/`, BOT_WEBHOOK_SECRET: 's3cret' },
  stdio: 'ignore',
});
for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
await new Promise((resolve, reject) => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/demo-data.js'], { env: { ...process.env, BASE_URL: base, API_TOKEN: TOKEN }, stdio: 'inherit' });
  p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error('demo failed'))));
});
hooks.length = 0;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const viewport = { width: 1180, height: 820 };
const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, ...(process.env.RECORD_VIDEO ? { recordVideo: { dir: videoDir, size: viewport } } : {}) });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const pause = (ms = 400) => page.waitForTimeout(ms);
const tap = async (sel, opts) => { const l = page.locator(sel).first(); await l.click(opts); await pause(300); };

try {
  await page.goto(base);
  await page.fill('input[name=password]', 'wrong');
  await tap('button[type=submit]');
  assert.match(await page.textContent('#login-err'), /Incorrect/);
  await page.fill('input[name=password]', 'e2e-pass');
  await tap('button[type=submit]');
  await page.waitForSelector('.stats');
  assert.equal(await page.textContent('.stats .num'), '2');

  // skills page
  await page.goto(base + '/#/skills');
  await page.waitForSelector('.skill-card');
  await tap('.skill-card:has-text("Draft RFI Follow-Up") [data-act=approve-skill]');
  await page.waitForSelector('.toast:has-text("Skill approved")');
  await tap('.skill-card:has-text("File Weekly Crew Hotel Receipts") [data-act=run-skill]');
  await page.waitForSelector('.toast:has-text("Skill sent to bot")');
  assert.equal(hooks.at(-1).body.event, 'skill_run_requested');

  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  console.log('E2E PASSED');
} catch (e) {
  console.error('E2E FAILED', e);
  await page.screenshot({ path: path.join(videoDir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await ctx.close();
  await browser.close();
  server.kill();
  hook.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
