import rawAttributes from '../data/attributes.json';
import {
  ROLES, type ChampAttrs, type ChampId, type Draft, type Meta, type Role, type RoleData, type Team,
} from '../shared/types';
import { GRADE_SLOPE, LOW_SAMPLE_PENALTY, MIN_GAMES, NEUTRAL, WEIGHTS } from './config';
import { playsRole } from './roles';
import { compositionRules, type RuleHit } from './rules';

export interface Factor {
  kind: 'lane' | 'vs' | 'syn' | 'base' | 'rule' | 'sample';
  points: number; // aporte ponderado; la suma de todos es `value`
  raw?: number; // delta de winrate sin ponderar (lane, vs, syn, base)
  champ?: ChampId; // el otro campeón y su rol
  role?: Role;
  hit?: RuleHit;
}
export interface Candidate {
  champ: ChampId;
  value: number;
  grade: number; // contra `Ranking.best`
  factors: Factor[];
  lowSample: boolean;
}
export interface Ranking {
  eligible: Candidate[]; // de mejor a peor
  all: Map<ChampId, Candidate>; // también de mejor a peor
  best: Candidate;
  bestIsFallback: boolean;
}
export interface PickResult {
  grade: number; // contra `reference`
  pick: Candidate | null;
  reference: Candidate;
  absoluteBest: Candidate;
  poolUsed: boolean;
}

const attributes = rawAttributes as Record<string, ChampAttrs>;

export function attrsOf(champ: ChampId, meta: Meta): ChampAttrs {
  return attributes[meta.champions[champ]?.id ?? ''] ?? NEUTRAL;
}

export const filled = (team: Team): [Role, ChampId][] =>
  ROLES.flatMap((role) => {
    const champ = team[role];
    return champ === null ? [] : [[role, champ] as [Role, ChampId]];
  });

export function available(draft: Draft, meta: Meta): ChampId[] {
  const taken = new Set([
    ...draft.bans.blue, ...draft.bans.red,
    ...Object.values(draft.blue), ...Object.values(draft.red),
  ]);
  return Object.keys(meta.champions).filter((c) => !taken.has(c));
}

export function gradeOf(value: number, refValue: number): number {
  const grade = Math.min(5, Math.max(0, 5 - (refValue - value) * GRADE_SLOPE));
  return Math.round(grade * 10 + 1e-9) / 10; // 1e-9: un x.x5 exacto no debe bajar por la coma flotante
}

export function scoreDraft(draft: Draft, meta: Meta, data: RoleData): Ranking | null {
  const { playerRole, playerSide } = draft;
  const allies = filled(draft[playerSide]);
  const enemies = filled(draft[playerSide === 'blue' ? 'red' : 'blue']);
  const allyAttrs = allies.map(([, c]): [ChampId, ChampAttrs] => [c, attrsOf(c, meta)]);
  const enemyAttrs = enemies.map(([, c]) => attrsOf(c, meta));
  const games = (champ: ChampId): number => meta.games_in_role[playerRole][champ] ?? 0;

  const score = (champ: ChampId): Omit<Candidate, 'grade'> => {
    const factors: Factor[] = [];
    const addStat = (kind: keyof typeof WEIGHTS, raw = 0, other?: { champ: ChampId; role: Role }) => {
      if (raw !== 0) factors.push({ kind, points: WEIGHTS[kind] * raw, raw, ...other });
    };
    for (const [role, enemy] of enemies) {
      const kind = role === playerRole ? 'lane' : 'vs';
      addStat(kind, data[kind][champ]?.[enemy], { champ: enemy, role });
    }
    for (const [role, ally] of allies) {
      addStat('syn', data.syn[champ]?.[role]?.[ally], { champ: ally, role });
    }
    addStat('base', data.base[champ]);
    for (const hit of compositionRules(allyAttrs, [champ, attrsOf(champ, meta)], enemyAttrs)) {
      factors.push({ kind: 'rule', points: hit.points, hit });
    }
    const lowSample = games(champ) < MIN_GAMES;
    if (lowSample) factors.push({ kind: 'sample', points: LOW_SAMPLE_PENALTY });
    return { champ, value: factors.reduce((t, f) => t + f.points, 0), factors, lowSample };
  };

  const scored = available(draft, meta)
    .map(score)
    .sort((a, b) => b.value - a.value || games(b.champ) - games(a.champ) || Number(a.champ) - Number(b.champ));
  const isEligible = (c: { champ: ChampId; lowSample: boolean }) =>
    !c.lowSample && playsRole(meta, c.champ, playerRole);
  const firstEligible = scored.find(isEligible);
  const top = firstEligible ?? scored[0];
  if (!top) return null;

  const all = new Map(scored.map((c) => [c.champ, { ...c, grade: gradeOf(c.value, top.value) }]));
  return {
    eligible: [...all.values()].filter(isEligible),
    all,
    best: all.get(top.champ)!,
    bestIsFallback: !firstEligible,
  };
}

export function gradePick(r: Ranking, champ: ChampId | null, pool: ChampId[] = []): PickResult {
  const poolBest = r.eligible.find((c) => pool.includes(c.champ));
  const reference = poolBest ?? r.best;
  const pick = champ === null ? null : r.all.get(champ);
  if (pick === undefined) throw new Error(`Campeón no disponible en este draft: ${champ}`);
  return {
    grade: pick ? gradeOf(pick.value, reference.value) : 0,
    pick,
    reference,
    absoluteBest: r.best,
    poolUsed: poolBest !== undefined,
  };
}
