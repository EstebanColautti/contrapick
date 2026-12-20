import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useCountdown } from './useCountdown';

let now = 0;

beforeEach(() => {
  now = 1000;
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    for (let t = 0; t < ms; t += 250) {
      now += 250;
      vi.advanceTimersByTime(250);
    }
  });
}

function setup(totalMs = 30_000, strict = false) {
  const onSecond = vi.fn<(left: number) => void>();
  const onExpire = vi.fn<() => void>();
  const hook = renderHook(
    (p: { onSecond: (left: number) => void; onExpire: () => void }) => useCountdown(totalMs, p.onSecond, p.onExpire),
    { initialProps: { onSecond, onExpire }, ...(strict && { wrapper: StrictMode }) },
  );
  return { ...hook, onSecond, onExpire };
}

test('calls onSecond once per whole second', () => {
  const { onSecond, result } = setup();
  advance(3000);
  expect(onSecond.mock.calls).toEqual([[29], [28], [27]]);
  expect(result.current.leftMs).toBe(27_000);
});

test('expires once', () => {
  const { onSecond, onExpire, result } = setup(2000);
  advance(5000);
  expect(onExpire).toHaveBeenCalledTimes(1);
  expect(onSecond.mock.calls).toEqual([[1], [0]]);
  expect(result.current.leftMs).toBe(0);
});

test('uses elapsed time, not tick count', () => {
  const { onSecond, result } = setup();
  now += 20_000;
  advance(250);
  expect(result.current.leftMs).toBe(9750);
  expect(onSecond.mock.calls).toEqual([[10]]);
});

test('changing callback identity does not restart the clock', () => {
  const { rerender, onSecond, result } = setup();
  advance(5000);
  const next = vi.fn<(left: number) => void>();
  onSecond.mockClear();
  rerender({ onSecond: next, onExpire: vi.fn() });
  advance(1000);
  expect(result.current.leftMs).toBe(24_000);
  expect(next.mock.calls).toEqual([[24]]);
  expect(onSecond).not.toHaveBeenCalled();
});

test('stop freezes the clock and prevents expiry', () => {
  const { onSecond, onExpire, result } = setup(3000);
  advance(1000);
  act(() => result.current.stop());
  advance(5000);
  expect(result.current.leftMs).toBe(2000);
  expect(onSecond).toHaveBeenCalledTimes(1);
  expect(onExpire).not.toHaveBeenCalled();
});

test('StrictMode neither duplicates calls nor stops the clock', () => {
  const { onSecond, onExpire } = setup(2000, true);
  advance(3000);
  expect(onSecond.mock.calls).toEqual([[1], [0]]);
  expect(onExpire).toHaveBeenCalledTimes(1);
});

test('unmounting clears the interval', () => {
  const { unmount } = setup();
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
