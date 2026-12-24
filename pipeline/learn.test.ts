import { describe, expect, it } from 'vitest';
import attributes from '../src/data/attributes.json';
import { mulberry32 } from '../src/engine/rng';
import { ROLES, type Meta } from '../src/shared/types';
import { learnedLines } from './backtest';
import { addMatch, emptyCounts, type Counts } from './counts';
import { classOf, DIM, emptyLearned, fitLearned, learnCounts, learnDrafts, traitRow } from './learn';
import { encodeDraft, hasExpired, pruneState, type DraftRow, type State } from './state';

const ids = Object.keys(attributes);
const champions = Object.fromEntries(ids.map((id, i) => [String(i + 1), { id, name: id }])) as unknown as Meta['champions'];
const rng = mulberry32(3);
const team = () => {
  const pool = ids.map((_, i) => String(i + 1));
  return Object.fromEntries(ROLES.map((r) => [r, pool.splice(Math.floor(rng() * pool.length), 1)[0]!])) as DraftRow['blue'];
};
// Gana más quien tiene más `engage`: un efecto que solo se ve en los rasgos.
const engage = (t: DraftRow['blue']) => ROLES.reduce((s, r) => s + (attributes as Record<string, any>)[ids[Number(t[r]) - 1]!].engage, 0);
const game = (): DraftRow => {
  const [blue, red] = [team(), team()];
  return { blue, red, blueWin: rng() < 1 / (1 + Math.exp(-(engage(blue) - engage(red)))) };
};
const bucket = (rows: DraftRow[], patch = '16.24') => {
  const counts = emptyCounts();
  for (const d of rows) addMatch(counts, { ...d, patch, minutes: 30, bans: [] });
  return { counts, seen: [], drafts: rows.map(encodeDraft) };
};

