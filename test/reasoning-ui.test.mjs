// WebMCP Translator Kit — Reasoning Level Popup UI Tests
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderReasoningSelect,
  getReasoningSelectValue,
  resolvePrimaryReasoningPatch,
  syncReasoningSelectsInDom,
  pickFavoriteReasoningOption
} from '../extension/src/popup/modules/reasoning-view.mjs';
import { createFallbackRow } from '../extension/src/popup/modules/fallback-rows.mjs';
import { createAutoSiteCard } from '../extension/src/popup/modules/rules-manager.mjs';
import { renderFavoritesView } from '../extension/src/popup/modules/favorites-view.mjs';
import { hydrateSettingsInputs } from '../extension/src/popup/modules/settings-controller.mjs';
import { collectCleanFallbacks, fallbacksChangedForPatch } from '../extension/src/popup/modules/state.mjs';
import { t, MESSAGES, SUPPORTED_UI_LOCALES } from '../extension/src/i18n.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', 'extension', 'src');
const readSrc = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

// --- Minimal fake DOM -------------------------------------------------------

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.value = '';
    this.textContent = '';
    this._innerHTML = '';
    this.listeners = {};
    this.attrs = {};
    this.className = '';
    this.id = '';
    this.title = '';
    this.disabled = false;
    this.dataset = {};
  }

  set innerHTML(v) {
    this._innerHTML = v;
    if (v === '') this.children.length = 0;
  }

  get innerHTML() {
    return this._innerHTML;
  }

  get options() {
    return this.children.filter((c) => c.tagName === 'OPTION');
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }

  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }

  dispatch(type) {
    (this.listeners[type] || []).forEach((fn) => fn({}));
  }
}

function makeFakeDocument() {
  const byId = new Map();
  const doc = {
    createElement: (tag) => new FakeEl(tag),
    getElementById: (id) => byId.get(id) || null,
    register: (el) => {
      if (el.id) byId.set(el.id, el);
      for (const child of el.children) doc.register(child);
    }
  };
  return doc;
}

function findById(el, id) {
  if (!el) return null;
  if (el.id === id) return el;
  for (const child of el.children || []) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function optionValues(selectEl) {
  return selectEl.options.map((o) => o.value);
}

const savedDocument = globalThis.document;
function installFakeDocument(doc) {
  globalThis.document = doc;
}
function restoreDocument() {
  if (savedDocument === undefined) delete globalThis.document;
  else globalThis.document = savedDocument;
}

// --- renderReasoningSelect --------------------------------------------------

test('reasoning-ui: non-locked model renders default option plus model-specific efforts', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    const value = renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'high', { currentUiLocale: 'en', t });
    assert.equal(value, 'high');
    assert.deepEqual(optionValues(selectEl), ['', 'low', 'high', 'max']);
    assert.equal(selectEl.options[0].textContent, 'Model default');
    assert.equal(selectEl.options[2].textContent, 'high');
    assert.equal(selectEl.disabled, false);

    const muse = renderReasoningSelect(selectEl, 'opencode-go/muse-ember-1.1', '', { currentUiLocale: 'en', t });
    assert.equal(muse, '');
    assert.deepEqual(optionValues(selectEl), ['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: locked suffix model renders a display-only option with its encoded effort and persists empty', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    assert.equal(renderReasoningSelect(selectEl, 'ag/gemini-4-hydrogen-low', '', { currentUiLocale: 'en', t }), '');
    assert.deepEqual(optionValues(selectEl), ['']);
    assert.equal(selectEl.options[0].textContent, 'Model default (low)');
    assert.equal(selectEl.disabled, true);

    // Stored/invalid effort never invents a persisted override for locked models.
    assert.equal(renderReasoningSelect(selectEl, 'ag/gemini-4-hydrogen-low', 'high', { currentUiLocale: 'en', t }), '');
    assert.equal(renderReasoningSelect(selectEl, 'ag/gemini-4-hydrogen-low', 'low', { currentUiLocale: 'en', t }), '');
    assert.deepEqual(optionValues(selectEl), ['']);

    assert.equal(renderReasoningSelect(selectEl, 'ag/gemini-3.1-pro-low', 'medium', { currentUiLocale: 'vi', t }), '');
    assert.equal(selectEl.options[0].textContent, 'Theo mặc định của model (low)');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: invalid stored effort resets to default; enum-valid effort survives without metadata', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'ultra', { currentUiLocale: 'en', t }), '');
    // Without /models metadata an enum-valid effort is preserved (and selectable)
    // so hydration/autosave cannot erase metadata-only presets.
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'minimal', { currentUiLocale: 'en', t }), 'minimal');
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'minimal', {
      currentUiLocale: 'en', t, modelInfo: { id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] }
    }), '');
    assert.equal(renderReasoningSelect(selectEl, 'do/glm-5.3-flash', 'max', { currentUiLocale: 'en', t }), 'max');
    assert.ok(optionValues(selectEl).includes('max'));
    assert.equal(renderReasoningSelect(selectEl, 'do/glm-5.3-flash', 'HIGH', { currentUiLocale: 'en', t }), 'high');
    // With real metadata that rejects max, it resets to default.
    assert.equal(renderReasoningSelect(selectEl, 'do/glm-5.3-flash', 'max', {
      currentUiLocale: 'en', t, modelInfo: { id: 'do/glm-5.3-flash', reasoningEfforts: ['low', 'high'] }
    }), '');
    assert.deepEqual(optionValues(selectEl), ['', 'low', 'high']);
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: switching models updates options and preserves a still-valid effort', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'high', { currentUiLocale: 'en', t });
    assert.deepEqual(optionValues(selectEl), ['', 'low', 'high', 'max']);

    const next = renderReasoningSelect(selectEl, '9router/cx/gpt-5.6-luna', selectEl.value, { currentUiLocale: 'en', t });
    assert.equal(next, 'high');
    assert.deepEqual(optionValues(selectEl), ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

    const locked = renderReasoningSelect(selectEl, 'gemini-4-hydrogen-medium', selectEl.value, { currentUiLocale: 'en', t });
    assert.equal(locked, '');
    assert.deepEqual(optionValues(selectEl), ['']);
    assert.equal(selectEl.options[0].textContent, 'Model default (medium)');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: renderReasoningSelect tolerates a missing select element', () => {
  assert.equal(renderReasoningSelect(null, 'do/glm-5.3-flash', 'high', { currentUiLocale: 'en', t }), '');
  assert.equal(renderReasoningSelect(undefined, 'do/glm-5.3-flash', 'high'), '');
});

