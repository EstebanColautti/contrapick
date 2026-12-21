import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyCounts, type Counts } from './counts';
import { emptyState, encodeDraft, loadState, pruneState, saveState, seenIds, windowCounts, type State } from './state';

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
});
