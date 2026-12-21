import { describe, expect, test } from 'vitest';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type RoleData } from '../shared/types';
import { MIN_GAMES } from './config';
import { eligibleCount, generateDraft, MIN_CANDIDATES } from './draft';
import { metConditions } from './conditions';
import { explainRanking } from './explain';
import { mulberry32 } from './rng';
import { gradePick, scoreDraft } from './score';

const byRole = <T>(f: (r: Role) => T): Record<Role, T> =>
  Object.fromEntries(ROLES.map((r) => [r, f(r)])) as Record<Role, T>;

// Campeones "1".."n". `eligible` dice en qué roles tienen partidas suficientes.
function makeMeta(n: number, eligible: (r: Role, i: number) => boolean = () => true): Meta {
  const ids = Array.from({ length: n }, (_, i) => String(i + 1));
  return {
    generated: '', patch: '', ddragon: '', off_role: -3, jungle: {}, games: 10_000,
    champions: Object.fromEntries(ids.map((c) => [c, { id: `Test${c}`, name: `Campeón ${c}` }])),
    pick: byRole(() => Object.fromEntries(ids.map((c, i) => [c, (i + 1) / n]))),
    games_in_role: byRole((r) =>
      Object.fromEntries(ids.flatMap((c, i) => (eligible(r, i) ? [[c, MIN_GAMES + 100]] : [])))),
    ban: Object.fromEntries(ids.map((c, i) => [c, i % 3 === 0 ? 0.3 : 0])),
  };
}

const slots = (d: Draft): ChampId[] =>
  [...Object.values(d.blue), ...Object.values(d.red)].filter((c): c is ChampId => c !== null);
const everyone = (d: Draft): ChampId[] => [...d.bans.blue, ...d.bans.red, ...slots(d)];

describe('eligibleCount', () => {
  test('counts champions with at least MIN_GAMES in the role', () => {
    const meta = makeMeta(30, (r, i) => r === 'TOP' && i < 12);
    meta.games_in_role.TOP['30'] = MIN_GAMES - 1;
    expect(eligibleCount(meta, 'TOP')).toBe(12);
    expect(eligibleCount(meta, 'JUNGLE')).toBe(0);
  });
});

