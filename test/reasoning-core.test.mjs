// WebMCP Translator Kit — Reasoning Effort core wiring tests (settings v10)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cacheKey,
  createTranslationCache,
  normalizeSourceText,
  PROMPT_VERSION
} from '../extension/src/cache.mjs';
import {
  resolveFallbackChain,
  fallbacksEqual,
  resolvePrimaryReasoningEffort,
  resolvePrimaryBaseURL,
  resolveRequestedPrimaryReasoningEffort
} from '../extension/src/sw/modules/queue.mjs';
import {
  resolveAttemptCache,
  commitTranslatedCache
} from '../extension/src/sw/modules/batch-executor.mjs';
import { createOpenAICompatibleAdapter } from '../extension/src/adapter/openai-compatible.mjs';
import { createFakeProvider } from './helpers/fake-provider.mjs';

const fastOptions = {
  timeoutMs: 2000,
  retryInitialDelayMs: 5,
  retryMaxDelayMs: 10,
  retryTimeoutDelayMs: 5,
  retryJitterRatio: 0
};

const baseCtx = {
  sourceLanguage: 'auto',
  targetLanguage: 'vi',
  baseURL: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  promptVersion: PROMPT_VERSION
};

test('reasoning-core: cacheKey differs by reasoningEffort, identical when empty/absent/invalid', () => {
  const keyNone = cacheKey('Hello', baseCtx);
  const keyWithEffort = cacheKey('Hello', { ...baseCtx, reasoningEffort: 'high' });

  assert.notEqual(keyWithEffort, keyNone, 'non-empty effort must change the cache key');
  assert.ok(keyWithEffort.startsWith('effort:high:'), 'effort keys carry a distinct unambiguous prefix');
  // Model ids containing '#' must not collide with an effort suffix.
  assert.notEqual(
    cacheKey('Hello', { ...baseCtx, model: 'foo#high', reasoningEffort: '' }),
    cacheKey('Hello', { ...baseCtx, model: 'foo', reasoningEffort: 'high' }),
    'model#effort must not collide with explicit reasoningEffort'
  );

  // Empty, absent and invalid efforts keep the pre-effort key byte-identical
  assert.equal(cacheKey('Hello', { ...baseCtx, reasoningEffort: '' }), keyNone);
  assert.equal(cacheKey('Hello', { ...baseCtx, reasoningEffort: undefined }), keyNone);
  assert.equal(cacheKey('Hello', { ...baseCtx, reasoningEffort: 'bogus' }), keyNone);
  assert.equal(cacheKey('Hello', { ...baseCtx, reasoningEffort: 42 }), keyNone);

  // Effort is normalized (case-insensitive)
  assert.equal(cacheKey('Hello', { ...baseCtx, reasoningEffort: 'HIGH' }), keyWithEffort);
  assert.notEqual(
    cacheKey('Hello', { ...baseCtx, reasoningEffort: 'low' }),
    keyWithEffort,
    'different efforts must miss each other'
  );
});

test('reasoning-core: resolveFallbackChain carries primary and fallback reasoningEffort', () => {
  const settings = {
    baseURL: 'https://primary.example.com/v1',
    model: 'gpt-primary',
    reasoningEffort: 'high',
    fallbacks: [
      { id: 'fb1', model: 'gpt-fb', reasoningEffort: 'low' }
    ]
  };

  const chain = resolveFallbackChain(settings, {}, 'sk-primary');
  assert.equal(chain.length, 2);
  assert.equal(chain[0].reasoningEffort, 'high');
  assert.equal(chain[1].reasoningEffort, 'low');

  // No effort configured -> entries omit the field (consumers normalize
  // undefined to ''), keeping legacy chain shapes byte-identical
  const noEffort = resolveFallbackChain(
    { baseURL: settings.baseURL, model: 'gpt-primary', fallbacks: [{ id: 'fb1', model: 'gpt-fb' }] },
    {},
    'sk-primary'
  );
  assert.equal(noEffort[0].reasoningEffort, undefined);
  assert.equal(noEffort[1].reasoningEffort, undefined);
  assert.equal('reasoningEffort' in noEffort[0], false);

  // Effort unsupported by the model is normalized away
  const mismatched = resolveFallbackChain(
    { baseURL: settings.baseURL, model: 'ag/gemini-3.1-pro-low', reasoningEffort: 'high' },
    {},
    'sk-primary'
  );
  assert.equal(mismatched[0].reasoningEffort, undefined, 'locked-low model must drop the high effort');
  // Suffix-locked models never emit a reasoning effort override, even the matching suffix.
  const locked = resolveFallbackChain(
    { baseURL: settings.baseURL, model: 'ag/gemini-4-hydrogen-low', reasoningEffort: 'low' },
    {},
    'sk-primary'
  );
  assert.equal(locked[0].reasoningEffort, undefined, 'locked model must not persist/send reasoning_effort');
});

