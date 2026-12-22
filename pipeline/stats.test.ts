import { describe, expect, it } from 'vitest';
import { MIN_GAMES } from '../src/engine/config';
import { ROLES, type ChampInfo, type ItemCat, type Role } from '../src/shared/types';
import { emptyCounts, type Counts, type WL } from './counts';
import { mulberry32 } from '../src/engine/rng';
import { buildPublished, estimateK, K_RANGE, rareDelta, shrink } from './stats';

const champs: Record<string, ChampInfo> = {
  '1': { id: 'A', name: 'A' },
  '2': { id: 'B', name: 'B' },
  '3': { id: 'C', name: 'C' },
};
const build = (c: Counts) => buildPublished(c, champs, '16.24.1', '2026-12-19T00:00:00Z');

// 1 = a, 2 = b (rival de línea), 3 = c (aliado). Todos con 1000 partidas en su rol.
function base(): Counts {
  const c = emptyCounts();
  c.games = 5000;
  c.patch = '16.24';
  c.champ['1|MIDDLE'] = [1000, 600];
  c.champ['2|MIDDLE'] = [1000, 400];
  c.champ['3|JUNGLE'] = [1000, 500];
  return c;
}

describe('formulas', () => {
  it('shrink', () => {
    expect(shrink(15, 150) * 10).toBeCloseTo(0.9, 1);
    expect(shrink(1500, 150) * 10).toBeCloseTo(9.1, 1);
  });

  it('estimateK recovers the effect spread', () => {
    const pairs = [];
    for (let i = 0; i < 10; i++) pairs.push({ g: 1_000_000, d: i % 2 ? 0.02 : -0.02, noise: 0.25 });
    expect(Math.abs(estimateK(pairs) - 625) / 625).toBeLessThan(0.05);
  });

  it('estimateK takes the variance of the measure', () => {
    const pairs = Array.from({ length: 10 }, (_, i) => ({ g: 1_000_000, d: i % 2 ? 0.2 : -0.2, noise: 100 }));
    expect(Math.abs(estimateK(pairs, 100) - 2500) / 2500).toBeLessThan(0.01);
    expect(estimateK([{ g: 40, d: 8, noise: 16 }], 0)).toBe(K_RANGE[0]); // sin varianza no hay nada que suavizar
  });

  it('estimateK clamps', () => {
    expect(estimateK([{ g: 100, d: 0, noise: 0.25 }, { g: 50, d: 0, noise: 0.25 }])).toBe(20000);
    expect(estimateK([])).toBe(20000);
  });
});

describe('rareDelta', () => {
  // 10 000 partidas: la rareza se apaga en 20.
  it('measures how much rarely played picks lose', () => {
    const champ: WL[] = Array.from({ length: 2000 }, () => [10, 4.5]); // rareza 0.5, 5 puntos menos
    expect(rareDelta(champ, 10_000)).toBeCloseTo(-0.094, 3); // sin el prior serían -0.1: el doble de rareza, el doble de desventaja
  });

  it('ignores common picks and falls back to 3 points', () => {
    expect(rareDelta([[5000, 4000], [20, 20]], 10_000)).toBeCloseTo(-0.03, 10);
    expect(rareDelta([], 0)).toBeCloseTo(-0.03, 10);
  });
});

