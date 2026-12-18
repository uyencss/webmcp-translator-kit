// WebMCP Translator Kit — Popup Logic (Taste-Skill Redesign)
// Contract Version: webmcp-translator-contract/1

import { isSecureOrLoopbackBaseURL } from './consent.mjs';
import {
  normalizeBaseURLKey,
  RATE_LIMIT_BOUNDS,
  clampFabSize,
  parseImportConfig,
  isDataConsentAccepted,
  CURRENT_DATA_CONSENT_VERSION
} from './settings.mjs';
import { t } from './i18n.mjs';
import { SOURCE_LANGS, TARGET_LANGS, getLanguageLabel } from './languages.mjs';

export const DEFAULT_MODEL = 'ag/gemini-3.1-pro-low';
export const RECOMMENDED_MODELS = [
  'ag/gemini-3.1-pro-low',
  'do/glm-5.3-flash',
  'do/deepseek-v4.1-flash',
  'ag/gemini-4-hydrogen-low'
];

import { buildExportPayload, executeExportConfig, saveKeysFromInputs } from './popup/modules/config-io.mjs';
import { setBackgroundInertState, isElementVisibleAndInteractable, trapFocusInModal, getFocusableElementsWithin, configureModalPanels, setupModalAndMenuTriggers } from './popup/modules/modal.mjs';
import { resolveFavKey, getScopedFavorites, filterAvailableModelsToAdd } from './popup/modules/models-manager.mjs';
import { setupMascotPicker } from './popup/modules/mascot-picker.mjs';
import { attachRateLimitsToPatch, collectCleanFallbacks as collectCleanFallbacksModule, createAutosaveIdleTracker, fallbacksChangedForPatch } from './popup/modules/state.mjs';
import { renderFallbackList } from './popup/modules/fallback-rows.mjs';
import { renderAutoSitesList } from './popup/modules/rules-manager.mjs';
import { createAutoSitePanelController } from './popup/modules/auto-sites-controller.mjs';
import { formatElapsed as formatElapsedModule, formatDetail as formatDetailModule, resolveStatusPresentation, buildStatusErrorPayload, pollTranslatingQueueStatus } from './popup/modules/telemetry.mjs';
import { applyTheme as applyThemeModule, applyFontScale as applyFontScaleModule, applyUiLocale as applyUiLocaleModule, renderLocalizedElements } from './popup/modules/theme-manager.mjs';
import { getPopupElements } from './popup/modules/elements.mjs';
import { populateModelSelect, populateAllModelDropdowns, handleListModelsResponse, updateFallbackStarButton } from './popup/modules/models-view.mjs';
import { renderFavoritesView, handleAddFavoriteAction } from './popup/modules/favorites-view.mjs';
import { resolveActiveTab as resolveActiveTabModule, evaluateActionReadinessHelper } from './popup/modules/tab-readiness.mjs';
import { createRateLimitsController } from './popup/modules/rate-limits-controller.mjs';
import { ensureBaseUrlPermission as ensureBaseUrlPermissionModule, refreshBasePermState as refreshBasePermStateModule, updatePrivacyNote as updatePrivacyNoteModule, updateAutoConsentWarningBanner as updateAutoConsentWarningBannerModule } from './popup/modules/host-permission-manager.mjs';
import { broadcastWidgetPresentationState } from './popup/modules/widget-broadcast.mjs';
import { clearErrorLogs, deduplicateLogEntries, fetchErrorLogEntries, isRetryableLogCode, renderEmptyLogState, renderLogEntryItem } from './popup/modules/log-view.mjs';
import { getAppVersion, sendRuntimeMessage, setConfigToastMessage, resolveModalOpener, handleRovingTabKeydown, exposeWindowHelpers, removeFallbackEntry } from './popup/modules/log-modal-controller.mjs';
import { hydrateSettingsInputs, wirePopupFormControls } from './popup/modules/settings-controller.mjs';
import { resolvePrimaryReasoningPatch, syncReasoningSelectsInDom, pickFavoriteReasoningOption } from './popup/modules/reasoning-view.mjs';
import { sendFavoriteToggleRequest } from './popup/modules/favorite-actions.mjs';
import { findModelMetadata } from './reasoning.mjs';
import { SVG_ICONS } from './popup/modules/icons.mjs';

export { buildExportPayload };

