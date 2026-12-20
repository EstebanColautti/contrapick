import type { ChampId, ChampInfo } from '../src/shared/types';

const BASE = 'https://ddragon.leagueoflegends.com';

interface ChampionFile {
  data: Record<string, { key: string; id: string; name: string; tags: string[] }>;
}

async function getJson<T>(url: string, fetchFn: typeof fetch): Promise<T> {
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
  const { data } = await getJson<ChampionFile>(`${BASE}/cdn/${version}/data/es_MX/champion.json`, fetchFn);
  const champions: Record<ChampId, ChampInfo> = {};
  const tags: Record<ChampId, string[]> = {};
  for (const c of Object.values(data)) {
    champions[c.key] = { id: c.id, name: c.name };
    tags[c.key] = c.tags;
  }
  return { version, champions, tags };
}
