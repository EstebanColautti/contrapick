import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, type Role } from '../src/shared/types';
import { emptyCounts, type Counts } from './counts';
import { ECON_STATS } from './parse';
import { bucketOf, draftOf, emptyState, encodeDraft, loadState, pruneState, saveState, seenIds, windowCounts, type State } from './state';

const day = (games: number, seen: string[]): { counts: Counts; seen: string[] } => ({
  counts: { ...emptyCounts(), games, champ: { '1|TOP': [games, 1] } },
  seen,
});

describe('state', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'contrapick-state-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('prune drops match ids on day 15 and keeps them on day 14', () => {
    const s: State = { version: 1, days: { '2026-12-04': day(1, ['a']), '2026-12-05': day(1, ['b']), '2026-12-18': day(1, ['c']) } };
    const p = pruneState(s, '2026-12-18');
    expect([...seenIds(p)].sort()).toEqual(['b', 'c']);
    expect(s.days['2026-12-04']!.seen).toEqual(['a']);
  });

  it('prune joins the heavy tables by patch after 17 days, without touching the input or counting twice', () => {
    const v = (patch: string) => {
      const d = day(5, []);
      Object.assign(d.counts, { patch, answer: { '1|TOP|3075|2': [3, 1] }, build: { '1|TOP|3047-3075-3065': [2, 1] }, choice: { '1|TOP|2|8010': [1, 1] }, item: { '1|TOP|3075': [3, 1] } });
      return d;
    };
    const s: State = { version: 1, days: { '2026-12-04|16.24': v('16.24'), '2026-12-02|16.23': v('16.23'), '2026-12-03|16.24': v('16.24'), '2026-12-05|16.24': v('16.24') } };
    const before = structuredClone(s);
    expect(pruneState(s, '2026-12-19').days['2026-12-03|16.24']).toEqual({ ...v('16.24'), seen: [] }); // enteros para `backtest.ts`
    const p = pruneState(s, '2026-12-21');
    expect(s).toEqual(before);
    expect(p.days['2026-12-02|16.23']!.counts).toEqual(v('16.23').counts);
    expect(p.days['2026-12-03|16.24']!.counts).toMatchObject({ answer: { '1|TOP|3075|2': [6, 2] }, build: { '1|TOP|3047-3075-3065': [4, 2] }, choice: { '1|TOP|2|8010': [2, 2] }, item: { '1|TOP|3075': [3, 1] } });
    expect(p.days['2026-12-04|16.24']!.counts).toMatchObject({ answer: {}, build: {}, item: { '1|TOP|3075': [3, 1] } });
    for (const k of ['answer', 'build', 'choice'] as const) expect(p.days['2026-12-04|16.24']!.counts[k]).toEqual({});
    expect(p.days['2026-12-05|16.24']!.counts).toEqual(v('16.24').counts);
    expect(pruneState(p, '2026-12-21')).toEqual(p);
  });

  it('keeps what was learned when saving, loading and pruning', async () => {
    const learned = [{ names: 'x', drafts: 3, xx: [1], xy: [2], tables: { 'item|a': [1, 0] } }];
    const s: State = { version: 1, days: { '2026-12-18': day(1, ['a']) }, learned };
    const path = join(dir, 'learned.gz');
    await saveState(path, s);
    expect(await loadState(path)).toEqual(s);
    expect(pruneState(s, '2026-12-18').learned).toEqual(learned);
  });

  it('prune drops days after today', () => {
    const s: State = { version: 1, days: { '2026-12-18': day(1, ['a']), '2026-12-19': day(1, ['b']) } };
    expect(Object.keys(pruneState(s, '2026-12-18').days)).toEqual(['2026-12-18']);
  });

  it('prune handles month and year boundaries', () => {
    const s: State = { version: 1, days: { '2025-11-03': day(1, []), '2025-11-02': day(1, []) } };
    expect(Object.keys(pruneState(s, '2026-01-01').days)).toEqual(['2025-11-03']);
  });

  it('keeps counts and drafts 60 days, match ids 14, and the grade window stays 14 days', () => {
    const s: State = {
      version: 1,
      days: {
        '2026-12-18': { ...day(2, ['a']), drafts: ['d3'] },
        '2026-12-01': { ...day(5, ['x']), drafts: ['d1'] }, // 18 días: sin ids
        '2026-10-19': { ...day(5, ['z']), drafts: ['d0'] }, // día 61: se borra
        '2026-10-20': { ...day(7, []), drafts: ['d2'] }, // día 60, contando hoy: se queda
      },
    };
    const p = pruneState(s, '2026-12-18');
    expect(Object.keys(p.days).sort()).toEqual(['2026-10-20', '2026-12-01', '2026-12-18']);
    expect(p.days['2026-12-01']).toMatchObject({ seen: [], drafts: ['d1'] });
    expect(p.days['2026-12-01']!.counts.games).toBe(5);
    expect([...seenIds(p)]).toEqual(['a']);
    expect(windowCounts(p, '2026-12-18').games).toBe(2);
    expect(windowCounts(p).games).toBe(2);
    expect(windowCounts(p, '2026-12-18', 60).games).toBe(14);
  });

  it('windowCounts merges kept days', () => {
    const s: State = { version: 1, days: { '2026-12-17': day(2, ['a']), '2026-12-18': day(3, ['b']) } };
    const w = windowCounts(s);
    expect(w.games).toBe(5);
    expect(w.champ['1|TOP']).toEqual([5, 2]);
  });

  it('buckets by date and patch prune, merge and count next to the old ones', () => {
    const s: State = {
      version: 1,
      days: {
        '2026-12-04|16.23': day(1, ['a']), '2026-12-05|16.24': day(2, ['b']), '2026-12-05': day(3, ['c']),
        '2026-12-18|16.24': day(4, ['d']), '2026-12-19|16.24': day(5, ['e']),
      },
    };
    expect(bucketOf({ date: '2026-12-18', patch: '16.24' })).toBe('2026-12-18|16.24');
    const p = pruneState(s, '2026-12-18');
    expect(Object.keys(p.days)).toEqual(['2026-12-04|16.23', '2026-12-05|16.24', '2026-12-05', '2026-12-18|16.24']);
    expect([...seenIds(p)].sort()).toEqual(['b', 'c', 'd']);
    expect(windowCounts(p, '2026-12-18').games).toBe(9);
    expect(windowCounts(p).games).toBe(9);
  });

  it('windowCounts names the patch of most games, and the newest in a tie', () => {
    const of = (games: number, patch: string) => ({ ...day(games, []), counts: { ...day(games, []).counts, patch } });
    const patch = (first: number, second: number) =>
      windowCounts({ version: 1, days: { '2026-12-17': of(first, '16.9'), '2026-12-18|16.9': of(1, '16.9'), '2026-12-18|16.10': of(second, '16.10') } }).patch;
    expect(patch(99, 1)).toBe('16.9');
    expect(patch(99, 101)).toBe('16.10');
    expect(patch(99, 100)).toBe('16.10');
    expect(windowCounts(emptyState()).patch).toBe('');
  });

  it('seenIds unions all days', () => {
    const s: State = { version: 1, days: { '2026-12-17': day(1, ['a', 'b']), '2026-12-18': day(1, ['b', 'c']) } };
    expect(seenIds(s)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('save then load round-trips', async () => {
    const s: State = { version: 1, days: { '2026-12-18': day(2, ['a', 'b']) } };
    const path = join(dir, 'state.json.gz');
    await saveState(path, s);
    expect(await loadState(path)).toEqual(s);
  });

  const three: State = {
    version: 1,
    days: { '2026-12-16': { ...day(1, ['a']), drafts: ['d1'] }, '2026-12-17': day(2, []), '2026-12-18': { ...day(3, ['b']), drafts: [] } },
  };

  it('saves a header and one JSON line per day', async () => {
    const path = join(dir, 'state.json.gz');
    await saveState(path, three);
    const lines = gunzipSync(await readFile(path)).toString('utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(4);
    expect(JSON.parse(lines[0]!)).toEqual({ version: 1, count: 3 });
    expect(JSON.parse(lines[3]!)).toEqual(['2026-12-18', three.days['2026-12-18']]);
    expect(await loadState(path)).toEqual(three);
  });

  it('loads the old single-object format', async () => {
    const path = join(dir, 'old.gz');
    await writeFile(path, gzipSync(JSON.stringify(three)));
    expect(await loadState(path)).toEqual(three);
  });

  it('a truncated file fails instead of loading a partial state', async () => {
    const path = join(dir, 'state.json.gz');
    await saveState(path, three);
    const raw = await readFile(path);
    await writeFile(path, raw.subarray(0, raw.length - 10));
    await expect(loadState(path)).rejects.toThrow();
  });

  it('a file with fewer or more days than its header says fails', async () => {
    const lines = gunzipSync(gzipSync(JSON.stringify({ version: 1, count: 3 }))).toString();
    const day2 = JSON.stringify(['2026-12-17', three.days['2026-12-17']]);
    const short = join(dir, 'short.gz');
    await writeFile(short, gzipSync(`${lines}\n${day2}\n`));
    await expect(loadState(short)).rejects.toThrow(/grupos/);
    const long = join(dir, 'long.gz');
    await writeFile(long, gzipSync(`{"version":1,"count":0}\n${day2}\n`));
    await expect(loadState(long)).rejects.toThrow(/grupos/);
  });

  it('a file without header fails', async () => {
    const path = join(dir, 'empty.gz');
    await writeFile(path, gzipSync(''));
    await expect(loadState(path)).rejects.toThrow();
  });

  it('load of missing file returns empty state', async () => {
    expect(await loadState(join(dir, 'nope.gz'))).toEqual(emptyState());
  });

  it('load rejects unknown version', async () => {
    const path = join(dir, 'state.json.gz');
    await writeFile(path, gzipSync(JSON.stringify({ version: 2, days: {} })));
    await expect(loadState(path)).rejects.toThrow();
  });

  it('load rejects corrupt gzip and invalid JSON', async () => {
    const bad = join(dir, 'bad.gz');
    await writeFile(bad, 'not gzip');
    await expect(loadState(bad)).rejects.toThrow();
    const notJson = join(dir, 'notjson.gz');
    await writeFile(notJson, gzipSync('{oops'));
    await expect(loadState(notJson)).rejects.toThrow();
  });

  it('load rethrows non-ENOENT read errors', async () => {
    await expect(loadState(dir)).rejects.toThrow();
  });
});

describe('encodeDraft', () => {
  const blue = { TOP: '1', JUNGLE: '2', MIDDLE: '3', BOTTOM: '4', UTILITY: '5' };
  const red = { TOP: '6', JUNGLE: '7', MIDDLE: '8', BOTTOM: '9', UTILITY: '10' };
  it('writes the ten champions and the winner, and the lane lead when the game has it', () => {
    expect(encodeDraft({ blue, red, blueWin: true })).toBe('1,2,3,4,5,6,7,8,9,10,1');
    expect(encodeDraft({ blue, red, blueWin: false, lead: { TOP: 3.4, JUNGLE: -2, MIDDLE: 0, BOTTOM: 7, UTILITY: 7 } }))
      .toBe('1,2,3,4,5,6,7,8,9,10,0,3,-2,0,7,7');
  });

  it('adds how the game ended: minutes and gold difference by role, in hundreds', () => {
    const lead = { TOP: 1, JUNGLE: 0, MIDDLE: 0, BOTTOM: 0, UTILITY: 0 };
    const econ = (gold: number) => Object.fromEntries(ROLES.map((r, i) => [r, ECON_STATS.map((k) => (k === 'goldEarned' ? gold + 1000 * i : 7))])) as Record<Role, number[]>;
    const m = { date: '2026-12-18', patch: '16.24', blue, red, blueWin: true, minutes: 26.6, bans: [], lead };
    const row = draftOf({ ...m, econ: { blue: econ(11_000), red: { ...econ(9_800), TOP: econ(13_000).TOP } } });
    expect(encodeDraft(row)).toBe('1,2,3,4,5,6,7,8,9,10,1,1,0,0,0,0,27,-20,12,12,12,12');
    expect(encodeDraft(draftOf(m))).toBe('1,2,3,4,5,6,7,8,9,10,1,1,0,0,0,0');
  });
});
