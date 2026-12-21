import model from '../data/ai.json';
import rawAttributes from '../data/attributes.json';
import type { ChampAttrs, ChampId, Meta } from '../shared/types';

/**
 * Mini IA: regresión logística sobre pares de rasgos (aliado con aliado, contra cada rival y contra el rival de
 * línea), ajustada sobre lo que el resto del motor no explica, con drafts reales. Se entrena fuera del sitio
 * (ver CLAUDE.md); aquí solo se aplican los pesos de `ai.json`.
 */
const LEVELS = [
  'ap', 'engage', 'peel', 'cc', 'frontline', 'waveclear', 'sustain', 'antiHeal', 'shields', 'shieldBreak',
  'trueDamage', 'poke', 'dive', 'mobility',
] as const;
export const TRAIT_COUNT = LEVELS.length + 5;
const attributes = rawAttributes as Record<string, ChampAttrs>;
const LOGIT_PER_POINT = 0.04;

function raw(a: ChampAttrs | undefined): number[] {
  if (!a) return new Array<number>(TRAIT_COUNT).fill(0);
  return [
    ...LEVELS.map((k) => (k === 'ap' ? a.ap : a[k] / 3)),
    +a.ranged, +(a.scaling === 'early'), +(a.scaling === 'late'), +(a.style === 'burst'), +(a.style === 'utility'),
  ];
}

/** Rasgos estandarizados como en el entrenamiento. Los atributos son los escritos a mano, no los medidos. */
export function traitsOf(champ: ChampId, meta: Meta): number[] {
  return raw(attributes[meta.champions[champ]?.id ?? '']).map((v, i) => (v - model.mean[i]!) / model.std[i]!);
}

/** Log-odds de la IA para `own` contra `enemy` (cinco vectores cada uno, en orden de rol), sin constante. */
export function draftLogit(own: number[][], enemy: number[][]): number {
  const d = TRAIT_COUNT;
  const sum = (team: number[][]) => Array.from({ length: d }, (_, i) => team.reduce((t, v) => t + v[i]!, 0));
  const so = sum(own);
  const se = sum(enemy);
  const pair = (team: number[][], s: number[], i: number, j: number) => s[i]! * s[j]! - team.reduce((t, v) => t + v[i]! * v[j]!, 0);
  let z = 0;
  let k = 0;
  const add = (x: number) => { z += (x / model.scale[k]!) * model.w[k]!; k++; };
  for (let i = 0; i < d; i++) for (let j = i; j < d; j++) add(pair(own, so, i, j) - pair(enemy, se, i, j));
  for (let i = 0; i < d; i++) for (let j = i + 1; j < d; j++) add(so[i]! * se[j]! - so[j]! * se[i]!);
  const lane = (i: number, j: number) => own.reduce((t, v, r) => t + v[i]! * enemy[r]![j]!, 0);
  for (let i = 0; i < d; i++) for (let j = i + 1; j < d; j++) add(lane(i, j) - lane(j, i));
  for (let i = 0; i < d; i++) add(so[i]! - se[i]!);
  return z;
}

/**
 * Lo que aporta cada rasgo del candidato en este draft, en puntos de winrate. La IA es lineal en los rasgos del
 * candidato (sus términos consigo mismo se cancelan), así que basta medir un rasgo a la vez una sola vez por draft.
 */
export function traitWeights(own: number[][], slot: number, enemy: number[][]): number[] {
  const zero = new Array<number>(TRAIT_COUNT).fill(0);
  const at = (v: number[]) => draftLogit(own.map((x, r) => (r === slot ? v : x)), enemy);
  const base = at(zero);
  return zero.map((_, k) => (at(zero.map((_, i) => (i === k ? 1 : 0))) - base) / (LOGIT_PER_POINT * model.engineScale));
}
