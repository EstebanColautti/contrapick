import { WEIGHTS } from '../src/engine/config';
import { ROLES, type Role, type RoleData } from '../src/shared/types';
import type { ParsedMatch } from './parse';

export interface Accuracy { n: number; accuracy: number; ci95: [number, number]; logLoss: number }

type Roles = Record<Role, RoleData>;

function teamScore(team: ParsedMatch['blue'], enemy: ParsedMatch['blue'], roles: Roles, baseOnly: boolean): number {
  let total = 0;
  for (const r of ROLES) {
    const a = team[r];
    const data = roles[r];
    total += WEIGHTS.base * (data.base[a] ?? 0);
    if (baseOnly) continue;
    total += WEIGHTS.lane * (data.lane[a]?.[enemy[r]] ?? 0);
    for (const other of ROLES) {
      if (other === r) continue;
      total += WEIGHTS.vs * (data.vs[a]?.[enemy[other]] ?? 0);
      total += WEIGHTS.syn * (data.syn[a]?.[other]?.[team[other]] ?? 0);
    }
  }
  return total;
}

export function matchScore(m: ParsedMatch, roles: Roles, baseOnly = false): number {
  return teamScore(m.blue, m.red, roles, baseOnly) - teamScore(m.red, m.blue, roles, baseOnly);
}

function measure(ms: ParsedMatch[], roles: Roles, baseOnly: boolean): Accuracy {
  const n = ms.length;
  if (n === 0) return { n, accuracy: 0, ci95: [0, 0], logLoss: 0 };
  let hits = 0;
  let loss = 0;
  for (const m of ms) {
    const score = matchScore(m, roles, baseOnly);
    const towardsWinner = m.blueWin ? score : -score;
    if (towardsWinner > 0) hits++;
    loss += Math.log1p(Math.exp(-towardsWinner / 10));
  }
  const accuracy = hits / n;
  const margin = (1.96 * 0.5) / Math.sqrt(n);
  return { n, accuracy, ci95: [accuracy - margin, accuracy + margin], logLoss: loss / n };
}

export function validate(ms: ParsedMatch[], roles: Roles): { full: Accuracy; baseOnly: Accuracy; pass: boolean } {
  const full = measure(ms, roles, false);
  const baseOnly = measure(ms, roles, true);
  return { full, baseOnly, pass: full.ci95[0] > 0.5 && full.accuracy >= baseOnly.accuracy };
}
