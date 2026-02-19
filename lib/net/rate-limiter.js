class TokenBucketLimiter {
  constructor({ ratePerSecond, burst }) {
    this.ratePerSecond = Math.max(0.1, Number(ratePerSecond) || 1);
    this.burst = Math.max(1, Number(burst) || 1);
    this.tokens = this.burst;
    this.lastRefillAt = Date.now();
    this.queue = [];
    this.timer = null;
    this.running = false;
  }

  schedule(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.drain();
    });
  }

  refill() {
    const now = Date.now();
    const elapsedSeconds = Math.max(0, now - this.lastRefillAt) / 1000;
    this.lastRefillAt = now;
    this.tokens = Math.min(this.burst, this.tokens + elapsedSeconds * this.ratePerSecond);
  }

  drain() {
    if (this.running) return;
    this.running = true;

    const loop = () => {
      this.refill();

      while (this.queue.length > 0 && this.tokens >= 1) {
        const item = this.queue.shift();
        this.tokens -= 1;

        Promise.resolve()
          .then(item.task)
          .then(item.resolve, item.reject);
      }

      if (this.queue.length === 0) {
        this.running = false;
        if (this.timer) {
          clearTimeout(this.timer);
          this.timer = null;
        }
        return;
      }

      const tokensNeeded = Math.max(0, 1 - this.tokens);
      const waitMs = Math.max(10, Math.ceil((tokensNeeded / this.ratePerSecond) * 1000));
      this.timer = setTimeout(loop, waitMs);
    };

    loop();
  }
}

module.exports = {
  TokenBucketLimiter,
};
