import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SETTINGS_VERSION,
  DEFAULT_SETTINGS,
  FAB_SIZE_BOUNDS,
  CURRENT_DATA_CONSENT_VERSION,
  clampFabSize,
  buildExportConfig,
  parseImportConfig,
  migrateSettings,
  validateSettings
} from '../extension/src/settings.mjs';
import { SUPPORTED_UI_LOCALES } from '../extension/src/i18n.mjs';

test('settings: SETTINGS_VERSION is defined as 10', () => {
  assert.equal(typeof SETTINGS_VERSION, 'number');
  assert.equal(SETTINGS_VERSION, 10);
});

test('settings: migrateSettings converts v0 (unversioned) to canonical version with defaults', () => {
  const v0Raw = {
    baseURL: 'http://my-custom-router:9000/v1',
    model: 'custom-model',
    sourceLanguage: 'zh',
    targetLanguage: 'en',
    customProperty: 'hello-world'
  };

  const migrated = migrateSettings(v0Raw);

  assert.equal(migrated.version, SETTINGS_VERSION);
  assert.equal(migrated.baseURL, 'http://my-custom-router:9000/v1');
  assert.equal(migrated.model, 'custom-model');
  assert.equal(migrated.sourceLanguage, 'zh');
  assert.equal(migrated.targetLanguage, 'en');
  assert.equal(migrated.customProperty, 'hello-world');
  assert.equal(migrated.translationMode, 'scroll-follow');
  assert.equal(migrated.widgetVisible, true);
  assert.equal(migrated.uiLocale, 'vi');
  assert.equal(migrated.theme, 'dark');
  assert.equal(migrated.uiFontScale, 'md');
  assert.equal(migrated.fabSize, 1.0);
  assert.equal(migrated.showFavoritesOnly, false);
  assert.deepEqual(migrated.fallbacks, []);
  assert.equal(migrated.fallbackModels, undefined);
  assert.deepEqual(migrated.favoriteModels, []);
  assert.deepEqual(migrated.autoTranslateSites, []);

  // Verify rateLimits defaults are populated
  assert.deepEqual(migrated.rateLimits, DEFAULT_SETTINGS.rateLimits);
});

test('settings: migrateSettings converts v1 to canonical v10 with default new fields', () => {
  const v1Raw = {
    version: 1,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    rateLimits: DEFAULT_SETTINGS.rateLimits
  };

  const migrated = migrateSettings(v1Raw);

  assert.equal(migrated.version, 10);
  assert.equal(migrated.baseURL, v1Raw.baseURL);
  assert.equal(migrated.model, v1Raw.model);
  assert.equal(migrated.translationMode, 'scroll-follow');
  assert.equal(migrated.widgetVisible, true);
  assert.equal(migrated.uiLocale, 'vi');
  assert.equal(migrated.theme, 'dark');
  assert.equal(migrated.uiFontScale, 'md');
  assert.equal(migrated.fabSize, 1.0);
  assert.equal(migrated.showFavoritesOnly, false);
  assert.deepEqual(migrated.fallbacks, []);
  assert.equal(migrated.fallbackModels, undefined);
  assert.deepEqual(migrated.favoriteModels, []);
  assert.deepEqual(migrated.autoTranslateSites, []);
});

test('settings: migrateSettings converts v2 fallbackModels to v7 fallbacks with inherit', () => {
  const raw = {
    version: 2,
    baseURL: 'http://localhost:8080/v1',
    model: 'primary-model',
    fallbackModels: ['primary-model', 'fb-1', 'fb-1', '', '   ', 'fb-2', 'fb-3']
  };

  const migrated = migrateSettings(raw);

  assert.equal(migrated.version, 10);
  assert.deepEqual(migrated.fallbacks, [
    { id: 'fb1', model: 'fb-1' },
    { id: 'fb2', model: 'fb-2' }
  ]);
  assert.equal(migrated.fallbackModels, undefined);
});

test('settings: migrateSettings normalizes fallbacks (assigns stable id, trims baseURL, limits to 2)', () => {
  const raw = {
    baseURL: 'http://localhost:8080/v1',
    model: 'primary-model',
    fallbacks: [
      { id: 'custom-1', baseURL: '  http://fb1.example.com/v1  ', model: 'model-a' },
      { id: '', model: 'model-b' },
      { id: 'custom-3', model: 'model-c' }
    ]
  };

  const migrated = migrateSettings(raw);

  assert.equal(migrated.fallbacks.length, 2);
  assert.deepEqual(migrated.fallbacks[0], { id: 'custom-1', baseURL: 'http://fb1.example.com/v1', model: 'model-a' });
  assert.deepEqual(migrated.fallbacks[1], { id: 'fb1', model: 'model-b' });
});

test('settings: migrateSettings normalizes favoriteModels (dedupes, limits to 50)', () => {
  const sixtyModels = Array.from({ length: 60 }, (_, i) => `model-${i}`);
  sixtyModels.push('model-0'); // duplicate

  const raw = {
    favoriteModels: sixtyModels
  };

  const migrated = migrateSettings(raw);

  assert.equal(migrated.favoriteModels.length, 50);
  assert.equal(migrated.favoriteModels[0], 'model-0');
  assert.equal(migrated.favoriteModels[49], 'model-49');
});

test('settings: migrateSettings strips api_key and fallback_api_keys to prevent credential leakage', () => {
  const dirty = {
    baseURL: 'http://localhost:8080/v1',
    model: 'gpt-4o-mini',
    api_key: 'sk-secret-key-12345',
    apiKey: 'sk-another-secret',
    fallback_api_keys: { fb1: 'sk-fb-secret' },
    fallbackApiKeys: { fb1: 'sk-fb-secret-2' },
    fallbacks: [
      { id: 'fb1', model: 'fb-model', apiKey: 'leak-1', key: 'leak-2' }
    ]
  };

  const migrated = migrateSettings(dirty);

  assert.equal(migrated.api_key, undefined);
  assert.equal(migrated.apiKey, undefined);
  assert.equal(migrated.fallback_api_keys, undefined);
  assert.equal(migrated.fallbackApiKeys, undefined);
  assert.ok(!('api_key' in migrated));
  assert.ok(!('apiKey' in migrated));
  assert.ok(!('fallback_api_keys' in migrated));
  assert.ok(!('fallbackApiKeys' in migrated));
  assert.equal(migrated.fallbacks[0].apiKey, undefined);
  assert.equal(migrated.fallbacks[0].key, undefined);
});