describe('generateDraft', () => {
  const meta = makeMeta(60);

  test('same seed gives same draft', () => {
    expect(generateDraft(meta, mulberry32(7))).toEqual(generateDraft(meta, mulberry32(7)));
  });

  test('the player ban goes in the player team at the slot of their role, and nobody else uses it', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const d = generateDraft(meta, mulberry32(seed), 'MIDDLE', 'red', '5');
      expect(d.bans.red[ROLES.indexOf('MIDDLE')]).toBe('5');
      expect(d.bans.blue).toHaveLength(5);
      expect(d.bans.red).toHaveLength(5);
      expect(everyone(d).filter((c) => c === '5')).toHaveLength(1);
    }
    expect(generateDraft(meta, mulberry32(7))).not.toEqual(generateDraft(meta, mulberry32(8)));
  });

  test('no champion appears twice across picks and bans', () => {
    for (let seed = 0; seed < 50; seed++) {
      const all = everyone(generateDraft(meta, mulberry32(seed)));
      expect(all).toHaveLength(19);
      expect(new Set(all).size).toBe(19);
    }
  });

  test('exactly the player slot is null', () => {
    for (let seed = 0; seed < 20; seed++) {
      const d = generateDraft(meta, mulberry32(seed));
      const empty = ROLES.flatMap((r) => [d.blue[r], d.red[r]]).filter((c) => c === null);
      expect(empty).toHaveLength(1);
      expect(d[d.playerSide][d.playerRole]).toBeNull();
      expect(d.bans.blue).toHaveLength(5);
      expect(d.bans.red).toHaveLength(5);
    }
  });

  test('respects requested role and side', () => {
    for (const role of ROLES) {
      for (const side of ['blue', 'red'] as const) {
        const d = generateDraft(meta, mulberry32(3), role, side);
        expect([d.playerRole, d.playerSide]).toEqual([role, side]);
      }
    }
  });

  test('picks come from the role pick table', () => {
    const m = makeMeta(60);
    m.pick.TOP = { '1': 1, '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 1, '8': 1, '9': 1, '10': 0 };
    m.ban = {};
    for (let seed = 0; seed < 30; seed++) {
      const d = generateDraft(m, mulberry32(seed), 'MIDDLE');
      for (const team of [d.blue, d.red]) {
        expect(Object.keys(m.pick.TOP)).toContain(team.TOP);
        expect(team.TOP).not.toBe('10'); // peso 0: nunca
      }
    }
  });

  test('champions are never placed in a role they barely play', () => {
    const m = makeMeta(60);
    m.ban = {};
    m.pick.TOP['60'] = 0.2; // en los otros cuatro roles tiene 1
    for (let seed = 0; seed < 200; seed++) {
      const d = generateDraft(m, mulberry32(seed), 'MIDDLE');
      expect([d.blue.TOP, d.red.TOP]).not.toContain('60');
    }
  });

  test('popular champions are picked more often', () => {
    const m = makeMeta(60);
    m.ban = {};
    m.pick.TOP = Object.fromEntries(Object.keys(m.champions).map((c) => [c, c === '1' ? 59 : 1]));
    let hits = 0;
    for (let seed = 0; seed < 200; seed++) {
      const d = generateDraft(m, mulberry32(seed), 'MIDDLE', 'blue');
      if (d.blue.TOP === '1' || d.red.TOP === '1') hits++;
    }
    expect(hits).toBeGreaterThan(80); // sin pesos serían unos 7
  });

  test('regenerates when candidates are too few', () => {
    // Los 20 elegibles son los más jugados: un intento suelto suele dejar menos de 10
    const m = makeMeta(40, (_, i) => i < 20);
    m.pick = byRole(() => Object.fromEntries(Object.keys(m.champions).map((c, i) => [c, i < 20 ? 1 : 0.5])));
    for (let seed = 0; seed < 50; seed++) {
      const d = generateDraft(m, mulberry32(seed), 'MIDDLE');
      const taken = new Set(everyone(d));
      const left = Object.keys(m.games_in_role.MIDDLE).filter((c) => !taken.has(c));
      expect(left.length).toBeGreaterThanOrEqual(MIN_CANDIDATES);
    }
  });

  test('accepts a complete draft after 20 attempts when candidates stay too few', () => {
    const d = generateDraft(makeMeta(19), mulberry32(1), 'MIDDLE');
    expect(new Set(everyone(d)).size).toBe(19);
  });

  test('never returns a draft with a missing pick', () => {
    expect(() => generateDraft(makeMeta(12), mulberry32(1), 'MIDDLE')).toThrow(/campeones/i);
    const m = makeMeta(60);
    m.pick.TOP = { '1': 1 }; // los dos TOP necesitan campeones distintos
    expect(() => generateDraft(m, mulberry32(1), 'MIDDLE')).toThrow();
  });

  test('random role skips roles without eligible champions', () => {
    const m = makeMeta(60, (r) => r === 'UTILITY');
    for (let seed = 0; seed < 20; seed++) {
      expect(generateDraft(m, mulberry32(seed)).playerRole).toBe('UTILITY');
    }
  });

  test('throws when no role has eligible champions and none was requested', () => {
    expect(() => generateDraft(makeMeta(60, () => false), mulberry32(1))).toThrow(/rol/i);
  });

  test('roles and sides are spread when chosen at random', () => {
    const roles = new Set<Role>();
    const sides = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const d = generateDraft(meta, mulberry32(seed));
      roles.add(d.playerRole);
      sides.add(d.playerSide);
    }
    expect(roles.size).toBe(5);
    expect(sides.size).toBe(2);
  });
});

describe('integration', () => {
  test('a generated draft gets a ranking, nobody grades above the best and every top-5 candidate has an explanation', () => {
    const meta = makeMeta(80);
    for (let seed = 0; seed < 10; seed++) {
      const draft = generateDraft(meta, mulberry32(seed));
      const base = Object.fromEntries(
        Object.keys(meta.champions).map((c, i) => [c, (i % 2 ? 1 : -1) * (0.5 + (i % 7) * 0.4)]),
      );
      const data: RoleData = { role: draft.playerRole, base, lane: {}, vs: {}, syn: {} };
      const ranking = scoreDraft(draft, meta, data)!;
      expect(ranking).not.toBeNull();
      expect(gradePick(ranking, ranking.best.champ).grade).toBe(Math.max(...ranking.eligible.map((c) => c.grade)));
      for (const e of explainRanking(ranking.eligible.slice(0, 5), meta, metConditions(draft, meta))) {
        expect(e.pros.length > 0 || e.cons.length > 0 || e.plan !== null || e.note !== null).toBe(true);
      }
    }
  });
});
