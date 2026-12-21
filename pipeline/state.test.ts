import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyCounts, type Counts } from './counts';
import { emptyState, loadState, pruneState, saveState, seenIds, windowCounts, type State } from './state';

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

  it('prune drops day 14 and keeps day 13', () => {
    const s: State = { version: 1, days: { '2026-12-04': day(1, ['a']), '2026-12-05': day(1, ['b']), '2026-12-18': day(1, ['c']) } };
    const p = pruneState(s, '2026-12-18');
    expect(Object.keys(p.days)).toEqual(['2026-12-05', '2026-12-18']);
    expect(Object.keys(s.days)).toHaveLength(3);
  });

  it('prune drops days after today', () => {
    const s: State = { version: 1, days: { '2026-12-18': day(1, ['a']), '2026-12-19': day(1, ['b']) } };
    expect(Object.keys(pruneState(s, '2026-12-18').days)).toEqual(['2026-12-18']);
  });

  it('prune handles month and year boundaries', () => {
    const s: State = { version: 1, days: { '2025-12-19': day(1, []), '2025-12-18': day(1, []) } };
    expect(Object.keys(pruneState(s, '2026-01-01').days)).toEqual(['2025-12-19']);
  });

  it('after 14 days a day keeps only its anonymous drafts, up to 60 days', () => {
    const s: State = {
      version: 1,
      days: {
        '2026-12-01': { ...day(5, ['x']), drafts: ['d1'] }, // 18 días: solo drafts
        '2026-11-20': day(5, ['y']), // sin drafts: se borra
        '2026-10-19': { ...day(5, ['z']), drafts: ['d0'] }, // día 61: se borra
        '2026-10-20': { ...day(5, []), drafts: ['d2'] }, // día 60, contando hoy: se queda
      },
    };
    const p = pruneState(s, '2026-12-18');
    expect(Object.keys(p.days).sort()).toEqual(['2026-10-20', '2026-12-01']);
    expect(p.days['2026-12-01']).toEqual({ counts: emptyCounts(), seen: [], drafts: ['d1'] });
    expect(windowCounts(p).games).toBe(0);
    expect(seenIds(p).size).toBe(0);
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
