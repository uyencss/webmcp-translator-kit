// WebMCP Translator Kit — Regression Tests: Phantom Auto-Translate Fix
// Tests:
// 1. Deleting a site via createAutoSiteCallbacks(...).onDelete quiesces pending autosave,
//    updates autoTranslateSites before SAVE_SETTINGS, sends SET_SITE_ENABLED: { origin, enabled: false }
//    when the last rule for that origin is removed, and rolls back if SAVE_SETTINGS returns an error.
// 2. When an origin has two path-prefix rules (e.g. https://example.com/a and https://example.com/b),
//    deleting one rule does NOT send SET_SITE_ENABLED: false, whereas deleting the remaining rule DOES
//    send SET_SITE_ENABLED: { origin: 'https://example.com', enabled: false }.
// 3. In sw.js, removing a site from autoTranslateSites or setting autoStart: false via SAVE_SETTINGS
//    aborts any queued/in-flight batch for that origin without bumping configRevision, and
//    SET_SITE_ENABLED: { origin, enabled: false } removes sites[origin] so WIDGET_GET_STATE returns
//    effective: 'off' and autoStart: false.
// 4. In content.js (widget-dom.js), when WIDGET_STATE_CHANGED causes autoStart to transition from
//    true to false (or effective from 'on' to 'off'), any active scrollSession.watching is immediately
//    cancelled (watching === false).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { createAutoSiteCallbacks, commitAutoSite, enableSiteForOrigin } from '../extension/src/popup/modules/auto-sites-controller.mjs';
import { abortRevokedAutoTranslateOrigins } from '../extension/src/sw/modules/site-policy-controller.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const contentJsPath = path.resolve(__dirname, '../extension/src/content.js');
const contentJs = fs.readFileSync(contentJsPath, 'utf8');

function makeChromeStub(store) {
  const area = (bucket) => ({
    get: async (keys) => {
      if (keys === null || keys === undefined) return { ...bucket };
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (typeof k === 'string' && k in bucket) out[k] = bucket[k];
      }
      return out;
    },
    set: async (obj) => { Object.assign(bucket, obj); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete bucket[k]; },
    clear: async () => { for (const k of Object.keys(bucket)) delete bucket[k]; },
    setAccessLevel: async () => {},
    getAccessLevel: async () => 'TRUSTED_CONTEXTS'
  });
  return {
    chrome: {
      storage: {
        local: area(store.local),
        session: area(store.session),
        onChanged: { addListener() {} }
      },
      tabs: {
        sendMessage: async () => ({}),
        query: async () => [],
        get: async () => ({ id: 9999, url: 'https://example.com/test' }),
        onRemoved: { addListener() {} },
        onUpdated: { addListener() {} }
      },
      runtime: {
        id: 'test-ext-id',
        lastError: null,
        onMessage: { addListener() {} },
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
        sendMessage: () => {}
      },
      permissions: {
        contains: async () => true,
        request: async () => true,
        onRemoved: { addListener() {} }
      },
      scripting: {
        registerContentScripts: async () => {},
        unregisterContentScripts: async () => {},
        getRegisteredContentScripts: async () => [],
        executeScript: async () => [{}]
      }
    }
  };
}

