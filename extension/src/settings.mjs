// WebMCP Translator Kit — Pure Settings Schema, Versioning & Migration
// Contract Version: webmcp-translator-contract/1

import { normalizeOrigin, isLoopbackHost, isTailscaleHost, isSecureOrLoopbackBaseURL } from './consent.mjs';
import { SUPPORTED_UI_LOCALES } from './i18n.mjs';
import { REASONING_EFFORT_VALUES, findModelMetadata, getReasoningEffortOptions, normalizeReasoningEffort, normalizeReasoningEffortForModel } from './reasoning.mjs';

export { isLoopbackHost, isTailscaleHost, isSecureOrLoopbackBaseURL };

// Persisted effort migration: only prune against model capabilities when /models
// actually returned reasoning metadata (or the model id is suffix-locked).
// Otherwise keep enum-valid values so a cold model cache/import cannot erase them.
function normalizePersistedReasoningEffort(value, model, discoveredModels) {
  const effort = normalizeReasoningEffort(value);
  if (!effort) return '';
  const { locked } = getReasoningEffortOptions(model, null);
  if (locked) return '';
  const modelInfo = findModelMetadata(discoveredModels, model);
  const hasMetadata = Boolean(modelInfo && (Array.isArray(modelInfo.reasoningEfforts) || modelInfo.reasoningSupported === false));
  if (hasMetadata) return normalizeReasoningEffortForModel(effort, model, modelInfo);
  return effort;
}

export const SETTINGS_VERSION = 10;
export const CURRENT_DATA_CONSENT_VERSION = 2;

function isCanonicalIsoTimestamp(value) {
  if (typeof value !== 'string') return false;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return false;
  try {
    return new Date(timestamp).toISOString() === value;
  } catch {
    return false;
  }
}

/**
 * Checks whether user has explicitly accepted the current version of the data consent policy.
 *
 * @param {object} [settings]
 * @returns {boolean}
 */
export function isDataConsentAccepted(settings) {
  if (!settings || !settings.dataConsent) return false;
  return settings.dataConsent.version === CURRENT_DATA_CONSENT_VERSION &&
         isCanonicalIsoTimestamp(settings.dataConsent.acceptedAt);
}


export const FAB_SIZE_BOUNDS = Object.freeze({
  min: 0.75,
  max: 2.0,
  default: 1.0
});

export function clampFabSize(val) {
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (!Number.isFinite(num)) return FAB_SIZE_BOUNDS.default;
  const clamped = Math.max(FAB_SIZE_BOUNDS.min, Math.min(FAB_SIZE_BOUNDS.max, num));
  return Math.round(clamped * 100) / 100;
}

export const VALID_FAB_MASCOTS = Object.freeze([
  'default',
  'polyglot-owl',
  'babel-cat',
  'globe-fox',
  'lingo-parrot',
  'robo-babel'
]);

export function normalizeFabMascot(val) {
  if (typeof val === 'string' && VALID_FAB_MASCOTS.includes(val)) {
    return val;
  }
  return 'default';
}

export const VALID_PER_SITE_MODES = Object.freeze(['inherit', 'scroll-follow', 'full']);

/**
 * Normalizes a single per-site auto translate configuration.
 * Accepts either a string origin or an object.
 * Returns { origin, mode, autoStart, sourceLanguage, targetLanguage } or null.
 *
 * @param {unknown} item
 * @returns {{ origin: string, mode: 'inherit'|'scroll-follow'|'full', autoStart: boolean, sourceLanguage: string|null, targetLanguage: string|null, model: string|null }|null}
 */
export function normalizePerSiteConfig(item) {
  if (typeof item === 'string') {
    const norm = normalizeOrigin(item);
    if (!norm) return null;
    return {
      origin: norm,
      mode: 'inherit',
      autoStart: true,
      sourceLanguage: null,
      targetLanguage: null,
      model: null
    };
  }

  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const rawOrigin = typeof item.origin === 'string' ? item.origin : '';
    const norm = normalizeOrigin(rawOrigin);
    if (!norm) return null;

    const mode = VALID_PER_SITE_MODES.includes(item.mode) ? item.mode : 'inherit';
    const autoStart = typeof item.autoStart === 'boolean' ? item.autoStart : true;
    const sourceLanguage = (typeof item.sourceLanguage === 'string' && item.sourceLanguage.trim())
      ? item.sourceLanguage.trim()
      : null;
    const targetLanguage = (typeof item.targetLanguage === 'string' && item.targetLanguage.trim())
      ? item.targetLanguage.trim()
      : null;
    const model = (typeof item.model === 'string' && item.model.trim())
      ? item.model.trim()
      : null;
    const rawEffort = typeof item.reasoningEffort === 'string' ? item.reasoningEffort.trim().toLowerCase() : '';
    const reasoningEffort = rawEffort && REASONING_EFFORT_VALUES.includes(rawEffort) ? rawEffort : null;

    const out = {
      origin: norm,
      mode,
      autoStart,
      sourceLanguage,
      targetLanguage,
      model
    };
    if (reasoningEffort) out.reasoningEffort = reasoningEffort;
    return out;
  }

  return null;
}

export const RATE_LIMIT_BOUNDS = Object.freeze({
  tabMaxBatches: Object.freeze({ min: 1, max: 20, default: 4 }),
  siteMaxBatches: Object.freeze({ min: 1, max: 60, default: 12 }),
  providerConcurrency: Object.freeze({ min: 1, max: 4, default: 2 })
});

export function clampTabMaxBatches(val) {
  const num = typeof val === 'number' ? val : parseInt(val, 10);
  if (!Number.isFinite(num)) return RATE_LIMIT_BOUNDS.tabMaxBatches.default;
  return Math.max(RATE_LIMIT_BOUNDS.tabMaxBatches.min, Math.min(RATE_LIMIT_BOUNDS.tabMaxBatches.max, Math.round(num)));
}

