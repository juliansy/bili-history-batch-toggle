import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '..');
const fixturePath = path.join(here, 'fixture.html');
const scriptPath = path.join(project, 'bili-history-batch-toggle.user.js');
const fixtures = fs.readFileSync(fixturePath, 'utf8');

function findBrowser() {
  const candidates = [
    process.env.BHBT_BROWSER,
    'C:\\Users\\Julian\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('未找到可用于测试的 Chromium。可设置 BHBT_BROWSER 指向浏览器可执行文件。');
}

let server;
let baseURL;
let browser;
let context;
let page;
let pageErrors = [];
let consoleErrors = [];

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/history' || url.pathname.startsWith('/history/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fixtures);
      return;
    }
    if (url.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: findBrowser(),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
});

after(async () => {
  if (context) await context.close();
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  pageErrors = [];
  consoleErrors = [];
  context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.goto(baseURL + '/history', { waitUntil: 'load' });
  await page.addScriptTag({ path: scriptPath });
  await page.waitForSelector('#bhbt-root', { state: 'attached' });
  await page.waitForTimeout(80);
});

afterEach(async () => {
  if (page) await page.close();
  if (context) await context.close();
  page = null;
  context = null;
  assert.deepEqual(pageErrors, [], '页面不应出现未捕获异常');
  assert.deepEqual(consoleErrors, [], '页面不应出现脚本错误日志');
});

const pad = (num) => String(num).padStart(3, '0');
const recordSelector = (num) => `.history-card[data-record-id="record-${pad(num)}"]`;

async function enterBatch() {
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => {
    const root = document.getElementById('bhbt-root');
    return root && !root.hidden && !document.getElementById('bhbt-panel').hidden;
  });
  await page.waitForFunction(() => document.querySelectorAll('.checkbox-mask').length === window.__fixture.cards.length);
  await page.waitForTimeout(40);
  await page.evaluate(() => window.__fixture.resetCounters());
}

async function selected() {
  return page.evaluate(() => window.__fixture.getSelected());
}

async function box(num) {
  return page.evaluate(({ selector, num }) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error('Missing fixture record ' + num);
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, { selector: recordSelector(num), num });
}

async function pointInside(num, fx = 0.5, fy = 0.45) {
  const r = await box(num);
  return [r.x + r.width * fx, r.y + r.height * fy];
}

async function clickCard(num, fx = 0.5, fy = 0.45) {
  const [x, y] = await pointInside(num, fx, fy);
  await page.mouse.click(x, y);
}

async function waitIdle() {
  await page.waitForFunction(() => {
    const buttons = [...document.querySelectorAll('#bhbt-mode-rect, #bhbt-mode-range')];
    return buttons.length === 2 && buttons.every((b) => !b.disabled);
  });
  await page.waitForTimeout(24);
}

async function counters() {
  return page.evaluate(() => ({ ...window.__fixture.counters, loads: window.__fixture.loads, count: window.__fixture.cards.length }));
}

async function marked(attribute = 'data-bhbt-preview') {
  return page.evaluate((attr) => [...document.querySelectorAll('.history-card[' + attr + ']')].map((el) => Number(el.dataset.recordId.slice(-3))), attribute);
}

async function handleKinds() {
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.history-card[data-bhbt-handle]')].map((el) => [Number(el.dataset.recordId.slice(-3)), el.dataset.bhbtHandle])));
}

async function previewText() {
  return page.locator('#bhbt-preview').innerText();
}

async function panelState() {
  return page.evaluate(() => ({
    rootHidden: document.getElementById('bhbt-root').hidden,
    panelHidden: document.getElementById('bhbt-panel').hidden,
    tabHidden: document.getElementById('bhbt-tab').hidden,
    rectActive: document.getElementById('bhbt-mode-rect').classList.contains('is-active'),
    rangeActive: document.getElementById('bhbt-mode-range').classList.contains('is-active'),
    stopDisabled: document.getElementById('bhbt-stop').disabled,
    hint: document.getElementById('bhbt-hint').textContent,
    previewHidden: document.getElementById('bhbt-preview').hidden,
    preview: document.getElementById('bhbt-preview').textContent,
    noticeHidden: document.getElementById('bhbt-notice').hidden,
    notice: document.getElementById('bhbt-notice').textContent,
    noticeKind: document.getElementById('bhbt-notice').dataset.kind,
    selectedCount: document.getElementById('bhbt-selected-count').textContent,
    tabExpanded: document.getElementById('bhbt-tab').getAttribute('aria-expanded'),
  }));
}

