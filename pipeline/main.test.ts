import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChampInfo } from '../src/shared/types';
import { addMatch, emptyCounts } from './counts';
import fixture from './fixtures/match.json';
import { run, type Deps } from './main';
import { parseMatch } from './parse';
import { DeadlineError, RiotAuthError } from './riot';
import { loadState, saveState, type DayState } from './state';

const KEY = 'RGAPI-secreta';
const START = Date.parse('2026-12-19T23:50:00Z');
const MIN = 60_000;
const IDS = [266, 64, 103, 22, 412, 122, 254, 238, 81, 555];
const champions = Object.fromEntries(IDS.map((n) => [String(n), { id: `C${n}`, name: `C${n}` }])) as Record<string, ChampInfo>;
const exists = (path: string) => stat(path).then(() => true, () => false);

function day(games: number, prefix: string): DayState {
  const counts = emptyCounts();
  const m = parseMatch(structuredClone(fixture))!;
  for (let i = 0; i < games; i++) addMatch(counts, { ...m, blueWin: i % 2 === 0 });
  return { counts, seen: Array.from({ length: games }, (_, i) => `${prefix}${i}`) };
}

describe('run', () => {
  let dir: string;
  let state: string;
  let out: string;
  let logs: string[];
  let env: Record<string, string>;
  let clock: number;
  let waits: number[];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'contrapick-main-'));
    state = join(dir, 'state.json.gz');
    out = join(dir, 'out');
    logs = [];
    env = { RIOT_API_KEY: KEY, GITHUB_OUTPUT: join(dir, 'output'), GITHUB_STEP_SUMMARY: join(dir, 'summary') };
    clock = START;
    waits = [];
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const args = (...extra: string[]) => ['--state', state, '--out', out, '--budget-min', '600', ...extra];
  const summary = () => readFile(env.GITHUB_STEP_SUMMARY!, 'utf8');

  // Solo americas tiene jugadores; `match` recibe el número de detalle pedido, desde 1.
  function deps(total: number, match: (n: number) => unknown = () => structuredClone(fixture)): Deps & { calls: string[] } {
    const calls: string[] = [];
    let n = 0;
    return {
      calls,
      now: () => clock,
      log: (m) => void logs.push(m),
      sleep: async (ms) => void waits.push(ms),
      champions: async () => ({ version: '16.24.1', champions, tags: {} }),
      items: async () => ({ '3075': ['antiHeal'] }),
      finished: async () => new Set(['3075']),
      buildItems: async () => ({ '3075': { name: 'Cota de espinas', cats: ['antiHeal', 'armor'] } }),
      runes: async () => ({ runes: {}, spells: {} }),
      createClient: () => ({
        async get<T>(h: string, path: string): Promise<T | null> {
          calls.push(`${h}${path}`);
          if (path.includes('/league/')) return (h.startsWith('na1') ? [{ puuid: 'p' }] : []) as T;
          if (path.includes('/by-puuid/')) return Array.from({ length: total }, (_, i) => `NEW_${i + 1}`) as T;
          const reply = await match(++n);
          if (reply instanceof Error) throw reply;
          return reply as T | null;
        },
      }),
    };
  }

  it('missing key exits 1 without calling the API', async () => {
    const d = deps(3);
    for (const key of [undefined, '', '  ']) {
      expect(await run(args(), { ...env, RIOT_API_KEY: key }, d)).toBe(1);
    }
    expect(d.calls).toEqual([]);
    expect(logs[0]).toContain('falta RIOT_API_KEY');
    expect(await exists(state)).toBe(false);
  });

  it.each([
    ['no --state', ['--out', 'x', '--budget-min', '5'], '--state'],
    ['no --out', ['--state', 'x', '--budget-min', '5'], '--out'],
    ['no --budget-min', ['--state', 'x', '--out', 'x'], '--budget-min'],
    ['text in --budget-min', ['--state', 'x', '--out', 'x', '--budget-min', 'abc'], '--budget-min'],
    ['zero --budget-min', ['--state', 'x', '--out', 'x', '--budget-min', '0'], '--budget-min'],
    ['text in --budget-min with --publish-only', ['--state', 'x', '--out', 'x', '--budget-min', 'abc', '--publish-only'], '--budget-min'],
    ['unknown option', ['--nope'], '--nope'],
  ])('bad arguments exit 1: %s', async (_name, argv, text) => {
    const d = deps(3);
    expect(await run(argv, env, d)).toBe(1);
    expect(d.calls).toEqual([]);
    expect(logs.join('\n')).toContain(text);
  });

  it('a rejected key on the probe call exits 1 without touching state', async () => {
    const d = deps(3);
    d.createClient = () => ({ get: async () => { throw new RiotAuthError('403'); } });
    expect(await run(args(), env, d)).toBe(1);
    expect(logs.join('\n')).toMatch(/permiso|vencida/);
    expect(await exists(state)).toBe(false);
    expect(await exists(env.GITHUB_OUTPUT!)).toBe(false);
  });

  it('another probe error does not stop the run', async () => {
    const d = deps(2);
    const real = d.createClient!(KEY, 0);
    let first = true;
    d.createClient = () => ({
      get: <T,>(h: string, path: string) => {
        if (!first) return real.get<T>(h, path);
        first = false;
        return Promise.reject(new Error('503'));
      },
    });
    expect(await run(args(), env, d)).toBe(0);
    expect((await loadState(state)).days['2026-12-19|16.24']?.counts.games).toBe(2);
  });

  it('saves partial state on RiotAuthError', async () => {
    const d = deps(10, (n) => (n > 4 ? new RiotAuthError('403') : structuredClone(fixture)));
    expect(await run(args(), env, d)).toBe(0);
    const s = await loadState(state);
    expect(s.days['2026-12-19|16.24']?.counts.games).toBe(4);
    expect(s.days['2026-12-19|16.24']?.seen).toEqual(['NEW_1', 'NEW_2', 'NEW_3', 'NEW_4']);
    expect(await readFile(env.GITHUB_OUTPUT!, 'utf8')).toBe('saved=true\n');
    expect(await summary()).toContain('auth');
    expect(await readdir(dir)).not.toContain('state.json.gz.tmp');
  });

  it('stopping at the deadline also saves and exits 0', async () => {
    const d = deps(10, (n) => (n > 2 ? new DeadlineError('x') : structuredClone(fixture)));
    expect(await run(args(), env, d)).toBe(0);
    expect((await loadState(state)).days['2026-12-19|16.24']?.counts.games).toBe(2);
  });

  it('checkpoint is written during long runs, without double counting', async () => {
    await saveState(state, { version: 1, days: { '2026-12-19': day(2, 'OLD_'), '2026-12-19|16.24': day(3, 'TODAY_') } });
    const during: number[] = [];
    const d = deps(4, async () => {
      // Cada detalle tarda 31 min: el punto de guardado de la partida anterior ya debe existir.
      const saved = () => logs.filter((l) => l.startsWith('Guardado')).length;
      while (saved() < during.length) await new Promise((resolve) => setImmediate(resolve));
      during.push((await loadState(state)).days['2026-12-19|16.24']!.counts.games);
      clock += 31 * MIN;
      return structuredClone(fixture);
    });
    expect(await run(args(), env, d)).toBe(0);
    expect(during).toEqual([3, 4, 5, 6]);
    const s = await loadState(state);
    expect(Object.keys(s.days)).toEqual(['2026-12-19', '2026-12-19|16.24']); // terminó el día 20
    expect(s.days['2026-12-19|16.24']?.counts.games).toBe(7);
    expect(s.days['2026-12-19|16.24']?.seen).toEqual(['TODAY_0', 'TODAY_1', 'TODAY_2', 'NEW_1', 'NEW_2', 'NEW_3', 'NEW_4']);
    expect(s.days['2026-12-19']).toEqual(day(2, 'OLD_'));
    expect(s.days['2026-12-19|16.24']?.drafts).toEqual(Array(4).fill('266,64,103,22,412,122,254,238,81,555,1'));
    expect(await readFile(env.GITHUB_OUTPUT!, 'utf8')).toBe('saved=true\n');
  });

  it('the log of a save counts what it wrote, not what arrived meanwhile', async () => {
    const d = deps(4, () => {
      clock += 31 * MIN;
      return structuredClone(fixture);
    });
    expect(await run(args(), env, d)).toBe(0);
    expect(logs.find((l) => l.startsWith('Guardado'))).toMatch(/^Guardado: 1 partidas nuevas/);
  });

  it('files each game under its own date and patch, and discarded ids under the date of the run', async () => {
    const game = (created: string, gameVersion: string) => {
      const d = structuredClone(fixture);
      Object.assign(d.info, { gameCreation: Date.parse(created), gameVersion });
      return d;
    };
    await saveState(state, { version: 1, days: { '2026-12-18|16.24': day(2, 'OLD_') } });
    const replies = [
      game('2026-12-18T23:50:00Z', '16.24.1'), game('2026-12-19T00:10:00Z', '16.24.1'),
      game('2026-12-19T09:00:00Z', '17.1.1'), { info: { queueId: 440 } },
    ];
    // Un punto de guardado tras cada partida: nada debe contarse dos veces.
    const d = deps(4, (n) => {
      clock += 31 * MIN;
      return replies[n - 1];
    });
    expect(await run(args(), env, d)).toBe(0);
    const { days } = await loadState(state);
    expect(Object.fromEntries(Object.entries(days).map(([k, v]) => [k, [v.counts.games, v.counts.patch, v.seen]]))).toEqual({
      '2026-12-18|16.24': [3, '16.24', ['OLD_0', 'OLD_1', 'NEW_1']],
      '2026-12-19|16.24': [1, '16.24', ['NEW_2']],
      '2026-12-19|17.1': [1, '17.1', ['NEW_3']],
      '2026-12-19': [0, '', ['NEW_4']],
    });
    expect(days['2026-12-18|16.24']!.drafts).toHaveLength(1);
    // Otra corrida no vuelve a pedir ninguna, tampoco la descartada.
    const again = deps(4);
    clock = START;
    expect(await run(args(), env, again)).toBe(0);
    expect(again.calls.filter((c) => /\/matches\/NEW_/.test(c))).toEqual([]);
    expect(await loadState(state)).toEqual({ version: 1, days });
  });

  it('skips ids of previous days and asks only for the last 24 h', async () => {
    await saveState(state, { version: 1, days: { '2026-12-18': { counts: emptyCounts(), seen: ['NEW_1'] } } });
    const d = deps(3);
    await run(args(), env, d);
    expect((await loadState(state)).days['2026-12-19|16.24']?.seen).toEqual(['NEW_2', 'NEW_3']);
    const end = START / 1000;
    expect(d.calls.find((c) => c.includes('by-puuid'))).toContain(`startTime=${end - 7 * 86_400}&endTime=${end}&`);
  });

  it('exits 1 when the state cannot be saved', async () => {
    await mkdir(`${state}.tmp`);
    expect(await run(args(), env, deps(2))).toBe(1);
    expect(waits).toHaveLength(2);
    expect(await exists(env.GITHUB_OUTPUT!)).toBe(false);
  });

  it('retries the final save', async () => {
    await mkdir(`${state}.tmp`);
    const d = deps(2);
    d.sleep = async (ms) => {
      waits.push(ms);
      if (waits.length === 2) await rmdir(`${state}.tmp`);
    };
    expect(await run(args(), env, d)).toBe(0);
    expect(waits).toHaveLength(2);
    expect((await loadState(state)).days['2026-12-19|16.24']?.counts.games).toBe(2);
    expect(await readFile(env.GITHUB_OUTPUT!, 'utf8')).toBe('saved=true\n');
  });

  it('logs the summary when its file cannot be written', async () => {
    await mkdir(env.GITHUB_STEP_SUMMARY!);
    expect(await run(args(), env, deps(2))).toBe(0);
    expect(logs.join('\n')).toContain('fetched: 2');
    await mkdir(`${state}.tmp`);
    expect(await run(args(), env, deps(2))).toBe(1);
  });

  it('a corrupt state exits 1 and is left as it was', async () => {
    await writeFile(state, 'roto');
    expect(await run(args(), env, deps(2))).toBe(1);
    expect(await readFile(state, 'utf8')).toBe('roto');
  });

  it('reports the time backtest and publishes', async () => {
    await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
    expect(await run(args(), env, deps(5))).toBe(0);
    expect((await readdir(out)).sort()).toEqual([
      'meta.json', 'role-BOTTOM.json', 'role-JUNGLE.json', 'role-MIDDLE.json', 'role-TOP.json', 'role-UTILITY.json',
    ]);
    const meta = await readFile(join(out, 'meta.json'), 'utf8');
    expect(JSON.parse(meta)).toMatchObject({ games: 1005, ddragon: '16.24.1', patch: '16.24' });
    expect(meta).not.toContain('\n');
    expect(JSON.parse(await readFile(join(out, 'role-TOP.json'), 'utf8')).role).toBe('TOP');
    const text = await summary();
    for (const t of ['Sin validación por tiempo: ningún día con 5000', 'fetched', 'failed', 'aborted', 'role-TOP.json']) expect(text).toContain(t);
    expect(text + logs.join('\n')).not.toContain(KEY);
  });

  it('runs the backtest after the published files are written', async () => {
    await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
    const d = deps(5);
    const published: boolean[] = [];
    d.champions = async () => {
      published.push(await exists(join(out, 'meta.json')));
      return { version: '16.24.1', champions, tags: {} };
    };
    expect(await run(args(), env, d)).toBe(0);
    expect(published.at(-1)).toBe(true); // la última consulta es la del banco
  });

  it('learns from expired days before deleting them, and keeps them while it cannot learn', async () => {
    const counts = { ...emptyCounts(), games: 1, patch: '16.20' };
    const old = { counts, seen: [], drafts: ['1,2,3,4,5,6,7,8,9,10,1'] };
    const key = '2026-09-01|16.20';
    await saveState(state, { version: 1, days: { [key]: old } });
    const d = deps(1);
    expect(await run(args(), env, { ...d, champions: async () => { throw new Error('sin red'); } })).toBe(0);
    let s = await loadState(state);
    expect(s.days[key]).toEqual(old);
    expect(s.learned).toBeUndefined();
    await run(args(), env, deps(1));
    s = await loadState(state);
    expect(s.days[key]).toBeUndefined();
    expect(s.learned![0]!.drafts).toBe(1);
  });

  it('a Data Dragon failure does not lose the collected state', async () => {
    await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
    const d = deps(5);
    d.champions = async () => { throw new Error('sin red'); };
    expect(await run(args(), env, d)).toBe(0);
    expect((await loadState(state)).days['2026-12-19|16.24']?.counts.games).toBe(5);
    expect(await summary()).toContain('sin red');
  });

  it('without the items or runes to recommend it still publishes, and does not validate', async () => {
    await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
    const d = deps(5);
    d.buildItems = async () => { throw new Error('sin red'); };
    d.runes = async () => { throw new Error('sin red'); };
    expect(await run(args(), env, d)).toBe(0);
    const meta = JSON.parse(await readFile(join(out, 'meta.json'), 'utf8'));
    expect([meta.items, meta.runes]).toEqual([undefined, undefined]);
    expect(await summary()).toContain('Sin validación por tiempo: sin red');
  });

  describe('--publish-only', () => {
    it('empty window publishes nothing', async () => {
      await mkdir(out);
      for (const f of ['meta.json', 'role-TOP.json']) await writeFile(join(out, f), '{}');
      const d = deps(3);
      expect(await run(args('--publish-only'), env, d)).toBe(1);
      expect(await exists(out)).toBe(false);
      expect(logs.join('\n')).toContain('sin datos suficientes');
      expect(d.calls).toEqual([]);
      expect(await exists(state)).toBe(false);
    });

    it('never deletes files that are not its own', async () => {
      await mkdir(join(out, 'sub'), { recursive: true });
      for (const f of ['meta.json', 'role-TOP.json', 'role-play.json', 'notas.txt']) await writeFile(join(out, f), 'x');
      expect(await run(args('--publish-only'), env, deps(0))).toBe(1);
      expect((await readdir(out)).sort()).toEqual(['notas.txt', 'role-play.json', 'sub']);
    });

    it('publishes without key or budget', async () => {
      await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
      const before = await readFile(state);
      const d = deps(3);
      expect(await run(['--state', state, '--out', out, '--publish-only'], {}, d)).toBe(0);
      expect(await exists(join(out, 'meta.json'))).toBe(true);
      expect(d.calls).toEqual([]);
      expect(await readFile(state)).toEqual(before);
    });

    it('--ai travels inside meta.json; a missing file stops the publication', async () => {
      await saveState(state, { version: 1, days: { '2026-12-18': day(1000, 'OLD_') } });
      const file = `${state}.ai.json`;
      await writeFile(file, '{"games":7}');
      expect(await run(args('--publish-only', '--ai', file), env, deps(0))).toBe(0);
      expect(JSON.parse(await readFile(join(out, 'meta.json'), 'utf8')).ai).toEqual({ games: 7 });
      expect(await run(args('--publish-only', '--ai', `${file}.no`), env, deps(0))).toBe(1);
    });

    it('data older than the window is not published', async () => {
      await saveState(state, { version: 1, days: { '2026-12-01': day(1000, 'OLD_') } });
      expect(await run(args('--publish-only'), env, deps(0))).toBe(1);
      expect(await exists(out)).toBe(false);
    });
  });
});