if (typeof window !== 'undefined') {
  window.DEFAULT_MODEL = DEFAULT_MODEL;
  window.RECOMMENDED_MODELS = RECOMMENDED_MODELS;
  window.buildExportPayload = buildExportPayload;
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    if (document.body) {
      document.body.classList.remove('modal-open');
    }
  const elements = getPopupElements(document);
  const {
    statusStrip, statusIcon, statusText, btnTranslate, btnTranslateText, btnRestore, keyAccessBanner,
    configVersionText, footerStatusSummary, tabList, tabButtons, tabPanels, logList, btnClearLog,
    bannerConsentUnknown, bannerConsentUnknownText, btnConsentRetry, btnConsentRetryText, privacyNote,
    btnConsentAccept, btnConsentDecline, selectUiLocale, selectTheme, selectUiFontScale, btnHeaderMenu,
    menuOverlay, menuBackdrop, menuItemConfig, menuItemLog, menuItemExport, menuItemImport,
    modalOverlay, modalBackdrop, modalTitle, modalCloseBtn, btnExportConfigConnect, btnImportConfigConnect,
    inputImportConfigConnect, inputImportConfig, checkboxExportKeys, inputFabSize, fabSizeValue,
    btnResetFabSize, mascotSelectorGrid, selectFabMascot, selectSrcLang, selectTgtLang,
    checkboxWidgetVisible, checkboxWidgetVisibleAppearance,
    inputBaseUrl, btnBasePerm, inputApiKey, keyStatusIndicator, selectModel, selectReasoningEffort,
    btnToggleFavorite, btnRefreshModels, btnAddFallback, fallbackListEl, configMessageConnect,
    inputRateTab, inputRateSite, inputRateConcurrency, rateLimitsHint, subtabNav, subtabButtons,
    configSubpanels, checkboxFavoritesOnly, favoritesSectionTitle, favoritesCountBadge, selectAddFavorite,
    btnAddFavorite, favoritesAddHint, favoritesEmptyHint, favoritesList, configMessageFavorites
  } = elements;

  const appVersion = getAppVersion();
  if (configVersionText) configVersionText.textContent = appVersion;

  // Application State
  let activeTab = null;
  let hasStoredKey = false;
  let fallbackKeyPresence = {};
  let pollInterval = null;
  let currentConsent = { siteOrigin: null, siteEnabled: false, tabOverride: null, effective: 'off', authoritative: false };
  let savedSettings = {};
  let discoveredModels = [];
  // Favorites are scoped per provider Base URL (normalized scheme/host,
  // preserved path+port; never keyed by API key).
  let favoriteModelsByBaseURL = {};
  let favoriteReasoningByBaseURL = {};
  let lastFavKey = null;
  let fallbacks = [];
  let autoTranslateSites = [];
  let currentMode = 'scroll-follow';
  let activeTabNav = 'tab-translate';
  let currentUiLocale = 'vi';

  function applyTheme(theme) { applyThemeModule(theme, selectTheme); }
  function applyFontScale(scale) { applyFontScaleModule(scale, selectUiFontScale); }

  function applyUiLocale(locale) {
    applyUiLocaleModule(locale, selectUiLocale, (loc) => {
      currentUiLocale = loc;
      renderLocalizedStrings();
      renderLanguageDropdowns();
      renderAutoSites();
      renderFallbackRows();
      renderFavoritesSection();
      renderAllModelDropdowns();
      if (typeof updatePrivacyNote === 'function') updatePrivacyNote();
      if (typeof updateAutoConsentWarningBanner === 'function') updateAutoConsentWarningBanner();
      evaluateActionReadiness();
    });
  }

  function renderLanguageDropdowns() {
    if (selectSrcLang) {
      const rawSrc = selectSrcLang.value || (savedSettings && savedSettings.sourceLanguage) || 'auto';
      const curVal = SOURCE_LANGS.some(l => l.code === rawSrc) ? rawSrc : 'auto';
      selectSrcLang.innerHTML = SOURCE_LANGS.map(l =>
        `<option value="${l.code}">${getLanguageLabel(l, currentUiLocale)}</option>`
      ).join('');
      selectSrcLang.value = curVal;
    }
    if (selectTgtLang) {
      const rawTgt = selectTgtLang.value || (savedSettings && savedSettings.targetLanguage) || 'vi';
      const curVal = TARGET_LANGS.some(l => l.code === rawTgt) ? rawTgt : 'vi';
      selectTgtLang.innerHTML = TARGET_LANGS.map(l =>
        `<option value="${l.code}">${getLanguageLabel(l, currentUiLocale)}</option>`
      ).join('');
      selectTgtLang.value = curVal;
    }
  }

  function renderLocalizedStrings() {
    renderLocalizedElements(document, currentUiLocale, t, { selectUiLocale, modalTitle, activeModal });
  }

  function currentFavKey() {
    const raw = inputBaseUrl ? inputBaseUrl.value : (savedSettings.baseURL || '');
    return (typeof resolveFavKey === 'function') ? resolveFavKey(raw) : normalizeBaseURLKey(raw);
  }

  function getFavoritesForKey(key) {
    if (typeof getScopedFavorites === 'function') {
      return getScopedFavorites(favoriteModelsByBaseURL, key);
    }
    const list = key ? favoriteModelsByBaseURL[key] : null;
    return Array.isArray(list) ? [...list] : [];
  }

  function primaryFavorites() {
    return getFavoritesForKey(lastFavKey);
  }

  function getFavoriteReasoningForModel(modelId, baseURLOverride) {
    const key = baseURLOverride ? normalizeBaseURLKey(baseURLOverride) : currentFavKey();
    const bucket = key ? favoriteReasoningByBaseURL[key] : null;
    return bucket && typeof bucket[modelId] === 'string' ? bucket[modelId] : '';
  }

  // Base URL scope for a fallback row: its own Base URL, else the displayed primary.
  // Returns null when the effective URL is invalid (star disabled).
  function favKeyForFallback(fb) {
    const own = (fb && typeof fb.baseURL === 'string') ? fb.baseURL.trim() : '';
    return own ? normalizeBaseURLKey(own) : lastFavKey;
  }

  // Autosave state (no save buttons — every change persists to storage)
  let settingsLoaded = false;
  let autosaveTimer = null;
  let autosaveInFlight = false;
  let autosaveQueued = false;
  let importInProgress = false;
  let favoriteWriteInFlight = false;
  let favoriteWriteQueue = Promise.resolve();
  const autosaveIdle = createAutosaveIdleTracker();

  // Key Access Banner (Safety fail-closed)
  function showKeyAccessBanner() {
    if (keyAccessBanner) keyAccessBanner.style.display = 'flex';
    if (btnTranslate) btnTranslate.disabled = true;
    if (btnRefreshModels) btnRefreshModels.disabled = true;
    if (selectModel) selectModel.disabled = true;
  }

  // Polling for Status
  function startPolling() {
    if (!pollInterval) pollInterval = setInterval(() => checkTabStatus(), 600);
  }
  function stopPolling() {
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
  }

  // UI Status Indicator (Single-line icon + text + tooltip).
  // Watching/translating states embed live applied/collected (+ failed) counts
  // in the visible footer text so progress is readable without tooltips.
  function updateStatus(state, detail = '', data = null) {
    // status_watching_count
    const { iconSvg, shortText, fullDetail } = resolveStatusPresentation(state, detail, data, {
      currentUiLocale,
      t,
      SVG_ICONS
    });

    if (statusIcon) statusIcon.innerHTML = iconSvg;
    if (statusText) statusText.textContent = shortText;
    if (statusStrip) {
      statusStrip.title = fullDetail;
      statusStrip.classList.toggle('has-error', state === 'error');
    }
    // Footer slot mirrors live scroll progress (applied/collected + failed);
    // version string otherwise. Never shows a completed state while watching —
    // callers keep the watching branch ahead of the done branch.
    if (footerStatusSummary) {
      const showProgress = state === 'watching' ||
        (state === 'translated' && data && typeof data.totalCollected === 'number' && data.totalCollected > 0) ||
        (state === 'error' && data && data.totalFailed > 0);
      if (showProgress && data && typeof data.totalCollected === 'number' && data.totalCollected > 0) {
        const fApplied = Math.min(data.totalApplied || 0, data.totalCollected);
        const fFailed = (typeof data.totalFailed === 'number' && data.totalFailed > 0) ? ' ' + t(currentUiLocale, 'status_failed_count', { count: data.totalFailed }) : '';
        footerStatusSummary.textContent = `${appVersion} · ${fApplied}/${data.totalCollected}${fFailed}`;
      } else {
        footerStatusSummary.textContent = appVersion;
      }
    }
  }

  function setConfigMsg(targetEl, msg, isError = false) { setConfigToastMessage(targetEl, msg, isError); }
  function sendMsg(message) { return sendRuntimeMessage(message); }

  function collectCleanFallbacks() {
    return collectCleanFallbacksModule({ fallbacks, doc: document, isSecureOrLoopbackBaseURL, currentUiLocale, t, DEFAULT_MODEL, discoveredModels });
  }

  function collectSettingsPatch() {
    const rawUrl = inputBaseUrl ? inputBaseUrl.value.trim() : '';
    if (rawUrl) {
      if (!/^https?:\/\/.+/i.test(rawUrl)) {
        return { patch: null, error: t(currentUiLocale, 'err_base_url_protocol') };
      }
      if (!isSecureOrLoopbackBaseURL(rawUrl)) {
        return { patch: null, error: t(currentUiLocale, 'privacy_note_insecure') };
      }
    }
    const fbRes = collectCleanFallbacks();
    if (fbRes.error) return { patch: null, error: fbRes.error };
    const effectiveModel = selectModel && selectModel.value ? selectModel.value : (savedSettings.model || DEFAULT_MODEL);
    const reasoningPatch = resolvePrimaryReasoningPatch({ selectReasoningEffort, effectiveModel, savedSettings, discoveredModels });
    // Favorites are saved only by their star controls. A full form patch must
    // not echo a stale popup map over changes made in another open popup.
    const patch = {
      sourceLanguage: selectSrcLang ? selectSrcLang.value : 'auto',
      targetLanguage: selectTgtLang ? selectTgtLang.value : 'vi',
      widgetVisible: checkboxWidgetVisible ? Boolean(checkboxWidgetVisible.checked) : (checkboxWidgetVisibleAppearance ? Boolean(checkboxWidgetVisibleAppearance.checked) : true),
      uiLocale: selectUiLocale ? selectUiLocale.value : (savedSettings.uiLocale || 'vi'),
      theme: selectTheme ? selectTheme.value : (savedSettings.theme || 'dark'),
      uiFontScale: selectUiFontScale ? selectUiFontScale.value : (savedSettings.uiFontScale || 'md'),
      fabSize: inputFabSize ? clampFabSize(inputFabSize.value) : (savedSettings.fabSize ?? 1.0),
      fabMascot: selectFabMascot ? selectFabMascot.value : (savedSettings.fabMascot || 'default'),
      showFavoritesOnly: checkboxFavoritesOnly ? Boolean(checkboxFavoritesOnly.checked) : false,
      exportIncludeKeys: checkboxExportKeys ? Boolean(checkboxExportKeys.checked) : (typeof savedSettings.exportIncludeKeys === 'boolean' ? savedSettings.exportIncludeKeys : true),
      model: effectiveModel,
      autoTranslateSites: JSON.parse(JSON.stringify(autoTranslateSites))
    };
    // Only send reasoning/fallback fields when this popup changed them, so a
    // stale popup autosaving another field cannot clobber a newer popup's edits.
    if (reasoningPatch.changed) patch.reasoningEffort = reasoningPatch.effort;
    if (fallbacksChangedForPatch(fbRes.fallbacks, savedSettings.fallbacks)) patch.fallbacks = fbRes.fallbacks;
    if (rawUrl) patch.baseURL = rawUrl;
    attachRateLimitsToPatch(patch, { inputRateTab, inputRateSite, inputRateConcurrency, savedSettings });
    return { patch, error: null };
  }

  // Autosave: persist every UI change to storage (debounced for typing).
  function getSettingsNotLoadedMsg() { return t(currentUiLocale, 'err_settings_not_loaded'); }
  function waitForAutosaveIdle() { return autosaveIdle.waitForIdle(() => autosaveInFlight); }
  function notifyAutosaveIdleWaiters() { autosaveIdle.notifyIdle(() => autosaveInFlight); }
  function quiesceAutosave() {
    return autosaveIdle.quiesce({
      getTimer: () => autosaveTimer,
      clearTimer: () => { clearTimeout(autosaveTimer); autosaveTimer = null; },
      isInFlight: () => autosaveInFlight
    });
  }

  function saveFavoriteToggle(scopeKey, model, favorite, reasoningEffort) {
    const operation = favoriteWriteQueue.then(async () => {
      const saveFormAfter = await quiesceAutosave();
      favoriteWriteInFlight = true;
      try {
        const favoriteToggle = await sendFavoriteToggleRequest({
          scopeKey, model, favorite, reasoningEffort, currentUiLocale, t, getSettingsNotLoadedMsg,
          isSettingsLoaded: () => settingsLoaded
        });
        favoriteModelsByBaseURL = { ...favoriteModelsByBaseURL, [scopeKey]: [...favoriteToggle.favorites] };
        savedSettings.favoriteModelsByBaseURL = JSON.parse(JSON.stringify(favoriteModelsByBaseURL));
        savedSettings.favoriteModels = primaryFavorites();
        if (favoriteToggle.reasoningEfforts && typeof favoriteToggle.reasoningEfforts === 'object' && !Array.isArray(favoriteToggle.reasoningEfforts)) {
          favoriteReasoningByBaseURL = { ...favoriteReasoningByBaseURL, [scopeKey]: { ...favoriteToggle.reasoningEfforts } };
          savedSettings.favoriteReasoningByBaseURL = JSON.parse(JSON.stringify(favoriteReasoningByBaseURL));
        }
        return [...favoriteToggle.favorites];
      } finally {
        favoriteWriteInFlight = false;
        if (saveFormAfter) autosaveQueued = true;
        if (autosaveQueued) {
          autosaveQueued = false;
          flushAutosave();
        }
      }
    });
    favoriteWriteQueue = operation.catch(() => {});
    return operation;
  }

  async function flushAutosave() {
    if (importInProgress || !settingsLoaded) return;
    if (favoriteWriteInFlight) {
      autosaveQueued = true;
      return;
    }
    if (autosaveInFlight) {
      autosaveQueued = true;
      return;
    }
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    autosaveInFlight = true;
    try {
      const { patch, error } = collectSettingsPatch();
      if (error) {
        setConfigMsg(configMessageConnect, error, true);
        return;
      }
      const saveResp = await sendMsg({ action: 'SAVE_SETTINGS', settings: patch });
      if (chrome.runtime.lastError || !saveResp || saveResp.error) {
        const err = (saveResp && saveResp.error) || chrome.runtime.lastError || {};
        throw new Error((err && err.message) || t(currentUiLocale, 'err_save_settings_failed'));
      }
      savedSettings = { ...savedSettings, ...patch };
      if (typeof updatePrivacyNote === 'function') updatePrivacyNote(savedSettings.baseURL);

      await saveKeysFromInputs({
        inputApiKey, fallbacks, sendMsg, fallbackKeyPresence, currentUiLocale, t,
        keyStatusIndicator, onPrimaryStored: () => { hasStoredKey = true; }
      });

      evaluateActionReadiness();
      if (inputBaseUrl) refreshBasePermState();
    } catch (err) {
      const msg = (err && err.message) || t(currentUiLocale, 'err_save_settings_failed');
      setConfigMsg(configMessageConnect, msg, true);
    } finally {
      autosaveInFlight = false;
      if (autosaveQueued && !favoriteWriteInFlight) {
        autosaveQueued = false;
        flushAutosave();
      }
      notifyAutosaveIdleWaiters();
    }
  }

  function markDirty() {
    if (importInProgress || !settingsLoaded) return;
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      flushAutosave();
    }, 600);
  }

  // Settings Menu & Modal Controller
  let activeModal = null; // 'config' | 'log' | 'consent' | null
  let modalOpenerEl = null;

  function isModalOpen() { return Boolean(modalOverlay && modalOverlay.style.display !== 'none'); }

  function setBackgroundInert(inert) {
    setBackgroundInertState(inert, [
      document.querySelector('.header'),
      document.getElementById('tabpanel-translate'),
      document.getElementById('tabpanel-auto'),
      document.querySelector('.footer')
    ].filter(Boolean));
  }

  function isElementVisibleAndEnabled(el) {
    if (modalOverlay && (el === modalOverlay || (typeof modalOverlay.contains === 'function' && modalOverlay.contains(el)))) {
      return false;
    }
    return isElementVisibleAndInteractable(el, [modalOverlay, menuOverlay]);
  }

  function restoreFocusAfterModal() {
    let focusSucceeded = false;
    if (isElementVisibleAndEnabled(modalOpenerEl)) {
      try {
        modalOpenerEl.focus();
        focusSucceeded = !('activeElement' in document) || document.activeElement === modalOpenerEl;
      } catch { focusSucceeded = false; }
    }
    if (!focusSucceeded && btnHeaderMenu && typeof btnHeaderMenu.focus === 'function') {
      try { btnHeaderMenu.focus(); } catch {}
    }
  }

  function getModalFocusableElements() { return isModalOpen() ? getFocusableElementsWithin(modalOverlay) : []; }
  function handleModalFocusTrap(e) { trapFocusInModal(e, modalOverlay, modalCloseBtn); }

  function openMenu() {
    if (!menuOverlay) return;
    menuOverlay.style.display = 'flex';
    menuOverlay.setAttribute('aria-hidden', 'false');
    if (btnHeaderMenu) btnHeaderMenu.setAttribute('aria-expanded', 'true');
    if (menuItemConfig) menuItemConfig.focus();
  }

  function closeMenu() {
    if (!menuOverlay) return;
    menuOverlay.style.display = 'none';
    menuOverlay.setAttribute('aria-hidden', 'true');
    if (btnHeaderMenu) {
      btnHeaderMenu.setAttribute('aria-expanded', 'false');
      btnHeaderMenu.focus();
    }
  }

  function toggleMenu() {
    if (menuOverlay && menuOverlay.style.display !== 'none') closeMenu();
    else openMenu();
  }

  function openModal(modalType, options = {}) {
    const isAlreadyOpen = isModalOpen() || Boolean(activeModal);
    if (!isAlreadyOpen || !modalOpenerEl) {
      modalOpenerEl = resolveModalOpener(options, { modalOverlay, menuOverlay, btnHeaderMenu });
    }
    closeMenu();
    if (!modalOverlay) return;
    activeModal = modalType;
    modalOverlay.style.display = 'flex';
    modalOverlay.setAttribute('aria-hidden', 'false');
    if (document.body) document.body.classList.add('modal-open');
    setBackgroundInert(true);

    if (!configureModalPanels(modalType, { tabPanels, modalTitle, currentUiLocale, t, loadErrorLog, options, closeModal })) {
      return;
    }
    if (modalCloseBtn) modalCloseBtn.focus();
  }

  function closeModal() {
    if (document.body) document.body.classList.remove('modal-open');
    if (!modalOverlay) return;
    activeModal = null;
    modalOverlay.style.display = 'none';
    modalOverlay.setAttribute('aria-hidden', 'true');
    setBackgroundInert(false);
    if (tabPanels['tab-config']) tabPanels['tab-config'].classList.add('hidden');
    if (tabPanels['tab-log']) tabPanels['tab-log'].classList.add('hidden');
    if (tabPanels['tab-consent']) tabPanels['tab-consent'].classList.add('hidden');
    if (activeTabNav === 'tab-config' || activeTabNav === 'tab-log') switchTab('tab-translate');
    restoreFocusAfterModal();
    modalOpenerEl = null;
  }

  async function triggerExportConfig() {
    return executeExportConfig(arguments[0] || {}, {
      checkboxExportKeys, savedSettings, inputApiKey, hasStoredKey, currentUiLocale, t, updateStatus, discoveredModels
    });
  }

  async function triggerImportConfig(file) {
    if (!file) return;
    let settingsSaved = false;
    const lockedControls = [];
    try {
      if (file.size > 1_000_000) throw new Error('Configuration file is too large');
      const imported = parseImportConfig(await file.text(), { discoveredModels });
      const confirmFn = (typeof window !== 'undefined' && typeof window.confirm === 'function')
        ? window.confirm
        : (typeof globalThis !== 'undefined' && typeof globalThis.confirm === 'function' ? globalThis.confirm : null);
      const confirmMessage = t(currentUiLocale, imported.includesKeys ? 'import_json_keys_confirm' : 'import_json_confirm');
      if (!confirmFn || !confirmFn(confirmMessage)) return;

      // The confirmed import replaces pending edits, so let any active save
      // finish, then persist the imported snapshot through the normal API.
      importInProgress = true;
      const configPanel = tabPanels['tab-config'];
      if (configPanel && typeof configPanel.querySelectorAll === 'function') {
        for (const control of configPanel.querySelectorAll('button, input, select, textarea')) {
          lockedControls.push([control, Boolean(control.disabled)]);
          control.disabled = true;
        }
      }
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
      }
      await favoriteWriteQueue;
      await waitForAutosaveIdle();
      const saveResponse = await sendMsg({
        action: 'SAVE_SETTINGS',
        settings: imported.settings,
        replaceFavoriteModelsByBaseURL: true
      });
      if (!saveResponse || saveResponse.error) throw new Error(saveResponse?.error?.message || 'Settings save failed');
      settingsSaved = true;

      if (imported.apiKey) {
        const keyResponse = await sendMsg({ action: 'SET_KEY', key: imported.apiKey });
        if (!keyResponse || keyResponse.error) throw new Error(keyResponse?.error?.message || 'API key save failed');
      }
      for (const [id, key] of Object.entries(imported.fallbackApiKeys)) {
        const keyResponse = await sendMsg({ action: 'SET_FALLBACK_KEY', id, key });
        if (!keyResponse || keyResponse.error) throw new Error(keyResponse?.error?.message || 'Fallback API key save failed');
      }

      if (inputApiKey) inputApiKey.value = '';
      await loadSettings();
      setConfigMsg(configMessageConnect, t(currentUiLocale, 'import_json_success'));
    } catch (err) {
      console.warn('[popup] Import JSON failed:', err);
      if (settingsSaved) {
        if (inputApiKey) inputApiKey.value = '';
        await loadSettings();
        setConfigMsg(configMessageConnect, t(currentUiLocale, 'import_json_partial'), true);
      } else {
        setConfigMsg(configMessageConnect, t(currentUiLocale, 'import_json_failed'), true);
      }
    } finally {
      importInProgress = false;
      for (const [control, wasDisabled] of lockedControls) control.disabled = wasDisabled;
      if (settingsSaved) {
        try { renderFallbackRows(); } catch {}
        try { renderAllModelDropdowns(); } catch {}
        evaluateActionReadiness();
      }
      if (inputImportConfigConnect) inputImportConfigConnect.value = '';
      if (inputImportConfig) inputImportConfig.value = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.triggerImportConfig = triggerImportConfig;
  }

  function broadcastWidgetPresentation(patch = {}) {
    const currentMascot = selectFabMascot ? selectFabMascot.value : 'default';
    const currentSize = inputFabSize ? (parseFloat(inputFabSize.value) || 1.0) : 1.0;
    broadcastWidgetPresentationState({
      selectFabMascot, inputFabSize, selectTheme, currentUiLocale,
      patch: { isPresentation: true, fabMascot: currentMascot, fabSize: currentSize, ...patch }
    });
  }

  const mascotPicker = setupMascotPicker({
    mascotSelectorGrid, selectFabMascot, inputFabSize, fabSizeValue, btnResetFabSize,
    onPresentationChange: (opts) => broadcastWidgetPresentation(opts),
    onDirty: () => markDirty(),
    attachListeners: false
  });
  function updateFabSizeDisplay(val, options = {}) { mascotPicker.updateFabSizeDisplay(val, options); }
  function applyFabMascot(mascot, options = {}) { mascotPicker.applyFabMascot(mascot, options); }

  // Tab Navigation Controller (with roving tabindex & sessionStorage memory)
  let logLoadGen = 0;

  function switchTab(targetTabId, subSection) {
    if (targetTabId === 'tab-config') {
      if (typeof openModal === 'function' && modalOverlay && activeModal !== 'config') {
        openModal('config');
      }
      if (subSection) switchConfigSubtab(subSection);
    } else if (targetTabId === 'tab-log') {
      if (typeof openModal === 'function' && modalOverlay && activeModal !== 'log') {
        openModal('log');
      }
    } else if (isModalOpen()) {
      closeModal();
    }

    if (!tabPanels[targetTabId]) targetTabId = 'tab-translate';
    activeTabNav = targetTabId;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('active_translator_tab', targetTabId);
    } catch (err) {
      console.warn('[popup] Failed to persist active_translator_tab:', err);
    }

    for (const btn of tabButtons) {
      const isSelected = btn.id === targetTabId;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      btn.classList.toggle('active', isSelected);
    }
    for (const [panelTabId, panelEl] of Object.entries(tabPanels)) {
      if (panelEl) panelEl.classList.toggle('hidden', panelTabId !== targetTabId);
    }
    if (targetTabId === 'tab-config' && subSection) switchConfigSubtab(subSection);
    if (targetTabId === 'tab-log' && !modalOverlay) loadErrorLog();
  }

  async function loadErrorLog({ highlightFirst = false } = {}) {
    if (!logList) return;
    const myGen = ++logLoadGen;
    try {
      const rawEntries = await fetchErrorLogEntries({ sendMsg });
      if (myGen !== logLoadGen) return;
      const entries = deduplicateLogEntries(rawEntries);
      if (entries.length === 0) {
        renderEmptyLogState(logList, t, currentUiLocale);
        return;
      }
      logList.innerHTML = '';
      entries.forEach((entry, idx) => {
        let retryBtn = null;
        if (isRetryableLogCode(entry.code)) {
          retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'btn btn-xs btn-outline log-retry-btn';
          retryBtn.textContent = t(currentUiLocale, 'log_retry');
          retryBtn.addEventListener('click', () => {
            closeModal();
            switchTab('tab-translate');
            if (btnTranslate && !btnTranslate.disabled) {
              btnTranslate.click();
            }
          });
          if (btnTranslate && btnTranslate.disabled) {
            retryBtn.disabled = true;
            if (btnTranslate.title) retryBtn.title = btnTranslate.title;
          }
        }
        logList.appendChild(renderLogEntryItem(entry, idx, highlightFirst, retryBtn));
      });
    } catch {}
  }

  if (btnClearLog) {
    btnClearLog.addEventListener('click', async () => {
      logLoadGen++;
      await clearErrorLogs({ logList, sendMsg, t, currentUiLocale });
    });
  }

  if (statusStrip) {
    statusStrip.addEventListener('click', () => {
      if (statusStrip.classList.contains('has-error')) {
        if (typeof openModal === 'function' && modalOverlay) openModal('log');
        else switchTab('tab-log');
      }
    });
  }

  if (tabList) {
    tabList.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-btn');
      if (btn && btn.id) {
        if (isModalOpen()) closeModal();
        switchTab(btn.id);
      }
    });
    tabList.addEventListener('keydown', (e) => {
      const currentIdx = tabButtons.findIndex(b => b.id === activeTabNav);
      handleRovingTabKeydown(e, tabButtons, currentIdx, (nextBtn) => {
        if (isModalOpen()) closeModal();
        switchTab(nextBtn.id);
      });
    });
  }

  // Config Sub-menu Navigation & Favorites Management (WI-21)
  let activeConfigSubtab = 'connect';

  function switchConfigSubtab(targetSubtabId) {
    activeConfigSubtab = targetSubtabId;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('active_config_subtab', targetSubtabId);
    } catch (err) {
      console.warn('[popup] Failed to persist active_config_subtab to sessionStorage:', err);
    }
    for (const btn of subtabButtons) {
      const isSelected = btn.dataset.subtab === targetSubtabId || btn.id === `subtab-${targetSubtabId}`;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      btn.classList.toggle('active', isSelected);
    }
    for (const [subtabKey, panelEl] of Object.entries(configSubpanels)) {
      if (panelEl) panelEl.classList.toggle('hidden', subtabKey !== targetSubtabId);
    }
    if (targetSubtabId === 'favorites') renderFavoritesSection();
  }

  // Restore remembered tab in current popup session (one-time compatibility migration for legacy tab-connect)
  try {
    let rememberedTab = sessionStorage.getItem('active_translator_tab');
    if (rememberedTab === 'tab-connect') {
      // One-time compatibility migration from legacy tab-connect to tab-config + connect subtab
      rememberedTab = 'tab-config';
      try {
        sessionStorage.setItem('active_translator_tab', 'tab-config');
        sessionStorage.setItem('active_config_subtab', 'connect');
      } catch (err) {
        console.warn('[popup] Failed to persist migrated tab state to sessionStorage:', err);
      }
      switchConfigSubtab('connect');
    }
    if (rememberedTab === 'tab-config') {
      if (typeof openModal === 'function' && modalOverlay) {
        openModal('config');
      }
      switchTab('tab-config');
    } else if (rememberedTab === 'tab-log') {
      if (typeof openModal === 'function' && modalOverlay) {
        openModal('log');
      }
      switchTab('tab-log');
    } else if (rememberedTab && tabPanels[rememberedTab]) {
      switchTab(rememberedTab);
    }
  } catch (err) {
    console.warn('[popup] Failed to restore remembered tab:', err);
  }

  function getAvailableModelsToAdd(scopeKey) {
    return filterAvailableModelsToAdd({ scopeKey, favoriteModelsByBaseURL, recommendedModels: RECOMMENDED_MODELS, discoveredModels });
  }

  function renderFavoritesSection() {
    const scopeKey = currentFavKey();
    const bucket = getFavoritesForKey(scopeKey);
    renderFavoritesView({
      favoritesList, favoritesCountBadge, favoritesSectionTitle, favoritesEmptyHint,
      selectAddFavorite, btnAddFavorite, favoritesAddHint, configMessageFavorites,
      scopeKey, bucket, availableModels: getAvailableModelsToAdd(scopeKey),
      recommendedModels: RECOMMENDED_MODELS, currentUiLocale, SVG_ICONS, t, setConfigMsg, saveFavoriteToggle,
      favoriteReasoningMap: favoriteReasoningByBaseURL[scopeKey] || {},
      discoveredModels,
      saveFavoriteReasoning: (modelId, effort) => saveFavoriteToggle(scopeKey, modelId, true, effort),
      onAfterChange: () => {
        // saveFavoriteToggle(scopeKey, modelId, false)
        renderFavoritesSection();
        renderAllModelDropdowns();
      }
    });
  }

  async function handleAddFavorite() {
    if (!selectAddFavorite) return;
    const modelId = selectAddFavorite.value.trim();
    if (!modelId) {
      setConfigMsg(configMessageFavorites, t(currentUiLocale, 'err_favorite_model_empty'), true);
      selectAddFavorite.focus();
      return;
    }
    const scopeKey = currentFavKey();
    if (!scopeKey) { setConfigMsg(configMessageFavorites, t(currentUiLocale, 'fav_need_base_url'), true); return; }
    const bucket = getFavoritesForKey(scopeKey);
    if (bucket.length >= 50 && !bucket.includes(modelId)) {
      setConfigMsg(configMessageFavorites, t(currentUiLocale, 'err_favorite_cap_reached'), true);
      return;
    }
    return handleAddFavoriteAction({
      selectAddFavorite, btnAddFavorite, configMessageFavorites, scopeKey, bucket,
      t, currentUiLocale, setConfigMsg, saveFavoriteToggle, getAvailableModelsToAdd,
      onAfterChange: () => {
        // saveFavoriteToggle(scopeKey, modelId, true);
        renderFavoritesSection();
        updateStarButton();
        renderAllModelDropdowns();
      }
    });
  }

  if (subtabNav) {
    subtabNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.subtab-btn');
      if (btn) switchConfigSubtab(btn.dataset.subtab || btn.id.replace('subtab-', ''));
    });

    subtabNav.addEventListener('keydown', (e) => {
      const currentIdx = subtabButtons.findIndex(b => (b.dataset.subtab === activeConfigSubtab || b.id === `subtab-${activeConfigSubtab}`));
      handleRovingTabKeydown(e, subtabButtons, currentIdx, (nextBtn) => {
        switchConfigSubtab(nextBtn.dataset.subtab || nextBtn.id.replace('subtab-', ''));
      });
    });
  }

  // Restore remembered config subtab
  try {
    const rememberedSubtab = sessionStorage.getItem('active_config_subtab');
    switchConfigSubtab(rememberedSubtab && configSubpanels[rememberedSubtab] ? rememberedSubtab : 'connect');
  } catch (err) {
    console.warn('[popup] Failed to restore remembered config subtab:', err);
    switchConfigSubtab('connect');
  }

  exposeWindowHelpers({ switchConfigSubtab, renderFavoritesSection, getAvailableModelsToAdd, handleAddFavorite });

  // Active Tab Discovery
  async function resolveActiveTab() {
    return resolveActiveTabModule({
      getActiveTab: () => activeTab, setActiveTab: (tab) => { activeTab = tab; },
      btnTranslate, btnRestore, updateStatus, currentUiLocale, t
    });
  }

  function setTranslateBusy(busy) {
    if (!btnTranslate) return;
    btnTranslate.disabled = busy;
    btnTranslate.classList.toggle('is-loading', Boolean(busy));
    const textSpan = btnTranslateText || btnTranslate.querySelector('#btn-translate-text');
    if (textSpan) textSpan.textContent = busy ? t(currentUiLocale, 'status_translating') : t(currentUiLocale, 'btn_translate');
  }

  function evaluateActionReadiness(restorableCount = 0) {
    evaluateActionReadinessHelper(restorableCount, {
      activeTab, hasStoredKey, savedSettings, inputBaseUrl, selectModel,
      btnTranslate, btnRestore, statusStrip, statusText, currentUiLocale, t,
      setTranslateBusy, updateStatus
    });
  }

  // Consent Management
  function setConsentUnknownUI(show) {
    if (!bannerConsentUnknown) return;
    bannerConsentUnknown.classList.toggle('hidden', !show);
    if (show) {
      if (bannerConsentUnknownText) bannerConsentUnknownText.textContent = t(currentUiLocale, 'consent_state_unknown');
      if (btnConsentRetryText) btnConsentRetryText.textContent = t(currentUiLocale, 'log_retry');
    }
  }

  async function loadConsent() {
    if (!activeTab || !activeTab.id || !activeTab.url || (!activeTab.url.startsWith('http://') && !activeTab.url.startsWith('https://'))) {
      currentConsent = { siteOrigin: null, siteEnabled: false, tabOverride: null, effective: 'off', authoritative: false };
      setConsentUnknownUI(false);
      updateAutoConsentWarningBanner();
      return null;
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'GET_CONSENT', tabId: activeTab.id }, (resp) => {
        if (chrome.runtime.lastError || !resp || resp.error) {
          if (resp && resp.error && resp.error.code === 'KEY_ACCESS_UNAVAILABLE') showKeyAccessBanner();
          currentConsent = { siteOrigin: null, siteEnabled: false, tabOverride: null, effective: 'off', authoritative: false };
          setConsentUnknownUI(true);
          updateAutoConsentWarningBanner();
          updateStatus('error', t(currentUiLocale, 'consent_state_unknown'));
          resolve(null);
          return;
        }
        currentConsent = { ...resp, authoritative: true };
        setConsentUnknownUI(false);
        updateAutoConsentWarningBanner();
        resolve(resp);
      });
    });
  }

  // Model Dropdown Builder (favorites group is Base URL scoped via `favs`)
  function populateSelect(selectEl, selectedVal, options = {}) {
    const showFavsOnly = Boolean(savedSettings && savedSettings.showFavoritesOnly);
    // fav_empty_hint_dropdown
    populateModelSelect(selectEl, selectedVal, {
      ...options,
      savedSettings,
      primaryFavorites,
      currentUiLocale,
      discoveredModels,
      RECOMMENDED_MODELS,
      DEFAULT_MODEL,
      t
    });
  }

  function updateStarButton() {
    if (!btnToggleFavorite || !selectModel) return;
    const curVal = selectModel.value;
    const liveKey = currentFavKey();
    const isFav = getFavoritesForKey(liveKey).includes(curVal);
    btnToggleFavorite.innerHTML = isFav ? SVG_ICONS.starFilled : SVG_ICONS.star;
    btnToggleFavorite.classList.toggle('favorited', isFav);
    btnToggleFavorite.disabled = !liveKey;
    btnToggleFavorite.title = !liveKey
      ? t(currentUiLocale, 'fav_need_base_url')
      : (isFav ? t(currentUiLocale, 'fav_remove') : t(currentUiLocale, 'fav_add'));
  }

  // Fallback row star reflects the row's own Base URL scope (own URL else primary)
  function updateFallbackStar(btn, fb, modelSelect) {
    updateFallbackStarButton(btn, fb, modelSelect, { favKeyForFallback, getFavoritesForKey, SVG_ICONS, currentUiLocale, t });
  }

  // Favorite Star Toggle Action (Sends partial SAVE_SETTINGS)
  if (btnToggleFavorite) {
    btnToggleFavorite.addEventListener('click', async () => {
      const curVal = selectModel?.value;
      if (!curVal) return;
      if (!settingsLoaded) {
        setConfigMsg(configMessageConnect, getSettingsNotLoadedMsg(), true);
        return;
      }

      const scopeKey = currentFavKey();
      if (!scopeKey) return;
      btnToggleFavorite.disabled = true;
      try {
        const desiredFavorite = !getFavoritesForKey(scopeKey).includes(curVal);
        await saveFavoriteToggle(scopeKey, curVal, desiredFavorite);
        // Align displayed scope to the live input without persisting baseURL:
        // the star must not autosave or otherwise change the configured URL.
        const liveScopeKey = currentFavKey();
        if (liveScopeKey !== lastFavKey) {
          lastFavKey = liveScopeKey;
          savedSettings.favoriteModels = getFavoritesForKey(lastFavKey);
        }
        renderAllModelDropdowns();
        if (typeof renderFavoritesSection === 'function') renderFavoritesSection();
        setConfigMsg(configMessageConnect, t(currentUiLocale, 'fav_saved'));
      } catch (err) {
        renderAllModelDropdowns();
        if (typeof renderFavoritesSection === 'function') renderFavoritesSection();
        setConfigMsg(configMessageConnect, t(currentUiLocale, 'fav_update_error', { error: (err && err.message) || t(currentUiLocale, 'err_unknown') }), true);
      } finally {
        btnToggleFavorite.disabled = !currentFavKey();
      }
    });
  }

  if (selectModel) {
    selectModel.addEventListener('change', () => {
      renderAllModelDropdowns();
      const pickedFavoriteEffort = pickFavoriteReasoningOption(selectReasoningEffort, selectModel.value, getFavoriteReasoningForModel(selectModel.value), discoveredModels);
      if (pickedFavoriteEffort && typeof renderAutoSites === 'function') renderAutoSites();
      evaluateActionReadiness();
      markDirty();
    });
  }

  // Fallbacks v2 UI Dynamic Rendering
  function wireFallbackFavButton(btnFallbackFav, fb, idx, modelSelect, modelWrap) {
      btnFallbackFav.addEventListener('click', async () => {
        if (!settingsLoaded) {
          setConfigMsg(configMessageConnect, getSettingsNotLoadedMsg(), true);
          return;
        }
        const curModel = modelSelect.value || fb.model;
        if (!curModel) return;
        const scopeKey = favKeyForFallback({ baseURL: (document.getElementById(`input-fallback-url-${idx}`)?.value || fb.baseURL || '') });
        if (!scopeKey) return;
        btnFallbackFav.disabled = true;
        try {
          const displayedBucket = getFavoritesForKey(scopeKey);
          const desiredFavorite = !displayedBucket.includes(curModel);
          await saveFavoriteToggle(scopeKey, curModel, desiredFavorite);
          renderAllModelDropdowns();
          setConfigMsg(configMessageConnect, t(currentUiLocale, 'fav_saved'));
        } catch (err) {
          renderAllModelDropdowns();
          setConfigMsg(configMessageConnect, t(currentUiLocale, 'fav_update_error', { error: (err && err.message) || t(currentUiLocale, 'err_cannot_save') }), true);
        } finally {
          btnFallbackFav.disabled = !favKeyForFallback({ baseURL: (document.getElementById(`input-fallback-url-${idx}`)?.value || fb.baseURL || '') });
        }
      });

      modelWrap.appendChild(modelSelect);
      modelWrap.appendChild(btnFallbackFav);
  }

  function renderFallbackRows() {
    // btn-fallback-fav-
    renderFallbackList({
      container: fallbackListEl, fallbacks, btnAddFallback, currentUiLocale, SVG_ICONS,
      fallbackKeyPresence, favKeyForFallback, getFavoritesForKey, updateFallbackStar,
      populateSelect, t, wireFavButton: wireFallbackFavButton,
      getModelInfo: (modelId) => findModelMetadata(discoveredModels, modelId),
      getFavoriteReasoning: getFavoriteReasoningForModel,
      callbacks: {
        onRemove: (fb, idx) => removeFallbackEntry(fb, idx, {
          isSettingsLoaded: () => settingsLoaded, setConfigMsg, configMessageConnect,
          getSettingsNotLoadedMsg, fallbackKeyPresence, fallbacks,
          renderFallbackRows, renderAllModelDropdowns, flushAutosave
        }),
        onUrlInput: () => markDirty(),
        onKeyChange: () => markDirty(),
        onModelChange: () => markDirty(),
        onReasoningChange: () => markDirty()
      }
    });
  }

  function renderAllModelDropdowns() {
    populateAllModelDropdowns({
      selectModel, savedSettings, DEFAULT_MODEL, populateSelect, fallbacks,
      RECOMMENDED_MODELS, favKeyForFallback, getFavoritesForKey, updateFallbackStar,
      autoTranslateSites, currentUiLocale, t, primaryFavorites, updateStarButton,
      renderFavoritesSection
    });
    syncReasoningSelectsInDom({ selectReasoningEffort, selectModel, savedSettings, DEFAULT_MODEL, fallbacks, discoveredModels, doc: document, currentUiLocale, t });
    if (typeof renderAutoSites === 'function') renderAutoSites();
  }

  // Model Loading via LIST_MODELS (Cache-First)
  async function loadModels({ forceRefresh = false } = {}) {
    if (!isDataConsentAccepted(savedSettings)) {
      return;
    }
    if (forceRefresh && btnRefreshModels) {
      btnRefreshModels.disabled = true;
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'LIST_MODELS', forceRefresh }, (resp) => {
        handleListModelsResponse(resp, {
          forceRefresh, btnRefreshModels, currentUiLocale, t, configMessageConnect,
          setConfigMsg, showKeyAccessBanner,
          setDiscoveredModels: (models) => { discoveredModels = models; },
          renderAllModelDropdowns, evaluateActionReadiness
        });
        resolve();
      });
    });
  }

  if (btnRefreshModels) {
    btnRefreshModels.addEventListener('click', async () => {
      if (!isDataConsentAccepted(savedSettings)) {
        openModal('consent');
        return;
      }
      // Host permission needs a user gesture — ensure it here before fetch.
      const perm = await ensureBaseUrlPermission();
      if (!perm.ok) {
        setConfigMsg(configMessageConnect, perm.reason === 'invalid' ? t(currentUiLocale, 'err_base_url_invalid') : t(currentUiLocale, 'err_base_url_perm_needed'), true);
        updateStatus('error', t(currentUiLocale, 'err_perm_required_base'));
        return;
      }
      await loadModels({ forceRefresh: true });
    });
  }

  // Background Push Listener: MODELS_UPDATED & TRANSLATE_TERMINAL_ERROR
  if (typeof chrome !== 'undefined' && chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.action === 'MODELS_UPDATED' && Array.isArray(msg.models)) {
        discoveredModels = msg.models;
        renderAllModelDropdowns();
        evaluateActionReadiness();
      }
      if (msg && msg.action === 'TRANSLATE_TERMINAL_ERROR') {
        if (typeof openModal === 'function' && modalOverlay) {
          openModal('log', { highlightFirst: true });
        } else {
          switchTab('tab-log');
          loadErrorLog({ highlightFirst: true });
        }
      }
    });
  }

  // Settings Loading via GET_SETTINGS
  async function loadSettings() {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome?.runtime?.sendMessage) {
        resolve(false);
        return;
      }
      chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, (resp) => {
        if (chrome.runtime.lastError || !resp || resp.error) {
          const err = (resp && resp.error) || chrome.runtime.lastError || {};
          if (err.code === 'KEY_ACCESS_UNAVAILABLE') {
            showKeyAccessBanner();
          }
          updateStatus('error', t(currentUiLocale, 'err_load_settings_failed', { code: err.code || 'ERROR', msg: err.message || t(currentUiLocale, 'err_unknown') }));
          resolve(false);
          return;
        }
        if (resp && resp.settings) {
          savedSettings = { ...resp.settings };
          if (resp.settings.translationMode) currentMode = resp.settings.translationMode;
          favoriteModelsByBaseURL = (resp.settings.favoriteModelsByBaseURL && typeof resp.settings.favoriteModelsByBaseURL === 'object' && !Array.isArray(resp.settings.favoriteModelsByBaseURL))
            ? JSON.parse(JSON.stringify(resp.settings.favoriteModelsByBaseURL))
            : {};
          favoriteReasoningByBaseURL = (resp.settings.favoriteReasoningByBaseURL && typeof resp.settings.favoriteReasoningByBaseURL === 'object' && !Array.isArray(resp.settings.favoriteReasoningByBaseURL))
            ? JSON.parse(JSON.stringify(resp.settings.favoriteReasoningByBaseURL))
            : {};
          lastFavKey = normalizeBaseURLKey(resp.settings.baseURL || '');
          fallbacks = Array.isArray(resp.settings.fallbacks) ? JSON.parse(JSON.stringify(resp.settings.fallbacks)) : [];
          autoTranslateSites = Array.isArray(resp.settings.autoTranslateSites) ? [...resp.settings.autoTranslateSites] : [];
          hasStoredKey = Boolean(resp.hasKey);
          fallbackKeyPresence = resp.fallbackKeyPresence || {};

          if (checkboxExportKeys) {
            checkboxExportKeys.checked = typeof resp.settings.exportIncludeKeys === 'boolean'
              ? resp.settings.exportIncludeKeys
              : true;
          }

          hydrateSettingsInputs(savedSettings, {
            SOURCE_LANGS, TARGET_LANGS, DEFAULT_MODEL, inputBaseUrl, selectSrcLang, selectTgtLang,
            checkboxWidgetVisible, checkboxWidgetVisibleAppearance, checkboxFavoritesOnly,
            inputRateTab, inputRateSite, inputRateConcurrency, keyStatusIndicator, inputApiKey,
            selectReasoningEffort, discoveredModels,
            hasStoredKey, currentUiLocale: resp.settings.uiLocale || 'vi', t
          });

          applyTheme(resp.settings.theme || 'dark');
          applyFontScale(resp.settings.uiFontScale || 'md');
          updateFabSizeDisplay(typeof resp.settings.fabSize === 'number' ? resp.settings.fabSize : 1.0, { broadcast: false });
          applyFabMascot(resp.settings.fabMascot || 'default', { broadcast: false });

          if (selectModel) selectModel.value = resp.settings.model || DEFAULT_MODEL;
          applyUiLocale(resp.settings.uiLocale || 'vi');
          if (selectSrcLang && savedSettings.sourceLanguage) {
            const rawSrc = savedSettings.sourceLanguage;
            selectSrcLang.value = SOURCE_LANGS.some(l => l.code === rawSrc) ? rawSrc : 'auto';
          }
          if (selectTgtLang && savedSettings.targetLanguage) {
            const rawTgt = savedSettings.targetLanguage;
            selectTgtLang.value = TARGET_LANGS.some(l => l.code === rawTgt) ? rawTgt : 'vi';
          }
          try { renderAllModelDropdowns(); } catch (e) { try { console.error('[popup] renderAllModelDropdowns failed:', e && e.message); } catch {} }
          if (typeof updatePrivacyNote === 'function') updatePrivacyNote(resp.settings.baseURL);
          resolve(true);
          return;
        }
        updateStatus('error', t(currentUiLocale, 'err_load_saved_settings_failed'));
        resolve(false);
      });
    });
  }

  // Telemetry Formatters
  function formatElapsed(ms) { return formatElapsedModule(ms); }

  function formatDetail(state, data = {}) {
    if (state === 'translated') {
      const normalized = typeof data.totalCollected === 'number'
        ? { ...data, totalApplied: Math.min(data.totalApplied || 0, data.totalCollected) }
        : data;
      return formatDetailModule('translated', normalized, { currentUiLocale, t, showKeyAccessBanner, selectModel, DEFAULT_MODEL });
    }
    if (state === 'error') {
      return formatDetailModule('error', data, { currentUiLocale, t, showKeyAccessBanner, selectModel, DEFAULT_MODEL });
    }
    return formatDetailModule(state, data, { currentUiLocale, t, showKeyAccessBanner, selectModel, DEFAULT_MODEL });
  }

  // Check tab status and queue status
  async function checkTabStatus() {
    if (!activeTab || !activeTab.id) return;
    try {
      chrome.tabs.sendMessage(activeTab.id, { action: 'CONTENT_GET_STATUS' }, (resp) => {
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          stopPolling();
          evaluateActionReadiness(0);
          return;
        }

        const st = resp.status;
        // Scroll batches that only fail must surface the provider error
        // instead of pretending to watch forever. Keep polling (no
        // stopPolling) so a later recovery updates the strip.
        if (st.lastError && (st.totalFailed || 0) > 0 && (st.totalApplied || 0) === 0) {
          if (st.watching === false) stopPolling(); else startPolling();
          updateStatus('error', formatDetail('error', { ...buildStatusErrorPayload(st, st.lastError) }), st);
          evaluateActionReadiness(resp.restorableCount || 0);
        } else if (st.watching === true || (st.watching !== false && st.mode === 'scroll-follow' && (st.state === 'translating' || st.state === 'done'))) {
          startPolling();
          updateStatus('watching', formatDetail('watching', { ...st, lastError: st.lastError }), st);
          evaluateActionReadiness(resp.restorableCount || 0);
        } else if (st.state === 'done') {
          stopPolling();
          updateStatus('translated', formatDetail('translated', {
            totalApplied: st.totalApplied, totalCollected: st.totalCollected,
            totalFailed: st.totalFailed, failed: st.totalFailed,
            elapsedMs: st.elapsedMs, model: st.model, actualModel: st.actualModel, fallbackIndex: st.fallbackIndex
          }), st);
          evaluateActionReadiness(resp.restorableCount || 0);
        } else if (st.state === 'restored') {
          stopPolling();
          updateStatus('restored', t(currentUiLocale, 'detail_restored_nodes', { count: st.totalRestored }));
          evaluateActionReadiness(0);
        } else if (st.state === 'translating') {
          startPolling();
          pollTranslatingQueueStatus({ tabId: activeTab.id, st, t, currentUiLocale, updateStatus });
          if (btnTranslate) btnTranslate.disabled = true;
          if (btnRestore) btnRestore.disabled = true;
        } else if (st.state === 'error') {
          stopPolling();
          updateStatus('error', formatDetail('error', buildStatusErrorPayload(st, st.error)));
          evaluateActionReadiness(resp.restorableCount || 0);
        } else {
          stopPolling();
          evaluateActionReadiness(resp.restorableCount || 0);
        }
      });
    } catch {
      stopPolling();
    }
  }

  // Connect tab: autosave (no save button). Typing/changing any field persists
  // to storage automatically. Host permission needs a user gesture, so it is
  // granted via the shield button or at Translate time — never inside autosave.
  if (inputBaseUrl) {
    inputBaseUrl.addEventListener('input', () => {
      if (typeof updatePrivacyNote === 'function') updatePrivacyNote(inputBaseUrl.value);
      if (typeof renderFavoritesSection === 'function') renderFavoritesSection();
      markDirty();
    });
    inputBaseUrl.addEventListener('change', () => {
      if (typeof updatePrivacyNote === 'function') updatePrivacyNote(inputBaseUrl.value);
      // Switching Base URL only swaps which map bucket is displayed.
      try {
        const nextKey = currentFavKey();
        if (nextKey !== lastFavKey) {
          lastFavKey = nextKey;
          savedSettings.favoriteModels = primaryFavorites();
          renderAllModelDropdowns();
          if (typeof renderFavoritesSection === 'function') renderFavoritesSection();
          evaluateActionReadiness();
        }
      } catch {}
      refreshBasePermState();
    });
  }

  if (inputApiKey) {
    inputApiKey.addEventListener('change', () => markDirty());
  }

  // Rate Limits Inputs (WI-28) — synced with RATE_LIMIT_BOUNDS (20 / 60 / 4)
  const { setupRateLimitInput } = createRateLimitsController({
    rateLimitsHint, t, getCurrentUiLocale: () => currentUiLocale, markDirty
  });
  if (inputRateTab) setupRateLimitInput(inputRateTab, RATE_LIMIT_BOUNDS.tabMaxBatches.min, RATE_LIMIT_BOUNDS.tabMaxBatches.max, RATE_LIMIT_BOUNDS.tabMaxBatches.default);
  if (inputRateSite) setupRateLimitInput(inputRateSite, RATE_LIMIT_BOUNDS.siteMaxBatches.min, RATE_LIMIT_BOUNDS.siteMaxBatches.max, RATE_LIMIT_BOUNDS.siteMaxBatches.default);
  if (inputRateConcurrency) setupRateLimitInput(inputRateConcurrency, RATE_LIMIT_BOUNDS.providerConcurrency.min, RATE_LIMIT_BOUNDS.providerConcurrency.max, RATE_LIMIT_BOUNDS.providerConcurrency.default);

  async function ensureBaseUrlPermission() { return ensureBaseUrlPermissionModule(inputBaseUrl?.value, { refreshBasePermState }); }
  async function refreshBasePermState() {
    return refreshBasePermStateModule({ btnBasePerm, rawUrl: inputBaseUrl?.value, currentUiLocale, t });
  }

  if (checkboxExportKeys) {
    checkboxExportKeys.addEventListener('change', () => {
      savedSettings.exportIncludeKeys = Boolean(checkboxExportKeys.checked);
      markDirty();
    });
  }

  if (mascotSelectorGrid) {
    mascotSelectorGrid.addEventListener('click', (e) => {
      const chip = e.target.closest('.mascot-chip');
      if (chip && chip.dataset.mascot) {
        applyFabMascot(chip.dataset.mascot);
        markDirty();
      }
    });
    mascotSelectorGrid.addEventListener('keydown', (e) => {
      const chips = Array.from(mascotSelectorGrid.querySelectorAll('.mascot-chip'));
      if (chips.length === 0) return;
      const activeIdx = chips.findIndex((c) => c.classList.contains('active'));
      let nextIdx = -1;

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        nextIdx = activeIdx >= 0 ? (activeIdx + 1) % chips.length : 0;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        nextIdx = activeIdx >= 0 ? (activeIdx - 1 + chips.length) % chips.length : chips.length - 1;
      } else if (e.key === ' ' || e.key === 'Enter') {
        const chip = e.target.closest('.mascot-chip');
        if (chip && chip.dataset.mascot) {
          e.preventDefault();
          applyFabMascot(chip.dataset.mascot);
          markDirty();
        }
      }

      if (nextIdx >= 0) {
        const targetChip = chips[nextIdx];
        if (targetChip && targetChip.dataset.mascot) {
          applyFabMascot(targetChip.dataset.mascot);
          targetChip.focus();
          markDirty();
        }
      }
    });
  }

  // Header Settings Menu & Modal Triggers
  setupModalAndMenuTriggers({
    btnHeaderMenu, menuBackdrop, menuItemConfig, menuItemLog, menuItemImport,
    inputImportConfig, menuItemExport, modalBackdrop, modalCloseBtn,
    btnExportConfigConnect, btnImportConfigConnect, inputImportConfigConnect,
    toggleMenu, closeMenu, openModal, triggerExportConfig, triggerImportConfig,
    isModalOpen, closeModal, menuOverlay, handleModalFocusTrap
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isModalOpen()) {
        e.preventDefault();
        closeModal();
      } else if (menuOverlay && menuOverlay.style.display !== 'none') {
        e.preventDefault();
        closeMenu();
      }
    } else if (e.key === 'Tab') {
      handleModalFocusTrap(e);
    }
  });

  // Privacy Note & Data Consent Modal (WI-51)
  function updatePrivacyNote(baseURL) {
    updatePrivacyNoteModule({
      privacyNote, baseURL,
      rawUrl: inputBaseUrl?.value,
      savedBaseUrl: savedSettings?.baseURL,
      currentUiLocale, t
    });
  }

  if (btnConsentAccept) {
    btnConsentAccept.addEventListener('click', async () => {
      btnConsentAccept.disabled = true;
      const consentPayload = {
        version: CURRENT_DATA_CONSENT_VERSION,
        acceptedAt: new Date().toISOString()
      };
      const res = await sendMsg({
        action: 'SAVE_SETTINGS',
        settings: { dataConsent: consentPayload }
      });
      btnConsentAccept.disabled = false;
      if (res?.ok !== true) {
        updateStatus('error', t(currentUiLocale, 'err_save_settings_failed'));
        return;
      }
      savedSettings.dataConsent = consentPayload;
      closeModal();
      evaluateActionReadiness();
      updateStatus('ready', t(currentUiLocale, 'status_ready_detail'));
      if (hasStoredKey) {
        loadModels({ forceRefresh: false }).catch(() => {});
      }
    });
  }

  if (btnConsentDecline) {
    btnConsentDecline.addEventListener('click', async () => {
      btnConsentDecline.disabled = true;
      const declinedConsent = {
        version: CURRENT_DATA_CONSENT_VERSION,
        acceptedAt: null
      };
      try {
        const res = await sendMsg({
          action: 'SAVE_SETTINGS',
          settings: { dataConsent: declinedConsent }
        });
        if (res?.ok !== true) {
          updateStatus('error', t(currentUiLocale, 'err_save_settings_failed'));
          return;
        }
        savedSettings.dataConsent = declinedConsent;
        closeModal();
        evaluateActionReadiness();
        updateStatus('unconfigured', t(currentUiLocale, 'consent_status_declined'));
      } catch {
        updateStatus('error', t(currentUiLocale, 'err_save_settings_failed'));
      } finally {
        btnConsentDecline.disabled = false;
      }
    });
  }

  if (btnConsentRetry) {
    btnConsentRetry.addEventListener('click', async () => {
      btnConsentRetry.disabled = true;
      try {
        await loadConsent();
      } finally {
        btnConsentRetry.disabled = false;
      }
    });
  }

  const {
    updateAutoConsentWarningBanner, enableSiteForOrigin, refreshSiteDots, renderAutoSites, openDraftAutoSite
  } = createAutoSitePanelController({
    elements, SVG_ICONS, SOURCE_LANGS, TARGET_LANGS, getLanguageLabel, populateSelect, primaryFavorites,
    renderAutoSitesList, updateAutoConsentWarningBannerModule, sendMsg, t,
    getState: () => ({
      activeTab, settingsLoaded, savedSettings, currentConsent, autoTranslateSites, currentUiLocale,
      primaryModel: (selectModel && selectModel.value) || savedSettings.model || DEFAULT_MODEL,
      primaryReasoningEffort: selectReasoningEffort ? selectReasoningEffort.value : (savedSettings.reasoningEffort || ''),
      discoveredModels, getFavoriteReasoning: getFavoriteReasoningForModel
    }),
    setAutoTranslateSites: (list) => { autoTranslateSites = list; },
    loadConsent, markDirty, getSettingsNotLoadedMsg, quiesceAutosave
  });

  wirePopupFormControls({
    elements, SVG_ICONS, DEFAULT_MODEL, RECOMMENDED_MODELS, t,
    getState: () => ({ activeTab, settingsLoaded, savedSettings, currentConsent, autoTranslateSites, currentMode, currentUiLocale, fallbacks }),
    setState: (patch) => {
      if ('hasStoredKey' in patch) hasStoredKey = patch.hasStoredKey;
      if ('fallbackKeyPresence' in patch) fallbackKeyPresence = patch.fallbackKeyPresence;
    },
    actions: {
      markDirty, flushAutosave, ensureBaseUrlPermission, checkTabStatus, setConfigMsg,
      renderFallbackRows, renderAllModelDropdowns, evaluateActionReadiness, getSettingsNotLoadedMsg,
      handleAddFavorite, applyUiLocale, applyTheme, applyFontScale, updateFabSizeDisplay,
      openModal, openDraftAutoSite, enableSiteForOrigin, updateStatus, loadConsent, refreshSiteDots,
      updateAutoConsentWarningBanner, setTranslateBusy, startPolling, stopPolling, formatDetail,
      onReasoningEffortChange: () => {
        markDirty();
        if (typeof renderAutoSites === 'function') renderAutoSites();
      }
    }
  });

  exposeWindowHelpers({
    openModal, closeModal, isModalOpen, getModalFocusableElements,
    handleModalFocusTrap, setBackgroundInert, restoreFocusAfterModal, isElementVisibleAndEnabled
  });

  // Initial UI render (no widget broadcasts on popup boot)
  applyUiLocale('vi');
  applyTheme('dark');
  applyFontScale('md');
  updateFabSizeDisplay(1.0, { broadcast: false });
  applyFabMascot('default', { broadcast: false });
  if (typeof updatePrivacyNote === 'function') updatePrivacyNote();

  // Initial Sequence (writes stay blocked until settings load succeeds)
  settingsLoaded = await loadSettings();
  await refreshBasePermState();
  if (typeof updatePrivacyNote === 'function') updatePrivacyNote();

  const consentAccepted = isDataConsentAccepted(savedSettings);
  if (!consentAccepted) {
    openModal('consent');
  }

  const tabOk = await resolveActiveTab();
  if (tabOk) {
    await loadConsent();
    if (hasStoredKey && consentAccepted) {
      // Cache-first: only reads local cache on open, does NOT force refresh from network
      loadModels({ forceRefresh: false }).catch(() => {});
    }
    await checkTabStatus();
  }
});
}
