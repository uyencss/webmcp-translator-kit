// WebMCP Translator Kit — Reasoning Effort SW Integration Tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateSettings, CURRENT_DATA_CONSENT_VERSION } from '../extension/src/settings.mjs';

const ORIGIN = 'http://127.0.0.1:8091';
const TAB_URL = `${ORIGIN}/page.html`;
const BASE_URL = 'http://127.0.0.1:8090/v1';

function makeChromeStub(store, permState = { granted: true }) {
  const area = (bucket) => ({
    get: async (keys) => {
      if (keys === null || keys === undefined) return { ...bucket };
      if (typeof keys === 'string') return keys in bucket ? { [keys]: bucket[keys] } : {};
      const list = Array.isArray(keys) ? keys : Object.keys(keys || {});
      const out = {};
      for (const k of list) if (k in bucket) out[k] = bucket[k];
      return out;
    },
    set: async (obj) => { Object.assign(bucket, obj); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete bucket[k]; },
    setAccessLevel: async () => {},
    getAccessLevel: async () => 'TRUSTED_CONTEXTS'
  });
  return {
    storage: { local: area(store.local), session: area(store.session), onChanged: { addListener() {} } },
    tabs: {
      sendMessage: async () => ({}),
      query: async () => [],
      get: async (id) => ({ id, url: TAB_URL }),
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} }
    },
    runtime: {
      id: 'test-reasoning-sw',
      lastError: null,
      getManifest: () => ({ version: '0.1.8' }),
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      sendMessage: async () => ({})
    },
    permissions: {
      contains: async () => permState.granted,
      request: async () => permState.granted,
      onRemoved: { addListener() {} }
    },
    scripting: {
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      getRegisteredContentScripts: async () => [],
      executeScript: async () => [{}]
    }
  };
}

function baseSettings(over = {}) {
  return migrateSettings({
    version: 10,
    baseURL: BASE_URL,
    model: 'opencode-go/deepseek-v4.1-flash',
    reasoningEffort: 'high',
    fallbacks: [{ id: 'fb1', model: 'opencode-go/muse-ember-1.1', reasoningEffort: 'low' }],
    cacheEnabled: false,
    dataConsent: {
      version: CURRENT_DATA_CONSENT_VERSION,
      acceptedAt: '2026-12-18T00:00:00.000Z'
    },
    ...over
  });
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadSwWith(store) {
  const savedChrome = globalThis.chrome;
  const savedSelf = globalThis.self;
  globalThis.chrome = makeChromeStub(store);
  globalThis.self = globalThis;
  try {
    await import(`../extension/src/sw.js?reasoning-sw=${Date.now()}-${Math.random()}`);
    const sw = globalThis.__translatorSw;
    assert.ok(sw && typeof sw.dispatchMessage === 'function', 'SW test hook must exist');
    sw._setTestMode(true);
    sw._setTestPermission(ORIGIN, true);
    sw._registerTestTab(101, TAB_URL);
    return { sw, restore() {
      if (savedChrome === undefined) delete globalThis.chrome; else globalThis.chrome = savedChrome;
      if (savedSelf === undefined) delete globalThis.self; else globalThis.self = savedSelf;
    } };
  } catch (err) {
    if (savedChrome === undefined) delete globalThis.chrome; else globalThis.chrome = savedChrome;
    if (savedSelf === undefined) delete globalThis.self; else globalThis.self = savedSelf;
    throw err;
  }
}

const POPUP_SENDER = { url: 'chrome-extension://test-reasoning-sw/popup.html' };
const CONTENT_SENDER = { frameId: 0, tab: { id: 101, url: TAB_URL }, url: TAB_URL };

test('reasoning-sw: effort-only SAVE_SETTINGS bumps configRevision and persists; fallback effort change also bumps', async () => {
  const store = {
    local: {
      settings: baseSettings({ reasoningEffort: '', fallbacks: [{ id: 'fb1', model: 'opencode-go/muse-ember-1.1' }] }),
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const before = await sw.dispatchMessage({ action: 'GET_SETTINGS' }, POPUP_SENDER);
    assert.equal(before.error, undefined);
    const rev0 = before.configRevision;

    const saveEffort = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { reasoningEffort: 'high' }
    }, POPUP_SENDER);
    assert.equal(saveEffort.error, undefined);
    assert.ok(saveEffort.configRevision > rev0, 'effort-only change must bump configRevision');
    assert.equal(store.local.settings.reasoningEffort, 'high');

    const saveFbEffort = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { fallbacks: [{ id: 'fb1', model: 'opencode-go/muse-ember-1.1', reasoningEffort: 'xhigh' }] }
    }, POPUP_SENDER);
    assert.equal(saveFbEffort.error, undefined);
    assert.ok(saveFbEffort.configRevision > saveEffort.configRevision, 'fallback effort change must bump configRevision');
    assert.equal(store.local.settings.fallbacks[0].reasoningEffort, 'xhigh');
  } finally {
    restore();
  }
});

