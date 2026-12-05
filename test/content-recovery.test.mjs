// WebMCP Translator Kit — Content Engine Recovery, DOM Walker & Floating Widget Regression Tests

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const contentJsPath = path.resolve(__dirname, '../extension/src/content.js');

function createHarness(options = {}) {
  const contentSrc = fs.readFileSync(contentJsPath, 'utf8');
  const saved = {};
  const globals = [
    'window', 'document', 'location', 'chrome', 'NodeFilter',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setInterval', 'clearInterval',
    'IntersectionObserver', 'MutationObserver', 'getComputedStyle'
  ];
  for (const k of globals) {
    if (k in globalThis) saved[k] = globalThis[k];
  }

  const elementsById = new Map();
  const listenersById = new Map();
  const docListeners = [];
  const winListeners = [];
  const runtimeListeners = [];
  const sentMessages = [];
  let mutationCallback = null;

  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add(...cls) { for (const c of cls) set.add(c); },
      remove(...cls) { for (const c of cls) set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); },
      values: () => Array.from(set)
    };
  }

  function makeEl(tagName = 'DIV', opts = {}) {
    const attrs = new Map();
    const listeners = {};
    const styleObj = {
      display: '',
      left: '',
      top: '',
      right: '',
      bottom: '',
      maxHeight: '',
      marginLeft: '',
      marginRight: '',
      props: {},
      setProperty(k, v) { this.props[k] = v; },
      getPropertyValue(k) { return this.props[k] || ''; }
    };
    const el = {
      nodeType: 1,
      tagName: String(tagName),
      id: opts.id || '',
      style: styleObj,
      dataset: {},
      isConnected: true,
      isContentEditable: false,
      translate: opts.translate !== undefined ? opts.translate : true,
      parentElement: opts.parentElement || null,
      children: [],
      offsetWidth: opts.offsetWidth || 52,
      offsetHeight: opts.offsetHeight || 52,
      textContent: '',
      innerHTML: '',
      value: opts.value || '',
      checked: Boolean(opts.checked),
      disabled: false,
      title: '',
      src: '',
      classList: makeClassList(opts.classes || []),
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      addEventListener(ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
        if (el.id) {
          if (!listenersById.has(el.id)) listenersById.set(el.id, {});
          if (!listenersById.get(el.id)[ev]) listenersById.get(el.id)[ev] = [];
          listenersById.get(el.id)[ev].push(fn);
        }
      },
      removeEventListener() {},
      dispatch(ev, eventObj = {}) {
        for (const fn of (listeners[ev] || [])) fn(eventObj);
      },
      appendChild(child) {
        this.children.push(child);
        if (child && typeof child === 'object') child.parentElement = this;
        return child;
      },
      querySelector(sel) {
        if (sel.startsWith('#')) {
          const id = sel.slice(1);
          if (!elementsById.has(id)) {
            const sub = makeEl(id === 'wmt-model-select' ? 'SELECT' : 'DIV', { id });
            elementsById.set(id, sub);
          }
          return elementsById.get(id);
        }
        return makeEl('SPAN');
      },
      querySelectorAll(sel) {
        if (sel === 'input[name="wmt-mode"]') {
          const rScroll = elementsById.get('radio-scroll') || makeEl('INPUT', { id: 'radio-scroll', value: 'scroll-follow', checked: true });
          const rFull = elementsById.get('radio-full') || makeEl('INPUT', { id: 'radio-full', value: 'full', checked: false });
          elementsById.set('radio-scroll', rScroll);
          elementsById.set('radio-full', rFull);
          return [rScroll, rFull];
        }
        return [];
      },
      attachShadow() {
        const shadow = makeEl('SHADOW');
        shadow.activeElement = null;
        return shadow;
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      closest() { return null; },
      matches() { return false; },
      getBoundingClientRect: () => opts.rect || { left: 100, top: 100, right: 152, bottom: 152, width: 52, height: 52 },
      focus() { el._focused = true; },
      click() { el.dispatch('click', { stopPropagation() {}, preventDefault() {} }); }
    };
    if (el.id) elementsById.set(el.id, el);
    return el;
  }

  const pEl = makeEl('P', { rect: { left: 0, top: 50, right: 500, bottom: 100, width: 500, height: 50 } });
  const textNodes = options.textNodes || Array.from({ length: options.nodeCount || 12 }, (_, i) => ({
    nodeType: 3,
    nodeValue: `Sample source paragraph ${i}`,
    parentElement: pEl,
    isConnected: true
  }));

  let batchHandler = options.batchHandler || ((msg, cb) => {
    cb({
      results: (msg.payload?.items || []).map((it) => ({
        id: it.id,
        revision: it.revision,
        text: `[vi] ${it.text}`
      }))
    });
  });

  let widgetStateResp = options.widgetState || {
    effective: 'on',
    dataConsentAccepted: true,
    permission: true,
    hasKey: true,
    autoStart: false,
    mode: 'full',
    sourceLanguage: 'ja',
    targetLanguage: 'en',
    model: 'opencode-go/hy4-flash',
    availableModels: ['opencode-go/hy4-flash', 'ag/gemini-4-hydrogen-low'],
    widgetVisible: true,
    fabSize: 1.85,
    fabMascot: 'default'
  };

  let hostEl = null;

  globalThis.chrome = {
    runtime: {
      lastError: null,
      getURL: (p) => `chrome-extension://fake-id/${p}`,
      onMessage: { addListener: (fn) => runtimeListeners.push(fn) },
      sendMessage: (msg, cb) => {
        sentMessages.push(msg);
        if (msg?.action === 'WIDGET_GET_STATE') {
          if (typeof cb === 'function') cb({ ...widgetStateResp });
        } else if (msg?.action === 'WIDGET_SET_MODE') {
          if (typeof cb === 'function') cb({ ok: true, mode: msg.mode, ...(msg.model ? { model: msg.model } : {}) });
        } else if (msg?.action === 'WIDGET_SET_ENABLED') {
          if (typeof cb === 'function') cb({ ...widgetStateResp, effective: msg.enabled ? 'on' : 'off' });
        } else if (msg?.action === 'TRANSLATE_BATCH') {
          batchHandler(msg, cb);
        } else if (typeof cb === 'function') {
          cb({ ok: true });
        }
        return Promise.resolve({ ok: true });
      }
    },
    storage: {
      onChanged: { addListener() {} }
    }
  };

  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(ev, fn) { winListeners.push({ ev, fn }); },
    removeEventListener() {},
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', overflowY: 'visible', getPropertyValue: () => '1' }),
    scrollTo() {}
  };
  win.top = win;
  globalThis.window = win;
  globalThis.getComputedStyle = win.getComputedStyle;
  globalThis.document = {
    documentElement: makeEl('HTML'),
    body: makeEl('BODY'),
    getElementById: (id) => (id === '__wmt-widget-host' ? hostEl : elementsById.get(id) || null),
    createElement: (tag) => {
      const el = makeEl(tag);
      const origAppend = globalThis.document.documentElement.appendChild;
      if (!hostEl && tag === 'div') {
        const prevSetAttr = el.setAttribute.bind(el);
        el.setAttribute = (k, v) => {
          prevSetAttr(k, v);
          if (el.id === '__wmt-widget-host') hostEl = el;
        };
      }
      void origAppend;
      return el;
    },
    createTreeWalker: (root) => {
      let idx = 0;
      const nodes = root && Array.isArray(root._textNodes) ? root._textNodes : textNodes;
      return { nextNode: () => (idx < nodes.length ? nodes[idx++] : null) };
    },
    querySelectorAll: (sel) => (sel.includes('blockquote') ? [pEl] : []),
    addEventListener(ev, fn) { docListeners.push({ ev, fn }); },
    removeEventListener() {}
  };
  globalThis.location = { protocol: 'https:', href: 'https://example.com/' };
  globalThis.NodeFilter = { SHOW_TEXT: 4 };
  globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  globalThis.IntersectionObserver = class {
    observe() {} unobserve() {} disconnect() {}
  };
  globalThis.MutationObserver = class {
    constructor(cb) { mutationCallback = cb; }
    observe() {}
    disconnect() {}
  };

  vm.runInThisContext(contentSrc, { filename: 'content.js' });

  return {
    dom: win.__translatorDom,
    elementsById,
    sentMessages,
    runtimeListeners,
    docListeners,
    winListeners,
    textNodes,
    getHost: () => hostEl,
    setBatchHandler: (fn) => { batchHandler = fn; },
    triggerMutation: (mutations) => { if (mutationCallback) mutationCallback(mutations); },
    cleanup() {
      try { win.__translatorDom?.stopScrollFollowSession?.(false); } catch {}
      for (const k of globals) {
        if (k in saved) globalThis[k] = saved[k];
        else delete globalThis[k];
      }
    }
  };
}

