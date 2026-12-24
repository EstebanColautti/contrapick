import { EDGE_TEXTS, GAP_TEXTS, PAIR_TEXTS, PAIR_TRAIT, SAME_REASON, SOME_RIVAL } from '../i18n/es';
import type { ChampAttrs, ChampId, Meta, Role, Team } from '../shared/types';
import { heals, RANGED_FROM, shields, type Condition } from './conditions';
import { GRADE_SLOPE } from './config';
import { attacks, trickOf, withAbilities, type Trick } from './kits';
import { isCarry } from './rules';
import type { Line } from './explain';
import { attrsOf, filled, isClear, type Candidate, type Factor, type PickResult } from './score';

/** Si el texto nombra al campeón: la palabra completa, porque "Vi" está dentro de "Viktor". */
export const mentions = (text: string, name: string): boolean =>
  text.split(name).some((before, i, all) => i < all.length - 1 && !/\p{L}$/u.test(before) && !/^\p{L}/u.test(all[i + 1]!));

type Text = (typeof EDGE_TEXTS)[keyof typeof EDGE_TEXTS];
type Check = [boolean, Text];
interface Told { id: unknown; text: string }
/** Los motivos ya contados: con quién y en qué grupo. */
export type Seen = Map<unknown, { who: string; good: boolean } | undefined>;

/** Habilidades concretas de `x` que responden a cómo pelea `y`. */
function tricks(x: ChampId, y: ChampId, b: ChampAttrs, meta: Meta): Told[] {
  const t = EDGE_TEXTS;
  const [mine, theirs] = [meta.champions[x]!.name, meta.champions[y]!.name];
  const hits = attacks(y, meta);
  const wall = trickOf('block', y, meta);
  const shot = trickOf('skillshot', y, meta);
  // El último dato es la habilidad de `y` que entra en juego.
  const checks: [Trick, boolean, Text, string?][] = [
    ['dodge', hits, t.dodge],
    ['morph', hits, t.morph],
    ['stopDash', b.mobility >= 2, t.stopDash],
    ['pass', wall !== undefined, t.pass, wall],
    ['block', hits && b.ranged, t.block],
    ['summon', shot !== undefined, t.inTheWay, shot],
    ['summon', hits && b.ranged, t.summon],
    ['farHit', b.ranged && b.frontline === 0 && !b.rider, t.farHit],
  ];
  return checks.flatMap(([trick, met, id, other = '']) => {
    const key = met && trickOf(trick, x, meta);
    return key ? [{ id, text: id(mine, theirs, key, other) }] : [];
  });
}

/** Motivos que piden alcanzar a `b`: contra quien pelea unida a un aliado no valen. */
const TOUCHES = new Set<Text>([
  EDGE_TEXTS.reach, EDGE_TEXTS.burst, EDGE_TEXTS.slip, EDGE_TEXTS.lock, EDGE_TEXTS.halt, EDGE_TEXTS.hold, EDGE_TEXTS.force, EDGE_TEXTS.agile, EDGE_TEXTS.reachOut,
]);
const told = (checks: Check[], a: ChampAttrs, b: ChampAttrs): Text[] => checks
  .filter(([met, text]) => met && !(b.rider && TOUCHES.has(text)) && !(a.rider && text === EDGE_TEXTS.shove))
  .map(([, text]) => text);

const peak = (a: ChampAttrs) => a.peak ?? a.scaling;

/** Rasgos de `a` que explican su ventaja sobre `b`, del más al menos decisivo. */
function edges(a: ChampAttrs, b: ChampAttrs, laning: boolean): Text[] {
  const t = EDGE_TEXTS;
  const checks: Check[] = [
    [b.rider === true && (a.dive >= 2 || a.engage >= 2 || a.style === 'burst'), t.host],
    [a.dive >= 2 && b.ranged && b.mobility <= 1, t.reach],
    [a.style === 'burst' && b.frontline === 0, t.burst],
    [heals(a) && b.poke >= 2, t.outlast],
    [a.frontline === 3 && b.style === 'burst', t.soak],
    [!laning && a.peel >= 2 && b.dive >= 2, t.shut],
    [laning && a.scaling === 'early' && b.scaling === 'late', t.early],
    [a.mobility >= 2 && b.mobility === 0, t.slip],
    [a.interrupt >= 2 && b.channel >= 2, t.cut],
    [!laning && a.ranged && a.style !== 'utility' && !b.ranged && b.mobility <= 1 && b.dive <= 1 && b.engage <= 1, t.kite],
    [a.poke >= 2 && (b.healing ?? b.sustain) === 0 && b.frontline < 2 && b.engage < 2 && b.mobility <= 1, t.wear],
    [!laning && peak(a) === 'late' && peak(b) === 'early', t.outscale],
  ];
  return told(checks, a, b);
}

