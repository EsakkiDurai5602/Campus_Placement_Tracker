import { TooManyRequestsError } from './errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight sliding/fixed-window rate limiter per caller key (complementing API Gateway throttling).
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly nowFn: () => number = () => Date.now()
  ) {}

  consume(key: string): void {
    const now = this.nowFn();
    const existing = this.buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    if (existing.count >= this.maxRequests) {
      throw new TooManyRequestsError();
    }
    existing.count += 1;
  }
}