describe('buildPublished', () => {
  it('publishes K in meta', () => {
    const { meta, report } = build(base());
    expect(meta.K).toEqual(report.K);
  });

  it('a rarely played champion starts from the off-role winrate, a common one from 50 %', () => {
    const c = base();
    c.champ['3|TOP'] = [1, 1];
    const { meta, roles } = build(c);
    expect(meta.off_role).toBeLessThan(-2);
    expect(roles.TOP.base['3']).toBeLessThan(-1.5);
    expect(roles.JUNGLE.base['3']).toBe(0);
  });

  it('lane delta is zero when pair matches expectation', () => {
    const c = base();
    c.lane['1|MIDDLE|2'] = [1000, 700]; // 60 % - 40 % + 50 %
    const { roles, report } = build(c);
    expect(roles.MIDDLE.lane['1']?.['2']).toBeUndefined();
    expect(report.entries.lane).toBe(0);
  });

  it('syn uses additive expectation', () => {
    const c = base();
    c.syn['1|MIDDLE|3|JUNGLE'] = [1000, 600]; // 60 % + 50 % - 50 %
    const { roles, report } = build(c);
    expect(roles.MIDDLE.syn['1']?.JUNGLE?.['3']).toBeUndefined();
    expect(report.entries.syn).toBe(0);
  });

  it('pairs under PAIR_MIN_GAMES and low-sample candidates get no pair entries', () => {
    const c = base();
    c.champ['1|TOP'] = [MIN_GAMES - 1, 150];
    c.lane['1|MIDDLE|2'] = [19, 19];
    c.lane['1|TOP|2'] = [100, 100];
    c.vs['1|TOP|2'] = [100, 100];
    c.syn['1|TOP|3|JUNGLE'] = [100, 100];
    const { roles, report } = build(c);
    expect(roles.MIDDLE.lane['1']).toBeUndefined();
    expect(roles.TOP.lane['1']).toBeUndefined();
    expect(roles.TOP.vs['1']).toBeUndefined();
    expect(roles.TOP.syn['1']).toBeUndefined();
    expect(roles.TOP.base['1']).toBeDefined();
    expect(report.entries).toEqual({ lane: 0, vs: 0, syn: 0 });
  });

  it('unknown champion ids are dropped', () => {
    const c = base();
    c.champ['999|MIDDLE'] = [1000, 900];
    c.lane['1|MIDDLE|999'] = [500, 500];
    c.lane['999|MIDDLE|1'] = [500, 0];
    c.ban['999'] = 10;
    const { meta, roles } = build(c);
    expect(roles.MIDDLE.base['999']).toBeUndefined();
    expect(roles.MIDDLE.lane['999']).toBeUndefined();
    expect(roles.MIDDLE.lane['1']?.['999']).toBeUndefined();
    expect(meta.pick.MIDDLE['999']).toBeUndefined();
    expect(meta.ban['999']).toBeUndefined();
  });

  it('values are rounded to two decimals', () => {
    const c = base();
    c.lane['1|MIDDLE|2'] = [700, 300];
    c.lane['2|MIDDLE|1'] = [650, 350];
    const { roles } = build(c);
    for (const v of Object.values(roles.MIDDLE.base)) expect(Math.round(v * 100) / 100).toBe(v);
    for (const row of Object.values(roles.MIDDLE.lane))
      for (const v of Object.values(row)) expect(Math.round(v * 100) / 100).toBe(v);
  });

  it('computes base, lane, vs and syn values by hand', () => {
    const c = base();
    c.lane['1|MIDDLE|2'] = [100, 80];
    c.vs['1|MIDDLE|2'] = [100, 80];
    c.syn['1|MIDDLE|3|JUNGLE'] = [100, 80];
    c.champ['2|TOP'] = [1000, 500]; // b también juega TOP: 45 % entre los dos roles
    const { roles, report, meta } = build(c);
    // Con una entrada por tabla, τ² = d² - ruido/g; K = 0.25/τ², con mínimo 100.
    // lane: d = 0.8 - 0.7 = 0.1, ruido 0.25·(1 - 0.1 - 0.1) = 0.2, τ² = 0.008, K = 100 (31.25)
    expect(report.K.lane).toBe(100);
    expect(roles.MIDDLE.lane['1']?.['2']).toBe(5); // 10 · 100/200
    expect(roles.MIDDLE.vs['1']?.['2']).toBe(7.5); // d = 0.8 - 0.65 = 0.15
    expect(roles.MIDDLE.syn['1']?.JUNGLE?.['3']).toBe(10); // d = 0.8 - 0.6 = 0.2
    // base: d = 0.1, -0.1, 0, 0; τ² = (20 - 1)/4000 = 0.00475; K = 100 (52.6); 10 · 1000/1100
    expect(roles.MIDDLE.base['1']).toBe(9.09);
    expect(report.synByRolePair['MIDDLE|JUNGLE']).toBe(1);
    expect(meta.pick.MIDDLE['1']).toBeCloseTo(0.2, 10);
    expect(meta.games_in_role.MIDDLE['1']).toBe(1000);
  });

  // Partidas simuladas: los winrates individuales salen de las mismas partidas que los pares.
  function simulate(laneSpread: number): number {
    const rng = mulberry32(1);
    const n = 40;
    const perPair = 60;
    const many = Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i), { id: `C${i}`, name: `C${i}` }]));
    const c = emptyCounts();
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const p = 0.5 + (rng() < 0.5 ? -laneSpread : laneSpread);
        let w = 0;
        for (let i = 0; i < perPair; i++) if (rng() < p) w++;
        c.games += perPair;
        for (const [x, y, wins] of [[a, b, w], [b, a, perPair - w]] as const) {
          c.lane[`${x}|MIDDLE|${y}`] = [perPair, wins];
          const t = (c.champ[`${x}|MIDDLE`] ??= [0, 0]);
          t[0] += perPair;
          t[1] += wins;
        }
      }
    }
    return buildPublished(c, many, '', '').report.K.lane;
  }

  it('finds the real matchup spread although winrates come from the same games', () => {
    const K = simulate(0.04); // 0.25 / 0.04² = 156
    expect(K).toBeGreaterThan(110);
    expect(K).toBeLessThan(220);
  });

  it('does not invent matchups when there is only noise', () => {
    expect(simulate(0)).toBeGreaterThan(1000);
    expect(K_RANGE[1]).toBe(20_000);
  });

  it('publishes jungle averages only with enough games', () => {
    const c = base();
    c.jungle['3'] = [200, 12_000, 300, 200, 100, 600, 2000];
    c.jungle['1'] = [99, 1, 1, 1, 1, 1, 1];
    expect(build(c).meta.jungle).toEqual({
      '3': { clear: 60, ganks: 1.5, duels: 1, presence: 0.5, objectives: 3, invade: 10 },
    });
  });

  it('publishes phase curves against the champion own winrate, only with games in every phase', () => {
    const c = base();
    c.champ['3|TOP'] = [1500, 750];
    Object.assign(c.phase, { '3|TOP|0': [600, 360], '3|TOP|1': [600, 300], '3|TOP|2': [300, 90] });
    c.champ['1|TOP'] = [500, 250];
    Object.assign(c.phase, { '1|TOP|0': [250, 125], '1|TOP|1': [200, 100], '1|TOP|2': [50, 25] });
    // +10 y -20 puntos, suavizados por 600/(600+500) y 300/(300+500).
    expect(build(c).meta.phases).toEqual({ '3|TOP': [5.45, 0, -7.5] });
  });

  it('publishes the measured damage split only with enough games', () => {
    const c = base();
    const perf = (g: number, phys: number, magic: number, tru: number) => [g, 0, 0, 0, 0, 0, 0, 0, phys, magic, tru, 0];
    c.perf['3|JUNGLE'] = perf(40, 600, 300, 100);
    c.perf['1|MIDDLE'] = perf(19, 1, 1, 1);
    expect(build(c).meta.damage).toEqual({ '3|JUNGLE': [0.6, 0.3, 0.1, 40] });
  });

  it('measures healing, shields and the items each champion really builds', () => {
    const c = base();
    // [partidas, victorias, totalHeal, healsOnTeammates, shieldsOnTeammates, ...]
    const perf = (g: number, heal: number, shield: number) => [g, 0, heal * g, 0, shield * g, 0, 0, 0, 1, 1, 0, 0];
    c.perf['1|MIDDLE'] = perf(100, 900, 0); // el que más cura
    c.perf['2|MIDDLE'] = perf(100, 10, 500); // el que más escuda
    c.perf['3|JUNGLE'] = perf(100, 100, 50);
    c.perf['2|JUNGLE'] = perf(5, 1, 1); // poca muestra: fuera
    c.champ['3|JUNGLE'] = [200, 100]; // la mitad de sus partidas tienen estadísticas
    c.item['3|JUNGLE|3075'] = [30, 15]; // cortacuras
    c.vs['3|JUNGLE|1'] = [80, 40]; // 40 con estadísticas contra quien cura mucho
    c.answer['3|JUNGLE|3075|1'] = [20, 10];
    const cats = { '3075': ['antiHeal'] as ItemCat[] };
    const kit = buildPublished(c, champs, '', '', cats).meta.kit!;
    expect(Object.keys(kit).sort()).toEqual(['1|MIDDLE', '2|MIDDLE', '3|JUNGLE']);
    expect(kit['1|MIDDLE']!.sustain).toBe(1);
    expect(kit['2|MIDDLE']!.shields).toBe(1);
    expect(kit['3|JUNGLE']).toMatchObject({ games: 100, sustain: 0.5, build: { antiHeal: 0.3, shieldBreak: 0, percentHp: 0 }, vsHeal: 0.5 });
    expect(build(c).meta.kit!['3|JUNGLE']!.build).toEqual({}); // sin categorías, sin tasas
  });

  it('publishes how often each champion builds the items worth recommending', () => {
    const c = base();
    const perf = (g: number) => [g, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0];
    c.perf['1|MIDDLE'] = perf(300);
    c.perf['3|JUNGLE'] = perf(100);
    c.item['1|MIDDLE|3165'] = [100, 50];
    c.item['1|MIDDLE|3135'] = [29, 14]; // menos del 10 %
    c.item['1|MIDDLE|9999'] = [200, 100]; // no se recomienda
    c.item['3|JUNGLE|3075'] = [5, 2]; // a un cortacuras le basta el 5 %
    c.item['3|JUNGLE|3033'] = [4, 2];
    const items = Object.fromEntries((['3165', '3135', '3075', '3033'] as const)
      .map((id) => [id, { name: `Ítem ${id}`, cats: [id === '3135' ? 'magicPen' : 'antiHeal'] as ItemCat[] }]));
    const { meta } = buildPublished(c, champs, '', '', {}, items);
    expect(meta.kit!['1|MIDDLE']!.builds).toEqual({ '3165': 0.33 });
    expect(meta.kit!['3|JUNGLE']!.builds).toEqual({ '3075': 0.05 });
    expect(Object.keys(meta.items!)).toEqual(['3075', '3165']);
    const without = build(c).meta;
    expect(without.items).toBeUndefined();
    expect(without.kit!['1|MIDDLE']!.builds).toBeUndefined();
  });

  describe('lead', () => {
    // Ventaja de a (1) sobre b (2) en MIDDLE: g partidas, suma y suma de cuadrados.
    const withLead = (v: number[]): Counts => {
      const c = base();
      c.lead = { '1|MIDDLE|2': v, '2|MIDDLE|1': [v[0]!, -v[1]!, v[2]!] };
      return c;
    };
    // 40 partidas con ventaja media +8 y desviación 4: sumSq = 40 · (64 + 16).
    const spread = [40, 320, 3200];

    it('shrinks the mean toward 0 and keeps it antisymmetric', () => {
      const { MIDDLE } = build(withLead(spread)).roles;
      const v = MIDDLE.lead!['1']!['2']!;
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(8);
      expect(MIDDLE.lead!['2']!['1']).toBe(-v);
      expect(Math.round(v * 10)).toBeCloseTo(v * 10, 9); // 0,1
    });

    it('stays antisymmetric after rounding a .x5 value', () => {
      const { MIDDLE } = build(withLead([40, 2.5 * 40, 40 * (6.25 + 25)])).roles;
      for (const [a, row] of Object.entries(MIDDLE.lead!)) {
        for (const [b, x] of Object.entries(row)) expect(MIDDLE.lead![b]![a]).toBe(-x);
      }
    });

    it.each([
      ['zero variance', [40, 320, 2560]],
      ['all zero', [40, 0, 0]],
      ['one game', [1, 8, 64]],
      ['two games', [2, 16, 128]],
    ])('no NaN or Infinity with %s', (_, v) => {
      const out = build(withLead(v));
      expect(JSON.stringify(out)).not.toMatch(/null|NaN|Infinity/);
      if (v[1] !== 0 && v[0]! >= 20) expect(out.roles.MIDDLE.lead!['1']!['2']).toBeGreaterThan(0);
    });

    it('ignores pairs under PAIR_MIN_GAMES', () => {
      expect(build(withLead([19, 152, 1520])).roles.MIDDLE.lead).toBeUndefined();
    });

    it('publishes nothing without lead counts', () => {
      for (const r of ROLES) expect(build(base()).roles[r]).not.toHaveProperty('lead');
    });

    it('trusts a consistent lead more than a noisy one', () => {
      const quiet = build(withLead([40, 320, 2560 + 40])).roles.MIDDLE.lead!['1']!['2']!;
      const loud = build(withLead([40, 320, 2560 + 40 * 400])).roles.MIDDLE.lead!['1']!['2']!;
      expect(loud).toBeLessThan(quiet);
      expect(loud).toBeGreaterThan(6); // no usa el K mínimo de las victorias, que dejaría 2,3
    });
  });

  it('empty counts produce no NaN and every role', () => {
    const { meta, roles, report } = build(emptyCounts());
    for (const r of ROLES as readonly Role[]) {
      expect(roles[r]).toEqual({ role: r, base: {}, lane: {}, vs: {}, syn: {} });
      expect(meta.pick[r]).toEqual({});
      expect(meta.games_in_role[r]).toEqual({});
    }
    expect(JSON.stringify({ meta, roles, report })).not.toMatch(/null|NaN|Infinity/);
  });
});