test('settings: migrateSettings is strictly idempotent across multiple passes', () => {
  const raw = {
    baseURL: 'https://api.9router.com/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'full',
    widgetVisible: false,
    fallbacks: [
      { id: 'fb1', model: 'ag/gemini-4-hydrogen-low', baseURL: 'https://backup.com/v1' }
    ],
    favoriteModels: ['fav-a', 'fav-b'],
    extra: 'preserved'
  };

  const firstPass = migrateSettings(raw);
  const secondPass = migrateSettings(firstPass);

  assert.deepEqual(firstPass, secondPass);
});

test('settings: migrateSettings handles null, undefined, empty, and primitive values without crashing', () => {
  const cases = [undefined, null, {}, [], '', 123, true];

  for (const c of cases) {
    const res = migrateSettings(c);
    assert.equal(typeof res, 'object');
    assert.notEqual(res, null);
    assert.equal(res.version, SETTINGS_VERSION);
    assert.equal(res.baseURL, DEFAULT_SETTINGS.baseURL);
    assert.equal(res.model, DEFAULT_SETTINGS.model);
    assert.equal(res.sourceLanguage, DEFAULT_SETTINGS.sourceLanguage);
    assert.equal(res.targetLanguage, DEFAULT_SETTINGS.targetLanguage);
    assert.equal(res.translationMode, DEFAULT_SETTINGS.translationMode);
    assert.equal(res.widgetVisible, DEFAULT_SETTINGS.widgetVisible);
    assert.deepEqual(res.fallbacks, []);
    assert.equal(res.fallbackModels, undefined);
    assert.deepEqual(res.favoriteModels, []);
    assert.deepEqual(res.rateLimits, DEFAULT_SETTINGS.rateLimits);
  }
});

test('settings: validateSettings accepts valid v3 settings object', () => {
  const valid = {
    version: 3,
    baseURL: 'http://localhost:8080/v1',
    model: 'do/deepseek-v4.1-flash',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: true,
    fallbacks: [
      { id: 'fb1', model: 'ag/gemini-4-hydrogen-low' },
      { id: 'fb2', baseURL: 'https://alt-router.com/v1', model: 'gpt-4o-mini' }
    ],
    favoriteModels: ['do/deepseek-v4.1-flash', 'ag/gemini-4-hydrogen-low'],
    rateLimits: {
      windowSeconds: 60,
      tab: { maxBatches: 4, maxSourceCodePoints: 12000 },
      site: { maxBatches: 12, maxSourceCodePoints: 36000 }
    }
  };

  const res = validateSettings(valid);
  assert.equal(res.valid, true);
  assert.equal(res.errors, undefined);
});

test('settings: validateSettings rejects invalid fields and credential inclusion', () => {
  // 1. Non-object
  assert.equal(validateSettings(null).valid, false);
  assert.equal(validateSettings('not an object').valid, false);

  // 2. Invalid baseURL
  assert.equal(validateSettings({
    baseURL: 'ftp://invalid-url',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi'
  }).valid, false);

  // 3. Missing/empty model
  assert.equal(validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: '   ',
    sourceLanguage: 'auto',
    targetLanguage: 'vi'
  }).valid, false);

  // 4. Injected api_key / fallback_api_keys
  const withKey = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    api_key: 'secret'
  });
  assert.equal(withKey.valid, false);
  assert.ok(withKey.errors.some((e) => e.includes('api_key')));

  const withFbKeys = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallback_api_keys: { fb1: 'secret' }
  });
  assert.equal(withFbKeys.valid, false);
  assert.ok(withFbKeys.errors.some((e) => e.includes('fallback_api_keys')));

  // 5. Invalid translationMode
  const badMode = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'invalid-mode'
  });
  assert.equal(badMode.valid, false);
  assert.ok(badMode.errors.some((e) => e.includes('translationMode')));

  // 6. fallbacks exceeding max 2
  const fbTooMany = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbacks: [
      { id: 'fb1', model: 'm1' },
      { id: 'fb2', model: 'm2' },
      { id: 'fb3', model: 'm3' }
    ]
  });
  assert.equal(fbTooMany.valid, false);
  assert.ok(fbTooMany.errors.some((e) => e.includes('more than 2')));

  // 7. fallbacks with duplicate id
  const fbDupes = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbacks: [
      { id: 'fb1', model: 'm1' },
      { id: 'fb1', model: 'm2' }
    ]
  });
  assert.equal(fbDupes.valid, false);
  assert.ok(fbDupes.errors.some((e) => e.includes('unique')));

  // 8. fallbacks with empty model or id
  const fbEmpty = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbacks: [
      { id: 'fb1', model: '' }
    ]
  });
  assert.equal(fbEmpty.valid, false);
  assert.ok(fbEmpty.errors.some((e) => e.includes('model must be a non-empty string')));

  // 9. fallbacks with invalid baseURL
  const fbBadURL = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbacks: [
      { id: 'fb1', baseURL: 'ftp://invalid', model: 'm1' }
    ]
  });
  assert.equal(fbBadURL.valid, false);
  assert.ok(fbBadURL.errors.some((e) => e.includes('baseURL must be a valid HTTP(S) URL')));

  // 10. fallbacks containing api key
  const fbWithKey = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbacks: [
      { id: 'fb1', model: 'm1', apiKey: 'secret' }
    ]
  });
  assert.equal(fbWithKey.valid, false);
  assert.ok(fbWithKey.errors.some((e) => e.includes('must not contain api key')));

  // 11. Obsolete fallbackModels rejected
  const obsoleteFb = validateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fallbackModels: ['m1']
  });
  assert.equal(obsoleteFb.valid, false);
  assert.ok(obsoleteFb.errors.some((e) => e.includes('fallbackModels has been replaced by fallbacks')));
});