test('P0-1: CAP_EXCEEDED (capType=responseBytes) bypasses same-size retry and recovers via binary split without leaking parent error', async () => {
  const seenSizes = [];
  const h = createHarness({
    nodeCount: 6,
    batchHandler: (msg, cb) => {
      const items = msg.payload?.items || [];
      seenSizes.push(items.length);
      if (items.length > 3) {
        cb({
          error: {
            code: 'CAP_EXCEEDED',
            message: 'Response body exceeded limit of 65536 bytes',
            retryable: false,
            details: { capType: 'responseBytes', maxResponseBytes: 65536 }
          }
        });
        return;
      }
      cb({
        results: items.map((it) => ({ id: it.id, revision: it.revision, text: `[vi] ${it.text}` }))
      });
    }
  });

  try {
    const collected = h.dom.collect();
    assert.equal(collected.length, 6);
    const res = await h.dom.translateChunkWithRecovery(collected, { model: 'opencode-go/hy4-flash', fallbackConsumed: true }, 0, h.dom.getEpoch());
    assert.deepEqual(seenSizes, [6, 3, 3], 'must split immediately (6 -> 3 + 3) without retrying size 6');
    assert.equal(res.applied, 6, 'all 6 items must be applied after split');
    assert.equal(res.failed, 0, 'no items failed after successful split');
    assert.equal(res.error, undefined, 'recovered split must not leak parent CAP_EXCEEDED error');
  } finally {
    h.cleanup();
  }
});