test('面板仅在原生批量管理中出现；首次进入自动启用矩形模式，停止后归还鼠标', async () => {
  let ui = await panelState();
  assert.equal(ui.rootHidden, true);
  await page.waitForTimeout(100);
  ui = await panelState();
  assert.equal(ui.rootHidden, true);
  assert.equal(await page.locator('.checkbox-mask').count(), 0);
  assert.equal((await counters()).maskClicks, 0);

  // Idle: the native fixture receives the open-card click.
  await clickCard(1);
  assert.equal((await counters()).cardOpen, 1);
  assert.deepEqual(await selected(), []);

  await enterBatch();
  ui = await panelState();
  assert.equal(ui.rootHidden, false);
  assert.equal(ui.panelHidden, false);
  assert.equal(ui.tabHidden, true);
  assert.equal(ui.rectActive, true);
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, false);
  assert.match(ui.hint, /拖框批量切换/);
  assert.equal(ui.selectedCount, '0');
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-rect-mode')), true);
  assert.equal(await page.locator('.checkbox-mask').count(), 36);
  assert.deepEqual(await counters(), { batchBtn: 0, delete: 0, selectAll: 0, exit: 0, maskClicks: 0, cardOpen: 0, loads: 0, count: 36 });

  // Stop is the explicit way back to idle; after that native clicking works.
  await page.locator('#bhbt-stop').click();
  ui = await panelState();
  assert.equal(ui.rectActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.hint, /先选择一种模式/);
  await clickCard(1);
  await page.waitForFunction(() => document.getElementById('bhbt-selected-count').textContent === '1');
  assert.deepEqual(await selected(), [1]);
  await clickCard(1);
  await page.waitForFunction(() => document.getElementById('bhbt-selected-count').textContent === '0');
  assert.deepEqual(await selected(), []);
  const c = await counters();
  assert.equal(c.maskClicks, 2);
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('记住上次使用的模式：退出重进与刷新页面后都自动进入首尾模式', async () => {
  await enterBatch();
  let ui = await panelState();
  assert.equal(ui.rectActive, true, '没有历史偏好时首次默认矩形');

  await page.locator('#bhbt-mode-range').click();
  await page.locator('#bhbt-mode-range').click();
  ui = await panelState();
  assert.equal(ui.rangeActive, true, '点击已经激活的模式不应退出模式');
  assert.equal(ui.stopDisabled, false);
  assert.equal(await page.evaluate(() => localStorage.getItem('bhbt.lastMode.v1')), 'range');

  await clickCard(2);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });

  // Native exit clears transient handles; re-entering management restores the
  // last chosen mode automatically, without an idle "choose a mode" stop.
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => document.getElementById('bhbt-root').hidden);
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => !document.getElementById('bhbt-root').hidden && !document.getElementById('bhbt-panel').hidden);
  await page.waitForTimeout(40);
  ui = await panelState();
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.rectActive, false);
  assert.equal(ui.stopDisabled, false);
  assert.match(ui.hint, /点击第一张卡片设为起点/);
  assert.deepEqual(await handleKinds(), {});
  assert.equal(ui.selectedCount, '0');

  // localStorage survives a page reload. Inject the userscript again because
  // addScriptTag is not a persistent extension installation in this fixture.
  await page.reload({ waitUntil: 'load' });
  await page.addScriptTag({ path: scriptPath });
  await page.waitForSelector('#bhbt-root', { state: 'attached' });
  await page.waitForTimeout(80);
  await enterBatch();
  ui = await panelState();
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.equal(await page.evaluate(() => localStorage.getItem('bhbt.lastMode.v1')), 'range');

  // Stopping is allowed to make the current page idle without erasing the
  // preference. The next native entry arms the remembered mode again.
  await page.locator('#bhbt-stop').click();
  ui = await panelState();
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, true);
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => document.getElementById('bhbt-root').hidden);
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => !document.getElementById('bhbt-root').hidden && !document.getElementById('bhbt-panel').hidden);
  await page.waitForTimeout(40);
  ui = await panelState();
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
});

test('矩形拖拽：预览随矩形收缩实时撤销，重新扩大再预览；松开只切换仍相交的卡片', async () => {
  await enterBatch();
  // Pre-check 2 and 5 through the real native mask while stopped (idle).
  await page.locator('#bhbt-stop').click();
  await clickCard(2);
  await clickCard(5);
  await page.waitForFunction(() => window.__fixture.getSelected().length === 2);
  assert.deepEqual(await selected(), [2, 5]);
  await page.evaluate(() => window.__fixture.resetCounters());

  await page.locator('#bhbt-mode-rect').click();
  let ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, false);

  // From inside card 1 to a point that intersects cards 1, 2, 4 and 5 only.
  const start = await pointInside(1, 0.28, 0.28);
  const end = await pointInside(5, 0.35, 0.2);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 10 });
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length === 4);
  await page.waitForTimeout(40);

  // Live preview only: native state is untouched while the button is held.
  assert.deepEqual((await selected()).sort((a, b) => a - b), [2, 5]);
  assert.deepEqual((await marked()).sort((a, b) => a - b), [1, 2, 4, 5]);
  assert.equal((await counters()).maskClicks, 0);
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'block');
  ui = await panelState();
  assert.equal(ui.preview, '候选 4 条：将勾选 2 条、取消 2 条');
  assert.match(ui.hint, /松开立即生效/);
  assert.equal(ui.selectedCount, '2');

  // Shrink the rectangle back inside card 1. Preview must retract immediately:
  // only card 1 stays marked, and the other three previews are removed.
  await page.mouse.move(start[0] + 9, start[1] + 9, { steps: 6 });
  await page.waitForFunction(() => {
    const preview = document.querySelectorAll('.history-card[data-bhbt-preview]');
    return preview.length === 1 && preview[0].dataset.recordId === 'record-001';
  });
  assert.deepEqual(await marked(), [1]);
  assert.equal((await panelState()).preview, '候选 1 条：将勾选 1 条、取消 0 条');
  assert.equal((await counters()).maskClicks, 0);
  assert.deepEqual((await selected()).sort((a, b) => a - b), [2, 5], '收缩预览阶段仍不能改原生勾选');

  // Expanding again re-enters cards 2, 4 and 5; shrinking once more removes
  // them again. The final release commits only the candidate set visible then.
  await page.mouse.move(...end, { steps: 6 });
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length === 4);
  assert.deepEqual((await marked()).sort((a, b) => a - b), [1, 2, 4, 5]);
  await page.mouse.move(start[0] + 9, start[1] + 9, { steps: 6 });
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length === 1);
  assert.deepEqual(await marked(), [1]);
  await page.mouse.up();
  await waitIdle();
  assert.deepEqual(await selected(), [1, 2, 5]);
  assert.deepEqual(await marked(), []);
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'none');
  ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.equal(ui.selectedCount, '3');
  assert.match(ui.notice, /已切换 1 条：勾选 1 条、取消 0 条/);
  assert.equal(await previewText(), '');
  const c = await counters();
  assert.equal(c.maskClicks, 1, '松开后只能点击仍保留预览的卡片');
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('矩形模式持续生效：单击只切换单张一次，再次单击还原；停止会清空已确认勾选并交还鼠标', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-rect').click();
  await clickCard(6);
  await waitIdle();
  assert.deepEqual(await selected(), [6]);
  assert.equal((await counters()).maskClicks, 1);
  let ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.match(ui.notice, /已切换 1 条：勾选 1 条、取消 0 条/);

  await clickCard(6);
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 2);
  assert.equal((await panelState()).notice.includes('取消 1 条'), true);

  await clickCard(5);
  await waitIdle();
  assert.deepEqual(await selected(), [5]);
  assert.equal((await counters()).maskClicks, 3);

  await page.locator('#bhbt-stop').click();
  await waitIdle();
  ui = await panelState();
  assert.equal(ui.rectActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.notice, /已停止并清空 1 条勾选，可以重新选择/);
  assert.deepEqual(await selected(), [], '停止应清除脚本确认勾选的记录');
  assert.deepEqual(await marked(), []);
  assert.equal(ui.selectedCount, '0');
  assert.equal((await counters()).maskClicks, 4, '清空 1 条只能补一次原生 mask 点击');
  // Once stopped, a normal click reaches the native checkbox again.
  await clickCard(5);
  await page.waitForFunction(() => window.__fixture.getSelected().length === 1);
  assert.deepEqual(await selected(), [5], '清空后原生点击可重新选择');
  assert.equal((await counters()).maskClicks, 5);
  assert.equal((await counters()).delete, 0);
});