test('reasoning-sw: locked model effort stays empty on save and never triggers a config bump', async () => {
  const store = {
    local: {
      settings: baseSettings({
        model: 'ag/gemini-3.1-pro-low',
        reasoningEffort: '',
        fallbacks: [{ id: 'fb1', model: 'ag/gemini-4-hydrogen-low', reasoningEffort: 'low' }]
      }),
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const before = await sw.dispatchMessage({ action: 'GET_SETTINGS' }, POPUP_SENDER);
    assert.equal(store.local.settings.fallbacks[0].reasoningEffort, undefined, 'locked fallback effort must be dropped');
    assert.equal(store.local.settings.reasoningEffort, '');

    const saved = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { theme: 'light' }
    }, POPUP_SENDER);
    assert.equal(saved.error, undefined);
    assert.equal(saved.configRevision, before.configRevision, 'passive save on locked model must not bump revision');
    assert.equal(store.local.settings.reasoningEffort, '');
  } finally {
    restore();
  }
});

test('reasoning-sw: dynamically discovered model metadata persists and forwards API-only effort values', async () => {
  const base = baseSettings({
    model: 'opencode-go/glm-5.3-flash',
    reasoningEffort: '',
    fallbacks: []
  });
  const store = {
    local: {
      settings: { ...base, reasoningEffort: 'max' },
      modelListCache: {
        baseURL: BASE_URL,
        models: [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }]
      },
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const got = await sw.dispatchMessage({ action: 'GET_SETTINGS' }, POPUP_SENDER);
    assert.equal(got.settings.reasoningEffort, 'max', 'cached API metadata must preserve max for glm-5.3-flash');
    const saved = await sw.dispatchMessage({ action: 'SAVE_SETTINGS', settings: { theme: 'light' } }, POPUP_SENDER);
    assert.equal(saved.error, undefined);
    assert.equal(store.local.settings.reasoningEffort, 'max');

    const calls = [];
    sw._setTranslateBatchForTest(async (input) => {
      calls.push({ model: input.model, reasoningEffort: input.reasoningEffort });
      return { results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: 'vi:ok' })) };
    });
    const res = await sw.dispatchMessage({
      action: 'TRANSLATE_BATCH',
      epoch: 1,
      payload: {
        items: [{ id: 'i1', text: 'Hello', revision: 0 }],
        sourceLanguage: 'en',
        targetLanguage: 'vi',
        model: 'opencode-go/glm-5.3-flash'
      }
    }, CONTENT_SENDER);
    assert.equal(res.error, undefined, JSON.stringify(res.error));
    assert.deepEqual(calls, [{ model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max' }]);
  } finally {
    sw._setTranslateBatchForTest(null);
    restore();
  }
});

test('reasoning-sw: per-site autoTranslateSites reasoningEffort overrides primary effort for that origin', async () => {
  const store = {
    local: {
      settings: baseSettings({
        model: 'opencode-go/deepseek-v4.1-flash',
        reasoningEffort: 'high',
        fallbacks: [],
        autoTranslateSites: [
          { origin: ORIGIN, mode: 'inherit', autoStart: true, reasoningEffort: 'max' },
          { origin: 'https://other.example', mode: 'inherit', autoStart: true }
        ]
      }),
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const calls = [];
    sw._setTranslateBatchForTest(async (input) => {
      calls.push({ model: input.model, reasoningEffort: input.reasoningEffort });
      return { results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: 'vi:ok' })) };
    });
    const res = await sw.dispatchMessage({
      action: 'TRANSLATE_BATCH',
      epoch: 1,
      payload: {
        items: [{ id: 'i1', text: 'Hello', revision: 0 }],
        sourceLanguage: 'en',
        targetLanguage: 'vi',
        model: 'opencode-go/deepseek-v4.1-flash'
      }
    }, CONTENT_SENDER);
    assert.equal(res.error, undefined, JSON.stringify(res.error));
    assert.deepEqual(calls, [{ model: 'opencode-go/deepseek-v4.1-flash', reasoningEffort: 'max' }]);
    assert.equal(store.local.settings.reasoningEffort, 'high', 'global setting must remain untouched');
  } finally {
    sw._setTranslateBatchForTest(null);
    restore();
  }
});