/** Rasgos más generales: solo para explicar una ventaja que ya está medida. */
function broadEdges(a: ChampAttrs, b: ChampAttrs, laning: boolean, longer: boolean): Text[] {
  const t = EDGE_TEXTS;
  const order = ['early', 'mid', 'late'];
  const duelist = !b.ranged && b.style === 'sustained' && b.frontline <= 1;
  const checks: Check[] = [
    [a.cc >= 2 && b.mobility === 0, t.lock],
    [a.cc >= 2 && charges(b), t.stop],
    [a.style === 'sustained' && b.frontline >= 2, t.grind],
    [a.mobility >= 2 && b.style === 'burst', t.evade],
    [a.engage >= 2 && b.frontline === 0, t.force],
    [a.cc >= 2 && b.mobility === 1, t.hold],
    [a.frontline === 2 && b.style === 'burst', t.soak],
    [a.style === 'burst' && b.frontline === 1, t.burst],
    [a.style !== 'utility' && b.style === 'utility' && b.frontline <= 1, t.melt],
    [a.cc >= 2 && b.cc === 0, t.halt],
    [!laning && a.ranged && a.poke >= 2 && !b.ranged, t.kite],
    [a.mobility >= 2 && a.mobility > b.mobility, t.agile],
    [!laning && a.ranged && a.style === 'sustained' && duelist, t.chase],
    [!laning && a.peel >= 2 && duelist, t.shove],
    [longer, t.reachOut],
    [laning && a.scaling === 'early' && b.scaling !== 'early', t.early],
    [!laning && order.indexOf(peak(a)) > order.indexOf(peak(b)), t.later],
  ];
  return told(checks, a, b);
}

type Scene = (typeof PAIR_TEXTS)[keyof typeof PAIR_TEXTS];

/** Se mete en el equipo rival. Ashe o Sona inician, pero de lejos. */
const charges = (v: ChampAttrs): boolean => v.dive >= 2 || (v.engage >= 2 && !v.ranged);