test('停止清空全部已确认勾选：包括预先手动与脚本切换的混合结果，随后可直接原生重选', async () => {
  await enterBatch(); // 首次默认矩形模式
  await page.locator('#bhbt-stop').click(); // 无勾选时停止只是回到空闲，不改原生状态
  await waitIdle();

  // 先在空闲状态通过原生 mask 手动勾选三张。
  for (const num of [2, 5, 9]) {
    await clickCard(num);
    await page.waitForFunction((n) => window.__fixture.isSelected('record-' + String(n).padStart(3, '0')), num);
  }
  assert.deepEqual(await selected(), [2, 5, 9]);
  assert.equal((await counters()).maskClicks, 3);

  // 再启用脚本：把 3 打开，把原先手动勾选的 5 关闭，形成混合状态。
  await page.locator('#bhbt-mode-rect').click();
  await clickCard(3);
  await waitIdle();
  await clickCard(5);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 9]);
  assert.equal((await counters()).maskClicks, 5);

  await page.locator('#bhbt-stop').click();
  await waitIdle();
  let ui = await panelState();
  assert.deepEqual(await selected(), [], '手动预选和脚本确认的勾选都应清空');
  assert.equal((await counters()).maskClicks, 8, '只对点击前仍勾选的三张各点一次 mask');
  assert.equal(ui.selectedCount, '0');
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.notice, /已停止并清空 3 条勾选，可以重新选择/);
  assert.equal(ui.noticeKind, 'info');
  assert.match(ui.hint, /先选择一种模式/);
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), {});
  let c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
  assert.equal(c.cardOpen, 0);

  // 清空后从未激活状态直接点原生 mask，应能重新选。
  await clickCard(2);
  await page.waitForFunction(() => window.__fixture.isSelected('record-002'));
  assert.deepEqual(await selected(), [2]);
  assert.equal((await counters()).maskClicks, 9);
});

