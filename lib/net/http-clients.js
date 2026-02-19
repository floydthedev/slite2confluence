const fetch = require('node-fetch');
const { TokenBucketLimiter } = require('./rate-limiter');
const { RETRYABLE_HTTP_STATUS, parseRetryAfterMs, withRetry } = require('./retry');

function createServiceFetcher({ limiter, serviceName }) {
  return async function fetchWithLimits(url, init = {}) {
    return withRetry(
      () => limiter.schedule(() => fetch(url, init)),
      {
        maxAttempts: 3,
        shouldRetryResponse: (res) => RETRYABLE_HTTP_STATUS.has(res.status),
        getRetryAfterMs: (res) => parseRetryAfterMs(res && res.headers ? res.headers.get('retry-after') : null),
        onRetry: ({ attempt, delayMs, reason }) => {
          console.warn(`[${serviceName}] retry attempt ${attempt + 1}/3 in ${delayMs}ms (${reason})`);
        },
      },
    );
  };
}

function createServiceRunner({ limiter, serviceName }) {
  return async function runWithLimits(runOnce, options = {}) {
    return withRetry(
      async () => limiter.schedule(runOnce),
      {
        maxAttempts: options.maxAttempts || 3,
        shouldRetryResponse: options.shouldRetryResponse,
        getRetryAfterMs: options.getRetryAfterMs,
        onRetry: ({ attempt, delayMs, reason }) => {
          console.warn(`[${serviceName}] retry attempt ${attempt + 1}/${options.maxAttempts || 3} in ${delayMs}ms (${reason})`);
        },
      },
    );
  };
}

function createHttpClients() {
  const sliteLimiter = new TokenBucketLimiter({ ratePerSecond: 5, burst: 10 });
  const confluenceLimiter = new TokenBucketLimiter({ ratePerSecond: 3, burst: 6 });

  return {
    slite: {
      fetch: createServiceFetcher({ limiter: sliteLimiter, serviceName: 'slite' }),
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
