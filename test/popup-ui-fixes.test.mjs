// WebMCP Translator Kit — Popup UI/UX, Log Modal & Logic Regression Tests
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  deduplicateLogEntries,
  isRetryableLogCode,
  renderLogEntryItem
} from '../extension/src/popup/modules/log-view.mjs';
import { handleAddFavoriteAction } from '../extension/src/popup/modules/favorites-view.mjs';
import { createAutoSiteCallbacks } from '../extension/src/popup/modules/auto-sites-controller.mjs';
import { evaluateActionReadinessHelper } from '../extension/src/popup/modules/tab-readiness.mjs';
import { renderLocalizedElements } from '../extension/src/popup/modules/theme-manager.mjs';
import { handleTranslatePage } from '../extension/src/popup/modules/page-actions.mjs';
import { formatDetail } from '../extension/src/popup/modules/telemetry.mjs';
import { removeFallbackEntry } from '../extension/src/popup/modules/log-modal-controller.mjs';
import { setupModalAndMenuTriggers } from '../extension/src/popup/modules/modal.mjs';
import { MESSAGES, SUPPORTED_UI_LOCALES, t } from '../extension/src/i18n.mjs';
import { CURRENT_DATA_CONSENT_VERSION } from '../extension/src/settings.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.resolve(__dirname, '../extension/src');

const popupHtml = fs.readFileSync(path.join(srcDir, 'popup.html'), 'utf8');
const popupJs = fs.readFileSync(path.join(srcDir, 'popup.js'), 'utf8');
const popupCss = fs.readFileSync(path.join(srcDir, 'popup.css'), 'utf8');
const pageActionsJs = fs.readFileSync(path.join(srcDir, 'popup/modules/page-actions.mjs'), 'utf8');
const autoSitesJs = fs.readFileSync(path.join(srcDir, 'popup/modules/auto-sites-controller.mjs'), 'utf8');

// ============================================================================
// 1. UI/UX P0: Modal Focus Ring, Log Card Layout, Escape preventDefault
// ============================================================================

test('Popup UI P0: modal panels use tabindex="-1" and suppress harsh focus outline', () => {
  for (const id of ['tabpanel-config', 'tabpanel-log', 'tabpanel-consent']) {
    const start = popupHtml.indexOf(`id="${id}"`);
    assert.ok(start !== -1, `Must find #${id}`);
    const tagEnd = popupHtml.indexOf('>', start);
    const tag = popupHtml.slice(popupHtml.lastIndexOf('<', start), tagEnd + 1);
    assert.ok(tag.includes('tabindex="-1"'), `#${id} must use tabindex="-1" to avoid mouse/Tab focus outline`);
    assert.ok(!tag.includes('tabindex="0"'), `#${id} must not use tabindex="0"`);
  }

  assert.match(popupCss, /\.tab-panel:focus\s*\{[^}]*outline:\s*none;/);
  assert.match(popupCss, /\.modal-body:focus\s*\{[^}]*outline:\s*none;/);
  assert.match(popupCss, /\.log-list:focus\s*\{[^}]*outline:\s*none;/);
  assert.match(popupCss, /\.modal-close-btn:focus-visible\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--accent-ring\);/);
  assert.match(popupCss, /\.log-retry-btn:focus-visible\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--accent-ring\);/);
});

test('Popup UI P0: log retry button does not stretch (flex: 0 0 auto) and logPulse is finite', () => {
  assert.match(popupCss, /\.btn-xs\s*\{[^}]*flex:\s*0 0 auto;/);
  assert.match(popupCss, /\.log-retry-btn\s*\{[^}]*flex:\s*0 0 auto;/);
  assert.ok(!popupCss.includes('logPulse 1.5s ease-in-out infinite'), 'logPulse must not loop infinitely');
  assert.match(popupCss, /animation:\s*logPulse\s+1\.4s\s+ease-in-out\s+2;/);
  assert.ok(popupCss.includes('.log-item.is-aborted'), 'ABORTED entries must have distinct non-red styling');
  assert.ok(popupCss.includes('.log-count'), 'Deduplicated log entries must style .log-count badge');
});