/** Escenas en las que la pareja se ayuda (o se estorba), de la más a la menos concreta. */
function scenes(a: ChampAttrs, b: ChampAttrs, good: boolean): { id: Scene; text: Scene }[] {
  const t = PAIR_TEXTS;
  type SceneCheck = [boolean, Scene];
  const damage = (x: ChampAttrs) => x.style !== 'utility';
  const oneWay = (x: ChampAttrs, y: ChampAttrs): SceneCheck[] => (good ? [
    [x.engage >= 2 && x.cc >= 2 && y.engage < 2 && damage(y) && (y.style === 'burst' || y.ranged), t.setup],
    [x.rider === true, t.ride],
    [x.peel >= 2 && !x.rider && isCarry(y), t.guard],
    [shields(x) && y.dive >= 2, t.escort],
    [x.frontline >= 2 && y.ranged && y.frontline === 0 && damage(y), t.wall],
  ] : [
    [x.dive >= 2 && x.peel === 0 && isCarry(y), t.leave],
    [x.engage >= 2 && y.poke >= 2 && y.engage < 2, t.tempo],
    [x.rider === true && y.frontline === 0, t.noBody],
  ]);
  // Más generales: solo si ninguna de las otras escenas cuenta la pareja.
  const general = (x: ChampAttrs, y: ChampAttrs): SceneCheck[] => (good ? [
    [x.cc >= 2 && y.cc <= 1 && damage(y), t.catch],
    [x.dive >= 2 && y.ranged && y.dive <= 1 && damage(y), t.pincer],
    [x.split >= 2 && damage(y), t.side],
    [x.ap <= 0.35 && y.ap >= 0.65 && damage(x) && damage(y), t.twoTypes],
  ] : []);
  const both = (test: (x: ChampAttrs) => boolean) => test(a) && test(b);
  const rider = a.rider === true || b.rider === true;
  const shared: SceneCheck[] = good ? [
    [both((x) => x.poke >= 2), t.siege],
    [both((x) => x.scaling === 'early'), t.rush],
  ] : [
    [both((x) => x.frontline === 0) && !rider, t.noWall],
    [both((x) => x.scaling === 'late'), t.slow],
    [both((x) => x.frontline >= 2 && x.style !== 'burst'), t.blunt],
    [both((x) => !x.ranged), t.kited],
    [both((x) => x.engage <= 1 && x.cc <= 1), t.waiting],
    [both((x) => x.engage >= 2 && x.style !== 'sustained'), t.crowd],
    [both((x) => x.ap <= 0.25 && x.style !== 'utility'), t.sameAD],
    [both((x) => x.ap >= 0.75 && x.style !== 'utility'), t.sameAP],
  ];
  return [
    ...oneWay(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...oneWay(b, a).map(([met, id]) => ({ met, id, text: flip(id) })),
    ...shared.map(([met, id]) => ({ met, id, text: id })),
    ...general(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...general(b, a).map(([met, id]) => ({ met, id, text: flip(id) })),
  ].filter(({ met }) => met);
}

const flip = (text: Scene): Scene => (x, y, v, k) => text(y, x, v, k);

/** Escenas más generales: solo para explicar una buena pareja que ya está medida. */
function broadScenes(a: ChampAttrs, b: ChampAttrs): { id: Scene; text: Scene }[] {
  const { dive, chain, mend, behind } = PAIR_TEXTS;
  const cares = (x: ChampAttrs) => x.style === 'utility' && ((heals(x) && x.healsAllies === true) || shields(x));
  const mends = (x: ChampAttrs, y: ChampAttrs) => cares(x) && y.style !== 'utility' && y.frontline <= 1;
  const backs = (x: ChampAttrs, y: ChampAttrs) => x.frontline >= 2 && cares(y) && y.ranged && !y.rider;
  return [
    ...(a.dive >= 2 && b.dive >= 2 ? [{ id: dive, text: dive }] : []),
    ...(a.cc >= 2 && b.cc >= 2 ? [{ id: chain, text: chain }] : []),
    ...(mends(a, b) ? [{ id: mend, text: mend }] : []),
    ...(mends(b, a) ? [{ id: mend, text: flip(mend) }] : []),
    ...(backs(a, b) ? [{ id: behind, text: behind }] : []),
    ...(backs(b, a) ? [{ id: behind, text: flip(behind) }] : []),
  ];
}

/** Escenas más generales: solo para explicar una mala pareja que ya está medida. */
function broadClashes(a: ChampAttrs, b: ChampAttrs): { id: Scene; text: Scene }[] {
  const { apart, exposed, feet, noBody, noWall } = PAIR_TEXTS;
  const rider = a.rider === true || b.rider === true;
  const leaves = (x: ChampAttrs, y: ChampAttrs) => charges(x) && y.ranged && y.dive <= 1 && !y.rider;
  const behind = (y: ChampAttrs) => (y.mobility >= 2 ? exposed : apart);
  return [
    ...(leaves(a, b) ? [{ id: behind(b), text: behind(b) }] : []),
    ...(leaves(b, a) ? [{ id: behind(a), text: flip(behind(a)) }] : []),
    ...(a.mobility <= 1 && b.mobility <= 1 && !rider ? [{ id: feet, text: feet }] : []),
    ...(a.rider && b.frontline === 1 ? [{ id: noBody, text: noBody }] : []),
    ...(b.rider && a.frontline === 1 ? [{ id: noBody, text: flip(noBody) }] : []),
    ...(a.frontline <= 1 && b.frontline <= 1 && !rider ? [{ id: noWall, text: noWall }] : []),
  ];
}

// Lo que tiene que saber hacer el rival para que la escena sea creíble; las demás valen con cualquiera.
const RIVAL_FITS = new Map<Scene, (v: ChampAttrs) => boolean>([
  [PAIR_TEXTS.guard, charges], [PAIR_TEXTS.mend, charges], [PAIR_TEXTS.leave, charges], [PAIR_TEXTS.noWall, charges], [PAIR_TEXTS.noBody, charges],
  [PAIR_TEXTS.kited, (v) => v.ranged && v.style !== 'utility'],
  [PAIR_TEXTS.feet, (v) => v.ranged || v.mobility >= 2],
  [PAIR_TEXTS.slow, (v) => v.scaling !== 'late'],
  [PAIR_TEXTS.rush, (v) => v.scaling !== 'early'],
  [PAIR_TEXTS.wall, (v) => v.style !== 'utility'],
  [PAIR_TEXTS.blunt, (v) => v.style !== 'utility'],
  ...[PAIR_TEXTS.twoTypes, PAIR_TEXTS.sameAD, PAIR_TEXTS.sameAP].map((id) => [id, (v: ChampAttrs) => v.frontline >= 1] as const), // un frágil no compra defensas
]);
const BY_CHARGE = new Set<Scene>([
  PAIR_TEXTS.guard, PAIR_TEXTS.mend, PAIR_TEXTS.leave, PAIR_TEXTS.noWall, PAIR_TEXTS.noBody, PAIR_TEXTS.twoTypes,
  PAIR_TEXTS.sameAD, PAIR_TEXTS.sameAP, PAIR_TEXTS.slow, PAIR_TEXTS.tempo, PAIR_TEXTS.blunt, PAIR_TEXTS.crowd,
]);

/** Rival de la escena: el que más se lanza o el más frágil, según cuál. `avoid`: los que la explicación pone en el otro grupo. */
function sceneRival(id: Scene, enemies: Team | undefined, avoid: ReadonlySet<ChampId> | undefined, meta: Meta): string {
  if (!enemies) return SOME_RIVAL;
  const fits = RIVAL_FITS.get(id) ?? (() => true);
  const score = (a: ChampAttrs) => (BY_CHARGE.has(id) ? a.dive * 2 + a.engage : (a.frontline === 0 ? 4 : 0) + (a.ranged ? 2 : 0) - a.mobility);
  const best = filled(enemies)
    .filter(([, champ]) => !avoid?.has(champ))
    .map(([role, champ]) => ({ champ, a: attrsOf(champ, meta, role) }))
    .filter(({ a }) => !a.rider && fits(a))
    .sort((x, y) => score(y.a) - score(x.a))[0];
  return best ? meta.champions[best.champ]!.name : SOME_RIVAL;
}

/** El primer motivo sin contar. Si ya se contaron todos, remite al campeón de su grupo con el que se contó. */
function tell(reasons: Told[], seen: Seen, who: string, good: boolean): string | undefined {
  const fresh = reasons.find(({ id }) => !seen.has(id));
  if (fresh) {
    seen.set(fresh.id, { who, good });
    return fresh.text;
  }
  const same = reasons.map(({ id }) => seen.get(id)).find((s) => s?.good === good);
  return same ? SAME_REASON(same.who) : reasons[0]?.text;
}

/** Por qué pesa un matchup o una sinergia, en una o dos frases; undefined si ningún rasgo claro lo explica. */
export function whyOf(f: Factor, champ: ChampId, role: Role, meta: Meta, seen: Seen, enemies?: Team, avoid?: ReadonlySet<ChampId>): string | undefined {
  const good = f.points > 0;
  if (f.champ === undefined || f.role === undefined) return undefined;
  const [me, other] = [attrsOf(champ, meta, role), attrsOf(f.champ, meta, f.role)];
  const [mine, theirs] = [meta.champions[champ]!.name, meta.champions[f.champ]!.name];
  if (f.kind === 'syn') {
    const { reachAll } = PAIR_TEXTS;
    const helps = (x: ChampId, y: ChampAttrs) => (good && (y.dive >= 2 || y.split >= 2) ? trickOf('global', x, meta) : undefined);
    const [iHelp, helpsMe] = [helps(champ, other), helps(f.champ, me)];
    const list = [
      ...(iHelp ? [{ id: reachAll, text: reachAll, key: iHelp }] : []),
      ...(helpsMe ? [{ id: reachAll, text: flip(reachAll), key: helpsMe }] : []),
      ...[...scenes(me, other, good), ...(good ? broadScenes(me, other) : broadClashes(me, other))].map((s) => ({ ...s, key: '' })),
    ];
    return tell(list.map(({ id, text, key }) => ({ id, text: text(mine, theirs, sceneRival(id, enemies, avoid, meta), key) })), seen, theirs, good);
  }
  const laning = f.kind === 'lane' && role !== 'JUNGLE';
  const [a, b] = good ? [me, other] : [other, me];
  const [x, y] = good ? [champ, f.champ] : [f.champ, champ];
  const range = (c: ChampId) => meta.champions[c]!.range ?? 0;
  // El alcance es el del ataque básico: no dice nada contra quien pelea con habilidades largas ni de quien cambia de forma.
  // En línea decide sobre todo entre tiradores.
  const longer = a.ranged && b.ranged && range(y) >= RANGED_FROM && range(x) - range(y) >= 50
    && (attacks(y, meta) || (a.poke >= 2 && b.poke === 0)) && (!laning || role === 'BOTTOM');
  const traits = [...edges(a, b, laning), ...broadEdges(a, b, laning, longer)];
  const [winner, loser] = good ? [mine, theirs] : [theirs, mine];
  return tell([...tricks(x, y, b, meta), ...traits.map((t) => ({ id: t, text: t(winner, loser, '', '') }))], seen, theirs, good);
}

const CONTROL: Text[] = [EDGE_TEXTS.lock, EDGE_TEXTS.stop, EDGE_TEXTS.halt, EDGE_TEXTS.hold, EDGE_TEXTS.cut];
/** Motivos generales que dicen lo mismo que un consejo en contra: contado uno, el otro sobra. */
const SAME_IDEA: Partial<Record<Condition, Text[]>> = {
  enemyCC: CONTROL,
  laneCC: CONTROL,
  enemyBurst: [EDGE_TEXTS.burst],
  laneBurst: [EDGE_TEXTS.burst],
  enemyPoke: [EDGE_TEXTS.wear],
  lanePoke: [EDGE_TEXTS.wear],
  enemyDive: [EDGE_TEXTS.reach, EDGE_TEXTS.host],
  allyNoTank: [EDGE_TEXTS.host],
  laneEarly: [EDGE_TEXTS.early],
  enemyLate: [EDGE_TEXTS.later, EDGE_TEXTS.outscale],
  laneLate: [EDGE_TEXTS.later, EDGE_TEXTS.outscale],
  enemyPeel: [EDGE_TEXTS.shut, EDGE_TEXTS.shove],
};
export const ideaTold = (when: Condition, seen: Seen): boolean => (SAME_IDEA[when] ?? []).some((id) => seen.get(id)?.good === false);
export function tellIdea(when: Condition, seen: Seen, who: string): void {
  for (const id of SAME_IDEA[when] ?? []) if (!seen.has(id)) seen.set(id, { who, good: false });
}

/** Motivos que, en promedio, las partidas confirman: van antes que los demás. */
const PROVEN = new Set<unknown>([
  EDGE_TEXTS.dodge, EDGE_TEXTS.morph, EDGE_TEXTS.stopDash, EDGE_TEXTS.pass, EDGE_TEXTS.block, EDGE_TEXTS.slip, EDGE_TEXTS.soak, EDGE_TEXTS.wear,
  PAIR_TEXTS.twoTypes, PAIR_TEXTS.noWall, PAIR_TEXTS.slow, PAIR_TEXTS.kited, PAIR_TEXTS.waiting, PAIR_TEXTS.crowd, PAIR_TEXTS.sameAD, PAIR_TEXTS.sameAP,
]);
const provenFirst = (a: { id: unknown }, b: { id: unknown }): number => Number(PROVEN.has(b.id)) - Number(PROVEN.has(a.id));

/** Razones por rasgos, sin medir: completan la explicación cuando lo medido dice poco. Nunca contradicen un dato medido con claridad. */
export function traitReasons(
  { champ, role, good, factors, meta, seen, enemies, allies, said, opposite, limit = Infinity }: {
    champ: ChampId; role: Role; good: boolean; factors: Factor[]; meta: Meta; seen: Seen;
    enemies: Team; allies: Team; said: string; // lo ya escrito en ese grupo: no se vuelve a hablar de los mismos campeones
    opposite: string; // lo escrito en el otro grupo: no se alaba y critica al mismo campeón
    limit?: number;
  },
): Line[] {
  const me = attrsOf(champ, meta, role);
  const name = (other: ChampId) => meta.champions[other]!.name;
  const mine = name(champ);
  const against = (other: ChampId) => factors.find((f) => f.champ === other && f.kind !== 'lead' && f.points !== 0 && f.points > 0 !== good);
  const avoid = new Set(filled(enemies).map(([, c]) => c).filter(against));
  const out: Line[] = [];
  const matchups = filled(enemies).flatMap(([r, other]) => {
    if (seen.has(other) || mentions(`${said}\n${opposite}`, name(other))) return []; // `seen`: ya tiene un rasgo en el otro grupo
    // Un dato contrario que puede ser azar no lo calla.
    const f = against(other);
    if (f && (Math.abs(f.learned ?? 0) >= LEARNED_MIN || isClear(f.raw ?? 0, r === role ? 'lane' : 'vs', [role, champ], [r, other], meta))) return [];
    const them = attrsOf(other, meta, r);
    const laning = r === role && role !== 'JUNGLE';
    const theirs = name(other);
    const [x, y, a, b] = good ? [champ, other, me, them] : [other, champ, them, me];
    return [...tricks(x, y, b, meta), ...edges(a, b, laning).map((t) => ({ id: t, text: t(name(x), name(y), '', '') }))]
      .map((reason) => ({ ...reason, other, theirs }));
  }).sort(provenFirst);
  for (const { id, text, other, theirs } of matchups) {
    if (out.length >= limit) return out;
    if (seen.has(id) || seen.has(other)) continue;
    seen.set(id, { who: theirs, good }).set(other, undefined);
    out.push({ parts: withAbilities(text) });
  }
  if (out.length >= limit) return out;
  // Casi toda pareja admite escenas en los dos sentidos: primero las de uno solo, y en contra únicamente esas.
  const pairs = filled(allies)
    .filter(([r, other]) => other !== champ && r !== role && !against(other) && !mentions(`${said}\n${opposite}`, name(other)))
    .map(([r, other]) => ({ other, them: attrsOf(other, meta, r) }))
    .map((p) => ({ ...p, oneSided: scenes(me, p.them, !good).length === 0 }))
    .filter((p) => good || p.oneSided)
    .sort((x, y) => Number(y.oneSided) - Number(x.oneSided));
  for (const { other, them } of pairs) {
    const scene = scenes(me, them, good).sort(provenFirst).find(({ id }) => !seen.has(id));
    if (!scene) continue;
    seen.set(scene.id, { who: name(other), good });
    const why = scene.text(mine, name(other), sceneRival(scene.id, enemies, avoid, meta), '');
    out.push({ parts: [PAIR_TRAIT(good)], champ: other, ally: true, why: [why] });
    break; // una escena basta
  }
  return out;
}

export const LEARNED_MIN = 0.3; // puntos aprendidos por la IA desde los que una pareja ya no es dudosa
const GAP_MIN = 0.2; // ventaja del mejor en un mismo punto para nombrarla
export const OFF_ROLE_MIN = 0.3; // lo que tiene que restar jugar fuera del rol para decirlo

export interface Gap { title: string; reasons: { text: string; points: number }[]; zero: string | null }

/** Qué tenía el mejor que el pick no; null si el pick ya era el mejor o casi. */
export function gapOf({ pick, reference, grade }: PickResult, meta: Meta): Gap | null {
  if (!pick || pick.champ === reference.champ) return null;
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const gap = tenth(tenth(reference.value) - tenth(pick.value));
  if (gap < 0.1) return null;
  const name = (champ: ChampId | undefined) => (champ === undefined ? '' : meta.champions[champ]!.name);
  const twin = (c: Candidate, f: Factor) =>
    c.factors.find((x) => x.kind === f.kind && x.role === f.role && x.hit?.rule === f.hit?.rule);
  const text = (best: Factor | undefined, own: Factor | undefined): string => {
    const f = (best ?? own)!;
    if (f.kind === 'base') return best && best.points < 0 ? GAP_TEXTS.baseLess : GAP_TEXTS.base;
    if (f.kind !== 'rule') return GAP_TEXTS[f.kind as 'lane' | 'vs' | 'syn'](name(f.champ));
    // Si el mejor no aporta en ese punto, la distancia es lo que resta el pick.
    const lost = (best?.points ?? 0) < GAP_MIN / 2 ? own?.hit : undefined;
    const { rule, ref, dmg = '' } = lost ?? f.hit!;
    return ((lost && GAP_TEXTS.less[rule]) ?? GAP_TEXTS.rules[rule])(ref === pick.champ ? '' : name(ref), dmg);
  };
  const off = (f: Factor | undefined) => Number(f?.kind === 'base');
  const reasons = [
    ...reference.factors.map((f) => ({ best: f, own: twin(pick, f) })),
    ...pick.factors.filter((f) => !twin(reference, f)).map((f) => ({ best: undefined, own: f })),
  ]
    .map((p) => ({ ...p, more: (p.best?.points ?? 0) - (p.own?.points ?? 0) }))
    .filter(({ best, own, more }) => (best ?? own)!.kind !== 'lead' && more >= (off(best ?? own) ? OFF_ROLE_MIN : GAP_MIN))
    .sort((a, b) => off(b.own) - off(a.own) || b.more - a.more)
    .slice(0, 3);
  return {
    title: GAP_TEXTS.title(name(reference.champ), gap),
    reasons: reasons.map(({ best, own, more }) => ({ text: text(best, own), points: more })),
    zero: grade === 0 ? GAP_TEXTS.zero(1 / GRADE_SLOPE) : null,
  };
}
