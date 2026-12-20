import { MIN_GAMES } from '../src/engine/config';
import { ROLES, type ChampId, type ChampInfo, type Meta, type Role, type RoleData } from '../src/shared/types';
import type { Counts, WL } from './counts';

export const BASE_K = 150;
export const PAIR_MIN_GAMES = 20;
export const MIN_PUBLISH_GAMES = 1000;
export const K_RANGE: [number, number] = [100, 20_000];

export function smoothedWr(g: number, w: number, k: number = BASE_K): number {
  return (w + 0.5 * k) / (g + k);
}

export function shrink(g: number, k: number): number {
  return g / (g + k);
}

// El ruido de un par es 0.25/g; τ² es la varianza del efecto real que queda al restarlo.
export function estimateK(pairs: { g: number; d: number }[]): number {
  let sumG = 0;
  let sumGD2 = 0;
  for (const { g, d } of pairs) {
    sumG += g;
    sumGD2 += g * d * d;
  }
  if (sumG === 0) return K_RANGE[1];
  const tau2 = Math.max(1e-6, (sumGD2 - 0.25 * pairs.length) / sumG);
  return Math.min(K_RANGE[1], Math.max(K_RANGE[0], 0.25 / tau2));
}

type Table = 'lane' | 'vs' | 'syn';

export interface PublishReport {
  games: number;
  K: Record<Table, number>;
  entries: Record<Table, number>;
  synByRolePair: Record<string, number>;
}

interface Pair { table: Table; role: Role; a: ChampId; b: ChampId; roleB?: Role; g: number; d: number }

const round1 = (x: number): number => Math.round(x * 10) / 10 + 0; // +0 evita -0

export function buildPublished(
  c: Counts,
  champions: Record<ChampId, ChampInfo>,
  ddragon: string,
  generated: string,
): { meta: Meta; roles: Record<Role, RoleData>; report: PublishReport } {
  const known = (id: string) => Object.hasOwn(champions, id);
  const empty = <T>(): Record<Role, Record<string, T>> =>
    Object.fromEntries(ROLES.map((r) => [r, {}])) as Record<Role, Record<string, T>>;

  const pick = empty<number>();
  const gamesInRole = empty<number>();
  const roles = Object.fromEntries(
    ROLES.map((r) => [r, { role: r, base: {}, lane: {}, vs: {}, syn: {} } satisfies RoleData]),
  ) as Record<Role, RoleData>;

  const champ = new Map<string, WL>();
  const allRoles = new Map<ChampId, WL>();
  for (const [key, [g, w]] of Object.entries(c.champ)) {
    const [a, r] = key.split('|') as [ChampId, Role];
    if (!known(a) || g <= 0) continue;
    champ.set(key, [g, w]);
    const t = allRoles.get(a) ?? [0, 0];
    allRoles.set(a, [t[0] + g, t[1] + w]);
    pick[r][a] = c.games > 0 ? g / c.games : 0;
    gamesInRole[r][a] = g;
    roles[r].base[a] = round1((smoothedWr(g, w) - 0.5) * 100);
  }
  const wrRole = (a: ChampId, r: Role) => {
    const e = champ.get(`${a}|${r}`);
    return e ? smoothedWr(e[0], e[1]) : smoothedWr(0, 0);
  };
  const wrAll = (a: ChampId) => {
    const e = allRoles.get(a);
    return e ? smoothedWr(e[0], e[1]) : smoothedWr(0, 0);
  };

  const pairs: Pair[] = [];
  for (const table of ['lane', 'vs', 'syn'] as const) {
    for (const [key, [g, w]] of Object.entries(c[table])) {
      if (g < PAIR_MIN_GAMES) continue;
      const parts = key.split('|');
      const a = parts[0];
      const role = parts[1] as Role;
      const b = parts[2];
      if (!known(a) || !known(b)) continue;
      if ((champ.get(`${a}|${role}`)?.[0] ?? 0) < MIN_GAMES) continue;
      const wrA = wrRole(a, role);
      const roleB = table === 'syn' ? (parts[3] as Role) : undefined;
      const exp =
        table === 'lane' ? wrA - wrRole(b, role) + 0.5
        : table === 'vs' ? wrA - wrAll(b) + 0.5
        : wrA + wrRole(b, roleB!) - 0.5;
      pairs.push({ table, role, a, b, roleB, g, d: w / g - exp });
    }
  }

  const K = { lane: 0, vs: 0, syn: 0 };
  for (const t of ['lane', 'vs', 'syn'] as const) K[t] = estimateK(pairs.filter((p) => p.table === t));

  const entries = { lane: 0, vs: 0, syn: 0 };
  const synByRolePair: Record<string, number> = {};
  for (const p of pairs) {
    const v = round1(p.d * shrink(p.g, K[p.table]) * 100);
    if (v === 0) continue;
    entries[p.table]++;
    const rd = roles[p.role];
    if (p.table === 'syn') {
      ((rd.syn[p.a] ??= {})[p.roleB!] ??= {})[p.b] = v;
      const k = `${p.role}|${p.roleB}`;
      synByRolePair[k] = (synByRolePair[k] ?? 0) + 1;
    } else {
      (rd[p.table][p.a] ??= {})[p.b] = v;
    }
  }

  const ban: Record<ChampId, number> = {};
  for (const [id, n] of Object.entries(c.ban)) {
    if (known(id)) ban[id] = c.games > 0 ? n / c.games : 0;
  }

  return {
    meta: { generated, patch: c.patch, ddragon, games: c.games, champions, pick, games_in_role: gamesInRole, ban },
    roles,
    report: { games: c.games, K, entries, synByRolePair },
  };
}
