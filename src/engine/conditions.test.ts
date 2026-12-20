import { describe, expect, test } from 'vitest';
import rawAttributes from '../data/attributes.json';
import { ROLES, type ChampAttrs, type ChampId, type Draft, type Meta, type Team } from '../shared/types';
import { CONDITIONS, isAbsence, metConditions, specificity, type Condition } from './conditions';
import { NEUTRAL } from './config';

// Atributos propios de la prueba, para no depender de los valores del archivo.
const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const ENEMIES = ['e1', 'e2', 'e3', 'e4', 'e5'];
const ALLIES = ['a1', 'a2', 'a3', 'a4'];
const meta = {
  champions: Object.fromEntries([...ENEMIES, ...ALLIES].map((c) => [c, { id: `test-${c}`, name: c }])),
} as unknown as Meta;

// El jugador es JUNGLE: su rival es e2. Quien no se indica es neutral.
const draft: Draft = {
  playerSide: 'blue', playerRole: 'JUNGLE', bans: { blue: [], red: [] },
  blue: { TOP: 'a1', JUNGLE: null, MIDDLE: 'a2', BOTTOM: 'a3', UTILITY: 'a4' },
  red: Object.fromEntries(ROLES.map((r, i) => [r, ENEMIES[i]!])) as Team,
};
function met(changes: Record<ChampId, Partial<ChampAttrs>>, d = draft) {
  const ids = Object.keys(meta.champions);
  for (const c of ids) attributes[`test-${c}`] = { ...NEUTRAL, ...changes[c] };
  try {
    return metConditions(d, meta);
  } finally {
    for (const c of ids) delete attributes[`test-${c}`];
  }
}
const some = (ids: string[], a: Partial<ChampAttrs>) => Object.fromEntries(ids.map((c) => [c, a]));

describe('lane', () => {
  test.each<[Condition, Partial<ChampAttrs>, Partial<ChampAttrs>]>([
    ['laneMelee', { ranged: false }, { ranged: true }],
    ['laneRanged', { ranged: true }, { ranged: false }],
    ['laneNoEscape', { mobility: 0 }, { mobility: 1 }],
    ['laneMobile', { mobility: 2 }, { mobility: 1 }],
    ['laneBurst', { style: 'burst' }, { style: 'utility' }],
    ['lanePoke', { poke: 2 }, { poke: 1 }],
    ['laneTank', { frontline: 3 }, { frontline: 2 }],
    ['laneSustain', { sustain: 2 }, { sustain: 1 }],
    ['laneEngage', { engage: 2 }, { engage: 1 }],
    ['laneCC', { cc: 2 }, { cc: 1 }],
    ['laneEarly', { scaling: 'early' }, { scaling: 'mid' }],
    ['laneLate', { scaling: 'late' }, { scaling: 'mid' }],
  ])('%s looks only at the opponent in the same role', (condition, yes, no) => {
    expect(met({ ...some(ENEMIES, no), e2: yes })[condition]).toEqual(['e2']);
    expect(met({ ...some(ENEMIES, yes), e2: no })[condition]).toBeNull();
  });
});

describe('teams', () => {
  test.each<[Condition, number, Partial<ChampAttrs>, Partial<ChampAttrs>]>([
    ['enemyNoEscape', 2, { mobility: 0 }, { mobility: 1 }],
    ['enemyMobile', 3, { mobility: 2 }, { mobility: 1 }],
    ['enemyMelee', 3, { ranged: false }, { ranged: true }],
    ['enemyRanged', 3, { ranged: true }, { ranged: false }],
    ['enemyTanks', 2, { frontline: 2 }, { frontline: 1 }],
    ['enemySquishy', 3, { frontline: 0 }, { frontline: 1 }],
    ['enemyCC', 3, { cc: 2 }, { cc: 1 }],
    ['enemyEngage', 2, { engage: 2 }, { engage: 1 }],
    ['enemyDive', 2, { dive: 2 }, { dive: 1 }],
    ['enemyBurst', 2, { style: 'burst' }, { style: 'sustained' }],
    ['enemyPoke', 2, { poke: 2 }, { poke: 1 }],
    ['enemyHeal', 2, { sustain: 2 }, { sustain: 1 }],
    ['enemyShields', 1, { shields: 2 }, { shields: 1 }],
    ['enemyPeel', 2, { peel: 2 }, { peel: 1 }],
    ['enemyAD', 4, { ap: 0.49 }, { ap: 0.5 }],
    ['enemyAP', 4, { ap: 0.5 }, { ap: 0.49 }],
    ['enemyLate', 3, { scaling: 'late' }, { scaling: 'mid' }],
    ['allyEngage', 1, { engage: 2 }, { engage: 1 }],
    ['allyCC', 2, { cc: 2 }, { cc: 1 }],
    ['allyPeel', 1, { peel: 2 }, { peel: 1 }],
    ['allyCarry', 1, { ranged: true, scaling: 'late', style: 'sustained' }, { ranged: true, scaling: 'late', style: 'burst' }],
    ['allyShields', 1, { shields: 2 }, { shields: 1 }],
    ['allyDive', 1, { dive: 2 }, { dive: 1 }],
    ['allyPoke', 2, { poke: 2 }, { poke: 1 }],
    ['allyBurst', 2, { style: 'burst' }, { style: 'sustained' }],
    ['allyTank', 1, { frontline: 2 }, { frontline: 1 }],
    ['allyAD', 4, { ap: 0.49 }, { ap: 0.5 }],
    ['allyAP', 4, { ap: 0.5 }, { ap: 0.49 }],
  ])('%s needs %i', (condition, min, yes, no) => {
    const team = condition.startsWith('ally') ? ALLIES : ENEMIES;
    const other = condition.startsWith('ally') ? ENEMIES : ALLIES;
    const who = team.slice(-min);
    expect(met({ ...some(other, yes), ...some(team, no), ...some(who, yes) })[condition]).toEqual(who);
    expect(met({ ...some(other, yes), ...some(team, no), ...some(who.slice(1), yes) })[condition]).toBeNull();
  });

  test.each<[Condition, Partial<ChampAttrs>]>([
    ['allyNoTank', { frontline: 2 }],
    ['allyNoEngage', { engage: 2 }],
    ['allyNoPeel', { peel: 2 }],
  ])('%s is met with an empty list', (condition, has) => {
    expect(met({})[condition]).toEqual([]);
    expect(met({ a3: has })[condition]).toBeNull();
    expect(isAbsence(condition)).toBe(true);
  });

  test('works from the red side', () => {
    const red: Draft = { ...draft, playerSide: 'red', blue: { ...draft.red }, red: { ...draft.blue } };
    const out = met({ e2: { mobility: 0 }, a1: { engage: 3 } }, red);
    expect(out.laneNoEscape).toEqual(['e2']);
    expect(out.allyEngage).toEqual(['a1']);
  });
});

test('every condition is listed once, and specificity goes lane, named, absence', () => {
  expect(CONDITIONS).toHaveLength(43);
  expect(new Set(CONDITIONS).size).toBe(43);
  expect(Object.keys(met({})).sort()).toEqual([...CONDITIONS].sort());
  expect((['laneCC', 'enemyTanks', 'allyCarry', 'allyNoPeel'] as const).map(specificity)).toEqual([0, 1, 1, 2]);
});

test('a champion without mobility data counts as 1', () => {
  const out = met(some(ENEMIES, { mobility: undefined }));
  expect([out.laneNoEscape, out.laneMobile, out.enemyNoEscape, out.enemyMobile]).toEqual([null, null, null, null]);
});