test('settings: merge-patch pattern preserves previously saved fields when partial payload is supplied', () => {
  const existingSettings = migrateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'primary-model',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: false,
    favoriteModels: ['fav-model-1'],
    fallbacks: [{ id: 'fb1', model: 'fb-model-1' }]
  });

  // Popup sends only 1 field
  const partialPatch = {
    model: 'updated-primary-model'
  };

  const merged = migrateSettings({
    ...existingSettings,
    ...partialPatch
  });

  // Model is updated
  assert.equal(merged.model, 'updated-primary-model');
  // All other fields from existing settings are preserved intact
  assert.equal(merged.baseURL, 'http://localhost:8080/v1');
  assert.equal(merged.translationMode, 'scroll-follow');
  assert.equal(merged.widgetVisible, false);
  assert.deepEqual(merged.favoriteModels, ['fav-model-1']);
  assert.deepEqual(merged.fallbacks, [{ id: 'fb1', model: 'fb-model-1' }]);
  assert.deepEqual(merged.autoTranslateSites, []);
});

test('settings: migrateSettings normalizes autoTranslateSites (normalizes to origin, filters invalid/non-http, dedupes, limits to 200)', () => {
  const raw = {
    autoTranslateSites: [
      'https://example.com/path?q=1#hash',
      'http://127.0.0.1:8089/fixture.html',
      'https://example.com', // duplicate after normalization
      'ftp://invalid.com',
      'chrome-extension://abcdef/popup.html',
      'not a url',
      '',
      123,
      null,
      'http://site.org:8080/nested'
    ]
  };

  const migrated = migrateSettings(raw);

  assert.deepEqual(migrated.autoTranslateSites, [
    { origin: 'https://example.com', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null },
    { origin: 'http://127.0.0.1:8089', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null },
    { origin: 'http://site.org:8080', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null }
  ]);

  // Test capping to 200 items
  const manySites = Array.from({ length: 250 }, (_, i) => `https://site-${i}.com`);
  const migratedCapped = migrateSettings({ autoTranslateSites: manySites });
  assert.equal(migratedCapped.autoTranslateSites.length, 200);
  assert.deepEqual(migratedCapped.autoTranslateSites[0], {
    origin: 'https://site-0.com',
    mode: 'inherit',
    autoStart: true,
    sourceLanguage: null,
    targetLanguage: null,
    model: null
  });
  assert.deepEqual(migratedCapped.autoTranslateSites[199], {
    origin: 'https://site-199.com',
    mode: 'inherit',
    autoStart: true,
    sourceLanguage: null,
    targetLanguage: null,
    model: null
  });
});

test('settings: migrateSettings preserves and normalizes per-site object configurations', () => {
  const raw = {
    autoTranslateSites: [
      {
        origin: 'https://full-custom.com/subpath',
        mode: 'full',
        autoStart: false,
        sourceLanguage: ' zh ',
        targetLanguage: 'en',
        model: ' do/glm-5.3-flash '
      },
      {
        origin: 'http://scroll-site.org',
        mode: 'scroll-follow',
        autoStart: true
      },
      {
        origin: 'https://invalid-mode.com',
        mode: 'turbo',
        autoStart: 'not-bool'
      },
      {
        origin: 'https://full-custom.com' // duplicate after origin normalization
      }
    ]
  };

  const migrated = migrateSettings(raw);

  assert.deepEqual(migrated.autoTranslateSites, [
    {
      origin: 'https://full-custom.com',
      mode: 'full',
      autoStart: false,
      sourceLanguage: 'zh',
      targetLanguage: 'en',
      model: 'do/glm-5.3-flash'
    },
    {
      origin: 'http://scroll-site.org',
      mode: 'scroll-follow',
      autoStart: true,
      sourceLanguage: null,
      targetLanguage: null,
      model: null
    },
    {
      origin: 'https://invalid-mode.com',
      mode: 'inherit',
      autoStart: true,
      sourceLanguage: null,
      targetLanguage: null,
      model: null
    }
  ]);
});

test('settings: validateSettings accepts valid autoTranslateSites and rejects invalid entries', () => {
  // Valid (both strings and objects)
  const valid = {
    baseURL: 'http://localhost:8080/v1',
    model: 'test',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    autoTranslateSites: [
      'https://example.com',
      {
        origin: 'http://127.0.0.1:8089',
        mode: 'full',
        autoStart: false,
        sourceLanguage: 'en',
        targetLanguage: 'vi'
      }
    ]
  };
  assert.equal(validateSettings(valid).valid, true);

  // Rejects non-array
  const nonArray = validateSettings({ ...valid, autoTranslateSites: 'https://example.com' });
  assert.equal(nonArray.valid, false);
  assert.ok(nonArray.errors.some((e) => e.includes('autoTranslateSites')));

  // Rejects > 200 items
  const tooMany = validateSettings({
    ...valid,
    autoTranslateSites: Array.from({ length: 201 }, (_, i) => `https://site-${i}.com`)
  });
  assert.equal(tooMany.valid, false);
  assert.ok(tooMany.errors.some((e) => e.includes('more than 200')));

  // Rejects non-origin / unnormalized entries in string format
  const unnormalizedStr = validateSettings({
    ...valid,
    autoTranslateSites: ['https://example.com/path']
  });
  assert.equal(unnormalizedStr.valid, false);
  assert.ok(unnormalizedStr.errors.some((e) => e.includes('valid normalized HTTP(S) origin')));

  // Rejects non-origin / unnormalized entries in object format
  const unnormalizedObj = validateSettings({
    ...valid,
    autoTranslateSites: [{ origin: 'https://example.com/path' }]
  });
  assert.equal(unnormalizedObj.valid, false);
  assert.ok(unnormalizedObj.errors.some((e) => e.includes('valid normalized HTTP(S) origin')));

  // Rejects invalid mode
  const invalidMode = validateSettings({
    ...valid,
    autoTranslateSites: [{ origin: 'https://example.com', mode: 'fast-forward' }]
  });
  assert.equal(invalidMode.valid, false);
  assert.ok(invalidMode.errors.some((e) => e.includes('mode must be')));

  // Rejects non-boolean autoStart
  const invalidAutoStart = validateSettings({
    ...valid,
    autoTranslateSites: [{ origin: 'https://example.com', autoStart: 1 }]
  });
  assert.equal(invalidAutoStart.valid, false);
  assert.ok(invalidAutoStart.errors.some((e) => e.includes('autoStart must be a boolean')));

  // Rejects duplicates
  const dupes = validateSettings({
    ...valid,
    autoTranslateSites: ['https://example.com', { origin: 'https://example.com' }]
  });
  assert.equal(dupes.valid, false);
  assert.ok(dupes.errors.some((e) => e.includes('duplicate')));
});

