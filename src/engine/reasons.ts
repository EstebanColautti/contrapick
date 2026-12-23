import { EDGE_TEXTS, GAP_TEXTS, PAIR_TEXTS, PAIR_TRAIT, SOME_RIVAL } from '../i18n/es';
import type { ChampAttrs, ChampId, Meta, Role, Team } from '../shared/types';
import { heals } from './conditions';
import { GRADE_SLOPE } from './config';
import { isCarry } from './rules';
import type { Line } from './explain';
import { attrsOf, filled, isClear, type Candidate, type Factor, type PickResult } from './score';

/** Si el texto nombra al campeón: la palabra completa, porque "Vi" está dentro de "Viktor". */
export const mentions = (text: string, name: string): boolean =>
  text.split(name).some((before, i, all) => i < all.length - 1 && !/\p{L}$/u.test(before) && !/^\p{L}/u.test(all[i + 1]!));

type Text = (a: string, b: string) => string;
type Check = [boolean, Text];

/** Rasgos de `a` que explican su ventaja sobre `b`, del más al menos decisivo. */
function edges(a: ChampAttrs, b: ChampAttrs, laning: boolean): Text[] {
  const t = EDGE_TEXTS;
  const checks: Check[] = [
    [a.cc >= 2 && b.mobility === 0, t.lock],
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
    [!laning && a.scaling === 'late' && b.scaling === 'early', t.outscale],
  ];
  return checks.filter(([met]) => met).map(([, text]) => text);
}

/** Rasgos más generales: solo para explicar una ventaja que ya está medida. */
function broadEdges(a: ChampAttrs, b: ChampAttrs, laning: boolean, longer: boolean): Text[] {
  const t = EDGE_TEXTS;
  const order = ['early', 'mid', 'late'];
  const checks: Check[] = [
    [a.cc >= 2 && b.engage >= 2, t.stop],
    [a.style === 'sustained' && b.frontline >= 2, t.grind],
    [a.mobility >= 2 && b.style === 'burst', t.dodge],
    [a.engage >= 2 && b.frontline === 0, t.force],
    [a.cc >= 2 && b.mobility === 1, t.hold],
    [a.frontline === 2 && b.style === 'burst', t.soak],
    [a.style === 'burst' && b.frontline === 1, t.burst],
    [a.style !== 'utility' && b.style === 'utility' && b.frontline <= 1, t.melt],
    [a.cc >= 2 && b.cc === 0, t.halt],
    [!laning && a.ranged && a.poke >= 2 && !b.ranged, t.kite],
    [a.mobility >= 2 && a.mobility > b.mobility, t.agile],
    [!laning && longer, t.reachOut],
    [laning && a.scaling === 'early' && b.scaling !== 'early', t.early],
    [!laning && order.indexOf(a.scaling) > order.indexOf(b.scaling), t.later],
  ];
  return checks.filter(([met]) => met).map(([, text]) => text);
}

type Scene = (typeof PAIR_TEXTS)[keyof typeof PAIR_TEXTS];

