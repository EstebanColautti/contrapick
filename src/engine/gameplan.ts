import { PLAN_TEXTS, type Step } from '../i18n/es';
import type { ChampAttrs, ChampId, Draft, Meta, Role } from '../shared/types';
import { joinNames, LEAD_MIN } from './explain';
import { isCarry } from './rules';
import { attrsOf, filled, peakOf } from './score';

// Plan de partida: lectura teórica del draft con los atributos y, en jungla, con lo medido.
// Solo explica; no cambia la nota.

const STYLES = ['teamfight', 'poke', 'pick', 'dive', 'protect', 'split'] as const;
export type Style = (typeof STYLES)[number];
export const PHASES = ['early', 'mid', 'late'] as const;
export type Phase = (typeof PHASES)[number];
export type Edge = 'ally' | 'enemy' | 'even';

export interface TeamRead { style: Style | null; who: ChampId[] }
interface PlanLine { step: Step; tone: 'good' | 'bad' }
export interface GamePlan {
  ally: TeamRead; // con el candidato
  enemy: TeamRead;
  phases: Record<Phase, PhasePlan>;
  measured: boolean; // fases medidas por duración para la mayoría de los diez
}
interface PhasePlan {
  edge: Edge;
  lead: number; // suma de curvas propia menos la rival, en puntos de winrate
  steps: PlanLine[]; // qué hacer, lo más importante primero
}

type Member = [ChampId, ChampAttrs];
const sum = (team: Member[], f: (a: ChampAttrs) => number) => team.reduce((s, [, a]) => s + f(a), 0);
const keyOf: Record<Style, (a: ChampAttrs) => boolean> = {
  teamfight: (a) => a.engage >= 2 || a.frontline >= 2,
  poke: (a) => a.poke >= 2,
  pick: (a) => a.cc >= 2 && a.frontline < 2 || a.style === 'burst',
  dive: (a) => a.dive >= 2,
  protect: (a) => a.peel >= 2 || isCarry(a),
  split: (a) => a.split >= 2,
};

// Base y escala de cada estilo: el percentil 75 y la distancia al 95 en equipos reales (5 campeones).
// Así cada estilo aparece cuando un equipo destaca en él, y gana el que más destaca.
const CALIBRATION: Record<Style, [number, number]> = {
  teamfight: [5, 2], poke: [5, 2], pick: [4, 1], dive: [7, 2], protect: [5, 2], split: [3, 1],
};

function raw(team: Member[]): Record<Style, number> {
  const bursts = team.filter(([, a]) => a.style === 'burst').length;
  return {
    teamfight: Math.min(sum(team, (a) => a.engage), sum(team, (a) => a.frontline)),
    poke: sum(team, (a) => a.poke),
    pick: bursts + sum(team, (a) => (a.cc >= 2 && a.frontline < 2 ? 1 : 0)),
    dive: sum(team, (a) => a.dive),
    protect: team.some(([, a]) => isCarry(a)) ? sum(team, (a) => a.peel) : 0,
    split: sum(team, (a) => a.split),
  };
}

/** Escalados al tamaño del equipo, que puede tener 4 (sin el pick). */
function scores(team: Member[]): Record<Style, number> {
  const r = raw(team);
  const size = 5 / Math.max(team.length, 1);
  return Object.fromEntries(STYLES.map((s) => [s, (r[s] * size - CALIBRATION[s][0]) / CALIBRATION[s][1]])) as Record<Style, number>;
}

export function readTeam(team: Member[]): TeamRead {
  const s = scores(team);
  const whoOf = (style: Style) => team.filter(([, a]) => keyOf[style](a)).map(([c]) => c);
  // Varios rasgos sueltos pueden sumar un estilo que nadie lleva: ese no cuenta.
  const best = STYLES.filter((x) => s[x] >= 0 && whoOf(x).length > 0).reduce<Style | null>((a, b) => (a && s[a] >= s[b] ? a : b), null);
  return { style: best, who: best ? whoOf(best) : [] };
}

/** Puntos de winrate en early, mid y late respecto del total del campeón. */
export type Curve = [number, number, number];
// Sin muestra se usa el escalado: un campeón de early gana 2 puntos más en partidas cortas y 2 menos en largas.
const THEORY: Record<ChampAttrs['scaling'], Curve> = { early: [2, 0, -2], mid: [0, 0, 0], late: [-2, 0, 2] };
const EDGE = 4; // diferencia de suma entre equipos para dar la fase a uno: un early contra un late en teoría