test('P0-1b: CAP_EXCEEDED without capType=responseBytes remains non-retryable fatal', async () => {
  let calls = 0;
  const h = createHarness({
    nodeCount: 6,
    batchHandler: (msg, cb) => {
      calls++;
      cb({
        error: {
          code: 'CAP_EXCEEDED',
          message: 'Batch item count exceeds limit',
          retryable: false,
          details: { capType: 'items' }
        }
      });
    }
  });

  try {
    const collected = h.dom.collect();
    const res = await h.dom.translateChunkWithRecovery(collected, { model: 'opencode-go/hy4-flash' }, 0, h.dom.getEpoch());
    assert.equal(calls, 1, 'non-responseBytes CAP_EXCEEDED must not retry or split');
    assert.equal(res.fatal, true);
    assert.equal(res.failed, 6);
  } finally {
    h.cleanup();
  }
});

test('P0-2: Full-page executeTranslation skips RECORD_ERROR_LOG for ABORTED and stale aborted run cannot clobber newer run status', async () => {
  let resolveFirst = null;
  let callNum = 0;
  const h = createHarness({
    nodeCount: 4,
    batchHandler: (msg, cb) => {
      callNum++;
      if (callNum === 1) {
        resolveFirst = () => cb({ error: { code: 'ABORTED', message: 'Operation aborted by caller', retryable: false } });
      } else {
        cb({ results: (msg.payload?.items || []).map((it) => ({ id: it.id, revision: it.revision, text: `[vi] ${it.text}` })) });
      }
    }
  });

  try {
    const run1 = h.dom.executeTranslation({ model: 'opencode-go/hy4-flash' });
    // Start a second forced run while run1 is in flight (bumps epoch)
    const run2 = await h.dom.executeTranslation({ model: 'opencode-go/hy4-flash', force: true });
    assert.equal(run2.ok, true);
    assert.equal(run2.applied, 4);

    // Now resolve run1 with ABORTED — stale run must return cancelled and NOT overwrite run2 status
    resolveFirst();
    const res1 = await run1;
    assert.equal(res1.cancelled, true);
    assert.equal(h.dom.getStatus().state, 'done', 'stale aborted run must not overwrite newer done status');

    const abortedLogs = h.sentMessages.filter((m) => m?.action === 'RECORD_ERROR_LOG' && m?.error?.code === 'ABORTED');
    assert.equal(abortedLogs.length, 0, 'ABORTED must never fire RECORD_ERROR_LOG');
  } finally {
    h.cleanup();
  }
});

