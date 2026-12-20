import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ROLES } from '../shared/types';
import { isEmptyPool, loadPool, loadUsePool, savePool, saveUsePool, type Pool } from './pool';

const KEY = 'contrapick.pool';
const EMPTY: Pool = { TOP: [], JUNGLE: [], MIDDLE: [], BOTTOM: [], UTILITY: [] };

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
});

test('round-trips through localStorage', () => {
  const pool: Pool = { ...EMPTY, TOP: ['1', '2'], UTILITY: ['2'] };
  savePool(pool);
  expect(localStorage.getItem(KEY)).not.toBeNull();
  expect(loadPool()).toEqual(pool);
});

test('corrupted storage returns empty pool', () => {
  expect(loadPool()).toEqual(EMPTY);
  const bad = ['{', 'null', '[]', '3', '"x"', '{}', { ...EMPTY, TOP: 'abc' }, { ...EMPTY, TOP: [1] }, { ...EMPTY, MIDDLE: undefined }];
  for (const value of bad) {
    localStorage.setItem(KEY, typeof value === 'string' ? value : JSON.stringify(value));
    expect(loadPool()).toEqual(EMPTY);
  }
});

test('duplicates and unknown keys are dropped on load', () => {
  localStorage.setItem(KEY, JSON.stringify({ ...EMPTY, TOP: ['1', '2', '1'], OTHER: ['3'] }));
  expect(loadPool()).toEqual({ ...EMPTY, TOP: ['1', '2'] });
});

test('"Usar mi pool" is off by default and round-trips', () => {
  expect(loadUsePool()).toBe(false);
  saveUsePool(true);
  expect(localStorage.getItem('contrapick.usePool')).toBe('true');
  expect(loadUsePool()).toBe(true);
  saveUsePool(false);
  expect(loadUsePool()).toBe(false);
  localStorage.setItem('contrapick.usePool', 'basura');
  expect(loadUsePool()).toBe(false);
});

test('blocked storage does not throw', () => {
  const blocked = () => { throw new Error('bloqueado'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  expect(loadPool()).toEqual(EMPTY);
  expect(loadUsePool()).toBe(false);
  expect(() => savePool(EMPTY)).not.toThrow();
  expect(() => saveUsePool(true)).not.toThrow();
});

test('a pool is empty only when every role is', () => {
  expect(isEmptyPool(EMPTY)).toBe(true);
  for (const role of ROLES) expect(isEmptyPool({ ...EMPTY, [role]: ['1'] })).toBe(false);
});