// ============================================================================
// Requirement 1: onDelete Quiesce, Immediate State Update, SET_SITE_ENABLED & Rollback
// ============================================================================
test('1. onDelete quiesces autosave, updates state before SAVE_SETTINGS, sends SET_SITE_ENABLED on last rule, and rolls back on failure', async () => {
  let quiesceCalled = false;
  const sentMessages = [];
  let saveSettingsObservedSites = null;
  let saveShouldFail = false;

  const originalChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: {
      lastError: null,
      sendMessage: (msg, callback) => {
        sentMessages.push(msg);
        if (msg.action === 'SAVE_SETTINGS') {
          // Verify that state was ALREADY updated before SAVE_SETTINGS was handled
          saveSettingsObservedSites = {
            currentList: [...autoTranslateSites],
            savedSettingsList: [...savedSettings.autoTranslateSites]
          };
          if (saveShouldFail) {
            callback({ error: { message: 'Storage write failed' } });
            return;
          }
          callback({ ok: true });
          return;
        }
        if (msg.action === 'SET_SITE_ENABLED') {
          callback({ ok: true });
          return;
        }
        callback({ ok: true });
      }
    }
  };

  let autoTranslateSites = [
    { origin: 'https://example.com', autoStart: true, mode: 'inherit' }
  ];
  let savedSettings = {
    autoTranslateSites: JSON.parse(JSON.stringify(autoTranslateSites))
  };
  let errorShown = null;
  let consentLoaded = false;
  let rendered = false;
  let refreshedDots = false;
  let markDirtyCount = 0;
  const deleteBtn = { disabled: false };

  try {
    const callbacks = createAutoSiteCallbacks({
      getAutoTranslateSites: () => autoTranslateSites,
      setAutoTranslateSites: (list) => { autoTranslateSites = list; },
      savedSettings,
      isSettingsLoaded: () => true,
      quiesceAutosave: async () => { quiesceCalled = true; return true; },
      markDirty: () => { markDirtyCount++; },
      showAutoSiteError: (msg) => { errorShown = msg; },
      loadConsent: async () => { consentLoaded = true; },
      renderAutoSites: () => { rendered = true; },
      refreshSiteDots: () => { refreshedDots = true; },
      t: (loc, key) => key
    });

    // 1a. Successful deletion of sole origin rule
    await callbacks.onDelete({ origin: 'https://example.com' }, deleteBtn);

    assert.equal(quiesceCalled, true, 'quiesceAutosave must be called before save');
    assert.equal(markDirtyCount, 1, 'markDirty must be re-scheduled when quiesceAutosave cancelled a pending timer');
    assert.deepEqual(saveSettingsObservedSites.currentList, [], 'autoTranslateSites must be updated BEFORE awaiting SAVE_SETTINGS');
    assert.deepEqual(saveSettingsObservedSites.savedSettingsList, [], 'savedSettings.autoTranslateSites must be updated BEFORE awaiting SAVE_SETTINGS');
    assert.equal(autoTranslateSites.length, 0);
    assert.equal(savedSettings.autoTranslateSites.length, 0);

    const saveMsg = sentMessages.find(m => m.action === 'SAVE_SETTINGS');
    assert.ok(saveMsg, 'SAVE_SETTINGS must be sent');
    assert.deepEqual(saveMsg.settings.autoTranslateSites, []);

    const setEnabledMsg = sentMessages.find(m => m.action === 'SET_SITE_ENABLED');
    assert.ok(setEnabledMsg, 'SET_SITE_ENABLED must be sent when last rule for origin is removed');
    assert.equal(setEnabledMsg.origin, 'https://example.com');
    assert.equal(setEnabledMsg.enabled, false);
    assert.equal(consentLoaded, true, 'loadConsent must be called after disabling consent');
    assert.equal(rendered, true, 'renderAutoSites must be called');
    assert.equal(refreshedDots, true, 'refreshSiteDots must be called');

    // 1b. Failed save triggers rollback
    saveShouldFail = true;
    sentMessages.length = 0;
    quiesceCalled = false;
    errorShown = null;
    autoTranslateSites = [
      { origin: 'https://example.com', autoStart: true, mode: 'inherit' }
    ];
    savedSettings.autoTranslateSites = JSON.parse(JSON.stringify(autoTranslateSites));
    deleteBtn.disabled = false;

    await callbacks.onDelete({ origin: 'https://example.com' }, deleteBtn);

    assert.equal(quiesceCalled, true);
    assert.ok(errorShown, 'Error message must be shown on save failure');
    assert.equal(deleteBtn.disabled, false, 'Delete button must be re-enabled on failure');
    assert.equal(autoTranslateSites.length, 1, 'autoTranslateSites must roll back to previous list');
    assert.equal(savedSettings.autoTranslateSites.length, 1, 'savedSettings.autoTranslateSites must roll back to previous list');
    assert.equal(autoTranslateSites[0].origin, 'https://example.com');
    const setEnabledMsgFail = sentMessages.find(m => m.action === 'SET_SITE_ENABLED');
    assert.equal(setEnabledMsgFail, undefined, 'SET_SITE_ENABLED must NOT be sent if SAVE_SETTINGS failed');
  } finally {
    globalThis.chrome = originalChrome;
  }
});

