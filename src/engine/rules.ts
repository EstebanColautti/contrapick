import type { ChampAttrs, ChampId } from '../shared/types';
import { NEUTRAL, RULE_WEIGHTS } from './config';

export type RuleId =
  | 'dmgBalance' | 'frontline' | 'engage' | 'peel'
  | 'enemyDmg' | 'enemyHeal' | 'enemyShields' | 'enemyTanks' | 'enemyDive' | 'enemyPoke';

export interface RuleHit {
  rule: RuleId;
  points: number;
  effect: 'fixes' | 'lacks' | 'counters'; // 'counters' puede restar: el candidato sufre la amenaza
  dmg?: 'AD' | 'AP';
  ref?: ChampId;
}

const MIN_POINTS = 0.05;

const weighted = (rule: RuleId, points: number): number => points * (RULE_WEIGHTS[rule] ?? 1);

type Level = 'frontline' | 'engage' | 'peel' | 'sustain' | 'shields' | 'dive' | 'poke';

const sum = (team: ChampAttrs[], key: Level): number => team.reduce((t, a) => t + a[key], 0);

// Se redondea para que los umbrales no dependan del orden de la suma en coma flotante.
const meanAp = (team: ChampAttrs[]): number =>
  Math.round((team.reduce((t, a) => t + a.ap, 0) / team.length) * 1e9) / 1e9;

const dmgType = (ap: number): 'AD' | 'AP' => (ap < 0.5 ? 'AD' : 'AP');

export function isCarry(a: ChampAttrs): boolean {
  return a.ranged && a.scaling === 'late' && a.style === 'sustained';
}

function dmgPenalty(team: ChampAttrs[]): number {
  const s = meanAp(team);
  return -6 * Math.max(0, 0.25 - s, s - 0.75);
}
const frontlinePenalty = (team: ChampAttrs[]): number => -0.5 * Math.max(0, 4 - sum(team, 'frontline'));
const engagePenalty = (team: ChampAttrs[]): number => -0.5 * Math.max(0, 3 - sum(team, 'engage'));
const peelPenalty = (team: ChampAttrs[]): number =>
  team.some(isCarry) ? -0.4 * Math.max(0, 3 - sum(team, 'peel')) : 0;

/** `allies` va en orden de ROLES. */
export function compositionRules(
  allies: [ChampId, ChampAttrs][],
  [candId, cand]: [ChampId, ChampAttrs],
  enemies: ChampAttrs[],
): RuleHit[] {
  const allyAttrs = allies.map(([, a]) => a);
  const withCand = [...allyAttrs, cand];
  const withNeutral = [...allyAttrs, NEUTRAL];
  const hits: RuleHit[] = [];

  const add = (hit: RuleHit) => {
    if (Math.abs(hit.points) >= MIN_POINTS) hits.push(hit);
  };
  const own = (rule: RuleId, penalty: (team: ChampAttrs[]) => number): RuleHit => {
    const points = weighted(rule, penalty(withCand) - penalty(withNeutral));
    return { rule, points, effect: points > 0 ? 'fixes' : 'lacks' };
  };

  const balance = own('dmgBalance', dmgPenalty);
  add({ ...balance, dmg: dmgType(meanAp(balance.effect === 'fixes' ? allyAttrs : withCand)) });
  add(own('frontline', frontlinePenalty));
  add(own('engage', engagePenalty));
  add({ ...own('peel', peelPenalty), ref: allies.find(([, a]) => isCarry(a))?.[0] ?? candId });

  for (const hit of counterRules(cand, enemies)) add(hit);
  return hits;
}

function counterRules(cand: ChampAttrs, enemies: ChampAttrs[]): RuleHit[] {
  const hits: RuleHit[] = [];
  const add = (hit: RuleHit) => hits.push(hit);
  const counter = (rule: RuleId, points: number): RuleHit => ({ rule, points: weighted(rule, points), effect: 'counters' });

  const enemyAp = meanAp(enemies);
  if (enemyAp <= 0.3 || enemyAp >= 0.7) {
    add({ ...counter('enemyDmg', 0.2 * (cand.frontline - 1)), dmg: dmgType(enemyAp) });
  }
  if (sum(enemies, 'sustain') >= 6) add(counter('enemyHeal', 0.2 * cand.antiHeal));
  if (sum(enemies, 'shields') >= 6) add(counter('enemyShields', 0.2 * cand.shieldBreak));
  if (sum(enemies, 'frontline') >= 7) add(counter('enemyTanks', 0.2 * cand.trueDamage));
  if (sum(enemies, 'dive') >= 9) add(counter('enemyDive', 0.2 * (cand.peel - 1)));
  if (sum(enemies, 'poke') >= 6) add(counter('enemyPoke', 0.2 * (Math.max(cand.engage, cand.dive) - 1)));

  return hits;
}

/** Puntos de cada regla para un equipo completo, con los que se mide si las reglas predicen victorias. */
export function teamRules(team: ChampAttrs[], enemies: ChampAttrs[]): Partial<Record<RuleId, number>> {
  const points: Partial<Record<RuleId, number>> = {
    dmgBalance: weighted('dmgBalance', dmgPenalty(team)),
    frontline: weighted('frontline', frontlinePenalty(team)),
    engage: weighted('engage', engagePenalty(team)),
    peel: weighted('peel', peelPenalty(team)),
  };
  for (const hit of team.flatMap((a) => counterRules(a, enemies))) {
    points[hit.rule] = (points[hit.rule] ?? 0) + hit.points;
  }
  return points;
}