test('矩形模式扩大接管区：整页空白显示十字并能起框，脚本面板和原生按钮仍可正常点击', async () => {
  await enterBatch();
  const first = await box(1);
  const probe = await page.evaluate(({ y }) => {
    const list = document.querySelector('.history-list').getBoundingClientRect();
    const panel = document.getElementById('bhbt-panel').getBoundingClientRect();
    const interactive = 'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    for (let x = Math.ceil(list.right) + 3; x < panel.left - 3; x += 4) {
      const el = document.elementFromPoint(x, y);
      if (!el || el.closest('.history-list') || el.closest('#bhbt-root')) continue;
      if (el.closest(interactive)) continue;
      return { x, y, tag: el.tagName, cursor: getComputedStyle(el).cursor };
    }
    return null;
  }, { y: first.top + 20 });
  assert.ok(probe, '卡片列表右侧与脚本面板之间应有原生空白背景');
  assert.equal(probe.cursor, 'crosshair', '还没碰到卡片边缘时，空白背景就应显示十字光标');

  const cursors = await page.evaluate(() => ({
    card: getComputedStyle(document.querySelector('.history-card')).cursor,
    rectButton: getComputedStyle(document.getElementById('bhbt-mode-rect')).cursor,
    heading: getComputedStyle(document.querySelector('#bhbt-panel .bhbt-heading')).cursor,
    deleteButton: getComputedStyle(document.querySelector('.delete-btn')).cursor,
  }));
  assert.equal(cursors.card, 'crosshair');
  assert.equal(cursors.rectButton, 'pointer', '脚本面板应保持自己的按钮光标');
  assert.equal(cursors.heading, 'grab', '脚本面板标题栏应保持拖动手势');
  assert.equal(cursors.deleteButton, 'pointer', '原生删除按钮不应被十字光标接管');

  // 从列表外空白处按住拖动：仍可跨越并预览列表中的卡片。
  await page.mouse.move(probe.x, probe.y);
  await page.mouse.down();
  const end = [first.x + first.width * 0.5, first.top + 60];
  await page.mouse.move(end[0], end[1], { steps: 12 });
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length === 3);
  assert.deepEqual(await marked(), [1, 2, 3]);
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'block');
  assert.deepEqual(await selected(), [], '松开前不改原生勾选');
  assert.equal((await counters()).maskClicks, 0);
  await page.mouse.up();
  await waitIdle();
  assert.deepEqual(await selected(), [1, 2, 3]);
  assert.equal((await counters()).maskClicks, 3);
  assert.equal((await panelState()).rectActive, true);

  // 用户仍能在脚本激活时点原生删除按钮；脚本既不拦截也不代点。
  await page.locator('.delete-btn').click();
  let c = await counters();
  assert.equal(c.delete, 1);
  assert.deepEqual(await selected(), [1, 2, 3]);
  assert.equal((await panelState()).rectActive, true);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);

  // Esc 清空三张确认勾选，只补三次原生取消点击。
  await page.keyboard.press('Escape');
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 6);
  const ui = await panelState();
  assert.equal(ui.selectedCount, '0');
  assert.equal(ui.rectActive, false);
  assert.match(ui.notice, /已停止并清空 3 条勾选，可以重新选择/);
  c = await counters();
  assert.equal(c.delete, 1, '删除按钮只由测试中的一次人工点击触发');
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('首尾模式：起点单击不改原生、悬停只预览、再点起点取消、反向与混合状态均可切换', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-range').click();

  await clickCard(2);
  await page.waitForFunction(() => document.querySelector('[data-bhbt-handle="start-pending"]'));
  assert.deepEqual(await selected(), []);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  let ui = await panelState();
  assert.match(ui.preview, /再点一次起点只会取消定位/);
  assert.equal(ui.selectedCount, '0');
  assert.equal((await counters()).maskClicks, 0);

  // Clicking the pending start again only cancels the anchor.
  await clickCard(2);
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);
  assert.equal((await panelState()).previewHidden, true);

  // Pick start 2, then hover endpoint 5 (forward in DOM order).
  await clickCard(2);
  await page.mouse.move(...(await pointInside(5)));
  await page.waitForFunction(() => document.getElementById('bhbt-preview').textContent.includes('将切换 4 条'));
  assert.deepEqual((await marked()).sort((a, b) => a - b), [2, 3, 4, 5]);
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);
  ui = await panelState();
  assert.equal(ui.preview, '将切换 4 条：将勾选 4 条、取消 0 条');
  assert.match(ui.hint, /点击另一张卡片设为终点/);

  // Moving off cards clears the tentative preview but keeps the pending start.
  await page.mouse.move(920, 300);
  await page.waitForFunction(() => document.getElementById('bhbt-preview').hidden);
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  assert.deepEqual(await selected(), []);

  await page.mouse.move(...(await pointInside(5)));
  await page.waitForFunction(() => document.getElementById('bhbt-preview').textContent.includes('将切换 4 条'));
  await page.mouse.click(...(await pointInside(5)));
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4, 5]);
  assert.equal((await counters()).maskClicks, 4);
  assert.deepEqual(await handleKinds(), { 2: 'start', 5: 'end' });
  assert.deepEqual(await marked(), []);
  ui = await panelState();
  assert.equal(ui.preview, '刚才 4 条：勾选 4 条、取消 0 条');
  assert.equal(ui.selectedCount, '4');
  assert.equal(ui.rangeActive, true);
  assert.match(await page.locator('#bhbt-panel .history-card, #bhbt-panel').first().getAttribute('role'), /region/);

  // Applied handles stay: clicking an ordinary card starts a fresh pending start
  // and leaves the old native selection alone.
  assert.deepEqual(await handleKinds(), { 2: 'start', 5: 'end' });
  await clickCard(8);
  assert.deepEqual(await selected(), [2, 3, 4, 5]);
  assert.deepEqual(await handleKinds(), { 8: 'start-pending' });
  assert.equal((await counters()).maskClicks, 4);
  assert.match((await panelState()).preview, /再点一次起点只会取消定位/);

  // Backward direction: new pending 8 -> endpoint 6 toggles DOM-order [6,7,8].
  await clickCard(6);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4, 5, 6, 7, 8]);
  assert.equal((await counters()).maskClicks, 7);
  assert.deepEqual(await handleKinds(), { 8: 'start', 6: 'end' });
  assert.equal((await panelState()).preview, '刚才 3 条：勾选 3 条、取消 0 条');

  // Mixed current states: [7,8] were checked and go off; 9 was unchecked and goes on.
  await clickCard(7);
  await clickCard(9);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4, 5, 6, 9]);
  assert.equal((await counters()).maskClicks, 10);
  assert.deepEqual(await handleKinds(), { 7: 'start', 9: 'end' });
  assert.equal((await panelState()).preview, '刚才 3 条：勾选 1 条、取消 2 条');
  assert.equal((await panelState()).selectedCount, '6');

  const c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('端点手柄：先整段撤回，再把原另一端保留为新起点；两个方向与再次取消均正确', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-range').click();
  const clicks = async () => (await counters()).maskClicks;

  // Applied A=3 (start), B=8 (end): cards 3..8 become checked.
  await clickCard(3);
  await clickCard(8);
  await waitIdle();
  assert.deepEqual(await selected(), [3, 4, 5, 6, 7, 8]);
  assert.deepEqual(await handleKinds(), { 3: 'start', 8: 'end' });
  assert.equal(await clicks(), 6);

  // Clicking old START 3 rolls back all six, then keeps old END 8 pending.
  await clickCard(3);
  await page.waitForFunction(() => {
    const h = document.querySelector('.history-card[data-bhbt-handle="start-pending"]');
    return h && Number(h.dataset.recordId.slice(-3)) === 8 && document.querySelectorAll('.history-card[data-bhbt-handle]').length === 1;
  });
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 12);
  assert.deepEqual(await handleKinds(), { 8: 'start-pending' });
  let ui = await panelState();
  assert.match(ui.notice, /已撤回上一段；原终点保留为新起点/);
  assert.equal(ui.noticeKind, 'info');
  assert.equal(ui.selectedCount, '0');
  // The pointer still rests on the clicked handle's old card, so a new preview is live.
  assert.match(ui.preview, /将切换 6 条/);
  assert.deepEqual((await marked()).sort((a, b) => a - b), [3, 4, 5, 6, 7, 8]);

  // New endpoint 5 comes BEFORE pending start 8 => DOM [5,6,7,8].
  await clickCard(5);
  await waitIdle();
  assert.deepEqual(await selected(), [5, 6, 7, 8]);
  assert.equal(await clicks(), 16);
  assert.deepEqual(await handleKinds(), { 8: 'start', 5: 'end' });
  assert.equal((await panelState()).preview, '刚才 4 条：勾选 4 条、取消 0 条');

  // Clicking old END 5 rolls back [5..8], then keeps old START 8 pending.
  await clickCard(5);
  await page.waitForFunction(() => {
    const h = document.querySelector('.history-card[data-bhbt-handle="start-pending"]');
    return h && Number(h.dataset.recordId.slice(-3)) === 8 && document.querySelectorAll('.history-card[data-bhbt-handle]').length === 1;
  });
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 20);
  ui = await panelState();
  assert.match(ui.notice, /已撤回上一段；原起点保留为新起点/);
  assert.match(ui.preview, /将切换 4 条/);

  // New endpoint 2 lies before pending 8 => DOM [2..8] all become checked.
  await clickCard(2);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(await clicks(), 27);
  assert.deepEqual(await handleKinds(), { 8: 'start', 2: 'end' });
  assert.equal((await panelState()).preview, '刚才 7 条：勾选 7 条、取消 0 条');

  // Adjust old START 8 once more: whole [2..8] is rolled back, old END 2 pending.
  await clickCard(8);
  await page.waitForFunction(() => {
    const h = document.querySelector('.history-card[data-bhbt-handle="start-pending"]');
    return h && Number(h.dataset.recordId.slice(-3)) === 2 && document.querySelectorAll('.history-card[data-bhbt-handle]').length === 1;
  });
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 34);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  assert.match((await panelState()).preview, /将切换 7 条/);

  // Re-click pending 2: cancel only. Old range is NOT auto-restored, no native click.
  await clickCard(2);
  await page.waitForTimeout(60);
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 34);
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  ui = await panelState();
  assert.equal(ui.previewHidden, true);
  assert.match(ui.hint, /点击第一张卡片设为起点/);
  assert.equal(ui.rangeActive, true);
  const c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('切换模式清瞬态；已激活按钮不退出；收起保留模式与手柄，停止后重进恢复上次模式', async () => {
  await enterBatch();
  const clicks = async () => (await counters()).maskClicks;

  // Pending anchor, then switch modes: no native change, no marks.
  await page.locator('#bhbt-mode-range').click();
  await clickCard(2);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  await page.locator('#bhbt-mode-rect').click();
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 0);
  let ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.equal(ui.rangeActive, false);

  // One rectangle click, then click the ACTIVE mode button: it must stay
  // active. Only Stop or Esc are explicit exits now.
  await clickCard(1);
  await waitIdle();
  assert.deepEqual(await selected(), [1]);
  assert.equal(await clicks(), 1);
  await page.locator('#bhbt-mode-rect').click();
  ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.deepEqual(await selected(), [1]);

  // Stop cancels the pending range and also clears the confirmed selection 1.
  await page.locator('#bhbt-mode-range').click();
  await clickCard(3);
  assert.deepEqual(await handleKinds(), { 3: 'start-pending' });
  await page.locator('#bhbt-stop').click();
  await waitIdle();
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 2);
  ui = await panelState();
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.hint, /先选择一种模式/);
  assert.match(ui.notice, /已停止并清空 1 条勾选，可以重新选择/);

  // Collapse with an applied range: the panel becomes a tab, but mode,
  // handles, preview hooks and native checks all stay live.
  await page.locator('#bhbt-mode-range').click();
  await clickCard(4);
  await clickCard(6);
  await waitIdle();
  assert.deepEqual(await selected(), [4, 5, 6]);
  assert.equal(await clicks(), 5);
  assert.deepEqual(await handleKinds(), { 4: 'start', 6: 'end' });
  await page.locator('#bhbt-collapse').click();
  ui = await panelState();
  assert.equal(ui.panelHidden, true);
  assert.equal(ui.tabHidden, false);
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.match(ui.hint, /已生效/);
  assert.equal(ui.tabExpanded, 'false');
  assert.deepEqual(await handleKinds(), { 4: 'start', 6: 'end' });
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), [4, 5, 6]);
  assert.equal(await clicks(), 5);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-range-mode')), true);

  // The collapsed panel still owns range-mode hits: clicking old START 4
  // rolls back [4..6] and keeps old END 6 as the new pending start.
  await clickCard(4);
  await page.waitForFunction(() => {
    const h = document.querySelector('.history-card[data-bhbt-handle="start-pending"]');
    return h && Number(h.dataset.recordId.slice(-3)) === 6 && document.querySelectorAll('.history-card[data-bhbt-handle]').length === 1;
  });
  await waitIdle();
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 8);
  assert.deepEqual(await handleKinds(), { 6: 'start-pending' });
  ui = await panelState();
  assert.equal(ui.panelHidden, true);
  assert.equal(ui.rangeActive, true);
  assert.match(ui.notice, /已撤回上一段；原终点保留为新起点/);

  // Re-clicking pending 6 cancels only the pending anchor while still collapsed.
  await clickCard(6);
  await page.waitForTimeout(60);
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 8);
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  ui = await panelState();
  assert.equal(ui.panelHidden, true);
  assert.equal(ui.rangeActive, true);

  // Expand: same active range mode, not a reset idle panel.
  await page.locator('#bhbt-tab').click();
  await page.waitForTimeout(50);
  ui = await panelState();
  assert.equal(ui.panelHidden, false);
  assert.equal(ui.tabHidden, true);
  assert.equal(ui.tabExpanded, 'true');
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.match(ui.hint, /点击第一张卡片设为起点/);
  assert.deepEqual(await selected(), []);
  assert.equal(ui.selectedCount, '0');

  // A pending anchor also survives collapse/expand unchanged.
  await clickCard(2);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  await page.locator('#bhbt-collapse').click();
  assert.equal((await panelState()).panelHidden, true);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  assert.equal((await panelState()).rangeActive, true);
  await page.locator('#bhbt-tab').click();
  await page.waitForTimeout(50);
  ui = await panelState();
  assert.equal(ui.panelHidden, false);
  assert.equal(ui.rangeActive, true);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  assert.deepEqual(await selected(), []);

  // Commit one more range from the surviving pending 2 to card 1: both were
  // unchecked, so both become confirmed. Stop must clear the pending state
  // AND both of those native checks in one reset.
  await clickCard(1);
  await waitIdle();
  assert.deepEqual(await selected(), [1, 2]);
  assert.deepEqual(await handleKinds(), { 2: 'start', 1: 'end' });
  assert.equal(await clicks(), 10);
  await page.locator('#bhbt-stop').click();
  await waitIdle();
  ui = await panelState();
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), []);
  assert.equal(await clicks(), 12);
  assert.equal(ui.selectedCount, '0');
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.hint, /先选择一种模式/);
  assert.match(ui.notice, /已停止并清空 2 条勾选，可以重新选择/);

  // Native exit: fixture clears native selection; panel hides everything.
  await page.evaluate(() => window.__fixture.resetCounters());
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => document.getElementById('bhbt-root').hidden);
  assert.equal(await page.locator('.checkbox-mask').count(), 0);
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), {});
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-range-mode')), false);
  assert.equal(await page.locator('#bhbt-tab').isVisible(), false);
  // The one exit was our native click, never a scripted one.
  let c = await counters();
  assert.equal(c.exit, 1);
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.maskClicks, 0);

  // Re-enter: expanded and automatically armed with the last-used range mode,
  // but no stale pending anchor, handles or previews from the previous session.
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => !document.getElementById('bhbt-root').hidden && !document.getElementById('bhbt-panel').hidden);
  await page.waitForTimeout(40);
  ui = await panelState();
  assert.equal(ui.tabHidden, true);
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, true);
  assert.equal(ui.stopDisabled, false);
  assert.match(ui.hint, /点击第一张卡片设为起点/);
  assert.equal(ui.selectedCount, '0');
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), {});
  c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 1);
  assert.equal(c.batchBtn, 2);
});