export function clampSiteMaxBatches(val) {
  const num = typeof val === 'number' ? val : parseInt(val, 10);
  if (!Number.isFinite(num)) return RATE_LIMIT_BOUNDS.siteMaxBatches.default;
  return Math.max(RATE_LIMIT_BOUNDS.siteMaxBatches.min, Math.min(RATE_LIMIT_BOUNDS.siteMaxBatches.max, Math.round(num)));
}

export function clampProviderConcurrency(val) {
  const num = typeof val === 'number' ? val : parseInt(val, 10);
  if (!Number.isFinite(num)) return RATE_LIMIT_BOUNDS.providerConcurrency.default;
  return Math.max(RATE_LIMIT_BOUNDS.providerConcurrency.min, Math.min(RATE_LIMIT_BOUNDS.providerConcurrency.max, Math.round(num)));
}

export function clampRateLimitValues({ tabMaxBatches, siteMaxBatches, providerConcurrency } = {}) {
  return {
    tabMaxBatches: clampTabMaxBatches(tabMaxBatches),
    siteMaxBatches: clampSiteMaxBatches(siteMaxBatches),
    providerConcurrency: clampProviderConcurrency(providerConcurrency)
  };
}

export const DEFAULT_MODEL = 'ag/gemini-3.1-pro-low';

export const DEFAULT_SETTINGS = Object.freeze({
  version: SETTINGS_VERSION,
  baseURL: 'http://localhost:8080/v1',
  model: DEFAULT_MODEL,
  reasoningEffort: '',
  fallbacks: Object.freeze([]),
  favoriteModels: Object.freeze([]),
  favoriteModelsByBaseURL: Object.freeze({}),
  favoriteReasoningByBaseURL: Object.freeze({}),
  autoTranslateSites: Object.freeze([]),
  translationMode: 'scroll-follow',
  widgetVisible: true,
  uiLocale: 'vi',
  theme: 'dark',
  uiFontScale: 'md',
  fabSize: 1.0,
  fabMascot: 'default',
  showFavoritesOnly: false,
  cacheEnabled: true,
  sourceLanguage: 'auto',
  targetLanguage: 'vi',
  providerConcurrency: 2,
  rateLimits: Object.freeze({
    windowSeconds: 60,
    tab: Object.freeze({
      maxBatches: 4,
      maxSourceCodePoints: 12000
    }),
    site: Object.freeze({
      maxBatches: 12,
      maxSourceCodePoints: 36000
    })
  }),
  dataConsent: Object.freeze({
    version: CURRENT_DATA_CONSENT_VERSION,
    acceptedAt: null
  })
});

/**
 * Normalizes a provider Base URL into a stable favorites-scope key.
 * Lowercases scheme/host, strips query/fragment and trailing slashes, preserves
 * path/non-default port, and normalizes default ports per URL parsing. Never
 * derived from API keys.
 *
 * @param {unknown} input
 * @returns {string|null}
 */
export function normalizeBaseURLKey(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const path = (u.pathname || '').replace(/\/+$/, '');
    const port = u.port ? `:${u.port}` : '';
    return `${u.protocol.toLowerCase()}//${u.hostname.toLowerCase()}${port}${path}`;
  } catch {
    return null;
  }
}

/**
 * Cleans a single favorites list: unique non-empty trimmed strings, max 50.
 *
 * @param {unknown} list
 * @returns {string[]}
 */
function cleanFavoriteList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 50) break;
  }
  return out;
}

/**
 * Migrates any raw settings object to the canonical SETTINGS_VERSION.
 * Invariants:
 * 1. api_key, apiKey, fallback_api_keys is NEVER stored in settings (purged if found).
 * 2. Missing fields are filled with sensible frozen defaults.
 * 3. Unknown user fields are preserved intact.
 * 4. Idempotent: migrateSettings(migrateSettings(x)) equals migrateSettings(x).
 * 5. Safe: undefined/null/empty/primitive input will not throw.
 *
 * @param {unknown} raw
 * @returns {Record<string, any>}
 */