describe('learning before deleting', () => {
  it('swapping the teams flips every trait', () => {
    const d = game();
    const x = traitRow(d, champions);
    expect(x).toHaveLength(DIM);
    traitRow({ blue: d.red, red: d.blue }, champions).forEach((v, i) => expect(v).toBeCloseTo(-x[i]!, 12));
  });

  it('learning in parts equals learning all at once', () => {
    const rows = Array.from({ length: 40 }, game);
    const all = emptyLearned();
    const parts = emptyLearned();
    learnDrafts(all, rows, {}, champions);
    learnDrafts(parts, rows.slice(0, 15), {}, champions);
    learnDrafts(parts, rows.slice(15), {}, champions);
    expect(parts.drafts).toBe(40);
    parts.xx.forEach((v, i) => expect(v).toBeCloseTo(all.xx[i]!, 6));
    parts.xy.forEach((v, i) => expect(v).toBeCloseTo(all.xy[i]!, 6));
  });

  it('solves the penalized regression', () => {
    const l = emptyLearned();
    learnDrafts(l, Array.from({ length: 60 }, game), {}, champions);
    const w = fitLearned(l, 5);
    const at = (i: number, j: number) => l.xx[(i * (2 * DIM - i + 1)) / 2 + j - i]!;
    for (let i = 0; i < DIM; i += 37) {
      const row = w.reduce((s, v, j) => s + (v * at(Math.min(i, j), Math.max(i, j))) / 4, 5 * w[i]!);
      expect(row).toBeCloseTo(l.xy[i]!, 5);
    }
  });

  it('tables are kept by class of champion and by traits of the rival, not by champion', () => {
    const c = emptyCounts();
    c.item = { '1|TOP|3075': [4, 2] };
    c.page = { '1|TOP|1-2': [3, 1] };
    c.answer = { '1|TOP|3075|2': [5, 3] };
    c.choice = { '1|TOP|2|8010': [2, 1] };
    const l = emptyLearned();
    learnCounts(l, c, champions);
    const a = attributes as Record<string, any>;
    expect(Object.entries(l.tables).filter(([k]) => k.startsWith('item'))).toEqual([[expect.stringMatching(/^item\|[a-z]+-[a-z]+\|TOP\|3075$/), [4, 2]]]);
    expect(Object.keys(l.tables).filter((k) => k.startsWith('perk'))).toHaveLength(2);
    expect(Object.entries(l.tables).filter(([k]) => k.startsWith('choice'))).toEqual([[expect.stringMatching(/^choice\|[a-z]+-[a-z]+\|TOP\|[a-z]+-[a-z]+\|8010$/), [2, 1]]]);
    expect(l.tables[`answer|3075|sustain|${a[ids[1]!].sustain}`]).toEqual([5, 3]);
  });

  it('every table that expires leaves something behind', () => {
    const c: Counts = {
      ...emptyCounts(), games: 4, patch: '16.24',
      champ: { '1|TOP': [4, 2] }, lane: { '1|TOP|2': [4, 2] }, vs: { '1|TOP|2': [4, 2] }, syn: { '1|TOP|2|JUNGLE': [4, 2] },
      ban: { 1: 3 }, jungle: { 1: [2, 90, 3] }, lead: { '1|TOP|2': [2, 300, 50000] }, perf: { '1|TOP': [4, 2, 9] }, econ: { '1|TOP': [4, 2, 9] },
      item: { '1|TOP|3075': [4, 2] }, answer: { '1|TOP|3075|2': [4, 2] }, phase: { '1|TOP|0': [4, 2] }, rune: { '1|TOP|8|9': [4, 2] },
      spell: { '1|TOP|4|12': [4, 2] }, page: { '1|TOP|8': [4, 2] }, shard: { '1|TOP|5': [4, 2] }, choice: { '1|TOP|2|8': [4, 2] },
      build: { '1|TOP|3075-3076': [4, 2] }, objective: { 'baron|1': [4, 2] }, team: { '1|TOP|baron': [4, 1, 1] },
    };
    const l = emptyLearned();
    learnCounts(l, c, champions);
    const names = new Set(Object.keys(l.tables).map((k) => k.split('|')[0]));
    // De los drafts salen champ, lane, vs y syn; las páginas van como `perk` y los ítems de una build ya están en `item`.
    expect(Object.keys(c).filter((k) => !names.has(k))).toEqual(['patch', 'champ', 'lane', 'vs', 'syn', 'page', 'build']);
    const [one, two] = ids.map((id) => classOf((attributes as Record<string, any>)[id]));
    expect(l.tables.games).toEqual([4]);
    expect(l.tables[`ban|${one}`]).toEqual([3]);
    expect(l.tables[`jungle|${one}`]).toEqual([2, 90, 3]);
    expect(l.tables[`lead|${one}|TOP|${two}`]).toEqual([2, 300, 50000]);
  });

  it('expired days are learned once, then deleted, and what was learned predicts later games', () => {
    const s: State = { version: 1, days: {
      '2026-12-01|16.24': bucket(Array.from({ length: 1500 }, game)),
      '2027-01-30|17.2': bucket(Array.from({ length: 200 }, game), '17.2'),
      '2027-01-31|17.2': bucket(Array.from({ length: 800 }, game), '17.2'),
    } };
    expect(hasExpired(s, '2027-01-29')).toBe(false);
    expect(hasExpired(s, '2027-01-31')).toBe(true);
    const p = pruneState(s, '2027-01-31', champions);
    expect(s.learned).toBeUndefined();
    expect(Object.keys(p.days)).toEqual(['2027-01-30|17.2', '2027-01-31|17.2']);
    expect(p.learned![0]!.drafts).toBe(1500);
    expect(pruneState(p, '2027-01-31', champions).learned).toEqual(p.learned);
    const [line] = learnedLines(p, champions, 1000, 500);
    const [, gain, se] = line!.match(/gana (-?[\d.]+) ± ([\d.]+)/)!.map(Number);
    expect(gain!).toBeGreaterThan(3 * se!);
    expect(learnedLines(s, champions, 1000, 500)).toEqual([]);
  });

  it('sums made with other traits are kept apart', () => {
    const old = { ...emptyLearned(), names: 'otros', drafts: 7 };
    const s: State = { version: 1, days: { '2026-12-01|16.24': bucket([game()]) }, learned: [old] };
    const p = pruneState(s, '2027-01-31', champions);
    expect(p.learned!.map((l) => l.drafts)).toEqual([7, 1]);
  });
});
