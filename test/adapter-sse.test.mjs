// WebMCP Translator Kit — SSE streaming adapter unit tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirect9Router } from '../extension/src/adapter/direct9router.mjs';

const fastOptions = {
  timeoutMs: 5000,
  listModelsTimeoutMs: 1000,
  maxRetries: 0,
  maxTimeoutRetries: 0,
  retryInitialDelayMs: 10,
  retryMaxDelayMs: 20,
  retryTimeoutDelayMs: 10,
  retryJitterRatio: 0
};

const ITEMS = [
  { id: 'T1', revision: 0, text: 'Hello world' },
  { id: 'T2', revision: 0, text: 'Thank you' }
];

function sseChunk(obj) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

function sseContentFrame(text) {
  return sseChunk({ id: 'chatcmpl-test', object: 'chat.completion.chunk', model: 'ag/x', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] });
}

// Fake fetchImpl serving a fixed byte sequence as SSE (or JSON) response
function stubFetch({ status = 200, contentType = 'text/event-stream', byteSlices = [] }) {
  const seen = { count: 0, lastBody: null, lastHeaders: null };
  const fetchImpl = async (url, opts) => {
    seen.count++;
    seen.lastBody = opts?.body;
    seen.lastHeaders = opts?.headers;
    const enc = new TextEncoder();
    const bufs = byteSlices.map((s) => enc.encode(s));
    let idx = 0;
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: { get: (name) => (/^content-type$/i.test(name) ? contentType : null) },
      body: {
        getReader: () => ({
          read: async () => (idx < bufs.length ? { done: false, value: bufs[idx++] } : { done: true, value: undefined }),
          cancel: async () => {}
        })
      }
    };
  };
  return { fetchImpl, seen };
}

function splitBytes(str, cuts) {
  // cuts: array of sizes; returns slices covering str
  const out = [];
  let i = 0;
  for (const c of cuts) {
    out.push(str.slice(i, i + c));
    i += c;
  }
  out.push(str.slice(i));
  return out.filter((s) => s.length > 0);
}

test('SSE: progressive onProgress per item + validated final results', async () => {
  const full = sseContentFrame('{"results": [') +
    sseContentFrame(JSON.stringify(ITEMS[0]) + ',') +
    sseContentFrame(JSON.stringify(ITEMS[1]) + ']}') +
    'data: [DONE]\n\n';
  // adversarial split: 13-byte slices cut mid-string, mid-escape, mid-frame
  const { fetchImpl, seen } = stubFetch({ byteSlices: splitBytes(full, [13, 13, 13, 29, 7, 41, 5]) });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });

  const progress = [];
  const result = await router.translateBatch({
    items: ITEMS,
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    model: 'ag/gemini-3.1-pro-low',
    onProgress: (it) => progress.push(it)
  });

  assert.ok(!result.error, `Expected success, got ${JSON.stringify(result.error)}`);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].text, ITEMS[0].text);
  // Progressive: both items emitted via onProgress (order preserved)
  assert.deepEqual(progress.map((p) => p.id), ['T1', 'T2']);
  // Request asked for streaming
  assert.equal(JSON.parse(seen.lastBody).stream, true);
  assert.ok(String(seen.lastHeaders.Accept).includes('text/event-stream'));
});

