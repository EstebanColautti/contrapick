import type { ChampId, ChampInfo } from '../src/shared/types';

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

export async function getJson<T>(url: string, fetchFn: typeof fetch): Promise<T> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Data Dragon: ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchChampions(fetchFn: typeof fetch = fetch): Promise<{
  version: string;
  champions: Record<ChampId, ChampInfo>;
  tags: Record<ChampId, string[]>;
}> {
  const [version] = await getJson<string[]>(`${BASE}/api/versions.json`, fetchFn);
  if (!version) throw new Error('Data Dragon: sin versiones');
  const { data } = await getJson<ChampionFile>(`${BASE}/cdn/${version}/data/es_MX/championFull.json`, fetchFn);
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
