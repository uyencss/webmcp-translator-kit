// WebMCP Translator Kit — Reasoning Effort Capabilities
// Pure module: derives per-model reasoning_effort options without chrome.* APIs.

export const REASONING_EFFORT_VALUES = Object.freeze([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
]);

export const DEFAULT_REASONING_EFFORT = '';

const GENERIC_EFFORTS = Object.freeze(['low', 'medium', 'high']);
const GEMINI_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh']);
const HY4_FLASH_EFFORTS = Object.freeze(['none', 'high']);
const DEEPSEEK_V41_FLASH_EFFORTS = Object.freeze(['low', 'high', 'max']);
const MUSE_SPARK_EFFORTS = Object.freeze(['minimal', 'low', 'medium', 'high', 'xhigh']);
const MUSE_EMBER_EFFORTS = Object.freeze(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const CX_GPT56_EFFORTS = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const CX_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);

const PROVIDER_PREFIX_RE = /^(?:opencode-go|opencode|oc|9router|ag|do|gh|cx)\//;
const LOCKED_SUFFIX_RE = new RegExp(`-(${REASONING_EFFORT_VALUES.join('|')})$`);

export function normalizeReasoningEffort(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toLowerCase();
  return REASONING_EFFORT_VALUES.includes(normalized) ? normalized : '';
}

function normalizeModelId(model) {
  let id = typeof model === 'string' ? model.trim().toLowerCase() : '';
  if (!id) return '';
  const parenIdx = id.lastIndexOf('(');
  if (parenIdx > 0 && id.endsWith(')')) {
    id = id.slice(0, parenIdx).trim();
  }
  const hashIdx = id.indexOf('#');
  if (hashIdx >= 0) id = id.slice(0, hashIdx).trim();
  return id;
}

function stripProviderPrefix(modelId) {
  return modelId.replace(PROVIDER_PREFIX_RE, '');
}

function normalizeEffortList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const raw = typeof item === 'string'
      ? item
      : (item && typeof item === 'object' ? (item.value ?? item.effort ?? '') : '');
    const effort = normalizeReasoningEffort(raw);
    if (effort && !out.includes(effort)) out.push(effort);
  }
  return out;
}

/**
 * Extracts normalized reasoning metadata from an OpenAI-compatible /models
 * entry. Supports OpenCode (`capabilities.reasoning.effort`), 9Router
 * (`thinking_levels`), and common effort-array aliases.
 *
 * @param {unknown} rawModel
 * @returns {{ reasoningEfforts?: string[], reasoningDefault?: string, reasoningSupported?: boolean }|null}
 */
export function extractReasoningMetadataFromModel(rawModel) {
  if (!rawModel || typeof rawModel !== 'object') return null;
  const reasoning = rawModel.capabilities && typeof rawModel.capabilities === 'object'
    ? rawModel.capabilities.reasoning
    : null;
  const candidates = [
    reasoning && typeof reasoning === 'object' ? reasoning.effort : null,
    reasoning && typeof reasoning === 'object' ? reasoning.efforts : null,
    rawModel.thinking_levels,
    rawModel.reasoning_efforts,
    rawModel.reasoningEfforts,
    rawModel.efforts
  ];
  let reasoningEfforts = [];
  for (const candidate of candidates) {
    const normalized = normalizeEffortList(candidate);
    if (normalized.length > 0) {
      reasoningEfforts = normalized;
      break;
    }
  }
  const rawDefault = reasoning && typeof reasoning === 'object' ? reasoning.default : null;
  const defaultEffort = normalizeReasoningEffort(
    typeof rawDefault === 'string'
      ? rawDefault
      : (rawDefault && typeof rawDefault === 'object' ? (rawDefault.value ?? rawDefault.effort ?? '') : '')
  );
  const meta = {};
  if (reasoningEfforts.length > 0) {
    meta.reasoningEfforts = reasoningEfforts;
    if (defaultEffort && reasoningEfforts.includes(defaultEffort)) {
      meta.reasoningDefault = defaultEffort;
    }
  } else if (reasoning && typeof reasoning === 'object' && reasoning.supported === false) {
    meta.reasoningSupported = false;
  }
  return Object.keys(meta).length > 0 ? meta : null;
}

/**
 * Finds the discovered /models metadata entry for a model id.
 *
 * @param {unknown} discoveredModels
 * @param {unknown} model
 * @returns {Record<string, any>|null}
 */
export function findModelMetadata(discoveredModels, model) {
  if (!Array.isArray(discoveredModels) || typeof model !== 'string' || !model.trim()) return null;
  const target = model.trim();
  const lower = target.toLowerCase();
  for (const entry of discoveredModels) {
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.id === 'string' && (entry.id === target || entry.id.toLowerCase() === lower)) {
      return entry;
    }
  }
  return null;
}

