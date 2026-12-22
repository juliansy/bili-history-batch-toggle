// ==UserScript==
// @name         B站历史记录批量框选
// @namespace    https://github.com/juliansy/bili-history-batch-toggle
// @version      1.2.2
// @description  在 B 站历史记录页的批量管理里，用矩形框选或起止范围快速切换原生勾选状态；停止或 Esc 可清空全部已选重来，不自动删除，不联网。
// @author       Julian (juliansy)
// @license      MIT
// @homepageURL  https://github.com/juliansy/bili-history-batch-toggle
// @supportURL   https://github.com/juliansy/bili-history-batch-toggle/issues
// @downloadURL  https://raw.githubusercontent.com/juliansy/bili-history-batch-toggle/main/bili-history-batch-toggle.user.js
// @updateURL    https://raw.githubusercontent.com/juliansy/bili-history-batch-toggle/main/bili-history-batch-toggle.user.js
// @match        *://*.bilibili.com/history*
// @match        *://bilibili.com/history*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self || !/^\/history(?:\/|$)/.test(window.location.pathname) || document.getElementById('bhbt-root')) return;

  const CONFIG = Object.freeze({
    dragThreshold: 6,
    hotZone: 64,
    maxScrollSpeed: 1500,
    settleTimeout: 1800,
    settleInterval: 16,
  });
  const STORAGE_KEYS = Object.freeze({
    mode: 'bhbt.lastMode.v1',
    position: 'bhbt.panelPosition.v1',
  });

  const CSS = `
#bhbt-root, #bhbt-root * { box-sizing: border-box; }
#bhbt-root {
  --bhbt-blue: #00aeec;
  --bhbt-blue-deep: #0078b4;
  --bhbt-ink: #18191c;
  --bhbt-muted: #61666d;
  --bhbt-line: #dce3e8;
  --bhbt-pink: #d94f7b;
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  pointer-events: none;
  cursor: default;
  color: var(--bhbt-ink);
  font: 13px/1.55 "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  text-align: left;
  letter-spacing: normal;
  -webkit-font-smoothing: antialiased;
}
#bhbt-root[hidden], #bhbt-root [hidden] { display: none !important; }
#bhbt-root button {
  appearance: none;
  -webkit-appearance: none;
  margin: 0;
  border: 0;
  font: inherit;
  color: inherit;
  text-align: inherit;
  text-transform: none;
  letter-spacing: inherit;
  cursor: pointer;
  outline: none;
}
#bhbt-root button:disabled { cursor: not-allowed; }
#bhbt-root button:focus-visible { outline: 2px solid #006b9f; outline-offset: 2px; }

#bhbt-overlay { position: absolute; inset: 0; pointer-events: none; }
#bhbt-marquee {
  position: absolute;
  display: none;
  border: 1.5px solid var(--bhbt-blue);
  border-radius: 7px;
  background: rgba(0, 174, 236, 0.11);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.55), 0 0 0 1px rgba(0, 136, 204, 0.12);
  pointer-events: none;
}

/* Marks live on the native cards, so they travel with scrolling and re-renders. */
.history-list .history-card[data-bhbt-preview="1"] {
  outline: 2px solid #00aeec !important;
  outline-offset: 2px !important;
  box-shadow: 0 0 0 4px rgba(0, 174, 236, 0.14) !important;
}
.history-list .history-card[data-bhbt-handle] {
  position: relative;
  outline: 3px solid #0088cc !important;
  outline-offset: 3px !important;
  box-shadow: 0 0 0 4px rgba(0, 136, 204, 0.16) !important;
}
.history-list .history-card[data-bhbt-handle="start-pending"] {
  outline-style: dashed !important;
  box-shadow: 0 0 0 4px rgba(0, 136, 204, 0.11) !important;
}
.history-list .history-card[data-bhbt-handle="end"] {
  outline-color: #d94f7b !important;
  box-shadow: 0 0 0 4px rgba(217, 79, 123, 0.15) !important;
}
.history-list .history-card[data-bhbt-handle]::after {
  content: attr(data-bhbt-label);
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2147480000;
  display: block;
  padding: 2px 7px 3px;
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 999px;
  background: #0078b4;
  color: #fff;
  font: 600 11px/1.4 "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  letter-spacing: 0.02em;
  box-shadow: 0 2px 6px rgba(15, 45, 70, 0.24);
  pointer-events: none;
  line-height: 1.4;
  white-space: nowrap;
}
.history-list .history-card[data-bhbt-handle="start-pending"]::after {
  background: #0088cc;
  border-style: dashed;
}
.history-list .history-card[data-bhbt-handle="end"]::after { background: #c63c68; }

/* 矩形模式接管整页背景，而不只是一张卡片或网格的窄边框。原生按钮、链接
   和脚本面板保持可点击的指针；历史列表内部仍统一显示十字光标。 */
html.bhbt-rect-mode body {
  cursor: crosshair !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
html.bhbt-rect-mode body *:not(#bhbt-root):not(#bhbt-root *) { cursor: crosshair !important; }
html.bhbt-rect-mode body :is(a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])):not(.history-list *):not(#bhbt-root):not(#bhbt-root *) {
  cursor: pointer !important;
  user-select: auto !important;
  -webkit-user-select: auto !important;
}
html.bhbt-rect-mode .history-list,
html.bhbt-rect-mode .history-list * { cursor: crosshair !important; user-select: none !important; -webkit-user-select: none !important; }
html.bhbt-range-mode .history-list,
html.bhbt-range-mode .history-list * { cursor: pointer !important; user-select: none !important; -webkit-user-select: none !important; }

#bhbt-panel {
  position: absolute;
  top: 0;
  left: 0;
  width: 276px;
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  padding: 14px;
  border: 1px solid rgba(207, 218, 226, 0.95);
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.975);
  box-shadow: 0 14px 38px rgba(20, 39, 54, 0.17), 0 3px 9px rgba(20, 39, 54, 0.08);
  pointer-events: auto;
  animation: bhbt-panel-in 150ms ease-out both;
  scrollbar-width: thin;
}
@keyframes bhbt-panel-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  #bhbt-panel { animation: none; }
  #bhbt-collapse, #bhbt-tab { transition: none !important; }
}
.bhbt-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
#bhbt-panel.is-dragging { box-shadow: 0 18px 46px rgba(20, 39, 54, 0.24), 0 4px 12px rgba(20, 39, 54, 0.1); }
#bhbt-panel.is-dragging .bhbt-heading { cursor: grabbing; }
.bhbt-drag-grip {
  flex: 0 0 8px;
  width: 8px;
  height: 18px;
  opacity: 0.72;
  background-image: radial-gradient(circle, #8b98a2 1.15px, transparent 1.35px);
  background-size: 4px 6px;
}
.bhbt-heading-icon {
  flex: 0 0 27px;
  width: 27px;
  height: 27px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: #e7f7fd;
  color: #008cc4;
}
.bhbt-heading-icon svg { width: 18px; height: 18px; display: block; }
.bhbt-heading h2 {
  margin: 0;
  color: var(--bhbt-ink);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
.bhbt-count {
  margin-left: auto;
  flex: 0 0 auto;
  padding: 3px 8px;
  border: 1px solid #cdebfa;
  border-radius: 999px;
  background: #f2fbff;
  color: #39708b;
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
}
.bhbt-count strong {
  color: #0079b7;
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.bhbt-safety {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 7px 0 12px 35px;
  color: #7a838b;
  font-size: 11.5px;
  line-height: 1.45;
  white-space: nowrap;
}
.bhbt-safety::before {
  content: "";
  flex: 0 0 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #36b98a;
}
.bhbt-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
#bhbt-root .bhbt-mode {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  height: 37px;
  padding: 0 8px;
  border: 1px solid var(--bhbt-line);
  border-radius: 9px;
  background: #fff;
  color: #383e45;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition: background-color 110ms ease, border-color 110ms ease, color 110ms ease, box-shadow 110ms ease;
}
.bhbt-mode svg { width: 16px; height: 16px; flex: 0 0 16px; display: block; }
#bhbt-root .bhbt-mode:hover:not(:disabled):not(.is-active) { border-color: #81d3f3; background: #f3fbfe; color: #0078b4; }
#bhbt-root .bhbt-mode.is-active {
  border-color: var(--bhbt-blue);
  background: var(--bhbt-blue);
  color: #fff;
  box-shadow: 0 4px 10px rgba(0, 157, 214, 0.24);
}
#bhbt-root .bhbt-mode:disabled { opacity: 0.58; }
.bhbt-status {
  min-height: 84px;
  margin-top: 11px;
  padding: 9px 10px;
  border: 1px solid #e6edf2;
  border-radius: 9px;
  background: #f7fafc;
}
.bhbt-status p { margin: 0; }
.bhbt-hint { color: #49525b; font-size: 12.5px; line-height: 1.6; }
.bhbt-preview { margin-top: 5px !important; color: #006f9f; font-size: 12.5px; font-weight: 600; line-height: 1.55; }
.bhbt-notice { margin-top: 6px !important; font-size: 12px; line-height: 1.55; }
.bhbt-notice[data-kind="info"] { color: #187451; }
.bhbt-notice[data-kind="error"] { color: #c53442; }
.bhbt-actions { display: flex; align-items: center; gap: 7px; margin-top: 11px; }
#bhbt-root .bhbt-stop {
  flex: 1 1 auto;
  height: 32px;
  border: 1px solid #d4dde4;
  border-radius: 8px;
  background: #fff;
  color: #3e4851;
  font-size: 12.5px;
  font-weight: 600;
  text-align: center;
  transition: border-color 110ms ease, background-color 110ms ease;
}
#bhbt-root .bhbt-stop:hover:not(:disabled) { border-color: #9fc7da; background: #f6fbfe; }
#bhbt-root .bhbt-stop:disabled { border-color: #e5ebef; background: #f9fafb; color: #a2abb1; }
#bhbt-root .bhbt-collapse {
  flex: 0 0 auto;
  height: 32px;
  padding: 0 9px;
  border-radius: 8px;
  background: transparent;
  color: #757e86;
  font-size: 12px;
  text-align: center;
  transition: background-color 110ms ease, color 110ms ease;
}
#bhbt-root .bhbt-collapse:hover:not(:disabled) { background: #eef3f6; color: #3f4850; }
#bhbt-root .bhbt-collapse:disabled { opacity: 0.45; }
#bhbt-tab {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 12px 8px 13px;
  border: 1px solid #c8dfe9;
  border-right: 0;
  border-radius: 12px 0 0 12px;
  background: rgba(255, 255, 255, 0.975);
  color: #146983;
  box-shadow: -3px 5px 17px rgba(20, 39, 54, 0.12);
  pointer-events: auto;
  transition: background-color 110ms ease, padding-right 110ms ease;
}
#bhbt-tab:hover { background: #f2fbff; padding-right: 11px; }
.bhbt-tab-icon { display: block; width: 17px; height: 17px; color: #009bd4; }
.bhbt-tab-text { writing-mode: vertical-rl; text-orientation: upright; font-size: 12px; font-weight: 600; letter-spacing: 0.2em; line-height: 1.4; }
`;

  const PANEL_HTML = `
<div id="bhbt-overlay" aria-hidden="true"><div id="bhbt-marquee"></div></div>
<aside id="bhbt-panel" role="region" aria-label="历史记录批量框选" hidden>
  <div class="bhbt-heading" title="按住标题栏可拖动面板">
    <span class="bhbt-drag-grip" aria-hidden="true"></span>
    <span class="bhbt-heading-icon" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="2.5" width="6.2" height="6.2" rx="1.5" stroke="currentColor" stroke-width="1.5"/><rect x="11.3" y="2.5" width="6.2" height="6.2" rx="1.5" stroke="currentColor" stroke-width="1.5"/><rect x="2.5" y="11.3" width="6.2" height="6.2" rx="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M11.6 14.3l1.7 1.7 3.1-3.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </span>
    <h2>历史批量框选</h2>
    <div class="bhbt-count" title="当前页面中已勾选的历史记录数量">已选 <strong id="bhbt-selected-count">0</strong> 条</div>
  </div>
  <p class="bhbt-safety">仅切勾选 · 停止/Esc 清空已选 · 不代删</p>
  <div class="bhbt-modes" role="group" aria-label="切换方式">
    <button type="button" id="bhbt-mode-rect" class="bhbt-mode" aria-pressed="false" title="拖出矩形，切换与矩形相交的卡片">
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.6" y="4.4" width="14.8" height="11.2" rx="2" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3.1 2.1"/></svg>
      <span>矩形切换</span>
    </button>
    <button type="button" id="bhbt-mode-range" class="bhbt-mode" aria-pressed="false" title="依次点起点和终点，切换两者之间的所有卡片">
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="4.3" cy="14.8" r="2.2" stroke="currentColor" stroke-width="1.6"/><circle cx="15.7" cy="5.2" r="2.2" stroke="currentColor" stroke-width="1.6"/><path d="M5.7 13.2l8.6-6.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2.2 2.2"/></svg>
      <span>首尾切换</span>
    </button>
  </div>
  <div class="bhbt-status">
    <p id="bhbt-hint" class="bhbt-hint"></p>
    <p id="bhbt-preview" class="bhbt-preview" hidden></p>
    <p id="bhbt-notice" class="bhbt-notice" role="status" aria-live="polite" hidden></p>
  </div>
  <div class="bhbt-actions">
    <button type="button" id="bhbt-stop" class="bhbt-stop" title="停止并清空当前已加载页面中的全部已勾选记录，退出模式（Esc 同样执行）">停止</button>
    <button type="button" id="bhbt-collapse" class="bhbt-collapse" title="收起为小标签，保持当前模式与预览">收起</button>
  </div>
</aside>
<button type="button" id="bhbt-tab" aria-label="展开历史批量框选面板" title="展开历史批量框选面板" hidden>
  <svg class="bhbt-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.6" y="3.2" width="14.8" height="13.6" rx="2.4" stroke="currentColor" stroke-width="1.6"/><path d="M2.8 7.8h14.4M7.8 7.8v8.8" stroke="currentColor" stroke-width="1.5"/><path d="M10.8 11h4M10.8 13.8h2.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
  <span class="bhbt-tab-text">批量框选</span>
</button>
`;

  const state = {
    nativeActive: false,
    collapsed: false,
    mode: 'idle',
    busy: null,
    notice: null,
    pendingStart: null,
    applied: null,
    hover: null,
    previewSummary: null,
    gesture: null,
    panelPosition: null,
    panelDrag: null,
    lastPointer: null,
    selectedCount: 0,
    token: 0,
    suppressClick: false,
    suppressPointerId: null,
  };

  let root;
  let style;
  let refs;
  let previewMarked = new Set();
  let handleMarked = new Map();
  let syncQueued = false;
  let viewportQueued = false;
  let suppressTimer = 0;

  boot();

  function boot() {
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', boot, { once: true });
      return;
    }
    if (document.getElementById('bhbt-root')) return;

    style = document.createElement('style');
    style.id = 'bhbt-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);

    root = document.createElement('div');
    root.id = 'bhbt-root';
    root.hidden = true;
    root.innerHTML = PANEL_HTML;
    document.body.appendChild(root);

    const byId = (id) => root.querySelector('#' + id);
    refs = {
      panel: byId('bhbt-panel'),
      heading: root.querySelector('.bhbt-heading'),
      tab: byId('bhbt-tab'),
      marquee: byId('bhbt-marquee'),
      count: byId('bhbt-selected-count'),
      rect: byId('bhbt-mode-rect'),
      range: byId('bhbt-mode-range'),
      hint: byId('bhbt-hint'),
      preview: byId('bhbt-preview'),
      notice: byId('bhbt-notice'),
      stop: byId('bhbt-stop'),
      collapse: byId('bhbt-collapse'),
    };
    state.panelPosition = readStoredPosition();

    refs.rect.addEventListener('click', () => chooseMode('rect'));
    refs.range.addEventListener('click', () => chooseMode('range'));
    refs.stop.addEventListener('click', () => {
      if (state.busy) return;
      void stopAndClearSelections();
    });
    refs.collapse.addEventListener('click', () => {
      if (state.busy) return;
      state.collapsed = true;
      renderUI();
    });
    refs.tab.addEventListener('click', () => {
      if (!state.nativeActive) return;
      state.collapsed = false;
      renderUI();
    });
    refs.heading.addEventListener('pointerdown', onPanelDragStart);

    // Capture-phase pointer handling lets a new gesture change the meaning of
    // the primary button without letting the video card handle that click.
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    window.addEventListener('lostpointercapture', onLostPointerCapture, true);
    window.addEventListener('click', onClickCapture, true);
    window.addEventListener('mousedown', onMouseDownCapture, true);
    window.addEventListener('dragstart', onDragStartCapture, true);
    window.addEventListener('selectstart', onSelectStartCapture, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('popstate', scheduleSync);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && state.gesture) cancelGesture(true);
    });
    window.addEventListener('mouseout', (event) => {
      if (event.relatedTarget) return;
      state.lastPointer = null;
      if (state.nativeActive && state.mode === 'range' && state.pendingStart && !state.applied && !state.busy && !state.gesture) {
        setHover(null);
      }
    });

    const observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class'],
    });

    scheduleSync();
  }

  // ---------------------------------------------------------------------------
  // Native Bilibili DOM adapters
  // ---------------------------------------------------------------------------

  function isHistoryRoute() {
    return /^\/history(?:\/|$)/.test(location.pathname);
  }

  function getNativeBatchButton() {
    const candidates = document.querySelectorAll('button.batch-manage-btn');
    for (const button of candidates) {
      if (!root.contains(button)) return button;
    }
    return null;
  }

  function isNativeBatchActive() {
    if (!isHistoryRoute()) return false;
    const button = getNativeBatchButton();
    if (!button) return false;
    return (button.textContent || '').replace(/\s+/g, '').includes('退出管理');
  }

  function getHistoryList() {
    return document.querySelector('.history-list');
  }

  function isValidCard(card) {
    return !!(
      card &&
      card.nodeType === 1 &&
      card.isConnected &&
      card.matches('.history-list .history-card') &&
      getHistoryList()?.contains(card) &&
      card.querySelector('.checkbox-mask')
    );
  }

  function getAllCards() {
    const list = getHistoryList();
    if (!list) return [];
    const cards = list.querySelectorAll('.history-card');
    const valid = [];
    for (const card of cards) {
      if (card.querySelector('.checkbox-mask')) valid.push(card);
    }
    return valid;
  }

  function getMask(card) {
    return isValidCard(card) ? card.querySelector('.checkbox-mask') : null;
  }

  function isCardChecked(card) {
    return !!card.querySelector('.bili-card-checkbox--checked');
  }

  function countCheckedCards() {
    let count = 0;
    for (const card of getAllCards()) {
      if (isCardChecked(card)) count += 1;
    }
    return count;
  }

  function getRangeCards(start, end) {
    const cards = getAllCards();
    const a = cards.indexOf(start);
    const b = cards.indexOf(end);
    if (a < 0 || b < 0) return [];
    return cards.slice(Math.min(a, b), Math.max(a, b) + 1);
  }

  // ---------------------------------------------------------------------------
  // State sync, marks and rendering
  // ---------------------------------------------------------------------------

  function onMutations(records) {
    let relevant = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target && root.contains(target)) continue;
      relevant = true;
      break;
    }
    if (relevant) scheduleSync();
  }

  function scheduleSync() {
    if (syncQueued) return;
    syncQueued = true;
    requestAnimationFrame(() => {
      syncQueued = false;
      syncNow();
    });
  }

  function syncNow() {
    const active = isNativeBatchActive();
    if (active && !state.nativeActive) enterNativeBatch();
    else if (!active && state.nativeActive) leaveNativeBatch();
    if (!state.nativeActive) return;

    const count = countCheckedCards();
    let changed = false;
    if (count !== state.selectedCount) {
      state.selectedCount = count;
      changed = true;
    }

    if (!state.busy) {
      if (state.applied) {
        if (!validateApplied(state.applied)) {
          state.applied = null;
          state.hover = null;
          state.previewSummary = null;
          state.notice = {
            kind: 'error',
            text: '检测到勾选状态被其他操作修改，已清除上一段的端点手柄。',
          };
          applyRangeMarks();
          changed = true;
        }
      }
      if (state.pendingStart && !isValidCard(state.pendingStart)) {
        state.pendingStart = null;
        state.hover = null;
        state.previewSummary = null;
        state.notice = { kind: 'info', text: '起点所在的记录已不存在，已取消起点。' };
        applyRangeMarks();
        changed = true;
      }
      if (state.mode === 'range' && state.pendingStart && !state.applied && state.lastPointer) {
        updateRangeHoverAt(state.lastPointer.x, state.lastPointer.y);
      }
      if (state.mode === 'range' && !state.applied) {
        recomputeRangeMarks();
        changed = true;
      }
    }

    if (changed) renderUI();
  }

  function enterNativeBatch() {
    state.nativeActive = true;
    state.collapsed = false;
    state.mode = readLastMode() || 'rect';
    state.busy = null;
    state.notice = null;
    state.pendingStart = null;
    state.applied = null;
    state.hover = null;
    state.previewSummary = null;
    state.gesture = null;
    state.lastPointer = null;
    state.token += 1;
    state.selectedCount = countCheckedCards();
    clearAllMarks();
    hideMarquee();
    root.hidden = false;
    renderUI();
  }

  function leaveNativeBatch() {
    finishPanelDrag(true);
    state.token += 1;
    cancelGesture(false);
    state.nativeActive = false;
    state.collapsed = false;
    state.mode = 'idle';
    state.busy = null;
    state.notice = null;
    state.pendingStart = null;
    state.applied = null;
    state.hover = null;
    state.previewSummary = null;
    state.lastPointer = null;
    clearAllMarks();
    hideMarquee();
    root.hidden = true;
    renderUI();
  }

  function summarizeCards(cards) {
    let toOn = 0;
    let toOff = 0;
    for (const card of cards) {
      if (!isValidCard(card)) continue;
      if (isCardChecked(card)) toOff += 1;
      else toOn += 1;
    }
    return { total: toOn + toOff, toOn, toOff };
  }

  function previewText(summary, prefix) {
    return prefix + ' ' + summary.total + ' 条：将勾选 ' + summary.toOn + ' 条、取消 ' + summary.toOff + ' 条';
  }

  function appliedSummary(applied) {
    let turnedOn = 0;
    let turnedOff = 0;
    for (const item of applied.changed) {
      if (item.after) turnedOn += 1;
      else turnedOff += 1;
    }
    return { total: applied.changed.length, turnedOn, turnedOff };
  }

  function setNotice(kind, text) {
    state.notice = text ? { kind, text } : null;
  }

  // ---------------------------------------------------------------------------
  // Local preferences and the movable floating panel
  // ---------------------------------------------------------------------------

  function readStoredValue(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function writeStoredValue(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // Storage can be unavailable under strict privacy settings; the script
      // still works for this page session without persisted preferences.
    }
  }

  function readLastMode() {
    const value = readStoredValue(STORAGE_KEYS.mode);
    return value === 'rect' || value === 'range' ? value : null;
  }

  function rememberMode(mode) {
    if (mode === 'rect' || mode === 'range') writeStoredValue(STORAGE_KEYS.mode, mode);
  }

  function readStoredPosition() {
    const raw = readStoredValue(STORAGE_KEYS.position);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Number.isFinite(parsed.left) && Number.isFinite(parsed.top)) {
        return { left: parsed.left, top: parsed.top };
      }
    } catch (_) {
      // Ignore a malformed preference and use the default location.
    }
    return null;
  }

  function persistPanelPosition() {
    if (!state.panelPosition) return;
    writeStoredValue(STORAGE_KEYS.position, JSON.stringify({
      left: Math.round(state.panelPosition.left),
      top: Math.round(state.panelPosition.top),
    }));
  }

  function clampPanelPosition(left, top) {
    const margin = 8;
    const rect = refs.panel.getBoundingClientRect();
    const width = rect.width || refs.panel.offsetWidth || 276;
    const height = rect.height || refs.panel.offsetHeight || 240;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const maxTop = Math.max(margin, window.innerHeight - height - margin);
    return {
      left: Math.round(Math.min(Math.max(left, margin), maxLeft)),
      top: Math.round(Math.min(Math.max(top, margin), maxTop)),
    };
  }

  function syncPanelPosition() {
    if (!refs || !state.nativeActive || state.collapsed || refs.panel.hidden) return;
    const rect = refs.panel.getBoundingClientRect();
    if (!state.panelPosition) {
      state.panelPosition = {
        left: window.innerWidth - rect.width - 16,
        top: (window.innerHeight - rect.height) / 2,
      };
    }
    state.panelPosition = clampPanelPosition(state.panelPosition.left, state.panelPosition.top);
    refs.panel.style.left = state.panelPosition.left + 'px';
    refs.panel.style.top = state.panelPosition.top + 'px';
  }

  function onPanelDragStart(event) {
    if (!state.nativeActive || state.collapsed || state.panelDrag) return;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    syncPanelPosition();
    if (!state.panelPosition) return;
    state.panelDrag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - state.panelPosition.left,
      offsetY: event.clientY - state.panelPosition.top,
      capturedEl: null,
    };
    state.panelDrag.capturedEl = capturePointer(refs.heading, event.pointerId);
    refs.panel.classList.add('is-dragging');
    stopEvent(event);
  }

  function updatePanelDrag(event) {
    if (!state.panelDrag || !state.panelPosition) return;
    const next = clampPanelPosition(
      event.clientX - state.panelDrag.offsetX,
      event.clientY - state.panelDrag.offsetY
    );
    state.panelPosition = next;
    refs.panel.style.left = next.left + 'px';
    refs.panel.style.top = next.top + 'px';
  }

  function finishPanelDrag(save) {
    const drag = state.panelDrag;
    if (!drag) return;
    state.panelDrag = null;
    if (refs) refs.panel.classList.remove('is-dragging');
    releaseCapture(drag);
    if (save) persistPanelPosition();
  }

  function renderUI() {
    if (!state.nativeActive) {
      root.hidden = true;
      document.documentElement.classList.remove('bhbt-rect-mode', 'bhbt-range-mode');
      return;
    }

    root.hidden = false;
    document.documentElement.classList.toggle('bhbt-rect-mode', state.mode === 'rect');
    document.documentElement.classList.toggle('bhbt-range-mode', state.mode === 'range');

    refs.panel.hidden = state.collapsed;
    refs.tab.hidden = !state.collapsed;
    refs.tab.setAttribute('aria-expanded', String(!state.collapsed));

    const busy = !!state.busy;
    refs.rect.disabled = busy;
    refs.range.disabled = busy;
    refs.stop.disabled = busy || state.mode === 'idle';
    refs.collapse.disabled = busy;
    refs.rect.classList.toggle('is-active', state.mode === 'rect');
    refs.range.classList.toggle('is-active', state.mode === 'range');
    refs.rect.setAttribute('aria-pressed', String(state.mode === 'rect'));
    refs.range.setAttribute('aria-pressed', String(state.mode === 'range'));
    refs.count.textContent = String(state.selectedCount);

    let hint = '';
    let preview = '';

    if (busy === 'clear') {
      hint = '正在清空已勾选的记录，请稍候…';
    } else if (busy === 'undo') {
      hint = '正在撤回上一段，请稍候…';
    } else if (busy === 'toggle') {
      hint = '正在切换勾选，请稍候…';
    } else if (state.mode === 'idle') {
      hint = '先选择一种模式；未选择时不会接管鼠标。停止/Esc 会退出并清空已选，重选即可重来。';
    } else if (state.mode === 'rect') {
      if (state.gesture && state.gesture.isDrag) {
        hint = '松开立即生效 · Esc 取消本次并清空已选。';
        if (state.previewSummary && state.previewSummary.total) {
          preview = previewText(state.previewSummary, '候选');
        }
      } else {
        hint = '拖框批量勾选，收缩实时撤销候选；单击切单张，拖到上下边缘自动滚动。停止/Esc 会退出并清空已选。';
      }
    } else if (state.mode === 'range') {
      if (state.applied) {
        const s = appliedSummary(state.applied);
        hint = '已生效。点起点或终点手柄可撤回并重设该端；点其他卡片开始下一段。停止/Esc 会退出并清空已选。';
        preview = '刚才 ' + s.total + ' 条：勾选 ' + s.turnedOn + ' 条、取消 ' + s.turnedOff + ' 条';
      } else if (state.pendingStart) {
        if (state.hover === state.pendingStart) {
          hint = '已定起点：点击另一张卡片设为终点。';
          preview = '再点一次起点只会取消定位，不会切换卡片。';
        } else {
          hint = '已定起点：点击另一张卡片设为终点；再点起点取消。';
          if (state.previewSummary && state.previewSummary.total) {
            preview = previewText(state.previewSummary, '将切换');
          }
        }
      } else {
        hint = '点击第一张卡片设为起点，不会立刻改勾选；停止/Esc 会退出并清空已选。';
      }
    }

    refs.hint.textContent = hint;
    refs.preview.hidden = !preview;
    refs.preview.textContent = preview;
    const notice = state.notice;
    refs.notice.hidden = !notice;
    refs.notice.textContent = notice ? notice.text : '';
    refs.notice.dataset.kind = notice ? notice.kind : '';
    syncPanelPosition();
  }

  function applyPreview(cards) {
    const next = new Set();
    for (const card of cards) {
      if (isValidCard(card)) next.add(card);
    }
    for (const card of Array.from(previewMarked)) {
      if (!next.has(card)) {
        card.removeAttribute('data-bhbt-preview');
        previewMarked.delete(card);
      }
    }
    for (const card of next) {
      if (!previewMarked.has(card)) {
        card.setAttribute('data-bhbt-preview', '1');
        previewMarked.add(card);
      }
    }
  }

  function applyHandles(entries) {
    const next = new Map();
    for (const entry of entries) {
      if (isValidCard(entry.card)) next.set(entry.card, entry.kind);
    }
    for (const [card, kind] of Array.from(handleMarked.entries())) {
      if (next.get(card) !== kind) {
        card.removeAttribute('data-bhbt-handle');
        card.removeAttribute('data-bhbt-label');
        handleMarked.delete(card);
      }
    }
    for (const [card, kind] of next) {
      if (handleMarked.get(card) === kind) continue;
      card.setAttribute('data-bhbt-handle', kind);
      card.setAttribute('data-bhbt-label', kind === 'end' ? '终点' : '起点');
      handleMarked.set(card, kind);
    }
  }

  function clearAllMarks() {
    applyPreview([]);
    applyHandles([]);
  }

  function recomputeRangeMarks() {
    if (!state.nativeActive || state.mode !== 'range') return;
    if (state.busy) return;

    if (state.applied) {
      applyPreview([]);
      applyHandles([
        { card: state.applied.start, kind: 'start' },
        { card: state.applied.end, kind: 'end' },
      ]);
      state.previewSummary = null;
      return;
    }

    if (state.pendingStart && isValidCard(state.pendingStart)) {
      applyHandles([{ card: state.pendingStart, kind: 'start-pending' }]);
      let cards = [];
      if (state.hover && state.hover !== state.pendingStart && isValidCard(state.hover)) {
        cards = getRangeCards(state.pendingStart, state.hover);
      }
      applyPreview(cards);
      state.previewSummary = cards.length ? summarizeCards(cards) : null;
      return;
    }

    applyHandles([]);
    applyPreview([]);
    state.previewSummary = null;
  }

  function applyRangeMarks() {
    if (state.mode === 'range') recomputeRangeMarks();
    else clearAllMarks();
  }

  function validateApplied(applied) {
    if (!applied || !applied.changed || !applied.changed.length) return false;
    if (!isValidCard(applied.start) || !isValidCard(applied.end)) return false;
    return applied.changed.every((item) => isValidCard(item.card) && isCardChecked(item.card) === item.after);
  }

  // ---------------------------------------------------------------------------
  // Mode switches, cleanup and pointer gestures
  // ---------------------------------------------------------------------------

  function chooseMode(mode) {
    if (!state.nativeActive || state.busy) return;
    if (state.mode === mode) return;
    cancelGesture(false);
    state.token += 1;
    state.mode = mode;
    state.pendingStart = null;
    state.applied = null;
    state.hover = null;
    state.previewSummary = null;
    state.notice = null;
    rememberMode(mode);
    clearAllMarks();
    if (mode === 'range') recomputeRangeMarks();
    renderUI();
  }

  // 停止/Esc 也是“清空重选”：先立刻退出接管并清掉临时标记，再通过原生
  // 勾选框把当前已加载页面里所有已确认勾选（含进入脚本前手动勾选的）取消。
  async function stopAndClearSelections() {
    if (!state.nativeActive || state.busy) return;
    const cardsToClear = getAllCards().filter(isCardChecked);
    const token = ++state.token;
    cancelGesture(false);
    state.mode = 'idle';
    state.busy = null;
    state.notice = null;
    state.pendingStart = null;
    state.applied = null;
    state.hover = null;
    state.previewSummary = null;
    clearAllMarks();
    hideMarquee();
    if (!cardsToClear.length) {
      refreshSelectedCount();
      renderUI();
      return;
    }

    state.busy = 'clear';
    renderUI();
    try {
      const result = await toggleCards(cardsToClear);
      if (token !== state.token || !state.nativeActive) return;
      state.busy = null;
      refreshSelectedCount();
      if (result.failed.length) {
        setNotice('error', '已停止并取消 ' + result.changed.length + ' 条勾选；另有 ' + result.failed.length + ' 条未能取消，请手动处理。');
      } else {
        setNotice('info', '已停止并清空 ' + result.changed.length + ' 条勾选，可以重新选择。');
      }
      renderUI();
    } catch (error) {
      if (token !== state.token || !state.nativeActive) return;
      state.busy = null;
      refreshSelectedCount();
      setNotice('error', '停止时未能清空勾选，请刷新页面后手动检查。');
      console.error('[B站历史记录批量框选]', error);
      renderUI();
    }
  }

  function setHover(card) {
    if (state.hover === card) return false;
    state.hover = card;
    recomputeRangeMarks();
    renderUI();
    return true;
  }

  function updateRangeHoverAt(x, y) {
    if (!state.nativeActive || state.mode !== 'range' || state.busy || state.gesture || !state.pendingStart || state.applied) return false;
    let card = null;
    if (typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight) {
      const under = document.elementFromPoint(x, y);
      const candidate = under instanceof Element ? under.closest('.history-card') : null;
      if (isValidCard(candidate)) card = candidate;
    }
    if (card === state.pendingStart) {
      return setHover(card);
    }
    return setHover(card);
  }

  function onViewportChange(event) {
    if (event && event.type === 'resize' && state.nativeActive && !state.collapsed && !state.panelDrag) {
      syncPanelPosition();
    }
    if (viewportQueued) return;
    viewportQueued = true;
    requestAnimationFrame(() => {
      viewportQueued = false;
      if (!state.nativeActive || state.mode !== 'range' || !state.pendingStart || state.applied || state.busy || state.gesture) return;
      if (state.lastPointer) updateRangeHoverAt(state.lastPointer.x, state.lastPointer.y);
    });
  }

  function isOurUI(target) {
    return target instanceof Node && root.contains(target);
  }

  function targetInsideHistory(target) {
    return target instanceof Element && !!target.closest('.history-list');
  }

  function isNativeInteractive(target) {
    return target instanceof Element && !!target.closest(
      'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
    );
  }

  // 矩形模式不只接管卡片网格：整页空白背景都可以作为起点。原生按钮、链接
  // 仍属于页面，不能因扩大选框命中区而被挡住；列表内部的卡片及其子元素则
  // 保持整体接管，避免卡片内的点击区域漏到原生页面。
  function isRectTakeoverTarget(target) {
    if (!(target instanceof Element) || isOurUI(target)) return false;
    return targetInsideHistory(target) || !isNativeInteractive(target);
  }

  function isTakeoverTarget(target) {
    if (!state.nativeActive || state.mode === 'idle' || !(target instanceof Element) || isOurUI(target)) return false;
    if (state.mode === 'rect') return isRectTakeoverTarget(target);
    return state.mode === 'range' && targetInsideHistory(target);
  }

  function cardFromTarget(target) {
    if (!(target instanceof Element)) return null;
    const card = target.closest('.history-card');
    return isValidCard(card) ? card : null;
  }

  function stopEvent(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function armClickSuppression(event) {
    state.suppressClick = true;
    state.suppressPointerId = event.pointerId;
  }

  function clearSuppressionSoon(delay) {
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => {
      state.suppressClick = false;
      state.suppressPointerId = null;
    }, delay || 0);
  }

  function capturePointer(target, pointerId) {
    if (!(target instanceof Element) || typeof target.setPointerCapture !== 'function') return null;
    try {
      target.setPointerCapture(pointerId);
      return target;
    } catch (_) {
      return null;
    }
  }

  function releaseCapture(gesture) {
    if (!gesture || !gesture.capturedEl) return;
    try {
      if (gesture.capturedEl.hasPointerCapture && gesture.capturedEl.hasPointerCapture(gesture.pointerId)) {
        gesture.capturedEl.releasePointerCapture(gesture.pointerId);
      }
    } catch (_) {
      // The element may already be detached.
    }
  }

  function onPointerDown(event) {
    if (!state.nativeActive || state.mode === 'idle' || event.pointerType !== 'mouse' || event.button !== 0) return;
    if (!isTakeoverTarget(event.target)) return;

    if (state.gesture || state.busy) {
      stopEvent(event);
      return;
    }

    const card = cardFromTarget(event.target);
    if (state.mode === 'range' && !card) return;

    const scroll = getScrollPosition();
    const gesture = {
      mode: state.mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startDocX: event.clientX + scroll.x,
      startDocY: event.clientY + scroll.y,
      lastX: event.clientX,
      lastY: event.clientY,
      initialCard: card,
      isDrag: false,
      candidates: new Set(),
      rafId: 0,
      capturedEl: null,
    };
    state.gesture = gesture;
    state.notice = null;
    state.lastPointer = { x: event.clientX, y: event.clientY };
    armClickSuppression(event);
    gesture.capturedEl = capturePointer(event.target, event.pointerId);
    stopEvent(event);
    renderUI();
  }

  function onPointerMove(event) {
    if (state.panelDrag) {
      if (event.pointerId !== state.panelDrag.pointerId) return;
      stopEvent(event);
      updatePanelDrag(event);
      return;
    }
    // Esc can detach pointer capture before the physical button is released.
    // If that release happened outside the window, the first buttons=0 move
    // back inside is a safe point to drop the stale click guard.
    if (state.suppressClick && event.pointerId === state.suppressPointerId && !state.gesture && event.buttons === 0) {
      clearSuppressionSoon(0);
    }
    const gesture = state.gesture;
    if (gesture && event.pointerId === gesture.pointerId) {
      stopEvent(event);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      state.lastPointer = { x: event.clientX, y: event.clientY };

      if (gesture.mode === 'rect') {
        if (!gesture.isDrag) {
          if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) >= CONFIG.dragThreshold) {
            beginRectDrag(gesture);
          }
        } else {
          drawMarquee(gesture);
          collectRectCandidates(gesture);
        }
      }
      return;
    }

    if (event.pointerType !== 'mouse' || !state.nativeActive || state.mode !== 'range' || state.busy || !state.pendingStart || state.applied) return;
    state.lastPointer = { x: event.clientX, y: event.clientY };
    updateRangeHoverAt(event.clientX, event.clientY);
  }

  function beginRectDrag(gesture) {
    gesture.isDrag = true;
    gesture.candidates = new Set();
    gesture.lastTs = 0;
    state.notice = null;
    state.previewSummary = null;
    drawMarquee(gesture);
    collectRectCandidates(gesture);
    renderUI();
    gesture.rafId = requestAnimationFrame(tickRectDrag);
  }

  function getScrollPosition() {
    const scroller = document.scrollingElement || document.documentElement;
    return {
      x: Number.isFinite(window.scrollX) ? window.scrollX : (scroller ? scroller.scrollLeft : 0),
      y: Number.isFinite(window.scrollY) ? window.scrollY : (scroller ? scroller.scrollTop : 0),
    };
  }

  // The drag origin and moving corner are both kept in document coordinates.
  // Scrolling moves the marquee with the content instead of pinning its start
  // edge to the viewport while auto-scroll is running.
  function normalizedRect(gesture) {
    const scroll = getScrollPosition();
    const currentX = gesture.lastX + scroll.x;
    const currentY = gesture.lastY + scroll.y;
    return {
      left: Math.min(gesture.startDocX, currentX),
      right: Math.max(gesture.startDocX, currentX),
      top: Math.min(gesture.startDocY, currentY),
      bottom: Math.max(gesture.startDocY, currentY),
    };
  }

  function drawMarquee(gesture) {
    const rect = normalizedRect(gesture);
    const scroll = getScrollPosition();
    const width = Math.max(1, rect.right - rect.left);
    const height = Math.max(1, rect.bottom - rect.top);
    refs.marquee.style.display = 'block';
    refs.marquee.style.left = (rect.left - scroll.x) + 'px';
    refs.marquee.style.top = (rect.top - scroll.y) + 'px';
    refs.marquee.style.width = width + 'px';
    refs.marquee.style.height = height + 'px';
  }

  function hideMarquee() {
    if (refs) refs.marquee.style.display = 'none';
  }

  function collectRectCandidates(gesture) {
    const rect = normalizedRect(gesture);
    const scroll = getScrollPosition();
    const next = new Set();
    for (const card of getAllCards()) {
      const box = card.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) continue;
      const docLeft = box.left + scroll.x;
      const docRight = box.right + scroll.x;
      const docTop = box.top + scroll.y;
      const docBottom = box.bottom + scroll.y;
      if (rect.right > docLeft && rect.left < docRight && rect.bottom > docTop && rect.top < docBottom) {
        next.add(card);
      }
    }
    let changed = next.size !== gesture.candidates.size;
    if (!changed) {
      for (const card of next) {
        if (!gesture.candidates.has(card)) {
          changed = true;
          break;
        }
      }
    }
    gesture.candidates = next;
    if (changed) {
      const cards = Array.from(next);
      applyPreview(cards);
      state.previewSummary = cards.length ? summarizeCards(cards) : null;
      renderUI();
    }
  }

  function tickRectDrag(timestamp) {
    const gesture = state.gesture;
    if (!gesture || gesture.mode !== 'rect' || !gesture.isDrag || state.mode !== 'rect' || !state.nativeActive) return;
    const dt = gesture.lastTs ? Math.min(50, Math.max(0, timestamp - gesture.lastTs)) : 16;
    gesture.lastTs = timestamp;
    autoScrollForGesture(gesture, dt);
    drawMarquee(gesture);
    collectRectCandidates(gesture);
    gesture.rafId = requestAnimationFrame(tickRectDrag);
  }

  function autoScrollForGesture(gesture, dt) {
    const hot = CONFIG.hotZone;
    const height = window.innerHeight;
    let direction = 0;
    let depth = 0;
    if (gesture.lastY < hot) {
      direction = -1;
      depth = (hot - gesture.lastY) / hot;
    } else if (gesture.lastY > height - hot) {
      direction = 1;
      depth = (gesture.lastY - (height - hot)) / hot;
    }
    depth = Math.max(0, Math.min(1, depth));
    if (!direction || depth <= 0) return;
    const scroller = document.scrollingElement || document.documentElement;
    const speed = CONFIG.maxScrollSpeed * Math.pow(depth, 1.6);
    scroller.scrollTop += direction * speed * dt / 1000;
  }

  function onPointerUp(event) {
    if (state.panelDrag) {
      if (event.pointerId !== state.panelDrag.pointerId) return;
      stopEvent(event);
      finishPanelDrag(true);
      return;
    }
    // A gesture cancelled by Esc/blur may no longer own state.gesture, but its
    // trailing synthetic click must stay suppressed until this pointer is up.
    if (state.suppressClick && event.pointerId === state.suppressPointerId) {
      clearSuppressionSoon(0);
    }
    const gesture = state.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    stopEvent(event);
    const moved = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);

    if (gesture.mode === 'range') {
      state.gesture = null;
      releaseCapture(gesture);
      clearSuppressionSoon(0);
      if (gesture.initialCard && moved <= CONFIG.dragThreshold) {
        handleRangeClick(gesture.initialCard);
      }
      return;
    }

    if (gesture.isDrag) {
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      if (gesture.rafId) cancelAnimationFrame(gesture.rafId);
      gesture.rafId = 0;
      collectRectCandidates(gesture);
      hideMarquee();
      state.gesture = null;
      releaseCapture(gesture);
      clearSuppressionSoon(0);
      const cards = Array.from(gesture.candidates).filter(isValidCard);
      if (cards.length) {
        void applyRectSelection(cards);
      } else {
        clearAllMarks();
        state.previewSummary = null;
        renderUI();
      }
      return;
    }

    const card = gesture.initialCard;
    state.gesture = null;
    releaseCapture(gesture);
    clearSuppressionSoon(0);
    if (card && isValidCard(card)) {
      void applyRectSelection([card]);
    } else {
      state.previewSummary = null;
      clearAllMarks();
      renderUI();
    }
  }

  function onPointerCancel(event) {
    if (state.panelDrag) {
      if (event.pointerId !== state.panelDrag.pointerId) return;
      finishPanelDrag(true);
      return;
    }
    if (state.suppressClick && event.pointerId === state.suppressPointerId) {
      clearSuppressionSoon(0);
    }
    if (!state.gesture || event.pointerId !== state.gesture.pointerId) return;
    stopEvent(event);
    cancelGesture(true);
    renderUI();
  }

  function onLostPointerCapture(event) {
    if (state.panelDrag && state.panelDrag.pointerId === event.pointerId && state.panelDrag.capturedEl === event.target) {
      finishPanelDrag(true);
      return;
    }
    const gesture = state.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.capturedEl !== event.target) return;
    cancelGesture(true);
    renderUI();
  }

  function cancelGesture(scheduleClickClear) {
    const gesture = state.gesture;
    if (!gesture) return;
    if (gesture.rafId) cancelAnimationFrame(gesture.rafId);
    gesture.rafId = 0;
    state.gesture = null;
    releaseCapture(gesture);
    if (gesture.mode === 'rect') {
      applyPreview([]);
      state.previewSummary = null;
    }
    hideMarquee();
    if (scheduleClickClear) clearSuppressionSoon(0);
  }

  function onClickCapture(event) {
    if (!event.isTrusted || isOurUI(event.target)) return;
    if (state.suppressClick || isTakeoverTarget(event.target)) stopEvent(event);
  }

  function onMouseDownCapture(event) {
    if (!event.isTrusted || isOurUI(event.target)) return;
    if (state.suppressClick || isTakeoverTarget(event.target)) stopEvent(event);
  }

  function onDragStartCapture(event) {
    if (!event.isTrusted || isOurUI(event.target)) return;
    if (state.suppressClick || isTakeoverTarget(event.target)) stopEvent(event);
  }

  function onSelectStartCapture(event) {
    if (!event.isTrusted || isOurUI(event.target)) return;
    if (state.suppressClick || isTakeoverTarget(event.target)) stopEvent(event);
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape' || !state.nativeActive) return;
    if (state.panelDrag) finishPanelDrag(true);
    if (state.busy) {
      // 勾选事务必须作为一个整体落定；停止/Esc 不能在 Vue 尚未更新 DOM 时
      // 再插入第二组勾选点击。事务结束（通常很短）后即可再次按 Esc 清空。
      stopEvent(event);
      return;
    }
    if (state.mode === 'idle' && !state.gesture) return;
    stopEvent(event);
    void stopAndClearSelections();
  }

  function onWindowBlur() {
    state.lastPointer = null;
    if (state.panelDrag) finishPanelDrag(true);
    if (state.gesture) {
      cancelGesture(true);
      state.hover = null;
      if (state.mode === 'range') recomputeRangeMarks();
      renderUI();
      return;
    }
    if (state.nativeActive && state.mode === 'range' && state.pendingStart && !state.applied && !state.busy) {
      setHover(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Native checkbox transactions
  // ---------------------------------------------------------------------------

  function waitFor(predicate, timeout) {
    return new Promise((resolve) => {
      const started = performance.now();
      const check = () => {
        let ok = false;
        try {
          ok = predicate();
        } catch (_) {
          ok = false;
        }
        if (ok) {
          resolve(true);
          return;
        }
        if (performance.now() - started >= timeout) {
          resolve(false);
          return;
        }
        setTimeout(check, CONFIG.settleInterval);
      };
      check();
    });
  }

  /**
   * Click only the native checkbox overlays of distinct cards. The page updates
   * asynchronously; wait for the real checked class before confirming each flip.
   */
  async function toggleCards(cards) {
    const unique = [];
    const seen = new Set();
    for (const card of cards) {
      if (!seen.has(card) && isValidCard(card)) {
        seen.add(card);
        unique.push(card);
      }
    }
    if (!unique.length) return { changed: [], failed: [] };

    const before = unique.map((card) => isCardChecked(card));
    const clickThese = (list) => {
      for (const card of list) {
        const mask = getMask(card);
        if (mask) mask.click();
      }
    };
    const allFlipped = () => unique.every((card, index) => isValidCard(card) && isCardChecked(card) !== before[index]);

    clickThese(unique);
    let settled = await waitFor(allFlipped, CONFIG.settleTimeout);
    if (!settled) {
      // Vue handlers capture their prop value at render time. Only retry cards
      // that are still unchanged, never one that already flipped.
      const unchanged = unique.filter((card, index) => isValidCard(card) && isCardChecked(card) === before[index]);
      if (unchanged.length) {
        clickThese(unchanged);
        settled = await waitFor(allFlipped, CONFIG.settleTimeout);
      }
    }

    const changed = [];
    const failed = [];
    unique.forEach((card, index) => {
      if (!isValidCard(card) || isCardChecked(card) === before[index]) {
        failed.push(card);
      } else {
        changed.push({ card, before: before[index], after: isCardChecked(card) });
      }
    });
    return { changed, failed };
  }

  function summarizeChanged(changed) {
    let turnedOn = 0;
    let turnedOff = 0;
    for (const item of changed) {
      if (item.after) turnedOn += 1;
      else turnedOff += 1;
    }
    return { turnedOn, turnedOff };
  }

  function refreshSelectedCount() {
    state.selectedCount = countCheckedCards();
  }

  async function applyRectSelection(cards) {
    const eligible = cards.filter(isValidCard);
    if (!eligible.length) {
      clearAllMarks();
      state.previewSummary = null;
      renderUI();
      return;
    }
    const token = ++state.token;
    state.busy = 'toggle';
    state.notice = null;
    renderUI();
    try {
      const result = await toggleCards(eligible);
      if (token !== state.token || !state.nativeActive || state.mode !== 'rect') return;
      state.busy = null;
      clearAllMarks();
      state.previewSummary = null;
      state.hover = null;
      refreshSelectedCount();
      const sums = summarizeChanged(result.changed);
      if (result.failed.length) {
        setNotice('error', '已切换 ' + result.changed.length + ' 条，另有 ' + result.failed.length + ' 条未能切换，请重试。');
      } else {
        setNotice('info', '已切换 ' + result.changed.length + ' 条：勾选 ' + sums.turnedOn + ' 条、取消 ' + sums.turnedOff + ' 条。');
      }
      renderUI();
    } catch (error) {
      if (token !== state.token) return;
      state.busy = null;
      clearAllMarks();
      state.previewSummary = null;
      refreshSelectedCount();
      setNotice('error', '切换时发生脚本错误，请刷新页面后重试。');
      console.error('[B站历史记录批量框选]', error);
      renderUI();
    }
  }

  async function commitRange(start, end) {
    const cards = getRangeCards(start, end);
    if (!cards.length) {
      state.pendingStart = null;
      state.hover = null;
      state.previewSummary = null;
      setNotice('error', '未找到可切换的卡片，请重新选择起点。');
      applyRangeMarks();
      renderUI();
      return;
    }

    const token = ++state.token;
    state.busy = 'toggle';
    state.notice = null;
    renderUI();

    try {
      const result = await toggleCards(cards);
      if (token !== state.token || !state.nativeActive || state.mode !== 'range') return;

      if (result.failed.length) {
        // Do not leave a half-applied range behind. Restore whatever did flip.
        if (result.changed.length) await toggleCards(result.changed.map((item) => item.card));
        if (token !== state.token || !state.nativeActive || state.mode !== 'range') return;
        state.busy = null;
        state.applied = null;
        refreshSelectedCount();
        setNotice('error', '有 ' + result.failed.length + ' 条未能切换，本次范围已还原，请重试。');
        recomputeRangeMarks();
        renderUI();
        return;
      }

      state.busy = null;
      state.applied = { start, end, changed: result.changed };
      state.pendingStart = null;
      state.hover = null;
      state.previewSummary = null;
      state.notice = null;
      refreshSelectedCount();
      recomputeRangeMarks();
      renderUI();
    } catch (error) {
      if (token !== state.token) return;
      state.busy = null;
      state.applied = null;
      refreshSelectedCount();
      setNotice('error', '切换时发生脚本错误，请刷新页面后检查勾选状态。');
      console.error('[B站历史记录批量框选]', error);
      applyRangeMarks();
      renderUI();
    }
  }

  async function undoAppliedFromHandle(clickedCard) {
    const old = state.applied;
    if (!old || state.busy) return;

    if (!validateApplied(old)) {
      state.applied = null;
      state.pendingStart = null;
      state.hover = null;
      state.previewSummary = null;
      refreshSelectedCount();
      setNotice('error', '上一段的勾选状态已被其他操作修改，为安全起见没有撤回，并已清除手柄。');
      applyRangeMarks();
      renderUI();
      return;
    }

    const removingStart = clickedCard === old.start;
    const keep = removingStart ? old.end : old.start;
    const keepLabel = removingStart ? '原终点' : '原起点';
    const token = ++state.token;
    state.busy = 'undo';
    state.notice = null;
    renderUI();

    try {
      const result = await toggleCards(old.changed.map((item) => item.card));
      if (token !== state.token || !state.nativeActive || state.mode !== 'range') return;

      state.busy = null;
      state.applied = null;
      refreshSelectedCount();

      if (result.failed.length) {
        state.pendingStart = null;
        state.hover = null;
        state.previewSummary = null;
        setNotice('error', '撤回上一段时有 ' + result.failed.length + ' 条未能还原，已清除手柄，请检查页面中的勾选状态。');
        applyRangeMarks();
        renderUI();
        return;
      }

      state.pendingStart = keep;
      state.hover = null;
      state.previewSummary = null;
      setNotice('info', '已撤回上一段；' + keepLabel + '保留为新起点，请选择新终点。');
      recomputeRangeMarks();
      if (state.lastPointer) updateRangeHoverAt(state.lastPointer.x, state.lastPointer.y);
      renderUI();
    } catch (error) {
      if (token !== state.token) return;
      state.busy = null;
      state.applied = null;
      state.pendingStart = null;
      state.hover = null;
      refreshSelectedCount();
      setNotice('error', '撤回时发生脚本错误，请刷新页面后检查勾选状态。');
      console.error('[B站历史记录批量框选]', error);
      applyRangeMarks();
      renderUI();
    }
  }

  function handleRangeClick(card) {
    if (!state.nativeActive || state.mode !== 'range' || state.busy || !isValidCard(card)) return;
    state.notice = null;

    if (state.applied) {
      if (card === state.applied.start || card === state.applied.end) {
        void undoAppliedFromHandle(card);
        return;
      }
      state.applied = null;
      state.pendingStart = card;
      state.hover = null;
      state.previewSummary = null;
      recomputeRangeMarks();
      if (state.lastPointer) updateRangeHoverAt(state.lastPointer.x, state.lastPointer.y);
      renderUI();
      return;
    }

    if (state.pendingStart) {
      if (card === state.pendingStart) {
        state.pendingStart = null;
        state.hover = null;
        state.previewSummary = null;
        clearAllMarks();
        renderUI();
        return;
      }
      void commitRange(state.pendingStart, card);
      return;
    }

    state.pendingStart = card;
    state.hover = null;
    state.previewSummary = null;
    recomputeRangeMarks();
    if (state.lastPointer) updateRangeHoverAt(state.lastPointer.x, state.lastPointer.y);
    renderUI();
  }
})();