export function migrateSettings(raw, options = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }
  const discoveredModels = Array.isArray(options && options.discoveredModels) ? options.discoveredModels : [];

  // Clone to avoid mutating caller object
  const res = { ...raw };

  // INVARIANT: credentials must NEVER be in settings
  delete res.api_key;
  delete res.apiKey;
  delete res.fallback_api_keys;
  delete res.fallbackApiKeys;

  // Record the current schema version after normalizing older settings.
  res.version = SETTINGS_VERSION;

  // Ensure default string values if missing or empty
  if (typeof res.baseURL !== 'string' || !res.baseURL.trim()) {
    res.baseURL = DEFAULT_SETTINGS.baseURL;
  }
  if (typeof res.model !== 'string' || !res.model.trim()) {
    res.model = DEFAULT_SETTINGS.model;
  }

  // v10: reasoningEffort (per-model; '' = model/provider default, do not send the field)
  res.reasoningEffort = normalizePersistedReasoningEffort(
    res.reasoningEffort,
    res.model,
    discoveredModels
  );

  if (typeof res.sourceLanguage !== 'string' || !res.sourceLanguage.trim()) {
    res.sourceLanguage = DEFAULT_SETTINGS.sourceLanguage;
  }
  if (typeof res.targetLanguage !== 'string' || !res.targetLanguage.trim()) {
    res.targetLanguage = DEFAULT_SETTINGS.targetLanguage;
  }

  // v2: translationMode ('scroll-follow' | 'full')
  if (res.translationMode !== 'scroll-follow' && res.translationMode !== 'full') {
    res.translationMode = DEFAULT_SETTINGS.translationMode;
  }

  // v2: widgetVisible (boolean)
  if (typeof res.widgetVisible !== 'boolean') {
    res.widgetVisible = DEFAULT_SETTINGS.widgetVisible;
  }

  // v6: uiLocale
  if (!SUPPORTED_UI_LOCALES.includes(res.uiLocale)) {
    res.uiLocale = DEFAULT_SETTINGS.uiLocale;
  }

  // v6: theme ('dark' | 'light')
  if (res.theme !== 'dark' && res.theme !== 'light') {
    res.theme = DEFAULT_SETTINGS.theme;
  }

  // v7: uiFontScale ('sm' | 'md' | 'lg')
  if (res.uiFontScale !== 'sm' && res.uiFontScale !== 'md' && res.uiFontScale !== 'lg') {
    res.uiFontScale = DEFAULT_SETTINGS.uiFontScale;
  }

  // v8: showFavoritesOnly (boolean)
  if (typeof res.showFavoritesOnly !== 'boolean') {
    res.showFavoritesOnly = DEFAULT_SETTINGS.showFavoritesOnly;
  }

  // v9: fabSize (number 0.75..1.5, default 1.0)
  res.fabSize = clampFabSize(res.fabSize);

  // v9 extension (WI-52): fabMascot (string enum, default 'default')
  res.fabMascot = normalizeFabMascot(res.fabMascot);

  // cacheEnabled (boolean)
  if (typeof res.cacheEnabled !== 'boolean') {
    res.cacheEnabled = DEFAULT_SETTINGS.cacheEnabled;
  }

  // Data consent (WI-51)
  if (res.dataConsent && typeof res.dataConsent === 'object' && !Array.isArray(res.dataConsent)) {
    const v = typeof res.dataConsent.version === 'number' ? res.dataConsent.version : 0;
    const acceptedAt = (v === CURRENT_DATA_CONSENT_VERSION && isCanonicalIsoTimestamp(res.dataConsent.acceptedAt))
      ? res.dataConsent.acceptedAt
      : null;
    res.dataConsent = {
      version: CURRENT_DATA_CONSENT_VERSION,
      acceptedAt
    };
  } else {
    res.dataConsent = {
      version: CURRENT_DATA_CONSENT_VERSION,
      acceptedAt: null
    };
  }

  // v3: fallbacks (0-2 items, unique non-empty id, non-empty model, optional baseURL)
  if (Array.isArray(res.fallbacks)) {
    const cleaned = [];
    const seenIds = new Set();
    let fbCounter = 1;
    for (const item of res.fallbacks) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        // Strip any credentials accidentally placed inside fallback items
        delete item.apiKey;
        delete item.key;
        delete item.api_key;

        const model = typeof item.model === 'string' ? item.model.trim() : '';
        if (!model) continue;

        let id = typeof item.id === 'string' ? item.id.trim() : '';
        if (!id || seenIds.has(id)) {
          while (seenIds.has(`fb${fbCounter}`)) {
            fbCounter++;
          }
          id = `fb${fbCounter}`;
          fbCounter++;
        }
        seenIds.add(id);

        const fbObj = { id, model };
        if (typeof item.baseURL === 'string' && item.baseURL.trim()) {
          fbObj.baseURL = item.baseURL.trim();
        }
        // v10: per-fallback reasoning effort; omitted when empty so legacy
        // {id, model} shapes migrate identically.
        const fbEffort = normalizePersistedReasoningEffort(
          item.reasoningEffort,
          model,
          discoveredModels
        );
        if (fbEffort) {
          fbObj.reasoningEffort = fbEffort;
        }
        cleaned.push(fbObj);
      }
    }
    res.fallbacks = cleaned.slice(0, 2);
    delete res.fallbackModels;
  } else if (Array.isArray(res.fallbackModels)) {
    // Migration v2 -> v3: fallbackModels [m1, m2] -> fallbacks [{id:'fb1', model:m1}, ...]
    const cleaned = [];
    const seen = new Set();
    let fbIdx = 1;
    for (const item of res.fallbackModels) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed && trimmed !== res.model && !seen.has(trimmed)) {
          seen.add(trimmed);
          cleaned.push({
            id: `fb${fbIdx}`,
            model: trimmed
          });
          fbIdx++;
        }
      }
    }
    res.fallbacks = cleaned.slice(0, 2);
    delete res.fallbackModels;
  } else {
    res.fallbacks = [];
    delete res.fallbackModels;
  }

  // v2: favoriteModels (unique IDs, max 50)
  if (Array.isArray(res.favoriteModels)) {
    const cleaned = [];
    const seen = new Set();
    for (const item of res.favoriteModels) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          cleaned.push(trimmed);
        }
      }
    }
    res.favoriteModels = cleaned.slice(0, 50);
  } else {
    res.favoriteModels = [];
  }

  // v5: favoriteModelsByBaseURL (per provider Base URL scope).
  // Keys are normalized via normalizeBaseURLKey (scheme/host case-insensitive,
  // trailing slashes stripped; path and port preserved so distinct providers
  // never merge). Values are cleaned favorite lists (max 50 each). Legacy
  // global favoriteModels migrates into the currently configured Base URL
  // bucket exactly once (when no scoped buckets exist yet); afterwards the
  // scoped map is authoritative and the legacy list is never merged again so
  // unrelated Base URLs cannot pollute each other. Never keyed by API key.
  {
    const rawMap = (res.favoriteModelsByBaseURL && typeof res.favoriteModelsByBaseURL === 'object' && !Array.isArray(res.favoriteModelsByBaseURL))
      ? res.favoriteModelsByBaseURL
      : {};
    const map = {};
    for (const k of Object.keys(rawMap)) {
      const nk = normalizeBaseURLKey(k);
      if (!nk) continue;
      const cleaned = cleanFavoriteList(rawMap[k]);
      if (map[nk]) {
        const seen = new Set(map[nk]);
        for (const m of cleaned) {
          if (!seen.has(m) && map[nk].length < 50) {
            seen.add(m);
            map[nk].push(m);
          }
        }
      } else {
        map[nk] = cleaned;
      }
    }
    const curKey = normalizeBaseURLKey(res.baseURL);
    const legacy = cleanFavoriteList(res.favoriteModels);
    if (curKey && legacy.length > 0 && Object.keys(map).length === 0) {
      map[curKey] = [...legacy];
    }
    if (curKey && map[curKey]) {
      res.favoriteModels = [...map[curKey]];
    } else if (!curKey || Object.keys(map).length === 0) {
      res.favoriteModels = legacy;
    } else {
      // Scoped map is authoritative: a new Base URL with no bucket starts
      // empty — never fall back to another provider's legacy/global list.
      res.favoriteModels = [];
    }
    res.favoriteModelsByBaseURL = map;
  }

  // Per-favorite-model preferred reasoning levels, scoped by Base URL and
  // pruned to models that are actually favorited in that scope.
  {
    const rawMap = (res.favoriteReasoningByBaseURL && typeof res.favoriteReasoningByBaseURL === 'object' && !Array.isArray(res.favoriteReasoningByBaseURL))
      ? res.favoriteReasoningByBaseURL
      : {};
    const favMap = (res.favoriteModelsByBaseURL && typeof res.favoriteModelsByBaseURL === 'object' && !Array.isArray(res.favoriteModelsByBaseURL))
      ? res.favoriteModelsByBaseURL
      : {};
    const map = {};
    for (const k of Object.keys(rawMap)) {
      const nk = normalizeBaseURLKey(k);
      if (!nk) continue;
      const src = rawMap[k];
      if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
      const allowed = new Set(Array.isArray(favMap[nk]) ? favMap[nk] : []);
      if (allowed.size === 0) continue;
      const cleaned = map[nk] || {};
      for (const [rawModel, rawEffort] of Object.entries(src)) {
        const modelId = typeof rawModel === 'string' ? rawModel.trim() : '';
        if (!modelId || !allowed.has(modelId)) continue;
        const eff = normalizePersistedReasoningEffort(rawEffort, modelId, discoveredModels);
        if (eff) cleaned[modelId] = eff;
      }
      if (Object.keys(cleaned).length > 0) map[nk] = cleaned;
      else delete map[nk];
    }
    res.favoriteReasoningByBaseURL = map;
  }

  // v4: autoTranslateSites (unique normalized origins, max 200, per-site config object)
  if (Array.isArray(res.autoTranslateSites)) {
    const cleaned = [];
    const seen = new Set();
    for (const item of res.autoTranslateSites) {
      const normalized = normalizePerSiteConfig(item);
      if (normalized && !seen.has(normalized.origin)) {
        if (normalized.reasoningEffort) {
          const effModel = normalized.model || res.model;
          const eff = normalizePersistedReasoningEffort(
            normalized.reasoningEffort,
            effModel,
            discoveredModels
          );
          if (eff) normalized.reasoningEffort = eff;
          else delete normalized.reasoningEffort;
        }
        seen.add(normalized.origin);
        cleaned.push(normalized);
      }
    }
    res.autoTranslateSites = cleaned.slice(0, 200);
  } else {
    res.autoTranslateSites = [];
  }

  // Ensure rateLimits structure is populated with defaults
  const rawRL = (res.rateLimits && typeof res.rateLimits === 'object' && !Array.isArray(res.rateLimits))
    ? res.rateLimits
    : {};

  // providerConcurrency (1..4, default 2)
  const rawConcurrency = (typeof res.providerConcurrency === 'number')
    ? res.providerConcurrency
    : (typeof rawRL.providerConcurrency === 'number' ? rawRL.providerConcurrency : DEFAULT_SETTINGS.providerConcurrency);
  res.providerConcurrency = clampProviderConcurrency(rawConcurrency);

  res.rateLimits = {
    windowSeconds: typeof rawRL.windowSeconds === 'number' && rawRL.windowSeconds > 0
      ? rawRL.windowSeconds
      : DEFAULT_SETTINGS.rateLimits.windowSeconds,
    tab: {
      maxBatches: typeof rawRL.tab?.maxBatches === 'number'
        ? clampTabMaxBatches(rawRL.tab.maxBatches)
        : DEFAULT_SETTINGS.rateLimits.tab.maxBatches,
      maxSourceCodePoints: typeof rawRL.tab?.maxSourceCodePoints === 'number' && rawRL.tab.maxSourceCodePoints > 0
        ? rawRL.tab.maxSourceCodePoints
        : DEFAULT_SETTINGS.rateLimits.tab.maxSourceCodePoints
    },
    site: {
      maxBatches: typeof rawRL.site?.maxBatches === 'number'
        ? clampSiteMaxBatches(rawRL.site.maxBatches)
        : DEFAULT_SETTINGS.rateLimits.site.maxBatches,
      maxSourceCodePoints: typeof rawRL.site?.maxSourceCodePoints === 'number' && rawRL.site.maxSourceCodePoints > 0
        ? rawRL.site.maxSourceCodePoints
        : DEFAULT_SETTINGS.rateLimits.site.maxSourceCodePoints
    }
  };

  return res;
}