test('Popup UI P0: Escape key handlers call e.preventDefault() so Chrome popup stays open', () => {
  const escIdx = popupJs.indexOf("if (e.key === 'Escape')");
  assert.ok(escIdx !== -1);
  const escBlock = popupJs.slice(escIdx, escIdx + 320);
  const preventCount = (escBlock.match(/e\.preventDefault\(\)/g) || []).length;
  assert.ok(preventCount >= 2, `Expected e.preventDefault() on both modal and menu Escape branches (got ${preventCount})`);
  assert.ok(
    autoSitesJs.includes("e.key === 'Escape'") && autoSitesJs.includes('e.preventDefault()') && autoSitesJs.includes('e.stopPropagation()'),
    'Draft auto-site Escape must call preventDefault() and stopPropagation()'
  );
});

// ============================================================================
// 2. UI/UX P1 & P2: Light Mode Contrast, Controls, Font Scale lg, Tokens
// ============================================================================

test('Popup UI P1: Light theme overrides cover log msg, scrollbars, error banner, mini-toggle, restore', () => {
  assert.match(popupCss, /\[data-theme="light"\]\s+\.log-item-msg\s*\{[^}]*background:\s*#f8fafc;/);
  assert.match(popupCss, /\[data-theme="light"\]\s+::-webkit-scrollbar-thumb\s*\{/);
  assert.match(popupCss, /\[data-theme="light"\]\s+\.error-banner\s*\{[^}]*color:\s*#991b1b;/);
  assert.match(popupCss, /\[data-theme="light"\]\s+\.mini-toggle-slider\s*\{/);
  assert.match(popupCss, /\[data-theme="light"\]\s+\.auto-site-row-sub\s*\{/);
  assert.match(popupCss, /\[data-theme="light"\]\s+\.btn-icon-restore:not\(:disabled\)\s*\{[^}]*background:\s*#f0f9ff;/);
});

test('Popup UI P1: favorites add btn, icon-sm padding, select-mini chevron, text-warning, and lg fontscale', () => {
  assert.match(popupCss, /\.input-with-button\s+\.btn\s*\{[^}]*flex:\s*0 0 auto;[^}]*height:\s*32px;/);
  assert.match(popupCss, /\.btn-icon\.btn-sm\s*\{[^}]*width:\s*28px;[^}]*padding:\s*0;/);
  assert.match(popupCss, /\.btn-site-enable\s*\{[^}]*padding:\s*0;/);
  assert.match(popupCss, /\.select-mini\s*\{[^}]*background-color:\s*var\(--surface-input\);/);
  assert.ok(!popupCss.match(/\.select-mini\s*\{[^}]*\bbackground:\s*var\(--surface-input\)/), '.select-mini must not wipe select chevron with shorthand background');
  assert.match(popupCss, /\.text-warning\s*\{[^}]*color:\s*var\(--status-amber\);/);
  assert.ok(!popupCss.includes('--accent-amber'), 'Undefined --accent-amber must be replaced with --status-amber');
  assert.ok(!popupCss.includes('font-size: calc(13px * var(--fs-scale, 1))'), 'body must not double-scale font-size on top of zoom');
  assert.ok(popupCss.includes(':root[data-fontscale="lg"] body.modal-open'), 'lg fontscale must compensate modal height within 600px');
});

// ============================================================================
// 3. Logic P0: Log Deduplication, Retryability, Rate Limits, setTranslateBusy
// ============================================================================

test('Logic P0: deduplicateLogEntries collapses consecutive identical entries and keeps non-consecutive', () => {
  const input = [
    { time: '2026-12-05T10:00:05Z', code: 'CAP_EXCEEDED', model: 'opencode-go/hy4-flash', message: 'Response body exceeded' },
    { time: '2026-12-05T09:57:31Z', code: 'ABORTED', model: '', message: 'Operation aborted by caller' },
    { time: '2026-12-05T09:57:30Z', code: 'ABORTED', model: '', message: 'Operation aborted by caller' },
    { time: '2026-12-05T09:50:00Z', code: 'CAP_EXCEEDED', model: 'opencode-go/hy4-flash', message: 'Response body exceeded' }
  ];
  const deduped = deduplicateLogEntries(input);
  assert.equal(deduped.length, 3);
  assert.equal(deduped[0].count, 1);
  assert.equal(deduped[1].code, 'ABORTED');
  assert.equal(deduped[1].count, 2);
  assert.equal(deduped[1].time, '2026-12-05T09:57:31Z');
  assert.equal(deduped[2].count, 1);
});

test('Logic P0: isRetryableLogCode excludes ABORTED and SITE_NOT_ALLOWED', () => {
  assert.equal(isRetryableLogCode('ABORTED'), false);
  assert.equal(isRetryableLogCode('SITE_NOT_ALLOWED'), false);
  assert.equal(isRetryableLogCode('CAP_EXCEEDED'), true);
  assert.equal(isRetryableLogCode('TIMEOUT'), true);
  assert.equal(isRetryableLogCode('HTTP_502'), true);
});

test('Logic P0: renderLogEntryItem renders count badge, is-aborted class, and model title row', () => {
  const savedDoc = globalThis.document;
  try {
    const mkEl = (tag) => ({
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      title: '',
      children: [],
      appendChild(c) { this.children.push(c); return c; }
    });
    globalThis.document = { createElement: mkEl };

    const abortedItem = renderLogEntryItem(
      { time: '2026-12-05T09:57:31Z', code: 'ABORTED', model: '', message: 'Operation aborted by caller', count: 2 },
      0,
      false,
      null
    );
    assert.ok(abortedItem.className.includes('is-aborted'));
    const header = abortedItem.children[0];
    assert.ok(header.children.some(c => c.className === 'log-count' && c.textContent === '×2'));
    assert.equal(abortedItem.children.length, 2, 'No model row when model is empty');

    const capItem = renderLogEntryItem(
      { time: '2026-12-05T10:00:05Z', code: 'CAP_EXCEEDED', model: 'opencode-go/hy4-flash', message: 'Exceeded', count: 1 },
      0,
      true,
      mkEl('button')
    );
    assert.ok(capItem.className.includes('highlight'));
    assert.equal(capItem.children.length, 3, 'Header + model meta row + message');
    const metaRow = capItem.children[1];
    assert.equal(metaRow.className, 'log-item-meta');
    assert.equal(metaRow.children[0].title, 'opencode-go/hy4-flash');
  } finally {
    globalThis.document = savedDoc;
  }
});

test('Logic P0: popup.js uses RATE_LIMIT_BOUNDS (20/60/4) and fixed setTranslateBusy keys/selector', () => {
  assert.ok(popupJs.includes('RATE_LIMIT_BOUNDS.tabMaxBatches.max'), 'Tab rate limit must use RATE_LIMIT_BOUNDS');
  assert.ok(popupJs.includes('RATE_LIMIT_BOUNDS.siteMaxBatches.max'), 'Site rate limit must use RATE_LIMIT_BOUNDS');
  assert.ok(popupJs.includes('RATE_LIMIT_BOUNDS.providerConcurrency.max'), 'Concurrency limit must use RATE_LIMIT_BOUNDS');
  assert.ok(!popupJs.includes('setupRateLimitInput(inputRateTab, 1, 32, 4)'), 'Stale max 32 must be removed');
  assert.ok(!popupJs.includes('setupRateLimitInput(inputRateSite, 1, 64, 12)'), 'Stale max 64 must be removed');
  assert.ok(!popupJs.includes('setupRateLimitInput(inputRateConcurrency, 1, 8, 2)'), 'Stale max 8 must be removed');

  const busyIdx = popupJs.indexOf('function setTranslateBusy(busy)');
  assert.ok(busyIdx !== -1);
  const busyBlock = popupJs.slice(busyIdx, busyIdx + 420);
  assert.ok(busyBlock.includes('btnTranslateText') && busyBlock.includes('#btn-translate-text'));
  assert.ok(busyBlock.includes("classList.toggle('is-loading'"));
  assert.ok(busyBlock.includes("'status_translating'") && busyBlock.includes("'btn_translate'"));
  assert.ok(!busyBlock.includes('btn_translating') && !busyBlock.includes('btn_translate_page'));
});

// ============================================================================
// 4. Logic P1: Boot Broadcasts, Per-Site Mode, Import Reset, State Sync & i18n
// ============================================================================

test('Logic P1: boot and loadSettings pass { broadcast: false }, page-actions checks effectiveSiteMode, import resets menu file input', () => {
  const broadcastFalseCount = (popupJs.match(/\{\s*broadcast:\s*false\s*\}/g) || []).length;
  assert.ok(broadcastFalseCount >= 4, `Expected >=4 { broadcast: false } calls on boot & loadSettings, got ${broadcastFalseCount}`);
  assert.ok(pageActionsJs.includes("if (effectiveSiteMode === 'scroll-follow' || resp?.watching)"), 'page-actions must check effectiveSiteMode');
  assert.ok(popupJs.includes("if (inputImportConfig) inputImportConfig.value = '';"), 'Import finally must clear #input-import-config');
});

test('Logic P1: handleAddFavoriteAction does not falsely lock button on failure at 49 favorites', async () => {
  const btn = { disabled: false };
  const sel = { value: 'model-50', focus() {} };
  const bucket49 = Array.from({ length: 49 }, (_, i) => `m-${i}`);
  await handleAddFavoriteAction({
    selectAddFavorite: sel,
    btnAddFavorite: btn,
    configMessageFavorites: null,
    scopeKey: 'https://api.example.com/v1',
    bucket: bucket49,
    t,
    currentUiLocale: 'en',
    setConfigMsg: () => {},
    saveFavoriteToggle: async () => { throw new Error('network failed'); },
    onAfterChange: () => {},
    getAvailableModelsToAdd: () => ['model-50']
  });
  assert.equal(btn.disabled, false, 'Button must remain enabled after failed add at 49/50');
});

test('Logic P1: createAutoSiteCallbacks reads fresh savedSettings via getSavedSettings getter', async () => {
  const savedChrome = globalThis.chrome;
  try {
    globalThis.chrome = {
      runtime: {
        lastError: null,
        sendMessage: (_msg, cb) => cb({ ok: true })
      }
    };
    let latestSaved = { autoTranslateSites: [{ origin: 'https://a.example' }] };
    let sites = [{ origin: 'https://a.example' }];
    const cbs = createAutoSiteCallbacks({
      getAutoTranslateSites: () => sites,
      setAutoTranslateSites: (next) => { sites = next; },
      getSavedSettings: () => latestSaved,
      isSettingsLoaded: () => true,
      t,
      renderAutoSites: () => {},
      refreshSiteDots: () => {}
    });
    // Simulate loadSettings/flushAutosave reassigning savedSettings to a new object
    const detachedOld = latestSaved;
    latestSaved = { autoTranslateSites: [{ origin: 'https://a.example' }] };
    await cbs.onDelete({ origin: 'https://a.example' }, { disabled: false });
    assert.deepEqual(latestSaved.autoTranslateSites, [], 'Fresh savedSettings must be updated');
    assert.equal(detachedOld.autoTranslateSites.length, 1, 'Detached old object must not be mutated');
  } finally {
    globalThis.chrome = savedChrome;
  }
});

test('Logic P1: evaluateActionReadinessHelper clears sticky readiness error without clobbering active translation error', () => {
  const validBase = {
    activeTab: { id: 1, url: 'https://example.com' },
    hasStoredKey: true,
    savedSettings: {
      baseURL: 'https://api.example.com/v1',
      dataConsent: { version: CURRENT_DATA_CONSENT_VERSION, acceptedAt: '2026-12-05T10:00:00.000Z' }
    },
    inputBaseUrl: { value: 'https://api.example.com/v1' },
    selectModel: { value: 'opencode-go/hy4-flash' },
    btnTranslate: { disabled: false, title: '' },
    btnRestore: { disabled: true },
    currentUiLocale: 'en',
    t,
    setTranslateBusy: () => {}
  };

  // Case 1: Sticky readiness error (invalid model) should clear to 'ready'
  let updatedState = null;
  evaluateActionReadinessHelper(0, {
    ...validBase,
    statusStrip: { title: t('en', 'err_select_valid_model') },
    statusText: { textContent: t('en', 'status_error') },
    updateStatus: (s) => { updatedState = s; }
  });
  assert.equal(updatedState, 'ready');

  // Case 2: Active translation error (CAP_EXCEEDED) must NOT be clobbered
  updatedState = null;
  evaluateActionReadinessHelper(0, {
    ...validBase,
    statusStrip: { title: '[CAP_EXCEEDED] Response body exceeded' },
    statusText: { textContent: t('en', 'status_error') },
    updateStatus: (s) => { updatedState = s; }
  });
  assert.equal(updatedState, null);
});

test('Logic P1: theme-manager skips placeholder on <select> and updates consent modalTitle', () => {
  const selectEl = {
    tagName: 'SELECT',
    placeholder: '',
    attrs: { 'data-i18n-placeholder': 'fav_add_model_placeholder' },
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = v; }
  };
  const modalTitle = { textContent: '' };
  const fakeDoc = {
    querySelectorAll(sel) {
      return sel === '[data-i18n-placeholder]' ? [selectEl] : [];
    }
  };
  renderLocalizedElements(fakeDoc, 'en', t, { modalTitle, activeModal: 'consent' });
  assert.equal(selectEl.placeholder, '', 'Must not set placeholder property on <select>');
  assert.equal(modalTitle.textContent, t('en', 'consent_modal_title'));
});

test('i18n P1: all 7 locales updated to v0.1.4 and modern menu path with full parity', () => {
  for (const loc of SUPPORTED_UI_LOCALES) {
    assert.equal(MESSAGES[loc].footer_version, 'v0.1.4', `${loc}.footer_version must be v0.1.4`);
    assert.ok(MESSAGES[loc].status_no_key_detail.includes('⋯'), `${loc}.status_no_key_detail must point to ⋯ menu path`);
  }
  assert.ok(!MESSAGES.vi.err_opt_in_required.includes('ở trên'), 'vi err_opt_in_required must not reference removed toggle');
});

// ============================================================================
// 5. Final-Review Fixes: Page Actions Languages/TabOverride, Telemetry Fallback, P2 Guards
// ============================================================================

test('Review P1: handleTranslatePage honors selectTgtLang, per-site language overrides, and clears tabOverride=off before ENSURE_CONTENT', async () => {
  const savedChrome = globalThis.chrome;
  try {
    const events = [];
    let sentTabPayload = null;
    globalThis.chrome = {
      runtime: {
        lastError: null,
        sendMessage(msg, cb) {
          events.push(msg.action === 'SET_TAB_OVERRIDE' ? `SET_TAB_OVERRIDE:${msg.value}` : msg.action);
          if (cb) cb({ ok: true });
        }
      },
      tabs: {
        sendMessage(_tabId, msg, cb) {
          events.push(msg.action);
          sentTabPayload = msg;
          if (cb) cb({ applied: 3, collected: 3, watching: true });
        }
      }
    };

    const consent = { siteEnabled: true, tabOverride: 'off' };
    const consentData = { version: CURRENT_DATA_CONSENT_VERSION, acceptedAt: '2026-12-05T10:00:00.000Z' };

    // Case 1: tabOverride === 'off' + per-site sourceLanguage & targetLanguage override
    await handleTranslatePage({
      activeTab: { id: 7, url: 'https://docs.example.com/guide' },
      settingsLoaded: true,
      savedSettings: { baseURL: 'https://api.example.com/v1', model: 'm-global', sourceLanguage: 'en', targetLanguage: 'vi', dataConsent: consentData },
      currentConsent: consent,
      autoTranslateSites: [{ origin: 'https://docs.example.com', mode: 'full', sourceLanguage: 'ja', targetLanguage: 'ko' }],
      currentMode: 'scroll-follow',
      selectModel: { value: 'm-select' },
      selectSrcLang: { value: 'fr' },
      selectTgtLang: { value: 'es' },
      btnTranslate: { disabled: false },
      btnRestore: { disabled: true },
      configMessageConnect: null,
      DEFAULT_MODEL: 'm-default',
      currentUiLocale: 'en',
      t,
      openModal: () => {},
      updateStatus: () => {},
      evaluateActionReadiness: () => {},
      setTranslateBusy: () => {},
      startPolling: () => {},
      stopPolling: () => {},
      flushAutosave: async () => {},
      ensureBaseUrlPermission: async () => ({ ok: true }),
      enableSiteForOrigin: async () => ({ ok: true }),
      loadConsent: async () => { events.push('LOAD_CONSENT'); return { siteEnabled: true, tabOverride: null }; },
      formatDetail: () => '',
      getSettingsNotLoadedMsg: () => 'not loaded'
    });

    assert.deepEqual(events, ['SET_TAB_OVERRIDE:null', 'LOAD_CONSENT', 'ENSURE_CONTENT', 'CONTENT_START_TRANSLATION']);
    assert.equal(consent.tabOverride, null);
    assert.equal(sentTabPayload.settings.sourceLanguage, 'ja');
    assert.equal(sentTabPayload.settings.targetLanguage, 'ko');

    // Case 2: No per-site or saved languages → falls back to selectSrcLang / selectTgtLang
    events.length = 0;
    sentTabPayload = null;
    await handleTranslatePage({
      activeTab: { id: 8, url: 'https://other.example.com/' },
      settingsLoaded: true,
      savedSettings: { baseURL: 'https://api.example.com/v1', dataConsent: consentData },
      currentConsent: { siteEnabled: true, tabOverride: null },
      autoTranslateSites: [],
      currentMode: 'full',
      selectModel: { value: 'm-select' },
      selectSrcLang: { value: 'zh' },
      selectTgtLang: { value: 'en' },
      btnTranslate: { disabled: false },
      btnRestore: { disabled: true },
      configMessageConnect: null,
      DEFAULT_MODEL: 'm-default',
      currentUiLocale: 'en',
      t,
      openModal: () => {},
      updateStatus: () => {},
      evaluateActionReadiness: () => {},
      setTranslateBusy: () => {},
      startPolling: () => {},
      stopPolling: () => {},
      flushAutosave: async () => {},
      ensureBaseUrlPermission: async () => ({ ok: true }),
      enableSiteForOrigin: async () => ({ ok: true }),
      loadConsent: async () => ({ siteEnabled: true, tabOverride: null }),
      formatDetail: () => '',
      getSettingsNotLoadedMsg: () => 'not loaded'
    });

    assert.equal(sentTabPayload.settings.sourceLanguage, 'zh');
    assert.equal(sentTabPayload.settings.targetLanguage, 'en');
  } finally {
    globalThis.chrome = savedChrome;
  }
});

test('Review P1: telemetry formatDetail formats fallbackIndex 0 (primary), 1 (fb1), and 2 (fb2) accurately', () => {
  const opts = { currentUiLocale: 'en', t, DEFAULT_MODEL: 'm-default' };

  const primaryStr = formatDetail('translated', {
    applied: 5,
    totalApplied: 5,
    totalCollected: 5,
    elapsedMs: 1200,
    actualModel: 'primary-model',
    fallbackIndex: 0
  }, opts);
  assert.ok(primaryStr.includes('primary-model'), 'primary model name must appear');
  assert.ok(!primaryStr.includes('(fallback'), `primary (fallbackIndex 0) must not include fallback suffix: ${primaryStr}`);

  const fb1Str = formatDetail('translated', {
    applied: 5,
    totalApplied: 5,
    totalCollected: 5,
    elapsedMs: 1200,
    actualModel: 'fb1-model',
    fallbackIndex: 1
  }, opts);
  assert.ok(fb1Str.includes('fb1-model (fallback 1)'), `fb1 must render (fallback 1), got: ${fb1Str}`);

  const fb2Str = formatDetail('watching', {
    totalApplied: 3,
    totalCollected: 10,
    elapsedMs: 900,
    actualModel: 'fb2-model',
    fallbackIndex: 2
  }, opts);
  assert.ok(fb2Str.includes('fb2-model (fallback 2)'), `fb2 must render (fallback 2), got: ${fb2Str}`);

  assert.ok(!popupJs.includes('fallbackIndex + 1'), 'popup.js must delegate formatDetail without duplicated fallbackIndex + 1');
  assert.ok(!popupJs.includes('v0.1.2'), 'popup.js must not contain stale v0.1.2 ternary');
});

test('Review P2: ArrowUp idx<0 focuses last menuitem, normalized aborted class, and removeFallbackEntry preserves row on delete error', async () => {
  const savedDoc = globalThis.document;
  const savedChrome = globalThis.chrome;
  try {
    // 1. renderLogEntryItem normalizes case/whitespace for ABORTED
    const mkEl = (tag) => ({
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      title: '',
      children: [],
      appendChild(c) { this.children.push(c); return c; }
    });
    globalThis.document = { createElement: mkEl, activeElement: null };
    const item = renderLogEntryItem({ time: '2026-12-05T10:00:00Z', code: ' aborted ', message: 'stop' }, 0, false, null);
    assert.ok(item.className.includes('is-aborted'), 'Normalized aborted code must get is-aborted class');

    // 2. ArrowUp when activeElement is outside menu items focuses last item
    let focusedIdx = -1;
    const menuItems = [0, 1, 2].map((i) => ({ focus() { focusedIdx = i; } }));
    let keydownHandler = null;
    const settingsMenu = {
      querySelectorAll: () => menuItems,
      addEventListener: (ev, fn) => { if (ev === 'keydown') keydownHandler = fn; }
    };
    setupModalAndMenuTriggers({
      menuOverlay: { querySelector: () => settingsMenu },
      closeMenu: () => {}
    });
    let prevented = false;
    keydownHandler({ key: 'ArrowUp', preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(focusedIdx, 2, 'ArrowUp with idx < 0 must focus the last menuitem');

    // 3. removeFallbackEntry aborts local splice when runtime.lastError occurs
    globalThis.chrome = {
      runtime: {
        lastError: { message: 'SW unreachable' },
        sendMessage: (_msg, cb) => cb(undefined)
      }
    };
    const fallbacks = [{ id: 'fb1', model: 'm1' }];
    const keyPresence = { fb1: true };
    let toastErr = null;
    await removeFallbackEntry(fallbacks[0], 0, {
      isSettingsLoaded: () => true,
      setConfigMsg: (_el, msg, isErr) => { if (isErr) toastErr = msg; },
      configMessageConnect: {},
      getSettingsNotLoadedMsg: () => 'not loaded',
      fallbackKeyPresence: keyPresence,
      fallbacks,
      renderFallbackRows: () => { throw new Error('must not rerender on delete failure'); },
      renderAllModelDropdowns: () => { throw new Error('must not rerender dropdowns on delete failure'); },
      flushAutosave: () => { throw new Error('must not autosave on delete failure'); }
    });
    assert.equal(fallbacks.length, 1, 'Fallback must remain intact on DELETE_FALLBACK_KEY error');
    assert.equal(keyPresence.fb1, true, 'fallbackKeyPresence must remain intact on error');
    assert.ok(toastErr && toastErr.includes('SW unreachable'));
  } finally {
    globalThis.document = savedDoc;
    globalThis.chrome = savedChrome;
  }
});