test('P0-1c: Full-page chunking caps multi-item batches at 11000 code points (below 12000 rate limit)', async () => {
  const bigStr = 'a'.repeat(4000); // 4000 bytes & 4000 code points each
  const pEl = { nodeType: 1, tagName: 'P', isConnected: true, hasAttribute: () => false, isContentEditable: false, translate: true, parentElement: null };
  const bigNodes = Array.from({ length: 5 }, (_, i) => ({
    nodeType: 3,
    nodeValue: `${i}_${bigStr}`,
    parentElement: pEl,
    isConnected: true
  }));

  const batchCodePointTotals = [];
  const h = createHarness({
    textNodes: bigNodes,
    batchHandler: (msg, cb) => {
      const items = msg.payload?.items || [];
      const totalCp = items.reduce((sum, it) => sum + Array.from(it.text).length, 0);
      batchCodePointTotals.push(totalCp);
      cb({ results: items.map((it) => ({ id: it.id, revision: it.revision, text: `[vi] ${it.text}` })) });
    }
  });

  try {
    const res = await h.dom.executeTranslation({ model: 'opencode-go/hy4-flash' });
    assert.equal(res.ok, true);
    assert.equal(res.applied, 5);
    assert.ok(batchCodePointTotals.length >= 3, '5 x 4002cp items must split into >=3 batches (max 2 items = 8004cp <= 11000cp)');
    for (const total of batchCodePointTotals) {
      assert.ok(total <= 11000, `batch code points ${total} must stay <= 11000`);
    }
  } finally {
    h.cleanup();
  }
});

test('P0-3 & Widget UI: mode switch passes widgetState, model switch restarts scrollSession, TDZ fixed, fabSize<=2.0, error display & Escape/outside-click', async () => {
  const h = createHarness({ nodeCount: 2 });
  try {
    const fab = h.elementsById.get('wmt-fab');
    const panel = h.elementsById.get('wmt-panel');
    const progress = h.elementsById.get('wmt-progress');
    const radioScroll = h.elementsById.get('radio-scroll');
    const modelSelect = h.elementsById.get('wmt-model-select');
    const host = h.getHost();

    // 1. TDZ fixed: #wmt-fab starts cleanly with state-idle
    assert.equal(fab.classList.contains('state-idle'), true, 'initial idle class must apply without TDZ ReferenceError');

    // 2. fabSize allows up to 2.0 (1.85 preserved, not clamped to 1.5)
    assert.equal(host.getAttribute('data-fabsize'), '1.85', 'fabSize must allow values up to 2.0');
    assert.equal(host.style.props['--wmt-fab-scale'], '1.85');

    // 3. Switching mode radio to scroll-follow passes widgetState (model + languages)
    radioScroll.checked = true;
    radioScroll.dispatch('change');
    const scrollBatch = h.sentMessages.find((m) => m?.action === 'TRANSLATE_BATCH');
    assert.ok(scrollBatch, 'mode switch to scroll-follow must dispatch batch');
    assert.equal(scrollBatch.payload.model, 'opencode-go/hy4-flash', 'must preserve user model instead of reverting to default');
    assert.equal(scrollBatch.payload.sourceLanguage, 'ja', 'must preserve sourceLanguage');
    assert.equal(scrollBatch.payload.targetLanguage, 'en', 'must preserve targetLanguage');

    // 4. Changing model in widget restarts active scrollSession with new model
    modelSelect.value = 'ag/gemini-4-hydrogen-low';
    modelSelect.dispatch('change');
    const session = h.dom.getScrollSession();
    assert.equal(session.settings.model, 'ag/gemini-4-hydrogen-low', 'scrollSession must restart with newly selected model');

    // 5. Fatal error shows in #wmt-progress with is-error when panel opens, and does NOT trigger green state-done
    h.dom.stopScrollFollowSession(true);
    h.setBatchHandler((msg, cb) => {
      cb({ error: { code: 'HTTP_401', message: 'Invalid API key', retryable: false } });
    });
    h.dom.restore();
    await h.dom.executeTranslation({ model: 'opencode-go/hy4-flash' });
    assert.equal(fab.classList.contains('state-done'), false, 'fatal error must NOT trigger green state-done mascot');

    // Open panel via click -> error visible in #wmt-progress
    fab.click();
    assert.equal(panel.style.display, 'flex');
    assert.equal(fab.getAttribute('aria-expanded'), 'true');
    assert.equal(progress.style.display, 'block', 'widget progress must display terminal error');
    assert.equal(progress.classList.contains('is-error'), true);
    assert.ok(progress.textContent.includes('HTTP_401'));

    // Escape inside panel closes it and returns focus to fab
    panel.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(panel.style.display, 'none', 'Escape inside panel must close panel');
    assert.equal(fab.getAttribute('aria-expanded'), 'false');
    assert.equal(fab._focused, true, 'Escape inside panel must restore focus to fab');

    // Re-open and dismiss via outside pointerdown
    fab.click();
    assert.equal(panel.style.display, 'flex');
    const outsideListener = h.docListeners.find((l) => l.ev === 'pointerdown');
    assert.ok(outsideListener, 'document outside pointerdown listener must be registered');
    outsideListener.fn({ target: {}, composedPath: () => [{}] });
    assert.equal(panel.style.display, 'none', 'clicking outside widget must close open panel');
  } finally {
    h.cleanup();
  }
});

