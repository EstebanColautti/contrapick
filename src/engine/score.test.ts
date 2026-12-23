import { describe, expect, test, vi } from 'vitest';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type RoleData } from '../shared/types';
import { AI_WEIGHT, NEUTRAL } from './config';
import { mix } from './rules';
import { attrsOf, available, gradeOf, gradePick, scoreDraft } from './score';

// Con línea y reglas en 1 y una escala fija los valores esperados se leen directo; los reales se ajustan en config.ts.
vi.mock('./config', async (original) => {
  const config = await original<typeof import('./config')>();
  return { ...config, WEIGHTS: { ...config.WEIGHTS, lane: 1 }, RULE_WEIGHTS: {}, GRADE_SLOPE: 2, PERFECT_FIT: 1.5, CEILING_SLOPE: 1 };
});

// Jugador: azul, MIDDLE. Aliados 1–4, enemigos 5–9 (línea: 7), bans 10 y 11.
const draft = (): Draft => ({
  playerSide: 'blue',
  playerRole: 'MIDDLE',
  blue: { TOP: '1', JUNGLE: '2', MIDDLE: null, BOTTOM: '3', UTILITY: '4' },
  red: { TOP: '5', JUNGLE: '6', MIDDLE: '7', BOTTOM: '8', UTILITY: '9' },
  bans: { blue: ['10'], red: ['11'] },
});
const TAKEN = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];

const byRole = <T>(f: (r: Role) => T): Record<Role, T> =>
  Object.fromEntries(ROLES.map((r) => [r, f(r)])) as Record<Role, T>;

// Ids sin entrada en attributes.json: todos son NEUTRAL y ninguna regla interviene.
function meta(games: Record<ChampId, number>, ids: Record<ChampId, string> = {}): Meta {
  const all = [...TAKEN, ...Object.keys(games)];
  return {
    generated: '', patch: '', ddragon: '', off_role: -3, jungle: {}, games: 10_000, ban: {},
    champions: Object.fromEntries(all.map((c) => [c, { id: ids[c] ?? `Test${c}`, name: c }])),
    pick: byRole((r) => (r === 'MIDDLE' ? Object.fromEntries(all.map((c) => [c, 0.1])) : {})),
    games_in_role: byRole((r) => (r === 'MIDDLE' ? games : {})),
  };
}
const data = (d: Partial<RoleData> = {}): RoleData => ({ role: 'MIDDLE', base: {}, lane: {}, vs: {}, syn: {}, ...d });

// Encaje por campeón, puesto en su línea contra el 7; con base 0 nadie paga por estar fuera del rol.
const ranked = (fit: Record<ChampId, number>, games: Record<ChampId, number> = {}) =>
  scoreDraft(draft(), meta({ ...Object.fromEntries(Object.keys(fit).map((c) => [c, 500])), ...games }), data({
    base: Object.fromEntries(Object.keys(fit).map((c) => [c, 0])),
    lane: Object.fromEntries(Object.entries(fit).map(([c, v]) => [c, { '7': v }])),
  }))!;

describe('gradeOf', () => {
  test('half a point costs one grade, clamped to 0..5 with one decimal', () => {
    expect(gradeOf(2, 2)).toBe(5);
    expect(gradeOf(1.5, 2)).toBe(4);
    expect(gradeOf(3, 2)).toBe(5);
    expect(gradeOf(-20, 2)).toBe(0);
    expect(Object.is(gradeOf(-3, 2), 0)).toBe(true);
    expect(gradeOf(1.63, 2)).toBe(4.3);
    expect(gradeOf(1.075, 2.1)).toBe(3); // 2.95, que en coma flotante queda apenas por debajo
  });
});

