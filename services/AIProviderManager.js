const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
// Free-tier GenerateContent models returned by this project's Gemini models.list
// request on 2026-12-08 and listed as free on Google's Gemini API pricing page.
// 3.7 Flash is intentionally excluded: Google has deprecated it in favor of 3.8.
const VERIFIED_FREE_MODELS = new Set([
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
]);
const DEFAULT_FALLBACK_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'];
const MAX_RETRIES_PER_MODEL = 1;
const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_AFTER_MS = 30000;
const REQUEST_TIMEOUT_MS = 35000;
const bool = (value, fallback = true) => value == null || value === '' ? fallback : !/^(0|false|off|no)$/i.test(String(value).trim());
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const MAX_DIAGNOSTIC_CHARS = 1200;

function sanitizeDiagnostic(value, secrets = []) {
  let text = typeof value === 'string' ? value : JSON.stringify(value ?? {});
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join('[REDACTED]');
  return text.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,"}]+/ig, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|access[_-]?token|secret)\s*[=:]\s*["']?)[^\s,"'}]+/ig, '$1[REDACTED]')
    .slice(0, MAX_DIAGNOSTIC_CHARS);
}

function retryAfterMs(response) {
  const value = response.headers?.get?.('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

function classifyApiError(status, data) {
  const message = String(data.error?.message || data.message || data.raw || '');
  const detail = `${data.error?.status || ''} ${message}`.toLowerCase();
  if ((status === 400 || status === 401) && /api.?key|key not valid|invalid.*key|api_key_invalid/.test(detail)) return 'INVALID_API_KEY';
  if (status === 401) return 'INVALID_API_KEY';
  if (status === 403) return 'PROJECT_PERMISSION';
  if (status === 404) return 'MODEL_UNAVAILABLE';
  if (status === 429) return 'RATE_LIMIT';
  if ([500, 502, 503, 504].includes(status)) return 'SERVICE_UNAVAILABLE';
  return 'BAD_REQUEST';
}

function userMessageFor(code) {
  switch (code) {
    case 'AI_DISABLED': return 'The Academic Assistant is temporarily turned off. Please try again later.';
    case 'NO_API_KEY': return 'The Academic Assistant is not configured yet. Please contact the administrator.';
    case 'INVALID_API_KEY': return 'The Academic Assistant could not authenticate with Gemini. Please contact the administrator.';
    case 'PROJECT_PERMISSION': return 'Gemini access is not enabled for this project. Please contact the administrator.';
    case 'INVALID_MODEL_CONFIG': return 'The Academic Assistant model settings need attention. Please contact the administrator.';
    case 'RATE_LIMIT': return 'Gemini’s free-tier request limit has been reached. Please try again later.';
    case 'SERVICE_UNAVAILABLE': return 'Gemini is busy right now. Please try again shortly.';
    case 'TIMEOUT':
    case 'NETWORK': return 'I could not reach the Academic Assistant just now. Please try again shortly.';
    case 'MODEL_UNAVAILABLE': return 'The configured Gemini model is temporarily unavailable. Please try again later.';
    default: return 'The Academic Assistant could not complete that response. Please try again.';
  }
}

class AIProviderManager {
  constructor({ env = process.env, fetchImpl = (...args) => fetch(...args), sleep = pause,
    maxRetries = MAX_RETRIES_PER_MODEL, requestTimeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    this.env = env;
    this.fetch = fetchImpl;
    this.sleep = sleep;
    this.maxRetries = maxRetries;
    this.requestTimeoutMs = requestTimeoutMs;
  }

  configurationError() {
    if (!bool(this.env.GEMINI_ENABLED)) return Object.assign(new Error('Gemini is disabled'), { code: 'AI_DISABLED' });
    if (!String(this.env.GEMINI_API_KEY || '').trim()) return Object.assign(new Error('Gemini API key is missing'), { code: 'NO_API_KEY' });
    const configuredPrimary = this.primaryModel();
    if (!VERIFIED_FREE_MODELS.has(configuredPrimary)) {
      return Object.assign(new Error('The configured primary Gemini model is not verified for this free-tier setup'), { code: 'INVALID_MODEL_CONFIG' });
    }
    return null;
  }

  primaryModel() { return String(this.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim(); }

  fallbackModels() {
    const raw = this.env.GEMINI_FALLBACK_MODELS;
    const requested = raw == null ? DEFAULT_FALLBACK_MODELS : String(raw).split(',').map(model => model.trim()).filter(Boolean);
    const fallbacks = [];
    for (const model of requested) {
      if (model === this.primaryModel() || fallbacks.includes(model)) continue;
      if (!VERIFIED_FREE_MODELS.has(model)) {
        console.warn(`[config] ignored unverified or non-free Gemini fallback model=${sanitizeDiagnostic(model)}`);
        continue;
      }
      fallbacks.push(model);
    }
    return fallbacks;
  }

  providers() {
    if (this.configurationError()) return [];
    return [this.primaryModel(), ...this.fallbackModels()].map(model => ({ name: 'gemini', key: String(this.env.GEMINI_API_KEY).trim(), model }));
  }

  isRetryable(error) {
    return ['NETWORK', 'TIMEOUT', 'RATE_LIMIT', 'SERVICE_UNAVAILABLE'].includes(error.code);
  }

  async generate(prompt, { maxOutputTokens = 1200, timeoutMs = this.requestTimeoutMs, totalTimeoutMs = 60000 } = {}) {
    const configurationError = this.configurationError();
    if (configurationError) {
      configurationError.userMessage = userMessageFor(configurationError.code);
      throw configurationError;
    }

    const providers = this.providers();
    const failures = [];
    const deadline = Date.now() + Math.max(1000, totalTimeoutMs);
    for (const provider of providers) {
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) break;
        const started = Date.now();
        try {
          const text = await this.request(provider, prompt, maxOutputTokens, Math.min(timeoutMs, remainingMs));
          const jsonText = text.replace(/```json|```/g, '').trim();
          let parsed;
          try { parsed = JSON.parse(jsonText.slice(jsonText.indexOf('{'), jsonText.lastIndexOf('}') + 1)); }
          catch (cause) { throw Object.assign(new Error('Gemini returned malformed assistant JSON'), { code: 'INVALID_RESPONSE', cause }); }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.answer !== 'string') {
            throw Object.assign(new Error('Gemini response is missing a text answer'), { code: 'INVALID_RESPONSE' });
          }
          const responseTimeMs = Date.now() - started;
          console.info(`[ai] provider=gemini model=${provider.model} outcome=success responseTimeMs=${responseTimeMs} attempt=${attempt + 1}`);
          return { text, provider: 'gemini', model: provider.model, responseTimeMs };
        } catch (error) {
          error.model = provider.model;
          failures.push(error);
          const permanent = ['INVALID_API_KEY', 'PROJECT_PERMISSION', 'INVALID_MODEL_CONFIG'].includes(error.code);
          const retry = !permanent && this.isRetryable(error) && attempt < this.maxRetries &&
            (error.retryAfterMs == null || error.retryAfterMs <= MAX_RETRY_AFTER_MS) &&
            (error.retryAfterMs ?? (BASE_RETRY_DELAY_MS * (2 ** attempt))) < deadline - Date.now();
          const retryDelayMs = retry ? Math.min(error.retryAfterMs ?? (BASE_RETRY_DELAY_MS * (2 ** attempt)), MAX_RETRY_AFTER_MS) : 0;
          console.warn('[ai] Gemini request failed', JSON.stringify({ model: provider.model,
            responseTimeMs: Date.now() - started, attempt: attempt + 1, retry, retryDelayMs,
            status: error.status ?? null, reason: error.code || 'request_error',
            providerMessage: error.providerMessage || null, responseBody: error.responseBody || null }));
          if (permanent) {
            error.userMessage = userMessageFor(error.code);
            throw error;
          }
          if (!retry) break;
          await this.sleep(retryDelayMs);
        }
      }
    }

    const lastError = failures.at(-1) || Object.assign(new Error('No configured Gemini models are available'), { code: 'MODEL_UNAVAILABLE' });
    const codes = new Set(failures.map(error => error.code));
    const finalCode = codes.size === 1 ? [...codes][0] : lastError.code;
    throw Object.assign(new Error('All configured free Gemini models failed'), {
      code: finalCode,
      userMessage: userMessageFor(finalCode),
      cause: lastError,
    });
  }

  async request(provider, prompt, maxOutputTokens, timeoutMs = this.requestTimeoutMs) {
    const controller = new AbortController();
    // Keep the timeout referenced while fetch is pending. AbortSignal.timeout()
    // may use an unref'd timer, allowing Node's test runner to exit with this
    // request promise still unresolved.
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`;
    const headers = { 'content-type': 'application/json', 'x-goog-api-key': provider.key };
    const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens, responseMimeType: 'application/json' } };
    let response;
    try {
      response = await this.fetch(url, { method: 'POST', signal: controller.signal, headers, body: JSON.stringify(body) });
    } catch (cause) {
      const timedOut = cause.name === 'TimeoutError' || cause.name === 'AbortError';
      throw Object.assign(new Error('Gemini request failed before receiving a response'), {
        code: timedOut ? 'TIMEOUT' : 'NETWORK', cause,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      const raw = await response.text().catch(() => '');
      let data = {};
      try { data = JSON.parse(raw); } catch { data = { raw }; }
      const providerMessage = data.error?.message || data.message || data.raw || '';
      const error = new Error('Gemini API returned an error');
      error.status = response.status;
      error.code = classifyApiError(response.status, data);
      error.retryAfterMs = retryAfterMs(response);
      error.providerMessage = sanitizeDiagnostic(providerMessage, [provider.key]);
      error.responseBody = sanitizeDiagnostic(data, [provider.key]);
      throw error;
    }
    let data;
    try { data = await response.json(); }
    catch (cause) { throw Object.assign(new Error('Gemini returned invalid JSON'), { code: 'INVALID_RESPONSE', cause }); }
    if (data.promptFeedback?.blockReason) {
      throw Object.assign(new Error('Gemini blocked the prompt'), { code: 'CONTENT_BLOCKED' });
    }
    const text = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('').trim();
    if (!text) throw Object.assign(new Error('Gemini returned an empty response'), { code: 'EMPTY_RESPONSE' });
    return text;
  }
}

module.exports = new AIProviderManager();
module.exports.AIProviderManager = AIProviderManager;
module.exports.VERIFIED_FREE_MODELS = VERIFIED_FREE_MODELS;