/** Escenas en las que la pareja se ayuda (o se estorba), de la más a la menos concreta. */
function scenes(a: ChampAttrs, b: ChampAttrs, good: boolean): { id: Scene; text: Scene }[] {
  const t = PAIR_TEXTS;
  type SceneCheck = [boolean, Scene];
  const oneWay = (x: ChampAttrs, y: ChampAttrs): SceneCheck[] => (good ? [
    [x.engage >= 2 && x.cc >= 2 && y.engage < 2 && (y.style === 'burst' || y.ranged), t.setup],
    [x.peel >= 2 && isCarry(y), t.guard],
    [x.shields >= 2 && y.dive >= 2, t.escort],
    [x.frontline >= 2 && y.ranged && y.frontline === 0, t.wall],
  ] : [
    [x.dive >= 2 && x.peel === 0 && isCarry(y), t.leave],
    [x.engage >= 2 && y.poke >= 2 && y.engage < 2, t.tempo],
  ]);
  // Más generales: solo si ninguna de las otras escenas cuenta la pareja.
  const damage = (x: ChampAttrs) => x.style !== 'utility';
  const general = (x: ChampAttrs, y: ChampAttrs): SceneCheck[] => (good ? [
    [x.cc >= 2 && y.cc <= 1 && damage(y), t.catch],
    [x.dive >= 2 && y.ranged && y.dive <= 1 && damage(y), t.pincer],
    [x.split >= 2 && damage(y), t.side],
    [x.ap <= 0.35 && y.ap >= 0.65 && damage(x) && damage(y), t.twoTypes],
  ] : []);
  const both = (test: (x: ChampAttrs) => boolean) => test(a) && test(b);
  const shared: SceneCheck[] = good ? [
    [both((x) => x.dive >= 2), t.dive],
    [both((x) => x.cc >= 2), t.chain],
    [both((x) => x.poke >= 2), t.siege],
    [both((x) => x.scaling === 'early'), t.rush],
  ] : [
    [both((x) => x.frontline === 0), t.noWall],
    [both((x) => x.scaling === 'late'), t.slow],
    [both((x) => x.frontline >= 2 && x.style !== 'burst'), t.blunt],
    [both((x) => !x.ranged), t.kited],
    [both((x) => x.engage <= 1 && x.cc <= 1), t.waiting],
    [both((x) => x.engage >= 2 && x.style !== 'sustained'), t.crowd],
    [both((x) => x.ap <= 0.25 && x.style !== 'utility'), t.sameAD],
    [both((x) => x.ap >= 0.75 && x.style !== 'utility'), t.sameAP],
  ];
  const swap = (text: Scene): Scene => (x, y, v) => text(y, x, v);
  return [
    ...oneWay(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...oneWay(b, a).map(([met, id]) => ({ met, id, text: swap(id) })),
    ...shared.map(([met, id]) => ({ met, id, text: id })),
    ...general(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...general(b, a).map(([met, id]) => ({ met, id, text: swap(id) })),
  ].filter(({ met }) => met);
}

/** Escenas más generales: solo para explicar una mala pareja que ya está medida. */
function broadClashes(a: ChampAttrs, b: ChampAttrs): { id: Scene; text: Scene }[] {
  const { apart, feet, noWall } = PAIR_TEXTS;
  const leaves = (x: ChampAttrs, y: ChampAttrs) => (x.dive >= 2 || x.engage >= 2) && y.ranged && y.dive <= 1;
  return [
    ...(leaves(a, b) ? [{ id: apart, text: apart }] : []),
    ...(leaves(b, a) ? [{ id: apart, text: ((x, y, v) => apart(y, x, v)) as Scene }] : []),
    ...(a.mobility <= 1 && b.mobility <= 1 ? [{ id: feet, text: feet }] : []),
    ...(a.frontline <= 1 && b.frontline <= 1 ? [{ id: noWall, text: noWall }] : []),
  ];
}

/** Escena que explica la pareja; `seen` evita contar dos veces la misma. */
function pair(a: ChampAttrs, b: ChampAttrs, good: boolean, seen: Set<unknown>, measured = false): { id: Scene; text: Scene } | undefined {
  const hit = [...scenes(a, b, good), ...(measured && !good ? broadClashes(a, b) : [])].find(({ id }) => !seen.has(id));
  if (hit) seen.add(hit.id);
  return hit;
}

/** Rival de la escena: el blanco más frágil o quien más se lanza encima. */
function rivalOf(enemies: Team | undefined, fragile: boolean, meta: Meta): string {
  if (!enemies) return SOME_RIVAL;
  const list = filled(enemies).map(([role, champ]) => ({ champ, a: attrsOf(champ, meta, role) }));
  const score = (a: ChampAttrs) => (fragile ? (a.frontline === 0 ? 4 : 0) + (a.ranged ? 2 : 0) - a.mobility : a.dive * 2 + a.engage);
  const best = list.sort((x, y) => score(y.a) - score(x.a))[0];
  return best ? meta.champions[best.champ]!.name : SOME_RIVAL;
}

const sceneRival = (id: Scene, good: boolean, enemies: Team | undefined, meta: Meta) => rivalOf(enemies, good
  ? id !== PAIR_TEXTS.guard && id !== PAIR_TEXTS.twoTypes
  : ([PAIR_TEXTS.kited, PAIR_TEXTS.waiting, PAIR_TEXTS.apart, PAIR_TEXTS.feet] as Scene[]).includes(id), meta);

/** Por qué pesa un matchup o una sinergia, en una o dos frases; undefined si ningún rasgo claro lo explica. */
export function whyOf(f: Factor, champ: ChampId, role: Role, meta: Meta, seen: Set<unknown>, enemies?: Team): string | undefined {
  const good = f.points > 0;
  if (f.champ === undefined || f.role === undefined) return undefined;
  const [me, other] = [attrsOf(champ, meta, role), attrsOf(f.champ, meta, f.role)];
  const [mine, theirs] = [meta.champions[champ]!.name, meta.champions[f.champ]!.name];
  if (f.kind === 'syn') {
    const scene = pair(me, other, good, seen, true);
    return scene?.text(mine, theirs, sceneRival(scene.id, good, enemies, meta));
  }
  const laning = f.kind === 'lane' && role !== 'JUNGLE';
  const [a, b] = good ? [me, other] : [other, me];
  const range = (c: ChampId) => meta.champions[c]!.range ?? 0;
  const longer = a.ranged && b.ranged && (range(champ) - range(f.champ)) * (good ? 1 : -1) >= 50;
  const fits = [...edges(a, b, laning), ...broadEdges(a, b, laning, longer)];
  const text = fits.find((t) => !seen.has(t)); // la misma frase con otros nombres no enseña nada nuevo
  if (text) seen.add(text);
  return good ? text?.(mine, theirs) : text?.(theirs, mine);
}

/** Razones por rasgos, sin medir: completan la explicación cuando lo medido dice poco. Nunca contradicen un dato medido con claridad. */
export function traitReasons(
  { champ, role, good, factors, meta, seen, enemies, allies, said, opposite }: {
    champ: ChampId; role: Role; good: boolean; factors: Factor[]; meta: Meta; seen: Set<unknown>;
    enemies: Team; allies: Team; said: string; // lo ya escrito en ese grupo: no se vuelve a hablar de los mismos campeones
    opposite: string; // lo escrito en el otro grupo: no se alaba y critica al mismo aliado
  },
): Line[] {
  const me = attrsOf(champ, meta, role);
  const name = (other: ChampId) => meta.champions[other]!.name;
  const mine = name(champ);
  const against = (other: ChampId) => factors.find((f) => f.champ === other && f.kind !== 'lead' && f.points !== 0 && f.points > 0 !== good);
  const out: Line[] = [];
  for (const [r, other] of filled(enemies)) {
    if (seen.has(other) || mentions(said, name(other))) continue; // `seen`: ya tiene un rasgo en el otro grupo
    // Un dato contrario que puede ser azar solo lo calla si el otro grupo ya nombra a ese rival.
    const f = against(other);
    if (f && (mentions(opposite, name(other)) || Math.abs(f.learned ?? 0) >= LEARNED_MIN || isClear(f.raw ?? 0, r === role ? 'lane' : 'vs', [role, champ], [r, other], meta))) continue;
    const them = attrsOf(other, meta, r);
    const laning = r === role && role !== 'JUNGLE';
    const text = (good ? edges(me, them, laning) : edges(them, me, laning)).find((t) => !seen.has(t));
    if (!text) continue;
    seen.add(text).add(other);
    const theirs = name(other);
    out.push({ parts: [good ? text(mine, theirs) : text(theirs, mine)] });
  }
  // Casi toda pareja admite escenas en los dos sentidos: primero las de uno solo, y en contra únicamente esas.
  const pairs = filled(allies)
    .filter(([r, other]) => other !== champ && r !== role && !against(other) && !mentions(`${said}\n${opposite}`, name(other)))
    .map(([r, other]) => ({ other, them: attrsOf(other, meta, r) }))
    .map((p) => ({ ...p, oneSided: scenes(me, p.them, !good).length === 0 }))
    .filter((p) => good || p.oneSided)
    .sort((x, y) => Number(y.oneSided) - Number(x.oneSided));
  for (const { other, them } of pairs) {
    const scene = pair(me, them, good, seen);
    if (!scene) continue;
    out.push({ parts: [PAIR_TRAIT(good)], champ: other, ally: true, why: scene.text(mine, name(other), sceneRival(scene.id, good, enemies, meta)) });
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