/**
 * Validates a settings object against expected schema types and safety rules.
 *
 * @param {unknown} settings
 * @returns {{ valid: boolean, errors?: string[] }}
 */
export function validateSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return { valid: false, errors: ['Settings must be a non-null object'] };
  }

  const errors = [];

  // Check version if provided
  if (settings.version !== undefined && (typeof settings.version !== 'number' || settings.version < 1)) {
    errors.push('version must be a positive number');
  }

  // Check baseURL
  if (typeof settings.baseURL !== 'string' || !/^https?:\/\/.+/i.test(settings.baseURL.trim())) {
    errors.push('baseURL must be a valid HTTP(S) URL');
  } else if (!isSecureOrLoopbackBaseURL(settings.baseURL)) {
    errors.push('baseURL must use HTTPS or loopback HTTP (localhost, 127.0.0.1, [::1])');
  }

  // Check model
  if (typeof settings.model !== 'string' || !settings.model.trim()) {
    errors.push('model must be a non-empty string');
  }

  // Check reasoningEffort (v10: '' = model default, else a valid enum string)
  if (settings.reasoningEffort !== undefined) {
    if (typeof settings.reasoningEffort !== 'string' || (settings.reasoningEffort !== '' && !REASONING_EFFORT_VALUES.includes(settings.reasoningEffort))) {
      errors.push(`reasoningEffort must be '' or one of: ${REASONING_EFFORT_VALUES.join(', ')}`);
    }
  }

  // Check sourceLanguage & targetLanguage
  if (typeof settings.sourceLanguage !== 'string' || !settings.sourceLanguage.trim()) {
    errors.push('sourceLanguage must be a non-empty string');
  }
  if (typeof settings.targetLanguage !== 'string' || !settings.targetLanguage.trim()) {
    errors.push('targetLanguage must be a non-empty string');
  }

  // INVARIANT: credentials must never be passed in settings
  if ('api_key' in settings || 'apiKey' in settings || 'fallback_api_keys' in settings || 'fallbackApiKeys' in settings) {
    errors.push('api_key and fallback_api_keys must not be stored inside settings');
  }

  // Check translationMode
  if (settings.translationMode !== undefined) {
    if (settings.translationMode !== 'scroll-follow' && settings.translationMode !== 'full') {
      errors.push("translationMode must be 'scroll-follow' or 'full'");
    }
  }

  // Check widgetVisible
  if (settings.widgetVisible !== undefined && typeof settings.widgetVisible !== 'boolean') {
    errors.push('widgetVisible must be a boolean');
  }

  // Check uiLocale (v6)
  if (settings.uiLocale !== undefined) {
    if (!SUPPORTED_UI_LOCALES.includes(settings.uiLocale)) {
      errors.push(`uiLocale must be one of: ${SUPPORTED_UI_LOCALES.join(', ')}`);
    }
  }

  // Check theme (v6)
  if (settings.theme !== undefined) {
    if (settings.theme !== 'dark' && settings.theme !== 'light') {
      errors.push("theme must be 'dark' or 'light'");
    }
  }

  // Check uiFontScale (v7)
  if (settings.uiFontScale !== undefined) {
    if (settings.uiFontScale !== 'sm' && settings.uiFontScale !== 'md' && settings.uiFontScale !== 'lg') {
      errors.push("uiFontScale must be 'sm', 'md', or 'lg'");
    }
  }

  // Check showFavoritesOnly (v8)
  if (settings.showFavoritesOnly !== undefined) {
    if (typeof settings.showFavoritesOnly !== 'boolean') {
      errors.push('showFavoritesOnly must be a boolean');
    }
  }

  // Check fabSize (v9)
  if (settings.fabSize !== undefined) {
    if (typeof settings.fabSize !== 'number' || Number.isNaN(settings.fabSize) || settings.fabSize < FAB_SIZE_BOUNDS.min || settings.fabSize > FAB_SIZE_BOUNDS.max) {
      errors.push(`fabSize must be a number between ${FAB_SIZE_BOUNDS.min} and ${FAB_SIZE_BOUNDS.max}`);
    }
  }

  // Check fabMascot (v9 extension - WI-52)
  if (settings.fabMascot !== undefined) {
    if (typeof settings.fabMascot !== 'string' || !VALID_FAB_MASCOTS.includes(settings.fabMascot)) {
      errors.push(`fabMascot must be one of: ${VALID_FAB_MASCOTS.join(', ')}`);
    }
  }

  // Check cacheEnabled
  if (settings.cacheEnabled !== undefined) {
    if (typeof settings.cacheEnabled !== 'boolean') {
      errors.push('cacheEnabled must be a boolean');
    }
  }

  // Check fallbacks
  if (settings.fallbacks !== undefined) {
    if (!Array.isArray(settings.fallbacks)) {
      errors.push('fallbacks must be an array');
    } else if (settings.fallbacks.length > 2) {
      errors.push('fallbacks cannot have more than 2 items');
    } else {
      const seenIds = new Set();
      for (let i = 0; i < settings.fallbacks.length; i++) {
        const fb = settings.fallbacks[i];
        if (!fb || typeof fb !== 'object' || Array.isArray(fb)) {
          errors.push(`fallbacks[${i}] must be an object`);
          continue;
        }
        if (typeof fb.id !== 'string' || !fb.id.trim()) {
          errors.push(`fallbacks[${i}].id must be a non-empty string`);
        } else if (seenIds.has(fb.id.trim())) {
          errors.push(`fallbacks[${i}].id must be unique`);
        } else {
          seenIds.add(fb.id.trim());
        }
        if (typeof fb.model !== 'string' || !fb.model.trim()) {
          errors.push(`fallbacks[${i}].model must be a non-empty string`);
        }
        if (fb.baseURL !== undefined && fb.baseURL !== null && fb.baseURL !== '') {
          if (typeof fb.baseURL !== 'string' || !/^https?:\/\/.+/i.test(fb.baseURL.trim())) {
            errors.push(`fallbacks[${i}].baseURL must be a valid HTTP(S) URL`);
          } else if (!isSecureOrLoopbackBaseURL(fb.baseURL)) {
            errors.push(`fallbacks[${i}].baseURL must use HTTPS or loopback HTTP (localhost, 127.0.0.1, [::1])`);
          }
        }
        if (fb.reasoningEffort !== undefined) {
          if (typeof fb.reasoningEffort !== 'string' || (fb.reasoningEffort !== '' && !REASONING_EFFORT_VALUES.includes(fb.reasoningEffort))) {
            errors.push(`fallbacks[${i}].reasoningEffort must be '' or one of: ${REASONING_EFFORT_VALUES.join(', ')}`);
          }
        }
        if ('api_key' in fb || 'apiKey' in fb || 'key' in fb) {
          errors.push(`fallbacks[${i}] must not contain api key`);
        }
      }
    }
  }

  // Disallow obsolete fallbackModels in v3
  if (settings.fallbackModels !== undefined) {
    errors.push('fallbackModels has been replaced by fallbacks in settings schema v3');
  }

  // Check favoriteModels
  if (settings.favoriteModels !== undefined) {
    if (!Array.isArray(settings.favoriteModels)) {
      errors.push('favoriteModels must be an array of strings');
    } else if (settings.favoriteModels.length > 50) {
      errors.push('favoriteModels cannot have more than 50 models');
    } else {
      const seen = new Set();
      for (const fav of settings.favoriteModels) {
        if (typeof fav !== 'string' || !fav.trim()) {
          errors.push('favoriteModels elements must be non-empty strings');
          break;
        }
        if (seen.has(fav)) {
          errors.push('favoriteModels cannot contain duplicate models');
        }
        seen.add(fav);
      }
    }
  }

  // Check favoriteModelsByBaseURL (v5: per provider Base URL scope)
  if (settings.favoriteModelsByBaseURL !== undefined) {
    const map = settings.favoriteModelsByBaseURL;
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      errors.push('favoriteModelsByBaseURL must be an object');
    } else {
      const seenScopes = new Set();
      for (const k of Object.keys(map)) {
        if (!k || typeof k !== 'string') {
          errors.push('favoriteModelsByBaseURL keys must be non-empty strings');
          break;
        }
        const scopeKey = normalizeBaseURLKey(k);
        if (!scopeKey) {
          errors.push(`favoriteModelsByBaseURL key "${k}" must be a valid HTTP(S) Base URL`);
          break;
        }
        if (seenScopes.has(scopeKey)) {
          errors.push(`favoriteModelsByBaseURL contains duplicate scope for normalized Base URL "${scopeKey}"`);
          break;
        }
        seenScopes.add(scopeKey);
        const list = map[k];
        if (!Array.isArray(list)) {
          errors.push('favoriteModelsByBaseURL values must be arrays of strings');
          break;
        }
        if (list.length > 50) {
          errors.push('favoriteModelsByBaseURL lists cannot have more than 50 models');
          break;
        }
        const seen = new Set();
        let bad = false;
        for (const fav of list) {
          if (typeof fav !== 'string' || !fav.trim()) {
            errors.push('favoriteModelsByBaseURL elements must be non-empty strings');
            bad = true;
            break;
          }
          if (seen.has(fav)) {
            errors.push('favoriteModelsByBaseURL cannot contain duplicate models');
            bad = true;
            break;
          }
          seen.add(fav);
        }
        if (bad) break;
      }
    }
  }

  // Check favoriteReasoningByBaseURL
  if (settings.favoriteReasoningByBaseURL !== undefined) {
    const map = settings.favoriteReasoningByBaseURL;
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      errors.push('favoriteReasoningByBaseURL must be an object');
    } else {
      const seenScopes = new Set();
      for (const k of Object.keys(map)) {
        const scopeKey = normalizeBaseURLKey(k);
        if (!scopeKey) {
          errors.push(`favoriteReasoningByBaseURL key "${k}" must be a valid HTTP(S) Base URL`);
          break;
        }
        if (seenScopes.has(scopeKey)) {
          errors.push(`favoriteReasoningByBaseURL contains duplicate scope for normalized Base URL "${scopeKey}"`);
          break;
        }
        seenScopes.add(scopeKey);
        const entries = map[k];
        if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
          errors.push('favoriteReasoningByBaseURL values must be objects');
          break;
        }
        let bad = false;
        for (const [modelId, effort] of Object.entries(entries)) {
          if (typeof modelId !== 'string' || !modelId.trim()) {
            errors.push('favoriteReasoningByBaseURL model keys must be non-empty strings');
            bad = true;
            break;
          }
          if (typeof effort !== 'string' || !REASONING_EFFORT_VALUES.includes(effort)) {
            errors.push(`favoriteReasoningByBaseURL["${k}"]["${modelId}"] must be a valid reasoning effort`);
            bad = true;
            break;
          }
        }
        if (bad) break;
      }
    }
  }

  // Check autoTranslateSites
  if (settings.autoTranslateSites !== undefined) {
    if (!Array.isArray(settings.autoTranslateSites)) {
      errors.push('autoTranslateSites must be an array');
    } else if (settings.autoTranslateSites.length > 200) {
      errors.push('autoTranslateSites cannot have more than 200 sites');
    } else {
      const seen = new Set();
      for (let i = 0; i < settings.autoTranslateSites.length; i++) {
        const site = settings.autoTranslateSites[i];
        if (typeof site === 'string') {
          if (!site.trim()) {
            errors.push('autoTranslateSites elements must be non-empty strings or objects');
            break;
          }
          const norm = normalizeOrigin(site);
          if (!norm || norm !== site.trim()) {
            errors.push(`autoTranslateSites element "${site}" must be a valid normalized HTTP(S) origin`);
            break;
          }
          if (seen.has(norm)) {
            errors.push('autoTranslateSites cannot contain duplicate origins');
            break;
          }
          seen.add(norm);
        } else if (site && typeof site === 'object' && !Array.isArray(site)) {
          if (typeof site.origin !== 'string' || !site.origin.trim()) {
            errors.push(`autoTranslateSites[${i}].origin must be a non-empty string`);
            break;
          }
          const norm = normalizeOrigin(site.origin);
          if (!norm || norm !== site.origin.trim()) {
            errors.push(`autoTranslateSites element "${site.origin}" must be a valid normalized HTTP(S) origin`);
            break;
          }
          if (seen.has(norm)) {
            errors.push('autoTranslateSites cannot contain duplicate origins');
            break;
          }
          seen.add(norm);

          if (site.mode !== undefined && !VALID_PER_SITE_MODES.includes(site.mode)) {
            errors.push(`autoTranslateSites[${i}].mode must be 'inherit', 'scroll-follow', or 'full'`);
            break;
          }
          if (site.autoStart !== undefined && typeof site.autoStart !== 'boolean') {
            errors.push(`autoTranslateSites[${i}].autoStart must be a boolean`);
            break;
          }
          if (site.sourceLanguage !== undefined && site.sourceLanguage !== null && typeof site.sourceLanguage !== 'string') {
            errors.push(`autoTranslateSites[${i}].sourceLanguage must be a string or null`);
            break;
          }
          if (site.targetLanguage !== undefined && site.targetLanguage !== null && typeof site.targetLanguage !== 'string') {
            errors.push(`autoTranslateSites[${i}].targetLanguage must be a string or null`);
            break;
          }
          if (site.model !== undefined && site.model !== null && (typeof site.model !== 'string' || !site.model.trim())) {
            errors.push(`autoTranslateSites[${i}].model must be a non-empty string or null`);
            break;
          }
          if (site.reasoningEffort !== undefined && site.reasoningEffort !== null) {
            if (typeof site.reasoningEffort !== 'string' || (site.reasoningEffort !== '' && !REASONING_EFFORT_VALUES.includes(site.reasoningEffort))) {
              errors.push(`autoTranslateSites[${i}].reasoningEffort must be '' or a valid reasoning effort`);
              break;
            }
          }
        } else {
          errors.push(`autoTranslateSites elements must be non-empty strings or objects`);
          break;
        }
      }
    }
  }

  // Validate providerConcurrency if present
  if (settings.providerConcurrency !== undefined) {
    if (typeof settings.providerConcurrency !== 'number' || !Number.isInteger(settings.providerConcurrency) || settings.providerConcurrency < 1 || settings.providerConcurrency > 4) {
      errors.push('providerConcurrency must be an integer between 1 and 4');
    }
  }

  // Validate rateLimits if present
  if (settings.rateLimits !== undefined) {
    if (typeof settings.rateLimits !== 'object' || settings.rateLimits === null || Array.isArray(settings.rateLimits)) {
      errors.push('rateLimits must be an object');
    } else {
      const rl = settings.rateLimits;
      if (rl.windowSeconds !== undefined && (typeof rl.windowSeconds !== 'number' || rl.windowSeconds <= 0)) {
        errors.push('rateLimits.windowSeconds must be a positive number');
      }
      if (rl.tab !== undefined) {
        if (typeof rl.tab !== 'object' || rl.tab === null) {
          errors.push('rateLimits.tab must be an object');
        } else {
          if (rl.tab.maxBatches !== undefined && (typeof rl.tab.maxBatches !== 'number' || rl.tab.maxBatches <= 0)) {
            errors.push('rateLimits.tab.maxBatches must be a positive number');
          }
          if (rl.tab.maxSourceCodePoints !== undefined && (typeof rl.tab.maxSourceCodePoints !== 'number' || rl.tab.maxSourceCodePoints <= 0)) {
            errors.push('rateLimits.tab.maxSourceCodePoints must be a positive number');
          }
        }
      }
      if (rl.site !== undefined) {
        if (typeof rl.site !== 'object' || rl.site === null) {
          errors.push('rateLimits.site must be an object');
        } else {
          if (rl.site.maxBatches !== undefined && (typeof rl.site.maxBatches !== 'number' || rl.site.maxBatches <= 0)) {
            errors.push('rateLimits.site.maxBatches must be a positive number');
          }
          if (rl.site.maxSourceCodePoints !== undefined && (typeof rl.site.maxSourceCodePoints !== 'number' || rl.site.maxSourceCodePoints <= 0)) {
            errors.push('rateLimits.site.maxSourceCodePoints must be a positive number');
          }
        }
      }
    }
  }

  // Check dataConsent (WI-51)
  if (settings.dataConsent !== undefined && settings.dataConsent !== null) {
    if (typeof settings.dataConsent !== 'object' || Array.isArray(settings.dataConsent)) {
      errors.push('dataConsent must be an object');
    } else {
      if (typeof settings.dataConsent.version !== 'number' || settings.dataConsent.version < 1) {
        errors.push('dataConsent.version must be a positive number');
      }
      if (settings.dataConsent.acceptedAt !== null && !isCanonicalIsoTimestamp(settings.dataConsent.acceptedAt)) {
        errors.push('dataConsent.acceptedAt must be a canonical ISO timestamp or null');
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined
  };
}

/**
 * Builds a sanitized, exportable configuration object.
 * Strictly guarantees ZERO secrets/api keys are present.
 *
 * @param {object} [params]
 * @param {object} [params.settings] - The settings object.
 * @param {Record<string, boolean>|Map<string, boolean>} [params.fallbackKeyPresence] - Map or object indicating if fallback item has a key stored.
 * @param {boolean} [params.hasStoredKey] - Whether main API key is stored.
 * @param {string} [params.exportedAt] - ISO timestamp string.
 * @returns {Record<string, any>}
 */
export function buildExportConfig({ settings, fallbackKeyPresence = {}, hasStoredKey = false, exportedAt, discoveredModels = [] } = {}) {
  const s = migrateSettings(settings, { discoveredModels });
  const ts = (typeof exportedAt === 'string' && exportedAt.trim()) ? exportedAt.trim() : new Date().toISOString();

  const getFallbackHasKey = (fbId) => {
    if (!fbId) return false;
    if (fallbackKeyPresence instanceof Map) {
      return Boolean(fallbackKeyPresence.get(fbId));
    }
    if (fallbackKeyPresence && typeof fallbackKeyPresence === 'object') {
      return Boolean(fallbackKeyPresence[fbId]);
    }
    return false;
  };

  const sanitizedFallbacks = (Array.isArray(s.fallbacks) ? s.fallbacks : []).map((fb) => {
    const item = {
      id: fb.id,
      model: fb.model,
      hasKey: getFallbackHasKey(fb.id)
    };
    if (typeof fb.baseURL === 'string' && fb.baseURL.trim()) {
      item.baseURL = fb.baseURL.trim();
    }
    if (fb.reasoningEffort) {
      item.reasoningEffort = fb.reasoningEffort;
    }
    return item;
  });

  return {
    version: s.version,
    exportedAt: ts,
    baseURL: s.baseURL,
    model: s.model,
    reasoningEffort: s.reasoningEffort || '',
    hasKey: Boolean(hasStoredKey),
    fallbacks: sanitizedFallbacks,
    autoTranslateSites: s.autoTranslateSites || [],
    translationMode: s.translationMode,
    sourceLanguage: s.sourceLanguage,
    targetLanguage: s.targetLanguage,
    uiLocale: s.uiLocale,
    theme: s.theme,
    uiFontScale: s.uiFontScale,
    fabSize: s.fabSize,
    fabMascot: s.fabMascot || 'default',
    widgetVisible: s.widgetVisible,
    showFavoritesOnly: s.showFavoritesOnly,
    rateLimits: s.rateLimits,
    providerConcurrency: s.providerConcurrency,
    favoriteModelsByBaseURL: s.favoriteModelsByBaseURL || {},
    favoriteReasoningByBaseURL: s.favoriteReasoningByBaseURL || {},
    favoriteModels: s.favoriteModels || [],
    cacheEnabled: s.cacheEnabled
  };
}

const IMPORTABLE_SETTING_KEYS = Object.freeze([
  'version', 'baseURL', 'model', 'reasoningEffort', 'fallbacks', 'autoTranslateSites',
  'translationMode', 'sourceLanguage', 'targetLanguage', 'uiLocale', 'theme',
  'uiFontScale', 'fabSize', 'fabMascot', 'widgetVisible', 'showFavoritesOnly', 'rateLimits', 'providerConcurrency',
  'favoriteModelsByBaseURL', 'favoriteReasoningByBaseURL', 'favoriteModels', 'cacheEnabled'
]);

/**
 * Parses and validates a JSON file produced by buildExportConfig/buildExportPayload.
 * Consent is deliberately excluded: importing a backup cannot grant or revoke it.
 *
 * @param {string|unknown} input
 * @returns {{ settings: Record<string, any>, apiKey: string, fallbackApiKeys: Record<string, string>, includesKeys: boolean }}
 */
export function parseImportConfig(input, options = {}) {
  let raw = input;
  if (typeof input === 'string') {
    if (input.length > 1_000_000) throw new Error('Configuration file is too large');
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('Invalid JSON configuration');
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) {
    throw new Error('Configuration must be a JSON object');
  }

  const allowedKeys = new Set([...IMPORTABLE_SETTING_KEYS, 'exportedAt', 'hasKey', 'apiKey', 'fallbackApiKeys', 'dataConsent']);
  const unsupportedKey = Object.keys(raw).find((key) => !allowedKeys.has(key));
  if (unsupportedKey) throw new Error(`Unsupported configuration field: ${unsupportedKey}`);
  if (!Number.isInteger(raw.version) || raw.version < 1 || raw.version > SETTINGS_VERSION) {
    throw new Error('Configuration version is missing, invalid, or newer than this extension supports');
  }
  if (raw.exportedAt !== undefined && (typeof raw.exportedAt !== 'string' || !isCanonicalIsoTimestamp(raw.exportedAt))) {
    throw new Error('Configuration export timestamp is invalid');
  }
  if (raw.hasKey !== undefined && typeof raw.hasKey !== 'boolean') throw new Error('Configuration hasKey value is invalid');

  const settingsInput = {};
  for (const key of IMPORTABLE_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) settingsInput[key] = raw[key];
  }
  if (Array.isArray(settingsInput.fallbacks)) {
    settingsInput.fallbacks = settingsInput.fallbacks.map((fallback, index) => {
      if (!fallback || typeof fallback !== 'object' || Array.isArray(fallback)) return fallback;
      if (fallback.hasKey !== undefined && typeof fallback.hasKey !== 'boolean') {
        throw new Error(`Configuration fallbacks[${index}].hasKey value is invalid`);
      }
      const allowedFallbackKeys = new Set(['id', 'model', 'baseURL', 'hasKey', 'reasoningEffort']);
      const unsupportedFallbackKey = Object.keys(fallback).find((key) => !allowedFallbackKeys.has(key));
      if (unsupportedFallbackKey) throw new Error(`Unsupported fallback field: ${unsupportedFallbackKey}`);
      return {
        id: fallback.id,
        model: fallback.model,
        ...(fallback.baseURL !== undefined ? { baseURL: fallback.baseURL } : {}),
        ...(fallback.reasoningEffort !== undefined ? { reasoningEffort: fallback.reasoningEffort } : {})
      };
    });
  }

  const validation = validateSettings(settingsInput);
  if (!validation.valid) throw new Error((validation.errors || []).join('; '));
  const settings = migrateSettings(settingsInput, { discoveredModels: options && options.discoveredModels });
  // Consent is device-local and must be left to the destination installation.
  delete settings.dataConsent;

  let apiKey = '';
  if (raw.apiKey !== undefined) {
    if (typeof raw.apiKey !== 'string') throw new Error('Configuration apiKey must be a string');
    apiKey = raw.apiKey.trim();
  }

  const fallbackApiKeys = {};
  if (raw.fallbackApiKeys !== undefined) {
    const rawFallbackKeys = raw.fallbackApiKeys;
    if (!rawFallbackKeys || typeof rawFallbackKeys !== 'object' || Array.isArray(rawFallbackKeys) || (Object.getPrototypeOf(rawFallbackKeys) !== Object.prototype && Object.getPrototypeOf(rawFallbackKeys) !== null)) {
      throw new Error('Configuration fallbackApiKeys must be an object');
    }
    const fallbackIds = new Set(settings.fallbacks.map((fallback) => fallback.id));
    for (const [id, key] of Object.entries(rawFallbackKeys)) {
      if (!fallbackIds.has(id)) throw new Error(`Fallback key refers to an unknown fallback: ${id}`);
      if (typeof key !== 'string') throw new Error(`Fallback key for ${id} must be a string`);
      if (key.trim()) fallbackApiKeys[id] = key.trim();
    }
  }

  return {
    settings,
    apiKey,
    fallbackApiKeys,
    includesKeys: Boolean(apiKey || Object.keys(fallbackApiKeys).length)
  };
}