test('reasoning-core: fallbackConsumed match overrides the primary effort with the fallback effort', () => {
  const settings = {
    baseURL: 'https://primary.example.com/v1',
    model: 'shared-model',
    reasoningEffort: 'high',
    fallbackConsumed: true,
    fallbacks: [
      { id: 'fb1', model: 'shared-model', reasoningEffort: 'low' }
    ]
  };
  const fbKeys = { fb1: 'sk-fb' };

  const chain = resolveFallbackChain(settings, fbKeys, 'sk-primary');
  assert.equal(chain[0].apiKey, 'sk-fb', 'consumed fallback key still applies to the primary slot');
  assert.equal(chain[0].reasoningEffort, 'low', 'consumed fallback effort wins for the primary slot');

  // Without consumption the primary settings effort applies
  const unconsumed = resolveFallbackChain(
    { ...settings, fallbackConsumed: false },
    fbKeys,
    'sk-primary'
  );
  assert.equal(unconsumed[0].reasoningEffort, 'high');
  assert.equal(unconsumed[0].apiKey, 'sk-primary');

  // The shared helper computes the same values the handler cache context uses
  assert.equal(resolvePrimaryReasoningEffort(settings, 'shared-model', true), 'low');
  assert.equal(resolvePrimaryReasoningEffort(settings, 'shared-model', false), 'high');
  assert.equal(resolvePrimaryReasoningEffort(settings, 'other-model', true), 'high');
});

test('reasoning-core: resolvePrimaryBaseURL mirrors chain baseURL for consumed same-model fallback', () => {
  const settings = {
    baseURL: 'https://primary.example.com/v1',
    model: 'shared-model',
    fallbacks: [
      { id: 'fb1', model: 'shared-model', baseURL: 'https://fallback.example.com/v1', reasoningEffort: 'low' },
      { id: 'fb2', model: 'other-model', baseURL: 'https://other.example.com/v1' }
    ]
  };
  assert.equal(resolvePrimaryBaseURL(settings, 'shared-model', true), 'https://fallback.example.com/v1');
  assert.equal(resolvePrimaryBaseURL(settings, 'shared-model', false), 'https://primary.example.com/v1');
  assert.equal(resolvePrimaryBaseURL(settings, 'other-model', true), 'https://other.example.com/v1');
  assert.equal(resolvePrimaryBaseURL(settings, 'unknown-model', true), 'https://primary.example.com/v1');

  const chain = resolveFallbackChain(
    { ...settings, fallbackConsumed: true },
    { fb1: 'sk-fb', fb2: 'sk-fb2' },
    'sk-primary'
  );
  assert.equal(chain[0].baseURL, resolvePrimaryBaseURL(settings, 'shared-model', true));
});