test('悬浮面板可拖动并记忆位置：限制在视口内，收起/展开与刷新后不丢位置，拖动不误触卡片', async () => {
  await enterBatch();
  await page.waitForTimeout(220);
  const panelRect = async () => page.locator('#bhbt-panel').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const before = await panelRect();
  assert.ok(before.x > 900, '首次默认靠右显示');
  const heading = page.locator('#bhbt-panel .bhbt-heading');
  let hb = await heading.boundingBox();
  const grab = [hb.x + 74, hb.y + hb.height / 2];
  await page.mouse.move(...grab);
  await page.mouse.down();
  await page.mouse.move(grab[0] - 320, grab[1] + 110, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(60);
  const moved = await panelRect();
  assert.ok(Math.abs((moved.x - before.x) + 320) <= 2, `面板应向左移动 320px：${before.x} -> ${moved.x}`);
  assert.ok(Math.abs((moved.y - before.y) - 110) <= 2, `面板应向下移动 110px：${before.y} -> ${moved.y}`);
  assert.deepEqual(await selected(), [], '拖动面板不应切换卡片');
  let c = await counters();
  assert.equal(c.maskClicks, 0);
  assert.equal(c.cardOpen, 0);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-rect-mode')), true);
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bhbt.panelPosition.v1')));
  assert.ok(Math.abs(saved.left - moved.x) <= 1);
  assert.ok(Math.abs(saved.top - moved.y) <= 1);

  // Collapse/expand keeps both the active mode and the custom location.
  await page.locator('#bhbt-collapse').click();
  assert.equal((await panelState()).rangeActive, false);
  assert.equal((await panelState()).rectActive, true);
  assert.equal((await panelState()).tabHidden, false);
  await page.locator('#bhbt-tab').click();
  await page.waitForTimeout(220);
  let again = await panelRect();
  assert.ok(Math.abs(again.x - moved.x) <= 1 && Math.abs(again.y - moved.y) <= 1);
  assert.equal((await panelState()).rectActive, true);

  // Native exit/reenter also keeps the dragged location.
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => document.getElementById('bhbt-root').hidden);
  await page.locator('.batch-manage-btn').click();
  await page.waitForFunction(() => !document.getElementById('bhbt-root').hidden && !document.getElementById('bhbt-panel').hidden);
  await page.waitForTimeout(220);
  again = await panelRect();
  assert.ok(Math.abs(again.x - moved.x) <= 1 && Math.abs(again.y - moved.y) <= 1);

  // Drag far toward the lower-right corner: the whole panel is clamped inside
  // the viewport with an 8px margin, and the clamped position is persisted.
  hb = await heading.boundingBox();
  await page.mouse.move(hb.x + 74, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(1270, 890, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(60);
  const clamped = await panelRect();
  assert.ok(clamped.x >= 8 - 0.5 && clamped.y >= 8 - 0.5);
  assert.ok(clamped.x + clamped.width <= 1280 - 8 + 0.5, '右边缘不得越出视口');
  assert.ok(clamped.y + clamped.height <= 900 - 8 + 0.5, '下边缘不得越出视口');
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bhbt.panelPosition.v1')));
  assert.equal(saved.left, Math.round(clamped.x));
  assert.equal(saved.top, Math.round(clamped.y));
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);

  // A page refresh restores both the saved position and the remembered mode.
  await page.reload({ waitUntil: 'load' });
  await page.addScriptTag({ path: scriptPath });
  await page.waitForSelector('#bhbt-root', { state: 'attached' });
  await page.waitForTimeout(80);
  await enterBatch();
  await page.waitForTimeout(220);
  const restored = await panelRect();
  assert.ok(Math.abs(restored.x - clamped.x) <= 1 && Math.abs(restored.y - clamped.y) <= 1);
  assert.equal((await panelState()).rectActive, true);
  assert.deepEqual(await selected(), []);
  c = await counters();
  assert.equal(c.maskClicks, 0);
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
});

test('Esc 取消拖拽：零勾选、零残留；随后松手产生的尾随点击不会误触，下一次点击恢复原生', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-rect').click();
  const start = await pointInside(1, 0.3, 0.3);
  const end = await pointInside(5, 0.65, 0.3);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 12 });
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length >= 4);
  assert.equal((await counters()).maskClicks, 0);

  await page.keyboard.press('Escape');
  assert.equal((await panelState()).rectActive, false);
  assert.equal((await panelState()).stopDisabled, true);
  assert.deepEqual(await marked(), []);
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'none');
  assert.deepEqual(await selected(), []);

  // Release the physical mouse button after Esc. No native mask toggle may slip through.
  await page.mouse.up();
  await page.waitForTimeout(60);
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);
  assert.equal((await counters()).delete, 0);

  // Once mode is idle and suppression has expired, native clicks work normally.
  await clickCard(1);
  await page.waitForFunction(() => window.__fixture.getSelected().length === 1);
  assert.deepEqual(await selected(), [1]);
  assert.equal((await counters()).maskClicks, 1);
});