test('P1-5/6/9/10: Walker skips lowercase <svg><style> & translate=no; restore prunes DETACHED & SITE_MODIFIED; mixed SSE+cache totalApplied accurate', async () => {
  const svgStyle = { nodeType: 1, tagName: 'style', isConnected: true, hasAttribute: () => false, isContentEditable: false, translate: true, parentElement: null };
  const noTransP = { nodeType: 1, tagName: 'P', isConnected: true, hasAttribute: () => false, isContentEditable: false, translate: false, parentElement: null };
  const normalP = { nodeType: 1, tagName: 'P', isConnected: true, hasAttribute: () => false, isContentEditable: false, translate: true, parentElement: null };
  const nCss = { nodeType: 3, nodeValue: '.cls { fill: red; }', parentElement: svgStyle, isConnected: true };
  const nSkip = { nodeType: 3, nodeValue: 'Do not translate me', parentElement: noTransP, isConnected: true };
  const nKeep1 = { nodeType: 3, nodeValue: 'Hello one', parentElement: normalP, isConnected: true };
  const nKeep2 = { nodeType: 3, nodeValue: 'Hello two', parentElement: normalP, isConnected: true };

  const h = createHarness({ textNodes: [nCss, nSkip, nKeep1, nKeep2] });
  try {
    const collected = h.dom.collect();
    assert.equal(collected.length, 2, 'must skip lowercase <svg><style> and translate=no nodes');
    assert.deepEqual(collected.map((c) => c.text), ['Hello one', 'Hello two']);

    // Simulate mixed SSE (node 1 via TRANSLATE_PROGRESS) + batch final apply (node 2 via cache)
    const msgListener = h.runtimeListeners[h.runtimeListeners.length - 1];
    h.setBatchHandler((msg, cb) => {
      const items = msg.payload.items;
      msgListener({
        action: 'TRANSLATE_PROGRESS',
        epoch: msg.epoch,
        item: { id: items[0].id, revision: items[0].revision, text: '[vi] Hello one' }
      }, {}, () => {});
      cb({
        results: items.map((it) => ({ id: it.id, revision: it.revision, text: `[vi] ${it.text}` }))
      });
    });

    const runRes = await h.dom.executeTranslation({ model: 'opencode-go/hy4-flash' });
    assert.equal(runRes.applied, 2, 'mixed SSE + final batch must report total applied = 2 (no under/over-count)');

    // Detach node 1 and site-modify node 2, then restore -> restorableCount must prune to 0
    nKeep1.isConnected = false;
    nKeep2.nodeValue = 'Site overwrote text';
    const restoreRes = h.dom.restore();
    assert.equal(restoreRes.restored, 0);
    assert.equal(h.dom.getStatus().restorable, 0, 'restore() must prune DETACHED and SITE_MODIFIED from restoreKept');
  } finally {
    h.cleanup();
  }
});

