import { mulberry32 } from '../src/engine/rng';
import { parseMatch, type ParsedMatch } from './parse';
import { host, PLATFORMS, type Cluster } from './regions';
import { DeadlineError, RiotAuthError, type RiotClient } from './riot';

export const MAX_CONSECUTIVE_FAILURES = 20;
const MAX_SEED_FAILURES = 2; // por plataforma
export const MAX_NEW_PER_PLAYER = 10; // por corrida: que nadie muy activo pese de más en los datos

const QUEUE = 'RANKED_SOLO_5x5';
export const CHALLENGER_PATH = `/lol/league/v4/challengerleagues/by-queue/${QUEUE}`;
const SEED_PATHS: [tier: string, path: string][] = [
  ['CHALLENGER', CHALLENGER_PATH],
  ['GRANDMASTER', `/lol/league/v4/grandmasterleagues/by-queue/${QUEUE}`],
  ['MASTER', `/lol/league/v4/masterleagues/by-queue/${QUEUE}`],
  ...['EMERALD', 'DIAMOND'].flatMap((tier) =>
    ['I', 'II', 'III', 'IV'].map((division): [string, string] => [tier, `/lol/league/v4/entries/${QUEUE}/${tier}/${division}?page=1`]),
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
interface Yield { ids: number; details: number; seen: number; games: number }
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

  const seedPlayers = async (cluster: Cluster): Promise<[puuid: string, tier: string][]> => {
    const tiers = new Map<string, string>(); // por puuid
    for (const platform of PLATFORMS[cluster]) {
      let failures = 0;
      for (const [tier, path] of SEED_PATHS) {
        try {
          const data = await request<Entry[] | { entries?: Entry[] }>(platform, path);
          const entries = Array.isArray(data) ? data : (data?.entries ?? []);
          for (const { puuid } of entries) if (typeof puuid === 'string') tiers.set(puuid, tier);
        } catch (e) {
          if (e instanceof Stop) throw e;
          log(`Semillas de ${platform}: ${message(e)}`);
          if (++failures >= MAX_SEED_FAILURES) break;
        }
      }
    }
    return shuffle([...tiers], mulberry32(o.seed));
  };

  const runCluster = async (cluster: Cluster, yields: Record<string, Yield>): Promise<void> => {
    const streak = { ids: 0, detail: 0 }; // aparte: las listas que responden no deben ocultar que fallan los detalles
    // undefined = el pedido falló y se salta
    const attempt = async <T>(kind: keyof typeof streak, path: string): Promise<T | null | undefined> => {
      try {
        const data = await request<T>(cluster, path);
        streak[kind] = 0;
        return data;
      } catch (e) {
        if (e instanceof Stop) throw e;
        if (++streak[kind] >= MAX_CONSECUTIVE_FAILURES) throw new Error(`${streak[kind]} fallas seguidas, la última: ${message(e)}`);
        return undefined;
      }
    };

    for (const [puuid, tier] of await seedPlayers(cluster)) {
      const y = (yields[tier] ??= { ids: 0, details: 0, seen: 0, games: 0 });
      const ids = await attempt<string[]>(
        'ids',
        `/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=420&startTime=${o.since}&endTime=${o.until}&count=100`,
      );
      y.ids++;
      let asked = 0;
      for (const id of ids ?? []) { // de la más nueva a la más vieja
        if (o.seen.has(id)) {
          y.seen++;
          continue;
        }
        if (asked++ >= MAX_NEW_PER_PLAYER) break;
        const dto = await attempt<unknown>('detail', `/lol/match/v5/matches/${id}`);
        y.details++;
        if (dto === undefined) continue;
        if (dto === null) {
          result.skipped++;
          continue;
        }
        result.fetched++;
        o.seen.add(id);
        const m = parseMatch(dto);
        if (!m) continue;
        y.games++;
        o.onMatch(id, m);
      }
    }
  };

  await Promise.all(
    o.clusters.map(async (c) => {
      const yields: Record<string, Yield> = {};
      await runCluster(c, yields).catch((e: unknown) => {
        if (!(e instanceof Stop)) log(`Se detiene ${c}: ${message(e)}`);
      });
      for (const [tier, y] of Object.entries(yields)) {
        log(`${c}, semillas ${tier}: ${y.ids} pedidos de ids, ${y.details} de detalle, ${y.seen} ids ya vistos, ${y.games} partidas nuevas`);
      }
    }),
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
