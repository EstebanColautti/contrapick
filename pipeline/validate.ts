import { teamRules, type RuleId } from '../src/engine/rules';
import { attrsOf } from '../src/engine/score';
import { ROLES, type Meta, type Role, type RoleData } from '../src/shared/types';
import type { ParsedMatch } from './parse';

export const LOGIT_PER_POINT = 0.04; // cerca del 50 %, un punto de winrate son 0.04 en log-odds

const STATS = ['base', 'lane', 'vs', 'syn', 'lead'] as const;
const RULES: readonly RuleId[] = [
  'dmgBalance', 'frontline', 'engage', 'peel',
  'enemyDmg', 'enemyHeal', 'enemyShields', 'enemyTanks', 'enemyDive', 'enemyPoke',
];
export type Feature = (typeof STATS)[number] | RuleId;
export const FEATURES: readonly Feature[] = [...STATS, ...RULES];

/** Ventaja del azul sobre el rojo, en puntos de winrate sin ponderar. */
export function features(m: Pick<ParsedMatch, 'blue' | 'red'>, roles: Record<Role, RoleData>, meta: Meta): number[] {
  const team = (own: ParsedMatch['blue'], enemy: ParsedMatch['blue']): Record<Feature, number> => {
    const f = Object.fromEntries(FEATURES.map((k) => [k, 0])) as Record<Feature, number>;
    for (const r of ROLES) {
      const a = own[r];
      const data = roles[r];
      f.base += data.base[a] ?? meta.off_role;
      // Entre dos: cada par aparece desde sus dos lados, y un pick solo lo cuenta una vez.
      f.lane += (data.lane[a]?.[enemy[r]] ?? 0) / 2;
      f.lead += (data.lead?.[a]?.[enemy[r]] ?? 0) / 2;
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
export const dot = (a: number[], b: number[]): number => a.reduce((t, v, i) => t + v * b[i]!, 0);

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