test('reasoning-ui: getReasoningSelectValue prefers select value and normalizes fallback', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    renderReasoningSelect(selectEl, 'opencode-go/deepseek-v4.1-flash', 'max', { currentUiLocale: 'en', t });
    assert.equal(getReasoningSelectValue(selectEl, '', 'opencode-go/deepseek-v4.1-flash'), 'max');

    const emptySelect = doc.createElement('select');
    assert.equal(getReasoningSelectValue(emptySelect, 'high', 'opencode-go/deepseek-v4.1-flash'), 'high');
    const deepseekMeta = { id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] };
    assert.equal(getReasoningSelectValue(emptySelect, 'minimal', 'opencode-go/deepseek-v4.1-flash', deepseekMeta), '');
    assert.equal(getReasoningSelectValue(emptySelect, 'minimal', 'opencode-go/deepseek-v4.1-flash'), 'minimal');
    assert.equal(getReasoningSelectValue(null, 'low', 'gemini-4-hydrogen-low'), '');
    assert.equal(getReasoningSelectValue(null, 'high', 'gemini-4-hydrogen-low'), '');
  } finally {
    restoreDocument();
  }
});

// --- Fallback rows ----------------------------------------------------------

test('reasoning-ui: fallback row renders reasoning select and re-renders on model change', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const reasoningChanges = [];
    const modelChanges = [];
    const fb = { id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: '', reasoningEffort: 'high' };
    const row = createFallbackRow({
      fb,
      idx: 0,
      currentUiLocale: 'en',
      SVG_ICONS: { trash: '', eye: '', eyeOff: '' },
      t,
      onModelChange: (f, idx, model) => modelChanges.push([idx, model]),
      onReasoningChange: (f, idx, value) => reasoningChanges.push([idx, value])
    });
    doc.register(row);

    const reasoningSelect = findById(row, 'select-fallback-reasoning-0');
    assert.ok(reasoningSelect, 'fallback row must render #select-fallback-reasoning-0');
    assert.deepEqual(optionValues(reasoningSelect), ['', 'low', 'high', 'max']);
    assert.equal(reasoningSelect.value, 'high');
    assert.equal(fb.reasoningEffort, 'high');

    reasoningSelect.value = 'max';
    reasoningSelect.dispatch('change');
    assert.equal(fb.reasoningEffort, 'max');
    assert.deepEqual(reasoningChanges, [[0, 'max']]);

    const modelSelect = findById(row, 'select-fallback-0');
    assert.ok(modelSelect, 'fallback row must render #select-fallback-0');
    modelSelect.value = 'ag/gemini-4-hydrogen-low';
    modelSelect.dispatch('change');
    assert.equal(fb.model, 'ag/gemini-4-hydrogen-low');
    assert.deepEqual(optionValues(reasoningSelect), ['']);
    assert.equal(reasoningSelect.options[0].textContent, 'Model default (low)');
    assert.equal(fb.reasoningEffort, '');
    assert.deepEqual(modelChanges, [[0, 'ag/gemini-4-hydrogen-low']]);

    // Switching back restores the previously chosen effort for that model.
    modelSelect.value = 'opencode-go/deepseek-v4.1-flash';
    modelSelect.dispatch('change');
    assert.equal(fb.model, 'opencode-go/deepseek-v4.1-flash');
    assert.deepEqual(optionValues(reasoningSelect), ['', 'low', 'high', 'max']);
    assert.equal(reasoningSelect.value, 'max');
    assert.equal(fb.reasoningEffort, 'max');
  } finally {
    restoreDocument();
  }
});