// ============================================================================
// Requirement 2: Multi-rule Origin (Path-prefix rules)
// ============================================================================
test('2. Path-prefix rules: deleting 1 of 2 rules does NOT send SET_SITE_ENABLED: false, deleting the second DOES', async () => {
  const sentMessages = [];
  const originalChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: {
      lastError: null,
      sendMessage: (msg, callback) => {
        sentMessages.push(msg);
        callback({ ok: true });
      }
    }
  };

  let autoTranslateSites = [
    { origin: 'https://example.com/a', autoStart: true, mode: 'inherit' },
    { origin: 'https://example.com/b', autoStart: true, mode: 'inherit' }
  ];
  let savedSettings = {
    autoTranslateSites: JSON.parse(JSON.stringify(autoTranslateSites))
  };

  try {
    const callbacks = createAutoSiteCallbacks({
      getAutoTranslateSites: () => autoTranslateSites,
      setAutoTranslateSites: (list) => { autoTranslateSites = list; },
      savedSettings,
      isSettingsLoaded: () => true,
      t: (loc, key) => key
    });

    // Delete first rule: https://example.com/a
    await callbacks.onDelete({ origin: 'https://example.com/a' });
    assert.equal(autoTranslateSites.length, 1);
    assert.equal(autoTranslateSites[0].origin, 'https://example.com/b');

    const setEnabledCalls1 = sentMessages.filter(m => m.action === 'SET_SITE_ENABLED');
    assert.equal(setEnabledCalls1.length, 0, 'Must NOT send SET_SITE_ENABLED: false while another rule for canonical origin remains');

    // Delete second rule: https://example.com/b
    await callbacks.onDelete({ origin: 'https://example.com/b' });
    assert.equal(autoTranslateSites.length, 0);

    const setEnabledCalls2 = sentMessages.filter(m => m.action === 'SET_SITE_ENABLED');
    assert.equal(setEnabledCalls2.length, 1, 'Must send SET_SITE_ENABLED: false when the last rule is removed');
    assert.equal(setEnabledCalls2[0].origin, 'https://example.com');
    assert.equal(setEnabledCalls2[0].enabled, false);
  } finally {
    globalThis.chrome = originalChrome;
  }
});

