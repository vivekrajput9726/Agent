import { sleep } from "./retry";

/** Simple per-key minimum-interval limiter (one process). Keeps us well under platform limits. */
export class RateLimiter {
  private last = new Map<string, number>();
  private chains = new Map<string, Promise<void>>();

  async wait(key: string, minIntervalMs: number): Promise<void> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(async () => {
      const elapsed = Date.now() - (this.last.get(key) ?? 0);
      if (elapsed < minIntervalMs) await sleep(minIntervalMs - elapsed);
      this.last.set(key, Date.now());
    });
    this.chains.set(key, next.catch(() => undefined));
    return next;
  }
}

export const rateLimiter = new RateLimiter();