// --- collectCleanFallbacks ---------------------------------------------------

test('reasoning-ui: collectCleanFallbacks includes reasoningEffort only when non-empty and valid', () => {
  const stubT = (loc, key, params) => (params ? `${key}:${params.index}` : key);
  const isSecure = () => true;

  const withEffort = collectCleanFallbacks({
    fallbacks: [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: '', reasoningEffort: 'high' }],
    doc: null,
    isSecureOrLoopbackBaseURL: isSecure,
    currentUiLocale: 'en',
    t: stubT,
    DEFAULT_MODEL: 'ag/gemini-3.1-pro-low'
  });
  assert.equal(withEffort.error, null);
  assert.equal(withEffort.fallbacks[0].reasoningEffort, 'high');

  const withoutEffort = collectCleanFallbacks({
    fallbacks: [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: '' }],
    doc: null,
    isSecureOrLoopbackBaseURL: isSecure,
    currentUiLocale: 'en',
    t: stubT,
    DEFAULT_MODEL: 'ag/gemini-3.1-pro-low'
  });
  assert.equal(withoutEffort.error, null);
  assert.ok(!('reasoningEffort' in withoutEffort.fallbacks[0]), 'empty effort must be omitted');

  const invalidEffort = collectCleanFallbacks({
    fallbacks: [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: '', reasoningEffort: 'minimal' }],
    doc: null,
    isSecureOrLoopbackBaseURL: isSecure,
    currentUiLocale: 'en',
    t: stubT,
    DEFAULT_MODEL: 'ag/gemini-3.1-pro-low',
    discoveredModels: [{ id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] }]
  });
  assert.ok(!('reasoningEffort' in invalidEffort.fallbacks[0]), 'unsupported effort must be omitted when metadata exists');
});

test('reasoning-ui: collectCleanFallbacks reads the row reasoning select when present', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const reasoningSelect = doc.createElement('select');
    reasoningSelect.id = 'select-fallback-reasoning-0';
    renderReasoningSelect(reasoningSelect, 'opencode-go/muse-ember-1.1', 'xhigh', { currentUiLocale: 'en', t });
    doc.register(reasoningSelect);

    const res = collectCleanFallbacks({
      fallbacks: [{ id: 'fb1', model: 'opencode-go/muse-ember-1.1', baseURL: '', reasoningEffort: '' }],
      doc,
      isSecureOrLoopbackBaseURL: () => true,
      currentUiLocale: 'en',
      t: (_loc, key) => key,
      DEFAULT_MODEL: 'ag/gemini-3.1-pro-low'
    });
    assert.equal(res.error, null);
    assert.equal(res.fallbacks[0].reasoningEffort, 'xhigh');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: collectCleanFallbacks keeps baseURL validation unchanged', () => {
  const res = collectCleanFallbacks({
    fallbacks: [{ id: 'fb1', model: 'do/glm-5.3-flash', baseURL: 'ftp://bad.example', reasoningEffort: 'high' }],
    doc: null,
    isSecureOrLoopbackBaseURL: () => true,
    currentUiLocale: 'en',
    t: (_loc, key, params) => (params ? `${key}:${params.index}` : key),
    DEFAULT_MODEL: 'ag/gemini-3.1-pro-low'
  });
  assert.equal(res.fallbacks, null);
  assert.ok(res.error && res.error.includes('err_fallback_base_url_invalid'));
});