/**
 * Returns the reasoning effort options supported for a model id.
 * API-provided metadata (`modelInfo`) wins over the static fallback table.
 * Suffix-encoded models (e.g. gemini-4-hydrogen-low) are locked to the
 * effort encoded in the model id because the model name itself selects it.
 *
 * @param {unknown} model
 * @param {Record<string, any>|null} [modelInfo]
 * @returns {{ locked: boolean, efforts: ReadonlyArray<string>, defaultEffort?: string }}
 */
export function getReasoningEffortOptions(model, modelInfo = null) {
  const id = normalizeModelId(model);
  if (!id) return { locked: false, efforts: GENERIC_EFFORTS };

  const base = stripProviderPrefix(id);
  const suffixMatch = base.match(LOCKED_SUFFIX_RE);
  if (suffixMatch) {
    return { locked: true, efforts: Object.freeze([suffixMatch[1]]) };
  }

  if (modelInfo && modelInfo.reasoningSupported === false) {
    return { locked: true, efforts: Object.freeze([]) };
  }
  if (modelInfo && Array.isArray(modelInfo.reasoningEfforts)) {
    const dynamicEfforts = normalizeEffortList(modelInfo.reasoningEfforts);
    if (dynamicEfforts.length > 0) {
      const result = { locked: false, efforts: Object.freeze(dynamicEfforts) };
      const defaultEffort = normalizeReasoningEffort(modelInfo.reasoningDefault);
      if (defaultEffort && dynamicEfforts.includes(defaultEffort)) {
        result.defaultEffort = defaultEffort;
      }
      return result;
    }
  }

  if (/^(?:9router\/)?cx\/gpt-5\.6-luna(?:$|[-/])/.test(id)) {
    return { locked: false, efforts: CX_GPT56_EFFORTS };
  }
  if (/^(?:9router\/)?cx\//.test(id)) {
    return { locked: false, efforts: CX_EFFORTS };
  }
  if (base.includes('hy4-flash')) {
    return { locked: false, efforts: HY4_FLASH_EFFORTS };
  }
  if (base.includes('deepseek-v4.1-flash')) {
    return { locked: false, efforts: DEEPSEEK_V41_FLASH_EFFORTS };
  }
  if (base.includes('muse-ember')) {
    return { locked: false, efforts: MUSE_EMBER_EFFORTS };
  }
  if (base.includes('muse-spark')) {
    return { locked: false, efforts: MUSE_SPARK_EFFORTS };
  }
  if (base.startsWith('gemini-')) {
    return { locked: false, efforts: GEMINI_EFFORTS };
  }
  return { locked: false, efforts: GENERIC_EFFORTS };
}

/**
 * Normalizes a selected reasoning effort against the model's allowed options.
 * Empty string means "use the model/provider default" (do not send the field).
 *
 * @param {unknown} value
 * @param {unknown} model
 * @returns {string}
 */
export function normalizeReasoningEffortForModel(value, model, modelInfo = null) {
  const { locked, efforts } = getReasoningEffortOptions(model, modelInfo);
  // Suffix-locked models already encode their reasoning level in the model id;
  // do not invent or send a redundant reasoning_effort override for them.
  if (locked) return '';
  const effort = normalizeReasoningEffort(value);
  if (!effort) return '';
  return efforts.includes(effort) ? effort : '';
}

export function hasReasoningMetadata(modelInfo) {
  return Boolean(modelInfo && (Array.isArray(modelInfo.reasoningEfforts) || modelInfo.reasoningSupported === false));
}

/**
 * Normalizes a persisted effort for hydration/saving. Without real /models
 * metadata, enum-valid values are preserved instead of being pruned by the
 * static fallback table; suffix-locked models always drop overrides.
 */
export function normalizePersistedReasoningEffortForModel(value, model, modelInfo = null) {
  const effort = normalizeReasoningEffort(value);
  if (!effort) return '';
  const { locked } = getReasoningEffortOptions(model, null);
  if (locked) return '';
  if (hasReasoningMetadata(modelInfo)) return normalizeReasoningEffortForModel(effort, model, modelInfo);
  return effort;
}

/**
 * Returns the field to merge into an OpenAI-compatible chat completions body.
 *
 * @param {unknown} value
 * @returns {Record<string, string>}
 */
export function reasoningEffortPayload(value) {
  const effort = normalizeReasoningEffort(value);
  return effort ? { reasoning_effort: effort } : {};
}
