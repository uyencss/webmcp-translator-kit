// WebMCP Translator Kit — Popup Module: Settings & Control Wiring Controller
// Extracts cohesive DOM hydration and non-contract control event wiring from popup.js.

import { normalizeOrigin } from '../../consent.mjs';
import { RATE_LIMIT_BOUNDS } from '../../settings.mjs';
import { handleDeleteApiKey } from './config-io.mjs';
import { handleTranslatePage, handleRestorePage } from './page-actions.mjs';
import { renderReasoningSelect } from './reasoning-view.mjs';
import { findModelMetadata } from '../../reasoning.mjs';

export function hydrateSettingsInputs(settings, {
  SOURCE_LANGS,
  TARGET_LANGS,
  DEFAULT_MODEL,
  inputBaseUrl,
  selectSrcLang,
  selectTgtLang,
  checkboxWidgetVisible,
  checkboxWidgetVisibleAppearance,
  checkboxFavoritesOnly,
  inputRateTab,
  inputRateSite,
  inputRateConcurrency,
  keyStatusIndicator,
  inputApiKey,
  selectReasoningEffort,
  discoveredModels = [],
  hasStoredKey,
  currentUiLocale,
  t
}) {
  if (settings.sourceLanguage && !SOURCE_LANGS.some(l => l.code === settings.sourceLanguage)) settings.sourceLanguage = 'auto';
  if (settings.targetLanguage && !TARGET_LANGS.some(l => l.code === settings.targetLanguage)) settings.targetLanguage = 'vi';
  if (inputBaseUrl) inputBaseUrl.value = settings.baseURL || 'http://localhost:8080/v1';

  if (typeof settings.widgetVisible === 'boolean') {
    if (checkboxWidgetVisible) checkboxWidgetVisible.checked = settings.widgetVisible;
    if (checkboxWidgetVisibleAppearance) checkboxWidgetVisibleAppearance.checked = settings.widgetVisible;
  }
  if (checkboxFavoritesOnly && typeof settings.showFavoritesOnly === 'boolean') {
    checkboxFavoritesOnly.checked = settings.showFavoritesOnly;
  }
  if (inputRateTab) inputRateTab.value = typeof settings.rateLimits?.tab?.maxBatches === 'number' ? settings.rateLimits.tab.maxBatches : RATE_LIMIT_BOUNDS.tabMaxBatches.default;
  if (inputRateSite) inputRateSite.value = typeof settings.rateLimits?.site?.maxBatches === 'number' ? settings.rateLimits.site.maxBatches : RATE_LIMIT_BOUNDS.siteMaxBatches.default;
  if (inputRateConcurrency) inputRateConcurrency.value = typeof settings.providerConcurrency === 'number' ? settings.providerConcurrency : RATE_LIMIT_BOUNDS.providerConcurrency.default;

  if (selectReasoningEffort) {
    const primaryModel = settings.model || DEFAULT_MODEL;
    renderReasoningSelect(selectReasoningEffort, primaryModel, settings.reasoningEffort || '', {
      currentUiLocale,
      t,
      modelInfo: findModelMetadata(discoveredModels, primaryModel)
    });
  }

  if (keyStatusIndicator) {
    const statusKey = hasStoredKey ? 'conn_key_stored' : 'conn_key_not_stored';
    keyStatusIndicator.setAttribute('data-i18n', statusKey);
    keyStatusIndicator.textContent = t(currentUiLocale, statusKey);
  }
  if (inputApiKey && !inputApiKey.value) {
    const placeholderKey = hasStoredKey ? 'conn_key_placeholder_saved' : 'conn_api_key_placeholder';
    inputApiKey.placeholder = t(currentUiLocale, placeholderKey);
    inputApiKey.setAttribute('data-i18n-placeholder', placeholderKey);
  }
}

