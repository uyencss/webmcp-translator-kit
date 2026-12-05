// Targeted regression tests for Phase 2 Adapter & SW fixes (P0/P1/P2)
import test from 'node:test';
import assert from 'node:assert/strict';

import { createOpenAICompatibleAdapter } from '../extension/src/adapter/openai-compatible.mjs';
import { createIncrementalResultsParser } from '../extension/src/sse-json.mjs';
import { pruneL2Cache, countUtf8Bytes } from '../extension/src/cache.mjs';
import { listModelsWithContext } from '../extension/src/sw/modules/models-discovery.mjs';
import {
  executeBatchTranslation,
  recordErrorLog,
  getErrorLog,
  clearErrorLog,
  _setTranslateBatchForTest,
  _setTestMode,
  _setTestPermission,
  _registerTestTab
} from '../extension/src/sw.js';

function makeChromeStub(store = { local: {}, session: {} }, { failSessionGet = false } = {}) {
  const area = (bucket, failGet = false) => ({
    get: async (keys) => {
      if (failGet) throw new Error('Simulated session read failure');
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
  const sentMessages = [];
  return {
    sentMessages,
    chrome: {
      storage: {
        local: area(store.local, false),
        session: area(store.session, failSessionGet),
        onChanged: { addListener() {} }
      },
      tabs: {
        sendMessage: async () => ({}),
        query: async () => [],
        get: async (tabId) => ({ id: tabId, url: 'https://example.com/page' }),
        onRemoved: { addListener() {} },
        onUpdated: { addListener() {} }
      },
      runtime: {
        id: 'test-ext-fixes',
        lastError: null,
        onMessage: { addListener() {} },
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
        sendMessage: async (msg) => { sentMessages.push(msg); return {}; }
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

test('P0-4: 3-step fallback chain primary -> fb1 -> fb2 executes all 3 on NETWORK/TIMEOUT/HTTP_5xx', async () => {
  const savedChrome = globalThis.chrome;
  const store = {
    local: {
      settings: {
        baseURL: 'http://127.0.0.1:8421/v1',
        model: 'model-primary',
        fallbacks: [
          { id: 'fb1', model: 'model-fb1' },
          { id: 'fb2', model: 'model-fb2' }
        ],
        cacheEnabled: false
      },
      sites: { 'https://example.com': { createdAt: Date.now() } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { chrome } = makeChromeStub(store);
  globalThis.chrome = chrome;
  _setTestMode(true);
  _setTestPermission('https://example.com', true);
  _registerTestTab(201, 'https://example.com/doc');
  await clearErrorLog();

  const tried = [];
  _setTranslateBatchForTest(async (input) => {
    tried.push(input.model);
    if (input.model === 'model-primary') {
      return { error: { code: 'NETWORK', message: 'net fail', retryable: true, details: {} } };
    }
    if (input.model === 'model-fb1') {
      return { error: { code: 'TIMEOUT', message: 'fb1 timeout', retryable: false, details: {} } };
    }
    return {
      results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: 'OK-FB2' })),
      actualModel: 'model-fb2'
    };
  });

  try {
    const items = [{ id: 'n1', revision: 0, text: 'Hello' }];
    const res = await executeBatchTranslation({
      payload: { items, sourceLanguage: 'en', targetLanguage: 'vi' },
      misses: [{ index: 0, item: items[0], key: 'k1' }],
      hits: [],
      tabId: 201,
      epoch: 1,
      origin: 'https://example.com'
    });
    assert.ok(!res.error, `Expected fb2 success, got ${JSON.stringify(res.error)}`);
    assert.deepEqual(tried, ['model-primary', 'model-fb1', 'model-fb2']);
    assert.equal(res.actualModel, 'model-fb2');
    assert.equal(res.fallbackIndex, 2);
    assert.equal(res.results[0].text, 'OK-FB2');
  } finally {
    _setTranslateBatchForTest(null);
    _setTestMode(false);
    globalThis.chrome = savedChrome;
  }
});

test('P0-2: ABORTED is not logged by executeBatchTranslation & recordErrorLog burst-dedups and preserves cold-start logs', async () => {
  const savedChrome = globalThis.chrome;
  const existingLog = [{ time: '2026-01-01T00:00:00.000Z', code: 'OLD_ERR', message: 'Pre-restart log', model: 'm0', tabId: 1 }];
  const store = {
    local: {
      errorLog: existingLog,
      settings: { baseURL: 'http://127.0.0.1:8421/v1', model: 'm1', fallbacks: [], cacheEnabled: false },
      sites: { 'https://example.com': { createdAt: Date.now() } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { chrome, sentMessages } = makeChromeStub(store);
  globalThis.chrome = chrome;
  _setTestMode(true);
  _setTestPermission('https://example.com', true);
  _registerTestTab(202, 'https://example.com/doc');

  try {
    // 1. Cold-start recordErrorLog must NOT wipe existing pre-restart entries
    const e1 = await recordErrorLog({ code: 'HTTP_5xx', message: 'Server error' }, { model: 'm1', tabId: 202, isTerminal: false });
    assert.ok(e1);
    const terminalBeforeDedup = sentMessages.filter((m) => m.action === 'TRANSLATE_TERMINAL_ERROR').length;
    // 2. Burst-dedup: identical (code, message, model, tabId) within 2s suppresses duplicate log entry
    //    AND still broadcasts TRANSLATE_TERMINAL_ERROR when isTerminal is true
    const e2 = await recordErrorLog({ code: 'HTTP_5xx', message: 'Server error' }, { model: 'm1', tabId: 202, isTerminal: true });
    assert.equal(e2, null, 'Identical burst error within 2000ms must be deduplicated');
    const terminalAfterDedup = sentMessages.filter((m) => m.action === 'TRANSLATE_TERMINAL_ERROR').length;
    assert.equal(terminalAfterDedup, terminalBeforeDedup + 1, 'Dedup hit with isTerminal:true must still broadcast TRANSLATE_TERMINAL_ERROR');
    const logs = await getErrorLog();
    assert.equal(logs.length, 2, 'Must preserve pre-restart log + 1 deduplicated new log');
    assert.equal(logs[0].code, 'HTTP_5xx');
    assert.equal(logs[1].code, 'OLD_ERR');

    // 3. ABORTED inside executeBatchTranslation must NOT be logged or emit TRANSLATE_TERMINAL_ERROR
    const terminalCountBefore = sentMessages.filter((m) => m.action === 'TRANSLATE_TERMINAL_ERROR').length;
    _setTranslateBatchForTest(async () => ({
      error: { code: 'ABORTED', message: 'Operation aborted by caller', retryable: false, details: {} }
    }));
    const items = [{ id: 'n1', revision: 0, text: 'Hello' }];
    const res = await executeBatchTranslation({
      payload: { items, sourceLanguage: 'en', targetLanguage: 'vi' },
      misses: [{ index: 0, item: items[0], key: 'k1' }],
      hits: [],
      tabId: 202,
      epoch: 1,
      origin: 'https://example.com'
    });
    assert.equal(res.error?.code, 'ABORTED');
    const logsAfterAbort = await getErrorLog();
    assert.equal(logsAfterAbort.length, 2, 'ABORTED must not be added to errorLog');
    const terminalCountAfter = sentMessages.filter((m) => m.action === 'TRANSLATE_TERMINAL_ERROR').length;
    assert.equal(terminalCountAfter, terminalCountBefore, 'ABORTED must not emit TRANSLATE_TERMINAL_ERROR');
  } finally {
    _setTranslateBatchForTest(null);
    _setTestMode(false);
    globalThis.chrome = savedChrome;
  }
});

test('P0-3: executeBatchTranslation detects in-flight configRevision bump after provider resolves', async () => {
  const savedChrome = globalThis.chrome;
  const store = {
    local: {
      settings: { baseURL: 'http://127.0.0.1:8421/v1', model: 'm1', fallbacks: [], cacheEnabled: true },
      sites: { 'https://example.com': { createdAt: Date.now() } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { chrome } = makeChromeStub(store);
  globalThis.chrome = chrome;
  const sw = globalThis.__translatorSw;
  _setTestMode(true);
  _setTestPermission('https://example.com', true);
  _registerTestTab(203, 'https://example.com/doc');
  sw.translationCache.clear();

  try {
    const startRev = sw.getConfigRevision();
    const uiSender = { url: 'chrome-extension://test-ext-fixes/popup.html' };
    _setTranslateBatchForTest(async (input) => {
      // Simulate settings change finishing right as provider responds
      const saveRes = await sw.dispatchMessage({ action: 'SAVE_SETTINGS', settings: { model: 'm2' } }, uiSender);
      assert.equal(saveRes.ok, true);
      return {
        results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: 'STALE_TEXT' })),
        actualModel: 'm1'
      };
    });
    const items = [{ id: 'n1', revision: 0, text: 'Fresh source' }];
    const res = await executeBatchTranslation({
      payload: { items, sourceLanguage: 'en', targetLanguage: 'vi' },
      misses: [{ index: 0, item: items[0], key: 'k_stale' }],
      hits: [],
      batchConfigRevision: startRev,
      tabId: null, // no controller abort -> relies purely on post-flight configRevision check
      epoch: 1,
      origin: 'https://example.com'
    });
    assert.equal(res.error?.code, 'ABORTED', 'Stale in-flight result must be aborted after configRevision bump');
    assert.equal(sw.translationCache.size().entries, 0, 'Stale result must NOT populate L1 cache');
  } finally {
    _setTranslateBatchForTest(null);
    _setTestMode(false);
    globalThis.chrome = savedChrome;
  }
});

test('P1-5 & P1-6: Impossible single-batch codePoints fails fast (no 180s queue) & cacheEnabled:false bypasses L1 cache', async () => {
  const savedChrome = globalThis.chrome;
  const store = {
    local: {
      settings: {
        baseURL: 'http://127.0.0.1:8421/v1',
        model: 'm1',
        fallbacks: [],
        cacheEnabled: false,
        rateLimits: {
          windowSeconds: 60,
          tab: { maxBatches: 4, maxSourceCodePoints: 100 },
          site: { maxBatches: 12, maxSourceCodePoints: 500 }
        }
      },
      sites: { 'https://example.com': { createdAt: Date.now() } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { chrome } = makeChromeStub(store);
  globalThis.chrome = chrome;
  const sw = globalThis.__translatorSw;
  _setTestMode(true);
  _setTestPermission('https://example.com', true);
  _registerTestTab(204, 'https://example.com/doc');
  sw.translationCache.clear();
  await sw._resetRateStateForTest();

  let providerCalls = 0;
  _setTranslateBatchForTest(async (input) => {
    providerCalls++;
    return {
      results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: `tr-${providerCalls}` })),
      actualModel: 'm1'
    };
  });

  try {
    const sender = { frameId: 0, tab: { id: 204, url: 'https://example.com/doc' }, url: 'https://example.com/doc' };

    // 1. Impossible batch (>100 codePoints while tab limit is 100) must fail IMMEDIATELY, not queue 60s
    const t0 = Date.now();
    const resBig = await sw.dispatchMessage({
      action: 'TRANSLATE_BATCH',
      epoch: 1,
      payload: { items: [{ id: 'b1', revision: 0, text: 'A'.repeat(150) }], sourceLanguage: 'en', targetLanguage: 'vi', model: 'm1' }
    }, sender);
    const elapsed = Date.now() - t0;
    assert.equal(resBig.error?.code, 'RATE_LIMITED');
    assert.equal(resBig.error?.retryable, false, 'Impossible single-batch RATE_LIMITED must have retryable: false');
    assert.equal(resBig.error?.details?.impossible, true, 'Impossible single-batch RATE_LIMITED must flag details.impossible: true');
    assert.equal(resBig.error?.details?.retryAfterMs, 0, 'Impossible single-batch RATE_LIMITED must set retryAfterMs: 0');
    assert.ok(elapsed < 1000, `Impossible batch must fail fast (<1s), took ${elapsed}ms`);

    // 2. cacheEnabled: false must bypass L1 cache (2 identical calls -> 2 provider calls, L1 remains empty)
    const smallPayload = { items: [{ id: 's1', revision: 0, text: 'hello' }], sourceLanguage: 'en', targetLanguage: 'vi', model: 'm1' };
    const r1 = await sw.dispatchMessage({ action: 'TRANSLATE_BATCH', epoch: 1, payload: smallPayload }, sender);
    const r2 = await sw.dispatchMessage({ action: 'TRANSLATE_BATCH', epoch: 1, payload: smallPayload }, sender);
    assert.equal(r1.results[0].text, 'tr-1');
    assert.equal(r2.results[0].text, 'tr-2');
    assert.equal(providerCalls, 2);
    assert.equal(sw.translationCache.size().entries, 0);
  } finally {
    _setTranslateBatchForTest(null);
    _setTestMode(false);
    globalThis.chrome = savedChrome;
  }
});

test('P1-7 & P1-8 & P1-9: Abortable retry sleep, HTTP-date Retry-After, sse-json post-array guard, and bisect fatal stop', async () => {
  // 1. sse-json ignores trailing metadata objects after closing ]
  const p = createIncrementalResultsParser();
  const out = p.push('{"results":[{"id":"1","revision":0,"text":"ok"}],"meta":{"tokens":42},"extra":{"id":"2","revision":0,"text":"bogus"}}');
  assert.equal(out.length, 1);
  assert.equal(out[0].id, '1');
  const fin = p.finish();
  assert.equal(fin.malformed, 0);
  assert.equal(fin.truncated, false);
  assert.equal(fin.items.length, 1);

  // 2. Abortable retry sleep cancels promptly during long Retry-After (HTTP-date 8s ahead)
  const controller = new AbortController();
  const futureDate = new Date(Date.now() + 8000).toUTCString();
  const adapter = createOpenAICompatibleAdapter({
    baseURL: 'http://127.0.0.1:8421/v1',
    apiKey: 'k',
    model: 'm',
    maxRetries: 2,
    timeoutMs: 5000,
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      headers: { get: (h) => (/^retry-after$/i.test(h) ? futureDate : null) },
      text: async () => '{"error":{"message":"slow down"}}'
    })
  });
  setTimeout(() => controller.abort('user_cancelled'), 60);
  const t0 = Date.now();
  const abortRes = await adapter.translateBatch({
    items: [{ id: '1', revision: 0, text: 'hi' }],
    sourceLanguage: 'en',
    targetLanguage: 'vi',
    model: 'm',
    signal: controller.signal
  });
  const elapsed = Date.now() - t0;
  assert.equal(abortRes.error?.code, 'ABORTED');
  assert.ok(elapsed < 1000, `Retry sleep must abort immediately, took ${elapsed}ms`);

  // 3. executeBatchWithBisect stops missing-item re-bisect when 2nd half fails with HTTP_401
  const items8 = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, revision: 0, text: `text ${i}` }));
  let callNum = 0;
  const bisectAdapter = createOpenAICompatibleAdapter({
    baseURL: 'http://127.0.0.1:8421/v1',
    apiKey: 'k',
    model: 'm',
    maxRetries: 0,
    fetchImpl: async (_url, opts) => {
      callNum++;
      const reqItems = JSON.parse(JSON.parse(opts.body).messages[1].content);
      if (callNum === 1) {
        // Trigger bisectable zero-item (partial JSON trace)
        return {
          ok: true, status: 200, statusText: 'OK',
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ choices: [{ message: { content: '{"results": [{"id": "i0", "text": "cut' } }] })
        };
      }
      if (callNum === 2) {
        // First half succeeds
        return {
          ok: true, status: 200, statusText: 'OK',
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ results: reqItems.map((it) => ({ ...it, text: 'ok' })) }) } }]
          })
        };
      }
      // Second half returns HTTP 401
      return {
        ok: false, status: 401, statusText: 'Unauthorized',
        headers: { get: () => 'application/json' },
        text: async () => '{"error":{"message":"invalid key"}}'
      };
    }
  });
  const bisectRes = await bisectAdapter.translateBatch({
    items: items8,
    sourceLanguage: 'en',
    targetLanguage: 'vi',
    model: 'm'
  });
  assert.equal(callNum, 3, 'Must NOT re-bisect 2nd half after HTTP_401 (expected 3 calls total, not 4+)');
  assert.equal(bisectRes.partial, true);
  assert.equal(bisectRes.results.length, 4);
  assert.equal(bisectRes.missingIds.length, 4);
});

