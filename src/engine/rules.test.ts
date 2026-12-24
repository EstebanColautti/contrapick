import { describe, expect, test, vi } from 'vitest';
import type { ChampAttrs, ChampId } from '../shared/types';
import { NEUTRAL } from './config';
import { compositionRules, isCarry, type RuleId } from './rules';

// Se prueba la forma de cada regla; los pesos se ajustan por parche en config.ts.
vi.mock('./config', async (original) => ({
  ...await original<typeof import('./config')>(), RULE_WEIGHTS: {}, DAMAGE_SKEW: { phys: { from: 0.6, cost: 50 }, magic: { from: 0.6, cost: 25 } },
}));

const attrs = (a: Partial<ChampAttrs> = {}): ChampAttrs => ({ ...NEUTRAL, ...a });
const four = (a: Partial<ChampAttrs> = {}): [ChampId, ChampAttrs][] =>
  ['1', '2', '3', '4'].map((id) => [id, attrs(a)]);
const five = (a: Partial<ChampAttrs> = {}): ChampAttrs[] => Array.from({ length: 5 }, () => attrs(a));
const CARRY = { ranged: true, scaling: 'late', style: 'sustained' } as const;

function hit(
  rule: RuleId,
  allies: [ChampId, ChampAttrs][],
  cand: Partial<ChampAttrs>,
  enemies: ChampAttrs[] = five(),
) {
  return compositionRules(allies, ['99', attrs(cand)], enemies).find((h) => h.rule === rule);
}

test('a neutral candidate in a neutral game triggers nothing', () => {
  expect(compositionRules(four(), ['99', attrs()], five())).toEqual([]);
});

test('isCarry needs ranged, late and sustained', () => {
  expect(isCarry(attrs(CARRY))).toBe(true);
  expect(isCarry(attrs({ ...CARRY, ranged: false }))).toBe(false);
  expect(isCarry(attrs({ ...CARRY, scaling: 'mid' }))).toBe(false);
  expect(isCarry(attrs({ ...CARRY, style: 'burst' }))).toBe(false);
});

describe('true and hybrid damage', () => {
  test('true damage cannot be resisted, so it eases a one-sided team', () => {
    expect(hit('dmgBalance', four({ ap: 0 }), { ap: 0 })!.points).toBeCloseTo(-5, 9);
    // Un quinto del daño del candidato es verdadero: el equipo queda en 0,96 físico en vez de 1.
    expect(hit('dmgBalance', four({ ap: 0 }), { ap: 0, trueShare: 0.2 })!.points).toBeCloseTo(-3, 9);
  });

  test('a hybrid candidate is marked so the text can say why it helps', () => {
    expect(hit('dmgBalance', four({ ap: 0 }), { ap: 0.6 })).toMatchObject({ effect: 'fixes', hybrid: true });
    expect(hit('dmgBalance', four({ ap: 0 }), { ap: 1 })).toMatchObject({ effect: 'fixes', hybrid: false });
  });

  test('true damage share against a tank line is continuous', () => {
    const tanks = five({ frontline: 2 });
    expect(hit('enemyTanks', four(), { trueShare: 0.09 }, tanks)!.points).toBeCloseTo(0.4, 9);
    expect(hit('enemyTanks', four(), { trueShare: 0.5 }, tanks)!.points).toBeCloseTo(0.6, 9);
    expect(hit('enemyTanks', four(), {}, tanks)).toBeUndefined();
    expect(hit('enemyTanks', four(), { percentHp: 0.5 }, tanks)).toMatchObject({ points: expect.closeTo(0.3, 9), via: 'percent' });
    expect(hit('enemyTanks', four(), { trueShare: 0.09, percentHp: 0.1 }, tanks)).toMatchObject({ via: 'true' });
  });
});

