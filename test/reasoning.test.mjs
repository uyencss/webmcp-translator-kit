// WebMCP Translator Kit — Reasoning Effort Capability Mapping Tests
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REASONING_EFFORT_VALUES,
  normalizeReasoningEffort,
  getReasoningEffortOptions,
  normalizeReasoningEffortForModel,
  reasoningEffortPayload,
  extractReasoningMetadataFromModel,
  findModelMetadata
} from '../extension/src/reasoning.mjs';

test('reasoning: normalizeReasoningEffort accepts known values case-insensitively and rejects others', () => {
  for (const v of REASONING_EFFORT_VALUES) {
    assert.equal(normalizeReasoningEffort(` ${v.toUpperCase()} `), v);
  }
  assert.equal(normalizeReasoningEffort(''), '');
  assert.equal(normalizeReasoningEffort(null), '');
  assert.equal(normalizeReasoningEffort('ultra'), '');
  assert.equal(normalizeReasoningEffort(42), '');
});

test('reasoning: opencode-go models expose model-specific effort sets', () => {
  assert.deepEqual(getReasoningEffortOptions('opencode-go/deepseek-v4.1-flash'), {
    locked: false,
    efforts: ['low', 'high', 'max']
  });
  assert.deepEqual(getReasoningEffortOptions('opencode-go/muse-ember-1.1').efforts, [
    'minimal', 'low', 'medium', 'high', 'xhigh', 'max'
  ]);
  assert.deepEqual(getReasoningEffortOptions('opencode-go/hy4-flash').efforts, ['none', 'high']);
  assert.deepEqual(getReasoningEffortOptions('oc/deepseek-v4.1-flash-free').efforts, ['low', 'high', 'max']);
  assert.deepEqual(getReasoningEffortOptions('oc/hy4-flash-free').efforts, ['none', 'high']);
  assert.deepEqual(getReasoningEffortOptions('opencode-go/muse-spark-1.3-contributor').efforts, [
    'minimal', 'low', 'medium', 'high', 'xhigh'
  ]);
});

test('reasoning: 9router cx models expose their thinking levels', () => {
  assert.deepEqual(getReasoningEffortOptions('9router/cx/gpt-5.6-luna').efforts, [
    'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'
  ]);
  assert.deepEqual(getReasoningEffortOptions('9router/cx/gpt-6-luna').efforts, [
    'low', 'medium', 'high', 'xhigh', 'max'
  ]);
});

test('reasoning: suffix-locked models are locked to the effort encoded in their id', () => {
  assert.deepEqual(getReasoningEffortOptions('gemini-4-hydrogen-low'), { locked: true, efforts: ['low'] });
  assert.deepEqual(getReasoningEffortOptions('ag/gemini-4-hydrogen-medium'), { locked: true, efforts: ['medium'] });
  assert.deepEqual(getReasoningEffortOptions('ag/gemini-3.1-pro-low'), { locked: true, efforts: ['low'] });
  assert.deepEqual(getReasoningEffortOptions('gemini-4-hydrogen-high'), { locked: true, efforts: ['high'] });
  assert.deepEqual(getReasoningEffortOptions('gemini-4-hydrogen-max'), { locked: true, efforts: ['max'] });
  assert.deepEqual(getReasoningEffortOptions('gemini-4-hydrogen-minimal'), { locked: true, efforts: ['minimal'] });
  assert.deepEqual(getReasoningEffortOptions('gemini-3.1-pro'), { locked: false, efforts: ['low', 'medium', 'high', 'xhigh'] });
});

test('reasoning: unknown or empty models fall back to generic options', () => {
  assert.deepEqual(getReasoningEffortOptions('do/glm-5.3-flash'), { locked: false, efforts: ['low', 'medium', 'high'] });
  assert.deepEqual(getReasoningEffortOptions(''), { locked: false, efforts: ['low', 'medium', 'high'] });
  assert.deepEqual(getReasoningEffortOptions(null), { locked: false, efforts: ['low', 'medium', 'high'] });
});

test('reasoning: model normalization tolerates hash and parenthesized effort suffixes', () => {
  assert.deepEqual(getReasoningEffortOptions('opencode-go/deepseek-v4.1-flash#low').efforts, ['low', 'high', 'max']);
  assert.deepEqual(getReasoningEffortOptions('cx/gpt-5.6-luna(low)').efforts, [
    'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'
  ]);
});

