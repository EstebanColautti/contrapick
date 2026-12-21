import { WEIGHTS } from '../src/engine/config';
import { teamRules, type RuleId } from '../src/engine/rules';
import { attrsOf } from '../src/engine/score';
import { ROLES, type ChampInfo, type Meta, type Role, type RoleData } from '../src/shared/types';
import { addMatch, emptyCounts, mergeCounts, type Counts } from './counts';
import type { ParsedMatch } from './parse';
import { buildPublished } from './stats';

const FOLDS = 5;
export const MIN_VALIDATION = 1000;
const LOGIT_PER_POINT = 0.04; // cerca del 50 %, un punto de winrate son 0.04 en log-odds

const STATS = ['base', 'lane', 'vs', 'syn'] as const;
const RULES: readonly RuleId[] = [
  'dmgBalance', 'frontline', 'engage', 'peel',
  'enemyDmg', 'enemyHeal', 'enemyShields', 'enemyTanks', 'enemyDive', 'enemyPoke',
];
export type Feature = (typeof STATS)[number] | RuleId;
export const FEATURES: readonly Feature[] = [...STATS, ...RULES];

/** Ventaja del azul sobre el rojo, en puntos de winrate sin ponderar. */
export function features(m: ParsedMatch, roles: Record<Role, RoleData>, meta: Meta): number[] {
  const team = (own: ParsedMatch['blue'], enemy: ParsedMatch['blue']): Record<Feature, number> => {
    const f = Object.fromEntries(FEATURES.map((k) => [k, 0])) as Record<Feature, number>;
    for (const r of ROLES) {
      const a = own[r];
      const data = roles[r];
      f.base += data.base[a] ?? meta.off_role;
      // Entre dos: cada par aparece desde sus dos lados, y un pick solo lo cuenta una vez.
      f.lane += (data.lane[a]?.[enemy[r]] ?? 0) / 2;
      for (const other of ROLES) {
        if (other === r) continue;
        f.vs += (data.vs[a]?.[enemy[other]] ?? 0) / 2;
        f.syn += (data.syn[a]?.[other]?.[own[other]] ?? 0) / 2;
      }
    }
    const attrs = (t: ParsedMatch['blue']) => ROLES.map((r) => attrsOf(t[r], meta, r));
    return Object.assign(f, teamRules(attrs(own), attrs(enemy)));
  };
  const blue = team(m.blue, m.red);
  const red = team(m.red, m.blue);
  return FEATURES.map((k) => blue[k] - red[k]);
}

export interface Fit { coef: number[]; se: number[] }

/** Regresión logística por Newton. Los coeficientes están en la escala de `x`. */
export function logistic(x: number[][], y: boolean[]): Fit {
  const p = x[0]?.length ?? 0;
  const coef = new Array<number>(p).fill(0);
  let inverse: number[][] = [];
  for (let step = 0; step < 25; step++) {
    const gradient = coef.map((c) => -RIDGE * c);
    const hessian = coef.map((_, i) => coef.map((_, j) => (i === j ? RIDGE : 0)));
    for (const [n, row] of x.entries()) {
      const prob = sigmoid(dot(row, coef));
      const weight = prob * (1 - prob);
      for (let i = 0; i < p; i++) {
        gradient[i]! += row[i]! * ((y[n] ? 1 : 0) - prob);
        for (let j = 0; j < p; j++) hessian[i]![j]! += weight * row[i]! * row[j]!;
      }
    }
    inverse = invert(hessian);
    const delta = inverse.map((row) => dot(row, gradient));
    for (let i = 0; i < p; i++) coef[i]! += delta[i]!;
    if (Math.max(...delta.map(Math.abs)) < 1e-9) break;
  }
  return { coef, se: inverse.map((row, i) => Math.sqrt(row[i]!)) };
}

const RIDGE = 1e-6; // solo evita una matriz singular si una regla nunca se activa
const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));
const dot = (a: number[], b: number[]): number => a.reduce((t, v, i) => t + v * b[i]!, 0);