describe('dmgBalance', () => {
  test('all-AD team penalizes AD candidate and rewards AP', () => {
    const fix = hit('dmgBalance', four({ ap: 0 }), { ap: 1 });
    expect(fix).toMatchObject({ effect: 'fixes', dmg: 'AD' });
    expect(fix!.points).toBeCloseTo(5, 9);
    const lack = hit('dmgBalance', four({ ap: 0 }), { ap: 0 });
    expect(lack).toMatchObject({ effect: 'lacks', dmg: 'AD' });
    expect(lack!.points).toBeCloseTo(-5, 9);
  });

  test('all-AP team mirrors it at its own, lower cost', () => {
    expect(hit('dmgBalance', four({ ap: 1 }), { ap: 0 })).toMatchObject({ effect: 'fixes', dmg: 'AP', points: expect.closeTo(2.5, 9) });
    expect(hit('dmgBalance', four({ ap: 1 }), { ap: 1 })).toMatchObject({ effect: 'lacks', dmg: 'AP', points: expect.closeTo(-2.5, 9) });
  });

  test('a mixed team is not affected', () => {
    expect(hit('dmgBalance', four(), { ap: 1 })).toBeUndefined();
  });
});

test('frontline missing', () => {
  expect(hit('frontline', four({ frontline: 0 }), { frontline: 3 })).toEqual({ rule: 'frontline', points: 1, effect: 'fixes' });
  expect(hit('frontline', four({ frontline: 0 }), { frontline: 0 })).toEqual({ rule: 'frontline', points: -0.5, effect: 'lacks' });
  expect(hit('frontline', four({ frontline: 1 }), { frontline: 0 })).toBeUndefined();
});

test('no engage', () => {
  expect(hit('engage', four({ engage: 0 }), { engage: 3 })).toEqual({ rule: 'engage', points: 1, effect: 'fixes' });
  expect(hit('engage', four({ engage: 0 }), { engage: 0 })).toEqual({ rule: 'engage', points: -0.5, effect: 'lacks' });
  expect(hit('engage', four({ engage: 1 }), { engage: 0 })).toBeUndefined();
});

describe('peel', () => {
  const withCarry = (): [ChampId, ChampAttrs][] => {
    const allies = four({ peel: 0 });
    allies[3] = ['4', attrs({ ...CARRY, peel: 0 })];
    return allies;
  };

  test('peel only with late ranged carry', () => {
    const fix = hit('peel', withCarry(), { peel: 3 });
    expect(fix).toMatchObject({ effect: 'fixes', ref: '4' });
    expect(fix!.points).toBeCloseTo(0.8, 9);
    const lack = hit('peel', withCarry(), { peel: 0 });
    expect(lack).toMatchObject({ effect: 'lacks', ref: '4' });
    expect(lack!.points).toBeCloseTo(-0.4, 9);
    expect(hit('peel', four({ peel: 0 }), { peel: 3 })).toBeUndefined();
    expect(hit('peel', four({ peel: 0 }), { peel: 0 })).toBeUndefined();
  });

  test('candidate as the only carry with low peel gets negative peel and ref = candidate', () => {
    const h = hit('peel', four({ peel: 0 }), { ...CARRY, peel: 0 });
    expect(h).toMatchObject({ effect: 'lacks', ref: '99' });
    expect(h!.points).toBeCloseTo(-1.2, 9);
  });

  test('ref is the first allied carry even if the candidate is one too', () => {
    const allies = withCarry();
    allies[1] = ['2', attrs({ ...CARRY, peel: 0 })];
    expect(hit('peel', allies, { ...CARRY, peel: 0 })!.ref).toBe('2');
  });
});

describe('enemyDmg', () => {
  test('enemyDmg only when enemy is mono-damage', () => {
    expect(hit('enemyDmg', four(), { frontline: 3 }, five({ ap: 0.3 }))).toEqual({ rule: 'enemyDmg', points: 0.4, effect: 'counters', dmg: 'AD' });
    expect(hit('enemyDmg', four(), { frontline: 0 }, five({ ap: 0.7 }))).toEqual({ rule: 'enemyDmg', points: -0.2, effect: 'counters', dmg: 'AP' });
    expect(hit('enemyDmg', four(), { frontline: 3 }, five({ ap: 0.31 }))).toBeUndefined();
    expect(hit('enemyDmg', four(), { frontline: 3 }, five({ ap: 0.69 }))).toBeUndefined();
    expect(hit('enemyDmg', four(), { frontline: 1 }, five({ ap: 0 }))).toBeUndefined();
  });

  // 0.1 + 0.2 + … puede dar 0.30000000000000004 según el orden.
  test('the threshold does not depend on the order of the enemies', () => {
    const apSets = [[0.1, 0.1, 0.1, 0.2, 1], [1, 0.2, 0.1, 0.1, 0.1], [0.9, 0.1, 0.2, 0.2, 0.1], [0.9, 0.8, 0.9, 0.8, 0.1], [0.1, 0.8, 0.8, 0.9, 0.9]];
    for (const aps of apSets) {
      expect(hit('enemyDmg', four(), { frontline: 2 }, aps.map((ap) => attrs({ ap }))), aps.join()).toBeDefined();
    }
  });
});

