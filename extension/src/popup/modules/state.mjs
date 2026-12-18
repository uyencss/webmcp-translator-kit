// WebMCP Translator Kit — Popup Module: State & Autosave
// Handles rate limit clamping, dirty state tracking, and settings patch generation

import {
  clampTabMaxBatches,
  clampSiteMaxBatches,
  clampProviderConcurrency,
  clampFabSize
} from '../../settings.mjs';
import { getReasoningSelectValue } from './reasoning-view.mjs';
import { findModelMetadata } from '../../reasoning.mjs';

export function clampRateLimitTunables({ tabBatches, siteBatches, concurrency } = {}) {
  return {
    tabBatches: clampTabMaxBatches(tabBatches),
    siteBatches: clampSiteMaxBatches(siteBatches),
    concurrency: clampProviderConcurrency(concurrency)
  };
}

export function buildRateLimitsConfig({
  tabBatches,
  siteBatches,
  concurrency,
  savedLimits = {}
} = {}) {
  const clamped = clampRateLimitTunables({ tabBatches, siteBatches, concurrency });
  return {
    providerConcurrency: clamped.concurrency,
    rateLimits: {
      windowSeconds: 60,
      tab: {
        maxBatches: clamped.tabBatches,
        maxSourceCodePoints: savedLimits?.tab?.maxSourceCodePoints || 12000
      },
      site: {
        maxBatches: clamped.siteBatches,
        maxSourceCodePoints: savedLimits?.site?.maxSourceCodePoints || 36000
      }
    }
  };
}

export function collectCleanFallbacks({
  fallbacks = [],
  doc = typeof document !== 'undefined' ? document : null,
  isSecureOrLoopbackBaseURL,
  currentUiLocale,
  t,
  DEFAULT_MODEL = 'ag/gemini-3.1-pro-low',
  discoveredModels = []
} = {}) {
  const out = [];
  for (let i = 0; i < fallbacks.length; i++) {
    const fb = fallbacks[i];
    const fbUrlInput = doc ? doc.getElementById(`input-fallback-url-${i}`) : null;
    const fbModelSelect = doc ? doc.getElementById(`select-fallback-${i}`) : null;
    const fbUrl = fbUrlInput ? fbUrlInput.value.trim() : (fb.baseURL || '');
    const fbModel = fbModelSelect ? fbModelSelect.value : (fb.model || DEFAULT_MODEL);
    if (fbUrl) {
      if (!/^https?:\/\/.+/i.test(fbUrl) || (isSecureOrLoopbackBaseURL && !isSecureOrLoopbackBaseURL(fbUrl))) {
        return { fallbacks: null, error: t(currentUiLocale, 'err_fallback_base_url_invalid', { index: i + 1 }) };
      }
    }
    const fbReasoningSelect = doc ? doc.getElementById(`select-fallback-reasoning-${i}`) : null;
    const effort = getReasoningSelectValue(
      fbReasoningSelect,
      fb.reasoningEffort || '',
      fbModel,
      findModelMetadata(discoveredModels, fbModel)
    );
    const entry = { id: fb.id || `fb${i + 1}`, model: fbModel, baseURL: fbUrl || undefined };
    if (effort) entry.reasoningEffort = effort;
    out.push(entry);
  }
  return { fallbacks: out, error: null };
}

export function fallbacksChangedForPatch(current, saved) {
  const clean = (list) => (Array.isArray(list) ? list : []).map((f) => ({
    id: (f && f.id) || '',
    model: (f && f.model) || '',
    baseURL: (f && f.baseURL) || '',
    reasoningEffort: (f && f.reasoningEffort) || ''
  }));
  return JSON.stringify(clean(current)) !== JSON.stringify(clean(saved));
}

export function attachRateLimitsToPatch(patch, { inputRateTab, inputRateSite, inputRateConcurrency, savedSettings }) {
  if (!inputRateTab && !inputRateSite && !inputRateConcurrency) return;
  const rlConfig = buildRateLimitsConfig({
    tabBatches: inputRateTab ? inputRateTab.value : (savedSettings.rateLimits?.tab?.maxBatches || 4),
    siteBatches: inputRateSite ? inputRateSite.value : (savedSettings.rateLimits?.site?.maxBatches || 12),
    concurrency: inputRateConcurrency ? inputRateConcurrency.value : (savedSettings.providerConcurrency || 2),
    savedLimits: savedSettings.rateLimits
  });
  patch.providerConcurrency = rlConfig.providerConcurrency;
  patch.rateLimits = rlConfig.rateLimits;
}

export function createAutosaveIdleTracker() {
  const waiters = [];
  return {
    waitForIdle(isInFlight) {
      if (!isInFlight()) return Promise.resolve();
      return new Promise((resolve) => waiters.push(resolve));
    },
    notifyIdle(isInFlight) {
      if (isInFlight()) return;
      waiters.splice(0).forEach((resolve) => resolve());
    },
    async quiesce({ getTimer, clearTimer, isInFlight }) {
      let hadPending = Boolean(getTimer());
      if (getTimer()) clearTimer();
      await this.waitForIdle(isInFlight);
      if (getTimer()) {
        clearTimer();
        hadPending = true;
      }
      return hadPending;
    }
  };
}