test('reasoning-sw: favoriteToggle persists per-favorite reasoning presets and cleans them up', async () => {
  const store = {
    local: {
      settings: baseSettings({ fallbacks: [], favoriteModels: [], favoriteModelsByBaseURL: {} }),
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const add = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: true, reasoningEffort: 'max' } }
    }, POPUP_SENDER);
    assert.equal(add.error, undefined, JSON.stringify(add.error));
    assert.equal(add.favoriteToggle.reasoningEfforts['opencode-go/deepseek-v4.1-flash'], 'max');
    assert.equal(store.local.settings.favoriteReasoningByBaseURL[BASE_URL]['opencode-go/deepseek-v4.1-flash'], 'max');

    const update = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: true, reasoningEffort: 'low' } }
    }, POPUP_SENDER);
    assert.equal(update.error, undefined);
    assert.equal(store.local.settings.favoriteReasoningByBaseURL[BASE_URL]['opencode-go/deepseek-v4.1-flash'], 'low');

    const bad = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: true, reasoningEffort: 'ultra' } }
    }, POPUP_SENDER);
    assert.ok(bad && bad.error, 'invalid preset must be rejected');
    assert.equal(bad.error.code, 'INVALID_SCHEMA');
    assert.ok(bad.error.details.schemaErrors.some((e) => e.includes('favoriteToggle.reasoningEffort')));

    const clear = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: true, reasoningEffort: '' } }
    }, POPUP_SENDER);
    assert.equal(clear.error, undefined);
    assert.equal('opencode-go/deepseek-v4.1-flash' in (store.local.settings.favoriteReasoningByBaseURL[BASE_URL] || {}), false);

    await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: true, reasoningEffort: 'high' } }
    }, POPUP_SENDER);
    const remove = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'opencode-go/deepseek-v4.1-flash', favorite: false } }
    }, POPUP_SENDER);
    assert.equal(remove.error, undefined);
    assert.deepEqual(remove.favoriteToggle.favorites, []);
    assert.deepEqual(remove.favoriteToggle.reasoningEfforts, {});
    assert.deepEqual(store.local.settings.favoriteReasoningByBaseURL, {});
  } finally {
    restore();
  }
});

test('reasoning-sw: favoriteToggle response reflects migration pruning when metadata rejects effort', async () => {
  const store = {
    local: {
      settings: baseSettings({ fallbacks: [], favoriteModels: [], favoriteModelsByBaseURL: {} }),
      modelListCache: {
        baseURL: BASE_URL,
        models: [{ id: 'gpt-4o', reasoningEfforts: ['low', 'medium', 'high'] }]
      },
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const add = await sw.dispatchMessage({
      action: 'SAVE_SETTINGS',
      settings: { favoriteToggle: { scopeKey: BASE_URL, model: 'gpt-4o', favorite: true, reasoningEffort: 'max' } }
    }, POPUP_SENDER);
    assert.equal(add.error, undefined, JSON.stringify(add.error));
    assert.deepEqual(add.favoriteToggle.favorites, ['gpt-4o']);
    assert.deepEqual(add.favoriteToggle.reasoningEfforts, {}, 'response must match persisted post-migration state');
    assert.deepEqual(store.local.settings.favoriteReasoningByBaseURL, {});
  } finally {
    restore();
  }
});

test('reasoning-sw: TRANSLATE_BATCH forwards primary effort and each fallback effort', async () => {
  const store = {
    local: {
      settings: baseSettings(),
      sites: { [ORIGIN]: { createdAt: 1 } },
      api_key: 'sk-test'
    },
    session: {}
  };
  const { sw, restore } = await loadSwWith(store);
  try {
    const calls = [];
    sw._setTranslateBatchForTest(async (input) => {
      calls.push({ model: input.model, reasoningEffort: input.reasoningEffort });
      if (input.model === 'opencode-go/deepseek-v4.1-flash') {
        return { error: { code: 'HTTP_5xx', message: 'primary failed', retryable: false } };
      }
      return {
        results: input.items.map((it) => ({ id: it.id, revision: it.revision, text: `vi:${it.text}` }))
      };
    });

    const res = await sw.dispatchMessage({
      action: 'TRANSLATE_BATCH',
      epoch: 1,
      payload: {
        items: [{ id: 'item-1', text: 'Hello', revision: 0 }],
        sourceLanguage: 'en',
        targetLanguage: 'vi',
        model: 'opencode-go/deepseek-v4.1-flash'
      }
    }, CONTENT_SENDER);
    await delay(20);

    assert.equal(res.error, undefined, JSON.stringify(res.error));
    assert.deepEqual(calls, [
      { model: 'opencode-go/deepseek-v4.1-flash', reasoningEffort: 'high' },
      { model: 'opencode-go/muse-ember-1.1', reasoningEffort: 'low' }
    ]);
    assert.equal(res.results?.[0]?.text, 'vi:Hello');
  } finally {
    sw._setTranslateBatchForTest(null);
    restore();
  }
});
