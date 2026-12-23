import { MIN_GAMES } from '../src/engine/config';
import {
  JUNGLE_STATS, ROLES, type ChampId, type ChampInfo, type ItemCat, type JungleProfile, type Kit, type Meta, type Role, type RoleData,
} from '../src/shared/types';
import type { Counts, WL } from './counts';
import { PERF_STATS } from './parse';
import { runePages } from './runes';

const PAIR_MIN_GAMES = 20;
export const MIN_PUBLISH_GAMES = 1000;
const JUNGLE_MIN_GAMES = 100;
const PHASE_MIN_GAMES = 60; // por fase
const PHASE_K = 500; // empirical Bayes con 5126 partidas (2026-12-21): la diferencia real por fase es de ~2,2 puntos
const DAMAGE_MIN_GAMES = 20;
const KIT_MIN_GAMES = 20;
const BUILD_MIN_RATE = 0.1; // con menos, no es algo que el campeón arme
const CUT_MIN_RATE = 0.05; // los cortacuras solo se arman si toca, y los baratos se mejoran o se venden antes del final
const HEAVY = 0.8; // percentil desde el que un rival "cura mucho" o "escuda mucho"
const VS_MIN_GAMES = 10; // el motor suaviza el resto hacia los atributos
export const K_RANGE: [number, number] = [100, 20_000];
const LEAD_K_RANGE: [number, number] = [5, 20_000]; // un par se nota mucho antes en súbditos que en victorias

// Un campeón casi nunca jugado en un rol gana menos que la media. El efecto se apaga
// en línea recta hasta esta frecuencia de pick, donde los datos ya no muestran desventaja.
const RARE_PICK = 0.002;
// Con pocos datos se supone una desventaja de 3 puntos, con el peso de 500 partidas.
const RARE_PRIOR = { d: -0.03, g: 500 };

const rarity = (g: number, games: number): number => Math.max(0, 1 - g / games / RARE_PICK);

/** Diferencia de winrate esperada de un campeón que nunca se juega en el rol. */
export function rareDelta(champ: Iterable<WL>, games: number): number {
  let num = RARE_PRIOR.d * RARE_PRIOR.g;
  let den = RARE_PRIOR.g;
  for (const [g, w] of champ) {
    const t = rarity(g, games);
    num += t * (w - 0.5 * g);
    den += t * t * g;
  }
  return num / den;
}

export function shrink(g: number, k: number): number {
  return g / (g + k);
}