function invert(m: number[][]): number[][] {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[pivot]![c]!)) pivot = r;
    [a[c], a[pivot]] = [a[pivot]!, a[c]!];
    const d = a[c]![c]!;
    a[c] = a[c]!.map((v) => v / d);
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = a[r]![c]!;
      if (k !== 0) a[r] = a[r]!.map((v, j) => v - k * a[c]![j]!);
    }
  }
  return a.map((row) => row.slice(n));
}

export interface Model { accuracy: number; logLoss: number; gain: number; gainSe: number } // gain: mejora de log loss frente a solo base
export interface Validation {
  n: number;
  models: Record<'base' | 'stats' | 'full', Model>;
  slopes: { feature: Feature; coef: number; se: number; active: number }[]; // 1: el valor publicado es exacto; 0: no predice nada
  pass: boolean;
}

/** Validación cruzada: cada partida se predice con conteos que no la incluyen. */
export function validate(
  matches: ParsedMatch[],
  previous: Counts,
  champions: Record<string, ChampInfo>,
): Validation | null {
  const known = matches.filter((m) => [m.blue, m.red].every((t) => ROLES.every((r) => Object.hasOwn(champions, t[r]))));
  const n = known.length;
  if (n < MIN_VALIDATION) return null;
  const parts = Array.from({ length: FOLDS }, () => emptyCounts());
  known.forEach((m, i) => addMatch(parts[i % FOLDS]!, m));

  const x: number[][] = new Array(n);
  for (let fold = 0; fold < FOLDS; fold++) {
    const train = mergeCounts([previous, ...parts.filter((_, i) => i !== fold)]);
    const { roles, meta } = buildPublished(train, champions, '', '');
    for (let i = fold; i < n; i += FOLDS) x[i] = features(known[i]!, roles, meta);
  }
  const y = known.map((m) => m.blueWin);
  const side = Math.log(y.filter(Boolean).length / y.filter((w) => !w).length) || 0; // ventaja de jugar en azul

  const weight = (f: Feature): number => (f in WEIGHTS ? WEIGHTS[f as keyof typeof WEIGHTS] : 1);
  const losses = (used: readonly Feature[]) => {
    const w = FEATURES.map((f) => (used.includes(f) ? weight(f) * LOGIT_PER_POINT : 0));
    return x.map((row, i) => {
      const z = side + dot(row, w);
      return { hit: z > 0 === y[i], loss: Math.log1p(Math.exp(y[i] ? -z : z)) };
    });
  };
  const reference = losses(['base']);
  const model = (used: readonly Feature[]): Model => {
    const rows = losses(used);
    const gains = rows.map((r, i) => reference[i]!.loss - r.loss);
    const gain = mean(gains);
    return {
      accuracy: mean(rows.map((r) => (r.hit ? 1 : 0))),
      logLoss: mean(rows.map((r) => r.loss)),
      gain,
      gainSe: Math.sqrt(mean(gains.map((g) => (g - gain) ** 2)) / n),
    };
  };
  const models = { base: model(['base']), stats: model(STATS), full: model(FEATURES) };

  const { coef, se } = logistic(x.map((row) => [1, ...row.map((v) => v * LOGIT_PER_POINT)]), y);
  const slopes = FEATURES.map((feature, i) => ({
    feature, coef: coef[i + 1]!, se: se[i + 1]!, active: mean(x.map((row) => (row[i] !== 0 ? 1 : 0))),
  }));
  const margin = (1.96 * 0.5) / Math.sqrt(n);
  // Pasa si acierta más que el azar y el cálculo completo no es peor que solo base más allá del ruido.
  const pass = models.full.accuracy - margin > 0.5 && models.full.gain > -1.96 * models.full.gainSe;
  return { n, models, slopes, pass };
}

const mean = (v: number[]): number => v.reduce((t, a) => t + a, 0) / v.length;
