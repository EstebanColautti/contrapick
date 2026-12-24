import { mulberry32 } from '../src/engine/rng';
import { parseMatch, type ParsedMatch } from './parse';
import { host, PLATFORMS, type Cluster } from './regions';
import { DeadlineError, RiotAuthError, type RiotClient } from './riot';

export const MAX_CONSECUTIVE_FAILURES = 20;
const MAX_SEED_FAILURES = 2; // por plataforma
export const MAX_NEW_PER_PLAYER = 10; // por corrida: que nadie muy activo pese de más en los datos

const QUEUE = 'RANKED_SOLO_5x5';
export const CHALLENGER_PATH = `/lol/league/v4/challengerleagues/by-queue/${QUEUE}`;
const APEX = ['CHALLENGER', 'GRANDMASTER', 'MASTER'];
const SEED_PATHS: [tier: string, path: string][] = [
  ['CHALLENGER', CHALLENGER_PATH],
  ['GRANDMASTER', `/lol/league/v4/grandmasterleagues/by-queue/${QUEUE}`],
  ['MASTER', `/lol/league/v4/masterleagues/by-queue/${QUEUE}`],
  ...['EMERALD', 'DIAMOND'].flatMap((tier) =>
    ['I', 'II', 'III', 'IV'].map((division): [string, string] => [tier, `/lol/league/v4/entries/${QUEUE}/${tier}/${division}?page=`]),
  ),
];
// Quien jugó con alguien de Diamante o más está activo y es de un nivel parecido: su lista trae más partidas nuevas
// que la de un jugador al azar. Con los de Esmeralda no, porque se colarían ligas más bajas.
const MATES_OF = [...APEX, 'DIAMOND'];
const MATES = 'compañeros';
// De Diamante y Esmeralda se pide una página al azar entre estas; si la región no llega, la mitad, hasta la 1.
const MAX_PAGE = 16;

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

type Entry = { puuid?: unknown; wins?: unknown; losses?: unknown; inactive?: unknown };
type Seed = [puuid: string, tier: string];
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

  // Maestro y superiores, Diamante y Esmeralda, cada uno en orden al azar según cuánto juega cada quien:
  // así cada partida tiene la misma probabilidad de salir, y no la del jugador que casi no juega.
  const seedPlayers = async (cluster: Cluster, rng: () => number): Promise<Seed[][]> => {
    const players = new Map<string, { tier: string; order: number }>(); // por puuid
    for (const platform of PLATFORMS[cluster]) {
      let failures = 0;
      for (const [tier, path] of SEED_PATHS) {
        try {
          let entries: Entry[] = [];
          const paged = path.endsWith('=');
          for (let page = paged ? 1 + Math.floor(rng() * MAX_PAGE) : 1; page >= 1 && entries.length === 0; page = paged ? page >> 1 : 0) {
            const data = await request<Entry[] | { entries?: Entry[] }>(platform, paged ? path + page : path);
            entries = Array.isArray(data) ? data : (data?.entries ?? []);
          }
          for (const { puuid, wins, losses, inactive } of entries) {
            if (typeof puuid !== 'string' || inactive === true) continue;
            const games = Number(wins) + Number(losses);
            players.set(puuid, { tier, order: Math.log(1 - rng()) / (games > 0 ? games : 1) });
          }
        } catch (e) {
          if (e instanceof Stop) throw e;
          log(`Semillas de ${platform}: ${message(e)}`);
          if (++failures >= MAX_SEED_FAILURES) break;
        }
      }
    }
    const sorted = [...players].sort(([, a], [, b]) => b.order - a.order).map(([puuid, { tier }]): Seed => [puuid, tier]);
    return [APEX, ['DIAMOND'], ['EMERALD']].map((tiers) => sorted.filter(([, tier]) => tiers.includes(tier)));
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

    const rng = mulberry32(o.seed);
    const mates: Seed[] = [];
    const queues = [...(await seedPlayers(cluster, rng)), mates].map((players) => ({ players, at: 0, asked: 10, games: 5 }));
    const done = new Set<string>(); // jugadores ya pedidos; solo en memoria
    for (;;) {
      // Más turnos para la liga que da más partidas nuevas por pedido: las más vistas se van agotando.
      const open = queues.filter((q) => q.at < q.players.length);
      if (open.length === 0) return;
      let turn = rng() * open.reduce((s, q) => s + q.games / q.asked, 0);
      const queue = open.find((q) => (turn -= q.games / q.asked) < 0) ?? open.at(-1)!;
      if (queue.players === mates) { // al azar: los de una misma partida suelen jugar juntos
        const i = queue.at + Math.floor(rng() * (mates.length - queue.at));
        [mates[queue.at], mates[i]] = [mates[i]!, mates[queue.at]!];
      }
      const [puuid, tier] = queue.players[queue.at++]!;
      if (done.has(puuid)) continue;
      done.add(puuid);
      const y = (yields[tier] ??= { ids: 0, details: 0, seen: 0, games: 0 });
      queue.asked++;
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
        queue.asked++;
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
        queue.games++;
        o.onMatch(id, m);
        if (MATES_OF.includes(tier)) mates.push(...playersOf(dto).map((p): Seed => [p, MATES]));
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

const playersOf = (dto: unknown): string[] =>
  (dto as { info: { participants: { puuid?: unknown }[] } }).info.participants.flatMap(({ puuid }) => (typeof puuid === 'string' ? [puuid] : []));

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
