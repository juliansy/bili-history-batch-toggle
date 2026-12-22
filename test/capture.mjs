import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '..');
const out = path.join(here, 'artifacts');
fs.mkdirSync(out, { recursive: true });
const fixture = fs.readFileSync(path.join(here, 'fixture.html'), 'utf8');
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/history')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixture);
  } else {
    res.writeHead(404); res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browserPath = [
  process.env.BHBT_BROWSER,
  'C:\\Users\\Julian\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean).find((candidate) => fs.existsSync(candidate));
if (!browserPath) throw new Error('未找到 Chrome/Edge；可设置 BHBT_BROWSER。');
const browser = await chromium.launch({ executablePath: browserPath, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:' + server.address().port + '/history');
await page.addScriptTag({ path: path.join(project, 'bili-history-batch-toggle.user.js') });
await page.waitForTimeout(150);
await page.locator('.batch-manage-btn').click();
await page.waitForFunction(() => !document.getElementById('bhbt-root').hidden);
await page.waitForTimeout(220);
await page.screenshot({ path: path.join(out, '01-default-rect.png') });

const rect = async (n) => page.locator(`[data-record-id="record-${String(n).padStart(3, '0')}"]`).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const r1 = await rect(1); const r5 = await rect(5);
await page.mouse.move(r1.x + 70, r1.y + 60);
await page.mouse.down();
await page.mouse.move(r5.x + 90, r5.y + 50, { steps: 10 });
await page.waitForTimeout(100);
await page.screenshot({ path: path.join(out, '02-rect-full.png') });
await page.mouse.move(r1.x + 75, r1.y + 70, { steps: 4 });
await page.waitForTimeout(100);
await page.screenshot({ path: path.join(out, '03-rect-shrunk.png') });
await page.mouse.up();
await page.waitForFunction(() => !document.getElementById('bhbt-stop').disabled);
await page.waitForTimeout(160);
await page.screenshot({ path: path.join(out, '04-rect-applied.png') });
await page.locator('#bhbt-stop').click();

await page.locator('#bhbt-mode-range').click();
const r3 = await rect(3); const r8 = await rect(8);
await page.mouse.click(r3.x + 100, r3.y + 80);
await page.mouse.move(r8.x + 100, r8.y + 80, { steps: 5 });
await page.waitForTimeout(100);
await page.screenshot({ path: path.join(out, '05-range-preview.png') });
await page.mouse.click(r8.x + 100, r8.y + 80);
await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-handle]').length === 2);
await page.waitForTimeout(100);
await page.screenshot({ path: path.join(out, '06-range-applied.png') });

await page.locator('#bhbt-collapse').click();
await page.waitForTimeout(80);
await page.screenshot({ path: path.join(out, '07-collapsed.png') });

await browser.close();
await new Promise((r) => server.close(r));
console.log('captured to', out);