export function wirePopupFormControls({
  elements,
  SVG_ICONS,
  DEFAULT_MODEL,
  RECOMMENDED_MODELS,
  getState,
  setState,
  t,
  actions
}) {
  const {
    btnToggleKey, inputApiKey, btnBasePerm, btnDeleteKey,
    keyStatusIndicator, configMessageConnect, btnAddFallback, selectSrcLang,
    selectTgtLang, checkboxWidgetVisible, checkboxWidgetVisibleAppearance,
    selectUiLocale, selectTheme, selectUiFontScale, inputFabSize, btnResetFabSize,
    privacyNote, btnAddCurrentSite, btnBannerEnableSite, btnTranslate, btnRestore,
    btnAddFavorite, selectAddFavorite, checkboxFavoritesOnly, selectModel, selectReasoningEffort
  } = elements;

  if (btnToggleKey && inputApiKey) {
    btnToggleKey.addEventListener('click', () => {
      if (inputApiKey.type === 'password') {
        inputApiKey.type = 'text';
        btnToggleKey.innerHTML = SVG_ICONS.eyeOff;
      } else {
        inputApiKey.type = 'password';
        btnToggleKey.innerHTML = SVG_ICONS.eye;
      }
    });
  }

  if (btnBasePerm) {
    btnBasePerm.addEventListener('click', async () => {
      btnBasePerm.disabled = true;
      try {
        await actions.ensureBaseUrlPermission();
      } finally {
        btnBasePerm.disabled = false;
      }
      await actions.checkTabStatus();
    });
  }

  if (btnDeleteKey) {
    btnDeleteKey.addEventListener('click', async () => {
      await handleDeleteApiKey({
        btnDeleteKey, inputApiKey, keyStatusIndicator, currentUiLocale: getState().currentUiLocale, t,
        configMessageConnect, setConfigMsg: actions.setConfigMsg, renderFallbackRows: actions.renderFallbackRows,
        evaluateActionReadiness: actions.evaluateActionReadiness, checkTabStatus: actions.checkTabStatus,
        onKeyDeleted: () => { setState({ hasStoredKey: false, fallbackKeyPresence: {} }); }
      });
    });
  }

  if (btnAddFallback) {
    btnAddFallback.addEventListener('click', () => {
      const st = getState();
      if (st.fallbacks.length >= 2) return;
      if (!st.settingsLoaded) {
        actions.setConfigMsg(configMessageConnect, actions.getSettingsNotLoadedMsg(), true);
        return;
      }
      const usedIds = new Set(st.fallbacks.map(f => f.id));
      const nextId = !usedIds.has('fb1') ? 'fb1' : 'fb2';
      const defaultFbModel = RECOMMENDED_MODELS[1] || DEFAULT_MODEL;
      st.fallbacks.push({ id: nextId, model: defaultFbModel, baseURL: '', reasoningEffort: '' });
      actions.renderFallbackRows();
      actions.renderAllModelDropdowns();
      actions.flushAutosave();
    });
  }

  if (btnAddFavorite) btnAddFavorite.addEventListener('click', actions.handleAddFavorite);
  if (selectAddFavorite) {
    selectAddFavorite.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        actions.handleAddFavorite();
      }
    });
  }
  if (checkboxFavoritesOnly) {
    checkboxFavoritesOnly.addEventListener('change', () => {
      getState().savedSettings.showFavoritesOnly = Boolean(checkboxFavoritesOnly.checked);
      actions.renderAllModelDropdowns();
      actions.markDirty();
    });
  }

  if (selectReasoningEffort) {
    selectReasoningEffort.addEventListener('change', () => {
      if (typeof actions.onReasoningEffortChange === 'function') {
        actions.onReasoningEffortChange(selectReasoningEffort.value);
      } else {
        actions.markDirty();
      }
    });
  }

  if (selectSrcLang) selectSrcLang.addEventListener('change', () => actions.markDirty());
  if (selectTgtLang) selectTgtLang.addEventListener('change', () => actions.markDirty());
  if (checkboxWidgetVisible) {
    checkboxWidgetVisible.addEventListener('change', () => {
      if (checkboxWidgetVisibleAppearance) checkboxWidgetVisibleAppearance.checked = checkboxWidgetVisible.checked;
      actions.markDirty();
    });
  }
  if (checkboxWidgetVisibleAppearance) {
    checkboxWidgetVisibleAppearance.addEventListener('change', () => {
      if (checkboxWidgetVisible) checkboxWidgetVisible.checked = checkboxWidgetVisibleAppearance.checked;
      actions.markDirty();
    });
  }
  if (selectUiLocale) selectUiLocale.addEventListener('change', () => { actions.applyUiLocale(selectUiLocale.value); actions.markDirty(); });
  if (selectTheme) selectTheme.addEventListener('change', () => { actions.applyTheme(selectTheme.value); actions.markDirty(); });
  if (selectUiFontScale) selectUiFontScale.addEventListener('change', () => { actions.applyFontScale(selectUiFontScale.value); actions.markDirty(); });
  if (inputFabSize) inputFabSize.addEventListener('input', () => { actions.updateFabSizeDisplay(inputFabSize.value); actions.markDirty(); });
  if (btnResetFabSize) btnResetFabSize.addEventListener('click', () => { actions.updateFabSizeDisplay(1.0); actions.markDirty(); });

  if (privacyNote) {
    privacyNote.style.cursor = 'pointer';
    privacyNote.addEventListener('click', () => actions.openModal('consent', { opener: privacyNote }));
    privacyNote.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        actions.openModal('consent', { opener: privacyNote });
      }
    });
  }

  if (btnAddCurrentSite) btnAddCurrentSite.addEventListener('click', actions.openDraftAutoSite);
  if (btnBannerEnableSite) {
    btnBannerEnableSite.addEventListener('click', async () => {
      const st = getState();
      const origin = st.currentConsent?.siteOrigin || (st.activeTab?.url ? normalizeOrigin(st.activeTab.url) : null);
      if (!origin) return;
      btnBannerEnableSite.disabled = true;
      let res;
      try {
        res = await actions.enableSiteForOrigin(origin);
      } finally {
        btnBannerEnableSite.disabled = false;
      }
      if (!res || !res.ok) {
        actions.updateStatus('error', res?.reason === 'permission' ? t(st.currentUiLocale, 'err_perm_required_site') : t(st.currentUiLocale, 'err_enable_site_failed_short'));
        return;
      }
      await actions.loadConsent();
      await actions.refreshSiteDots();
      actions.updateAutoConsentWarningBanner();
      actions.evaluateActionReadiness();
    });
  }

  if (btnTranslate) {
    btnTranslate.addEventListener('click', async () => {
      const st = getState();
      await handleTranslatePage({
        activeTab: st.activeTab, settingsLoaded: st.settingsLoaded, savedSettings: st.savedSettings,
        currentConsent: st.currentConsent, autoTranslateSites: st.autoTranslateSites, currentMode: st.currentMode,
        selectModel, selectSrcLang, selectTgtLang, btnTranslate, btnRestore, configMessageConnect,
        DEFAULT_MODEL, currentUiLocale: st.currentUiLocale, t, openModal: actions.openModal,
        updateStatus: actions.updateStatus, evaluateActionReadiness: actions.evaluateActionReadiness,
        setTranslateBusy: actions.setTranslateBusy, startPolling: actions.startPolling, stopPolling: actions.stopPolling,
        flushAutosave: actions.flushAutosave, ensureBaseUrlPermission: actions.ensureBaseUrlPermission,
        enableSiteForOrigin: actions.enableSiteForOrigin, loadConsent: actions.loadConsent,
        formatDetail: actions.formatDetail, getSettingsNotLoadedMsg: actions.getSettingsNotLoadedMsg
      });
    });
  }

  if (btnRestore) {
    btnRestore.addEventListener('click', async () => {
      const st = getState();
      await handleRestorePage({
        activeTab: st.activeTab, btnRestore, currentUiLocale: st.currentUiLocale, t,
        updateStatus: actions.updateStatus, evaluateActionReadiness: actions.evaluateActionReadiness,
        formatDetail: actions.formatDetail, stopPolling: actions.stopPolling
      });
    });
  }
}