test('settings: merge-patch preserves autoTranslateSites when partial payload without it is supplied', () => {
  const existingSettings = migrateSettings({
    autoTranslateSites: ['https://auto1.com', 'https://auto2.com']
  });

  const merged = migrateSettings({
    ...existingSettings,
    model: 'new-model'
  });

  assert.equal(merged.model, 'new-model');
  assert.deepEqual(merged.autoTranslateSites, [
    { origin: 'https://auto1.com', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null },
    { origin: 'https://auto2.com', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null }
  ]);

  // Updating autoTranslateSites partially preserves other fields
  const updatedAuto = migrateSettings({
    ...merged,
    autoTranslateSites: ['https://auto3.com']
  });
  assert.equal(updatedAuto.model, 'new-model');
  assert.deepEqual(updatedAuto.autoTranslateSites, [
    { origin: 'https://auto3.com', mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null, model: null }
  ]);
});

test('settings: migrateSettings converts v5 to canonical v6 with uiLocale and theme defaults', () => {
  const v5Settings = {
    version: 5,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: true,
    fallbacks: [],
    favoriteModels: [],
    favoriteModelsByBaseURL: {},
    autoTranslateSites: [],
    rateLimits: DEFAULT_SETTINGS.rateLimits
  };

  const migrated = migrateSettings(v5Settings);

  assert.equal(migrated.version, 10);
  assert.equal(migrated.uiLocale, 'vi');
  assert.equal(migrated.theme, 'dark');
  assert.equal(migrated.uiFontScale, 'md');

  // Custom valid values are preserved
  const custom = migrateSettings({
    ...v5Settings,
    uiLocale: 'en',
    theme: 'light'
  });
  assert.equal(custom.uiLocale, 'en');
  assert.equal(custom.theme, 'light');

  // Corrupt values fall back to defaults
  const corrupt = migrateSettings({
    ...v5Settings,
    uiLocale: 'invalid-locale',
    theme: 'blue'
  });
  assert.equal(corrupt.uiLocale, 'vi');
  assert.equal(corrupt.theme, 'dark');
});

test('settings: validateSettings accepts valid v6 settings and rejects invalid uiLocale or theme', () => {
  const baseValid = {
    version: 6,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    uiLocale: 'vi',
    theme: 'dark'
  };

  assert.equal(validateSettings(baseValid).valid, true);

  const validEnLight = {
    ...baseValid,
    uiLocale: 'en',
    theme: 'light'
  };
  assert.equal(validateSettings(validEnLight).valid, true);

  const invalidLocale = validateSettings({
    ...baseValid,
    uiLocale: 'fr'
  });
  assert.equal(invalidLocale.valid, false);
  assert.ok(invalidLocale.errors.some((e) => e.includes('uiLocale')));

  const invalidTheme = validateSettings({
    ...baseValid,
    theme: 'solarized'
  });
  assert.equal(invalidTheme.valid, false);
  assert.ok(invalidTheme.errors.some((e) => e.includes('theme')));
});

test('settings: migrateSettings converts v6 to canonical v7 with uiFontScale defaults', () => {
  const v6Settings = {
    version: 6,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: true,
    uiLocale: 'vi',
    theme: 'dark',
    fallbacks: [],
    favoriteModels: [],
    favoriteModelsByBaseURL: {},
    autoTranslateSites: [],
    rateLimits: DEFAULT_SETTINGS.rateLimits
  };

  const migrated = migrateSettings(v6Settings);

  assert.equal(migrated.version, 10);
  assert.equal(migrated.uiFontScale, 'md');

  // Custom valid values are preserved
  for (const scale of ['sm', 'md', 'lg']) {
    const custom = migrateSettings({
      ...v6Settings,
      uiFontScale: scale
    });
    assert.equal(custom.uiFontScale, scale);
  }

  // Corrupt values fall back to defaults
  const corrupt = migrateSettings({
    ...v6Settings,
    uiFontScale: 'extra-large'
  });
  assert.equal(corrupt.uiFontScale, 'md');
});

test('settings: migrateSettings converts v7 to canonical v8 with showFavoritesOnly defaults', () => {
  const v7Settings = {
    version: 7,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: true,
    uiLocale: 'vi',
    theme: 'dark',
    uiFontScale: 'md',
    fallbacks: [],
    favoriteModels: [],
    favoriteModelsByBaseURL: {},
    autoTranslateSites: [],
    rateLimits: DEFAULT_SETTINGS.rateLimits
  };

  const migrated = migrateSettings(v7Settings);

  assert.equal(migrated.version, 10);
  assert.equal(migrated.showFavoritesOnly, false);

  // Custom valid boolean is preserved
  assert.equal(migrateSettings({ ...v7Settings, showFavoritesOnly: true }).showFavoritesOnly, true);
  assert.equal(migrateSettings({ ...v7Settings, showFavoritesOnly: false }).showFavoritesOnly, false);

  // Corrupt values fall back to false
  assert.equal(migrateSettings({ ...v7Settings, showFavoritesOnly: 'yes' }).showFavoritesOnly, false);
  assert.equal(migrateSettings({ ...v7Settings, showFavoritesOnly: 1 }).showFavoritesOnly, false);
});

test('settings: migrateSettings converts v8 to canonical v10 with fabSize defaults', () => {
  const v8Settings = {
    version: 8,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    translationMode: 'scroll-follow',
    widgetVisible: true,
    uiLocale: 'vi',
    theme: 'dark',
    uiFontScale: 'md',
    showFavoritesOnly: false,
    fallbacks: [],
    favoriteModels: [],
    favoriteModelsByBaseURL: {},
    autoTranslateSites: [],
    rateLimits: DEFAULT_SETTINGS.rateLimits
  };

  const migrated = migrateSettings(v8Settings);

  assert.equal(migrated.version, 10);
  assert.equal(migrated.fabSize, 1.0);

  // Valid values preserved within bounds
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 0.75 }).fabSize, 0.75);
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 1.25 }).fabSize, 1.25);
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 1.5 }).fabSize, 1.5);

  // Out of bounds clamped
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 0.2 }).fabSize, 0.75);
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 2.5 }).fabSize, 2.0);

  // Invalid types fall back to default
  assert.equal(migrateSettings({ ...v8Settings, fabSize: 'large' }).fabSize, 1.0);
  assert.equal(migrateSettings({ ...v8Settings, fabSize: null }).fabSize, 1.0);
  assert.equal(migrateSettings({ ...v8Settings, fabSize: NaN }).fabSize, 1.0);
});