test('reasoning-core: per-site reasoningEffort override applies for matching origin and respects fallbackConsumed', () => {
  const discoveredModels = [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }];
  const settings = {
    baseURL: 'https://api.example.com/v1',
    model: 'opencode-go/glm-5.3-flash',
    reasoningEffort: 'high',
    fallbacks: [{ id: 'fb1', model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'low' }],
    autoTranslateSites: [
      { origin: 'https://site-a.example', mode: 'inherit', autoStart: true, reasoningEffort: 'max' },
      { origin: 'https://site-b.example', mode: 'inherit', autoStart: true }
    ]
  };
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings, model: settings.model, origin: 'https://site-a.example', discoveredModels
  }), 'max');
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings, model: settings.model, origin: 'https://site-b.example', discoveredModels
  }), 'high');
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings, model: settings.model, origin: 'https://unknown.example', discoveredModels
  }), 'high');
  // Fallback-consumed path uses the matched fallback effort, not the site override.
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings: { ...settings, fallbackConsumed: true },
    model: settings.model,
    origin: 'https://site-a.example',
    fallbackConsumed: true,
    discoveredModels
  }), 'low');
  // Invalid site effort falls back to global effort when the site inherits the primary model.
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings: { ...settings, autoTranslateSites: [{ origin: 'https://site-a.example', reasoningEffort: 'minimal' }] },
    model: settings.model,
    origin: 'https://site-a.example',
    discoveredModels
  }), 'high');
  // Site with an explicit model override must not inherit the global effort;
  // without a valid site effort it uses the model default ('').
  const overrideSettings = {
    ...settings,
    autoTranslateSites: [
      { origin: 'https://site-c.example', model: 'opencode-go/glm-5.3-flash' },
      { origin: 'https://site-d.example', model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max' },
      { origin: 'https://site-e.example', model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'minimal' }
    ]
  };
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings: overrideSettings, model: settings.model, origin: 'https://site-c.example', discoveredModels
  }), '');
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings: overrideSettings, model: settings.model, origin: 'https://site-d.example', discoveredModels
  }), 'max');
  assert.equal(resolveRequestedPrimaryReasoningEffort({
    settings: overrideSettings, model: settings.model, origin: 'https://site-e.example', discoveredModels
  }), '');
});

test('reasoning-core: fallbacksEqual treats undefined/empty effort as equal and detects differences', () => {
  const base = [{ id: 'fb1', model: 'gpt-fb' }];
  assert.equal(fallbacksEqual(base, [{ id: 'fb1', model: 'gpt-fb' }]), true);
  assert.equal(fallbacksEqual(base, [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: '' }]), true);
  assert.equal(fallbacksEqual(base, [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: 'low' }]), false);
  assert.equal(
    fallbacksEqual(
      [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: 'low' }],
      [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: 'low' }]
    ),
    true
  );
  assert.equal(
    fallbacksEqual(
      [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: 'low' }],
      [{ id: 'fb1', model: 'gpt-fb', reasoningEffort: 'high' }]
    ),
    false
  );
});

test('reasoning-core: batch-executor commits and looks up cache under the attempt reasoning effort', () => {
  const translationCache = createTranslationCache({ ttlMs: 600000, maxEntries: 10, maxSizeBytes: 10000 });
  const item = { id: 'item-1', revision: 1, text: 'Hello' };
  const shared = {
    payload: {},
    storedSettings: { cacheEnabled: true },
    PROMPT_VERSION,
    cacheKey,
    normalizeSourceText,
    translationCache,
    enqueueL2Cache: () => {},
    isL2MemoryOnly: () => true
  };

  commitTranslatedCache({
    ...shared,
    newlyTranslatedItems: [{ item, text: 'Xin chào' }],
    actualBaseURL: 'https://api.example.com/v1',
    actualModel: 'gpt-x',
    actualReasoningEffort: 'high'
  });

  const lookup = (currentReasoningEffort) => {
    const hits = [];
    const attempt = resolveAttemptCache({
      ...shared,
      misses: [{ index: 0, item }],
      currentHits: hits,
      currentBaseURL: 'https://api.example.com/v1',
      currentModel: 'gpt-x',
      currentReasoningEffort
    });
    return { ...attempt, hits };
  };

  const highLookup = lookup('high');
  assert.equal(highLookup.remainingMisses.length, 0, 'same effort must hit the committed entry');
  assert.equal(highLookup.hits.length, 1);
  assert.equal(highLookup.hits[0].result.text, 'Xin chào');

  const emptyLookup = lookup('');
  assert.equal(emptyLookup.remainingMisses.length, 1, 'empty effort must miss the high-effort entry');
});

