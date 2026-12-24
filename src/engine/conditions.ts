import type { ChampAttrs, ChampId, Draft, Meta, Role } from '../shared/types';
import { isCarry } from './rules';
import { attrsOf, filled } from './score';

type Check = (a: ChampAttrs) => boolean;

const noEscape: Check = (a) => a.mobility === 0;
const mobile: Check = (a) => a.mobility >= 2;
export const tank: Check = (a) => a.frontline >= 2;
const hasCC: Check = (a) => a.cc >= 2;
const engages: Check = (a) => a.engage >= 2;
const dives: Check = (a) => a.dive >= 2;
const peels: Check = (a) => a.peel >= 2;
const pokes: Check = (a) => a.poke >= 2;
// La de sus habilidades e ítems: la medida por minuto cuenta la que da la jungla a cualquiera.
export const heals: Check = (a) => (a.healing ?? a.sustain) >= 2;
/** Cubre a los demás: el escudo que solo es para sí mismo no cuenta. */
export const shields: Check = (a) => a.shields >= 2 && a.shieldsAllies === true;
const bursts: Check = (a) => a.style === 'burst';
const late: Check = (a) => a.scaling === 'late';
const lateGame: Check = (a) => (a.peak ?? a.scaling) === 'late';
export const ad: Check = (a) => a.ap < 0.5;
export const ap: Check = (a) => a.ap >= 0.5;
// Quién carga el daño, para nombrarlo en las reglas: un soporte de apoyo no.
const carriesAD: Check = (a) => ad(a) && a.style !== 'utility';
const carriesAP: Check = (a) => ap(a) && a.style !== 'utility';

/** Sobre el rival de línea. */
const LANE = {
  laneMelee: (a) => !a.ranged,
  laneRanged: (a) => a.ranged && !a.rider,
  laneNoEscape: noEscape,
  laneMobile: mobile,
  laneBurst: bursts,
  lanePoke: pokes,
  laneTank: (a) => a.frontline === 3,
  laneSustain: heals,
  laneEngage: engages,
  laneCC: hasCC,
  laneEarly: (a) => a.scaling === 'early',
  laneLate: late,
} satisfies Record<string, Check>;

/** Mínimo de campeones del equipo que deben cumplir. */
const ENEMY = {
  enemyNoEscape: [2, noEscape],
  enemyMobile: [3, mobile],
  enemyMelee: [3, (a) => !a.ranged],
  enemyRanged: [3, (a) => a.ranged],
  enemyTanks: [2, tank],
  enemySquishy: [3, (a) => a.frontline === 0 && !a.rider],
  enemyCC: [3, hasCC],
  enemyEngage: [2, engages],
  enemyDive: [2, dives],
  enemyBurst: [2, bursts],
  enemyPoke: [2, pokes],
  // A quién se le corta la curación o se le rompe el escudo de verdad, contando sus ítems.
  enemyHeal: [2, heals],
  enemyShields: [1, (a) => (a.shielding ?? a.shields) >= 2],
  enemyPeel: [2, peels],
  enemyAD: [4, ad],
  enemyAP: [4, ap],
  enemyADMost: [3, carriesAD],
  enemyAPMost: [3, carriesAP],
  enemyLate: [3, lateGame],
} satisfies Record<string, [number, Check]>;

const ALLY = {
  allyEngage: [1, engages],
  allyCC: [2, hasCC],
  allyPeel: [1, peels],
  allyCarry: [1, isCarry],
  allyShields: [1, shields],
  allyDive: [1, dives],
  allyPoke: [2, pokes],
  allyBurst: [2, bursts],
  allyTank: [1, tank],
  allyAD: [4, ad],
  allyAP: [4, ap],
  allyADMost: [2, carriesAD],
  allyAPMost: [2, carriesAP],
} satisfies Record<string, [number, Check]>;

/** Se cumplen si ningún aliado lo tiene. */
const ABSENCE = {
  allyNoTank: tank,
  allyNoEngage: engages,
  allyNoPeel: peels,
} satisfies Record<string, Check>;

/** Alcance propio contra el del rival de línea; se evalúan por candidato (`rangeConditions`). */
const RANGE = ['laneOutranges', 'laneOutranged'] as const;
const RANGE_GAP = 150;
export const RANGED_FROM = 300; // desde este alcance base un campeón es a distancia

export type Condition = (typeof RANGE)[number] | keyof typeof LANE | keyof typeof ENEMY | keyof typeof ALLY | keyof typeof ABSENCE;
export const CONDITIONS = [...RANGE, ...[LANE, ENEMY, ALLY, ABSENCE].flatMap((group) => Object.keys(group))] as Condition[];

/** Campeones que cumplen cada condición, o null si no se cumple. */
export type MetConditions = Record<Condition, ChampId[] | null>;

export const isAbsence = (c: Condition): boolean => c in ABSENCE;

/** 0: rival de línea; 1: nombra campeones; 2: ausencia. */
export const specificity = (c: Condition): number => (c in LANE || (RANGE as readonly string[]).includes(c) ? 0 : isAbsence(c) ? 2 : 1);

export function metConditions(draft: Draft, meta: Meta): MetConditions {
  const { playerRole, playerSide } = draft;
  const allies = filled(draft[playerSide]);
  const enemies = filled(draft[playerSide === 'blue' ? 'red' : 'blue']);
  const matching = (team: typeof allies, check: Check): ChampId[] =>
    team.filter(([r, c]) => check(attrsOf(c, meta, r))).map(([, c]) => c);
  const atLeast = (min: number, who: ChampId[]) => (who.length >= min ? who : null);
  const evaluate = <T>(group: Record<string, T>, f: (rule: T) => ChampId[] | null) =>
    Object.entries(group).map(([name, rule]) => [name, f(rule)]);

  const opponent = enemies.filter(([role]) => role === playerRole);
  return Object.fromEntries([
    ...RANGE.map((c) => [c, null]),
    ...evaluate<Check>(LANE, (check) => atLeast(1, matching(opponent, check))),
    ...evaluate<[number, Check]>(ENEMY, ([min, check]) => atLeast(min, matching(enemies, check))),
    ...evaluate<[number, Check]>(ALLY, ([min, check]) => atLeast(min, matching(allies, check))),
    ...evaluate<Check>(ABSENCE, (check) => (matching(allies, check).length === 0 ? [] : null)),
  ]) as MetConditions;
}

/**
 * Alcance del candidato contra el rival de línea (el de `met.laneMelee/laneRanged`).
 * Sin rival, sin alcance o con un alcance que contradice `ranged` (campeones que se transforman), no se afirma nada.
 */
export function rangeConditions(
  champ: ChampId, role: Role | undefined, met: MetConditions, meta: Meta,
): Pick<MetConditions, (typeof RANGE)[number]> {
  const none = { laneOutranges: null, laneOutranged: null };
  const rival = (met.laneMelee ?? met.laneRanged)?.[0];
  if (rival === undefined || !role || role === 'JUNGLE') return none;
  const own = meta.champions[champ]?.range;
  const other = meta.champions[rival]?.range;
  const consistent = (c: ChampId, range: number) => (range >= RANGED_FROM) === attrsOf(c, meta).ranged;
  if (own === undefined || other === undefined || !consistent(champ, own) || !consistent(rival, other)) return none;
  return {
    laneOutranges: own >= other + RANGE_GAP ? [rival] : null,
    laneOutranged: other >= own + RANGE_GAP ? [rival] : null,
  };
}
