import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import { ROLES, type ChampId, type ChampInfo, type Meta, type Role } from '../src/shared/types';
import { backtest, currentWeights, FOLDS, MAX_CALIB, MIN_BACKTEST, proposeWeights, splitByTime, type BacktestResult } from './backtest';
import { addMatch, emptyCounts, type Counts } from './counts';
import { PERF_STATS, type ParsedMatch } from './parse';
import { decodeDraft, encodeDraft, type DayState, type State } from './state';
import { FEATURES, LOGIT_PER_POINT, logistic, type Feature } from './validate';

const champions: Record<ChampId, ChampInfo> = Object.fromEntries(
  Array.from({ length: 50 }, (_, i) => [String(i), { id: `Test${i}`, name: `T${i}` }]),
);
const team = (first: number) => Object.fromEntries(ROLES.map((r, i) => [r, String(first + i)])) as Record<Role, ChampId>;

describe('decodeDraft', () => {
  const m: ParsedMatch = { date: '2026-12-18', patch: '16.24', blue: team(1), red: team(6), blueWin: false, minutes: 30, bans: [] };

  it('round-trips encodeDraft without lead', () => {
    expect(decodeDraft(encodeDraft(m))).toEqual({ blue: m.blue, red: m.red, blueWin: false });
  });

  it('round-trips how the game ended, only next to the lane lead', () => {
    const lead = { TOP: 3, JUNGLE: -2, MIDDLE: 0, BOTTOM: 7, UTILITY: 7 };
    const end = { minutes: 27, gold: { TOP: 1200, JUNGLE: -300, MIDDLE: 0, BOTTOM: 4100, UTILITY: 200 } };
    expect(decodeDraft(encodeDraft({ ...m, lead, end }))).toEqual({ blue: m.blue, red: m.red, blueWin: false, lead, end });
    expect(decodeDraft(encodeDraft({ ...m, end }))!.end).toBeUndefined();
  });

  it('round-trips encodeDraft with lead', () => {
    const lead = { TOP: 5, JUNGLE: -2, MIDDLE: 0, BOTTOM: 12, UTILITY: -7 };
    expect(decodeDraft(encodeDraft({ ...m, blueWin: true, lead }))).toEqual({ blue: m.blue, red: m.red, blueWin: true, lead });
  });

  it('fewer than 11 fields give null', () => {
    expect(decodeDraft('1,2,3,4,5,6,7,8,9,10')).toBeNull();
    expect(decodeDraft('')).toBeNull();
  });
});

// TOP elige entre 1, 2 y 3: el 1 le gana el 70 % al 2 y el resto es 50 %. Los demás roles, al azar entre 10.
function simulate(n: number, seed: number): ParsedMatch[] {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, () => {
    const blue = {} as Record<Role, ChampId>;
    const red = {} as Record<Role, ChampId>;
    for (const [i, r] of ROLES.entries()) {
      const size = r === 'TOP' ? 3 : 10;
      const a = Math.floor(rng() * size);
      const b = (a + 1 + Math.floor(rng() * (size - 1))) % size;
      blue[r] = String(r === 'TOP' ? a + 1 : i * 10 + a);
      red[r] = String(r === 'TOP' ? b + 1 : i * 10 + b);
    }
    const p = blue.TOP === '1' && red.TOP === '2' ? 0.7 : blue.TOP === '2' && red.TOP === '1' ? 0.3 : 0.5;
    return { date: '2026-12-18', patch: '16.24', blue, red, blueWin: rng() < p, minutes: 30, bans: [] };
  });
}

function dayOf(matches: ParsedMatch[]): DayState {
  const counts = emptyCounts();
  for (const m of matches) addMatch(counts, m);
  return { counts, seen: [], drafts: matches.map(encodeDraft) };
}

const date = (i: number) => `2026-12-${String(i).padStart(2, '0')}`;
// Días 1..9 con `perDay(i)` partidas cada uno.
function state(perDay: (i: number) => number): State {
  const days: Record<string, DayState> = {};
  for (let i = 1; i <= 9; i++) days[date(i)] = dayOf(simulate(perDay(i), i));
  return { version: 1, days };
}

