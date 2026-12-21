import { EDGE_TEXTS, GAP_TEXTS, PAIR_TEXTS, PAIR_TRAIT, PAIR_UNKNOWN, RULE_WHY, SOME_RIVAL } from '../i18n/es';
import type { ChampAttrs, ChampId, Meta, Role, Team } from '../shared/types';
import { GRADE_SLOPE } from './config';
import { isCarry } from './rules';
import { attrsOf, filled, type Candidate, type Factor, type PickResult } from './score';

type Text = (a: string, b: string) => string;
type Check = [boolean, Text];

/** Rasgos de `a` que explican su ventaja sobre `b`, del más al menos decisivo. */
function edges(a: ChampAttrs, b: ChampAttrs, laning: boolean): Text[] {
  const t = EDGE_TEXTS;
  const checks: Check[] = [
    [a.cc >= 2 && b.mobility === 0, t.lock],
    [a.dive >= 2 && b.ranged && b.mobility <= 1, t.reach],
    [a.style === 'burst' && b.frontline === 0, t.burst],
    [a.sustain >= 2 && b.poke >= 2, t.outlast],
    [a.frontline === 3 && b.style === 'burst', t.soak],
    [!laning && a.peel >= 2 && b.dive >= 2, t.shut],
    [laning && a.scaling === 'early' && b.scaling === 'late', t.early],
    [a.mobility >= 2 && b.mobility === 0, t.slip],
  ];
  return checks.filter(([met]) => met).map(([, text]) => text);
}

type Scene = (typeof PAIR_TEXTS)[keyof typeof PAIR_TEXTS];

/** Escena que explica la pareja; `seen` evita contar dos veces la misma. null: solo encajan escenas ya contadas. */
function pair(a: ChampAttrs, b: ChampAttrs, good: boolean, seen: Set<unknown>): { id: Scene; text: Scene } | null | undefined {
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
  const fits = [
    ...oneWay(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...oneWay(b, a).map(([met, id]) => ({ met, id, text: swap(id) })),
    ...shared.map(([met, id]) => ({ met, id, text: id })),
    ...general(a, b).map(([met, id]) => ({ met, id, text: id })),
    ...general(b, a).map(([met, id]) => ({ met, id, text: swap(id) })),
  ].filter(({ met }) => met);
  const hit = fits.find(({ id }) => !seen.has(id));
  if (hit) seen.add(hit.id);
  return hit ?? (fits.length > 0 ? null : undefined);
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
  : id === PAIR_TEXTS.kited || id === PAIR_TEXTS.waiting, meta);

/** Por qué pesa un factor, en una o dos frases; undefined si ningún rasgo claro lo explica. */
export function whyOf(f: Factor, champ: ChampId, role: Role, meta: Meta, seen: Set<unknown>, enemies?: Team): string | undefined {
  const good = f.points > 0;
  if (f.kind === 'rule') return RULE_WHY[f.hit!.rule](good, f.hit!.dmg ?? '');
  if (f.champ === undefined || f.role === undefined) return undefined;
  const [me, other] = [attrsOf(champ, meta, role), attrsOf(f.champ, meta, f.role)];
  const [mine, theirs] = [meta.champions[champ]!.name, meta.champions[f.champ]!.name];
  if (f.kind === 'syn') {
    const scene = pair(me, other, good, seen);
    if (scene) {
      return scene.text(mine, theirs, sceneRival(scene.id, good, enemies, meta));
    }
    if (scene === null || seen.has(PAIR_UNKNOWN)) return undefined;
    seen.add(PAIR_UNKNOWN);
    return PAIR_UNKNOWN;
  }
  const laning = f.kind === 'lane' && role !== 'JUNGLE';
  const fits = good ? edges(me, other, laning) : edges(other, me, laning);
  const text = fits.find((t) => !seen.has(t)) ?? fits[0];
  if (text) seen.add(text);
  return good ? text?.(mine, theirs) : text?.(theirs, mine);
}

/** Razones por rasgos, sin medir: completan la explicación cuando lo medido dice poco. Nunca contradicen un dato medido. */
export function traitReasons(
  { champ, role, good, factors, meta, seen, enemies, allies, said }: {
    champ: ChampId; role: Role; good: boolean; factors: Factor[]; meta: Meta; seen: Set<unknown>;
    enemies: Team; allies: Team; said: string; // lo ya escrito en ese grupo: no se vuelve a hablar de los mismos campeones
  },
): { text: string; why?: string }[] {
  const me = attrsOf(champ, meta, role);
  const mine = meta.champions[champ]!.name;
  const free = (other: ChampId, kinds: Factor['kind'][]) => !said.includes(meta.champions[other]!.name)
    && !factors.some((f) => kinds.includes(f.kind) && f.champ === other && f.points > 0 !== good);
  const out: { text: string; why?: string }[] = [];
  for (const [r, other] of filled(enemies)) {
    if (!free(other, ['lane', 'vs'])) continue;
    const them = attrsOf(other, meta, r);
    const laning = r === role && role !== 'JUNGLE';
    const text = (good ? edges(me, them, laning) : edges(them, me, laning)).find((t) => !seen.has(t));
    if (!text) continue;
    seen.add(text);
    const theirs = meta.champions[other]!.name;
    out.push({ text: (good ? text(mine, theirs) : text(theirs, mine)).replace(/\.$/, '') });
  }
  for (const [r, other] of filled(allies)) {
    if (other === champ || r === role || !free(other, ['syn'])) continue;
    const scene = pair(me, attrsOf(other, meta, r), good, seen);
    if (!scene) continue;
    const theirs = meta.champions[other]!.name;
    out.push({ text: PAIR_TRAIT(theirs, good), why: scene.text(mine, theirs, sceneRival(scene.id, good, enemies, meta)) });
    break; // una escena basta
  }
  return out;
}

const GAP_MIN = 0.2; // ventaja del mejor en un mismo punto para nombrarla

/** Qué tenía el mejor que el pick no; null si el pick ya era el mejor o casi. */
export function gapText({ pick, reference, grade }: PickResult, meta: Meta, joined: (parts: string[]) => string): string | null {
  if (!pick || pick.champ === reference.champ) return null;
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const gap = tenth(reference.value) - tenth(pick.value);
  if (gap < 0.1) return null;
  const name = (champ: ChampId | undefined) => (champ === undefined ? '' : meta.champions[champ]!.name);
  const twin = (c: Candidate, f: Factor) =>
    c.factors.find((x) => x.kind === f.kind && x.role === f.role && x.hit?.rule === f.hit?.rule)?.points ?? 0;
  const reasons = reference.factors
    .filter((f) => f.kind !== 'base' && f.kind !== 'lead' && f.points >= GAP_MIN / 2)
    .map((f) => ({ f, more: f.points - twin(pick, f) }))
    .filter(({ more }) => more >= GAP_MIN)
    .sort((a, b) => b.more - a.more)
    .slice(0, 3)
    .map(({ f }) => (f.kind === 'rule'
      ? GAP_TEXTS.rules[f.hit!.rule](name(f.hit!.ref), f.hit!.dmg ?? '')
      : GAP_TEXTS[f.kind as 'lane' | 'vs' | 'syn'](name(f.champ))));
  return GAP_TEXTS.summary(name(reference.champ), gap, joined(reasons), grade === 0 ? 1 / GRADE_SLOPE : null);
}