test('settings: clampFabSize handles bounds, strings, NaN, and defaults correctly', () => {
  assert.equal(clampFabSize(1.0), 1.0);
  assert.equal(clampFabSize('1.2'), 1.2);
  assert.equal(clampFabSize(0.5), FAB_SIZE_BOUNDS.min);
  assert.equal(clampFabSize(3.0), FAB_SIZE_BOUNDS.max);
  assert.equal(clampFabSize('invalid'), FAB_SIZE_BOUNDS.default);
  assert.equal(clampFabSize(null), FAB_SIZE_BOUNDS.default);
  assert.equal(clampFabSize(undefined), FAB_SIZE_BOUNDS.default);
});

test('settings: validateSettings accepts valid v9 settings and rejects invalid fabSize', () => {
  const baseValid = {
    version: 9,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    fabSize: 1.0
  };

  assert.equal(validateSettings(baseValid).valid, true);
  assert.equal(validateSettings({ ...baseValid, fabSize: 0.75 }).valid, true);
  assert.equal(validateSettings({ ...baseValid, fabSize: 1.5 }).valid, true);

  // Below min
  const tooLow = validateSettings({ ...baseValid, fabSize: 0.5 });
  assert.equal(tooLow.valid, false);
  assert.ok(tooLow.errors.some((e) => e.includes('fabSize')));

  // Above max
  const tooHigh = validateSettings({ ...baseValid, fabSize: 2.5 });
  assert.equal(tooHigh.valid, false);
  assert.ok(tooHigh.errors.some((e) => e.includes('fabSize')));

  // Non-number
  const stringVal = validateSettings({ ...baseValid, fabSize: '1.0' });
  assert.equal(stringVal.valid, false);
  assert.ok(stringVal.errors.some((e) => e.includes('fabSize')));
});

test('settings: buildExportConfig sanitizes credentials and includes all metadata', () => {
  const settings = {
    version: 9,
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    fallbacks: [
      { id: 'fb1', model: 'claude-3-5', baseURL: 'https://api.anthropic.com' },
      { id: 'fb2', model: 'gemini-1.5' }
    ],
    autoTranslateSites: [{ origin: 'https://example.com', autoStart: true, mode: 'inherit' }],
    translationMode: 'scroll-follow',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    uiLocale: 'en',
    theme: 'dark',
    uiFontScale: 'lg',
    fabSize: 1.25,
    widgetVisible: true,
    showFavoritesOnly: true,
    rateLimits: { tab: { maxBatches: 5 } },
    favoriteModelsByBaseURL: { 'api.openai.com': ['gpt-4o'] },
    // Secrets that must NEVER be in export:
    api_key: 'sk-secret-12345',
    apiKey: 'sk-secret-67890',
    fallback_api_keys: { fb1: 'fb-secret-key-1' }
  };

  const exported = buildExportConfig({
    settings,
    fallbackKeyPresence: { fb1: true, fb2: false },
    hasStoredKey: true,
    exportedAt: '2026-10-03T12:00:00.000Z'
  });

  assert.equal(exported.version, 10);
  assert.equal(exported.exportedAt, '2026-10-03T12:00:00.000Z');
  assert.equal(exported.baseURL, 'https://api.openai.com/v1');
  assert.equal(exported.model, 'gpt-4o');
  assert.equal(exported.hasKey, true);
  assert.equal(exported.uiLocale, 'en');
  assert.equal(exported.theme, 'dark');
  assert.equal(exported.uiFontScale, 'lg');
  assert.equal(exported.fabSize, 1.25);
  assert.equal(exported.widgetVisible, true);
  assert.equal(exported.showFavoritesOnly, true);
  assert.deepEqual(exported.fallbacks, [
    { id: 'fb1', model: 'claude-3-5', hasKey: true, baseURL: 'https://api.anthropic.com' },
    { id: 'fb2', model: 'gemini-1.5', hasKey: false }
  ]);

  // Strict recursive secret scanner
  function scanForSecrets(obj, path = '') {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const lower = k.toLowerCase();
      // Only allowed key field is 'hasKey'
      if (lower.includes('key') && k !== 'hasKey') {
        assert.fail(`Secret key detected in exported config: ${path ? path + '.' : ''}${k}`);
      }
      if (lower.includes('secret') || lower.includes('token') || lower.includes('password')) {
        assert.fail(`Secret field detected in exported config: ${path ? path + '.' : ''}${k}`);
      }
      if (typeof v === 'string') {
        assert.ok(!v.includes('sk-secret') && !v.includes('fb-secret'), `Secret value detected in: ${k}`);
      }
      if (typeof v === 'object' && v !== null) {
        scanForSecrets(v, path ? `${path}.${k}` : k);
      }
    }
  }

  scanForSecrets(exported);
});

test('settings: parseImportConfig accepts exported settings and separates credentials from consent', () => {
  const exported = buildExportConfig({
    settings: {
      ...DEFAULT_SETTINGS,
      providerConcurrency: 4,
      fallbacks: [{ id: 'fb1', model: 'backup-model', baseURL: 'https://backup.example/v1' }]
    },
    fallbackKeyPresence: { fb1: true },
    hasStoredKey: true,
    exportedAt: '2026-10-03T12:00:00.000Z'
  });
  const imported = parseImportConfig(JSON.stringify({
    ...exported,
    apiKey: 'primary-secret',
    fallbackApiKeys: { fb1: 'fallback-secret' },
    dataConsent: { version: CURRENT_DATA_CONSENT_VERSION, acceptedAt: '2026-10-03T12:00:00.000Z' }
  }));

  assert.deepEqual(imported.settings.fallbacks, [
    { id: 'fb1', model: 'backup-model', baseURL: 'https://backup.example/v1' }
  ]);
  assert.equal(imported.apiKey, 'primary-secret');
  assert.equal(imported.settings.providerConcurrency, 4);
  assert.deepEqual(imported.fallbackApiKeys, { fb1: 'fallback-secret' });
  assert.equal(imported.includesKeys, true);
  assert.equal('dataConsent' in imported.settings, false, 'import must leave device-local consent untouched');
  assert.equal('hasKey' in imported.settings, false);
  assert.equal('exportedAt' in imported.settings, false);
});

