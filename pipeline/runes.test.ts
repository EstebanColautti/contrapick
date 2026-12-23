import { expect, test } from 'vitest';
import type { WL } from './counts';
import { fetchRunes, runePages } from './runes';

const rune = (id: number) => ({ id, name: `Runa ${id}`, icon: `${id}.png` });
const TREES = [
  { id: 8000, slots: [{ runes: [rune(1), rune(2), rune(3)] }, { runes: [rune(11), rune(12)] }] },
  { id: 8100, slots: [{ runes: [rune(4)] }, { runes: [rune(21), rune(22)] }] },
];
const respond = (async (url: string) => Response.json(url.endsWith('versions.json') ? ['16.24.1'] : TREES)) as unknown as typeof fetch;

test('each rune carries its tree and row', async () => {
  const runes = await fetchRunes(respond);
  expect(runes[1]).toEqual({ name: 'Runa 1', icon: '1.png', row: '8000-0' });
  expect(runes[22]!.row).toBe('8100-1');
});

test('the most used page of each usual keystone and how often each rune is used', async () => {
  const page: Record<string, WL> = {
    'a|TOP|1-11-21': [50, 25], 'a|TOP|1-12-21': [20, 10], 'a|TOP|2-11-22': [22, 11], 'a|TOP|3-11-22': [8, 4],
    'a|TOP|1-99-21': [500, 1], // runa que ya no existe
    'b|TOP|1-11-21': [49, 1], 'x|TOP|1-11-21': [900, 1],
  };
  const out = runePages({ page }, await fetchRunes(respond), (id) => id !== 'x');
  expect(out.TOP).toEqual({ a: { pages: [['1-11-21', 0.7], ['2-11-22', 0.22]], used: { 11: 0.8, 12: 0.2, 21: 0.7, 22: 0.3 } } });
  expect(out.JUNGLE).toEqual({});
});