describe('splitByTime', () => {
  it('tests on the last days and calibrates on all earlier ones', () => {
    const s = state(() => 50);
    const b = splitByTime(s, 3, 1);
    const drafts = (days: number[]) => days.flatMap((d) => s.days[date(d)]!.drafts!.map(decodeDraft));
    expect(b.test).toEqual(drafts([7, 8, 9]));
    expect(b.calib).toEqual(drafts([1, 2, 3, 4, 5, 6]));
    expect(b.testCounts.games).toBe(300); // ninguna partida de 7–9
    expect(b.calibCounts).toHaveLength(FOLDS);
  });

  it('joins the patches of a date and skips a last day with few drafts', () => {
    const { days } = state((i) => (i === 9 ? 20 : 50));
    const s: State = { version: 1, days: { ...days, [`${date(8)}|17.1`]: dayOf(simulate(30, 20)) } };
    const b = splitByTime(s, 1, 50);
    expect(b.test).toHaveLength(80);
    expect(b.calib).toHaveLength(350);
    expect(b.testCounts.games).toBe(350);
    expect(splitByTime(s, 1).test).toEqual([]); // ninguno llega a MIN_TEST_DAY
  });

  it('caps calibration to the newest drafts', () => {
    const s = state(() => 50);
    const all = [1, 2, 3, 4, 5, 6].flatMap((d) => s.days[date(d)]!.drafts!.map(decodeDraft));
    expect(MAX_CALIB).toBe(150_000);
    expect(splitByTime(s, 3, 1, undefined, 120).calib).toEqual(all.slice(-120));
  });

  it('passes the first test day to countsOf', () => {
    const until: string[] = [];
    splitByTime(state(() => 5), 3, 1, (_, u) => (until.push(u), emptyCounts()));
    expect(until).toEqual([date(7)]);
  });

  it('no calibration draft is counted in the counts it is measured with', () => {
    const b = splitByTime(state(() => 50), 3, 1);
    const top = (c: Counts, a: ChampId) => c.champ[`${a}|TOP`]?.[0] ?? 0;
    for (let f = 0; f < FOLDS; f++) {
      const fold = b.calib.filter((_, i) => i % FOLDS === f);
      expect(b.calibCounts[f]!.games).toBe(b.testCounts.games - fold.length);
      for (const a of ['1', '2', '3']) {
        const own = fold.filter((d) => d.blue.TOP === a || d.red.TOP === a).length;
        expect(top(b.calibCounts[f]!, a)).toBe(top(b.testCounts, a) - own);
      }
      const d = fold[0]!;
      const lane = (c: Counts) => c.lane[`${d.blue.TOP}|TOP|${d.red.TOP}`]?.[0] ?? 0;
      const sameLane = fold.filter((x) => x.blue.TOP === d.blue.TOP && x.red.TOP === d.red.TOP).length
        + fold.filter((x) => x.red.TOP === d.blue.TOP && x.blue.TOP === d.red.TOP).length;
      expect(lane(b.calibCounts[f]!)).toBe(lane(b.testCounts) - sameLane);
    }
  });
});

describe('splitByTime with lead', () => {
  it('removes the lead of each fold from its counts', () => {
    const days: Record<string, DayState> = {};
    for (let i = 1; i <= 9; i++) {
      const matches = simulate(50, i).map((m) => ({ ...m, lead: { TOP: 3, JUNGLE: -2, MIDDLE: 0, BOTTOM: 5, UTILITY: 5 } }));
      days[date(i)] = dayOf(matches);
    }
    const b = splitByTime({ version: 1, days }, 3, 1);
    expect(Object.keys(b.testCounts.lead!).length).toBeGreaterThan(0);
    for (let f = 0; f < FOLDS; f++) {
      const fold = b.calib.filter((_, i) => i % FOLDS === f);
      const d = fold[0]!;
      const key = `${d.blue.TOP}|TOP|${d.red.TOP}`;
      const same = fold.filter((x) => x.blue.TOP === d.blue.TOP && x.red.TOP === d.red.TOP).length;
      const other = fold.filter((x) => x.red.TOP === d.blue.TOP && x.blue.TOP === d.red.TOP).length;
      const before = b.testCounts.lead![key]!;
      const after = b.calibCounts[f]!.lead![key] ?? [0, 0, 0];
      expect(after).toEqual([before[0]! - same - other, before[1]! - 3 * same + 3 * other, before[2]! - 9 * (same + other)]);
    }
  });

  it('old state without lead keeps working', () => {
    const b = splitByTime(state(() => 50), 3, 1);
    expect(b.calibCounts.every((c) => c.lead === undefined || Object.keys(c.lead).length === 0)).toBe(true);
  });
});

