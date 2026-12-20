import { describe, expect, test } from 'vitest';
import champions from '../../pipeline/fixtures/champions.json';
import type { ChampAttrs } from '../shared/types';
import raw from './attributes.json';

const attributes = raw as Record<string, ChampAttrs>;
const ids = champions.map((c) => c.id);
const LEVELS = [
  'engage', 'peel', 'cc', 'frontline', 'waveclear', 'sustain',
  'antiHeal', 'shields', 'shieldBreak', 'trueDamage', 'poke', 'dive',
] as const;
const KEYS = ['ap', ...LEVELS, 'ranged', 'scaling', 'style'].sort();

const get = (id: string): ChampAttrs => {
  const a = attributes[id];
  if (!a) throw new Error(`sin atributos: ${id}`);
  return a;
};

test('every champion has attributes', () => {
  expect(ids.filter((id) => !(id in attributes))).toEqual([]);
});

test('no extra ids', () => {
  expect(Object.keys(attributes).filter((id) => !ids.includes(id))).toEqual([]);
});

test('values are in range', () => {
  for (const [id, a] of Object.entries(attributes)) {
    const { review, mobility = 1, ...rest } = a;
    expect(Object.keys(rest).sort(), id).toEqual(KEYS);
    expect(a.ap, id).toBeGreaterThanOrEqual(0);
    expect(a.ap, id).toBeLessThanOrEqual(1);
    for (const k of LEVELS) expect([0, 1, 2, 3], `${id}.${k}`).toContain(a[k]);
    expect([0, 1, 2, 3], `${id}.mobility`).toContain(mobility);
    expect(typeof a.ranged, id).toBe('boolean');
    expect(['early', 'mid', 'late'], id).toContain(a.scaling);
    expect(['burst', 'sustained', 'utility'], id).toContain(a.style);
    expect([undefined, true], id).toContain(review);
  }
});

describe('known facts', () => {
  test.each(['Jinx', 'KogMaw', 'Vayne', 'Twitch', 'Aphelios', 'Kayle'])('%s is a late ranged carry', (id) => {
    expect(get(id)).toMatchObject({ ranged: true, scaling: 'late', style: 'sustained' });
  });

  test.each<[string, Partial<ChampAttrs>]>([
    ['Zed', { ap: 0, ranged: false, style: 'burst' }],
    ['Malphite', { engage: 3, frontline: 3 }],
    ['Soraka', { sustain: 3, style: 'utility' }],
    ['Janna', { peel: 3, frontline: 0 }],
    ['Vayne', { trueDamage: 3 }],
    ['Xerath', { ap: 1, poke: 3 }],
    ['Blitzcrank', { shieldBreak: 2 }],
    ['Varus', { antiHeal: 2 }],
    ['Yuumi', { engage: 0, frontline: 0, cc: 0 }],
  ])('%s matches %o', (id, expected) => {
    expect(get(id)).toMatchObject(expected);
  });
});