test('settings: parseImportConfig rejects malformed, unsafe, and mismatched key data', () => {
  assert.throws(() => parseImportConfig('{'), /JSON/i);
  assert.throws(() => parseImportConfig('[]'), /configuration/i);

  const exported = buildExportConfig({ settings: DEFAULT_SETTINGS });
  assert.throws(() => parseImportConfig(JSON.stringify({ ...exported, baseURL: 'http://example.com/v1' })), /baseURL/i);
  assert.throws(() => parseImportConfig(JSON.stringify({ ...exported, fallbackApiKeys: { unknown: 'secret' } })), /fallback/i);
  assert.throws(() => parseImportConfig(JSON.stringify({ ...exported, apiKey: 42 })), /apiKey/i);
});

test('settings: validateSettings accepts valid v8 settings and rejects invalid showFavoritesOnly', () => {
  const baseValid = {
    version: 8,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    showFavoritesOnly: false
  };

  assert.equal(validateSettings(baseValid).valid, true);
  assert.equal(validateSettings({ ...baseValid, showFavoritesOnly: true }).valid, true);

  const invalid = validateSettings({
    ...baseValid,
    showFavoritesOnly: 'true'
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some((e) => e.includes('showFavoritesOnly')));
});

test('settings: validateSettings accepts valid v7 settings and rejects invalid uiFontScale', () => {
  const baseValid = {
    version: 7,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    uiLocale: 'vi',
    theme: 'dark',
    uiFontScale: 'md'
  };

  assert.equal(validateSettings(baseValid).valid, true);

  for (const scale of ['sm', 'md', 'lg']) {
    assert.equal(validateSettings({ ...baseValid, uiFontScale: scale }).valid, true);
  }

  const invalidFontScale = validateSettings({
    ...baseValid,
    uiFontScale: 'xl'
  });
  assert.equal(invalidFontScale.valid, false);
  assert.ok(invalidFontScale.errors.some((e) => e.includes('uiFontScale')));
});

test('settings: migrateSettings and validateSettings accept all 7 supported UI locales and reject unknown locales', () => {
  assert.deepEqual([...SUPPORTED_UI_LOCALES], ['vi', 'en', 'ja', 'ko', 'zh', 'es', 'ru']);

  const baseValid = {
    version: SETTINGS_VERSION,
    baseURL: 'http://localhost:8080/v1',
    model: 'ag/gemini-3.1-pro-low',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    theme: 'dark',
    uiFontScale: 'md'
  };

  // 1. All 7 locales must be accepted by migrateSettings and validateSettings
  for (const loc of SUPPORTED_UI_LOCALES) {
    const migrated = migrateSettings({ uiLocale: loc });
    assert.equal(migrated.uiLocale, loc, `migrateSettings must preserve valid locale "${loc}"`);

    const validated = validateSettings({ ...baseValid, uiLocale: loc });
    assert.equal(validated.valid, true, `validateSettings must accept valid locale "${loc}"`);
  }

  // 2. Unknown or corrupt locales must fall back to 'vi' in migrateSettings and be rejected by validateSettings
  const badLocales = ['fr', 'de', 'pt', 'ar', 'unknown', '', '   ', null, 123, false];
  for (const bad of badLocales) {
    const migrated = migrateSettings({ uiLocale: bad });
    assert.equal(migrated.uiLocale, 'vi', `migrateSettings must fall back to 'vi' for corrupt locale "${bad}"`);

    const validated = validateSettings({ ...baseValid, uiLocale: bad });
    assert.equal(validated.valid, false, `validateSettings must reject corrupt locale "${bad}"`);
    assert.ok(
      validated.errors && validated.errors.some((e) => e.includes('uiLocale')),
      `validateSettings errors must mention uiLocale for "${bad}"`
    );
  }
});

test('settings v10: migrateSettings normalizes reasoningEffort against the primary model', () => {
  // Valid effort for a generic model is preserved
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: 'high' }).reasoningEffort, 'high');
  assert.equal(migrateSettings({ model: 'gemini-2.5-pro', reasoningEffort: 'xhigh' }).reasoningEffort, 'xhigh');
  // Case/whitespace are normalized
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: ' HIGH ' }).reasoningEffort, 'high');
  // Absent/empty means model default
  assert.equal(migrateSettings({ model: 'gpt-4o' }).reasoningEffort, '');
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: '' }).reasoningEffort, '');
  assert.equal(migrateSettings({}).reasoningEffort, '');
  assert.equal(DEFAULT_SETTINGS.reasoningEffort, '');

  // Invalid values fall back to ''
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: 'ultra' }).reasoningEffort, '');
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: 42 }).reasoningEffort, '');
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: null }).reasoningEffort, '');

  // Without /models metadata keep enum-valid values (send-time normalizes);
  // with metadata, efforts unsupported by the model are dropped.
  assert.equal(migrateSettings({ model: 'gpt-4o', reasoningEffort: 'xhigh' }).reasoningEffort, 'xhigh');
  assert.equal(migrateSettings(
    { model: 'gpt-4o', reasoningEffort: 'xhigh' },
    { discoveredModels: [{ id: 'gpt-4o', reasoningEfforts: ['low', 'medium', 'high'] }] }
  ).reasoningEffort, '');
  assert.equal(migrateSettings({ model: 'ag/gemini-3.1-pro-low', reasoningEffort: 'high' }).reasoningEffort, '');
  // Suffix-locked models encode effort in the model id; never persist an override
  assert.equal(migrateSettings({ model: 'ag/gemini-3.1-pro-low', reasoningEffort: 'low' }).reasoningEffort, '');
  assert.equal(migrateSettings({ model: 'ag/gemini-3.1-pro-low', reasoningEffort: 'high' }).reasoningEffort, '');
  // Fallback suffix-locked model drops reasoningEffort too
  const lockedFb = migrateSettings({
    model: 'gpt-4o',
    fallbacks: [{ id: 'fb1', model: 'ag/gemini-4-hydrogen-low', reasoningEffort: 'low' }]
  });
  assert.deepEqual(lockedFb.fallbacks, [{ id: 'fb1', model: 'ag/gemini-4-hydrogen-low' }]);
});