// ============================================================================
// Requirement 3: Service Worker Auto-Translate Removal Abort & SET_SITE_ENABLED State
// ============================================================================
test('3. sw.js: removing site or autoStart: false aborts queued/in-flight batch without configRevision bump, SET_SITE_ENABLED clears site', async () => {
  const store = {
    local: {
      settings: {
        version: 9,
        dataConsent: { version: 1, acceptedAt: new Date().toISOString() },
        baseURL: 'https://api.example.com/v1',
        model: 'ag/gemini-3.1-pro-low',
        autoTranslateSites: [
          { origin: 'https://example.com', autoStart: true, mode: 'inherit' }
        ],
        translationMode: 'scroll-follow',
        widgetVisible: true,
        sourceLanguage: 'auto',
        targetLanguage: 'vi',
        rateLimits: { windowSeconds: 60, tab: { maxBatches: 100, maxSourceCodePoints: 1e7 }, site: { maxBatches: 100, maxSourceCodePoints: 1e7 } }
      },
      sites: { 'https://example.com': { createdAt: Date.now() } },
      api_key: 'test-key'
    },
    session: {}
  };

  const { chrome } = makeChromeStub(store);
  const originalChrome = globalThis.chrome;
  const originalSelf = globalThis.self;
  globalThis.chrome = chrome;
  globalThis.self = globalThis;

  try {
    const sw = await import('../extension/src/sw.js?testPhantomSW=' + Date.now()).then(m => globalThis.__translatorSw);
    sw._setTestMode(true);
    sw._setTestConsentOverride(true);
    sw._setTestPermission('https://example.com', true);

    const sender = {
      frameId: 0,
      tab: { id: 7777, url: 'https://example.com/article' },
      url: 'https://example.com/article'
    };

    // 3a. Verify initial active batch abort when autoTranslateSites removes origin
    let batchAborted = false;
    let abortReason = null;
    const abortCtrl = new AbortController();
    abortCtrl.signal.addEventListener('abort', () => {
      batchAborted = true;
      abortReason = abortCtrl.signal.reason;
    });

    sw.activeBatchControllers.set('req-phantom-1', {
      origin: 'https://example.com',
      controller: abortCtrl
    });

    const revBefore = sw.getConfigRevision();

    const saveResp = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: {
        autoTranslateSites: []
      }
    });

    assert.equal(saveResp.ok, true, 'SAVE_SETTINGS must succeed');
    assert.equal(batchAborted, true, 'Active batch controller for removed origin must be aborted');
    assert.equal(abortReason, 'auto_translate_disabled', 'Abort reason must be auto_translate_disabled');
    assert.equal(sw.activeBatchControllers.has('req-phantom-1'), false, 'Aborted controller must be pruned');
    assert.equal(sw.getConfigRevision(), revBefore, 'configRevision must NOT bump on autoTranslateSites-only update');

    // 3b. Verify setting autoStart: false also aborts active batch AND purges tabQueues for that origin
    batchAborted = false;
    abortReason = null;
    const abortCtrl2 = new AbortController();
    abortCtrl2.signal.addEventListener('abort', () => {
      batchAborted = true;
      abortReason = abortCtrl2.signal.reason;
    });

    // First add back with autoStart: true
    await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: {
        autoTranslateSites: [{ origin: 'https://example.com', autoStart: true }]
      }
    });

    sw.activeBatchControllers.set('req-phantom-2', {
      origin: 'https://example.com',
      controller: abortCtrl2
    });

    // Save with autoStart: false
    await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: {
        autoTranslateSites: [{ origin: 'https://example.com', autoStart: false }]
      }
    });

    assert.equal(batchAborted, true, 'Active batch must be aborted when autoStart changed to false');
    assert.equal(abortReason, 'auto_translate_disabled');
    assert.equal(sw.activeBatchControllers.has('req-phantom-2'), false);

    // Verify tabQueues purge via abortRevokedAutoTranslateOrigins
    let queuedEntryResult = null;
    let otherOriginResolved = false;
    const mockTabQueues = new Map([
      [7777, [
        {
          origin: 'https://example.com',
          timer: null,
          resolve: (res) => { queuedEntryResult = res; }
        },
        {
          origin: 'https://other.example.com',
          timer: null,
          resolve: () => { otherOriginResolved = true; }
        }
      ]]
    ]);
    abortRevokedAutoTranslateOrigins({
      oldSites: [{ origin: 'https://example.com', autoStart: true }],
      newSites: [{ origin: 'https://example.com', autoStart: false }],
      activeBatchControllers: new Map(),
      tabQueues: mockTabQueues
    });
    assert.ok(queuedEntryResult && queuedEntryResult.error, 'Queued batch for revoked origin must be rejected');
    assert.equal(queuedEntryResult.error.code, 'ABORTED');
    assert.equal(queuedEntryResult.error.details?.reason, 'auto_translate_disabled');
    assert.equal(otherOriginResolved, false, 'Queued batch for unrelated origin must remain untouched');
    assert.equal(mockTabQueues.get(7777)?.length, 1);

    // 3c. SET_SITE_ENABLED: false removes sites[origin] and WIDGET_GET_STATE returns effective: 'off' and autoStart: false
    const setResp = await sw.dispatchMessage({
      action: 'SET_SITE_ENABLED',
      origin: 'https://example.com',
      enabled: false
    });
    assert.equal(setResp.ok, true, 'SET_SITE_ENABLED must succeed');
    assert.equal(store.local.sites['https://example.com'], undefined, 'Site must be removed from storage.local.sites');

    const widgetState = await sw.dispatchMessage({
      action: 'WIDGET_GET_STATE',
      origin: 'https://example.com'
    }, sender);

    assert.equal(widgetState.effective, 'off', 'Effective consent must be off');
    assert.equal(widgetState.autoStart, false, 'autoStart must be false');
  } finally {
    globalThis.chrome = originalChrome;
    globalThis.self = originalSelf;
  }
});