test('reasoning-core: adapter sends reasoning_effort only when an effort is selected (fake provider)', async () => {
  const fake = createFakeProvider();
  const { baseURL } = await fake.start();

  try {
    const router = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: 'test-key',
      model: 'gpt-x',
      reasoningEffort: 'low',
      ...fastOptions
    });

    // Input effort wins over the adapter-config effort
    fake.clearLog();
    let res = await router.translateBatch({
      items: [{ id: 'item-1', revision: 1, text: 'Hello' }],
      reasoningEffort: 'high'
    });
    assert.ok(res.results, 'translation should succeed');
    let body = JSON.parse(fake.getLog()[0].body);
    assert.equal(body.reasoning_effort, 'high');
    assert.equal(body.temperature, 0.1);

    // No input effort -> falls back to the adapter-config effort
    fake.clearLog();
    res = await router.translateBatch({
      items: [{ id: 'item-1', revision: 1, text: 'Hello' }]
    });
    assert.ok(res.results);
    body = JSON.parse(fake.getLog()[0].body);
    assert.equal(body.reasoning_effort, 'low', 'config effort applies when input omits it');

    // Explicit empty effort -> field omitted entirely (legacy behavior)
    fake.clearLog();
    res = await router.translateBatch({
      items: [{ id: 'item-1', revision: 1, text: 'Hello' }],
      reasoningEffort: ''
    });
    assert.ok(res.results);
    body = JSON.parse(fake.getLog()[0].body);
    assert.equal('reasoning_effort' in body, false, 'empty effort must not send reasoning_effort');
    assert.equal(body.temperature, 0.1);
  } finally {
    await fake.stop();
  }
});

test('reasoning-core: adapter HTTP 400 strips temperature then reasoning_effort, bounded (fake provider)', async () => {
  const fake = createFakeProvider();
  const { baseURL } = await fake.start();

  try {
    fake.setMode('http_error', { statusCode: 400 });
    const router = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: 'test-key',
      model: 'gpt-x',
      ...fastOptions
    });

    const res = await router.translateBatch({
      items: [{ id: 'item-1', revision: 1, text: 'Hello' }],
      reasoningEffort: 'high'
    });

    assert.ok(res.error, 'persistent HTTP 400 must surface as an error');
    assert.equal(res.error.code, 'INVALID_SCHEMA');

    const bodies = fake.getLog().map((entry) => JSON.parse(entry.body));
    assert.equal(bodies.length, 3, 'at most 2 parameter retries (temperature, reasoning_effort)');
    assert.equal(bodies[0].temperature, 0.1);
    assert.equal(bodies[0].reasoning_effort, 'high');
    assert.equal('temperature' in bodies[1], false, 'first retry strips temperature');
    assert.equal(bodies[1].reasoning_effort, 'high', 'first retry keeps reasoning_effort');
    assert.equal('temperature' in bodies[2], false);
    assert.equal('reasoning_effort' in bodies[2], false, 'second retry strips reasoning_effort');
  } finally {
    await fake.stop();
  }
});