test('Esc 取消已生效手柄并清空这批已确认勾选；空闲后原生点击可重新选择', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-range').click();
  await clickCard(2);
  await clickCard(4);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4]);
  assert.deepEqual(await handleKinds(), { 2: 'start', 4: 'end' });
  await page.keyboard.press('Escape');
  await waitIdle();
  assert.equal((await panelState()).rangeActive, false);
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await selected(), [], 'Esc 也要取消已确认的 2、3、4');
  assert.equal((await counters()).maskClicks, 6, '每条已勾选记录只补一次原生取消点击');
  const ui = await panelState();
  assert.equal(ui.selectedCount, '0');
  assert.match(ui.notice, /已停止并清空 3 条勾选，可以重新选择/);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-range-mode')), false);
  // Native mask clicks are now available again; a fresh click selects card 4 from scratch.
  await clickCard(4);
  await page.waitForFunction(() => window.__fixture.getSelected().length === 1);
  assert.deepEqual(await selected(), [4]);
  assert.equal((await counters()).maskClicks, 7);
  assert.equal((await counters()).delete, 0);
});

test('收起面板时按 Esc：仍清空已确认勾选并退出，展开后处于空闲状态可重新选择', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-range').click();
  await clickCard(2);
  await clickCard(4);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4]);
  assert.deepEqual(await handleKinds(), { 2: 'start', 4: 'end' });
  assert.equal((await counters()).maskClicks, 3);

  await page.locator('#bhbt-collapse').click();
  await page.waitForTimeout(60);
  let ui = await panelState();
  assert.equal(ui.panelHidden, true);
  assert.equal(ui.rangeActive, true);
  assert.deepEqual(await selected(), [2, 3, 4]);
  assert.deepEqual(await handleKinds(), { 2: 'start', 4: 'end' });

  await page.keyboard.press('Escape');
  await waitIdle();
  ui = await panelState();
  assert.deepEqual(await selected(), [], '收起只藏面板，Esc 仍要清空三条确认勾选');
  assert.equal((await counters()).maskClicks, 6);
  assert.equal(ui.panelHidden, true, 'Esc 清空后仍保持用户选择的收起状态');
  assert.equal(ui.tabHidden, false);
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.hint, /先选择一种模式/);
  assert.match(ui.notice, /已停止并清空 3 条勾选，可以重新选择/);
  assert.equal(ui.selectedCount, '0');
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), {});
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bhbt-range-mode')), false);

  await page.locator('#bhbt-tab').click();
  await page.waitForTimeout(50);
  ui = await panelState();
  assert.equal(ui.panelHidden, false);
  assert.equal(ui.tabHidden, true);
  assert.equal(ui.rectActive, false);
  assert.equal(ui.rangeActive, false);
  assert.equal(ui.stopDisabled, true);
  assert.match(ui.hint, /先选择一种模式/);
  assert.match(ui.notice, /已停止并清空 3 条勾选，可以重新选择/);
  assert.equal(ui.selectedCount, '0');

  // 从空闲面板重新选一个模式、再选一张：没有残留起点或旧勾选干扰。
  await page.locator('#bhbt-mode-rect').click();
  await clickCard(2);
  await waitIdle();
  assert.deepEqual(await selected(), [2]);
  assert.equal((await counters()).maskClicks, 7);
  ui = await panelState();
  assert.equal(ui.rectActive, true);
  assert.equal(ui.selectedCount, '1');
  assert.match(ui.notice, /已切换 1 条：勾选 1 条、取消 0 条/);
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await handleKinds(), {});
});