test('settings v10: migrateSettings/export/import honor dynamically discovered model metadata', () => {
  const discoveredModels = [
    { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] },
    { id: 'opencode-go/deepseek-v4-pro', reasoningEfforts: ['low', 'high', 'max'] }
  ];
  // Without metadata an enum-valid effort is preserved (cold cache/import).
  assert.equal(migrateSettings({ model: 'opencode-go/glm-5.3-flash', reasoningEffort: 'max' }).reasoningEffort, 'max');
  // With API metadata max is preserved for primary + fallback.
  const migrated = migrateSettings({
    model: 'opencode-go/glm-5.3-flash',
    reasoningEffort: 'max',
    fallbacks: [{ id: 'fb1', model: 'opencode-go/deepseek-v4-pro', reasoningEffort: 'max' }]
  }, { discoveredModels });
  assert.equal(migrated.reasoningEffort, 'max');
  assert.equal(migrated.fallbacks[0].reasoningEffort, 'max');

  const exported = buildExportConfig({
    settings: migrated,
    discoveredModels,
    exportedAt: '2026-12-18T00:00:00.000Z'
  });
  assert.equal(exported.reasoningEffort, 'max');
  const imported = parseImportConfig(JSON.stringify(exported), { discoveredModels });
  assert.equal(imported.settings.reasoningEffort, 'max');
  assert.equal(imported.settings.fallbacks[0].reasoningEffort, 'max');
});

test('settings v10: migrateSettings keeps fallback reasoningEffort only when valid for the fallback model', () => {
  const migrated = migrateSettings({
    model: 'gpt-4o',
    fallbacks: [
      { id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }
    ]
  });
  assert.deepEqual(migrated.fallbacks, [
    { id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }
  ]);

  // Unsupported for the fallback model (per /models metadata) -> key omitted entirely
  const mismatched = migrateSettings({
    model: 'gpt-4o',
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'xhigh' }]
  }, { discoveredModels: [{ id: 'gpt-4o-mini', reasoningEfforts: ['low', 'medium', 'high'] }] });
  assert.deepEqual(mismatched.fallbacks, [{ id: 'fb1', model: 'gpt-4o-mini' }]);
  assert.equal('reasoningEffort' in mismatched.fallbacks[0], false);

  // Invalid string -> omitted
  const invalid = migrateSettings({
    model: 'gpt-4o',
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'bogus' }]
  });
  assert.deepEqual(invalid.fallbacks, [{ id: 'fb1', model: 'gpt-4o-mini' }]);

  // Migration stays idempotent with reasoning efforts present
  const once = migrateSettings({
    model: 'gpt-4o',
    reasoningEffort: 'medium',
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }]
  });
  assert.deepEqual(migrateSettings(once), once);
});

test('settings: per-site autoTranslateSites reasoningEffort migrates, validates, and round-trips', () => {
  const discoveredModels = [{ id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] }];
  const migrated = migrateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'opencode-go/glm-5.3-flash',
    autoTranslateSites: [
      { origin: 'https://a.example', reasoningEffort: 'MAX', model: 'opencode-go/glm-5.3-flash' },
      { origin: 'https://b.example', reasoningEffort: 'bogus' }
    ]
  }, { discoveredModels });
  assert.equal(migrated.autoTranslateSites[0].reasoningEffort, 'max');
  assert.equal('reasoningEffort' in migrated.autoTranslateSites[1], false);

  // Without metadata an enum-valid site effort is preserved (validated at send time).
  const noMeta = migrateSettings({
    baseURL: 'http://localhost:8080/v1',
    model: 'gpt-4o',
    autoTranslateSites: [{ origin: 'https://a.example', reasoningEffort: 'max' }]
  });
  assert.equal(noMeta.autoTranslateSites[0].reasoningEffort, 'max');

  const base = {
    version: 10,
    baseURL: 'http://localhost:8080/v1',
    model: 'gpt-4o',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    autoTranslateSites: [{ origin: 'https://a.example', reasoningEffort: 'high' }]
  };
  assert.equal(validateSettings(base).valid, true);
  assert.equal(validateSettings({ ...base, autoTranslateSites: [{ origin: 'https://a.example', reasoningEffort: '' }] }).valid, true);
  for (const bad of ['bogus', 42, true]) {
    const res = validateSettings({ ...base, autoTranslateSites: [{ origin: 'https://a.example', reasoningEffort: bad }] });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('autoTranslateSites[0].reasoningEffort')));
  }

  const exported = buildExportConfig({ settings: migrated, discoveredModels, exportedAt: '2026-12-18T00:00:00.000Z' });
  const imported = parseImportConfig(JSON.stringify(exported), { discoveredModels });
  assert.equal(imported.settings.autoTranslateSites[0].reasoningEffort, 'max');
});

test('settings: migration only prunes reasoning against primary-scope metadata', () => {
  const A = 'http://localhost:8080/v1';
  const B = 'https://b.example/v1';
  const discoveredA = [{ id: 'gpt-4o', reasoningEfforts: ['low', 'high'] }];
  const migrated = migrateSettings({
    baseURL: A,
    model: 'gpt-4o',
    reasoningEffort: 'max',
    fallbacks: [
      { id: 'fb1', model: 'gpt-4o', reasoningEffort: 'max' },
      { id: 'fb2', model: 'gpt-4o', baseURL: B, reasoningEffort: 'max' }
    ],
    favoriteModelsByBaseURL: { [A]: ['gpt-4o'], [B]: ['gpt-4o'] },
    favoriteReasoningByBaseURL: { [A]: { 'gpt-4o': 'max' }, [B]: { 'gpt-4o': 'max' } }
  }, { discoveredModels: discoveredA });
  assert.equal(migrated.reasoningEffort, '');
  assert.equal('reasoningEffort' in migrated.fallbacks[0], false);
  assert.equal(migrated.fallbacks[1].reasoningEffort, 'max');
  assert.deepEqual(migrated.favoriteReasoningByBaseURL, { [B]: { 'gpt-4o': 'max' } });
});

