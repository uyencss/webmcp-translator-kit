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

/**
 * Returns the reasoning effort options supported for a model id.
 * Suffix-encoded models (e.g. gemini-4-hydrogen-low) are locked to the
 * effort encoded in the model id because the model name itself selects it.
 *
 * @param {unknown} model
 * @returns {{ locked: boolean, efforts: ReadonlyArray<string> }}
 */
export function getReasoningEffortOptions(model) {
  const id = normalizeModelId(model);
  if (!id) return { locked: false, efforts: GENERIC_EFFORTS };

  const base = stripProviderPrefix(id);
  const suffixMatch = base.match(LOCKED_SUFFIX_RE);
  if (suffixMatch) {
    return { locked: true, efforts: Object.freeze([suffixMatch[1]]) };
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
export function normalizeReasoningEffortForModel(value, model) {
  const { locked, efforts } = getReasoningEffortOptions(model);
  // Suffix-locked models already encode their reasoning level in the model id;
  // do not invent or send a redundant reasoning_effort override for them.
  if (locked) return '';
  const effort = normalizeReasoningEffort(value);
  if (!effort) return '';
  return efforts.includes(effort) ? effort : '';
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
