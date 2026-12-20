export interface Limit { count: number; perMs: number }

// Límites de la clave de desarrollo
export const DEFAULT_LIMITS: Limit[] = [{ count: 20, perMs: 1_000 }, { count: 100, perMs: 120_000 }];

const USABLE = 0.95;

export const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function parseLimitHeader(h: string): Limit[] {
  return h
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter(([count = 0, seconds = 0]) => count > 0 && seconds > 0)
    .map(([count, seconds]) => ({ count: count!, perMs: seconds! * 1_000 }));
}

export class RateLimiter {
  private limits: Limit[] = [];
  private calls: number[] = [];
  private pausedUntil = 0;

  constructor(
    limits: Limit[],
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = realSleep,
  ) {
    this.setLimits(limits);
  }

  async acquire(): Promise<void> {
    for (;;) {
      const now = this.now();
      let until = this.pausedUntil;
      for (const { count, perMs } of this.limits) {
        const oldest = this.calls[this.calls.length - count];
        if (oldest !== undefined) until = Math.max(until, oldest + perMs);
      }
      if (until <= now) {
        this.calls.push(now);
        if (this.calls.length > Math.max(...this.limits.map((l) => l.count))) this.calls.shift();
        return;
      }
      await this.sleep(until - now);
    }
  }

  setLimits(l: Limit[]): void {
    this.limits = l.map(({ count, perMs }) => ({ count: Math.max(1, Math.floor(count * USABLE)), perMs }));
  }

  pause(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }
}
