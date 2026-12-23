import type { ChampId, Meta, Role, RoleData, RunePages } from '../src/shared/types';
import { ROLES } from '../src/shared/types';
import type { Counts, WL } from './counts';
import { BASE, getJson } from './ddragon';
import { realSleep } from './rateLimiter';

export type Setup = Required<Pick<Meta, 'runes' | 'spells'>>;

type RuneFile = { id: number; slots: { runes: { id: number; name: string; icon: string }[] }[] }[];

type SpellFile = { data: Record<string, { key: string; name: string; image: { full: string } }> };

const MIN_GAMES = 50;
const KEYSTONE_MIN_RATE = 0.15; // desde aquí una runa clave es una opción y no una rareza
const MIN_RATE = 0.1;

/** Nombres e iconos de runas y hechizos de invocador. */
export async function fetchRunes(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<Setup> {
  const [version] = await getJson<string[]>(`${BASE}/api/versions.json`, fetchFn, sleep);
  const trees = await getJson<RuneFile>(`${BASE}/cdn/${version}/data/es_MX/runesReforged.json`, fetchFn, sleep);
  const { data } = await getJson<SpellFile>(`${BASE}/cdn/${version}/data/es_MX/summoner.json`, fetchFn, sleep);
  return {
    runes: Object.fromEntries(trees.flatMap((t) => t.slots.flatMap((s, i) =>
      s.runes.map(({ id, name, icon }) => [id, { name, icon, row: `${t.id}-${i}` }] as const)))),
    spells: Object.fromEntries(Object.values(data).map(({ key, name, image }) => [key, { name, img: image.full }])),
  };
}

type Group = Map<string, WL>; // opciones entre las que se elige una
const add = (groups: Map<string, Group>, at: string, id: string, g: number, w: number): void => {
  const group = groups.get(at) ?? new Map<string, WL>();
  const [g0, w0] = group.get(id) ?? [0, 0];
  groups.set(at, group.set(id, [g0 + g, w0 + w]));
};

/**
 * Cuánto se aparta el winrate de cada opción del de su grupo, en puntos: efectos al azar con una varianza común a todos
 * los grupos (DerSimonian-Laird). La diferencia entre dos opciones es lo que gana una más que la otra, ya suavizado.
 * Runas y hechizos se eligen antes de jugar: ganar no los cambia, como sí pasa con los ítems.
 */
export function gains(groups: Map<string, Group>): Map<string, Map<string, number>> {
  const noise = ([g]: WL) => 0.25 / g;
  let excess = 0;
  let scale = 0;
  for (const group of groups.values()) {
    const options = [...group.values()];
    const [n, w, sum] = options.reduce(([a, b, c], o) => [a + 1 / noise(o), b + o[1] / o[0] / noise(o), c + noise(o) ** -2], [0, 0, 0] as [number, number, number]);
    excess += options.reduce((s, o) => s + (o[1] / o[0] - w / n) ** 2 / noise(o), 0) - (options.length - 1);
    scale += n - sum / n;
  }
  const spread = scale > 0 ? Math.max(0, excess / scale) : 0;
  return new Map([...groups].map(([at, group]) => {
    const options = [...group];
    const weight = options.map(([, o]) => 1 / (spread + noise(o)));
    const mean = options.reduce((s, [, [g, w]], i) => s + (w / g) * weight[i]!, 0) / weight.reduce((a, b) => a + b, 0);
    return [at, new Map(options.map(([id, [g, w]], i) => [id, Math.round(1000 * spread * weight[i]! * (w / g - mean)) / 10 + 0]))];
  }));
}

/** Por campeón: la página más usada con cada runa clave habitual y sus alternativas, y las parejas de hechizos. */
export function runePages(c: Pick<Counts, 'page' | 'spell'>, { runes, spells }: Setup, known: (id: ChampId) => boolean): Record<Role, NonNullable<RoleData['runes']>> {
  const pages = new Map<string, Group>();
  const rows = new Map<string, Group>(); // las que compiten por un lugar: misma runa clave y misma fila
  for (const [key, [g, w]] of Object.entries(c.page)) {
    const [a, role, page] = key.split('|') as [ChampId, Role, string];
    const [keystone, ...rest] = page.split('-') as [string, ...string[]];
    if (g <= 0 || !known(a) || ![keystone, ...rest].every((id) => runes[id])) continue; // runas de otro parche
    add(pages, `${a}|${role}`, page, g, w);
    for (const id of rest) add(rows, `${a}|${role}|${keystone}|${runes[id]!.row}`, id, g, w);
  }
  const pairs = new Map<string, Group>();
  for (const [key, [g, w]] of Object.entries(c.spell)) {
    const [a, role, ...ids] = key.split('|') as [ChampId, Role, string, string];
    if (g > 0 && known(a) && ids.every((id) => spells[id])) add(pairs, `${a}|${role}`, ids.join('-'), g, w);
  }
  const rowGains = gains(rows);
  const pairGains = gains(pairs);
  const share = (g: number, of: number) => Math.round((g / of) * 100) / 100;

  const out = Object.fromEntries(ROLES.map((r) => [r, {}])) as Record<Role, Record<ChampId, RunePages>>;
  for (const [key, group] of pages) {
    const games = [...group.values()].reduce((s, [g]) => s + g, 0);
    if (games < MIN_GAMES) continue;
    const keystones: Record<string, { games: number; page: string; most: number }> = {};
    for (const [page, [g]] of group) {
      const k = (keystones[page.split('-')[0]!] ??= { games: 0, page, most: 0 });
      k.games += g;
      if (g > k.most) Object.assign(k, { page, most: g });
    }
    const [a, role] = key.split('|') as [ChampId, Role];
    const cast = [...(pairs.get(key) ?? [])].sort(([, x], [, y]) => y[0] - x[0]);
    const casts = cast.reduce((s, [, [g]]) => s + g, 0);
    out[role][a] = {
      pages: Object.entries(keystones).sort(([, x], [, y]) => y.games - x.games)
        .filter(([, k], i) => i === 0 || k.games / games >= KEYSTONE_MIN_RATE)
        .map(([keystone, k]) => [k.page, share(k.games, games), Object.fromEntries(k.page.split('-').slice(1).flatMap((id) => {
          const at = `${key}|${keystone}|${runes[id]!.row}`;
          return [...rows.get(at)!].filter(([other, [g]]) => other === id || g / k.games >= MIN_RATE)
            .map(([other, [g]]) => [other, [share(g, k.games), rowGains.get(at)!.get(other)!]] as const);
        }))]),
      spells: cast.filter(([, [g]], i) => i === 0 || g / casts >= MIN_RATE).map(([id, [g]]) => [id, share(g, casts), pairGains.get(key)!.get(id)!]),
    };
  }
  return out;
}