test('reasoning-ui: syncReasoningSelectsInDom restores saved effort after browsing models and locks suffix models', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectReasoningEffort = doc.createElement('select');
    const selectModel = { value: 'opencode-go/muse-ember-1.1' };
    const savedSettings = { model: 'opencode-go/muse-ember-1.1', reasoningEffort: 'xhigh' };
    const sync = (discoveredModels = []) => syncReasoningSelectsInDom({
      selectReasoningEffort, selectModel, savedSettings, DEFAULT_MODEL: 'ag/gemini-3.1-pro-low', doc, currentUiLocale: 'en', t, discoveredModels
    });

    assert.equal(sync(), undefined);
    assert.equal(selectReasoningEffort.value, 'xhigh');
    selectReasoningEffort.value = 'high';

    // Switch to a generic model where high is still valid: preserves explicit value.
    selectModel.value = 'do/glm-5.3-flash';
    sync();
    assert.equal(selectReasoningEffort.value, 'high');

    // Switch to a model whose metadata rejects the value: resets to default.
    selectModel.value = 'opencode-go/deepseek-v4.1-flash';
    selectReasoningEffort.value = 'max';
    sync();
    selectModel.value = 'do/glm-5.3-flash';
    sync([{ id: 'do/glm-5.3-flash', reasoningEfforts: ['low', 'medium', 'high'] }]);
    assert.equal(selectReasoningEffort.value, '');

    // Switching back to the saved model restores its persisted effort.
    selectModel.value = 'opencode-go/muse-ember-1.1';
    sync();
    assert.equal(selectReasoningEffort.value, 'xhigh');

    // Locked model displays the encoded effort but keeps value '' (display-only).
    selectModel.value = 'gemini-4-hydrogen-low';
    sync();
    assert.equal(selectReasoningEffort.value, '');
    assert.equal(selectReasoningEffort.disabled, true);
    assert.equal(selectReasoningEffort.options[0].textContent, 'Model default (low)');

    // Patch resolver reports only real changes vs persisted baseline.
    selectModel.value = 'opencode-go/deepseek-v4.1-flash';
    selectReasoningEffort.value = '';
    const unchanged = resolvePrimaryReasoningPatch({ selectReasoningEffort, effectiveModel: 'opencode-go/muse-ember-1.1', savedSettings });
    assert.deepEqual(unchanged, { effort: '', changed: true });
    savedSettings.reasoningEffort = '';
    const clean = resolvePrimaryReasoningPatch({ selectReasoningEffort, effectiveModel: 'opencode-go/deepseek-v4.1-flash', savedSettings });
    assert.deepEqual(clean, { effort: '', changed: false });
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: renderReasoningSelect uses dynamic API metadata and default label', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    const modelInfo = { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] };
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/glm-5.3-flash', 'max', { currentUiLocale: 'en', t, modelInfo }), 'max');
    assert.deepEqual(optionValues(selectEl), ['', 'low', 'high', 'max']);
    assert.equal(selectEl.options[0].textContent, 'Model default');
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/glm-5.3-flash', 'medium', { currentUiLocale: 'en', t, modelInfo }), '');

    const withDefault = { id: 'gemini-4-hydrogen', reasoningEfforts: ['low', 'medium', 'high', 'xhigh'], reasoningDefault: 'high' };
    renderReasoningSelect(selectEl, 'gemini-4-hydrogen', '', { currentUiLocale: 'en', t, modelInfo: withDefault });
    assert.equal(selectEl.options[0].textContent, 'Model default (high)');

    const unsupported = { id: 'decision', reasoningSupported: false };
    renderReasoningSelect(selectEl, 'decision', 'high', { currentUiLocale: 'en', t, modelInfo: unsupported });
    assert.equal(selectEl.value, '');
    assert.equal(selectEl.disabled, true);
    assert.deepEqual(optionValues(selectEl), ['']);
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: syncReasoningSelectsInDom restores dynamically discovered effort metadata', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectReasoningEffort = doc.createElement('select');
    const selectModel = { value: 'opencode-go/glm-5.3-flash' };
    const savedSettings = { model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max' };
    const discoveredModels = [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }];

    // No metadata yet: saved enum-valid max must be preserved, not reset.
    syncReasoningSelectsInDom({
      selectReasoningEffort, selectModel, savedSettings, DEFAULT_MODEL: 'ag/gemini-3.1-pro-low', doc,
      currentUiLocale: 'en', t, discoveredModels: []
    });
    assert.equal(selectReasoningEffort.value, 'max');
    assert.ok(optionValues(selectReasoningEffort).includes('max'));

    // Dynamic metadata arrives later: options match the API list and max stays.
    syncReasoningSelectsInDom({
      selectReasoningEffort, selectModel, savedSettings, DEFAULT_MODEL: 'ag/gemini-3.1-pro-low', doc,
      currentUiLocale: 'en', t, discoveredModels
    });
    assert.deepEqual(optionValues(selectReasoningEffort), ['', 'low', 'high', 'max']);
    assert.equal(selectReasoningEffort.value, 'max');

    // Metadata that rejects max resets it to model default.
    syncReasoningSelectsInDom({
      selectReasoningEffort, selectModel, savedSettings, DEFAULT_MODEL: 'ag/gemini-3.1-pro-low', doc,
      currentUiLocale: 'en', t, discoveredModels: [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high'] }]
    });
    assert.equal(selectReasoningEffort.value, '');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: hydration without metadata keeps saved primary effort unchanged in patch', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    assert.equal(renderReasoningSelect(selectEl, 'opencode-go/glm-5.3-flash', 'max', { currentUiLocale: 'en', t }), 'max');
    const patch = resolvePrimaryReasoningPatch({
      selectReasoningEffort: selectEl,
      effectiveModel: 'opencode-go/glm-5.3-flash',
      savedSettings: { model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max' },
      discoveredModels: []
    });
    assert.deepEqual(patch, { effort: 'max', changed: false });
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: pickFavoriteReasoningOption applies valid favorite presets only', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const selectEl = doc.createElement('select');
    const discovered = [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }];
    renderReasoningSelect(selectEl, 'opencode-go/glm-5.3-flash', '', { currentUiLocale: 'en', t, modelInfo: discovered[0] });
    assert.equal(pickFavoriteReasoningOption(selectEl, 'opencode-go/glm-5.3-flash', 'max', discovered), 'max');
    assert.equal(selectEl.value, 'max');
    assert.equal(pickFavoriteReasoningOption(selectEl, 'opencode-go/glm-5.3-flash', 'minimal', discovered), '');
    assert.equal(selectEl.value, 'max');
    assert.equal(pickFavoriteReasoningOption(selectEl, 'opencode-go/glm-5.3-flash', 'max', []), 'max');
    assert.equal(selectEl.value, 'max');
    // Real browsers expose HTMLSelectElement.options as an array-like collection.
    const arrayLikeSelect = { value: '', options: { 0: { value: 'max' }, length: 1 } };
    assert.equal(pickFavoriteReasoningOption(arrayLikeSelect, 'opencode-go/glm-5.3-flash', 'max', discovered), 'max');
    assert.equal(arrayLikeSelect.value, 'max');

    // Without metadata, a favorite preset outside the static table is appended
    // and selected rather than silently dropped.
    const noMetaSelect = doc.createElement('select');
    renderReasoningSelect(noMetaSelect, 'opencode-go/glm-5.3-flash', '', { currentUiLocale: 'en', t });
    assert.ok(!optionValues(noMetaSelect).includes('max'));
    assert.equal(pickFavoriteReasoningOption(noMetaSelect, 'opencode-go/glm-5.3-flash', 'max', []), 'max');
    assert.equal(noMetaSelect.value, 'max');
    assert.ok(optionValues(noMetaSelect).includes('max'));
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: auto-site card exposes reasoning select with inheritance, dynamic options, and favorite presets', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const discoveredModels = [
      { id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] },
      { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }
    ];
    const site = {
      origin: 'https://site.example', mode: 'inherit', autoStart: true,
      sourceLanguage: null, targetLanguage: null, model: null
    };
    const modelChanges = [];
    const reasoningChanges = [];
    const populateSelect = (sel, selectedVal, opts = {}) => {
      sel.innerHTML = '';
      for (const id of ['', 'opencode-go/glm-5.3-flash', 'opencode-go/deepseek-v4.1-flash']) {
        const opt = doc.createElement('option');
        opt.value = id;
        opt.textContent = id === '' ? (opts.emptyLabel || '') : id;
        sel.appendChild(opt);
      }
      sel.value = selectedVal || '';
    };
    const card = createAutoSiteCard({
      site, idx: 0, currentUiLocale: 'en',
      SVG_ICONS: { power: '', trash: '' },
      SOURCE_LANGS: [{ code: 'auto' }], TARGET_LANGS: [{ code: 'vi' }],
      getLanguageLabel: (l) => l.code,
      populateSelect, primaryFavorites: () => [],
      primaryModel: 'opencode-go/deepseek-v4.1-flash',
      discoveredModels,
      getFavoriteReasoning: (modelId) => (modelId === 'opencode-go/glm-5.3-flash' ? 'max' : ''),
      t,
      onModelChange: (s, m) => modelChanges.push(m),
      onReasoningChange: (s, v) => reasoningChanges.push(v)
    });
    doc.register(card);

    const modelSelect = findById(card, 'select-site-model-0');
    const reasoningSelect = findById(card, 'select-site-reasoning-0');
    assert.ok(modelSelect && reasoningSelect, 'auto site must render model and reasoning selects');
    assert.deepEqual(optionValues(reasoningSelect), ['', 'low', 'high', 'max']);
    assert.equal(reasoningSelect.options[0].textContent, 'Same as global');
    assert.equal(reasoningSelect.value, '');

    modelSelect.value = 'opencode-go/glm-5.3-flash';
    modelSelect.dispatch('change');
    assert.equal(site.model, 'opencode-go/glm-5.3-flash');
    assert.equal(site.reasoningEffort, 'max', 'favorite preset applies when choosing site model');
    assert.equal(reasoningSelect.value, 'max');
    assert.equal(reasoningSelect.options[0].textContent, 'Model default');
    assert.deepEqual(modelChanges, ['opencode-go/glm-5.3-flash']);

    reasoningSelect.value = 'high';
    reasoningSelect.dispatch('change');
    assert.equal(site.reasoningEffort, 'high');
    assert.deepEqual(reasoningChanges, ['high']);

    modelSelect.value = '';
    modelSelect.dispatch('change');
    assert.equal(site.model, null);
    assert.equal(site.reasoningEffort, null);
    assert.equal(reasoningSelect.value, '');
    assert.equal(reasoningSelect.options[0].textContent, 'Same as global');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: auto-site initial render preserves stored effort when metadata is not loaded yet', () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const populateSelect = (sel, selectedVal) => {
      sel.innerHTML = '';
      for (const id of ['', 'opencode-go/glm-5.3-flash', 'opencode-go/deepseek-v4.1-flash']) {
        const opt = doc.createElement('option');
        opt.value = id;
        opt.textContent = id;
        sel.appendChild(opt);
      }
      sel.value = selectedVal || '';
    };
    const baseArgs = {
      idx: 0, currentUiLocale: 'en',
      SVG_ICONS: { power: '', trash: '' },
      SOURCE_LANGS: [{ code: 'auto' }], TARGET_LANGS: [{ code: 'vi' }],
      getLanguageLabel: (l) => l.code,
      populateSelect, primaryFavorites: () => [],
      primaryModel: 'opencode-go/deepseek-v4.1-flash',
      getFavoriteReasoning: () => '', t
    };
    const site = {
      origin: 'https://site.example', mode: 'inherit', autoStart: true,
      sourceLanguage: null, targetLanguage: null,
      model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max'
    };
    const card = createAutoSiteCard({ ...baseArgs, site, discoveredModels: [] });
    doc.register(card);
    assert.equal(site.reasoningEffort, 'max', 'initial render must not erase metadata-only stored effort');

    const cardWithMeta = createAutoSiteCard({
      ...baseArgs,
      site: { ...site },
      discoveredModels: [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }]
    });
    doc.register(cardWithMeta);
    const select = findById(cardWithMeta, 'select-site-reasoning-0');
    assert.deepEqual(optionValues(select), ['', 'low', 'high', 'max']);
    assert.equal(select.value, 'max');

    // Inheriting sites annotate the actual global effort, not the model default.
    const inheritSite = {
      origin: 'https://inherit.example', mode: 'inherit', autoStart: true,
      sourceLanguage: null, targetLanguage: null, model: null
    };
    const inheritCard = createAutoSiteCard({
      ...baseArgs,
      site: inheritSite,
      primaryReasoningEffort: 'low',
      discoveredModels: [{ id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high'], reasoningDefault: 'high' }]
    });
    doc.register(inheritCard);
    const inheritSelect = findById(inheritCard, 'select-site-reasoning-0');
    assert.equal(inheritSelect.options[0].textContent, 'Same as global (low)');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: favorites rows render reasoning presets and save changes atomically', async () => {
  const doc = makeFakeDocument();
  installFakeDocument(doc);
  try {
    const favoritesList = doc.createElement('div');
    const selectAddFavorite = doc.createElement('select');
    const configMessageFavorites = doc.createElement('span');
    const favoriteReasoningMap = { 'opencode-go/deepseek-v4.1-flash': 'high' };
    const saved = [];
    let failNext = false;
    renderFavoritesView({
      favoritesList,
      favoritesCountBadge: null,
      favoritesSectionTitle: null,
      favoritesEmptyHint: null,
      selectAddFavorite,
      btnAddFavorite: null,
      favoritesAddHint: null,
      configMessageFavorites,
      scopeKey: 'http://localhost:8080/v1',
      bucket: ['opencode-go/deepseek-v4.1-flash', 'opencode-go/glm-5.3-flash'],
      availableModels: [],
      recommendedModels: [],
      favoriteReasoningMap,
      discoveredModels: [
        { id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] },
        { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }
      ],
      currentUiLocale: 'en', SVG_ICONS: { trash: '' }, t,
      setConfigMsg: (el, msg) => { configMessageFavorites.textContent = msg; },
      saveFavoriteToggle: async () => [],
      saveFavoriteReasoning: async (modelId, effort) => {
        if (failNext) throw new Error('save failed');
        saved.push({ modelId, effort });
      },
      onAfterChange: () => {}
    });
    doc.register(favoritesList);
    const select0 = findById(favoritesList, 'select-favorite-reasoning-0');
    const select1 = findById(favoritesList, 'select-favorite-reasoning-1');
    assert.ok(select0 && select1, 'favorite rows must expose reasoning selects');
    assert.deepEqual(optionValues(select0), ['', 'low', 'high', 'max']);
    assert.equal(select0.value, 'high');
    assert.equal(select1.value, '');

    select0.value = 'max';
    select0.dispatch('change');
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(saved, [{ modelId: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }]);
    assert.equal(favoriteReasoningMap['opencode-go/deepseek-v4.1-flash'], 'max');

    failNext = true;
    select1.value = 'high';
    select1.dispatch('change');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(select1.value, '');
    assert.equal(configMessageFavorites.textContent, 'save failed');
  } finally {
    restoreDocument();
  }
});

