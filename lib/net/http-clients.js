const fetch = require('node-fetch');
const { TokenBucketLimiter } = require('./rate-limiter');
const { RETRYABLE_HTTP_STATUS, parseRetryAfterMs, withRetry } = require('./retry');

function createServiceFetcher({ limiter, serviceName, options = {} }) {
  return async function fetchWithLimits(url, init = {}) {
    let attempts = 0;
    const maxAttempts = options.maxAttempts || 3;
    const getRetryAfterMs = options.getRetryAfterMs
      || ((res) => parseRetryAfterMs(res && res.headers ? res.headers.get('retry-after') : null));
    return withRetry(
      (attempt) => {
        attempts = attempt;
        return limiter.schedule(() => fetch(url, init));
      },
      {
        maxAttempts,
        shouldRetryResponse: (res) => RETRYABLE_HTTP_STATUS.has(res.status),
        getRetryAfterMs,
        onRetry: ({ attempt, delayMs, reason }) => {
          console.warn(`[${serviceName}] retry attempt ${attempt + 1}/${maxAttempts} in ${delayMs}ms (${reason})`);
        },
      },
    ).then((response) => {
      response._retryAttempts = attempts || 1;
      return response;
    });
  };
}

function createServiceRunner({ limiter, serviceName }) {
  return async function runWithLimits(runOnce, options = {}) {
    let attempts = 0;
    return withRetry(
      async (attempt) => {
        attempts = attempt;
        return limiter.schedule(runOnce);
      },
      {
        maxAttempts: options.maxAttempts || 3,
        shouldRetryResponse: options.shouldRetryResponse,
        getRetryAfterMs: options.getRetryAfterMs,
        onRetry: ({ attempt, delayMs, reason }) => {
          console.warn(`[${serviceName}] retry attempt ${attempt + 1}/${options.maxAttempts || 3} in ${delayMs}ms (${reason})`);
        },
      },
    ).then((result) => {
      if (result && typeof result === 'object') {
        result._retryAttempts = attempts || 1;
      }
      return result;
    });
  };
}

function createHttpClients() {
  const sliteLimiter = new TokenBucketLimiter({ ratePerSecond: 2, burst: 4 });
  const confluenceLimiter = new TokenBucketLimiter({ ratePerSecond: 3, burst: 6 });

  return {
    slite: {
      fetch: createServiceFetcher({
        limiter: sliteLimiter,
        serviceName: 'slite',
        options: {
          maxAttempts: 5,
          getRetryAfterMs: (res) => {
            const fromHeader = parseRetryAfterMs(res && res.headers ? res.headers.get('retry-after') : null);
            if (fromHeader != null) return fromHeader;
            if (res && res.status === 429) return 15_000;
            return null;
          },
        },
      }),
      run: createServiceRunner({ limiter: sliteLimiter, serviceName: 'slite' }),
    },
    confluence: {
      fetch: createServiceFetcher({ limiter: confluenceLimiter, serviceName: 'confluence' }),
      run: createServiceRunner({ limiter: confluenceLimiter, serviceName: 'confluence' }),
    },
  };
}

module.exports = {
  createHttpClients,
};
