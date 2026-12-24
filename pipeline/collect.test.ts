import { describe, expect, it } from 'vitest';
import { collect, MAX_CONSECUTIVE_FAILURES, MAX_NEW_PER_PLAYER, type CollectOptions } from './collect';
import fixture from './fixtures/match.json';
import type { ParsedMatch } from './parse';
import { host, type Cluster } from './regions';
import { DeadlineError, RiotAuthError } from './riot';

interface Fake {
  seeds?: (hostName: string, path: string) => unknown; // por defecto un jugador: "p1"
  ids?: (hostName: string, puuid: string) => unknown;
  match?: (id: string) => unknown;
}

function setup(fake: Fake, opts: Partial<CollectOptions> = {}) {
  const requests: string[] = [];
  const matches: [string, ParsedMatch][] = [];
  const logs: string[] = [];
  const seen = opts.seen ?? new Set<string>();
  const client = {
    async get<T>(h: string, path: string): Promise<T | null> {
      requests.push(`${h}${path}`);
      const byPuuid = /by-puuid\/([^/]+)\/ids/.exec(path);
      const reply = path.includes('/league/')
        ? (fake.seeds ?? (() => [{ puuid: 'p1' }]))(h, path)
        : byPuuid
          ? (fake.ids ?? (() => []))(h, byPuuid[1]!)
          : (fake.match ?? (() => structuredClone(fixture)))(path.split('/').pop()!);
      if (reply instanceof Error) throw reply;
      return reply as T | null;
    },
  };
  const run = () =>
    collect({
      client, clusters: ['sea'], since: 100, until: 200, deadline: Infinity, seed: 1, seen,
      onMatch: (id, m) => void matches.push([id, m]),
      log: (m) => void logs.push(m),
      ...opts,
    });
  const details = () => requests.filter((r) => /\/matches\/[^/]+$/.test(r));
  return { run, requests, details, matches, logs, seen };
}