describe('ceiling', () => {
  test('5.0 needs a perfect fit: without one the best gets less', () => {
    expect(gradeOf(1.5, 1.5)).toBe(5);
    expect(gradeOf(0.9, 0.9)).toBe(4.4);
    expect(gradeOf(-1, -1)).toBe(2.5);
    expect(gradeOf(-9, -9)).toBe(0);
  });

  test('the distance to the best is taken from its own ceiling', () => {
    expect(gradeOf(0.4, 0.9)).toBe(3.4);
  });

  test('beating the reference (a pool) never goes over its own ceiling', () => {
    expect(gradeOf(1, 0)).toBe(4.5);
    expect(gradeOf(3, 0)).toBe(5);
  });
});

describe('scoreDraft', () => {
  test('best eligible gets 5.0 and half a point below best gets 4.0', () => {
    const r = ranked({ '20': 1.5, '21': 2 });
    expect(r.best.champ).toBe('21');
    expect(r.bestIsFallback).toBe(false);
    expect(r.eligible.map((c) => [c.champ, c.grade])).toEqual([['21', 5], ['20', 4]]);
  });

  test('a champion from another role is never eligible, even with enough games', () => {
    const m = meta({ '20': 500, '21': 500 });
    m.pick.TOP['21'] = 2; // 0.1 en MIDDLE: menos del 10 % de sus partidas
    const r = scoreDraft(draft(), m, data({ base: { '20': 1, '21': 3 } }))!;
    expect(r.eligible.map((c) => c.champ)).toEqual(['20']);
    expect(r.all.has('21')).toBe(true);
  });

  test('grade floors at 0.0', () => {
    expect(ranked({ '20': 4, '21': -4 }).all.get('21')!.grade).toBe(0);
  });

  test('factor points sum to value and vs/syn points are half their raw delta', () => {
    const r = scoreDraft(draft(), meta({ '20': 500 }), data({
      base: { '20': 2 },
      lane: { '20': { '7': 1.5, '5': 9 } },
      vs: { '20': { '5': 1, '6': -0.6, '7': 9, '9': 0.4 } },
      syn: { '20': { TOP: { '1': 0.8, '2': 9 }, UTILITY: { '4': -1 } } },
    }))!;
    const c = r.best;
    expect(c.factors).toEqual([
      { kind: 'vs', points: 0.5, raw: 1, champ: '5', role: 'TOP' },
      { kind: 'vs', points: -0.3, raw: -0.6, champ: '6', role: 'JUNGLE' },
      { kind: 'lane', points: 1.5, raw: 1.5, champ: '7', role: 'MIDDLE' },
      { kind: 'vs', points: 0.2, raw: 0.4, champ: '9', role: 'UTILITY' },
      { kind: 'syn', points: 0.4, raw: 0.8, champ: '1', role: 'TOP' },
      { kind: 'syn', points: -0.5, raw: -1, champ: '4', role: 'UTILITY' },
      { kind: 'base', points: 0, raw: 2 },
    ]);
    expect(c.value).toBeCloseTo(1.8, 9);
    expect(c.value).toBe(c.factors.reduce((t, f) => t + f.points, 0));
  });

  test('what the AI learned of a pair joins what was measured, in one factor', () => {
    const m = { ...meta({ '20': 500 }), ai: { games: 1, signs: [1, 1], pairs: { '20|MIDDLE': [1, 0, 0, 0, 2, 0], '1|TOP': [1, 0, 0, 0, 0, 0], '7|MIDDLE': [0, 0, 0, 0, 0, 1] } } };
    const c = scoreDraft(draft(), m, data({ base: { '20': 0 }, lane: { '20': { '7': -0.5 } } }))!.best;
    expect(c.factors).toEqual([
      { kind: 'lane', points: -0.5 + 2 * AI_WEIGHT, raw: -0.5, learned: 2 * AI_WEIGHT, champ: '7', role: 'MIDDLE' },
      { kind: 'syn', points: AI_WEIGHT, learned: AI_WEIGHT, champ: '1', role: 'TOP' },
    ]);
  });

  test('general strength does not move the grade of a champion that plays the role', () => {
    const of = (base: number) => scoreDraft(draft(), meta({ '20': 500, '21': 500 }), data({
      base: { '20': base, '21': 0 }, lane: { '20': { '7': 1 }, '21': { '7': 1.5 } },
    }))!;
    for (const base of [-4, 4]) {
      expect(of(base).best.champ).toBe('21');
      expect(of(base).all.get('20')).toMatchObject({ value: 1, grade: 4 });
    }
  });

  test('outside the role strength counts, but only against', () => {
    const m = meta({ '20': 500, '21': 500, '22': 500 });
    for (const c of ['21', '22']) m.pick.TOP[c] = 2; // se juegan en TOP
    const r = scoreDraft(draft(), m, data({ base: { '20': 0, '21': -2, '22': 2 } }))!;
    expect(r.all.get('21')).toMatchObject({ value: -2, grade: 0 });
    expect(r.all.get('22')).toMatchObject({ value: 0, grade: 3.5 });
    expect(r.eligible.map((c) => c.champ)).toEqual(['20']);
  });

  test('composition rules add their points as factors', () => {
    // Cinco Garen (todo AD) contra Malphite (frontline 3): 0.2 · (3 − 1).
    const garens = Object.fromEntries(['5', '6', '7', '8', '9'].map((c) => [c, 'Garen']));
    const r = scoreDraft(draft(), meta({ '20': 500 }, { ...garens, '20': 'Malphite' }), data({ base: { '20': 1 } }))!;
    expect(r.best.factors).toContainEqual({ kind: 'rule', points: 0.4, hit: { rule: 'enemyDmg', points: 0.4, effect: 'counters', dmg: 'AD' } });
    expect(r.best.value).toBeCloseTo(r.best.factors.reduce((t, f) => t + f.points, 0), 9);
  });

  test('a support counts half in the damage split', () => {
    expect(attrsOf('20', meta({ '20': 500 }), 'UTILITY').dmgWeight).toBe(0.5);
    expect(attrsOf('20', meta({ '20': 500 }), 'MIDDLE').dmgWeight).toBeUndefined();
    const ad = { ...NEUTRAL, ap: 0 };
    expect(mix([ad, { ...NEUTRAL, ap: 1, dmgWeight: 0.5 }])).toEqual({ phys: 0.666666667, magic: 0.333333333 });
  });

  test('works from the red side', () => {
    const d = draft();
    [d.blue, d.red, d.playerSide] = [d.red, d.blue, 'red'];
    const r = scoreDraft(d, meta({ '20': 500 }), data({ base: { '20': 0 }, lane: { '20': { '7': 2 } }, syn: { '20': { TOP: { '1': 1 } } } }))!;
    expect(r.best.value).toBeCloseTo(2.5, 9);
  });

  describe('lead', () => {
    const withLead = (m: Meta, lead: RoleData['lead']) => scoreDraft(draft(), m, data({ base: { '20': 1 }, lead }))!;
    const m = (): Meta => ({ ...meta({ '20': 500 }), K: { base: 100, lane: 100, vs: 100, syn: 100 } });

    test('is a coach factor on the lane rival that does not move the value while its weight is 0', () => {
      const r = withLead(m(), { '20': { '7': 6, '8': 9 } });
      expect(r.best.factors.filter((f) => f.kind === 'lead')).toEqual([{ kind: 'lead', points: 0, raw: 6, champ: '7', role: 'MIDDLE' }]);
      expect(r.best.value).toBe(withLead(m(), undefined).best.value);
      expect(r.best.se).toBe(withLead(m(), undefined).best.se);
      expect(r.best.se).toBeGreaterThan(0);
    });

    test('no factor without data or against nobody', () => {
      expect(withLead(m(), undefined).best.factors.map((f) => f.kind)).toEqual(['base']);
      const d = draft();
      d.red.MIDDLE = null;
      const r = scoreDraft(d, m(), data({ base: { '20': 1 }, lead: { '20': { '7': 6 } } }))!;
      expect(r.best.factors.map((f) => f.kind)).toEqual(['base']);
    });
  });

  test('empty slots are skipped', () => {
    const d = draft();
    d.blue.TOP = null;
    d.red.MIDDLE = null;
    d.red.BOTTOM = null;
    const r = scoreDraft(d, meta({ '20': 500 }), data({ base: { '20': 1 }, lane: { '20': { '7': 3 } } }))!;
    expect(r.best.value).toBe(0);
  });

  test('banned and picked champions are not candidates', () => {
    const m = meta({ '20': 500, '1': 500, '7': 500, '10': 500, '11': 500 });
    expect(available(draft(), m)).toEqual(['20']);
    const r = scoreDraft(draft(), m, data({ base: { '1': 9, '7': 9, '10': 9, '11': 9 } }))!;
    expect([...r.all.keys()]).toEqual(['20']);
  });

  test('low-sample pick is never best and its grade is capped at 5.0', () => {
    const r = ranked({ '20': 2, '21': 9 }, { '20': 200, '21': 199 });
    expect(r.best.champ).toBe('20');
    expect(r.eligible.map((c) => c.champ)).toEqual(['20']);
    const low = r.all.get('21')!;
    expect(low).toMatchObject({ lowSample: true, value: 9, grade: 5 });
  });

  test('a champion without data in the role gets the typical off-role winrate', () => {
    const m = meta({ '20': 500 });
    m.champions['30'] = { id: 'Test30', name: '30' };
    const c = scoreDraft(draft(), m, data({ base: { '20': 1 } }))!.all.get('30')!;
    expect(c).toEqual({ champ: '30', value: -3, se: 0, grade: 0, lowSample: true, factors: [{ kind: 'base', points: -3, raw: -3 }] });
  });

  test('ties go to the champion with more games, then to the lower id', () => {
    const r = ranked({ '100': 1, '21': 1, '20': 1 }, { '100': 900 });
    expect(r.eligible.map((c) => c.champ)).toEqual(['100', '20', '21']);
  });

  test('no eligible candidates falls back to best of all', () => {
    const r = ranked({ '20': 2, '21': 3 }, { '20': 10, '21': 10 });
    expect(r.eligible).toEqual([]);
    expect(r.bestIsFallback).toBe(true);
    expect(r.best).toMatchObject({ champ: '21', grade: 5 });
    expect(r.all.get('20')!.grade).toBe(3);
  });

  test('no candidates at all returns null', () => {
    expect(scoreDraft(draft(), meta({}), data())).toBeNull();
  });

  test('champion missing from attributes uses NEUTRAL', () => {
    const m = meta({ '20': 500 }, { '20': 'CampeonNuevo' });
    expect(attrsOf('20', m)).toEqual(NEUTRAL);
    expect(attrsOf('no-existe', m)).toEqual(NEUTRAL);
    expect(scoreDraft(draft(), m, data())!.best.champ).toBe('20');
  });
});

