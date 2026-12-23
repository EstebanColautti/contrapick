import type { ChampId, ItemCat, Meta, Role } from '../shared/types';
import { ad, ap, tank } from './conditions';
import { blockable, dmgType, mix, sum } from './rules';
import { attrsOf } from './score';
import { answerTo, attackHealing, levelOf, need, sourcesOf, thornsOf, usual, type Answer, type Source } from './threats';

export interface BuildTip extends Answer {
  cats: ItemCat[]; // a qué responde en este draft; sin `item`, el campeón lo trae en su kit
  who: { champ: ChampId; sources: Source[] }[]; // quién lo pide; `sources` solo con curación y escudos
  // El otro ítem que también respondía, pero no se puede llevar con este. `ally`: quien ya lleva un cortacuras.
  instead?: { item: string; ally?: ChampId };
}
interface Threat { strength: number; cat: ItemCat; who: BuildTip['who']; answer: Answer | null }

const MAX_TIPS = 3;
const MAX_WHO = 3;
// Más bajos que los de la nota (`THREATS`): aquí solo se aconseja.
const NEEDS = { tanks: 6, damage: 0.6 };

// El juego deja llevar un solo ítem de penetración porcentual de armadura (Dominik, Recordatorio Mortal, Serylda,
// Cuchilla Oscura o Terminus) y uno de la mágica: en 202 080 builds con alguno de los primeros, ninguna lleva dos.
// Cuando el cortacuras es uno de ellos, se elige el que más suma contra este equipo. Porcentaje de daño extra estimado
// contra cada enemigo: por nivel de curación, lo que corta el 40 % de lo que se cura peleando; por nivel de primera
// línea, lo que gana Dominik (35 % contra 30 % de penetración, y hasta 15 % más según la vida extra) o los demás.
const CUT_GAIN = [3, 7, 12, 15];
const GIANT_GAIN = [6, 12, 17, 20];
const PEN_GAIN = [3, 4, 5, 6];
const GIANT_SLAYER = '3036';

/** Con qué responde el campeón a este draft: lo que ya suele armar y aplica bien, de lo más urgente a lo menos. */
export function buildTips(champ: ChampId, role: Role, enemies: [Role, ChampId][], meta: Meta, allies: [Role, ChampId][] = []): BuildTip[] {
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
  const thorns = thornsOf(champ, role, meta);
  if (!cut && thorns && tank(own)) {
    sustained('heal', (c, r) => attackHealing(c, r, meta), 'antiHeal', thorns);
  } else sustained('heal', levels('heal'), 'antiHeal', cut);
  sustained('shield', levels('shield'), 'shieldBreak', answerTo(champ, role, meta, 'shieldBreak'));

  const plain = (check: typeof tank) => enemies.filter((_, i) => check(attrs[i]!)).map(([, c]) => ({ champ: c, sources: [] }));
  const melt = most('percentHp', ad(own) ? 'armorPen' : 'magicPen');
  threats.push({ strength: sum(attrs, 'frontline') / NEEDS.tanks, cat: melt?.[1] ?? 'percentHp', answer: melt?.[0] ?? null, who: plain(tank) });
  const damage = mix(attrs);
  const physical = dmgType(damage) === 'AD';
  const resist: ItemCat = physical ? 'armor' : 'magicResist';
  threats.push({ strength: blockable(damage) / NEEDS.damage, cat: resist, answer: most(resist)?.[0] ?? null, who: plain(physical ? ad : ap) });

  // Dos respuestas que no caben juntas: queda una sola.
  const heal = threats.find((t) => t.cat === 'antiHeal')!;
  const giants = threats.find((t) => t !== heal && has(t.answer?.item ?? '', 'armorPen')); // Terminus llega también como mágica
  const cutItem = heal.answer?.item;
  const penItem = giants?.answer?.item;
  let instead: BuildTip['instead'];
  if (cutItem && penItem && cutItem !== penItem && has(cutItem, 'armorPen') && heal.strength >= 1) {
    // Las Heridas Graves de dos jugadores no se suman.
    const ally = allies.find(([r, c]) => {
      const a = c === champ ? null : answerTo(c, r, meta, 'antiHeal');
      return a && (!a.item || usual(a.rate) === 1);
    })?.[1];
    const total = (gains: number[], level: number[]) => level.reduce((t, l) => t + gains[l]!, 0);
    const cutGain = ally ? 0 : total(CUT_GAIN, enemies.map(([r, c]) => levels('heal')(c, r)));
    const penGain = total(penItem === GIANT_SLAYER ? GIANT_GAIN : PEN_GAIN, attrs.map((a) => a.frontline));
    if (giants!.strength >= 1 && penGain > cutGain) {
      heal.answer = null;
      instead = { item: cutItem, ally };
    } else {
      giants!.answer = heal.answer; // también penetra
      giants!.cat = 'armorPen';
      instead = { item: penItem };
    }
  }
  // La Vesta se convierte en la Cota: es el mismo ítem.
  const plate = threats.at(-1)!;
  if (cutItem === '3076' && plate.answer?.item === '3075') heal.answer = { ...heal.answer!, item: '3075' };

  const tips: BuildTip[] = [];
  for (const t of threats.sort((a, b) => b.strength - a.strength)) {
    if (t.strength < 1 || !t.answer || t.who.length === 0) continue;
    const same = t.answer.item && tips.find((x) => x.item === t.answer!.item);
    if (same) {
      same.cats.push(t.cat);
      if (!same.who.some((w) => w.sources.length > 0) && t.who.some((w) => w.sources.length > 0)) same.who = t.who.slice(0, MAX_WHO);
      same.use ??= t.answer.use;
    } else if (tips.length < MAX_TIPS) tips.push({ ...t.answer, cats: [t.cat], ...(instead && has(t.answer.item ?? '', 'armorPen') && { instead }), who: t.who.slice(0, t.who[0]!.sources.length ? MAX_WHO : 5) });
  }
  for (const t of tips) if (t.item && t.cats.includes('antiHeal') && !t.cats.includes('armorPen') && has(t.item, 'armorPen')) t.cats.push('armorPen');
  return tips;
}