test('reasoning-ui: fallbacksChangedForPatch ignores equivalent fallback shapes', () => {
  assert.equal(
    fallbacksChangedForPatch(
      [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: undefined, reasoningEffort: 'high' }],
      [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', reasoningEffort: 'high' }]
    ),
    false
  );
  assert.equal(
    fallbacksChangedForPatch(
      [{ id: 'fb1', model: 'opencode-go/muse-ember-1.1', baseURL: '', reasoningEffort: 'xhigh' }],
      [{ id: 'fb1', model: 'opencode-go/deepseek-v4.1-flash', baseURL: '', reasoningEffort: 'high' }]
    ),
    true
  );
  assert.equal(fallbacksChangedForPatch([], undefined), false);
});

// --- Source wiring ------------------------------------------------------------

test('reasoning-ui: popup.html exposes the primary reasoning select with i18n attributes', () => {
  const html = readSrc('popup.html');
  assert.ok(html.includes('id="select-reasoning-effort"'));
  assert.ok(html.includes('for="select-reasoning-effort"'));
  assert.ok(html.includes('id="label-reasoning-effort"'));
  assert.ok(html.includes('data-i18n="conn_reasoning_label"'));
  assert.ok(html.includes('data-i18n="conn_reasoning_default"'));
  assert.ok(html.includes('data-i18n-aria-label="conn_reasoning_select_aria"'));
  assert.ok(html.includes('data-i18n-title="conn_reasoning_select_title"'));
  // Reasoning group sits inside the primary connect card, after the model select.
  const cardIdx = html.indexOf('primary-connect-card');
  const modelIdx = html.indexOf('id="select-model"');
  const reasoningIdx = html.indexOf('id="select-reasoning-effort"');
  assert.ok(cardIdx > 0 && modelIdx > cardIdx && reasoningIdx > modelIdx);
});