test('P1-7: MutationObserver accepts added Text nodes (nodeType=3) without triggering full-DOM domSweepNeeded', () => {
  const h = createHarness({ nodeCount: 0 });
  try {
    h.dom.startScrollFollowSession({ model: 'opencode-go/hy4-flash' });
    const session = h.dom.getScrollSession();
    session.domSweepNeeded = false;
    session.readyBlocks.clear();

    const spaSpan = {
      nodeType: 1, tagName: 'SPAN', id: 'spa-live', isConnected: true,
      hasAttribute: () => false, closest: () => null, matches: () => false,
      getBoundingClientRect: () => ({ left: 0, top: 100, right: 200, bottom: 130, height: 30 })
    };
    const addedText = { nodeType: 3, nodeValue: 'Dynamic React text', parentElement: spaSpan, isConnected: true };

    h.triggerMutation([{ addedNodes: [addedText] }]);
    assert.equal(session.readyBlocks.has(spaSpan), true, 'added Text node must enqueue its parentElement in readyBlocks');
    assert.equal(session.domSweepNeeded, false, 'targeted mutation must NOT trigger full-DOM domSweepNeeded');
  } finally {
    h.cleanup();
  }
});

test('Widget styles CSS invariants: color-scheme, option styling, focus-visible, light contrast & reduced motion', () => {
  const contentSrc = fs.readFileSync(contentJsPath, 'utf8');
  assert.ok(contentSrc.includes('color-scheme: dark;'), 'Shadow DOM host must set color-scheme: dark');
  assert.ok(contentSrc.includes('color-scheme: light;'), 'Light theme host must set color-scheme: light');
  assert.ok(contentSrc.includes('.wmt-model-select option'), 'Model select options must have explicit theme colors');
  assert.ok(contentSrc.includes('@media (prefers-reduced-motion: reduce)'), 'Widget CSS must respect prefers-reduced-motion');
  assert.ok(contentSrc.includes('color: #047857;'), 'Light theme status tag must meet WCAG AA contrast');
  assert.ok(contentSrc.includes('color: #0284c7;'), 'Light theme progress must meet WCAG AA contrast');
  assert.ok(contentSrc.includes('color: #b91c1c;'), 'Light theme warning/error must meet WCAG AA contrast');
  assert.ok(!contentSrc.includes('.wmt-btn.has-mascot:focus-visible {\n        outline: none !important;'), 'Mascot FAB must not erase focus-visible ring');
  assert.ok(contentSrc.includes('id="wmt-warn-msg" class="wmt-warning" role="status" aria-live="polite"'), 'warn-msg must use consistent role=status + aria-live=polite');
});

test('Final-Review P1-1: impossible RATE_LIMITED fails fast (no sleep) and scroll marks failed once without re-enqueue or retryTimer', async () => {
  let calls = 0;
  const h = createHarness({
    nodeCount: 2,
    batchHandler: (msg, cb) => {
      calls++;
      cb({
        error: {
          code: 'RATE_LIMITED',
          message: 'Single batch exceeds tab rate limit ceiling',
          retryable: false,
          details: { scope: 'tab', retryAfterMs: 0, impossible: true }
        }
      });
    }
  });

  try {
    const collected = h.dom.collect();
    const t0 = Date.now();
    const res = await h.dom.translateChunkWithRecovery(collected, { model: 'opencode-go/hy4-flash' }, 0, h.dom.getEpoch());
    const elapsed = Date.now() - t0;
    assert.equal(calls, 1, 'impossible RATE_LIMITED must fail fast after 1 attempt with no backoff loop');
    assert.ok(elapsed < 500, `must not sleep on impossible RATE_LIMITED (took ${elapsed}ms)`);
    assert.equal(res.fatal, true);

    // Scroll-follow path: marks blockedIds/failedIds once, no overflow re-enqueue, no retryTimer
    calls = 0;
    h.dom.startScrollFollowSession({ model: 'opencode-go/hy4-flash' });
    await new Promise((r) => setTimeout(r, 40));
    const session = h.dom.getScrollSession();
    assert.equal(calls, 1, 'impossible RATE_LIMITED in scroll-follow must only send once');
    assert.equal(session.retryTimer, null, 'must not schedule retryTimer for impossible RATE_LIMITED');
    assert.equal(session.overflowQueue.length, 0, 'must not re-enqueue impossible chunk');
    assert.equal(session.failedIds.size, 2, 'must record impossible items in failedIds once');
    assert.equal(h.dom.getStatus().totalFailed, 2);

    // Externally modifying a failed node clears failedIds AND decrements totalFailed
    h.textNodes[0].nodeValue = 'Updated by SPA';
    h.dom.collect();
    assert.equal(session.failedIds.size, 1);
    assert.equal(h.dom.getStatus().totalFailed, 1, 'external SPA edit must decrement totalFailed');
  } finally {
    h.cleanup();
  }
});

