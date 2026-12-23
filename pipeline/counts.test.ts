import { describe, expect, it } from 'vitest';
import fixture from './fixtures/match.json';
import { addMatch, comparePatch, emptyCounts, mergeCounts, phaseOf, type WL } from './counts';
import { parseMatch, type ParsedMatch } from './parse';

const match = (): ParsedMatch => parseMatch(structuredClone(fixture))!;
const sum = (m: Record<string, WL>, i: 0 | 1) => Object.values(m).reduce((s, x) => s + x[i], 0);

describe('counts', () => {
  it('addMatch counts 10 champ entries and 1 game', () => {
    const c = emptyCounts();
    addMatch(c, match());
    expect(c.games).toBe(1);
    expect(c.patch).toBe('16.24');
    expect(sum(c.champ, 0)).toBe(10);
    expect(sum(c.champ, 1)).toBe(5);
    expect(c.champ['266|TOP']).toEqual([1, 1]);
    expect(c.champ['122|TOP']).toEqual([1, 0]);
  });

  it('adds up jungle stats, also with states saved before they existed', () => {
    const c = emptyCounts();
    addMatch(c, match());
    addMatch(c, match());
    expect(c.jungle['64']).toEqual([2, 125, 4, 2, 1.1, 12, 16]);
    const old: Partial<typeof c> = emptyCounts();
    delete old.jungle;
    expect(mergeCounts([c, old as typeof c, c]).jungle['254']).toEqual([4, 232, 4, 0, 1.6, 8, 50]);
  });

  it('counts items, answers against each enemy and per-minute stats', () => {
    const m = match();
    const player = (items: number[]) => ({ items, perf: [1, 2] });
    const team = (items: number[]) => ({ TOP: player(items), JUNGLE: player([]), MIDDLE: player([]), BOTTOM: player([]), UTILITY: player([]) });
    m.players = { blue: team([3075, 1001]), red: team([]) };
    const c = emptyCounts();
    addMatch(c, m, { '3075': ['antiHeal'] });
    addMatch(c, m, { '3075': ['antiHeal'] });
    expect(c.item['266|TOP|3075']).toEqual([2, 2]);
    expect(c.item['266|TOP|1001']).toEqual([2, 2]);
    expect(c.answer['266|TOP|3075|555']).toEqual([2, 2]);
    expect(Object.keys(c.answer)).toHaveLength(5);
    expect(c.perf['122|TOP']).toEqual([2, 0, 2, 4]);
    const old: Partial<typeof c> = emptyCounts();
    delete old.perf; delete old.item; delete old.answer;
    expect(mergeCounts([c, old as typeof c]).answer['266|TOP|3075|81']).toEqual([2, 2]);
  });

  it('counts builds of finished items, economy, objectives and full pages, also merging states without them', () => {
    const all = <T,>(v: T) => ({ TOP: v, JUNGLE: v, MIDDLE: v, BOTTOM: v, UTILITY: v });
    const m = match();
    m.players = { blue: all({ items: [3075, 1001, 3047, 3065], perf: [1] }), red: all({ items: [3075, 3047], perf: [1] }) };
    m.econ = { blue: all([10, 2]), red: all([5, 1]) };
    m.objectives = { blue: { dragon: { kills: 3, first: true } }, red: { dragon: { kills: 1, first: false } } };
    const setup = { runes: '8010|8400', spells: '4|12', page: '1-2-3-4-5-6', shards: '7-8-9' };
    m.setup = { blue: all(setup), red: all(setup) };
    const c = emptyCounts();
    for (let i = 0; i < 2; i++) addMatch(c, m, {}, new Set(['3075', '3047', '3065']));
    expect(c.build['266|TOP|3047-3065-3075']).toEqual([2, 2]);
    expect(Object.keys(c.build)).toHaveLength(5); // los rojos no llegan a tres terminados
    expect(c.econ['266|TOP']).toEqual([2, 2, 2 * m.minutes, 20, 4]);
    expect(c.objective).toEqual({ 'dragon|3': [2, 2], 'dragon|1': [2, 0], 'dragon|first': [2, 2] });
    expect(c.team['122|TOP|dragon']).toEqual([2, 2, 0]);
    expect(c.page['122|TOP|1-2-3-4-5-6']).toEqual([2, 0]);
    expect(c.shard['122|TOP|7-8-9']).toEqual([2, 0]);
    expect(c.choice['122|TOP|266|4-12']).toEqual([2, 0]);
    expect(c.choice['266|TOP|122|6']).toEqual([2, 2]);
    expect(Object.keys(c.choice)).toHaveLength(10 * 7); // seis runas y los hechizos, solo contra el rival de su rol
    const old: Partial<typeof c> = emptyCounts();
    for (const k of ['choice', 'page', 'shard', 'build', 'econ', 'objective', 'team'] as const) delete old[k];
    expect(mergeCounts([c, old as typeof c])).toEqual(c);
  });

  it('counts runes and summoner spells of both sides, also merging states without them', () => {
    const team = (runes: string) => {
      const p = { runes, spells: '4|12' };
      return { TOP: p, JUNGLE: p, MIDDLE: p, BOTTOM: p, UTILITY: p };
    };
    const c = emptyCounts();
    addMatch(c, { ...match(), setup: { blue: team('8010|8400'), red: team('8437|8000') } });
    addMatch(c, { ...match(), setup: { blue: team('8010|8400'), red: team('8437|8000') } });
    expect(c.rune['266|TOP|8010|8400']).toEqual([2, 2]);
    expect(c.rune['122|TOP|8437|8000']).toEqual([2, 0]);
    expect(c.spell['122|TOP|4|12']).toEqual([2, 0]);
    const old: Partial<typeof c> = emptyCounts();
    delete old.rune; delete old.spell;
    const merged = mergeCounts([old as typeof c, c]);
    expect(merged.rune).toEqual(c.rune);
    expect(merged.spell).toEqual(c.spell);
  });

  it('counts each champion in the phase of the game length', () => {
    expect([24.9, 25, 31.9, 32].map(phaseOf)).toEqual([0, 1, 1, 2]);
    const c = emptyCounts();
    addMatch(c, { ...match(), minutes: 20 });
    addMatch(c, { ...match(), minutes: 40 });
    expect(c.phase['266|TOP|0']).toEqual([1, 1]);
    expect(c.phase['266|TOP|2']).toEqual([1, 1]);
    expect(c.phase['122|TOP|2']).toEqual([1, 0]);
    const old: Partial<typeof c> = emptyCounts();
    delete old.phase;
    expect(mergeCounts([c, old as typeof c]).phase['266|TOP|0']).toEqual([1, 1]);
  });

  it('adds the lane lead for both sides of each matchup, also merging states without it', () => {
    const c = emptyCounts();
    const m = { ...match(), lead: { TOP: 6, JUNGLE: -2, MIDDLE: 0, BOTTOM: 4, UTILITY: 4 } };
    addMatch(c, m);
    addMatch(c, m);
    expect(c.lead!['266|TOP|122']).toEqual([2, 12, 72]);
    expect(c.lead!['122|TOP|266']).toEqual([2, -12, 72]);
    const merged = mergeCounts([emptyCounts(), c]);
    expect(merged.lead!['64|JUNGLE|254']).toEqual([2, -4, 8]);
  });

  it('lane is symmetric', () => {
    const m = match();
    const c = emptyCounts();
    addMatch(c, m);
    const w = m.blueWin ? 1 : 0;
    expect(c.lane['103|MIDDLE|238']).toEqual([1, w]);
    expect(c.lane['238|MIDDLE|103']).toEqual([1, 1 - w]);
    expect(Object.keys(c.lane)).toHaveLength(10);
  });

  it('vs has 4 entries per player and excludes lane opponent', () => {
    const c = emptyCounts();
    addMatch(c, match());
    expect(Object.keys(c.vs)).toHaveLength(40);
    expect(c.vs['103|MIDDLE|238']).toBeUndefined();
    expect(c.vs['103|MIDDLE|122']).toEqual([1, 1]);
  });

  it('syn has 4 entries per player', () => {
    const c = emptyCounts();
    addMatch(c, match());
    expect(Object.keys(c.syn)).toHaveLength(40);
    expect(c.syn['103|MIDDLE|64|JUNGLE']).toEqual([1, 1]);
    expect(c.syn['238|MIDDLE|254|JUNGLE']).toEqual([1, 0]);
  });

  it('ban counted once per match', () => {
    const c = emptyCounts();
    addMatch(c, match());
    expect(c.ban['157']).toBe(1);
    expect(Object.keys(c.ban)).toHaveLength(7);
  });

  it('mergeCounts sums all maps and keeps the highest patch', () => {
    expect(comparePatch('16.9', '16.10')).toBeLessThan(0);
    expect(comparePatch('16.10', '16.9')).toBeGreaterThan(0);
    expect(comparePatch('16.9', '16.9')).toBe(0);
    const a = emptyCounts();
    const b = emptyCounts();
    addMatch(a, { ...match(), patch: '16.9' });
    addMatch(b, { ...match(), patch: '16.10', blueWin: false });
    const m = mergeCounts([a, b]);
    expect(m.games).toBe(2);
    expect(m.patch).toBe('16.10');
    expect(m.champ['266|TOP']).toEqual([2, 1]);
    expect(m.lane['103|MIDDLE|238']).toEqual([2, 1]);
    expect(m.vs['103|MIDDLE|122']).toEqual([2, 1]);
    expect(m.syn['103|MIDDLE|64|JUNGLE']).toEqual([2, 1]);
    expect(m.ban['157']).toBe(2);
    expect(a.games).toBe(1);
  });

  it('mergeCounts of nothing is empty', () => {
    expect(mergeCounts([])).toEqual(emptyCounts());
  });
});
