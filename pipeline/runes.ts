import type { ChampId, Meta, Role, RoleData, RunePages } from '../src/shared/types';
import { ROLES } from '../src/shared/types';
import type { Counts } from './counts';
import { BASE, getJson } from './ddragon';
import { realSleep } from './rateLimiter';

type RuneFile = { id: number; slots: { runes: { id: number; name: string; icon: string }[] }[] }[];

const MIN_GAMES = 50;
const KEYSTONE_MIN_RATE = 0.15; // desde aquí una runa clave es una opción y no una rareza
const RUNE_MIN_RATE = 0.1;

export async function fetchRunes(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<NonNullable<Meta['runes']>> {
  const [version] = await getJson<string[]>(`${BASE}/api/versions.json`, fetchFn, sleep);
  const trees = await getJson<RuneFile>(`${BASE}/cdn/${version}/data/es_MX/runesReforged.json`, fetchFn, sleep);
  return Object.fromEntries(trees.flatMap((t) => t.slots.flatMap((s, i) =>
    s.runes.map(({ id, name, icon }) => [id, { name, icon, row: `${t.id}-${i}` }] as const))));
}

/** Por campeón: la página más usada con cada runa clave habitual y cuánto se usa cada una de las demás runas. */
export function runePages(c: Pick<Counts, 'page'>, runes: NonNullable<Meta['runes']>, known: (id: ChampId) => boolean): Record<Role, NonNullable<RoleData['runes']>> {
  const own = new Map<string, [page: string, games: number][]>();
  for (const [key, [g]] of Object.entries(c.page)) {
    const [a, role, page] = key.split('|') as [ChampId, Role, string];
    if (!known(a) || !page.split('-').every((id) => runes[id])) continue; // runas de otro parche
    const k = `${a}|${role}`;
    own.set(k, [...(own.get(k) ?? []), [page, g]]);
  }
  const out = Object.fromEntries(ROLES.map((r) => [r, {}])) as Record<Role, Record<ChampId, RunePages>>;
  for (const [key, list] of own) {
    const games = list.reduce((s, [, g]) => s + g, 0);
    if (games < MIN_GAMES) continue;
    const best: Record<string, [page: string, games: number]> = {};
    const used: Record<string, number> = {};
    for (const [page, g] of list) {
      const [keystone, ...rest] = page.split('-') as [string, ...string[]];
      if (g > (best[keystone]?.[1] ?? 0)) best[keystone] = [page, g];
      for (const id of [keystone, ...rest]) used[id] = (used[id] ?? 0) + g;
    }
    const rate = (id: string) => Math.round((used[id]! / games) * 100) / 100;
    const isKeystone = (id: string) => runes[id]!.row.endsWith('-0');
    const keystones = Object.keys(best).sort((x, y) => used[y]! - used[x]!);
    const [a, role] = key.split('|') as [ChampId, Role];
    out[role][a] = {
      pages: keystones.filter((k, i) => i === 0 || rate(k) >= KEYSTONE_MIN_RATE).map((k) => [best[k]![0], rate(k)]),
      used: Object.fromEntries(Object.keys(used).filter((id) => !isKeystone(id) && rate(id) >= RUNE_MIN_RATE).map((id) => [id, rate(id)])),
    };
  }
  return out;
}
