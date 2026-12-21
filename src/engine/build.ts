import type { ChampId, ItemCat, Meta, Role } from '../shared/types';
import { ad, ap, tank } from './conditions';
import { blockable, dmgType, mix, sum } from './rules';
import { attrsOf } from './score';
import { answerTo, attackHealing, levelOf, need, sourcesOf, THORNMAIL, type Answer, type Source } from './threats';

export interface BuildTip extends Answer {
  cats: ItemCat[]; // a qué responde en este draft; sin `item`, el campeón lo trae en su kit
  who: { champ: ChampId; sources: Source[] }[]; // quién lo pide; `sources` solo con curación y escudos
}
interface Threat { strength: number; cat: ItemCat; who: BuildTip['who']; answer: Answer | null }

const MAX_TIPS = 3;
const MAX_WHO = 3;
// Más bajos que los de la nota (`THREATS`): aquí solo se aconseja.
const NEEDS = { tanks: 6, damage: 0.6 };

/** Con qué responde el campeón a este draft: lo que ya suele armar y aplica bien, de lo más urgente a lo menos. */
export function buildTips(champ: ChampId, role: Role, enemies: [Role, ChampId][], meta: Meta): BuildTip[] {
  if (enemies.length === 0) return [];
  const own = attrsOf(champ, meta, role);
  const attrs = enemies.map(([r, c]) => attrsOf(c, meta, r));
  const builds = Object.entries(meta.kit?.[`${champ}|${role}`]?.builds ?? {}).sort(([, a], [, b]) => b - a);
  const has = (item: string, cat: ItemCat) => meta.items?.[item]?.cats.includes(cat) ?? false;
  const most = (...cats: ItemCat[]): [Answer, ItemCat] | null => {
    for (const [item, rate] of builds) {
      const cat = cats.find((c) => has(item, c));
      if (cat) return [{ item, rate }, cat];
    }
    return null;
  };

  const threats: Threat[] = [];
  const sustained = (effect: 'heal' | 'shield', level: (c: ChampId, r: Role) => number, cat: ItemCat, answer: Answer | null) => {
    const who = enemies.map(([r, c]) => ({ champ: c, level: level(c, r), sources: sourcesOf(c, r, meta, effect) }));
    threats.push({
      strength: need(who.map((w) => w.level)), cat, answer,
      who: who.filter((w) => w.level >= 2).sort((a, b) => b.level - a.level).map(({ champ: c, sources }) => ({ champ: c, sources })),
    });
  };
  const levels = (effect: 'heal' | 'shield') => (c: ChampId, r: Role) => levelOf(sourcesOf(c, r, meta, effect));
  const cut = answerTo(champ, role, meta, 'antiHeal');
  const thorns = builds.find(([i]) => i === THORNMAIL);
  if (!cut && thorns && tank(own)) {
    sustained('heal', (c, r) => attackHealing(c, r, meta), 'antiHeal', { item: THORNMAIL, rate: thorns[1] });
  } else sustained('heal', levels('heal'), 'antiHeal', cut);
  sustained('shield', levels('shield'), 'shieldBreak', answerTo(champ, role, meta, 'shieldBreak'));

  const plain = (check: typeof tank) => enemies.filter((_, i) => check(attrs[i]!)).map(([, c]) => ({ champ: c, sources: [] }));
  const melt = most('percentHp', ad(own) ? 'armorPen' : 'magicPen');
  threats.push({ strength: sum(attrs, 'frontline') / NEEDS.tanks, cat: melt?.[1] ?? 'percentHp', answer: melt?.[0] ?? null, who: plain(tank) });
  const damage = mix(attrs);
  const physical = dmgType(damage) === 'AD';
  const resist: ItemCat = physical ? 'armor' : 'magicResist';
  threats.push({ strength: blockable(damage) / NEEDS.damage, cat: resist, answer: most(resist)?.[0] ?? null, who: plain(physical ? ad : ap) });

  const tips: BuildTip[] = [];
  for (const t of threats.sort((a, b) => b.strength - a.strength)) {
    if (t.strength < 1 || !t.answer || t.who.length === 0) continue;
    const same = t.answer.item && tips.find((x) => x.item === t.answer!.item);
    if (same) {
      same.cats.push(t.cat);
      if (!same.who.some((w) => w.sources.length > 0) && t.who.some((w) => w.sources.length > 0)) same.who = t.who.slice(0, MAX_WHO);
      same.use ??= t.answer.use;
    } else if (tips.length < MAX_TIPS) tips.push({ ...t.answer, cats: [t.cat], who: t.who.slice(0, t.who[0]!.sources.length ? MAX_WHO : 5) });
  }
  return tips;
}
