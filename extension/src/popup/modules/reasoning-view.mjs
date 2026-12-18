// WebMCP Translator Kit — Popup Module: Reasoning Effort Select
// Renders per-model reasoning_effort options into a <select> element.

import {
  findModelMetadata,
  getReasoningEffortOptions,
  normalizePersistedReasoningEffortForModel,
  normalizeReasoningEffortForModel
} from '../../reasoning.mjs';

function createOptionElement() {
  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    return document.createElement('option');
  }
  return { value: '', textContent: '' };
}

/**
 * Populates a reasoning-effort select for the given model.
 * Suffix-locked models show a single display-only default option with their
 * encoded effort (value ''); the model id itself carries the level, so nothing
 * is persisted or sent as reasoning_effort. Other models get a leading
 * "model default" ('') option plus their supported efforts.
 */
export function renderReasoningSelect(selectEl, model, selectedEffort, { currentUiLocale = 'vi', t, modelInfo = null, defaultLabel: customDefaultLabel, defaultAnnotation } = {}) {
  if (!selectEl) return '';
  const { locked, efforts, defaultEffort } = getReasoningEffortOptions(model, modelInfo);
  selectEl.innerHTML = '';

  const defaultLabel = (typeof customDefaultLabel === 'string' && customDefaultLabel)
    ? customDefaultLabel
    : (t ? t(currentUiLocale, 'conn_reasoning_default') : 'Model default');
  const annotatedDefault = defaultAnnotation !== undefined
    ? defaultAnnotation
    : (locked ? (efforts[0] || '') : (defaultEffort || ''));
  const defaultOpt = createOptionElement();
  defaultOpt.value = '';
  defaultOpt.textContent = annotatedDefault ? `${defaultLabel} (${annotatedDefault})` : defaultLabel;
  selectEl.appendChild(defaultOpt);

  const selected = locked ? '' : normalizePersistedReasoningEffortForModel(selectedEffort, model, modelInfo);
  if (!locked) {
    for (const eff of efforts) {
      const opt = createOptionElement();
      opt.value = eff;
      opt.textContent = eff;
      selectEl.appendChild(opt);
    }
    // Preserve a saved enum-valid effort that isn't in the static fallback
    // table yet (metadata not loaded) so render/autosave cannot erase it.
    if (selected && !efforts.includes(selected)) {
      const opt = createOptionElement();
      opt.value = selected;
      opt.textContent = selected;
      selectEl.appendChild(opt);
    }
  }

  selectEl.value = selected;
  selectEl.disabled = locked;
  return selectEl.value;
}

/**
 * Reads the normalized reasoning effort from a select element, falling
 * back to `fallbackValue` when the select is missing or has no options.
 */
export function getReasoningSelectValue(selectEl, fallbackValue, model, modelInfo = null) {
  const hasOptions = Boolean(selectEl && selectEl.options && selectEl.options.length > 0);
  const raw = hasOptions ? selectEl.value : fallbackValue;
  return normalizePersistedReasoningEffortForModel(raw, model, modelInfo);
}

/**
 * Applies a model's favorite reasoning preset to a reasoning select when the
 * option exists for the current model. Returns the selected effort or ''.
 */
export function pickFavoriteReasoningOption(selectEl, model, rawPreference, discoveredModels = []) {
  if (!selectEl || !rawPreference) return '';
  const modelInfo = findModelMetadata(discoveredModels, model);
  const pref = normalizePersistedReasoningEffortForModel(rawPreference, model, modelInfo);
  if (!pref) return '';
  const options = selectEl.options ? Array.from(selectEl.options) : [];
  if (!options.some((opt) => opt && opt.value === pref)) {
    const opt = createOptionElement();
    opt.value = pref;
    opt.textContent = pref;
    selectEl.appendChild(opt);
  }
  selectEl.value = pref;
  return pref;
}

/**
 * Computes the primary reasoning patch value and whether it changed from the
 * persisted baseline (so stale popups don't overwrite newer edits).
 */
export function resolvePrimaryReasoningPatch({ selectReasoningEffort, effectiveModel, savedSettings = {}, discoveredModels = [] }) {
  const modelInfo = findModelMetadata(discoveredModels, effectiveModel);
  const effort = normalizePersistedReasoningEffortForModel(
    selectReasoningEffort ? selectReasoningEffort.value : (savedSettings.reasoningEffort || ''),
    effectiveModel,
    modelInfo
  );
  return { effort, changed: effort !== (savedSettings.reasoningEffort || '') };
}

/**
 * Syncs the primary and fallback reasoning selects with the current models
 * while preserving still-valid selections (and restoring per-model choices).
 */
export function syncReasoningSelectsInDom({
  selectReasoningEffort,
  selectModel,
  savedSettings = {},
  DEFAULT_MODEL = '',
  fallbacks = [],
  discoveredModels = [],
  doc = (typeof document !== 'undefined' ? document : null),
  currentUiLocale = 'vi',
  t
} = {}) {
  if (selectReasoningEffort) {
    const primaryModel = (selectModel && selectModel.value) || savedSettings.model || DEFAULT_MODEL;
    const modelInfo = findModelMetadata(discoveredModels, primaryModel);
    const prevModel = selectReasoningEffort.dataset ? (selectReasoningEffort.dataset.model || '') : '';
    const hadOptions = selectReasoningEffort.options && selectReasoningEffort.options.length > 0;
    const curEffort = hadOptions ? selectReasoningEffort.value : '';
    const savedEffort = primaryModel === savedSettings.model ? (savedSettings.reasoningEffort || '') : '';
    const sameModel = hadOptions && prevModel === primaryModel;
    const candidate = sameModel
      ? (curEffort || savedEffort)
      : (savedEffort || curEffort);
    renderReasoningSelect(selectReasoningEffort, primaryModel, candidate, { currentUiLocale, t, modelInfo });
    if (selectReasoningEffort.dataset) selectReasoningEffort.dataset.model = primaryModel;
  }
  fallbacks.forEach((fb, idx) => {
    const el = doc ? doc.getElementById(`select-fallback-reasoning-${idx}`) : null;
    if (!el) return;
    const modelInfo = findModelMetadata(discoveredModels, fb.model);
    const prevModel = el.dataset ? (el.dataset.model || '') : '';
    const cur = el.options && el.options.length > 0 ? el.value : (fb.reasoningEffort || '');
    const savedFb = (Array.isArray(savedSettings.fallbacks) ? savedSettings.fallbacks : [])
      .find((f) => f && f.id === fb.id);
    const savedEffort = savedFb && savedFb.model === fb.model ? (savedFb.reasoningEffort || '') : '';
    const sameModel = prevModel === fb.model;
    const candidate = sameModel
      ? (cur || (fb._reasoningByModel && fb._reasoningByModel[fb.model]) || savedEffort)
      : ((fb._reasoningByModel && fb._reasoningByModel[fb.model]) || cur);
    fb.reasoningEffort = renderReasoningSelect(el, fb.model, candidate, { currentUiLocale, t, modelInfo }) || '';
    if (el.dataset) el.dataset.model = fb.model;
  });
}