test('settings: favoriteReasoningByBaseURL migrates, validates, and round-trips per scope', () => {
  const scope = 'http://localhost:8080/v1';
  const discoveredModels = [
    { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] },
    { id: 'opencode-go/deepseek-v4.1-flash', reasoningEfforts: ['low', 'high', 'max'] }
  ];
  const migrated = migrateSettings({
    baseURL: scope,
    model: 'opencode-go/glm-5.3-flash',
    favoriteModels: ['opencode-go/glm-5.3-flash', 'opencode-go/deepseek-v4.1-flash'],
    favoriteReasoningByBaseURL: {
      [scope]: {
        'opencode-go/glm-5.3-flash': 'MAX',
        'opencode-go/deepseek-v4.1-flash': 'bogus',
        'not-favorited': 'high'
      }
    }
  }, { discoveredModels });
  assert.deepEqual(migrated.favoriteReasoningByBaseURL[scope], {
    'opencode-go/glm-5.3-flash': 'max'
  });

  // Removing a favorite on re-migration prunes its stale preset.
  const pruned = migrateSettings({
    ...migrated,
    favoriteModels: ['opencode-go/deepseek-v4.1-flash'],
    favoriteModelsByBaseURL: { [scope]: ['opencode-go/deepseek-v4.1-flash'] }
  }, { discoveredModels });
  assert.deepEqual(pruned.favoriteReasoningByBaseURL, {});

  const base = {
    version: 10,
    baseURL: scope,
    model: 'gpt-4o',
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    favoriteModelsByBaseURL: { [scope]: ['opencode-go/glm-5.3-flash'] },
    favoriteReasoningByBaseURL: { [scope]: { 'opencode-go/glm-5.3-flash': 'high' } }
  };
  assert.equal(validateSettings(base).valid, true);
  assert.equal(validateSettings({ ...base, favoriteReasoningByBaseURL: [] }).valid, false);
  assert.equal(validateSettings({ ...base, favoriteReasoningByBaseURL: { [scope]: 'bad' } }).valid, false);
  assert.equal(validateSettings({ ...base, favoriteReasoningByBaseURL: { [scope]: { 'opencode-go/glm-5.3-flash': 'ultra' } } }).valid, false);

  const exported = buildExportConfig({ settings: migrated, discoveredModels, exportedAt: '2026-12-18T00:00:00.000Z' });
  assert.deepEqual(exported.favoriteReasoningByBaseURL, migrated.favoriteReasoningByBaseURL);
  const imported = parseImportConfig(JSON.stringify(exported), { discoveredModels });
  assert.deepEqual(imported.settings.favoriteReasoningByBaseURL, migrated.favoriteReasoningByBaseURL);
});

test('settings v10: validateSettings accepts valid reasoningEffort values and rejects invalid ones', () => {
  const baseValid = {
    version: 10,
    baseURL: 'http://localhost:8080/v1',
    model: 'gpt-4o',
    sourceLanguage: 'auto',
    targetLanguage: 'vi'
  };

  assert.equal(validateSettings({ ...baseValid, reasoningEffort: '' }).valid, true);
  assert.equal(validateSettings({ ...baseValid, reasoningEffort: 'high' }).valid, true);
  // Validation checks the global enum; per-model support is migration's job
  assert.equal(validateSettings({ ...baseValid, reasoningEffort: 'xhigh' }).valid, true);
  assert.equal(validateSettings(baseValid).valid, true, 'absent reasoningEffort is allowed');

  for (const bad of ['bogus', 42, null, true]) {
    const res = validateSettings({ ...baseValid, reasoningEffort: bad });
    assert.equal(res.valid, false, `validateSettings must reject reasoningEffort=${String(bad)}`);
    assert.ok(res.errors.some((e) => e.includes('reasoningEffort')));
  }

  // Fallback reasoningEffort follows the same rule
  const fbValid = {
    ...baseValid,
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }]
  };
  assert.equal(validateSettings(fbValid).valid, true);
  const fbEmpty = {
    ...baseValid,
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: '' }]
  };
  assert.equal(validateSettings(fbEmpty).valid, true);

  for (const bad of ['bogus', 7]) {
    const res = validateSettings({
      ...baseValid,
      fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: bad }]
    });
    assert.equal(res.valid, false, `validateSettings must reject fallback reasoningEffort=${String(bad)}`);
    assert.ok(res.errors.some((e) => e.includes('reasoningEffort')));
  }
});

test('settings v10: export/import round-trip preserves reasoningEffort and fallback reasoningEffort', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    model: 'gpt-4o',
    reasoningEffort: 'high',
    fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }]
  };

  const exported = buildExportConfig({
    settings,
    fallbackKeyPresence: { fb1: false },
    hasStoredKey: false,
    exportedAt: '2026-10-03T12:00:00.000Z'
  });

  assert.equal(exported.version, 10);
  assert.equal(exported.reasoningEffort, 'high');
  assert.deepEqual(exported.fallbacks, [
    { id: 'fb1', model: 'gpt-4o-mini', hasKey: false, reasoningEffort: 'low' }
  ]);

  const imported = parseImportConfig(JSON.stringify(exported));
  assert.equal(imported.settings.reasoningEffort, 'high');
  assert.deepEqual(imported.settings.fallbacks, [
    { id: 'fb1', model: 'gpt-4o-mini', reasoningEffort: 'low' }
  ]);
  assert.equal('dataConsent' in imported.settings, false, 'import must leave device-local consent untouched');

  // Empty effort exports as '' at top level and is omitted from fallbacks
  const exportedEmpty = buildExportConfig({
    settings: {
      ...DEFAULT_SETTINGS,
      model: 'gpt-4o',
      reasoningEffort: '',
      fallbacks: [{ id: 'fb1', model: 'gpt-4o-mini' }]
    },
    exportedAt: '2026-10-03T12:00:00.000Z'
  });
  assert.equal(exportedEmpty.reasoningEffort, '');
  assert.equal('reasoningEffort' in exportedEmpty.fallbacks[0], false);

  const importedEmpty = parseImportConfig(JSON.stringify(exportedEmpty));
  assert.equal(importedEmpty.settings.reasoningEffort, '');
  assert.deepEqual(importedEmpty.settings.fallbacks, [{ id: 'fb1', model: 'gpt-4o-mini' }]);
});
