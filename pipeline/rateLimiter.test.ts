import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, parseLimitHeader, RateLimiter, type Limit } from './rateLimiter';

function setup(limits: Limit[]) {
  const clock = { t: 0 };
  const limiter = new RateLimiter(limits, () => clock.t, async (ms) => void (clock.t += ms));
  const take = async (n: number) => {
    for (let i = 0; i < n; i++) await limiter.acquire();
  };
  return { clock, limiter, take };
}

describe('parseLimitHeader', () => {
  it('reads count and seconds', () => {
    expect(parseLimitHeader('500:10,30000:600')).toEqual([
      { count: 500, perMs: 10_000 },
      { count: 30_000, perMs: 600_000 },
    ]);
  });

  it('drops malformed parts', () => {
    expect(parseLimitHeader('')).toEqual([]);
    expect(parseLimitHeader('x:1,0:10,20:1')).toEqual([{ count: 20, perMs: 1_000 }]);
  });
});

describe('RateLimiter', () => {
  it('allows 19 calls in a second then waits', async () => {
    const { clock, take } = setup(DEFAULT_LIMITS);
    await take(19);
    expect(clock.t).toBe(0);
    await take(1);
    expect(clock.t).toBe(1_000);
  });

  it('respects the 2-minute window', async () => {
    const { clock, take } = setup(DEFAULT_LIMITS);
    await take(95);
    expect(clock.t).toBeLessThan(10_000);
    await take(1);
    expect(clock.t).toBe(120_000);
  });

  it('pause delays next acquire', async () => {
    const { clock, limiter, take } = setup(DEFAULT_LIMITS);
    limiter.pause(5_000);
    limiter.pause(1_000);
    await take(1);
    expect(clock.t).toBe(5_000);
  });

  it('setLimits raises throughput', async () => {
    const { clock, limiter, take } = setup(DEFAULT_LIMITS);
    await take(19);
    limiter.setLimits([{ count: 500, perMs: 10_000 }]);
    await take(456);
    expect(clock.t).toBe(0);
    await take(1);
    expect(clock.t).toBe(10_000);
  });

  it('a limit of 1 still lets calls through', async () => {
    const { clock, take } = setup([{ count: 1, perMs: 1_000 }]);
    await take(3);
    expect(clock.t).toBe(2_000);
  });

  it('concurrent calls share the limit', async () => {
    const { clock, limiter } = setup([{ count: 2, perMs: 1_000 }]);
    await Promise.all([1, 2, 3].map(() => limiter.acquire()));
    expect(clock.t).toBe(2_000);
  });
});