// Reparte `total` entre los 5 enemigos, en niveles de 0 a 3.
const spread = (key: 'frontline' | 'dive' | 'poke', total: number): ChampAttrs[] =>
  Array.from({ length: 5 }, (_, i) =>
    attrs({ frontline: 0, [key]: Math.floor(total / 5) + (i < total % 5 ? 1 : 0) }));

describe('each enemy threat rule fires at its threshold and not below', () => {
  test.each([
    ['enemyTanks', 'frontline', 7, { trueDamage: 3 }, 0.6],
    ['enemyDive', 'dive', 9, { peel: 3 }, 0.4],
    ['enemyDive', 'dive', 9, { peel: 0 }, -0.2],
    ['enemyPoke', 'poke', 6, { engage: 3, dive: 0 }, 0.4],
    ['enemyPoke', 'poke', 6, { engage: 0, dive: 2 }, 0.2],
    ['enemyPoke', 'poke', 6, { engage: 0, dive: 0, poke: 1, sustain: 1 }, -0.2],
  ] as const)('%s (%s >= %i) with %o', (rule, key, min, cand, points) => {
    const h = hit(rule, four(), cand, spread(key, min));
    expect(h).toMatchObject({ rule, effect: 'counters' });
    expect(h!.points).toBeCloseTo(points, 9);
    expect(hit(rule, four(), cand, spread(key, min - 1))).toBeUndefined();
  });

  test('a candidate without the answer gets no hit', () => {
    expect(hit('enemyDive', four(), { peel: 1 }, spread('dive', 9))).toBeUndefined();
  });

  test('poke does not hurt whoever pokes back or heals', () => {
    for (const answer of [{ poke: 2 }, { sustain: 2 }] as const) {
      expect(hit('enemyPoke', four(), { engage: 0, dive: 0, poke: 0, sustain: 0, ...answer }, spread('poke', 6))).toBeUndefined();
    }
  });

  test('healing and shields ask for an answer from one champion that lives off them, or two that have plenty', () => {
    const foes = (key: 'healing' | 'shielding' | 'attackHealing', ...levels: number[]) => [...levels, 0, 0, 0, 0].slice(0, 5).map((l) => attrs({ [key]: l }));
    expect(hit('enemyHeal', four(), { cutsHeal: 1 }, foes('healing', 3))!.points).toBeCloseTo(1, 9);
    expect(hit('enemyHeal', four(), { cutsHeal: 0.4 }, foes('healing', 2, 2))!.points).toBeCloseTo(0.4, 9);
    expect(hit('enemyHeal', four(), { cutsHeal: 1 }, foes('healing', 3, 3, 3))!.points).toBeCloseTo(1.5, 9); // con tope
    expect(hit('enemyHeal', four(), { cutsHeal: 1 }, foes('healing', 2, 1, 1, 1, 1))).toBeUndefined();
    expect(hit('enemyHeal', four(), {}, foes('healing', 3, 3))).toBeUndefined();
    expect(hit('enemyShields', four(), { cutsShields: 1 }, foes('shielding', 3))!.points).toBeCloseTo(1, 9);
  });

  test('Thornmail counts only on a tank and against those who heal by attacking', () => {
    const drain = [attrs({ healing: 3, attackHealing: 3 })];
    expect(hit('enemyHeal', four(), { thorns: 1, frontline: 3 }, drain)!.points).toBeCloseTo(1, 9);
    expect(hit('enemyHeal', four(), { thorns: 1, frontline: 1 }, drain)).toBeUndefined();
    expect(hit('enemyHeal', four(), { thorns: 1, frontline: 3 }, [attrs({ healing: 3, attackHealing: 0 })])).toBeUndefined();
  });
});

test('empty teams do not break the rules', () => {
  const hits = compositionRules([], ['99', attrs({ ap: 1, frontline: 3 })], []);
  expect(hits.every((h) => Number.isFinite(h.points))).toBe(true);
  expect(hits.some((h) => h.effect === 'counters')).toBe(false);
});
