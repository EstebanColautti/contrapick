import rawAttributes from '../data/attributes.json';
import { aiFor } from './ai';
import {
  ROLES, type ChampAttrs, type ChampId, type Draft, type Meta, type Role, type RoleData, type Team,
} from '../shared/types';
import {
  AI_WEIGHT, ANSWER_CUTS, CEILING_SLOPE, DAMAGE_K, DAMAGE_WEIGHT, GRADE_SLOPE, KIT_K, MIN_GAMES, NEUTRAL, PERFECT_FIT, SHIELD_CUTS, SUSTAIN_CUTS, TIE_SE, TRUE_PRIOR, WEIGHTS,
} from './config';
import { playsRole } from './roles';
import { compositionRules, type RuleHit } from './rules';
import { rides } from './kits';
import { itemAttrs } from './threats';

export interface Factor {
  kind: 'lane' | 'vs' | 'syn' | 'base' | 'lead' | 'rule';
  points: number; // aporte ponderado a la nota; la suma de todos es `value`
  raw?: number; // delta de winrate sin ponderar (lane, vs, syn, base) o súbditos de ventaja (lead)
  champ?: ChampId; // el otro campeón y su rol
  role?: Role;
  hit?: RuleHit;
  learned?: number; // de `points`, lo que la IA aprendió de esa pareja
}
export interface Candidate {
  champ: ChampId;
  value: number; // encaje con este draft: sin la fuerza general del campeón, que va aparte en el factor `base`
  se: number; // error estándar de `value`, en puntos; 0 sin `meta.K`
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
  tie: boolean; // la diferencia con `reference` está dentro del ruido
}

const attributes = rawAttributes as Record<string, ChampAttrs>;

const trueLevel = (t: number): ChampAttrs['trueDamage'] => (t >= 0.11 ? 3 : t >= 0.06 ? 2 : t >= 0.02 ? 1 : 0);

type Level = ChampAttrs['sustain'];
const levelOf = (x: number, cuts: readonly number[]): Level => cuts.filter((c) => x >= c).length as Level;

/**
 * Atributos del campeón. Con el rol, el reparto de daño (`ap`, `trueShare`, `trueDamage`) mezcla lo medido en
 * partidas con lo escrito a mano, según cuántas partidas hay: así cuentan las builds híbridas que de verdad se arman.
 */
export function attrsOf(champ: ChampId, meta: Meta, role?: Role): ChampAttrs {
  if (!role) return handOf(champ, meta);
  let known = measured.get(meta);
  if (!known) measured.set(meta, (known = new Map()));
  const key = `${champ}|${role}`;
  let a = known.get(key);
  if (!a) known.set(key, (a = measure(champ, meta, role)));
  return a;
}
// Un draft pide los mismos atributos cientos de veces, y `meta` no cambia una vez cargado.
const measured = new WeakMap<Meta, Map<string, ChampAttrs>>();
const handOf = (champ: ChampId, meta: Meta): ChampAttrs => attributes[meta.champions[champ]?.id ?? ''] ?? NEUTRAL;