describe('backtest', () => {
  const big = state(() => 450);

  it('learns a real matchup from older days', () => {
    const r = backtest(big, champions, {}, {}, { minDay: 1, days: 3 })!;
    expect(r.n).toBe(1350);
    expect(r.logLoss).toBeLessThan(Math.log(2));
    expect(r.gain).toBeGreaterThan(0);
    expect(r.fitted.map((f) => f.feature)).toContain('lane');
  });

  it('too few test drafts give null', () => {
    expect(MIN_BACKTEST).toBe(1000);
    expect(backtest(state((i) => (i >= 7 ? 333 : 450)), champions, {}, {}, { minDay: 1, days: 3 })).toBeNull();
  });

  it('too few calibration drafts give null', () => {
    expect(backtest(state((i) => (i >= 7 ? 450 : 166)), champions, {}, {}, { minDay: 1, days: 3 })).toBeNull();
  });

  it('skips a day without drafts', () => {
    const s: State = { version: 1, days: { ...big.days, [date(10)]: { ...dayOf(simulate(450, 10)), drafts: undefined } } };
    expect(backtest(s, champions, {}, {}, { minDay: 1, days: 3 })!.n).toBe(1350);
  });

  it('drops a draft with an unknown champion', () => {
    const last = big.days[date(9)]!;
    const drafts = [...last.drafts!];
    drafts[0] = drafts[0]!.replace(/^\d+/, '999');
    const s: State = { version: 1, days: { ...big.days, [date(9)]: { ...last, drafts } } };
    expect(backtest(s, champions, {}, {}, { minDay: 1, days: 3 })!.n).toBe(1349);
  });
});

describe('backtest with items', () => {
  it('sees a champion that only cuts healing through an item', () => {
    const matches = (n: number, seed: number) => simulate(n, seed).map((m): ParsedMatch => {
      const players = (t: ParsedMatch['blue']) =>
        Object.fromEntries(ROLES.map((r) => [r, { items: t[r] === '1' ? [3165] : [], perf: PERF_STATS.map(() => 1) }])) as NonNullable<ParsedMatch['players']>['blue'];
      return { ...m, players: { blue: players(m.blue), red: players(m.red) } };
    });
    const days = Object.fromEntries([1, 2, 3, 4].map((i) => [date(i), dayOf(matches(1000, i))]));
    // Brand aplica bien el Morellonomicón; Warwick y Soraka viven de curarse.
    const named = { ...champions, 1: { id: 'Brand', name: 'Brand' }, 2: { id: 'Warwick', name: 'Warwick' }, 3: { id: 'Soraka', name: 'Soraka' } };
    const heal = (items: NonNullable<Meta['items']>) =>
      backtest({ version: 1, days }, named, {}, items, { minDay: 1 })!.fitted.find((f) => f.feature === 'enemyHeal')!;
    expect(heal({ 3165: { name: 'Morellonomicón', cats: ['antiHeal'] } }).se).toBeLessThan(100);
    expect(heal({}).se).toBeGreaterThan(100); // columna sin variación
  });
});

describe('backtest with winners at random', () => {
  it('a long history does not leak the outcome: the common scale is compatible with 0', () => {
    const rng = mulberry32(11);
    const days: Record<string, DayState> = {};
    for (let i = 1; i <= 30; i++) {
      days[date(i)] = dayOf(simulate(500, 100 + i).map((m) => ({ ...m, blueWin: rng() < 0.5 })));
    }
    const r = backtest({ version: 1, days }, champions, {}, {}, { minDay: 1, days: 2 })!;
    expect(Math.abs(r.scale.coef)).toBeLessThan(3 * r.scale.se);
  });

  it('calibrates only on days inside the counts window', () => {
    const days: Record<string, DayState> = {};
    for (let i = 1; i <= 30; i++) days[date(i)] = dayOf(simulate(5, i));
    const b = splitByTime({ version: 1, days }, 2, 1);
    expect(b.calib).toHaveLength(14 * 5); // días 15 a 28: los 14 anteriores al primer día de prueba
  });
});

