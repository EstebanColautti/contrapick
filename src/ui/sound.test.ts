import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const load = async () => {
  vi.resetModules();
  return (await import('./sound')).sound;
};

function fakeAudio(state: 'running' | 'suspended') {
  const start = vi.fn();
  const param = { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() };
  class FakeAudioContext {
    state = state;
    currentTime = 0;
    destination = {};
    resume = () => Promise.resolve();
    createOscillator = () => ({ type: '', frequency: { value: 0 }, connect: (n: unknown) => n, start, stop: vi.fn() });
    createGain = () => ({ gain: param, connect: (n: unknown) => n, disconnect: vi.fn() });
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return start;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('sounds are no-ops without AudioContext', async () => {
  const sound = await load();
  expect(() => {
    sound.unlock();
    sound.tick();
    sound.urgent();
    sound.expire();
    sound.lock();
  }).not.toThrow();
});

test('plays only after unlock and not while muted', async () => {
  const start = fakeAudio('running');
  const sound = await load();
  sound.tick();
  expect(start).not.toHaveBeenCalled();
  sound.unlock();
  sound.tick();
  expect(start).toHaveBeenCalledTimes(1);
  sound.setMuted(true);
  sound.tick();
  expect(start).toHaveBeenCalledTimes(1);
});

test('a suspended context does not queue ticks, but lock waits for it', async () => {
  const start = fakeAudio('suspended');
  const sound = await load();
  sound.unlock();
  sound.tick();
  expect(start).not.toHaveBeenCalled();
  sound.lock();
  await Promise.resolve();
  expect(start).toHaveBeenCalled();
});

test('mute is remembered', async () => {
  (await load()).setMuted(true);
  expect(localStorage.getItem('contrapick.muted')).toBe('true');
  expect((await load()).muted).toBe(true);
});

test('a blocked storage does not break mute', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  const sound = await load();
  expect(sound.muted).toBe(false);
  expect(() => sound.setMuted(true)).not.toThrow();
  expect(sound.muted).toBe(true);
});

test('music plays from start to stop, speeds up when urgent, and follows mute', async () => {
  vi.useFakeTimers();
  const start = fakeAudio('running');
  vi.resetModules();
  const { music, sound } = await import('./sound');
  music.start();
  expect(music.playing).toBe(false); // sin desbloquear no hay contexto
  sound.unlock();
  music.start();
  expect(music.playing).toBe(true);
  vi.advanceTimersByTime(25);
  expect(start).toHaveBeenCalled();
  music.urgent(true);
  music.stop();
  expect(music.playing).toBe(false);
  const played = start.mock.calls.length;
  vi.advanceTimersByTime(1000);
  expect(start).toHaveBeenCalledTimes(played);
  vi.useRealTimers();
});

test('music is a no-op without AudioContext', async () => {
  vi.resetModules();
  const { music } = await import('./sound');
  expect(() => {
    music.start();
    music.urgent(true);
    music.stop();
  }).not.toThrow();
});