describe('gradePick', () => {
  const r = ranked({ '20': 4, '21': 3.5, '22': 2.75 });

  test('without pool grades against the best', () => {
    const p = gradePick(r, '21');
    expect(p).toEqual({ grade: 4, pick: r.all.get('21'), reference: r.best, absoluteBest: r.best, poolUsed: false, tie: false });
  });

  test('dodge (null) grades 0.0', () => {
    expect(gradePick(r, null)).toMatchObject({ grade: 0, pick: null, reference: { champ: '20' } });
  });

  test('pool grades against best of pool and reports absolute best', () => {
    const p = gradePick(r, '22', ['22', '21']);
    expect(p).toMatchObject({ grade: 3.5, poolUsed: true, reference: { champ: '21' }, absoluteBest: { champ: '20' } });
    expect(p.pick!.grade).toBe(2.5);
    expect(gradePick(r, '20', ['21']).grade).toBe(5);
  });

  test('empty or unavailable pool falls back to absolute best', () => {
    for (const pool of [[], ['1', '10']]) {
      expect(gradePick(r, '21', pool)).toMatchObject({ grade: 4, poolUsed: false, reference: { champ: '20' } });
    }
    expect(gradePick(r, '21', ['1', '22'])).toMatchObject({ poolUsed: true, reference: { champ: '22' } });
  });

  test('low-sample pool members are never the reference', () => {
    const low = ranked({ '20': 2, '21': 8, '22': 1.5 }, { '21': 30 });
    expect(gradePick(low, '20', ['20', '21'])).toMatchObject({ grade: 5, poolUsed: true, reference: { champ: '20' } });
    expect(gradePick(low, '22', ['21'])).toMatchObject({ grade: 4, poolUsed: false, reference: { champ: '20' } });
  });

  test('a champion outside the ranking throws', () => {
    expect(() => gradePick(r, '10')).toThrow('10');
  });

  test('measured damage moves the hand-written split by how many games back it', () => {
    const m = meta({ '20': 500 }, { '20': 'CampeonNuevo' });
    m.damage = { '20|TOP': [0.2, 0.6, 0.2, 40] }; // NEUTRAL: ap 0,5, sin verdadero; 40 partidas pesan la mitad
    const a = attrsOf('20', m, 'TOP');
    expect(a.trueShare).toBeCloseTo(0.1, 9);
    expect(a.ap).toBeCloseTo(0.55 / 0.9, 9);
    expect(a.trueDamage).toBe(2);
    expect(attrsOf('20', m, 'MIDDLE')).toMatchObject(NEUTRAL); // sin medir en ese rol
    expect(attrsOf('20', m)).toEqual(NEUTRAL);
  });

  test('measured healing, shields and items move the levels by how many games back them', () => {
    const m = meta({ '20': 500 }, { '20': 'CampeonNuevo' });
    m.kit = { '20|TOP': { games: 120, sustain: 0.99, shields: 0.1, build: { percentHp: 0.4 }, vsHeal: 0.6 } };
    // 120 partidas pesan 3/4 frente a NEUTRAL (sustain 0, shields 0, antiHeal 0).
    expect(attrsOf('20', m, 'TOP')).toMatchObject({ sustain: 2, shields: 0, antiHeal: 2, shieldBreak: 0, percentHp: expect.closeTo(0.3, 9) });
  });
});