test('reasoning-ui: elements, fallback-rows, state and settings-controller are wired', () => {
  const elementsSrc = readSrc('popup/modules/elements.mjs');
  assert.ok(elementsSrc.includes("selectReasoningEffort: byId('select-reasoning-effort')"));

  const fallbackSrc = readSrc('popup/modules/fallback-rows.mjs');
  assert.ok(fallbackSrc.includes('select-fallback-reasoning-${idx}'));
  assert.ok(fallbackSrc.includes('renderReasoningSelect'));
  assert.ok(fallbackSrc.includes('onReasoningChange'));
  assert.ok(fallbackSrc.includes('conn_fallback_reasoning_aria'));

  const stateSrc = readSrc('popup/modules/state.mjs');
  assert.ok(stateSrc.includes('select-fallback-reasoning-${i}'));
  assert.ok(stateSrc.includes('if (effort) entry.reasoningEffort = effort'));

  const settingsSrc = readSrc('popup/modules/settings-controller.mjs');
  assert.ok(settingsSrc.includes('onReasoningEffortChange'));
  assert.ok(settingsSrc.includes('selectReasoningEffort'));
});

test('reasoning-ui: popup.js syncs reasoning selects and persists reasoningEffort in the patch', () => {
  const popupSrc = readSrc('popup.js');
  assert.ok(popupSrc.includes('selectReasoningEffort'));
  assert.ok(popupSrc.includes('syncReasoningSelectsInDom'));
  assert.ok(popupSrc.includes('resolvePrimaryReasoningPatch'));
  assert.ok(popupSrc.includes('patch.reasoningEffort = reasoningPatch.effort'));
  assert.ok(popupSrc.includes('fallbacksChangedForPatch'));
  assert.ok(popupSrc.includes('onReasoningChange'));
  assert.ok(popupSrc.includes('pickFavoriteReasoningOption'));
  assert.ok(popupSrc.includes('getFavoriteReasoningForModel(selectModel.value)'));
  assert.ok(popupSrc.includes('favoriteReasoningByBaseURL'));
  assert.ok(popupSrc.includes('renderAutoSites()'));
  assert.ok(popupSrc.includes('pickedFavoriteEffort'));
  // Sync runs as part of renderAllModelDropdowns so model/locale changes refresh options.
  const renderAllIdx = popupSrc.indexOf('function renderAllModelDropdowns()');
  const syncIdx = popupSrc.indexOf('syncReasoningSelectsInDom', renderAllIdx);
  assert.ok(renderAllIdx > 0 && syncIdx > renderAllIdx);
  // Re-rendering auto sites preserves an open add-site draft.
  const autoSitesSrc = readSrc('popup/modules/auto-sites-controller.mjs');
  assert.ok(autoSitesSrc.includes("querySelector('.auto-site-draft')"));
  assert.ok(autoSitesSrc.includes('autoSitesList.prepend(draft)'));
});

