// WebMCP Translator Kit — Popup Module: Reasoning Effort Select
// Renders per-model reasoning_effort options into a <select> element.

import {
  getReasoningEffortOptions,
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
export function renderReasoningSelect(selectEl, model, selectedEffort, { currentUiLocale = 'vi', t } = {}) {
  if (!selectEl) return '';
  const { locked, efforts } = getReasoningEffortOptions(model);
  selectEl.innerHTML = '';

  const defaultLabel = t ? t(currentUiLocale, 'conn_reasoning_default') : 'Model default';
  const defaultOpt = createOptionElement();
  defaultOpt.value = '';
  defaultOpt.textContent = locked && efforts[0] ? `${defaultLabel} (${efforts[0]})` : defaultLabel;
  selectEl.appendChild(defaultOpt);

  if (!locked) {
    for (const eff of efforts) {
      const opt = createOptionElement();
      opt.value = eff;
      opt.textContent = eff;
      selectEl.appendChild(opt);
    }
  }

  selectEl.value = locked ? '' : normalizeReasoningEffortForModel(selectedEffort, model);
  selectEl.disabled = locked;
  return selectEl.value;
}

/**
 * Reads the normalized reasoning effort from a select element, falling
 * back to `fallbackValue` when the select is missing or has no options.
 */
export function getReasoningSelectValue(selectEl, fallbackValue, model) {
  const hasOptions = Boolean(selectEl && selectEl.options && selectEl.options.length > 0);
  const raw = hasOptions ? selectEl.value : fallbackValue;
  return normalizeReasoningEffortForModel(raw, model);
}

/**
 * Computes the primary reasoning patch value and whether it changed from the
 * persisted baseline (so stale popups don't overwrite newer edits).
 */
export function resolvePrimaryReasoningPatch({ selectReasoningEffort, effectiveModel, savedSettings = {} }) {
  const effort = normalizeReasoningEffortForModel(
    selectReasoningEffort ? selectReasoningEffort.value : (savedSettings.reasoningEffort || ''),
    effectiveModel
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
  doc = (typeof document !== 'undefined' ? document : null),
  currentUiLocale = 'vi',
  t
} = {}) {
  if (selectReasoningEffort) {
    const primaryModel = (selectModel && selectModel.value) || savedSettings.model || DEFAULT_MODEL;
    const prevModel = selectReasoningEffort.dataset ? (selectReasoningEffort.dataset.model || '') : '';
    const hadOptions = selectReasoningEffort.options && selectReasoningEffort.options.length > 0;
    const curEffort = hadOptions ? selectReasoningEffort.value : '';
    const candidate = (hadOptions && prevModel === primaryModel)
      ? curEffort
      : (primaryModel === savedSettings.model ? (savedSettings.reasoningEffort || '') : curEffort);
    renderReasoningSelect(selectReasoningEffort, primaryModel, candidate, { currentUiLocale, t });
    if (selectReasoningEffort.dataset) selectReasoningEffort.dataset.model = primaryModel;
  }
  fallbacks.forEach((fb, idx) => {
    const el = doc ? doc.getElementById(`select-fallback-reasoning-${idx}`) : null;
    if (!el) return;
    const prevModel = el.dataset ? (el.dataset.model || '') : '';
    const cur = el.options && el.options.length > 0 ? el.value : (fb.reasoningEffort || '');
    const candidate = (prevModel === fb.model) ? cur : ((fb._reasoningByModel && fb._reasoningByModel[fb.model]) || cur);
    fb.reasoningEffort = renderReasoningSelect(el, fb.model, candidate, { currentUiLocale, t }) || '';
    if (el.dataset) el.dataset.model = fb.model;
  });
}