export function curveOf(meta: Meta, champ: ChampId, role: Role, a: ChampAttrs): { curve: Curve; measured: boolean } {
  const m = meta.phases?.[`${champ}|${role}`];
  return m ? { curve: m, measured: true } : { curve: THEORY[a.scaling], measured: false };
}
const earlyish = (k: Curve) => peakOf(k) === 'early';
const lateish = (k: Curve) => peakOf(k) === 'late';

const PHASE_STEPS = 2; // más pasos por fase cansan de leer

export function phases(ally: Curve[], enemy: Curve[]): Record<Phase, { edge: Edge; lead: number }> {
  const read = (i: number): { edge: Edge; lead: number } => {
    const lead = ally.reduce((t, k) => t + k[i]!, 0) - enemy.reduce((t, k) => t + k[i]!, 0);
    return { lead, edge: lead >= EDGE ? 'ally' : lead <= -EDGE ? 'enemy' : 'even' };
  };
  return { early: read(0), mid: read(1), late: read(2) };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };

/**
 * Ventaja medida contra el rival directo: `lane` en puntos de winrate y `lead` en súbditos a los 10 minutos.
 * `lane` es lo que da `laneMatchup`, para no decir de la línea algo distinto que la explicación.
 */
export function gamePlan(draft: Draft, meta: Meta, champ: ChampId, lane = 0, lead = 0): GamePlan {
  const role = draft.playerRole;
  const mine = draft.playerSide;
  const theirs = mine === 'blue' ? 'red' : 'blue';
  // Un soporte acompaña a alguien: no presiona un costado solo.
  const attrs = (c: ChampId, r: Role): ChampAttrs => (r === 'UTILITY' ? { ...attrsOf(c, meta, r), split: 0 } : attrsOf(c, meta, r));
  const allySlots = filled({ ...draft[mine], [role]: champ });
  const ally: Member[] = allySlots.map(([r, c]) => [c, attrs(c, r)]);
  const enemySlots = filled(draft[theirs]);
  const enemy: Member[] = enemySlots.map(([r, c]) => [c, attrs(c, r)]);
  const others = ally.filter(([c]) => c !== champ);
  const me = attrs(champ, role);
  const name = (c: ChampId) => meta.champions[c]?.name ?? c;
  const names = (cs: ChampId[]) => joinNames(cs.map(name));
  const T = PLAN_TEXTS;
  const steps: Record<Phase, PlanLine[]> = { early: [], mid: [], late: [] };
  const add = (phase: Phase, tone: PlanLine['tone'], step: Step) => { steps[phase].push({ tone, step }); };

  const allyRead = readTeam(ally);
  const enemyRead = readTeam(enemy);
  const curves = new Map<ChampId, { curve: Curve; measured: boolean }>(
    [...allySlots, ...enemySlots].map(([r, x]) => [x, curveOf(meta, x, r, attrs(x, r))]),
  );
  const curve = (x: ChampId) => curves.get(x)!.curve;
  const ph = phases(ally.map(([x]) => curve(x)), enemy.map(([x]) => curve(x)));
  const measured = [...curves.values()].filter((k) => k.measured).length > curves.size / 2;
  const mine_ = curve(champ);
  const c = name(champ);

  const pick = (team: Member[], f: (k: Curve) => boolean) => team.filter(([x]) => f(curve(x))).map(([x]) => x);
  const top = (team: Member[], score: (a: ChampAttrs, x: ChampId) => number) =>
    [...team].sort((x, y) => score(y[1], y[0]) - score(x[1], x[0]))[0];

  // Early: su curva frente a la del rival, sin decir lo contrario que la línea, y después la línea o la ruta.
  const rival = draft[theirs][role];
  const inLane = role === 'JUNGLE' || !rival ? 0 : Math.sign(lane);
  const enemyEarly = pick(enemy, earlyish);
  const allyEarly = pick(others, earlyish);
  if (ph.early.edge === 'enemy' && lateish(mine_) && enemyEarly.length > 0) {
    const away = enemyEarly.filter((x) => x !== rival);
    if (inLane <= 0) add('early', 'bad', T.surviveEarly(names(enemyEarly), c));
    else if (away.length > 0) add('early', 'bad', T.surviveMap(names(away)));
  } else if (ph.early.edge === 'enemy' && earlyish(mine_) && enemyEarly.length > 0 && inLane >= 0) add('early', 'good', T.matchEarly(names(enemyEarly), c));
  else if (ph.early.edge === 'ally' && earlyish(mine_) && allyEarly.length > 0) {
    add('early', 'good', inLane < 0 ? T.joinEarly(names(allyEarly)) : T.pushEarly(names([...allyEarly.slice(0, 2), champ])));
  }

  const prio = (a: ChampAttrs) => a.waveclear >= 2 && a.scaling !== 'late';
  if (role === 'JUNGLE') {
    // Invasiones, con lo medido en jungla.
    const all = Object.values(meta.jungle ?? {});
    const own = meta.jungle?.[champ];
    const other = rival ? meta.jungle?.[rival] : undefined;
    const strong = allySlots.filter(([r, x]) => r !== 'JUNGLE' && r !== 'UTILITY' && prio(attrs(x, r))).map(([, x]) => x);
    let sneaks = false;
    if (own && other && rival) {
      const often = median(all.map((j) => j.invade)) * 1.15;
      const fmt = (v: number) => v.toLocaleString('es', { maximumFractionDigits: 1 });
      const wins = own.duels >= other.duels;
      if (other.invade >= often) {
        // Los asesinatos en solitario son de cualquier partida: si el matchup medido dice lo contrario, no se afirma quién gana.
        if (lane === 0 || lane > 0 === wins) add('early', wins ? 'good' : 'bad', (wins ? T.holdsInvade : T.losesInvade)(name(rival), fmt(other.invade), c));
      } else if (own.invade >= often && lane >= 0) {
        sneaks = strong.length === 0;
        add('early', 'good', sneaks ? T.sneaks(c, fmt(own.invade), name(rival)) : T.invades(c, fmt(own.invade), name(rival), fmt(other.invade)));
      }
    }
    // La línea más fácil de gankear: un rival sin escape y un aliado que lo sujete.
    const lanes = (['TOP', 'MIDDLE', 'BOTTOM'] as const).flatMap((r) => {
      const b = draft[theirs][r];
      const them = b && attrs(b, r);
      if (!them || them.mobility > 1) return [];
      const seats: Role[] = r === 'BOTTOM' ? ['BOTTOM', 'UTILITY'] : [r]; // en bot suele sujetar el soporte
      return seats.flatMap((seat) => {
        const a = draft[mine][seat];
        const us = a && attrs(a, seat);
        return us && us.cc >= 1 ? [{ r, a, b, ease: us.cc - them.mobility * 2 + (us.scaling === 'early' ? 1 : 0) }] : [];
      });
    }).sort((x, y) => y.ease - x.ease);
    if (lanes[0]) add('early', 'good', T.gank(T.lanes[lanes[0].r], name(lanes[0].a), name(lanes[0].b)));
    // Con las líneas ganadas pero el duelo perdido, la prioridad sirve para los objetivos y no para invadir.
    if (strong.length >= 2) add('early', 'good', rival && lane < 0 ? T.junglePrioHard(names(strong), name(rival)) : T.junglePrio(names(strong)));
    else if (strong.length === 0 && !sneaks) add('early', 'bad', T.jungleNoPrio);
    else if (strong[0] && steps.early.length === 0) add('early', 'good', T.junglePrioOne(name(strong[0])));
  } else if (rival) {
    const advice = role === 'UTILITY' ? T.duo : T.lane;
    const matchup = Math.sign(lane);
    const farm = Math.abs(lead) < LEAD_MIN ? 0 : Math.sign(lead);
    const jungler = draft[theirs].JUNGLE;
    const ganker = jungler && attrs(jungler, 'JUNGLE');
    const ownJungler = draft[mine].JUNGLE;
    const lineOf = (): [PlanLine['tone'], (r: string) => Step] => {
      if (farm !== 0 && matchup === -farm) return farm > 0 ? ['good', advice.farmAheadHard] : ['bad', advice.farmBehindFine];
      if (matchup !== 0) return matchup > 0 ? ['good', advice.ahead] : ['bad', advice.behind];
      if (farm !== 0) return farm > 0 ? ['good', advice.farmAhead] : ['bad', advice.farmBehind];
      return ['good', advice.even];
    };
    const [tone, text] = lineOf();
    add('early', tone, text(name(rival)));
    if (ganker && me.mobility <= 1 && !me.rider && (ganker.dive >= 2 || ganker.engage >= 2)) add('early', 'bad', T.gankRisk(name(jungler)));
    else if (role === 'MIDDLE' && prio(me) && ownJungler && matchup >= 0 && farm >= 0) add('early', 'good', T.midPrio(c, name(ownJungler)));
  }

  // Mid: el plan del propio equipo, el mismo que se muestra (si no hay, el de los otros cuatro), y cómo negar el del rival.
  const ownRead = allyRead.style ? allyRead : readTeam(others);
  // En el plan de proteger se nombra a quienes protegen, no al tirador.
  const keepers = (read: TeamRead, team: Member[]) => {
    const peel = team.filter(([x, a]) => read.who.includes(x) && a.peel >= 2).map(([x]) => x);
    return read.style === 'protect' && peel.length > 0 ? peel : read.who;
  };
  const helpers = keepers(ownRead, ally).filter((x) => x !== champ);
  if (ownRead.style && helpers.length > 0) {
    const s = ownRead.style;
    const clash = (s === 'poke' && !me.ranged && me.poke === 0 && me.dive >= 2)
      || (s === 'teamfight' && me.split >= 2)
      || (s === 'protect' && me.dive >= 2 && me.peel === 0);
    // El tirador no se protege a sí mismo: lo protegen.
    if (s === 'protect' && isCarry(me) && (role === 'BOTTOM' || me.peel < 2)) add('mid', 'good', T.guarded(names(helpers), c));
    else if (keyOf[s](me)) add('mid', 'good', T.fits[s](names(helpers), c));
    else if (clash) add('mid', 'bad', T.clash[s as keyof typeof T.clash](names(helpers), c));
    else add('mid', 'good', T.follow[s](names(helpers), c));
  } else add('mid', 'good', me.split >= 2 ? T.splits(c) : ownRead.style ? T.alone(c) : T.noPlan(c));
  if (enemyRead.style) {
    const s = enemyRead.style;
    // Con el mismo plan en los dos equipos, negarlo sería decir que no se siga el propio.
    const answer = s === 'dive' && me.cc === 0 ? T.noControl : (s === ownRead.style && T.mirror[s]) || T.deny[s];
    add('mid', 'bad', answer(names(keepers(enemyRead, enemy))));
  }

  // Late: el trabajo del pick en la pelea, y después lo que cambia con el tiempo o las canalizaciones.
  const marksman = draft[theirs].BOTTOM;
  const target = top(enemy, (a, x) => (isCarry(a) ? 4 : 0) + (a.style === 'utility' ? -4 : 0) + (a.ranged ? 1 : 0) - a.frontline * 2 + (x === marksman ? 0.5 : 0));
  const threat = top(enemy, (a) => a.dive * 2 + a.engage);
  const adc = others.find(([x]) => x === draft[mine].BOTTOM);
  const ward = adc && adc[1].frontline === 0 ? adc : top(others, (a) => (isCarry(a) ? 4 : 0) + (a.ranged && a.style !== 'utility' ? 2 : 0) - a.frontline);
  const enemyLate = pick(enemy, lateish);
  const allyLate = pick(others, lateish);
  if (ph.late.edge === 'enemy' && earlyish(mine_) && enemyLate.length > 0) add('late', 'bad', T.closeEarly(names(enemyLate), c));
  if (ward && threat && me.peel >= 2 && threat[1].dive >= 2) add('late', 'good', T.guard(c, name(ward[0]), name(threat[0]), me.cc > 0));
  else if (target && me.engage >= 2 && me.frontline >= 2) add('late', 'good', T.open(c, name(target[0])));
  else if (target && me.dive >= 2) add('late', 'good', T.reach(c, name(target[0])));
  else if (threat && me.frontline === 0 && threat[1].dive >= 2) add('late', 'bad', T.beware(c, name(threat[0])));
  else if (me.frontline >= 2 && ward) add('late', 'good', T.front(c, name(ward[0])));
  else if (me.style === 'utility' && ward) add('late', 'good', T.stay(c, name(ward[0])));
  else if (target) add('late', 'good', T.steady(c, name(target[0])));
  const channelers = enemy.filter(([, a]) => a.channel >= 2).map(([x]) => x);
  const interrupters = enemy.filter(([, a]) => a.interrupt >= 2).map(([x]) => x);
  if (me.channel >= 2 && interrupters.length >= 2) add('late', 'bad', T.interrupted(names(interrupters), c));
  if (me.interrupt >= 2 && channelers.length > 0) add('late', 'good', T.interrupts(c, names(channelers)));
  if (ph.late.edge === 'enemy' && lateish(mine_) && enemyLate.length > 0) add('late', 'good', T.matchLate(names(enemyLate), c));
  else if (ph.late.edge === 'ally' && allyLate.length > 0) {
    // Dar paso a otro no le toca al tirador, ni sirve si quien escala es un soporte.
    const carries = role === 'BOTTOM' || !earlyish(mine_) ? [] : others.filter(([x, a]) => allyLate.includes(x) && a.style !== 'utility').map(([x]) => x);
    add('late', 'good', carries.length > 0 ? T.bridgeLate(names(carries), c) : T.waitLate(names(allyLate)));
  }

  const plan = (p: Phase): PhasePlan => ({ ...ph[p], steps: steps[p].slice(0, PHASE_STEPS) });
  return { ally: allyRead, enemy: enemyRead, phases: { early: plan('early'), mid: plan('mid'), late: plan('late') }, measured };
}
