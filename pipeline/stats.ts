import { MIN_GAMES } from '../src/engine/config';
import { ROLES, type ChampId, type ChampInfo, type Meta, type Role, type RoleData } from '../src/shared/types';
import type { Counts, WL } from './counts';

export const PAIR_MIN_GAMES = 20;
export const MIN_PUBLISH_GAMES = 1000;
export const K_RANGE: [number, number] = [100, 20_000];

export function shrink(g: number, k: number): number {
  return g / (g + k);
}

// `noise` es lo que valdría g·d² solo por azar; τ² es la varianza del efecto real que queda al restarlo.
export function estimateK(deltas: { g: number; d: number; noise: number }[]): number {
  let sumG = 0;
  let excess = 0;
  for (const { g, d, noise } of deltas) {
    sumG += g;
    excess += g * d * d - noise;
  }
  if (sumG === 0) return K_RANGE[1];
  const tau2 = Math.max(1e-6, excess / sumG);
  return Math.min(K_RANGE[1], Math.max(K_RANGE[0], 0.25 / tau2));
}

type Table = 'lane' | 'vs' | 'syn';

export interface PublishReport {
  games: number;
  K: Record<Table | 'base', number>;
  entries: Record<Table, number>;
  synByRolePair: Record<string, number>;
}

interface Pair { table: Table; role: Role; a: ChampId; b: ChampId; roleB?: Role; g: number; d: number; noise: number }

// Centésimas: un draft suma ocho matchups y sinergias, y redondearlos más los borraría.
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0; // +0 evita -0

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
  }
  const samples = [...champ.values()]
    .filter(([g]) => g >= MIN_GAMES)
    .map(([g, w]) => ({ g, d: w / g - 0.5, noise: 0.25 }));
  const baseK = estimateK(samples);
  for (const [key, [g, w]] of champ) {
    const [a, r] = key.split('|') as [ChampId, Role];
    roles[r].base[a] = round2((w / g - 0.5) * shrink(g, baseK) * 100);
  }

  const pairs: Pair[] = [];
  for (const table of ['lane', 'vs', 'syn'] as const) {
    for (const [key, [g, w]] of Object.entries(c[table])) {
      if (g < PAIR_MIN_GAMES) continue;
      const parts = key.split('|');
      const [a, role, b] = parts as [ChampId, Role, ChampId];
      if (!known(a) || !known(b)) continue;
      const roleB = table === 'syn' ? (parts[3] as Role) : undefined;
      const A = champ.get(`${a}|${role}`);
      const B = table === 'vs' ? allRoles.get(b) : champ.get(`${b}|${roleB ?? role}`);
      if (!A || !B || A[0] < MIN_GAMES || B[0] < MIN_GAMES) continue;
      const wrA = A[1] / A[0];
      const wrB = B[1] / B[0];
      const exp = table === 'syn' ? wrA + wrB - 0.5 : wrA - wrB + 0.5;
      // Las partidas del par también están en wrA y wrB, así que `d` varía menos que 0.25/g.
      const noise = 0.25 * Math.max(0, 1 - g / A[0] - g / B[0]);
      pairs.push({ table, role, a, b, roleB, g, d: w / g - exp, noise });
    }
  }

  const K = { base: baseK, lane: 0, vs: 0, syn: 0 };
  for (const t of ['lane', 'vs', 'syn'] as const) K[t] = estimateK(pairs.filter((p) => p.table === t));

  const entries = { lane: 0, vs: 0, syn: 0 };
  const synByRolePair: Record<string, number> = {};
  for (const p of pairs) {
    const v = round2(p.d * shrink(p.g, K[p.table]) * 100);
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