test('原生勾选被外部修改：自动清除已失效的旧手柄并提示，之后点击不会错误撤回', async () => {
  await enterBatch();
  await page.locator('#bhbt-mode-range').click();
  await clickCard(2);
  await clickCard(5);
  await waitIdle();
  assert.deepEqual(await selected(), [2, 3, 4, 5]);
  assert.deepEqual(await handleKinds(), { 2: 'start', 5: 'end' });
  const clicksBefore = (await counters()).maskClicks;

  // Something outside the script changes one of the cards that the last range
  // toggled. Its after-state no longer matches, so rollback must be refused.
  await page.evaluate(() => window.__fixture.nativeSetChecked('record-003', false));
  await page.waitForFunction(() => window.__fixture.getSelected().length === 3);
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-handle]').length === 0);
  let ui = await panelState();
  assert.match(ui.notice, /检测到勾选状态被其他操作修改/);
  assert.equal(ui.noticeKind, 'error');
  assert.match(ui.hint, /点击第一张卡片设为起点/);
  assert.equal(ui.selectedCount, '3');
  assert.deepEqual(await handleKinds(), {});
  assert.deepEqual(await marked(), []);
  assert.deepEqual(await selected(), [2, 4, 5]);

  let c = await counters();
  assert.equal(c.selectAll, 0);
  assert.equal(c.delete, 0);
  assert.equal(c.maskClicks, clicksBefore);

  // Old handle card is now an ordinary card: it can be a new pending start, not a rollback.
  await clickCard(2);
  assert.equal((await counters()).maskClicks, clicksBefore);
  assert.deepEqual(await selected(), [2, 4, 5]);
  assert.deepEqual(await handleKinds(), { 2: 'start-pending' });
  assert.equal((await panelState()).noticeHidden, true, '开始下一次操作时应清掉旧提示');
  c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.maskClicks, clicksBefore);
});

