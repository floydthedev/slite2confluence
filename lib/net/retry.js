const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function isRetryableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  return [
    'ECONNRESET',
    'ECONNREFUSED',
    'EPIPE',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ENOTFOUND',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT',
  ].includes(code) || /network|timeout|socket|fetch failed/i.test(String(error.message || ''));
}

function parseRetryAfterMs(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    return Math.max(0, Number(raw) * 1000);
  }

  const dateMs = Date.parse(raw);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }

  return null;
}

function backoffMs(attempt, { baseDelayMs = 500, jitterMs = 300 } = {}) {
  const power = Math.max(0, attempt - 1);
  const jitter = Math.floor(Math.random() * (jitterMs + 1));
  return (baseDelayMs * Math.pow(2, power)) + jitter;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

async function withRetry(runOnce, options = {}) {
  const {
    maxAttempts = 3,
    shouldRetryResponse,
    getRetryAfterMs,
    onRetry,
  } = options;

  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await runOnce(attempt);
      const shouldRetry = typeof shouldRetryResponse === 'function' ? shouldRetryResponse(result) : false;
      if (!shouldRetry || attempt >= maxAttempts) {
        return result;
      }

      const retryAfterMs = typeof getRetryAfterMs === 'function' ? getRetryAfterMs(result) : null;
      const delayMs = retryAfterMs != null ? retryAfterMs : backoffMs(attempt);
      if (typeof onRetry === 'function') onRetry({ attempt, delayMs, reason: 'retryable-response' });
      await sleep(delayMs);
    } catch (error) {
      lastError = error;
      if (!isRetryableError(error) || attempt >= maxAttempts) {
        throw error;
      }
      const delayMs = backoffMs(attempt);
      if (typeof onRetry === 'function') onRetry({ attempt, delayMs, reason: 'retryable-error', error });
      await sleep(delayMs);
    }
  }

  throw lastError || new Error('Retry attempts exhausted');
}

module.exports = {
  RETRYABLE_HTTP_STATUS,
  isRetryableError,
  parseRetryAfterMs,
  withRetry,
};
