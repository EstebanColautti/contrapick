import rawAttributes from '../src/data/attributes.json';
import { NEUTRAL } from '../src/engine/config';
import { ROLES, type ChampAttrs, type ChampId, type Meta, type Role } from '../src/shared/types';
import type { Counts, WL } from './counts';
import type { DraftRow } from './state';

/**
 * Lo que queda de los datos cuando se borran: sumas de tamaño fijo, sin partidas ni drafts.
 * `xx` y `xy` bastan para ajustar después una regresión idéntica a la que se ajustaría con todos los drafts.
 */
export interface Learned {
  names: string; // rasgos con que se sumó: si cambian, las sumas viejas no se pueden mezclar
  drafts: number;
  xx: number[]; // triángulo superior de XᵀX, por filas
  xy: number[]; // Xᵀ(resultado − lo esperado por la fuerza de los campeones)
  tables: Record<string, number[]>; // `${tabla}|${clase}|${rol}|${qué}`, `choice|${clase}|${rol}|${clase rival}|${runa o hechizos}`, `lead|${clase}|${rol}|${clase rival}`, `jungle|${clase}`, `ban|${clase}`, `games` y `answer|${ítem}|${rasgo rival}|${nivel}`: partidas y sumas
}

const LEVELS = ['engage', 'peel', 'cc', 'frontline', 'waveclear', 'sustain', 'shields', 'poke', 'dive', 'mobility', 'split'] as const;
const FLAGS: Record<string, (a: ChampAttrs) => boolean> = {
  ranged: (a) => a.ranged, ap: (a) => a.ap >= 0.5, burst: (a) => a.style === 'burst', utility: (a) => a.style === 'utility',
  early: (a) => a.scaling === 'early', late: (a) => a.scaling === 'late',
};
const TRAITS = [...LEVELS, ...Object.keys(FLAGS)];
const T = TRAITS.length;
/** Rasgos sueltos, rasgo propio contra rasgo rival y pares de rasgos en el mismo equipo. */
export const DIM = T + (T * (T - 1)) / 2 + (T * (T + 1)) / 2;

const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const attrs = (champs: Meta['champions'], id: ChampId): ChampAttrs => attributes[champs[id]?.id ?? ''] ?? NEUTRAL;
const vector = (a: ChampAttrs): number[] => [...LEVELS.map((k) => a[k] / 3), ...Object.values(FLAGS).map((f) => (f(a) ? 1 : 0))];
export const classOf = (a: ChampAttrs): string => `${a.style}-${a.ranged ? 'ranged' : a.frontline >= 2 ? 'front' : 'melee'}`;

/** Azul menos rojo: cambiar los equipos de lado cambia el signo de todo. */
export function traitRow(d: Pick<DraftRow, 'blue' | 'red'>, champs: Meta['champions']): number[] {
  const team = (side: Record<Role, ChampId>) => {
    const vs = ROLES.map((r) => vector(attrs(champs, side[r])));
    return TRAITS.map((_, t) => vs.reduce((s, v) => s + v[t]!, 0) / ROLES.length);
  };
  const b = team(d.blue);
  const r = team(d.red);
  const row = b.map((v, i) => v - r[i]!);
  for (let i = 0; i < T; i++) for (let j = i + 1; j < T; j++) row.push(b[i]! * r[j]! - b[j]! * r[i]!);
  for (let i = 0; i < T; i++) for (let j = i; j < T; j++) row.push(b[i]! * b[j]! - r[i]! * r[j]!);
  return row;
}

const STRENGTH_K = 500; // partidas de 50 % que se suman a cada campeón
/** Probabilidad de que gane el azul solo por la fuerza de cada campeón en su rol, sin contar esa misma partida. */
export function strengthOdds(d: DraftRow, champ: Counts['champ'], own = true): number {
  let z = 0;
  for (const [side, sign] of [['blue', 1], ['red', -1]] as const) {
    const won = d.blueWin === (side === 'blue') ? 1 : 0;
    for (const role of ROLES) {
      const [g, w] = champ[`${d[side][role]}|${role}`] ?? [0, 0];
      const mine = own && g > 0 ? 1 : 0;
      const p = (w - won * mine + STRENGTH_K / 2) / (g - mine + STRENGTH_K);
      z += sign * Math.log(p / (1 - p));
    }
  }
  return z;
}

export const emptyLearned = (): Learned =>
  ({ names: TRAITS.join(), drafts: 0, xx: new Array(DIM * (DIM + 1) / 2).fill(0), xy: new Array(DIM).fill(0), tables: {} });

