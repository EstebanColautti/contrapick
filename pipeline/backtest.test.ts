import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import { ROLES, type ChampId, type ChampInfo, type Role } from '../src/shared/types';
import { backtest, FOLDS, MAX_CALIB, MIN_BACKTEST, splitByTime } from './backtest';
import { addMatch, emptyCounts, type Counts } from './counts';
import type { ParsedMatch } from './parse';
import { decodeDraft, encodeDraft, type DayState, type State } from './state';

const champions: Record<ChampId, ChampInfo> = Object.fromEntries(
  Array.from({ length: 50 }, (_, i) => [String(i), { id: `Test${i}`, name: `T${i}` }]),
);
const team = (first: number) => Object.fromEntries(ROLES.map((r, i) => [r, String(first + i)])) as Record<Role, ChampId>;

describe('decodeDraft', () => {
  const m: ParsedMatch = { patch: '16.24', blue: team(1), red: team(6), blueWin: false, minutes: 30, bans: [] };

  it('round-trips encodeDraft without lead', () => {
    expect(decodeDraft(encodeDraft(m))).toEqual({ blue: m.blue, red: m.red, blueWin: false });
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
    return { patch: '16.24', blue, red, blueWin: rng() < p, minutes: 30, bans: [] };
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
    const b = splitByTime(s, 3);
    const drafts = (days: number[]) => days.flatMap((d) => s.days[date(d)]!.drafts!.map(decodeDraft));
    expect(b.test).toEqual(drafts([7, 8, 9]));
    expect(b.calib).toEqual(drafts([1, 2, 3, 4, 5, 6]));
    expect(b.testCounts.games).toBe(300); // ninguna partida de 7–9
    expect(b.calibCounts).toHaveLength(FOLDS);
  });

  it('caps calibration to the newest drafts', () => {
    const s = state(() => 50);
    const all = [1, 2, 3, 4, 5, 6].flatMap((d) => s.days[date(d)]!.drafts!.map(decodeDraft));
    expect(MAX_CALIB).toBe(150_000);
    expect(splitByTime(s, 3, undefined, 120).calib).toEqual(all.slice(-120));
  });

  it('passes the first test day to countsOf', () => {
    const until: string[] = [];
    splitByTime(state(() => 5), 3, (_, u) => (until.push(u), emptyCounts()));
    expect(until).toEqual([date(7)]);
  });

  it('no calibration draft is counted in the counts it is measured with', () => {
    const b = splitByTime(state(() => 50), 3);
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

describe('backtest', () => {
  const big = state(() => 450);

  it('learns a real matchup from older days', () => {
    const r = backtest(big, champions, { days: 3 })!;
    expect(r.n).toBe(1350);
    expect(r.logLoss).toBeLessThan(Math.log(2));
    expect(r.gain).toBeGreaterThan(0);
    expect(r.fitted.map((f) => f.feature)).toContain('lane');
  });

  it('too few test drafts give null', () => {
    expect(MIN_BACKTEST).toBe(1000);
    expect(backtest(state((i) => (i >= 7 ? 333 : 450)), champions, { days: 3 })).toBeNull();
  });

  it('too few calibration drafts give null', () => {
    expect(backtest(state((i) => (i >= 7 ? 450 : 166)), champions, { days: 3 })).toBeNull();
  });

  it('skips a day without drafts', () => {
    const s: State = { version: 1, days: { ...big.days, [date(10)]: { ...dayOf(simulate(450, 10)), drafts: undefined } } };
    expect(backtest(s, champions, { days: 3 })!.n).toBe(1350);
  });

  it('drops a draft with an unknown champion', () => {
    const last = big.days[date(9)]!;
    const drafts = [...last.drafts!];
    drafts[0] = drafts[0]!.replace(/^\d+/, '999');
    const s: State = { version: 1, days: { ...big.days, [date(9)]: { ...last, drafts } } };
    expect(backtest(s, champions, { days: 3 })!.n).toBe(1349);
  });
});