test('P1-10 & P1-11 & P2-12 & P2-14: empty baseURL -> MISSING_CONFIG, stale revalidation guard, subframe rejection, fast pruneL2Cache', async () => {
  const savedChrome = globalThis.chrome;
  const store = { local: {}, session: {} };
  const { chrome } = makeChromeStub(store);
  globalThis.chrome = chrome;

  try {
    // 1. Empty baseURL returns MISSING_CONFIG (not INSECURE_ENDPOINT_BLOCKED)
    const router = createOpenAICompatibleAdapter({ baseURL: '', apiKey: '' });
    const missingRes = await listModelsWithContext({}, {
      router,
      ensureStorageAccess: async () => {},
      getStoredSettings: async () => ({ baseURL: '' }),
      getStoredApiKey: async () => '',
      checkDataConsentAccepted: () => true,
      CURRENT_DATA_CONSENT_VERSION: 2,
      testMode: false,
      permissionContains: async () => false
    });
    assert.equal(missingRes.error?.code, 'MISSING_CONFIG');

    // 2. Subframe sender rejected for RECORD_ERROR_LOG / WATCHDOG_RECONCILE
    const sw = globalThis.__translatorSw;
    const subRes = await sw.dispatchMessage(
      { action: 'RECORD_ERROR_LOG', error: { code: 'X', message: 'sub' } },
      { frameId: 2, tab: { id: 10, url: 'https://example.com' } }
    );
    assert.equal(subRes.error?.code, 'PERMISSION_REQUIRED');

    // 3. pruneL2Cache O(N) eviction stays within maxSizeBytes
    const bigCache = {};
    const now = Date.now();
    for (let i = 0; i < 200; i++) {
      bigCache[`k${i}`] = { keyHash: '12345678', text: 'Việt '.repeat(25), savedAt: now - (200 - i) * 1000 };
    }
    pruneL2Cache(bigCache, 0, { now, ttlMs: 1e9, maxSizeBytes: 8192 });
    assert.ok(countUtf8Bytes(JSON.stringify(bigCache)) <= 8192);
    assert.ok(Object.keys(bigCache).length > 0);

    // 4. Stale provider fetch in listModelsWithContext does not overwrite newer provider's modelListCache
    let currentBaseURL = 'http://127.0.0.1:8421/v1';
    const slowRouter = {
      listModels: async () => {
        // User switches provider while fetch is in flight
        currentBaseURL = 'https://other-provider.example/v1';
        return { models: [{ id: 'old-provider-model' }] };
      }
    };
    const listRes = await listModelsWithContext({ forceRefresh: true }, {
      router: slowRouter,
      ensureStorageAccess: async () => {},
      getStoredSettings: async () => ({ baseURL: currentBaseURL }),
      getStoredApiKey: async () => 'sk-test',
      checkDataConsentAccepted: () => true,
      CURRENT_DATA_CONSENT_VERSION: 2,
      testMode: true,
      permissionContains: async () => true
    });
    assert.equal(listRes.models[0].id, 'old-provider-model');
    assert.equal(store.local.modelListCache, undefined, 'Stale fetch must NOT overwrite modelListCache after provider switch');

    // 5. Session storage read error in WIDGET_GET_STATE yields CONSENT_STATE_UNAVAILABLE (not KEY_ACCESS_UNAVAILABLE)
    const { chrome: failingSessionChrome } = makeChromeStub({ local: {}, session: {} }, { failSessionGet: true });
    globalThis.chrome = failingSessionChrome;
    const widgetErr = await sw.dispatchMessage(
      { action: 'WIDGET_GET_STATE' },
      { frameId: 0, tab: { id: 10, url: 'https://example.com' }, url: 'https://example.com' }
    );
    assert.equal(widgetErr.error?.code, 'CONSENT_STATE_UNAVAILABLE');

    // 6. WIDGET_SET_ENABLED blocks with DATA_CONSENT_REQUIRED when consent is unaccepted (and does NOT persist tab override)
    const consentStore = {
      local: {
        settings: {
          baseURL: 'http://127.0.0.1:8421/v1',
          model: 'm1',
          dataConsent: { version: 2, acceptedAt: null }
        },
        sites: { 'https://example.com': { createdAt: Date.now() } },
        api_key: 'sk-test'
      },
      session: {}
    };
    const { chrome: consentChrome } = makeChromeStub(consentStore);
    globalThis.chrome = consentChrome;
    _setTestMode(false);
    const consentBlockRes = await sw.dispatchMessage(
      { action: 'WIDGET_SET_ENABLED', enabled: true },
      { frameId: 0, tab: { id: 11, url: 'https://example.com/page' }, url: 'https://example.com/page' }
    );
    assert.equal(consentBlockRes.error?.code, 'DATA_CONSENT_REQUIRED');
    assert.equal(consentStore.session.tab_overrides, undefined, 'Must not persist tab override when consent unaccepted');

    // Disabling widget while consent is unaccepted is still allowed and includes dataConsentAccepted: false
    const consentDisableRes = await sw.dispatchMessage(
      { action: 'WIDGET_SET_ENABLED', enabled: false },
      { frameId: 0, tab: { id: 11, url: 'https://example.com/page' }, url: 'https://example.com/page' }
    );
    assert.equal(consentDisableRes.error, undefined);
    assert.equal(consentDisableRes.dataConsentAccepted, false);

    // 7. PING returns dynamic manifest version (fallback 0.1.4)
    const pingRes = await sw.dispatchMessage({ action: 'PING' });
    assert.equal(pingRes.ok, true);
    assert.equal(pingRes.version, '0.1.4');
  } finally {
    globalThis.chrome = savedChrome;
  }
});