test('矩形滚动时起点锚定文档坐标：上边缘随内容移出视口；离开热区即停，新加载记录纳入并一起切换', async () => {
  await page.setViewportSize({ width: 1180, height: 620 });
  await page.waitForTimeout(80);
  await enterBatch();
  await page.locator('#bhbt-mode-rect').click();

  const first = await pointInside(1, 0.28, 0.3);
  const x = first[0];
  const bottomY = 614;
  const anchorDocY = (await page.evaluate(() => window.scrollY)) + first[1];
  // Only the first column is overlapped by this narrow vertical rectangle.
  await page.mouse.move(x, first[1]);
  await page.mouse.down();
  await page.mouse.move(x, bottomY, { steps: 8 });

  const y0 = await page.evaluate(() => window.scrollY);
  await page.waitForFunction((before) => window.scrollY > before + 260, y0, { timeout: 5000 });
  const yAfterStart = await page.evaluate(() => window.scrollY);
  assert.ok(yAfterStart > y0 + 260);
  const atScroll = await page.evaluate(() => {
    const marquee = document.getElementById('bhbt-marquee');
    const r = marquee.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, display: getComputedStyle(marquee).display, scrollY: window.scrollY };
  });
  assert.equal(atScroll.display, 'block');
  const expectedTop = anchorDocY - atScroll.scrollY;
  assert.ok(Math.abs(atScroll.top - expectedTop) <= 2, `选框上边缘应跟随起始卡片移出视口：期望 ${expectedTop}，实际 ${atScroll.top}`);
  assert.ok(atScroll.top < first[1] - 200, '页面向下滚动后，选框上边缘不能固定在起始的视口位置');
  assert.ok(Math.abs(atScroll.bottom - bottomY) <= 2, '选框下边缘应仍跟随停在底部热区的鼠标');

  // Still holding the button, leave the hot zone: scrolling must stop.
  await page.mouse.move(x, 300, { steps: 5 });
  await page.waitForTimeout(130);
  const yStop1 = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(360);
  const yStop2 = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(yStop2 - yStop1) <= 1, `离开热区后仍滚动：${yStop1} -> ${yStop2}`);
  assert.ok((await marked()).length >= 2);

  // Return to the lower edge. Our own rAF scroll must reach the infinite-loader
  // and the newly appended records (numbers > 36) must enter the preview set.
  await page.mouse.move(x, bottomY, { steps: 5 });
  await page.waitForFunction(() => {
    const f = window.__fixture;
    const previews = [...document.querySelectorAll('.history-card[data-bhbt-preview]')];
    return f.cards.length > 36 && previews.some((el) => Number(el.dataset.recordId.slice(-3)) > 36);
  }, null, { timeout: 18000 });
  const previewBeforeRelease = await marked();
  assert.ok(previewBeforeRelease.some((n) => n > 36), '新加载记录没有进入候选');
  assert.ok(previewBeforeRelease.every((n) => (n - 1) % 3 === 0), '矩形只在第一列，不应纳入其他列');
  assert.deepEqual(await selected(), [], '松开前不应改动原生勾选');

  await page.mouse.up();
  await waitIdle();
  const result = await selected();
  assert.ok(result.length >= previewBeforeRelease.length, '松开后应包含滚动期间累积的全部候选');
  for (const num of previewBeforeRelease) assert.ok(result.includes(num), `松开前仍在预览中的记录 ${num} 应被切换`);
  assert.ok(result.length >= 5);
  assert.ok(result.includes(1) && result.includes(4), '最初触达的候选应保留');
  assert.ok(result.some((n) => n > 36), '新加载的记录应被切换');
  assert.ok(result.every((n) => (n - 1) % 3 === 0), '只应切换矩形扫过的第一列');
  assert.equal((await counters()).maskClicks, result.length, '每张候选只应点击原生勾选框一次');
  assert.equal((await panelState()).selectedCount, String(result.length));
  assert.equal((await counters()).loads >= 1, true, '应实际触发过一次加载更多');
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'none');
  assert.deepEqual(await marked(), []);

  const yReleased = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(500);
  const yStill = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(yStill - yReleased) <= 1, `松开后仍滚动：${yReleased} -> ${yStill}`);
  let c = await counters();
  assert.equal(c.delete, 0);
  assert.equal(c.selectAll, 0);
  assert.equal(c.exit, 0);
});

test('自动滚动中窗口失焦：立即取消当前拖拽、零原生切换；松开不补发选择', async () => {
  await page.setViewportSize({ width: 1180, height: 620 });
  await page.waitForTimeout(80);
  await enterBatch();
  await page.locator('#bhbt-mode-rect').click();
  const first = await pointInside(1, 0.28, 0.3);
  const x = first[0];
  await page.mouse.move(x, first[1]);
  await page.mouse.down();
  await page.mouse.move(x, 614, { steps: 8 });
  const y0 = await page.evaluate(() => window.scrollY);
  await page.waitForFunction((before) => window.scrollY > before + 150, y0, { timeout: 5000 });
  assert.ok((await marked()).length >= 2);

  // A real window blur is what Alt-Tab / switching apps delivers.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForFunction(() => document.querySelectorAll('.history-card[data-bhbt-preview]').length === 0);
  const yBlur = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(320);
  const yLater = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(yLater - yBlur) <= 1, '失焦后自动滚动应立即停止');
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'none');
  assert.equal((await panelState()).rectActive, true, '失焦只取消当前手势，不退出已选模式');
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);

  await page.mouse.up();
  await page.waitForTimeout(80);
  assert.deepEqual(await selected(), []);
  assert.equal((await counters()).maskClicks, 0);
  assert.equal(await page.locator('#bhbt-marquee').evaluate((el) => getComputedStyle(el).display), 'none');
});