const many = (n: number, prefix = 'm') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('collect', () => {
  it('asks for seeds, match ids and details on the right hosts', async () => {
    const s = setup({
      seeds: (_h, path) => (path.includes('leagues/') ? { entries: [{ puuid: 'p1' }] } : [{ puuid: 'p2' }]),
      ids: (_h, p) => [`match-${p}`],
    });
    const r = await s.run();
    const oc1 = s.requests.filter((x) => x.startsWith(host('oc1')));
    expect(oc1).toHaveLength(11);
    expect(oc1).toContain(`${host('oc1')}/lol/league/v4/masterleagues/by-queue/RANKED_SOLO_5x5`);
    expect(oc1.filter((x) => /\/EMERALD\/IV\?page=([1-9]|1[0-6])$/.test(x))).toHaveLength(1);
    expect(s.requests).toContain(
      `${host('sea')}/lol/match/v5/matches/by-puuid/p1/ids?queue=420&startTime=100&endTime=200&count=100`,
    );
    expect(s.matches.map(([id]) => id).sort()).toEqual(['match-p1', 'match-p2']);
    expect(r).toEqual({ fetched: 2, skipped: 0, failed: 0, aborted: null });
  });

  it('logs what each tier of seeds gave in each cluster', async () => {
    const s = setup(
      {
        seeds: (h, path) => (h !== host('oc1') ? [] : path.includes('challenger') ? [{ puuid: 'c' }] : path.includes('/EMERALD/II?') ? [{ puuid: 'e' }] : []),
        ids: (_h, p) => (p === 'c' ? ['old', 'c1', 'c2'] : ['old', 'e1', 'gone', 'fails']),
        match: (id) => (id === 'gone' ? null : id === 'fails' ? new Error('503') : id === 'c2' ? { info: { queueId: 440 } } : structuredClone(fixture)),
      },
      { seen: new Set(['old']) },
    );
    await s.run();
    expect([...s.logs].sort()).toEqual([
      'sea, semillas CHALLENGER: 1 pedidos de ids, 2 de detalle, 1 ids ya vistos, 1 partidas nuevas',
      'sea, semillas EMERALD: 1 pedidos de ids, 3 de detalle, 1 ids ya vistos, 1 partidas nuevas',
    ]);
  });

  it('skips ids already seen', async () => {
    const s = setup({ ids: () => ['a', 'b', 'b'] }, { seen: new Set(['a']) });
    await s.run();
    expect(s.matches.map(([id]) => id)).toEqual(['b']);
    expect(s.details()).toHaveLength(1);
  });

  it('takes only the newest unseen games of each player', async () => {
    const s = setup({ ids: () => many(30) }, { seen: new Set(['m0', 'm2']) });
    await s.run();
    expect(MAX_NEW_PER_PLAYER).toBe(10);
    expect(s.matches.map(([id]) => id)).toEqual(many(12).filter((id) => id !== 'm0' && id !== 'm2'));
  });

  it('adds id to seen only after its detail is fetched', async () => {
    const seen = new Set<string>();
    const during: boolean[] = [];
    const s = setup(
      {
        ids: () => ['ok', 'gone', 'fails'],
        match: (id) => {
          during.push(seen.has(id));
          return id === 'ok' ? structuredClone(fixture) : id === 'gone' ? null : new Error('500');
        },
      },
      { seen, onMatch: (id) => void during.push(!seen.has(id)) },
    );
    const r = await s.run();
    expect(during).toEqual([false, false, false, false]);
    expect([...seen]).toEqual(['ok']);
    expect(r).toEqual({ fetched: 1, skipped: 1, failed: 1, aborted: null });
  });

  it('a 5xx-exhausted match is skipped and collection continues', async () => {
    const s = setup({ ids: () => ['a', 'b', 'c'], match: (id) => (id === 'b' ? new Error('503') : structuredClone(fixture)) });
    const r = await s.run();
    expect(s.matches.map(([id]) => id)).toEqual(['a', 'c']);
    expect(r).toMatchObject({ fetched: 2, failed: 1, aborted: null });
  });

  it('stops a cluster after 20 consecutive failures', async () => {
    const s = setup(
      {
        seeds: () => many(5, 'p').map((puuid) => ({ puuid })),
        ids: (h, p) => many(10, `${h === host('sea') ? 'bad' : 'good'}-${p}-`),
        match: (id) => (id.startsWith('bad') ? new Error('503') : structuredClone(fixture)),
      },
      { clusters: ['sea', 'asia'] },
    );
    const r = await s.run();
    expect(MAX_CONSECUTIVE_FAILURES).toBe(20);
    expect(r).toEqual({ fetched: 50, skipped: 0, failed: 20, aborted: null });
  });

  it('a success resets the failure streak', async () => {
    let n = 0;
    const s = setup({
      seeds: () => many(6, 'p').map((puuid) => ({ puuid })),
      ids: (_h, p) => many(10, p),
      match: () => (++n % 20 === 0 ? structuredClone(fixture) : new Error('503')),
    });
    expect(await s.run()).toMatchObject({ fetched: 3, failed: 57 });
  });

  it("a failing platform does not stop its cluster's seeds", async () => {
    const s = setup({
      seeds: (h) => (h === host('vn2') ? [{ puuid: 'p1' }] : new Error('503')),
      ids: () => ['a'],
    });
    const r = await s.run();
    expect(s.matches).toHaveLength(1);
    expect(r).toMatchObject({ fetched: 1, failed: 6 });
    for (const platform of ['oc1', 'sg2', 'tw2']) {
      expect(s.requests.filter((x) => x.startsWith(host(platform)))).toHaveLength(2);
    }
    expect(s.logs.filter((l) => l.startsWith('Semillas'))).toHaveLength(6);
    expect(s.logs[0]).toContain('oc1');
  });

  it('one failed seed request keeps the other seeds of its platform', async () => {
    const s = setup({
      seeds: (h, path) => {
        if (h !== host('oc1')) return [];
        return path.includes('grandmaster') ? new Error('503') : [{ puuid: path.includes('/IV?') ? 'last' : 'first' }];
      },
      ids: (_h, p) => [p],
    });
    const r = await s.run();
    expect(s.requests.filter((x) => x.startsWith(host('oc1')))).toHaveLength(11);
    expect([...s.seen].sort()).toEqual(['first', 'last']);
    expect(r).toMatchObject({ failed: 1 });
  });

  it('two failed seed requests move on to the next platform but keep its players', async () => {
    const s = setup({
      seeds: (h, path) => {
        if (h !== host('oc1')) return [];
        return /grandmaster|EMERALD\/I\?/.test(path) ? new Error('503') : [{ puuid: 'p1' }];
      },
      ids: () => ['a'],
    });
    await s.run();
    expect(s.requests.filter((x) => x.startsWith(host('oc1')))).toHaveLength(4);
    expect(new Set(s.requests.filter((x) => x.startsWith(host('sg2'))).map((x) => x.replace(/page=\d+/, '')))).toHaveProperty('size', 11);
    expect(s.matches).toHaveLength(1);
  });

  it('RiotAuthError stops all clusters and returns what was collected', async () => {
    const all: Cluster[] = ['americas', 'europe', 'asia', 'sea'];
    let n = 0;
    const s = setup(
      { seeds: () => many(50, 'p').map((puuid) => ({ puuid })), ids: (h, p) => many(10, h + p), match: () => (++n > 40 ? new RiotAuthError('403') : structuredClone(fixture)) },
      { clusters: all },
    );
    const r = await s.run();
    expect(r).toEqual({ fetched: 40, skipped: 0, failed: 0, aborted: 'auth' });
    expect(s.matches).toHaveLength(40);
    expect(s.details().length).toBeLessThanOrEqual(40 + all.length);
  });

  it('stops at deadline', async () => {
    const thrown = setup({ ids: () => many(9), match: (id) => (id === 'm3' ? new DeadlineError('x') : structuredClone(fixture)) });
    expect(await thrown.run()).toEqual({ fetched: 3, skipped: 0, failed: 0, aborted: 'deadline' });

    let t = 0;
    const clocked = setup(
      { ids: () => many(9), match: () => ((t += 10), structuredClone(fixture)) },
      { deadline: 50, now: () => t },
    );
    expect(await clocked.run()).toEqual({ fetched: 5, skipped: 0, failed: 0, aborted: 'deadline' });
  });

  it('ignores matches that parse to null but marks them seen', async () => {
    const s = setup({ ids: () => ['a', 'b'], match: (id) => (id === 'a' ? { info: { queueId: 440 } } : structuredClone(fixture)) });
    await s.run();
    expect(s.matches.map(([id]) => id)).toEqual(['b']);
    expect([...s.seen]).toEqual(['a', 'b']);
  });

  it('the order of players depends only on the seed', async () => {
    const order = async (seed: number) => {
      const asked: string[] = [];
      await setup({ seeds: () => many(30, 'p').map((puuid) => ({ puuid })), ids: (_h, p) => (asked.push(p), []) }, { seed }).run();
      return asked;
    };
    const a = await order(1);
    expect(await order(1)).toEqual(a);
    expect(await order(2)).not.toEqual(a);
    expect([...a].sort()).toEqual(many(30, 'p').sort());
  });

  it('a page past the end falls back to an earlier one', async () => {
    const s = setup({ seeds: (_h, path) => (/page=1$/.test(path) ? [{ puuid: path }] : []) });
    await s.run();
    const pages = (h: string) => s.requests.filter((x) => x.startsWith(host(h)) && x.includes('/DIAMOND/II?')).map((x) => Number(x.split('=')[1]));
    const asked = ['oc1', 'sg2', 'tw2', 'vn2'].map(pages);
    for (const p of asked) expect(p).toEqual(p.map((_, i) => p[0]! >> i));
    expect(asked.every((p) => p.at(-1) === 1)).toBe(true);
    expect(asked.some((p) => p.length > 1)).toBe(true);
  });

  it('asks first the players who play more, and never the inactive', async () => {
    const asked: string[] = [];
    const s = setup({
      seeds: (_h, path) => (path.includes('challenger')
        ? many(200, 'p').map((puuid, i) => ({ puuid, wins: i < 100 ? 400 : 5, losses: i < 100 ? 400 : 5, inactive: i === 0 }))
        : []),
      ids: (_h, p) => (asked.push(p), []),
    });
    await s.run();
    expect(asked).toHaveLength(199);
    expect(asked).not.toContain('p0');
    expect(asked.slice(0, 90).filter((p) => Number(p.slice(1)) < 100).length).toBeGreaterThan(80);
  });

  it('also asks whoever played a Diamond or better game, once and without going further', async () => {
    const asked: string[] = [];
    const withPlayers = (id: string) => {
      const dto = structuredClone(fixture) as { info: { participants: object[] } };
      dto.info.participants = dto.info.participants.map((p, i) => ({ ...p, puuid: i === 0 ? id.slice(5) : `${id}-${i}` }));
      return dto;
    };
    const s = setup({
      seeds: (h, path) => (h !== host('oc1') ? [] : path.includes('/DIAMOND/I?') ? [{ puuid: 'd' }] : path.includes('/EMERALD/I?') ? [{ puuid: 'e' }] : []),
      ids: (_h, p) => (asked.push(p), [`game-${p}`]),
      match: withPlayers,
    });
    await s.run();
    const mates = Array.from({ length: 9 }, (_, i) => `game-d-${i + 1}`);
    expect([...asked].sort()).toEqual(['d', 'e', ...mates].sort());
    expect(s.logs).toContain('sea, semillas compañeros: 9 pedidos de ids, 9 de detalle, 0 ids ya vistos, 9 partidas nuevas');
  });

  it('gives more turns to the tier with more new games per request', async () => {
    const asked = { d: 0, m: 0 };
    let n = 0;
    const s = setup({
      seeds: (h, path) => many(400, `${h}-${path}`).map((puuid) => ({ puuid: `${/DIAMOND/.test(path) ? 'd' : /EMERALD/.test(path) ? 'e' : 'm'}${puuid.replace(/\W/g, '')}` })),
      ids: (_h, p) => {
        if (p.startsWith('d')) asked.d++;
        else if (p.startsWith('m')) asked.m++;
        return p.startsWith('m') ? ['old'] : many(10, p);
      },
      match: () => (++n > 3000 ? new DeadlineError('x') : structuredClone(fixture)),
    }, { seen: new Set(['old']) });
    await s.run();
    expect(asked.d).toBeGreaterThan(3 * asked.m);
    expect(asked.m).toBeGreaterThan(0); // no se abandona ninguna
  });

  it('never throws, even if onMatch does', async () => {
    const s = setup({ ids: () => ['a'] }, { onMatch: () => { throw new Error('boom'); } });
    expect(await s.run()).toMatchObject({ fetched: 1 });
    expect(s.logs[0]).toContain('boom');
  });
});