test('reasoning: normalizeReasoningEffortForModel rejects unsupported efforts per model', () => {
  assert.equal(normalizeReasoningEffortForModel('high', 'opencode-go/deepseek-v4.1-flash'), 'high');
  assert.equal(normalizeReasoningEffortForModel('max', 'opencode-go/deepseek-v4.1-flash'), 'max');
  assert.equal(normalizeReasoningEffortForModel('minimal', 'opencode-go/deepseek-v4.1-flash'), '');
  assert.equal(normalizeReasoningEffortForModel('high', 'opencode-go/muse-ember-1.1'), 'high');
  // Suffix-locked models carry their effort in the id; never persist/send an override
  assert.equal(normalizeReasoningEffortForModel('low', 'gemini-4-hydrogen-low'), '');
  assert.equal(normalizeReasoningEffortForModel('high', 'gemini-4-hydrogen-low'), '');
  assert.equal(normalizeReasoningEffortForModel('high', 'do/glm-5.3-flash'), 'high');
  assert.equal(normalizeReasoningEffortForModel('max', 'do/glm-5.3-flash'), '');
  assert.equal(normalizeReasoningEffortForModel('', 'opencode-go/deepseek-v4.1-flash'), '');
});

test('reasoning: reasoningEffortPayload only emits reasoning_effort when explicit', () => {
  assert.deepEqual(reasoningEffortPayload('high'), { reasoning_effort: 'high' });
  assert.deepEqual(reasoningEffortPayload(''), {});
  assert.deepEqual(reasoningEffortPayload('bogus'), {});
});

test('reasoning: extracts dynamic reasoning metadata from OpenCode /models entries', () => {
  assert.deepEqual(
    extractReasoningMetadataFromModel({
      id: 'opencode-go/glm-5.3-flash',
      capabilities: { reasoning: { supported: true, effort: ['low', 'high', 'max'] } }
    }),
    { reasoningEfforts: ['low', 'high', 'max'] }
  );
  assert.deepEqual(
    extractReasoningMetadataFromModel({
      id: 'gemini-4-hydrogen',
      capabilities: { reasoning: { supported: true, effort: ['low', 'medium', 'high', 'xhigh'], default: { type: 'effort', value: 'high' } } }
    }),
    { reasoningEfforts: ['low', 'medium', 'high', 'xhigh'], reasoningDefault: 'high' }
  );
  assert.deepEqual(
    extractReasoningMetadataFromModel({
      id: '9router/cx/gpt-5.6-luna',
      thinking_levels: ['none', 'low', 'medium', 'high']
    }),
    { reasoningEfforts: ['none', 'low', 'medium', 'high'] }
  );
  assert.deepEqual(
    extractReasoningMetadataFromModel({
      id: 'decision-model',
      capabilities: { reasoning: { supported: false } }
    }),
    { reasoningSupported: false }
  );
  assert.equal(extractReasoningMetadataFromModel({ id: 'plain-model' }), null);
  assert.equal(extractReasoningMetadataFromModel(null), null);
});

test('reasoning: API metadata overrides the static fallback table', () => {
  // Static fallback for generic model is low/medium/high; API says low/high/max.
  assert.deepEqual(getReasoningEffortOptions('opencode-go/glm-5.3-flash').efforts, ['low', 'medium', 'high']);
  const dynamicInfo = { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] };
  assert.deepEqual(getReasoningEffortOptions('opencode-go/glm-5.3-flash', dynamicInfo), {
    locked: false,
    efforts: ['low', 'high', 'max']
  });
  assert.equal(normalizeReasoningEffortForModel('max', 'opencode-go/glm-5.3-flash', dynamicInfo), 'max');
  assert.equal(normalizeReasoningEffortForModel('medium', 'opencode-go/glm-5.3-flash', dynamicInfo), '');
  assert.deepEqual(
    getReasoningEffortOptions('gemini-4-hydrogen', {
      id: 'gemini-4-hydrogen',
      reasoningEfforts: ['low', 'medium', 'high', 'xhigh'],
      reasoningDefault: 'high'
    }),
    { locked: false, efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high' }
  );
  assert.deepEqual(
    getReasoningEffortOptions('decision-model', { id: 'decision-model', reasoningSupported: false }),
    { locked: true, efforts: [] }
  );
  assert.equal(normalizeReasoningEffortForModel('high', 'decision-model', { reasoningSupported: false }), '');
  // Suffix-locked ids still win over dynamic metadata
  assert.deepEqual(
    getReasoningEffortOptions('gemini-4-hydrogen-low', { id: 'gemini-4-hydrogen-low', reasoningEfforts: ['low', 'high'] }),
    { locked: true, efforts: ['low'] }
  );
});

test('reasoning: findModelMetadata matches discovered model entries by id', () => {
  const models = [
    { id: 'opencode-go/glm-5.3-flash', reasoningEfforts: ['low', 'high', 'max'] },
    'plain-string'
  ];
  assert.equal(findModelMetadata(models, 'opencode-go/glm-5.3-flash').reasoningEfforts[2], 'max');
  assert.equal(findModelMetadata(models, 'OPENCODE-GO/GLM-5.3-FLASH').reasoningEfforts[0], 'low');
  assert.equal(findModelMetadata(models, 'missing'), null);
  assert.equal(findModelMetadata(null, 'opencode-go/glm-5.3-flash'), null);
});