test('reasoning-core: adapter listModels preserves API reasoning metadata and leaves plain models unchanged', async () => {
  const router = createOpenAICompatibleAdapter({
    baseURL: 'https://router.example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-x',
    fetchImpl: async () => new Response(JSON.stringify({
      object: 'list',
      data: [
        { id: 'opencode-go/glm-5.3-flash', capabilities: { reasoning: { supported: true, effort: ['low', 'high', 'max'] } } },
        { id: '9router/cx/gpt-5.6-luna', thinking_levels: ['none', 'low', 'high'] },
        { id: 'plain-model' }
      ]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    ...fastOptions
  });
  const res = await router.listModels();
  assert.equal(res.error, undefined);
  assert.deepEqual(res.models, [
    { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] },
    { id: '9router/cx/gpt-5.6-luna', reasoningEfforts: ['none', 'low', 'high'] },
    { id: 'plain-model' }
  ]);
});

test('reasoning-core: adapter recovers after HTTP 400 strips optional params (mock fetch)', async () => {
  const bodies = [];
  let callCount = 0;
  const mockFetch = async (url, options) => {
    callCount++;
    bodies.push(JSON.parse(options.body));
    if (callCount <= 2) {
      return new Response(JSON.stringify({
        error: { message: 'unsupported parameter' }
      }), {
        status: 400,
        statusText: 'Bad Request',
        headers: { 'Content-Type': 'application/json' }
      });
    }
    const responseContent = JSON.stringify({
      results: [{ id: 'item-1', revision: 1, text: 'Bản dịch' }]
    });
    return new Response(JSON.stringify({
      id: 'chatcmpl-test',
      model: 'gpt-x',
      choices: [{ message: { role: 'assistant', content: responseContent } }]
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const router = createOpenAICompatibleAdapter({
    baseURL: 'https://router.example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-x',
    fetchImpl: mockFetch,
    ...fastOptions
  });

  const res = await router.translateBatch({
    items: [{ id: 'item-1', revision: 1, text: 'Hello' }],
    reasoningEffort: 'high'
  });

  assert.equal(callCount, 3, 'two parameter retries then success');
  assert.equal('temperature' in bodies[1], false);
  assert.equal(bodies[1].reasoning_effort, 'high');
  assert.equal('reasoning_effort' in bodies[2], false);
  assert.ok(res.results, 'translation should succeed after parameter stripping');
  assert.equal(res.results[0].text, 'Bản dịch');
});

test('reasoning-core: unrelated HTTP 400 keeps reasoning_effort instead of silently stripping it', async () => {
  const bodies = [];
  const mockFetch = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify({
      error: { message: 'model foo does not exist' }
    }), {
      status: 400,
      statusText: 'Bad Request',
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const router = createOpenAICompatibleAdapter({
    baseURL: 'https://router.example.com/v1',
    apiKey: 'test-key',
    model: 'foo',
    fetchImpl: mockFetch,
    ...fastOptions
  });

  const res = await router.translateBatch({
    items: [{ id: 'item-1', revision: 1, text: 'Hello' }],
    reasoningEffort: 'high'
  });

  assert.equal(bodies.length, 2, 'legacy temperature retry still fires once');
  assert.equal('temperature' in bodies[0], true);
  assert.equal(bodies[0].reasoning_effort, 'high');
  assert.equal('temperature' in bodies[1], false);
  assert.equal(bodies[1].reasoning_effort, 'high', 'reasoning_effort must survive an unrelated 400');
  assert.ok(res.error, 'must surface the provider error');
  assert.equal(res.error.code, 'INVALID_SCHEMA');
});

test('reasoning-core: adapter with no effort retries HTTP 400 exactly once for temperature only', async () => {
  const bodies = [];
  const mockFetch = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify({
      error: { message: 'Still invalid request' }
    }), {
      status: 400,
      statusText: 'Bad Request',
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const router = createOpenAICompatibleAdapter({
    baseURL: 'https://router.example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-x',
    fetchImpl: mockFetch,
    ...fastOptions
  });

  const res = await router.translateBatch({
    items: [{ id: 'item-1', revision: 1, text: 'Hello' }]
  });

  assert.equal(bodies.length, 2, 'only the temperature retry applies without an effort');
  assert.equal('temperature' in bodies[0], true);
  assert.equal('temperature' in bodies[1], false);
  assert.ok(res.error);
  assert.equal(res.error.code, 'INVALID_SCHEMA');
});