// --- Locales ------------------------------------------------------------------

test('reasoning-ui: all 7 locales carry the new reasoning keys with placeholder parity', () => {
  const keys = [
    'conn_reasoning_label',
    'conn_reasoning_select_aria',
    'conn_reasoning_select_title',
    'conn_reasoning_default',
    'conn_fallback_reasoning_aria'
  ];
  assert.equal(SUPPORTED_UI_LOCALES.length, 7);
  for (const locale of SUPPORTED_UI_LOCALES) {
    for (const key of keys) {
      assert.equal(typeof MESSAGES[locale][key], 'string', `${locale}.${key} must exist`);
      assert.ok(MESSAGES[locale][key].length > 0, `${locale}.${key} must not be empty`);
    }
    assert.ok(MESSAGES[locale].conn_fallback_reasoning_aria.includes('{index}'), `${locale} fallback aria must keep {index}`);
  }
  assert.equal(MESSAGES.vi.conn_reasoning_label, 'Mức độ suy luận');
  assert.equal(MESSAGES.en.conn_reasoning_label, 'Reasoning level');
  assert.equal(MESSAGES.vi.conn_reasoning_default, 'Theo mặc định của model');
  assert.equal(MESSAGES.en.conn_reasoning_default, 'Model default');
  assert.equal(t('en', 'conn_fallback_reasoning_aria', { index: 2 }), 'Reasoning level for fallback model 2');
});

