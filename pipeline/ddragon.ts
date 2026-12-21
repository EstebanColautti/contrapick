import type { ChampId, ChampInfo } from '../src/shared/types';
import { realSleep } from './rateLimiter';

export const BASE = 'https://ddragon.leagueoflegends.com';

interface Ability { name: string; image: { full: string } }
interface ChampionFile {
  data: Record<string, {
    key: string; id: string; name: string; tags: string[];
    stats: { attackrange: number };
    passive: Ability;
    spells: [Ability, Ability, Ability, Ability];
  }>;
}

const ability = ({ name, image }: Ability) => ({ name, img: image.full });

const ATTEMPTS = 3;
const RETRY_WAIT_MS = 2_000;

/** Reintenta errores de red, 429 y 5xx (2 s, luego 4 s); otro 4xx falla de inmediato. */
export async function getJson<T>(url: string, fetchFn: typeof fetch, sleep = realSleep): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(RETRY_WAIT_MS * (attempt - 1));
    let res: Response;
    try {
      res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return (await res.json()) as T; // un cuerpo cortado también se reintenta
    } catch (e) {
      last = e;
      continue;
    }
    last = new Error(`Data Dragon: ${res.status}`);
    if (res.status < 500 && res.status !== 429) throw last;
  }
  throw last;
}

export async function fetchChampions(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<{
  version: string;
  champions: Record<ChampId, ChampInfo>;
  tags: Record<ChampId, string[]>;
}> {
  const [version] = await getJson<string[]>(`${BASE}/api/versions.json`, fetchFn, sleep);
  if (!version) throw new Error('Data Dragon: sin versiones');
  const { data } = await getJson<ChampionFile>(`${BASE}/cdn/${version}/data/es_MX/championFull.json`, fetchFn, sleep);
  const champions: Record<ChampId, ChampInfo> = {};
  const tags: Record<ChampId, string[]> = {};
  for (const c of Object.values(data)) {
    const [Q, W, E, R] = c.spells;
    champions[c.key] = {
      id: c.id,
      name: c.name,
      range: c.stats.attackrange,
      abilities: { P: ability(c.passive), Q: ability(Q), W: ability(W), E: ability(E), R: ability(R) },
    };
    tags[c.key] = c.tags;
  }
  return { version, champions, tags };
}
