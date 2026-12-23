import type { ChampAttrs, ChampId, Meta, Role, RoleData } from '../shared/types';
import { attrsOf } from './score';

export interface RuneTip {
  rune: string;
  from?: string; // la que suele llevar en ese lugar; sin ella, la runa ya está en su página
  who: ChampId[]; // los del draft que la piden; vacío, solo explica la runa clave
  side?: 'lane' | 'enemies' | 'allies'; // de dónde salen
}
export interface RuneAdvice {
  page: string[]; // las 4 del árbol principal y las 2 del secundario
  rate: number; // fracción de partidas con esa runa clave
  tips: RuneTip[]; // la primera es la runa clave
}

// Con la runa clave que más usa, si es del mismo rol: dice cómo juega la línea mejor que sus rasgos.
type Seat = [Role, ChampId, ChampAttrs, keystone?: string];
type Sides = Record<NonNullable<RuneTip['side']>, Seat[]>;
interface Rule { from: keyof Sides; min: number; asks: (a: ChampAttrs, keystone?: string) => boolean }

const tanky = (a: ChampAttrs) => a.frontline >= 2;
const squishy = (a: ChampAttrs) => a.frontline === 0;
const jumps = (a: ChampAttrs) => a.dive >= 2 || a.engage >= 2;
const pokes = (a: ChampAttrs, keystone = '') => a.poke >= 2 || ['8214', '8229'].includes(keystone); // Aery y Cometa Arcano
const bursts = (a: ChampAttrs, keystone = '') => a.style === 'burst' || jumps(a) || ['8112', '8128', '9923'].includes(keystone);
const late = (a: ChampAttrs) => a.scaling === 'late';

// Qué del draft pide cada runa, según su efecto en 16.24. Las que no están no dependen del draft. Revisar en cada parche.
const RULES: Record<string, Rule | undefined> = {
  // Runas clave
  8112: { from: 'enemies', min: 4, asks: squishy }, // Electrocutar
  8128: { from: 'enemies', min: 4, asks: squishy }, // Cosecha Oscura
  8010: { from: 'enemies', min: 2, asks: tanky }, // Conquistador
  8008: { from: 'enemies', min: 2, asks: tanky }, // Cadencia Letal
  8992: { from: 'enemies', min: 2, asks: tanky }, // Toque de la Muerte Ígnea
  8021: { from: 'lane', min: 1, asks: pokes }, // Sobre la Marcha
  8230: { from: 'enemies', min: 3, asks: jumps }, // Arrebato del Cabalgatormentas
  8465: { from: 'enemies', min: 3, asks: jumps }, // Guardián
  8437: { from: 'lane', min: 1, asks: (a) => !a.ranged }, // Agarre del Perpetuo
  8229: { from: 'lane', min: 1, asks: (a) => a.mobility === 0 }, // Cometa Arcano
  // Las demás, solo contra otra de su misma fila
  8014: { from: 'enemies', min: 4, asks: squishy }, // Golpe de Gracia
  8017: { from: 'enemies', min: 2, asks: tanky }, // Corte
  8444: { from: 'lane', min: 1, asks: pokes }, // Segundo Aire
  8473: { from: 'lane', min: 1, asks: (a, k) => !pokes(a, k) && bursts(a, k) }, // Coraza Ósea
  8242: { from: 'enemies', min: 4, asks: (a) => a.cc >= 2 }, // Inquebrantable
  8237: { from: 'enemies', min: 3, asks: late }, // Quemadura
  8236: { from: 'allies', min: 3, asks: late }, // Tormenta Creciente
};

const MAX_TIPS = 3; // sin contar la runa clave
const KEYSTONE_SWAP = 0.4; // la que pide el draft tiene que usarse al menos esto respecto de la habitual

/** Página de runas para este draft: la que más usa, cambiada donde el draft pide otra que también suele llevar. */
export function runeAdvice(champ: ChampId, role: Role, sides: { enemies: [Role, ChampId][]; allies: [Role, ChampId][] }, meta: Meta, pages: RoleData['runes']): RuneAdvice | null {
  const own = pages?.[champ];
  const runes = meta.runes;
  if (!own || !runes) return null;
  const seat = ([r, c]: [Role, ChampId]): Seat => [r, c, attrsOf(c, meta, r), r === role ? pages?.[c]?.pages[0]?.[0].split('-')[0] : undefined];
  const enemies = sides.enemies.map(seat);
  const duo = role === 'BOTTOM' || role === 'UTILITY';
  const at: Sides = {
    enemies,
    allies: sides.allies.map(seat),
    lane: role === 'JUNGLE' ? [] : enemies.filter(([r]) => (duo ? r === 'BOTTOM' || r === 'UTILITY' : r === role)),
  };
  const asked = (rune: string): ChampId[] => {
    const rule = RULES[rune];
    const who = rule ? at[rule.from].filter(([, , a, keystone]) => rule.asks(a, keystone)).map(([, c]) => c) : [];
    return rule && who.length >= rule.min ? who : [];
  };

  const [usual] = own.pages;
  const keystoneOf = ([page]: (typeof own.pages)[number]) => page.split('-')[0]!;
  const wanted = asked(keystoneOf(usual!)).length === 0
    ? own.pages.find((p) => p[1] >= KEYSTONE_SWAP * usual![1] && asked(keystoneOf(p)).length > 0)
    : undefined;
  const [text, rate] = wanted ?? usual!;
  const page = text.split('-');
  const tip = (rune: string, from?: string): RuneTip => ({ rune, ...(from && { from }), who: asked(rune), side: RULES[rune]?.from });
  const tips: RuneTip[] = [tip(page[0]!, wanted && keystoneOf(usual!))];

  const others: RuneTip[] = [];
  for (let i = 1; i < page.length; i++) {
    const now = page[i]!;
    if (asked(now).length > 0) {
      others.push(tip(now));
      continue;
    }
    const [swap] = Object.entries(own.used)
      .filter(([id]) => id !== now && runes[id]?.row === runes[now]!.row && asked(id).length > 0)
      .sort(([, a], [, b]) => b - a);
    if (!swap) continue;
    page[i] = swap[0];
    others.push(tip(swap[0], now));
  }
  // Primero lo que cambia: es lo que el jugador no haría solo.
  others.sort((a, b) => Number(!!b.from) - Number(!!a.from));
  return { page, rate, tips: [...tips, ...others.slice(0, MAX_TIPS)] };
}