test('SSE: non-SSE JSON response still works (legacy fallback)', async () => {
  const body = JSON.stringify({
    id: 'x', object: 'chat.completion', model: 'm',
    choices: [{ message: { content: JSON.stringify({ results: ITEMS }) } }]
  });
  const { fetchImpl } = stubFetch({ contentType: 'application/json', byteSlices: [body] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  let progressCalls = 0;
  const result = await router.translateBatch({
    items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi',
    model: 'ag/gemini-3.1-pro-low', onProgress: () => { progressCalls++; }
  });
  assert.ok(!result.error, `Expected success, got ${JSON.stringify(result.error)}`);
  assert.equal(result.results.length, 2);
  assert.equal(progressCalls, 0);
});

test('SSE: truncated-có-items → partial', async () => {
  const full = sseContentFrame('{"results": [' + JSON.stringify(ITEMS[0]) + ', {"id": "T2", "text": "cut');
  let callCount = 0;
  const fetchImpl = async () => {
    callCount++;
    const bodyText = callCount === 1 ? full : '';
    const enc = new TextEncoder();
    const bufs = [enc.encode(bodyText)];
    let idx = 0;
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: (name) => (/^content-type$/i.test(name) ? 'text/event-stream' : null) },
      body: {
        getReader: () => ({
          read: async () => (idx < bufs.length ? { done: false, value: bufs[idx++] } : { done: true, value: undefined }),
          cancel: async () => {}
        })
      }
    };
  };
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const result = await router.translateBatch({ items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi', model: 'ag/gemini-3.1-pro-low' });
  assert.ok(!result.error, 'Truncated stream with items must not fail batch');
  assert.equal(result.partial, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].id, 'T1');
  assert.deepEqual(result.missingIds, ['T2']);
});

test('SSE: chunk message.content parse được', async () => {
  const c1 = sseChunk({ id: 'c1', object: 'chat.completion.chunk', choices: [{ index: 0, message: { content: '{"results": [' }, finish_reason: null }] });
  const c2 = sseChunk({ id: 'c2', object: 'chat.completion.chunk', choices: [{ index: 0, message: { content: JSON.stringify(ITEMS[0]) + ',' }, finish_reason: null }] });
  const c3 = sseChunk({ id: 'c3', object: 'chat.completion.chunk', choices: [{ index: 0, message: { content: JSON.stringify(ITEMS[1]) + ']}' }, finish_reason: 'stop' }] });
  const { fetchImpl } = stubFetch({ byteSlices: [c1, c2, c3] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const progress = [];
  const result = await router.translateBatch({
    items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi',
    model: 'ag/gemini-3.1-pro-low', onProgress: (it) => progress.push(it)
  });
  assert.ok(!result.error, 'Expected success when provider sends message.content');
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].text, ITEMS[0].text);
  assert.equal(result.results[1].text, ITEMS[1].text);
  assert.deepEqual(progress.map((p) => p.id), ['T1', 'T2']);
});

test('SSE: zero-item error có rawHead/finishReason', async () => {
  const longRawText = 'Xin lỗi, tôi không thể dịch văn bản này thành định dạng JSON được yêu cầu: ' + 'A'.repeat(350);
  const chunk = sseChunk({
    id: 'c1',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: { content: longRawText }, finish_reason: 'stop' }]
  });
  const { fetchImpl } = stubFetch({ byteSlices: [chunk] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const result = await router.translateBatch({ items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi', model: 'ag/gemini-3.1-pro-low' });
  assert.ok(result.error, 'Must fail with INVALID_SCHEMA when 0 items returned');
  assert.equal(result.error.code, 'INVALID_SCHEMA');
  assert.equal(result.error.message, 'Translated content missing results array');
  assert.ok(result.error.details, 'details must be present');
  assert.equal(result.error.details.finishReason, 'stop');
  assert.equal(result.error.details.items, 0);
  assert.equal(result.error.details.truncated, false);
  assert.equal(typeof result.error.details.rawHead, 'string');
  assert.equal(result.error.details.rawHead.length, 300);
  assert.ok(result.error.details.rawHead.startsWith('Xin lỗi, tôi không thể dịch'));
});

test('SSE: zero-item truncated stream error có rawHead/finishReason', async () => {
  const chunk = sseChunk({
    id: 'c1',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: { content: '{"results": [{"id": "T1", "text": "cut' }, finish_reason: 'length' }]
  });
  const { fetchImpl } = stubFetch({ byteSlices: [chunk] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const result = await router.translateBatch({ items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi', model: 'ag/gemini-3.1-pro-low' });
  assert.ok(result.error, 'Expected error when 0 items produced on truncated stream');
  assert.equal(result.error.code, 'INVALID_SCHEMA');
  assert.equal(result.error.details.finishReason, 'length');
  assert.equal(result.error.details.truncated, true);
  assert.equal(result.error.details.items, 0);
  assert.ok(result.error.details.rawHead.includes('"cut'));
});

test('SSE: reasoning-only chunk không thành results', async () => {
  const fakeResults = JSON.stringify({ results: ITEMS });
  const c1 = sseChunk({
    id: 'c1',
    object: 'chat.completion.chunk',
    choices: [{
      index: 0,
      delta: { reasoning_content: fakeResults },
      finish_reason: null
    }]
  });
  const c2 = sseChunk({
    id: 'c2',
    object: 'chat.completion.chunk',
    choices: [{
      index: 0,
      delta: {},
      finish_reason: 'stop'
    }]
  });
  const { fetchImpl } = stubFetch({ byteSlices: [c1, c2] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const progress = [];
  const result = await router.translateBatch({
    items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi',
    model: 'ag/gemini-3.1-pro-low', onProgress: (it) => progress.push(it)
  });
  assert.ok(result.error, 'Reasoning-only stream must not emit results');
  assert.equal(result.error.code, 'INVALID_SCHEMA');
  assert.equal(progress.length, 0, 'No progress should be emitted from reasoning');
  assert.equal(result.error.details.items, 0);
  assert.equal(result.error.details.reasoningOnlyChunks, 1);
  assert.equal(result.error.details.finishReason, 'stop');
});

test('SSE: HTTP 401 keeps typed error path', async () => {
  const { fetchImpl } = stubFetch({ status: 401, contentType: 'application/json', byteSlices: ['{"error":{}}'] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/gemini-3.1-pro-low', fetchImpl, ...fastOptions });
  const result = await router.translateBatch({ items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi', model: 'ag/gemini-3.1-pro-low' });
  assert.ok(result.error);
  assert.equal(result.error.code, 'HTTP_401');
});

test('SSE: >100 KiB raw SSE wire bytes across many tiny chunks with small content PASSES', async () => {
  const manyItems = Array.from({ length: 24 }, (_, idx) => ({
    id: `N${idx}`,
    revision: 0,
    text: `Đoạn văn bản tiếng Việt đã được dịch đầy đủ số ${idx} với nội dung tự nhiên.`
  }));
  const fullJson = JSON.stringify({ results: manyItems });
  // Split into 2-char token chunks so each SSE frame adds ~180 B wire overhead (>150 KiB wire total!)
  const frames = [];
  for (let i = 0; i < 40; i++) {
    frames.push(sseChunk({
      id: 'chatcmpl-reasoning',
      object: 'chat.completion.chunk',
      model: 'opencode-go/hy4-flash',
      choices: [{ index: 0, delta: { reasoning_content: 'thinking step '.repeat(15) }, finish_reason: null }]
    }));
  }
  for (let i = 0; i < fullJson.length; i += 2) {
    frames.push(sseContentFrame(fullJson.slice(i, i + 2)));
  }
  frames.push('data: [DONE]\n\n');
  const wireBytes = frames.reduce((acc, f) => acc + new TextEncoder().encode(f).length, 0);
  assert.ok(wireBytes > 120000, `Expected >120 KiB raw SSE wire bytes, got ${wireBytes}`);

  const { fetchImpl } = stubFetch({ byteSlices: frames });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:8421/v1', apiKey: 'k', model: 'opencode-go/hy4-flash', fetchImpl, ...fastOptions });
  const progress = [];
  const res = await router.translateBatch({
    items: manyItems,
    sourceLanguage: 'zh',
    targetLanguage: 'vi',
    model: 'opencode-go/hy4-flash',
    onProgress: (it) => progress.push(it)
  });
  assert.ok(!res.error, `Expected SSE success past 64KiB wire framing, got ${JSON.stringify(res.error)}`);
  assert.equal(res.results.length, manyItems.length);
  assert.equal(progress.length, manyItems.length);
});

test('SSE: decoded content exceeding maxResponseBytes returns CAP_EXCEEDED (responseBytes)', async () => {
  const bigContent = JSON.stringify({ results: [{ id: 'T1', revision: 0, text: 'X'.repeat(2500) }] });
  const { fetchImpl } = stubFetch({ byteSlices: [sseContentFrame(bigContent), 'data: [DONE]\n\n'] });
  const router = createDirect9Router({
    baseURL: 'http://127.0.0.1:8421/v1',
    apiKey: 'k',
    model: 'opencode-go/hy4-flash',
    batch: { maxResponseBytes: 1024, maxSseWireBytes: 100000 },
    fetchImpl,
    ...fastOptions
  });
  const res = await router.translateBatch({
    items: [ITEMS[0]],
    sourceLanguage: 'en',
    targetLanguage: 'vi',
    model: 'opencode-go/hy4-flash'
  });
  assert.equal(res.error?.code, 'CAP_EXCEEDED');
  assert.equal(res.error?.details?.capType, 'responseBytes');
  assert.equal(res.error?.details?.limit, 1024);
  assert.ok(res.error?.details?.actual > 1024);
});

test('SSE: raw wire stream exceeding maxSseWireBytes returns CAP_EXCEEDED (responseBytes)', async () => {
  // Reasoning frames alone push raw SSE wire bytes past custom 4096-byte wire cap while content is 0 bytes
  const reasoningFrame = sseChunk({
    id: 'c-wire',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: { reasoning_content: 'R'.repeat(1500) }, finish_reason: null }]
  });
  const { fetchImpl } = stubFetch({ byteSlices: [reasoningFrame, reasoningFrame, reasoningFrame, reasoningFrame] });
  const router = createDirect9Router({
    baseURL: 'http://127.0.0.1:8421/v1',
    apiKey: 'k',
    model: 'opencode-go/hy4-flash',
    batch: { maxResponseBytes: 262144, maxSseWireBytes: 4096 },
    fetchImpl,
    ...fastOptions
  });
  const res = await router.translateBatch({
    items: [ITEMS[0]],
    sourceLanguage: 'en',
    targetLanguage: 'vi',
    model: 'opencode-go/hy4-flash'
  });
  assert.equal(res.error?.code, 'CAP_EXCEEDED');
  assert.equal(res.error?.details?.capType, 'responseBytes');
  assert.equal(res.error?.details?.limit, 4096);
  assert.ok(res.error?.details?.actual > 4096);
});

test('SSE: final data line without trailing newline is preserved & onProgress validates (id, revision)', async () => {
  // Final SSE line deliberately lacks trailing \n, plus includes an unrequested/wrong-rev item before valid items
  const body =
    `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: '{"results":[' + JSON.stringify({ id: 'BOGUS', revision: 0, text: 'bad' }) + ',' + JSON.stringify({ id: 'T1', revision: 99, text: 'wrong-rev' }) + ',' } }] })}\n` +
    `data: ${JSON.stringify({ id: 'c2', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: JSON.stringify(ITEMS[0]) + ',' + JSON.stringify(ITEMS[1]) + '],"meta":{"ok":true}}' } }] })}`;
  const { fetchImpl } = stubFetch({ byteSlices: [body] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/x', fetchImpl, ...fastOptions });
  const progress = [];
  const res = await router.translateBatch({
    items: ITEMS,
    sourceLanguage: 'auto',
    targetLanguage: 'vi',
    model: 'ag/x',
    onProgress: (it) => progress.push(it)
  });
  // Only valid matching (id, revision) items should be forwarded via onProgress
  assert.deepEqual(progress.map((p) => `${p.id}:${p.revision}`), ['T1:0', 'T2:0']);
  // Final response has extra items so bijection rejects, which proves final line without \n was parsed
  assert.equal(res.error?.code, 'INVALID_SCHEMA');
});

test('SSE: final data line without trailing newline succeeds cleanly for valid batch', async () => {
  const noNewline = `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: 'ag/x', choices: [{ index: 0, delta: { content: JSON.stringify({ results: ITEMS }) + ' ' }, finish_reason: 'stop' }] })}`;
  const { fetchImpl } = stubFetch({ byteSlices: [noNewline] });
  const router = createDirect9Router({ baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'ag/x', fetchImpl, ...fastOptions });
  const res = await router.translateBatch({ items: ITEMS, sourceLanguage: 'auto', targetLanguage: 'vi', model: 'ag/x' });
  assert.ok(!res.error, `Expected success on final line without newline, got ${JSON.stringify(res.error)}`);
  assert.equal(res.results.length, 2);
});