function measure(champ: ChampId, meta: Meta, role: Role): ChampAttrs {
  const hand = handOf(champ, meta);
  let a: ChampAttrs = { ...itemAttrs(champ, role, meta), ...hand, dmgWeight: DAMAGE_WEIGHT[role], ...(rides(champ, meta) && { rider: true as const }) };
  const phases = meta.phases?.[`${champ}|${role}`];
  if (phases) a.peak = peakOf(phases);
  const m = meta.damage?.[`${champ}|${role}`];
  if (m) {
    const t0 = TRUE_PRIOR[a.trueDamage];
    const w = m[3] / (m[3] + DAMAGE_K);
    const phys = w * m[0] + (1 - w) * (1 - a.ap) * (1 - t0);
    const magic = w * m[1] + (1 - w) * a.ap * (1 - t0);
    const trueShare = w * m[2] + (1 - w) * t0;
    a = { ...a, ap: phys + magic > 0 ? magic / (phys + magic) : a.ap, trueShare, trueDamage: trueLevel(trueShare) };
  }
  const k = meta.kit?.[`${champ}|${role}`];
  if (k) {
    // Cuánto pesa lo medido frente a lo escrito a mano.
    const w = k.games / (k.games + KIT_K);
    const mix = (measured: number, written: number) => Math.round(w * measured + (1 - w) * written) as Level;
    const answer = (vs: number | undefined, written: Level) => (vs === undefined ? written : mix(levelOf(vs, ANSWER_CUTS), written));
    a = {
      ...a,
      sustain: mix(levelOf(k.sustain, SUSTAIN_CUTS), a.sustain),
      shields: mix(levelOf(k.shields, SHIELD_CUTS), a.shields),
      antiHeal: answer(k.vsHeal, a.antiHeal),
      shieldBreak: answer(k.vsShield, a.shieldBreak),
      ...(k.build.percentHp === undefined ? {} : { percentHp: w * k.build.percentHp }),
    };
  }
  return a;
}

const PEAK_GAP = 2; // puntos de winrate entre partidas cortas y largas desde los que se nota
/** Cuándo gana más, según su winrate en partidas cortas, medias y largas. */
export const peakOf = ([early, , late]: readonly [number, number, number]): ChampAttrs['scaling'] =>
  (late - early >= PEAK_GAP ? 'late' : early - late >= PEAK_GAP ? 'early' : 'mid');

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

/** Varianza del delta de un par, en puntos al cuadrado: 1e4 · 0.25 / (partidas esperadas juntos + K). */
function pairVariance(K: number, games: number, meta: Meta, role: Role, other: ChampId, total: number): number {
  return (1e4 * 0.25) / ((total > 0 ? (games * (meta.games_in_role[role][other] ?? 0)) / total : 0) + K);
}
const roleTotal = (meta: Meta, role: Role): number => Object.values(meta.games_in_role[role]).reduce((a, b) => a + b, 0);

/** Si el delta de un par pasa de medio error estándar; por debajo, hasta el signo es casi un azar. */
export function isClear(
  raw: number, kind: 'lane' | 'vs' | 'syn', [role, champ]: [Role, ChampId], [otherRole, other]: [Role, ChampId], meta: Meta,
): boolean {
  if (!meta.K) return true;
  const games = meta.games_in_role[role][champ] ?? 0;
  return Math.abs(raw) >= 0.5 * Math.sqrt(pairVariance(meta.K[kind], games, meta, otherRole, other, roleTotal(meta, otherRole)));
}

const ceilingOf = (value: number): number => 5 - Math.max(0, PERFECT_FIT - value) * CEILING_SLOPE;

/** Lo que se aleja de la referencia, con un tope: ni el mejor llega a 5,0 si no encaja perfecto. */
export function gradeOf(value: number, refValue: number): number {
  const grade = Math.max(0, Math.min(ceilingOf(value), ceilingOf(refValue) - (refValue - value) * GRADE_SLOPE));
  return Math.round(grade * 10 + 1e-9) / 10; // 1e-9: un x.x5 exacto no debe bajar por la coma flotante
}

