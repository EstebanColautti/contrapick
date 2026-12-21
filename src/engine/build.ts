import type { ChampAttrs, ChampId, ItemCat, Meta, Role } from '../shared/types';
import { ad, ap, heals, shields, tank } from './conditions';
import { THREATS } from './config';
import { blockable, dmgType, mix, sum } from './rules';
import { attrsOf } from './score';

export interface BuildTip {
  item: string; // id de `meta.items`
  cat: ItemCat;
  rate: number; // fracción de partidas en que lo arma
  who: ChampId[];
}

/** El ítem que el campeón ya suele armar contra la mayor amenaza del rival. Solo explica; no cambia la nota. */
export function buildTip(champ: ChampId, role: Role, enemies: [Role, ChampId][], meta: Meta): BuildTip | null {
  const builds = Object.entries(meta.kit?.[`${champ}|${role}`]?.builds ?? {}).sort(([, a], [, b]) => b - a);
  if (builds.length === 0 || enemies.length === 0) return null;

  const attrs = enemies.map(([r, c]) => attrsOf(c, meta, r));
  const damage = mix(attrs);
  const physical = dmgType(damage) === 'AD';
  // `strength`: cuántas veces alcanza su umbral, para comparar amenazas distintas.
  const threats: { strength: number; cats: ItemCat[]; causes: (a: ChampAttrs) => boolean }[] = [
    { strength: sum(attrs, 'sustain') / THREATS.heal, cats: ['antiHeal'], causes: heals },
    { strength: sum(attrs, 'shields') / THREATS.shields, cats: ['shieldBreak'], causes: shields },
    {
      strength: sum(attrs, 'frontline') / THREATS.tanks,
      cats: ['percentHp', ad(attrsOf(champ, meta, role)) ? 'armorPen' : 'magicPen'],
      causes: tank,
    },
    { strength: blockable(damage) / THREATS.damage, cats: [physical ? 'armor' : 'magicResist'], causes: physical ? ad : ap },
  ];

  for (const { cats, causes } of threats.filter((t) => t.strength >= 1).sort((a, b) => b.strength - a.strength)) {
    for (const [item, rate] of builds) {
      const cat = cats.find((c) => meta.items?.[item]?.cats.includes(c));
      if (cat) return { item, cat, rate, who: enemies.filter((_, i) => causes(attrs[i]!)).map(([, c]) => c) };
    }
  }
  return null;
}
