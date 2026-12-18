// WebMCP Translator Kit — Background Module: TRANSLATE_BATCH Message Handler
// Handles sender validation, consent & permission checks, L1/L2 cache lookup,
// rate-limit admission/queueing, and dispatch to the batch translation engine.

import { normalizeOrigin, getEffectivePolicy } from '../../consent.mjs';
import { countCodePoints } from '../../rate-limits.mjs';
import {
  cacheKey,
  hashText,
  normalizeSourceText,
  PROMPT_VERSION,
  L2_CACHE_KEY,
  L2_CACHE_TTL_MS
} from '../../cache.mjs';
import { CURRENT_DATA_CONSENT_VERSION, DEFAULT_MODEL } from '../../settings.mjs';
import { createTypedError } from './security.mjs';
import { extractHost, resolveRequestedPrimaryReasoningEffort, resolvePrimaryBaseURL } from './queue.mjs';
import { readCachedDiscoveredModels } from './models-discovery.mjs';

export async function handleTranslateBatchAction({
  message,
  sender,
  getConfigRevision,
  ensureStorageAccess,
  getStoredSettings,
  checkDataConsentAccepted,
  getStoredSites,
  getStoredTabOverrides,
  permissionContains,
  translationCache,
  checkL2CacheForMisses,
  isL2MemoryOnly,
  isL2Clearing,
  getL2Epoch,
  tabEpochs,
  tabQueues,
  getMaxQueue,
  checkAdmission,
  scheduleQueueEntry,
  executeBatchTranslation
}) {
  // Record current configRevision at dispatch time
  const batchConfigRevision = getConfigRevision();

  // 1. Fail-closed storage access verification
  await ensureStorageAccess();

  // 1b. Fail-closed data consent verification (WI-51)
  const storedSettings = await getStoredSettings();
  if (!checkDataConsentAccepted(storedSettings)) {
    return createTypedError(
      'DATA_CONSENT_REQUIRED',
      'Data consent not accepted — please accept terms in popup before translating',
      false,
      { dataConsentVersion: CURRENT_DATA_CONSENT_VERSION }
    );
  }

  // 2. Sender metadata enforcement: only top frame of tab sender
  if (!sender || typeof sender.frameId !== 'number' || sender.frameId !== 0) {
    return createTypedError('PERMISSION_REQUIRED', 'Only top frame translation is permitted', false, {
      permissionType: 'host'
    });
  }

  if (!sender.tab || typeof sender.tab.id !== 'number') {
    return createTypedError('PERMISSION_REQUIRED', 'Translation requires a valid tab sender', false, {
      permissionType: 'host'
    });
  }

  const senderRawUrl = sender.url || (sender.tab && sender.tab.url) || sender.origin;
  const origin = normalizeOrigin(senderRawUrl);
  if (!origin) {
    return createTypedError('SITE_NOT_ALLOWED', 'Current site origin is not opted in or protocol is not HTTP(S)', false, {
      origin: senderRawUrl || ''
    });
  }

  // 3. Consent check: tab override > site enabled > default OFF
  let sites, tabOverrides;
  try {
    sites = await getStoredSites();
    tabOverrides = await getStoredTabOverrides();
  } catch (err) {
    return createTypedError('CONSENT_STATE_UNAVAILABLE', 'Consent state unavailable', false, {
      tabId: sender.tab.id,
      reason: err?.error?.details?.reason || err?.error?.message || (err && err.message ? String(err.message) : 'Storage read error')
    });
  }

  const siteEnabled = Boolean(sites[origin]);
  const tabOverride = tabOverrides[String(sender.tab.id)] || null;

  let effective;
  try {
    effective = getEffectivePolicy({ tabOverride, siteEnabled });
  } catch (err) {
    return createTypedError('CONSENT_STATE_UNAVAILABLE', 'Consent state unavailable', false, {
      tabId: sender.tab.id,
      reason: err && err.message ? String(err.message) : 'Policy evaluation error'
    });
  }

  if (effective !== 'on') {
    return createTypedError('OPT_IN_REQUIRED', 'Translation is disabled (tab explicit OFF, site OFF, or default OFF)', false, {
      tabId: sender.tab.id,
      origin,
      scope: tabOverride ? 'tab' : 'site',
      effectiveConsent: 'off'
    });
  }

  // 4. Permission check before translation
  const hasPerm = await permissionContains(origin);
  if (!hasPerm) {
    return createTypedError('PERMISSION_REQUIRED', 'Host permission not granted for site origin', false, {
      origin,
      permissionType: 'host'
    });
  }

  // Validate batch items before admission / cache lookup (zero rate/slot cost)
  const rawItems = message.payload?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return createTypedError('INVALID_SCHEMA', 'Batch items must be a non-empty array', false, {
      schemaErrors: ['items must be a non-empty array']
    });
  }

  // 5. Cache lookup on primary model (after consent & permission, BEFORE rate admission)
  // NOTE: payload.model wins — content sends the resolved effective model
  // (per-site override, else global). Stored model is only the default.
  const payloadModel = (message.payload && typeof message.payload.model === 'string' && message.payload.model.trim())
    ? message.payload.model.trim()
    : null;
  const primaryModel = payloadModel || storedSettings.model || DEFAULT_MODEL;
  const fallbackConsumed = Boolean(message.payload?.fallbackConsumed);
  const discoveredModels = await readCachedDiscoveredModels(storedSettings.baseURL || '');
  const primaryReasoningEffort = resolveRequestedPrimaryReasoningEffort({
    settings: storedSettings,
    model: primaryModel,
    origin,
    fallbackConsumed,
    discoveredModels
  });
  const cacheContext = {
    baseURL: resolvePrimaryBaseURL(storedSettings, primaryModel, fallbackConsumed) || storedSettings.baseURL || '',
    model: primaryModel,
    reasoningEffort: primaryReasoningEffort,
    sourceLanguage: message.payload?.sourceLanguage || storedSettings.sourceLanguage || 'auto',
    targetLanguage: message.payload?.targetLanguage || storedSettings.targetLanguage || 'vi',
    promptVersion: PROMPT_VERSION
  };

  const items = message.payload?.items || [];
  const hits = [];
  let misses = [];
  const useCache = storedSettings.cacheEnabled !== false;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const normText = normalizeSourceText(it?.text);
    const key = cacheKey(it, cacheContext);
    const cachedText = useCache ? translationCache.get(key, normText) : undefined;
    if (cachedText !== undefined) {
      hits.push({
        index: i,
        result: {
          id: it.id,
          revision: it.revision,
          text: cachedText
        }
      });
    } else {
      misses.push({
        index: i,
        item: it,
        key
      });
    }
  }

  misses = await checkL2CacheForMisses({
    remainingMisses: misses,
    currentHits: hits,
    storedSettings,
    isL2MemoryOnly,
    isL2Clearing,
    getL2Epoch,
    chromeStorageLocal: typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local ? chrome.storage.local : null,
    L2_CACHE_KEY,
    L2_CACHE_TTL_MS,
    normalizeSourceText,
    hashText,
    translationCache
  });

  // Fast path: full cache hit bypasses rate admission & provider calls completely
  if (misses.length === 0) {
    const currentConfigRevision = getConfigRevision();
    if (batchConfigRevision !== currentConfigRevision) {
      return {
        ...createTypedError(
          'ABORTED',
          'Translation batch discarded due to configuration change',
          false,
          { batchConfigRevision, currentConfigRevision }
        ),
        configRevision: batchConfigRevision,
        currentConfigRevision
      };
    }
    return {
      results: hits.map((h) => h.result),
      requestedModel: primaryModel,
      actualModel: primaryModel,
      fallbackIndex: 0,
      actualBaseURLHost: extractHost(storedSettings.baseURL || ''),
      configRevision: batchConfigRevision,
      currentConfigRevision
    };
  }

  // 6. Calculate cost on MISSES only (Unicode code points)
  const totalCodePoints = misses.reduce((sum, m) => sum + countCodePoints(m.item?.text), 0);
  const cost = { batches: 1, codePoints: totalCodePoints };

  const reqEpoch = typeof message.epoch === 'number' ? message.epoch : (tabEpochs.get(sender.tab.id) || 0);
  if (!tabEpochs.has(sender.tab.id) || reqEpoch > tabEpochs.get(sender.tab.id)) {
    tabEpochs.set(sender.tab.id, reqEpoch);
  }

  // 7. Admission check inside mutex (throws typed RATE_STATE_UNAVAILABLE on storage failure)
  const admission = await checkAdmission(sender.tab.id, origin, cost);

  if (!admission.allowed) {
    // Fail fast if single batch exceeds the entire window limit or queue is full
    const tabId = sender.tab.id;
    let queue = tabQueues.get(tabId);
    if (admission.impossible || (queue && queue.length >= getMaxQueue())) {
      return admission.rateLimitedError;
    }
    if (!queue) {
      queue = [];
      tabQueues.set(tabId, queue);
    }

    // Abort immediately if config changed while awaiting admission
    const curRev = getConfigRevision();
    if (batchConfigRevision !== curRev) {
      return {
        ...createTypedError(
          'ABORTED',
          'Translation batch discarded due to configuration change',
          false,
          { batchConfigRevision, currentConfigRevision: curRev }
        ),
        configRevision: batchConfigRevision,
        currentConfigRevision: curRev
      };
    }

    // Enqueue and defer response
    return new Promise((resolve, reject) => {
      const entry = {
        id: 'req_' + Math.random().toString(36).slice(2),
        tabId,
        tabUrl: senderRawUrl,
        origin,
        epoch: reqEpoch,
        configRevision: batchConfigRevision,
        scope: admission.scope,
        retryAt: Date.now() + admission.retryAfterMs,
        cost,
        payload: message.payload,
        misses,
        hits,
        sender,
        resolve,
        reject,
        timer: null,
        attempts: 0
      };
      queue.push(entry);
      scheduleQueueEntry(entry, admission.retryAfterMs);
    });
  }

  // 8. Dispatch batch under semaphore concurrency limit 2
  return await executeBatchTranslation({
    payload: message.payload || {},
    misses,
    hits,
    batchConfigRevision,
    tabId: sender.tab.id,
    epoch: reqEpoch,
    origin
  });
}