// `noise` es lo que valdría g·d² solo por azar; τ² es la varianza del efecto real que queda al restarlo.
// `variance` es la de una partida (0,25 en victorias): K = varianza / τ².
export function estimateK(deltas: { g: number; d: number; noise: number }[], variance = 0.25, [min, max] = K_RANGE): number {
  let sumG = 0;
  let excess = 0;
  for (const { g, d, noise } of deltas) {
    sumG += g;
    excess += g * d * d - noise;
  }
  if (sumG === 0) return max;
  const tau2 = Math.max(1e-6, excess / sumG);
  return Math.min(max, Math.max(min, variance / tau2));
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
// Simétrico: Math.round(-2.5) y Math.round(2.5) no son opuestos, y la tabla de ventaja debe serlo.
const round1 = (x: number): number => Math.sign(x) * Math.round(Math.abs(x) * 10) / 10 + 0;

export function buildPublished(
  c: Counts,
  champions: Record<ChampId, ChampInfo>,
  ddragon: string,
  generated: string,
  cats: Record<string, ItemCat[]> = {}, // sin categorías no se publican tasas de ítems
  items: NonNullable<Meta['items']> = {}, // los que se pueden aconsejar; vacío, no se publican builds
  runes: NonNullable<Meta['runes']> = {}, // vacío, no se publican runas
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
  const rare = rareDelta(champ.values(), c.games);
  for (const [key, [g, w]] of champ) {
    const [a, r] = key.split('|') as [ChampId, Role];
    const expected = rare * rarity(g, c.games);
    roles[r].base[a] = round2((expected + (w / g - 0.5 - expected) * shrink(g, baseK)) * 100);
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

  // Ventaja media de súbditos a los 10 minutos, suavizada hacia 0 con la varianza propia de la medida.
  // Por rol: la jungla, el dúo y las líneas de uno no varían igual.
  const leads = Object.fromEntries(ROLES.map((r) => [r, { pairs: [], within: 0, freedom: 0 }])) as unknown as
    Record<Role, { pairs: { a: ChampId; b: ChampId; g: number; d: number; noise: number }[]; within: number; freedom: number }>;
  for (const [key, [g = 0, sum = 0, sumSq = 0]] of Object.entries(c.lead ?? {})) {
    if (g < PAIR_MIN_GAMES) continue;
    const [a, role, b] = key.split('|') as [ChampId, Role, ChampId];
    if (!known(a) || !known(b)) continue;
    const ss = Math.max(0, sumSq - (sum * sum) / g);
    const l = leads[role];
    l.within += ss; // dentro de cada par
    l.freedom += g - 1;
    l.pairs.push({ a, b, g, d: sum / g, noise: ss / (g - 1) });
  }
  for (const role of ROLES) {
    const { pairs: own, within, freedom } = leads[role];
    const k = estimateK(own, freedom > 0 ? within / freedom : 0, LEAD_K_RANGE);
    for (const p of own) {
      const v = round1(p.d * shrink(p.g, k));
      if (v !== 0) ((roles[role].lead ??= {})[p.a] ??= {})[p.b] = v;
    }
  }

  const jungle: Record<ChampId, JungleProfile> = {};
  for (const [id, [g = 0, ...sums]] of Object.entries(c.jungle)) {
    if (!known(id) || g < JUNGLE_MIN_GAMES) continue;
    jungle[id] = Object.fromEntries(JUNGLE_STATS.map((s, i) => [s, round2(sums[i]! / g)])) as JungleProfile;
  }

  const phases: Record<string, [number, number, number]> = {};
  const byChamp = new Map<string, WL[]>();
  for (const [key, wl] of Object.entries(c.phase ?? {})) {
    const i = key.lastIndexOf('|');
    const list = byChamp.get(key.slice(0, i)) ?? [];
    list[Number(key.slice(i + 1))] = wl;
    byChamp.set(key.slice(0, i), list);
  }
  for (const [key, list] of byChamp) {
    const all = champ.get(key);
    if (!all || [0, 1, 2].some((i) => (list[i]?.[0] ?? 0) < PHASE_MIN_GAMES)) continue;
    const wr = all[1] / all[0];
    phases[key] = list.map(([g, w]) => round2((w / g - wr) * shrink(g, PHASE_K) * 100)) as [number, number, number];
  }

  // perf: [partidas, victorias, ...PERF_STATS].
  const DEALT = (['physicalDamageDealtToChampions', 'magicDamageDealtToChampions', 'trueDamageDealtToChampions'] as const)
    .map((k) => 2 + PERF_STATS.indexOf(k));
  const damage: Record<string, [number, number, number, number]> = {};
  for (const [key, v] of Object.entries(c.perf ?? {})) {
    const [g = 0] = v;
    const dealt = DEALT.map((i) => v[i] ?? 0);
    const total = dealt[0]! + dealt[1]! + dealt[2]!;
    if (!known(key.split('|')[0]!) || g < DAMAGE_MIN_GAMES || total <= 0) continue;
    damage[key] = [...dealt.map((x) => Math.round((x / total) * 1000) / 1000), g] as [number, number, number, number];
  }

  const kit = buildKit(c, cats, known, champ);
  const used = Object.keys(items).length > 0 ? addBuilds(kit, c, items) : undefined;

  if (Object.keys(runes).length > 0) {
    const pages = runePages(c, runes, known);
    for (const r of ROLES) roles[r].runes = pages[r];
  }

  const ban: Record<ChampId, number> = {};
  for (const [id, n] of Object.entries(c.ban)) {
    if (known(id)) ban[id] = c.games > 0 ? n / c.games : 0;
  }

  return {
    meta: { generated, patch: c.patch, ddragon, games: c.games, champions, pick, games_in_role: gamesInRole, ban, off_role: round2(rare * 100), jungle, phases, damage, kit, ...(used && { items: used }), ...(Object.keys(runes).length > 0 && { runes }), K },
    roles,
    report: { games: c.games, K, entries, synByRolePair },
  };
}

const stat = (k: (typeof PERF_STATS)[number]) => 2 + PERF_STATS.indexOf(k);

/** Percentil de cada valor dentro de la lista (0: el menor; 1: el mayor). */
function percentiles(values: Map<string, number>): Map<string, number> {
  const sorted = [...values.values()].sort((a, b) => a - b);
  const rank = (v: number) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; }
    return sorted.length > 1 ? lo / (sorted.length - 1) : 0.5;
  };
  return new Map([...values].map(([k, v]) => [k, rank(v)]));
}

/**
 * Curación, escudos e ítems que cada campeón arma de verdad. Las tasas contra un rival usan como denominador
 * las partidas contra él, escaladas por la fracción con estadísticas de jugador (son un subconjunto de todas).
 */