// ============================================================================
// Requirement 4: Content Script Cancels Watching when autoStart / effective transitions to false
// ============================================================================
test('4. content.js: when WIDGET_STATE_CHANGED revokes autoStart or turns off effective, active scrollSession.watching is cancelled, while manual session with wasAutoStart=false is preserved', () => {
  const registeredListeners = [];
  const saved = {};
  const keys = ['window', 'document', 'location', 'chrome', 'NodeFilter', 'requestAnimationFrame', 'cancelAnimationFrame', 'setInterval', 'clearInterval', 'IntersectionObserver', 'MutationObserver'];
  for (const k of keys) saved[k] = globalThis[k];

  try {
    globalThis.chrome = {
      runtime: {
        id: 'test-content-ext-id',
        onMessage: {
          addListener: (fn) => registeredListeners.push(fn)
        },
        sendMessage: () => {}
      }
    };

    function fakeEl(tag = 'DIV') {
      const el = {
        style: {
          setProperty(k, v) { this[k] = v; },
          removeProperty(k) { delete this[k]; },
          display: 'block'
        },
        dataset: {}, tagName: tag, id: '',
        setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
        removeAttribute() {},
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        addEventListener() {}, removeEventListener() {},
        appendChild(child) { return child; },
        removeChild(child) { return child; },
        prepend(child) { return child; },
        remove() {},
        querySelector: () => fakeEl(),
        querySelectorAll: () => [],
        setPointerCapture() {}, releasePointerCapture() {},
        attachShadow: () => fakeEl('SHADOW-ROOT'),
        getBoundingClientRect: () => ({ left: 10, top: 10, right: 60, bottom: 60, width: 50, height: 50 }),
        textContent: '', innerHTML: '', value: '', checked: false, disabled: false, title: '',
        focus() {}, click() {}, isContentEditable: false, parentElement: null, isConnected: true,
        childNodes: []
      };
      return el;
    }

    const docEl = fakeEl('html');
    const bodyFake = fakeEl('body');

    const win = {
      innerHeight: 800, innerWidth: 1200,
      addEventListener() {}, removeEventListener() {},
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', overflowY: 'visible' }),
      scrollTo() {}
    };
    win.top = win;
    globalThis.window = win;

    globalThis.document = {
      documentElement: docEl,
      body: bodyFake,
      getElementById: () => null,
      createElement: (t) => fakeEl(t),
      createTreeWalker: () => ({ nextNode: () => null }),
      querySelectorAll: () => [],
      addEventListener() {}, removeEventListener() {}
    };
    globalThis.location = { protocol: 'https:', href: 'https://example.com/test' };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.setInterval = () => 1;
    globalThis.clearInterval = () => {};
    class FakeObserver { constructor() {} observe() {} unobserve() {} disconnect() {} }
    globalThis.IntersectionObserver = FakeObserver;
    globalThis.MutationObserver = FakeObserver;

    vm.runInThisContext(contentJs, { filename: 'content.js' });
    const dom = win.__translatorDom;
    assert.ok(dom, 'content.js must expose __translatorDom');
    assert.ok(registeredListeners.length > 0, 'content.js must register onMessage listener');
    const prodListener = registeredListeners[registeredListeners.length - 1];

    const session = dom.getScrollSession();
    assert.ok(session, 'scrollSession must exist');

    // Scenario 4a: autoStart: true -> false cancels watching
    prodListener({
      action: 'WIDGET_STATE_CHANGED',
      isPresentation: false,
      autoStart: true,
      effective: 'on',
      permission: true,
      hasKey: true,
      dataConsentAccepted: true
    });

    session.watching = true;
    session.active = true;
    assert.equal(session.watching, true, 'scrollSession must be watching');
    assert.equal(dom.getStatus().watching, true);

    prodListener({
      action: 'WIDGET_STATE_CHANGED',
      isPresentation: false,
      autoStart: false
    });

    assert.equal(session.watching, false, 'scrollSession.watching must be cancelled when autoStart revoked');
    assert.equal(session.active, false, 'scrollSession.active must be false');
    assert.equal(dom.getStatus().watching, false);

    // Scenario 4b: Manual translation session when autoStart was ALREADY false is NOT cancelled on state push
    session.watching = true;
    session.active = true;
    prodListener({
      action: 'WIDGET_STATE_CHANGED',
      isPresentation: false,
      autoStart: false,
      effective: 'on',
      permission: true,
      hasKey: true,
      dataConsentAccepted: true
    });
    assert.equal(session.watching, true, 'Manual scrollSession (wasAutoStart=false) must NOT be cancelled when effective stays on');

    // Scenario 4c: effective: 'on' -> 'off' cancels watching
    prodListener({
      action: 'WIDGET_STATE_CHANGED',
      isPresentation: false,
      effective: 'off'
    });

    assert.equal(session.watching, false, 'scrollSession.watching must be cancelled when effective turns off');
    assert.equal(dom.getStatus().watching, false);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      globalThis[k] = v;
    }
  }
});

