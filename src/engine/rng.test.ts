import { expect, test } from 'vitest';
import { mulberry32 } from './rng';

test('same seed gives same sequence', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  expect(Array.from({ length: 20 }, a)).toEqual(Array.from({ length: 20 }, b));
});

test('values are in [0, 1)', () => {
  const r = mulberry32(7);
  for (let i = 0; i < 1000; i++) {
    const v = r();
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  }
});