test('reasoning-ui: saved-key hydration keeps data-i18n attrs aligned with stored state', () => {
  const keyAttrs = {};
  const inputAttrs = {};
  const keyStatusIndicator = { textContent: '', setAttribute: (k, v) => { keyAttrs[k] = v; } };
  const inputApiKey = { value: '', placeholder: '', setAttribute: (k, v) => { inputAttrs[k] = v; } };
  const baseOpts = {
    SOURCE_LANGS: [{ code: 'auto' }], TARGET_LANGS: [{ code: 'vi' }], DEFAULT_MODEL: 'gpt-4o',
    inputBaseUrl: null, selectSrcLang: null, selectTgtLang: null,
    checkboxWidgetVisible: null, checkboxWidgetVisibleAppearance: null, checkboxFavoritesOnly: null,
    inputRateTab: null, inputRateSite: null, inputRateConcurrency: null,
    keyStatusIndicator, inputApiKey, selectReasoningEffort: null, discoveredModels: [],
    currentUiLocale: 'vi', t
  };
  hydrateSettingsInputs({ baseURL: 'http://localhost:8080/v1', sourceLanguage: 'auto', targetLanguage: 'vi' }, { ...baseOpts, hasStoredKey: true });
  assert.equal(keyStatusIndicator.textContent, t('vi', 'conn_key_stored'));
  assert.equal(keyAttrs['data-i18n'], 'conn_key_stored');
  assert.equal(inputApiKey.placeholder, t('vi', 'conn_key_placeholder_saved'));
  assert.equal(inputAttrs['data-i18n-placeholder'], 'conn_key_placeholder_saved');

  hydrateSettingsInputs({ baseURL: 'http://localhost:8080/v1', sourceLanguage: 'auto', targetLanguage: 'vi' }, { ...baseOpts, hasStoredKey: false });
  assert.equal(keyStatusIndicator.textContent, t('vi', 'conn_key_not_stored'));
  assert.equal(keyAttrs['data-i18n'], 'conn_key_not_stored');
  assert.equal(inputAttrs['data-i18n-placeholder'], 'conn_api_key_placeholder');
});