// ============================================================================
// Requirement 5: commitAutoSite quiesces pending autosave and re-arms markDirty
// ============================================================================
test('5. commitAutoSite quiesces pending autosave, normalizes path-prefix origin for SET_SITE_ENABLED, and re-arms markDirty', async () => {
  let quiesced = false;
  let markDirtyCalls = 0;
  const sentMessages = [];
  const autoTranslateSites = [];
  const savedSettings = { autoTranslateSites: [] };
  const originalChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { lastError: null },
    permissions: {
      contains: async () => true,
      request: async () => true
    }
  };
  const sendMsg = async (msg) => {
    sentMessages.push(msg);
    return { ok: true };
  };

  try {
    const ok = await commitAutoSite({
      norm: 'https://example.com/docs',
      settingsLoaded: true,
      autoTranslateSites,
      savedSettings,
      sendMsg,
      enableSiteForOriginFn: (orig) => enableSiteForOrigin(orig, sendMsg),
      currentConsent: { siteOrigin: 'https://example.com' },
      loadConsent: async () => {},
      renderAutoSites: () => {},
      refreshSiteDotsFn: () => {},
      showAutoSiteErrorFn: () => {},
      getSettingsNotLoadedMsg: () => 'not loaded',
      currentUiLocale: 'vi',
      t: (_l, k) => k,
      quiesceAutosave: async () => { quiesced = true; return true; },
      markDirty: () => { markDirtyCalls++; }
    });

    assert.equal(ok, true);
    assert.equal(quiesced, true, 'commitAutoSite must call quiesceAutosave');
    assert.equal(markDirtyCalls, 1, 'commitAutoSite must re-arm markDirty when quiesceAutosave returned true');
    assert.equal(autoTranslateSites.length, 1);
    assert.equal(autoTranslateSites[0].origin, 'https://example.com/docs');
    const setEnabledMsg = sentMessages.find((m) => m.action === 'SET_SITE_ENABLED');
    assert.ok(setEnabledMsg, 'enableSiteForOrigin must send SET_SITE_ENABLED');
    assert.equal(setEnabledMsg.origin, 'https://example.com', 'enableSiteForOrigin must normalize path-prefix to canonical origin');
    assert.equal(setEnabledMsg.enabled, true);
  } finally {
    globalThis.chrome = originalChrome;
  }
});