test('Final-Review P1-2: retryable scroll RATE_LIMITED waits for retryTimer without immediate spin or phantom totalFailed', async () => {
  // Override setTimeout selectively for scrollSession.retryTimer so we verify no immediate spin
  let batchCalls = 0;
  let succeedNow = false;
  const h = createHarness({
    nodeCount: 2,
    batchHandler: (msg, cb) => {
      batchCalls++;
      if (!succeedNow) {
        cb({
          error: {
            code: 'RATE_LIMITED',
            message: 'Rate limit hit',
            retryable: true,
            details: { scope: 'tab', retryAfterMs: 60 }
          }
        });
        return;
      }
      cb({
        results: (msg.payload?.items || []).map((it) => ({
          id: it.id,
          revision: it.revision,
          text: `[vi] ${it.text}`
        }))
      });
    }
  });

  try {
    // Dispatch directly via dispatchScrollBatch with a pre-retried RATE_LIMITED result
    // Make engine return RATE_LIMITED quickly by overriding retryAfterMs small? Wait: engine clamps min delay to 1000ms for 3 retries.
    // Instead, stub translateChunkWithRecovery path via 4 RATE_LIMITED responses? 3x1000ms=3s — test with real engine using retryAfterMs=50 -> 3x1000ms is 3s;
    // better: intercept setTimeout >= 1000ms during engine loop while letting short scroll retryTimer (120ms) run normally!
    const origSetTimeout = globalThis.setTimeout;
    const scheduledRetryTimers = [];
    globalThis.setTimeout = (fn, ms, ...args) => {
      if (ms === 1000) {
        return origSetTimeout(fn, 1, ...args);
      }
      if (ms >= 100 && ms <= 250) {
        const entry = { fn, ms };
        scheduledRetryTimers.push(entry);
        return scheduledRetryTimers.length;
      }
      return origSetTimeout(fn, ms, ...args);
    };
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.clearTimeout = (id) => {
      try { origClearTimeout(id); } catch {}
    };

    try {
      h.dom.startScrollFollowSession({ model: 'opencode-go/hy4-flash' });
      await new Promise((r) => origSetTimeout(r, 40));

      // Engine did 1 initial + 3 retries = 4 calls, then returned RATE_LIMITED to scroll-observer
      const callsAfterBackoff = batchCalls;
      assert.equal(callsAfterBackoff, 4, 'engine should do 1 + 3 retries before handing off to scroll retryTimer');
      assert.equal(scheduledRetryTimers.length, 1, 'scroll-observer must schedule exactly one retryTimer');

      // Verify NO immediate spin happened in finally while retryTimer is pending
      await new Promise((r) => origSetTimeout(r, 30));
      assert.equal(batchCalls, callsAfterBackoff, 'finally must NOT immediately re-dispatch rate-limited chunk before retryTimer fires');
      assert.equal(h.dom.getStatus().totalFailed, 0, 'retryable RATE_LIMITED must NOT increment phantom totalFailed');
      const rlLogs = h.sentMessages.filter((m) => m?.action === 'RECORD_ERROR_LOG' && m?.error?.code === 'RATE_LIMITED');
      assert.equal(rlLogs.length, 0, 'retryable RATE_LIMITED must NOT emit RECORD_ERROR_LOG before retry');

      // Now let the provider recover and fire the scheduled retryTimer
      succeedNow = true;
      scheduledRetryTimers[0].fn();
      await new Promise((r) => origSetTimeout(r, 40));

      assert.equal(batchCalls, callsAfterBackoff + 1, 'retryTimer must dispatch queued chunk once');
      assert.equal(h.dom.getStatus().totalApplied, 2, 'queued chunk must translate cleanly after backoff');
      assert.equal(h.dom.getStatus().totalFailed, 0, 'totalFailed must remain 0 after recovery');
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  } finally {
    h.cleanup();
  }
});

test('Final-Review P1-3 & P2-5: finishDrag survives synchronous lostpointercapture and abortDrag restores saved position', () => {
  const h = createHarness({
    nodeCount: 1,
    widgetState: {
      effective: 'on',
      dataConsentAccepted: true,
      permission: true,
      hasKey: true,
      autoStart: false,
      mode: 'full',
      model: 'opencode-go/hy4-flash',
      availableModels: ['opencode-go/hy4-flash'],
      widgetVisible: true,
      position: { x: 200, y: 300 },
      fabSize: 1.0,
      fabMascot: 'default'
    }
  });

  try {
    const fab = h.elementsById.get('wmt-fab');
    const panel = h.elementsById.get('wmt-panel');
    const host = h.getHost();

    // Simulate browser firing lostpointercapture synchronously inside releasePointerCapture
    fab.releasePointerCapture = () => {
      fab.dispatch('lostpointercapture', { pointerId: 7 });
    };

    fab.dispatch('pointerdown', { button: 0, pointerId: 7, clientX: 200, clientY: 300 });
    fab.dispatch('pointermove', { pointerId: 7, clientX: 260, clientY: 340 });
    fab.dispatch('pointerup', { pointerId: 7, clientX: 260, clientY: 340 });

    assert.notEqual(panel.style.display, 'flex', 'finished drag must NOT toggle panel when releasePointerCapture triggers lostpointercapture');
    assert.notEqual(fab.getAttribute('aria-expanded'), 'true', 'finished drag must leave panel collapsed');
    const posMsg = h.sentMessages.find((m) => m?.action === 'WIDGET_SET_POSITION');
    assert.ok(posMsg, 'finished drag must persist WIDGET_SET_POSITION');
    assert.equal(posMsg.x, 160); // initial rect.left (100) + dx (60)
    assert.equal(posMsg.y, 140); // initial rect.top (100) + dy (40)

    // Mid-drag pointercancel must revert host back to last persisted position (160, 140)
    fab.dispatch('pointerdown', { button: 0, pointerId: 8, clientX: 160, clientY: 140 });
    fab.dispatch('pointermove', { pointerId: 8, clientX: 400, clientY: 420 });
    fab.dispatch('pointercancel', { pointerId: 8 });
    assert.equal(host.style.left, '160px', 'aborted drag must restore previous persisted X');
    assert.equal(host.style.top, '140px', 'aborted drag must restore previous persisted Y');
  } finally {
    h.cleanup();
  }
});

test('Final-Review P1-4: unaccepted dataConsentAccepted shows warning in widget and blocks checkAutoStart', async () => {
  const h = createHarness({
    nodeCount: 2,
    widgetState: {
      effective: 'on',
      dataConsentAccepted: false,
      permission: true,
      hasKey: true,
      autoStart: true,
      mode: 'scroll-follow',
      model: 'opencode-go/hy4-flash',
      availableModels: ['opencode-go/hy4-flash'],
      widgetVisible: true,
      fabSize: 1.0,
      fabMascot: 'default'
    }
  });

  try {
    const warnMsg = h.elementsById.get('wmt-warn-msg');
    assert.equal(warnMsg.style.display, 'block', 'widget must display consent warning when dataConsentAccepted is false');
    assert.ok(warnMsg.textContent.length > 0);
    assert.equal(h.dom.isAutoStarting(), false, 'checkAutoStart must not schedule when dataConsentAccepted is false');
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(h.dom.getStatus().watching, false, 'unaccepted data consent must never auto-start translation');
  } finally {
    h.cleanup();
  }
});
