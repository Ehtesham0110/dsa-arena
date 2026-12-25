export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

/**
 * Lightweight in-memory sliding-window rate limiter keyed by action + caller identity/IP.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  consume(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs: number = Date.now(),
  ): RateLimitDecision {
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxHits) {
      const oldest = active[0] ?? nowMs;
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1, oldest + windowMs - nowMs),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, maxHits - active.length),
      retryAfterMs: 0,
    };
  }

  clear(): void {
    this.buckets.clear();
  }
}
