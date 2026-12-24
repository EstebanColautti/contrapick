import type { ChampAttrs, ChampId } from '../shared/types';
import { DAMAGE_SKEW, NEUTRAL, RULE_WEIGHTS, THREATS, TRUE_PRIOR } from './config';
import { need } from './threats';

export type RuleId =
  | 'dmgBalance' | 'frontline' | 'engage' | 'peel'
  | 'enemyDmg' | 'enemyHeal' | 'enemyShields' | 'enemyTanks' | 'enemyDive' | 'enemyPoke';

export interface RuleHit {
  rule: RuleId;
  points: number;
  effect: 'fixes' | 'lacks' | 'counters'; // 'counters' puede restar: el candidato sufre la amenaza
  dmg?: 'AD' | 'AP';
  hybrid?: boolean; // dmgBalance: el candidato pega físico y mágico
  via?: 'true' | 'percent'; // enemyTanks: qué aporta más, daño verdadero o ítems de % de vida
  ref?: ChampId;
}

const MIN_POINTS = 0.05;
const MAX_URGENCY = 1.5;

const weighted = (rule: RuleId, points: number): number => points * (RULE_WEIGHTS[rule] ?? 1);

type Level = 'frontline' | 'engage' | 'peel' | 'sustain' | 'shields' | 'dive' | 'poke';

export const sum = (team: ChampAttrs[], key: Level): number => team.reduce((t, a) => t + a[key], 0);

const trueShareOf = (a: ChampAttrs): number => a.trueShare ?? TRUE_PRIOR[a.trueDamage];

/** Reparto de daño del equipo, según lo que aporta cada rol. El verdadero no se resiste: no cuenta ni como físico ni como mágico. */
export function mix(team: ChampAttrs[]): { phys: number; magic: number } {
  let phys = 0;
  let magic = 0;
  let total = 0;
  for (const a of team) {
    const w = a.dmgWeight ?? 1;
    const dealt = w * (1 - trueShareOf(a));
    total += w;
    magic += a.ap * dealt;
    phys += (1 - a.ap) * dealt;
  }
  // Se redondea para que los umbrales no dependan del orden de la suma en coma flotante.
  const r = (x: number) => Math.round((x / total) * 1e9) / 1e9;
  return { phys: r(phys), magic: r(magic) };
}

export const dmgType = (m: { phys: number; magic: number }): 'AD' | 'AP' => (m.magic > m.phys ? 'AP' : 'AD');
/** Lo que una sola resistencia bloquea del daño del equipo. */
export const blockable = (m: { phys: number; magic: number }): number => Math.max(m.phys, m.magic);
const isHybrid = (a: ChampAttrs): boolean => Math.min(a.ap, 1 - a.ap) * (1 - trueShareOf(a)) >= 0.25;

export function isCarry(a: ChampAttrs): boolean {
  return a.ranged && a.scaling === 'late' && a.style === 'sustained';
}

const dmgPenalty = (team: ChampAttrs[]): number => {
  const { phys, magic } = mix(team);
  const over = (x: number, { from, cost }: { from: number; cost: number }) => cost * Math.max(0, x - from);
  return -over(phys, DAMAGE_SKEW.phys) - over(magic, DAMAGE_SKEW.magic) + 0; // +0 evita -0
};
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
  const withNeutral = [...allyAttrs, { ...NEUTRAL, dmgWeight: cand.dmgWeight }];
  const hits: RuleHit[] = [];

  const add = (hit: RuleHit) => {
    if (Math.abs(hit.points) >= MIN_POINTS) hits.push(hit);
  };
  const own = (rule: RuleId, penalty: (team: ChampAttrs[]) => number): RuleHit => {
    const points = weighted(rule, penalty(withCand) - penalty(withNeutral));
    return { rule, points, effect: points > 0 ? 'fixes' : 'lacks' };
  };

  const balance = own('dmgBalance', dmgPenalty);
  add({ ...balance, dmg: dmgType(mix(balance.effect === 'fixes' ? allyAttrs : withCand)), hybrid: isHybrid(cand) });
  add(own('frontline', frontlinePenalty));
  add(own('engage', engagePenalty));
  add({ ...own('peel', peelPenalty), ref: allies.find(([, a]) => isCarry(a))?.[0] ?? candId });

  for (const hit of counterRules(cand, enemies)) add(hit);
  return hits;
}

function counterRules(cand: ChampAttrs, enemies: ChampAttrs[]): RuleHit[] {
  const hits: RuleHit[] = [];
  const add = (hit: RuleHit) => { if (hit.points !== 0) hits.push(hit); };
  const counter = (rule: RuleId, points: number): RuleHit => ({ rule, points: weighted(rule, points), effect: 'counters' });

  const enemyMix = mix(enemies);
  if (blockable(enemyMix) >= THREATS.damage) {
    add({ ...counter('enemyDmg', 0.2 * (cand.frontline - 1)), dmg: dmgType(enemyMix) });
  }
  // Lo que de verdad curan o escudan, contra lo que este campeón arma y aplica bien.
  const urgency = (key: 'healing' | 'attackHealing' | 'shielding') => {
    const n = need(enemies.map((a) => a[key] ?? 0));
    return n >= 1 ? Math.min(MAX_URGENCY, n) : 0;
  };
  const thorns = cand.frontline >= 2 ? (cand.thorns ?? 0) * urgency('attackHealing') : 0;
  add(counter('enemyHeal', Math.max((cand.cutsHeal ?? 0) * urgency('healing'), thorns)));
  add(counter('enemyShields', (cand.cutsShields ?? 0) * urgency('shielding')));
  if (sum(enemies, 'frontline') >= THREATS.tanks) {
    const fromTrue = trueShareOf(cand) / 0.045;
    const fromItems = 3 * (cand.percentHp ?? 0);
    add({ ...counter('enemyTanks', 0.2 * Math.min(3, fromTrue + fromItems)), via: fromItems > fromTrue ? 'percent' : 'true' });
  }
  if (sum(enemies, 'dive') >= 9) add(counter('enemyDive', 0.2 * (cand.peel - 1)));
  if (sum(enemies, 'poke') >= 6) {
    // Quien también desgasta o se cura no lo sufre: medido en las partidas.
    const answers = cand.poke >= 2 || (cand.healing ?? cand.sustain) >= 2;
    add(counter('enemyPoke', 0.2 * Math.max(answers ? 0 : -1, Math.max(cand.engage, cand.dive) - 1)));
  }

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
