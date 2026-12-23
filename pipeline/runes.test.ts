import { expect, test } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import type { WL } from './counts';
import { fetchRunes, gains, runePages } from './runes';

const rune = (id: number) => ({ id, name: `Runa ${id}`, icon: `${id}.png` });
const TREES = [
  { id: 8000, slots: [{ runes: [rune(1), rune(2), rune(3)] }, { runes: [rune(11), rune(12)] }] },
  { id: 8100, slots: [{ runes: [rune(4)] }, { runes: [rune(21), rune(22)] }] },
];
const SPELLS = { data: Object.fromEntries([4, 12, 14].map((key) => [`S${key}`, { key: String(key), name: `Hechizo ${key}`, image: { full: `${key}.png` } }])) };
const respond = (async (url: string) =>
  Response.json(url.endsWith('versions.json') ? ['16.24.1'] : url.endsWith('summoner.json') ? SPELLS : TREES)) as unknown as typeof fetch;

test('each rune carries its tree and row, and each spell its icon', async () => {
  const { runes, spells } = await fetchRunes(respond);
  expect(runes[1]).toEqual({ name: 'Runa 1', icon: '1.png', row: '8000-0' });
  expect(runes[22]!.row).toBe('8100-1');
  expect(spells[12]).toEqual({ name: 'Hechizo 12', img: '12.png' });
});

test('the most used page of each usual keystone, with the options of each of its rows', async () => {
  const page: Record<string, WL> = {
    'a|TOP|1-11-21': [500, 250], 'a|TOP|1-12-21': [200, 100], 'a|TOP|1-11-22': [20, 10], 'a|TOP|2-11-22': [220, 110], 'a|TOP|3-11-22': [60, 30],
    'a|TOP|1-99-21': [5000, 1], // runa que ya no existe
    'b|TOP|1-11-21': [49, 1], 'x|TOP|1-11-21': [900, 1],
  };
  const spell: Record<string, WL> = { 'a|TOP|4|12': [90, 45], 'a|TOP|4|14': [8, 4], 'a|TOP|4|99': [900, 1] };
  const out = runePages({ page, spell }, await fetchRunes(respond), (id) => id !== 'x');
  expect(out.TOP).toEqual({ a: {
    pages: [['1-11-21', 0.72, { 11: [0.72, 0], 12: [0.28, 0], 21: [0.97, 0] }], ['2-11-22', 0.22, { 11: [1, 0], 22: [1, 0] }]],
    spells: [['4-12', 0.92, 0]],
  } });
  expect(out.JUNGLE).toEqual({});
});

test('what an option wins is measured against the ones it competes with, and noise is removed', () => {
  const rng = mulberry32(3);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  // Cada opción se aparta 2 puntos de su grupo, y el grupo del 50 %: solo lo primero es ventaja.
  const make = (spread: number) => {
    const real = new Map<string, number>();
    const groups = new Map(Array.from({ length: 400 }, (_, i) => {
      const base = 0.5 + 0.03 * normal();
      return [`g${i}`, new Map([['x', 3000], ['y', 600]].map(([id, g]): [string, WL] => {
        const d = spread * normal();
        real.set(`g${i}|${id}`, d);
        return [id as string, [g as number, (g as number) * (base + d + normal() * Math.sqrt(0.25 / (g as number)))]];
      }))] as const;
    }));
    const est = gains(groups);
    const lead = (at: (k: string) => number) => [...groups.keys()].map((k) => at(`${k}|y`) - at(`${k}|x`));
    const told = lead((k) => est.get(k.split('|')[0]!)!.get(k.split('|')[1]!)! / 100);
    const truth = lead((k) => real.get(k)!);
    return { told, slope: told.reduce((s, x, i) => s + x * truth[i]!, 0) / told.reduce((s, x) => s + x * x, 0) };
  };
  expect(make(0.02).slope).toBeGreaterThan(0.85);
  expect(make(0.02).slope).toBeLessThan(1.15);
  expect(Math.max(...make(0).told.map(Math.abs))).toBeLessThan(0.02);
});
