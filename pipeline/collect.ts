import { mulberry32 } from '../src/engine/rng';
import { parseMatch, type ParsedMatch } from './parse';
import { host, PLATFORMS, type Cluster } from './regions';
import { DeadlineError, RiotAuthError, type RiotClient } from './riot';

export const MAX_CONSECUTIVE_FAILURES = 20;
const MAX_SEED_FAILURES = 2; // por plataforma

const QUEUE = 'RANKED_SOLO_5x5';
export const CHALLENGER_PATH = `/lol/league/v4/challengerleagues/by-queue/${QUEUE}`;
const SEED_PATHS = [
  CHALLENGER_PATH,
  `/lol/league/v4/grandmasterleagues/by-queue/${QUEUE}`,
  `/lol/league/v4/masterleagues/by-queue/${QUEUE}`,
  ...['EMERALD', 'DIAMOND'].flatMap((tier) =>
    ['I', 'II', 'III', 'IV'].map((division) => `/lol/league/v4/entries/${QUEUE}/${tier}/${division}?page=1`),
  ),
];

export interface CollectOptions {
  client: Pick<RiotClient, 'get'>;
  clusters: Cluster[];
  since: number; // epoch en segundos
  until: number;
  deadline: number; // epoch ms
  seed: number;
  seen: Set<string>;
  onMatch: (id: string, m: ParsedMatch) => void;
  now?: () => number;
  log?: (message: string) => void;
}
export interface CollectResult {
  fetched: number; // detalles obtenidos, incluidos los que parseMatch rechaza
  skipped: number; // detalles con 404
  failed: number;
  aborted: null | 'auth' | 'deadline';
}

type Entry = { puuid?: unknown };
class Stop extends Error {}

export async function collect(o: CollectOptions): Promise<CollectResult> {
  const { now = Date.now, log = console.warn } = o;
  const result: CollectResult = { fetched: 0, skipped: 0, failed: 0, aborted: null };

  const request = async <T>(routing: string, path: string): Promise<T | null> => {
    if (now() >= o.deadline) result.aborted ??= 'deadline';
    if (result.aborted) throw new Stop();
    try {
      return await o.client.get<T>(host(routing), path);
    } catch (e) {
      if (e instanceof RiotAuthError) result.aborted ??= 'auth';
      else if (e instanceof DeadlineError) result.aborted ??= 'deadline';
      else {
        result.failed++;
        throw e;
      }
      throw new Stop();
    }
  };

  const seedPlayers = async (cluster: Cluster): Promise<string[]> => {
    const puuids = new Set<string>();
    for (const platform of PLATFORMS[cluster]) {
      let failures = 0;
      for (const path of SEED_PATHS) {
        try {
          const data = await request<Entry[] | { entries?: Entry[] }>(platform, path);
          const entries = Array.isArray(data) ? data : (data?.entries ?? []);
          for (const { puuid } of entries) if (typeof puuid === 'string') puuids.add(puuid);
        } catch (e) {
          if (e instanceof Stop) throw e;
          log(`Semillas de ${platform}: ${message(e)}`);
          if (++failures >= MAX_SEED_FAILURES) break;
        }
      }
    }
    return shuffle([...puuids], mulberry32(o.seed));
  };

  const runCluster = async (cluster: Cluster): Promise<void> => {
    let streak = 0;
    // undefined = el pedido falló y se salta
    const attempt = async <T>(path: string): Promise<T | null | undefined> => {
      try {
        const data = await request<T>(cluster, path);
        streak = 0;
        return data;
      } catch (e) {
        if (e instanceof Stop) throw e;
        if (++streak >= MAX_CONSECUTIVE_FAILURES) throw new Error(`${streak} fallas seguidas, la última: ${message(e)}`);
        return undefined;
      }
    };

    for (const puuid of await seedPlayers(cluster)) {
      const ids = await attempt<string[]>(
        `/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=420&startTime=${o.since}&endTime=${o.until}&count=100`,
      );
      for (const id of ids ?? []) {
        if (o.seen.has(id)) continue;
        const dto = await attempt<unknown>(`/lol/match/v5/matches/${id}`);
        if (dto === undefined) continue;
        if (dto === null) {
          result.skipped++;
          continue;
        }
        result.fetched++;
        o.seen.add(id);
        const m = parseMatch(dto);
        if (m) o.onMatch(id, m);
      }
    }
  };

  await Promise.all(
    o.clusters.map((c) =>
      runCluster(c).catch((e: unknown) => {
        if (!(e instanceof Stop)) log(`Se detiene ${c}: ${message(e)}`);
      }),
    ),
  );
  return result;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function shuffle<T>(list: T[], rng: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}