function buildKit(c: Counts, cats: Record<string, ItemCat[]>, known: (id: string) => boolean, champ: Map<string, WL>): Record<string, Kit> {
  const perf = Object.entries(c.perf ?? {}).filter(([k, v]) => known(k.split('|')[0]!) && (v[0] ?? 0) >= KIT_MIN_GAMES);
  const perMin = (v: number[], ...ks: (typeof PERF_STATS)[number][]) => ks.reduce((t, k) => t + (v[stat(k)] ?? 0), 0) / v[0]!;
  const heal = new Map(perf.map(([k, v]) => [k, perMin(v, 'totalHeal')])); // ya incluye la curación a aliados
  const shield = new Map(perf.map(([k, v]) => [k, perMin(v, 'totalDamageShieldedOnTeammates')]));
  const healP = percentiles(heal);
  const shieldP = percentiles(shield);
  // Rivales que curan o escudan mucho, en cualquier rol: los `answer` nombran al rival sin rol.
  const heavy = (p: Map<string, number>) => new Set([...p].filter(([, x]) => x >= HEAVY).map(([k]) => k.split('|')[0]!));
  const healers = heavy(healP);
  const shielders = heavy(shieldP);

  const has = (item: string, cat: ItemCat) => cats[item]?.includes(cat) ?? false;
  const builds: Record<string, Partial<Record<ItemCat, number>>> = {};
  for (const [key, [g]] of Object.entries(c.item ?? {})) {
    const i = key.lastIndexOf('|');
    for (const cat of cats[key.slice(i + 1)] ?? []) {
      const b = (builds[key.slice(0, i)] ??= {});
      b[cat] = (b[cat] ?? 0) + g;
    }
  }
  const answered: Record<string, { heal: number; shield: number }> = {};
  for (const [key, [g]] of Object.entries(c.answer ?? {})) {
    const [a, r, item, b] = key.split('|') as [string, string, string, string];
    const t = (answered[`${a}|${r}`] ??= { heal: 0, shield: 0 });
    if (healers.has(b) && has(item, 'antiHeal')) t.heal += g;
    if (shielders.has(b) && has(item, 'shieldBreak')) t.shield += g;
  }
  const against = (a: string, r: string, set: Set<string>) => {
    let g = 0;
    for (const b of set) g += (c.vs[`${a}|${r}|${b}`]?.[0] ?? 0) + (c.lane[`${a}|${r}|${b}`]?.[0] ?? 0);
    return g;
  };

  const out: Record<string, Kit> = {};
  for (const [key, v] of perf) {
    const g = v[0]!;
    const [a, r] = key.split('|') as [string, string];
    const share = g / Math.max(g, champ.get(key)?.[0] ?? g); // partidas con estadísticas / todas
    const rate = (n: number) => round3(Math.min(1, n / g));
    const b = builds[key] ?? {};
    const k: Kit = {
      games: g,
      sustain: round3(healP.get(key)!),
      shields: round3(shieldP.get(key)!),
      build: Object.keys(cats).length ? { antiHeal: rate(b.antiHeal ?? 0), shieldBreak: rate(b.shieldBreak ?? 0), percentHp: rate(b.percentHp ?? 0) } : {},
    };
    if (Object.keys(cats).length) {
      const vsH = against(a, r, healers) * share;
      const vsS = against(a, r, shielders) * share;
      if (vsH >= VS_MIN_GAMES) k.vsHeal = round3(Math.min(1, (answered[key]?.heal ?? 0) / vsH));
      if (vsS >= VS_MIN_GAMES) k.vsShield = round3(Math.min(1, (answered[key]?.shield ?? 0) / vsS));
    }
    out[key] = k;
  }
  return out;
}

/** Agrega a cada `kit` cuánto arma los ítems aconsejables y devuelve los que alguien arma. */
function addBuilds(kit: Record<string, Kit>, c: Counts, items: NonNullable<Meta['items']>): NonNullable<Meta['items']> {
  const used = new Set<string>();
  for (const [key, [g]] of Object.entries(c.item ?? {})) {
    const i = key.lastIndexOf('|');
    const item = key.slice(i + 1);
    const k = kit[key.slice(0, i)];
    if (!k || !items[item] || g / k.games < (items[item].cats.includes('antiHeal') ? CUT_MIN_RATE : BUILD_MIN_RATE)) continue;
    (k.builds ??= {})[item] = round2(Math.min(1, g / k.games));
    used.add(item);
  }
  return Object.fromEntries(Object.entries(items).filter(([id]) => used.has(id)));
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