export function scoreDraft(draft: Draft, meta: Meta, data: RoleData): Ranking | null {
  const { playerRole, playerSide } = draft;
  const allies = filled(draft[playerSide]);
  const enemies = filled(draft[playerSide === 'blue' ? 'red' : 'blue']);
  const allyAttrs = allies.map(([r, c]): [ChampId, ChampAttrs] => [c, attrsOf(c, meta, r)]);
  const enemyAttrs = enemies.map(([r, c]) => attrsOf(c, meta, r));
  const ai = aiFor(playerRole, allies, enemies, meta);
  const games = (champ: ChampId): number => meta.games_in_role[playerRole][champ] ?? 0;
  const totals = Object.fromEntries(ROLES.map((r) => [r, roleTotal(meta, r)]));

  // La fuerza general no entra en la nota: enseñaría a elegir siempre al mismo campeón. Fuera del rol sí cuenta,
  // y solo en contra: sin partidas que lo midan, el encaje saldría casi neutro y parecería un pick razonable.
  const inRole = (champ: ChampId): boolean => games(champ) >= MIN_GAMES && playsRole(meta, champ, playerRole);

  // Varianza de la base (si cuenta) y de cada par con un rival o aliado, tenga o no entrada publicada, por su peso
  // al cuadrado. Sin la entrada, menos datos no deben dar menos error. Las reglas y `lead` no suman.
  const standardError = (champ: ChampId): number => {
    const K = meta.K;
    if (!K) return 0;
    const pairs: { kind: 'lane' | 'vs' | 'syn'; role: Role; champ: ChampId }[] = [
      ...enemies.map(([role, c]) => ({ kind: role === playerRole ? 'lane' as const : 'vs' as const, role, champ: c })),
      ...allies.map(([role, c]) => ({ kind: 'syn' as const, role, champ: c })),
    ];
    const g = games(champ);
    let variance = inRole(champ) ? 0 : (WEIGHTS.base ** 2 * 1e4 * 0.25) / (g + K.base);
    for (const p of pairs) {
      variance += WEIGHTS[p.kind] ** 2 * pairVariance(K[p.kind], g, meta, p.role, p.champ, totals[p.role]!);
    }
    return Math.sqrt(variance);
  };

  const score = (champ: ChampId): Omit<Candidate, 'grade'> => {
    const factors: Factor[] = [];
    const addStat = (kind: keyof typeof WEIGHTS, raw = 0, other?: { champ: ChampId; role: Role }) => {
      if (raw !== 0) factors.push({ kind, points: WEIGHTS[kind] * raw, raw, ...other });
    };
    for (const [role, enemy] of enemies) {
      const kind = role === playerRole ? 'lane' : 'vs';
      addStat(kind, data[kind][champ]?.[enemy], { champ: enemy, role });
      if (kind === 'lane') addStat('lead', data.lead?.[champ]?.[enemy], { champ: enemy, role });
    }
    for (const [role, ally] of allies) {
      addStat('syn', data.syn[champ]?.[role]?.[ally], { champ: ally, role });
    }
    // Sin partidas en el rol: el winrate típico de los picks fuera de rol.
    const base = data.base[champ] ?? meta.off_role;
    if (base !== 0) factors.push({ kind: 'base', points: inRole(champ) ? 0 : Math.min(0, WEIGHTS.base * base), raw: base });
    for (const hit of compositionRules(allyAttrs, [champ, attrsOf(champ, meta, playerRole)], enemyAttrs)) {
      factors.push({ kind: 'rule', points: hit.points, hit });
    }
    // Lo medido y lo aprendido de una pareja van juntos: por separado podrían contarse como dos razones opuestas.
    for (const { points, ...pair } of ai?.(champ) ?? []) {
      const learned = AI_WEIGHT * points;
      const same = factors.find((f) => f.kind === pair.kind && f.role === pair.role);
      if (same) Object.assign(same, { points: same.points + learned, learned });
      else factors.push({ ...pair, points: learned, learned });
    }
    const lowSample = games(champ) < MIN_GAMES;
    return { champ, value: factors.reduce((t, f) => t + f.points, 0), se: standardError(champ), factors, lowSample };
  };

  const scored = available(draft, meta)
    .map(score)
    .sort((a, b) => b.value - a.value || games(b.champ) - games(a.champ) || Number(a.champ) - Number(b.champ));
  const isEligible = (c: { champ: ChampId }) => inRole(c.champ);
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
  // Valor absoluto: con un pool, el pick puede superar a la referencia y eso también es estar dentro del ruido.
  const tie = pick != null && pick.champ !== reference.champ
    && Math.abs(reference.value - pick.value) < TIE_SE * Math.hypot(pick.se, reference.se);
  return {
    grade: pick ? gradeOf(pick.value, reference.value) : 0,
    pick,
    reference,
    absoluteBest: r.best,
    poolUsed: poolBest !== undefined,
    tie,
  };
}
