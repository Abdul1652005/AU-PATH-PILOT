const test = require('node:test');
const assert = require('node:assert/strict');
const { AIProviderManager } = require('../services/AIProviderManager');

const geminiPayload = text => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const failure = status => new Response(JSON.stringify({ error: { message: 'simulated provider failure' } }), { status });
const noSleep = async () => {};

test('Gemini retries rate limits before succeeding', async () => {
  let calls = 0;
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test' }, sleep: noSleep,
    fetchImpl: async () => ++calls === 1 ? failure(429) : geminiPayload('{"answer":"ok"}') });
  const result = await manager.generate('prompt');
  assert.equal(result.provider, 'gemini');
  assert.equal(calls, 2);
});

test('Gemini retries temporary network errors', async () => {
  let calls = 0;
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test' }, sleep: noSleep, fetchImpl: async () => {
    if (++calls === 1) throw Object.assign(new Error('socket timeout'), { name: 'TimeoutError' });
    return geminiPayload('{"answer":"recovered"}');
  } });
  const result = await manager.generate('prompt');
  assert.equal(result.provider, 'gemini');
  assert.equal(calls, 2);
});

test('missing Gemini key fails without making requests', async () => {
  let called = false;
  const manager = new AIProviderManager({ env: {}, fetchImpl: async () => { called = true; } });
  await assert.rejects(manager.generate('prompt'), error => error.code === 'NO_API_KEY');
  assert.equal(called, false);
});

test('Gemini sends the generateContent request shape', async () => {
  let captured;
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test' }, fetchImpl: async (url, options) => {
    captured = { url: String(url), headers: options.headers, body: JSON.parse(options.body) };
    return geminiPayload('{"answer":"synthetic"}');
  } });
  const result = await manager.generate('Synthetic diagnostic prompt.');
  assert.equal(result.provider, 'gemini');
  assert.match(captured.url, /models\/gemini-3\.5-flash-lite:generateContent/);
  assert.deepEqual(captured.body.contents, [{ parts: [{ text: 'Synthetic diagnostic prompt.' }] }]);
  assert.deepEqual(captured.body.generationConfig, { maxOutputTokens: 1200, responseMimeType: 'application/json' });
  assert.equal(captured.headers['x-goog-api-key'], 'g-test');
});

test('Gemini errors expose a friendly temporary-unavailable message and redact the key', async () => {
  const messages = [], original = console.warn;
  console.warn = (...args) => messages.push(args.join(' '));
  try {
    const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'secret-test-key' }, sleep: noSleep,
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'bad request with secret-test-key' } }), { status: 503 }) });
    await assert.rejects(manager.generate('prompt'), error => {
      assert.equal(error.code, 'SERVICE_UNAVAILABLE');
      assert.match(error.userMessage, /busy right now/i);
      return true;
    });
  } finally { console.warn = original; }
  assert.match(messages[0], /"model":"gemini-3.5-flash-lite"/);
  assert.doesNotMatch(messages[0], /secret-test-key/);
});

test('primary model succeeds without calling configured fallbacks', async () => {
  const urls = [];
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test' }, fetchImpl: async url => {
    urls.push(String(url)); return geminiPayload('{"answer":"primary"}');
  } });
  const result = await manager.generate('prompt');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(urls.length, 1);
});

for (const status of [429, 500, 503]) test(`falls back to the next verified free model after repeated ${status}`, async () => {
  const models = [];
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test', GEMINI_FALLBACK_MODELS: 'gemini-3.1-flash-lite' },
    sleep: noSleep, fetchImpl: async url => {
      const model = String(url).match(/models\/([^:]+)/)[1]; models.push(model);
      return model === 'gemini-3.5-flash-lite' ? failure(status) : geminiPayload('{"answer":"fallback"}');
    } });
  const result = await manager.generate('prompt');
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.deepEqual(models, ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('an unavailable primary model falls through to the configured fallback', async () => {
  const models = [];
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test', GEMINI_FALLBACK_MODELS: 'gemini-3.1-flash-lite' },
    sleep: noSleep, fetchImpl: async url => {
      const model = String(url).match(/models\/([^:]+)/)[1]; models.push(model);
      return model === 'gemini-3.5-flash-lite' ? failure(404) : geminiPayload('{"answer":"fallback"}');
    } });
  const result = await manager.generate('prompt');
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.deepEqual(models, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('invalid API key is reported clearly and never retried or sent to fallbacks', async () => {
  let calls = 0;
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test' }, fetchImpl: async () => {
    calls++; return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 });
  } });
  await assert.rejects(manager.generate('prompt'), error => error.code === 'INVALID_API_KEY' && /authenticate/i.test(error.userMessage));
  assert.equal(calls, 1);
});

test('timeout is retried and then falls back', async () => {
  const models = [];
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test', GEMINI_FALLBACK_MODELS: 'gemini-3.1-flash-lite' },
    sleep: noSleep, fetchImpl: async url => {
      const model = String(url).match(/models\/([^:]+)/)[1]; models.push(model);
      if (model === 'gemini-3.5-flash-lite') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      return geminiPayload('{"answer":"fallback"}');
    } });
  const result = await manager.generate('prompt');
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.equal(models.length, 3);
});

test('request aborts at its configured timeout and stays within the overall deadline', async () => {
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test', GEMINI_FALLBACK_MODELS: '' }, requestTimeoutMs: 25,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    }) });
  const started = Date.now();
  await assert.rejects(manager.generate('prompt', { timeoutMs: 25, totalTimeoutMs: 100 }), error => error.code === 'TIMEOUT');
  assert.ok(Date.now() - started < 2000);
});

test('backoff delay grows exponentially between retries', async () => {
  const delays = [];
  const manager = new AIProviderManager({ env: { GEMINI_API_KEY: 'g-test', GEMINI_FALLBACK_MODELS: '' }, sleep: async ms => delays.push(ms),
    maxRetries: 2, fetchImpl: async () => failure(503) });
  await assert.rejects(manager.generate('prompt'));
  assert.deepEqual(delays, [500, 1000]);
});
