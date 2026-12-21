import { PLAN_TEXTS } from '../i18n/es';
import type { ChampAttrs, ChampId, Draft, Meta, Role } from '../shared/types';
import { joinNames } from './explain';
import { isCarry } from './rules';
import { attrsOf, filled } from './score';

// Plan de partida: lectura teórica del draft con los atributos y, en jungla, con lo medido.
// Solo explica; no cambia la nota.

export const STYLES = ['teamfight', 'poke', 'pick', 'dive', 'protect', 'split'] as const;
export type Style = (typeof STYLES)[number];
export const PHASES = ['early', 'mid', 'late'] as const;
export type Phase = (typeof PHASES)[number];
export type Edge = 'ally' | 'enemy' | 'even';

export interface TeamRead { style: Style | null; who: ChampId[] }
export interface PlanLine { text: string; tone: 'good' | 'bad' }
export interface GamePlan {
  ally: TeamRead; // con el candidato
  enemy: TeamRead;
  phases: Record<Phase, Edge>;
  measured: boolean; // fases medidas por duración para la mayoría de los diez
  lines: PlanLine[];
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
  const best = STYLES.reduce((a, b) => (s[b] > s[a] ? b : a));
  if (s[best] < 0) return { style: null, who: [] };
  return { style: best, who: team.filter(([, a]) => keyOf[best](a)).map(([c]) => c) };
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
const earlyish = (k: Curve) => k[0] - k[2] >= 2;
const lateish = (k: Curve) => k[2] - k[0] >= 2;

export function phases(ally: Curve[], enemy: Curve[]): Record<Phase, Edge> {
  const edge = (i: number): Edge => {
    const d = ally.reduce((t, k) => t + k[i]!, 0) - enemy.reduce((t, k) => t + k[i]!, 0);
    return d >= EDGE ? 'ally' : d <= -EDGE ? 'enemy' : 'even';
  };
  return { early: edge(0), mid: edge(1), late: edge(2) };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };

export function gamePlan(draft: Draft, meta: Meta, champ: ChampId, role: Role = draft.playerRole): GamePlan {
  const mine = draft.playerSide;
  const theirs = mine === 'blue' ? 'red' : 'blue';
  const attrs = (c: ChampId, r: Role) => attrsOf(c, meta, r);
  const allySlots = filled({ ...draft[mine], [role]: champ });
  const ally: Member[] = allySlots.map(([r, c]) => [c, attrs(c, r)]);
  const enemySlots = filled(draft[theirs]);
  const enemy: Member[] = enemySlots.map(([r, c]) => [c, attrs(c, r)]);
  const others = ally.filter(([c]) => c !== champ);
  const me = attrs(champ, role);
  const name = (c: ChampId) => meta.champions[c]?.name ?? c;
  const names = (cs: ChampId[]) => joinNames(cs.map(name));
  const T = PLAN_TEXTS;
  const lines: PlanLine[] = [];
  const add = (tone: PlanLine['tone'], text: string | null) => { if (text) lines.push({ tone, text }); };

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

  // Encaje con el plan del propio equipo, el mismo que se muestra; si no hay, con el de los otros cuatro.
  const ownRead = allyRead.style ? allyRead : readTeam(others);
  const helpers = ownRead.who.filter((x) => x !== champ);
  if (ownRead.style && helpers.length > 0) {
    const fits = keyOf[ownRead.style](me);
    const clash = (ownRead.style === 'poke' && !me.ranged && me.poke === 0 && me.dive >= 2)
      || (ownRead.style === 'teamfight' && me.split >= 2)
      || (ownRead.style === 'protect' && me.dive >= 2 && me.peel === 0);
    if (fits) add('good', T.fits[ownRead.style](names(helpers), c));
    else if (clash) add('bad', T.clash[ownRead.style](names(helpers), c));
  }

  // Fases: su curva frente a la del rival.
  const pick = (team: Member[], f: (k: Curve) => boolean) => team.filter(([x]) => f(curve(x))).map(([x]) => x);
  const enemyEarly = pick(enemy, earlyish);
  if (ph.early === 'enemy' && lateish(mine_) && enemyEarly.length > 0) add('bad', T.surviveEarly(names(enemyEarly), c));
  else if (ph.early === 'enemy' && earlyish(mine_) && enemyEarly.length > 0) add('good', T.matchEarly(names(enemyEarly), c));
  const enemyLate = pick(enemy, lateish);
  if (ph.late === 'enemy' && earlyish(mine_) && enemyLate.length > 0) add('good', T.closeEarly(names(enemyLate), c));
  else if (ph.late === 'enemy' && lateish(mine_) && enemyLate.length > 0) add('good', T.matchLate(names(enemyLate), c));
  const allyEarly = pick(others, earlyish);
  if (ph.early === 'ally' && earlyish(mine_) && allyEarly.length > 0) add('good', T.pushEarly(names(allyEarly), c));
  const allyLate = pick(others, lateish);
  if (ph.late === 'ally' && earlyish(mine_) && allyLate.length > 0) add('good', T.bridgeLate(names(allyLate), c));

  // Prioridad de líneas: quién limpia rápido y gana su línea temprano.
  const prio = (a: ChampAttrs) => a.waveclear >= 2 && a.scaling !== 'late';
  if (role === 'JUNGLE') {
    const lanes = allySlots.filter(([r, x]) => r !== 'JUNGLE' && r !== 'UTILITY' && prio(attrs(x, r))).map(([, x]) => x);
    if (lanes.length >= 2) add('good', T.junglePrio(names(lanes)));
    else if (lanes.length === 0) add('bad', T.jungleNoPrio);
  } else if (role === 'MIDDLE' && prio(me)) {
    const jungler = draft[mine].JUNGLE;
    if (jungler) add('good', T.midPrio(c, name(jungler)));
  }

  // Invasiones, con lo medido en jungla.
  if (role === 'JUNGLE') {
    const rival = draft[theirs].JUNGLE;
    const all = Object.values(meta.jungle ?? {});
    const own = meta.jungle?.[champ];
    const other = rival ? meta.jungle?.[rival] : undefined;
    if (own && other && rival && all.length > 0) {
      const mid = median(all.map((j) => j.invade));
      const fmt = (v: number) => v.toLocaleString('es', { maximumFractionDigits: 1 });
      if (own.invade >= mid * 1.15 && own.invade > other.invade) add('good', T.invades(c, fmt(own.invade), name(rival), fmt(other.invade)));
      if (other.invade >= mid * 1.15) {
        add(own.duels >= other.duels ? 'good' : 'bad',
          (own.duels >= other.duels ? T.holdsInvade : T.losesInvade)(name(rival), fmt(other.invade), c));
      }
    }
  }

  // Cortar canalizaciones y que se las corten.
  const channelers = enemy.filter(([, a]) => a.channel >= 1).map(([x]) => x);
  if (me.interrupt >= 2 && channelers.length > 0) add('good', T.interrupts(c, names(channelers)));
  const interrupters = enemy.filter(([, a]) => a.interrupt >= 2).map(([x]) => x);
  if (me.channel >= 2 && interrupters.length >= 2) add('bad', T.interrupted(names(interrupters), c));

  // Presión lateral.
  if (me.split >= 2 && enemyRead.style !== 'split') add('good', T.splits(c));

  return { ally: allyRead, enemy: enemyRead, phases: ph, measured, lines };
}
