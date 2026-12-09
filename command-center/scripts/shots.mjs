import { chromium } from 'playwright';
import fs from 'node:fs';

const base = process.env.BASE_URL || 'http://localhost:3111';
const outDir = process.env.OUT || '/tmp/shots';
const pw = process.env.OWNER_PASSWORD || 'pw123';
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

const devices = [
  ['ipad-landscape', { width: 1180, height: 820 }, 2],
  ['phone', { width: 390, height: 844 }, 3],
];
const pages = [
  ['dashboard', '#/'],
  ['skills', '#/skills'],
  ['skill-detail', '#/skills/file-crew-hotel-receipts'],
];

for (const [name, viewport, dsf] of devices) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dsf, colorScheme: 'light', isMobile: name === 'phone', hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.fill('input[name=password]', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.main');
  for (const [pname, hash] of pages) {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${outDir}/${name}-${pname}.png`, fullPage: false });
  }
  await ctx.close();
}
await browser.close();