describe('proposeWeights', () => {
  // Drafts simulados con pesos conocidos: x en puntos de valor, y ~ logística de sum(peso * 0.04 * x).
  const truth: Partial<Record<Feature, number>> = { lane: 1.5, vs: 0.5, syn: 0.5, base: 1, dmgBalance: 10 };
  const spread: Partial<Record<Feature, number>> = { lane: 6, vs: 6, syn: 6, base: 6, dmgBalance: 0.4 };
  const rng = mulberry32(7);
  const rows = Array.from({ length: 20_000 }, () => FEATURES.map((f) => (rng() * 2 - 1) * (spread[f] ?? 0)));
  const y = rows.map((r) => {
    const z = r.reduce((t, v, i) => t + v * (truth[FEATURES[i]!] ?? 0) * LOGIT_PER_POINT, 0);
    return rng() < 1 / (1 + Math.exp(-z));
  });
  const fit = logistic(rows.map((r) => [1, ...r.map((v) => v * LOGIT_PER_POINT)]), y);
  const fitted = FEATURES.map((feature, i) => ({ feature, coef: fit.coef[i + 1]!, se: fit.se[i + 1]! }));
  const of = (feature: Feature) => fitted.find((f) => f.feature === feature)!;
  const result = (scale = { coef: 1, se: 0.1 }): Pick<BacktestResult, 'fitted' | 'scale'> => ({ fitted, scale });

  it('recovers the known weights within 3 se', () => {
    for (const f of fitted.filter((x) => x.feature in truth)) expect(Math.abs(f.coef - truth[f.feature]!)).toBeLessThan(3 * f.se);
  });

  it('keeps the current weight when it is within 2 se', () => {
    const cur = currentWeights({ lane: of('lane').coef + of('lane').se });
    expect(proposeWeights(result(), cur).lane).toBe(cur.lane);
  });

  it('takes the fitted weight when it is beyond 2 se', () => {
    const cur = currentWeights({ lane: 0.5 });
    expect(proposeWeights(result(), cur).lane).toBe(of('lane').coef);
  });

  it('never goes negative', () => {
    const f = fitted.map((x) => (x.feature === 'vs' ? { ...x, coef: -3, se: 0.1 } : x));
    expect(proposeWeights({ fitted: f, scale: { coef: 1, se: 0.1 } }, currentWeights()).vs).toBe(0);
  });

  it('applies the common scale only when it is beyond 2 se of 1', () => {
    const cur = currentWeights({ lane: of('lane').coef, vs: of('vs').coef });
    expect(proposeWeights(result({ coef: 1.15, se: 0.1 }), cur).vs).toBe(cur.vs);
    expect(proposeWeights(result({ coef: 1.5, se: 0.1 }), cur).vs).toBeCloseTo(cur.vs * 1.5);
  });

  it('a zero-variance feature only follows the common scale, never its fitted zero', () => {
    const f = fitted.map((x) => (x.feature === 'enemyShields' ? { ...x, coef: 0, se: 1000 } : x));
    expect(proposeWeights({ fitted: f, scale: { coef: 1.5, se: 0.1 } }, currentWeights()).enemyShields).toBe(1.5);
  });
});

describe('backtest propose', () => {
  it('gives finite weights and a paired gain', () => {
    const r = backtest(state(() => 450), champions, {}, {}, { minDay: 1, days: 3, propose: true })!;
    expect(Number.isFinite(r.scale.coef)).toBe(true);
    const p = r.proposal!;
    expect(Object.keys(p.weights).sort()).toEqual([...FEATURES].sort());
    for (const v of Object.values(p.weights)) expect(Number.isFinite(v) && v >= 0).toBe(true);
    expect(p.weights.enemyShields).toBeGreaterThan(0); // columna sin variación: no cae a cero
    expect(p.weights.lead).toBe(0); // sin ventaja en los datos se queda en su peso actual
    expect(Number.isFinite(p.gain) && p.gainSe > 0).toBe(true);
  });

  it('no proposal without the option', () => {
    expect(backtest(state(() => 450), champions, {}, {}, { minDay: 1, days: 3 })!.proposal).toBeUndefined();
  });
});