/** Suma a `into` los drafts que se van a borrar. `champ`: conteos de su parche, con ellos incluidos. */
export function learnDrafts(into: Learned, rows: DraftRow[], champ: Counts['champ'], champs: Meta['champions']): void {
  const xx = Float64Array.from(into.xx);
  const xy = Float64Array.from(into.xy);
  for (const d of rows) {
    const x = traitRow(d, champs);
    const rest = (d.blueWin ? 1 : 0) - 1 / (1 + Math.exp(-strengthOdds(d, champ)));
    for (let i = 0, at = 0; i < DIM; at += DIM - i, i++) {
      const v = x[i]!;
      xy[i]! += v * rest;
      if (v !== 0) for (let j = i; j < DIM; j++) xx[at + j - i]! += v * x[j]!;
    }
  }
  const round = (v: number) => Number(v.toPrecision(9)); // el archivo es texto: más cifras no aportan
  into.xx = Array.from(xx, round);
  into.xy = Array.from(xy, round);
  into.drafts += rows.length;
}

const add = (t: Learned['tables'], key: string, v: readonly number[]): void => {
  const e = (t[key] ??= v.map(() => 0));
  v.forEach((n, i) => (e[i]! += n));
};

/**
 * Tablas por campeón que se van a borrar, resumidas por clase de campeón; ítems contra rival, por los rasgos del rival.
 * `champ`, `lane`, `vs` y `syn` no van: salen de los drafts. `build` tampoco: casi no se repite y sus ítems ya están en `item`.
 */
export function learnCounts(into: Learned, c: Partial<Counts>, champs: Meta['champions']): void {
  for (const name of ['item', 'rune', 'spell', 'shard', 'phase', 'page', 'perf', 'econ', 'team'] as const) {
    for (const [key, v] of Object.entries(c[name] ?? {}) as [string, number[]][]) {
      const [a, role, ...what] = key.split('|');
      const own = `${classOf(attrs(champs, a!))}|${role}`;
      // La página entera casi no se repite: se aprende de cada una de sus runas.
      if (name === 'page') for (const rune of what[0]!.split('-')) add(into.tables, `perk|${own}|${rune}`, v);
      else add(into.tables, [name, own, ...what].join('|'), v);
    }
  }
  for (const [key, v] of Object.entries(c.choice ?? {})) {
    const [a, role, rival, what] = key.split('|');
    add(into.tables, `choice|${classOf(attrs(champs, a!))}|${role}|${classOf(attrs(champs, rival!))}|${what}`, v);
  }
  for (const [key, v] of Object.entries(c.lead ?? {})) {
    const [a, role, rival] = key.split('|');
    add(into.tables, `lead|${classOf(attrs(champs, a!))}|${role}|${classOf(attrs(champs, rival!))}`, v);
  }
  for (const [a, v] of Object.entries(c.jungle ?? {})) add(into.tables, `jungle|${classOf(attrs(champs, a))}`, v);
  for (const [a, n] of Object.entries(c.ban ?? {})) add(into.tables, `ban|${classOf(attrs(champs, a))}`, [n]);
  add(into.tables, 'games', [c.games ?? 0]); // sin el total, los bans no dicen nada
  for (const [key, v] of Object.entries(c.objective ?? {})) add(into.tables, `objective|${key}`, v);
  for (const [key, v] of Object.entries(c.answer ?? {}) as [string, WL][]) {
    const [, , item, rival] = key.split('|');
    const a = attrs(champs, rival!);
    for (const t of LEVELS) add(into.tables, `answer|${item}|${t}|${a[t]}`, v);
  }
}

/** Pesos de la regresión con penalización `ridge`, por Cholesky. Vale para la escala de log-odds. */
export function fitLearned(l: Learned, ridge: number): number[] {
  const L = Array.from({ length: DIM }, () => new Float64Array(DIM));
  const at = (i: number, j: number) => l.xx[(i * (2 * DIM - i + 1)) / 2 + j - i]!;
  for (let i = 0; i < DIM; i++) {
    for (let j = 0; j <= i; j++) {
      let s = at(j, i) / 4 + (i === j ? ridge : 0); // 1/4: varianza de una partida pareja
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      L[i]![j] = i === j ? Math.sqrt(s) : s / L[j]![j]!;
    }
  }
  const w = [...l.xy];
  for (let i = 0; i < DIM; i++) {
    for (let k = 0; k < i; k++) w[i]! -= L[i]![k]! * w[k]!;
    w[i]! /= L[i]![i]!;
  }
  for (let i = DIM - 1; i >= 0; i--) {
    for (let k = i + 1; k < DIM; k++) w[i]! -= L[k]![i]! * w[k]!;
    w[i]! /= L[i]![i]!;
  }
  return w;
}