describe('se and tie', () => {
  const K = { base: 500, lane: 500, vs: 500, syn: 500 };
  const withK = (games: Record<ChampId, number>): Meta => ({ ...meta(games), K });

  test('se is small with many games and large with few', () => {
    const bigMeta = withK({ '20': 100_000 });
    for (const r of ROLES) for (const c of TAKEN) bigMeta.games_in_role[r][c] = 100_000;
    const big = scoreDraft(draft(), bigMeta, data({ base: { '20': 1 } }))!;
    expect(big.best.se).toBeGreaterThan(0);
    expect(big.best.se).toBeLessThan(1);
    const small = scoreDraft(draft(), withK({ '20': 50 }), data({ base: { '20': 1 } }))!;
    expect(small.all.get('20')!.se).toBeGreaterThan(1);
  });

  test('pair factors approximate their games from both champions and weigh by weight squared', () => {
    const m = withK({ '20': 1000 });
    m.games_in_role.MIDDLE['7'] = 1000; // total 2000: g = 1000 * 1000 / 2000 = 500
    const c = scoreDraft(draft(), m, data({ lane: { '20': { '7': 1 } } }))!.all.get('20')!;
    // lane (g = 500), peso 1 y K = 500; la base no cuenta en su rol; los otros 4 rivales y 4 aliados, sin partidas: peso 0.5, g = 0
    expect(c.se).toBeCloseTo(Math.sqrt(2500 / 1000 + 8 * (625 / 500)), 6);
  });

  test('vs and syn use the games of the other champion in its own role', () => {
    const m = withK({ '20': 1000 });
    m.games_in_role.JUNGLE = { '6': 300, '2': 100 }; // total 400
    const vs = scoreDraft(draft(), m, data({ vs: { '20': { '6': 1 } } }))!.all.get('20')!;
    // Con una sola de las dos tablas, el otro campeón de JUNGLE igual suma su parte; la línea y los 6 pares de otros roles tienen g = 0.
    const rest = 2500 / 500 + 6 * (625 / 500);
    expect(vs.se).toBeCloseTo(Math.sqrt(rest + 625 / (750 + 500) + 625 / (250 + 500)), 6); // g = 1000 * 300 / 400 y 1000 * 100 / 400
    const syn = scoreDraft(draft(), m, data({ syn: { '20': { JUNGLE: { '2': 1 } } } }))!.all.get('20')!;
    expect(syn.se).toBeCloseTo(vs.se, 6); // mismo draft: cada par suma su varianza exista o no la entrada
  });

  test('a pair without a published entry adds variance like one with it, so less data never lowers se', () => {
    const m = withK({ '20': 1000 });
    const none = scoreDraft(draft(), m, data({ base: { '20': 1 } }))!.all.get('20')!.se;
    const some = scoreDraft(draft(), m, data({ base: { '20': 1 }, lane: { '20': { '7': 1 } }, syn: { '20': { TOP: { '1': 1 } } } }))!.all.get('20')!.se;
    expect(none).toBe(some);
  });

  test('no games in the role gives a finite se', () => {
    const m = withK({});
    m.games_in_role.MIDDLE = {};
    const r = scoreDraft(draft(), { ...m, champions: { ...m.champions, '20': { id: 'T', name: '20' } } }, data({ base: { '20': 1 }, lane: { '20': { '7': 1 } } }))!;
    expect(Number.isFinite(r.all.get('20')!.se)).toBe(true);
  });

  test('without meta.K se is 0 and there is no tie', () => {
    const r = ranked({ '20': 1, '21': 1 });
    expect(r.best.se).toBe(0);
    expect(gradePick(r, '21').tie).toBe(false);
  });

  const cand = (champ: ChampId, value: number, se: number) =>
    ({ champ, value, se, grade: 5, factors: [], lowSample: false });
  const rank = (a: ReturnType<typeof cand>, b: ReturnType<typeof cand>) =>
    ({ eligible: [a, b], all: new Map([[a.champ, a], [b.champ, b]]), best: a, bestIsFallback: false });

  test('a small difference against the noise is a tie, a large one is not', () => {
    // se combinado: sqrt(0.5^2 + 0.5^2) = 0.71
    expect(gradePick(rank(cand('1', 2, 0.5), cand('2', 1.8, 0.5)), '2').tie).toBe(true);
    expect(gradePick(rank(cand('1', 5, 0.5), cand('2', 2, 0.5)), '2').tie).toBe(false);
  });

  test('inside one standard error but outside 0.3 is not a tie', () => {
    expect(gradePick(rank(cand('1', 2, 0.5), cand('2', 1.5, 0.5)), '2').tie).toBe(false);
  });

  test('with a pool, a pick slightly above the reference ties and one far above does not', () => {
    expect(gradePick(rank(cand('1', 2, 0.5), cand('2', 1.9, 0.5)), '1', ['2']).tie).toBe(true);
    expect(gradePick(rank(cand('1', 5, 0.5), cand('2', 1, 0.5)), '1', ['2']).tie).toBe(false);
  });

  test('the reference is never tied with itself', () => {
    expect(gradePick(rank(cand('1', 2, 0.5), cand('2', 1.8, 0.5)), '1').tie).toBe(false);
  });

  test('dodge has no tie', () => {
    expect(gradePick(rank(cand('1', 2, 0.5), cand('2', 1.8, 0.5)), null).tie).toBe(false);
  });
});
