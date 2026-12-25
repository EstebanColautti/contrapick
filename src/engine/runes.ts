import type { ChampAttrs, ChampId, Meta, Role, RoleData, RunePages } from '../shared/types';
import { attrsOf } from './score';

export interface RuneTip {
  rune: string;
  from?: string; // la que suele llevar en ese lugar; sin ella, la runa ya está en su página
  gain?: number; // puntos de winrate que gana más que `from`: se cambia por eso, lo pida o no el draft
  who: ChampId[]; // los del draft que la piden
  side?: 'lane' | 'enemies' | 'allies'; // de dónde salen
}
export interface RuneAdvice {
  page: string[]; // las 4 del árbol principal y las 2 del secundario
  rate: number; // fracción de partidas con esa runa clave
  tips: RuneTip[]; // la primera es la runa clave
  spells: { pair: string[]; rate: number; from?: string[]; gain?: number } | null;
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
const late = (a: ChampAttrs) => (a.peak ?? a.scaling) === 'late';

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

const MAX_TIPS = 3; // sin contar la runa clave; los cambios se explican siempre
const KEYSTONE_SWAP = 0.4; // la que pide el draft tiene que usarse al menos esto respecto de la habitual
// Puntos de winrate de más con los que se cambia lo habitual. En 43 538 partidas posteriores, las runas ganaron lo previsto
// (1,05 ± 0,14 por punto), y en 77 000 los hechizos también (1,12 ± 0,16): bastan 0,5. Contra lo que pide el draft, 1.
const SWAP_GAIN = 0.5;
const CLEAR_GAIN = 1;
const round1 = (x: number): number => Math.round(x * 10) / 10;

/** Runas y hechizos para este draft: los que más usa, cambiados donde otros ganan claramente más o el draft los pide. */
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
  const [text, rate, options] = wanted ?? usual!;
  const page = text.split('-');
  const tip = (rune: string, from?: string, gain?: number): RuneTip =>
    ({ rune, ...(from && { from }), ...(gain && { gain }), who: asked(rune), side: RULES[rune]?.from });
  const tips: RuneTip[] = [tip(page[0]!, wanted && keystoneOf(usual!))];

  const others: RuneTip[] = [];
  for (let i = 1; i < page.length; i++) {
    const now = page[i]!;
    const lead = (id: string) => round1(options[id]![1] - options[now]![1]);
    const rest = Object.keys(options).filter((id) => id !== now && runes[id]?.row === runes[now]!.row);
    const best = rest.sort((a, b) => lead(b) - lead(a))[0];
    const better = (min: number) => (best !== undefined && lead(best) >= min ? best : undefined);
    const forDraft = asked(now).length > 0 ? now
      : rest.filter((id) => asked(id).length > 0 && lead(id) > -CLEAR_GAIN).sort((a, b) => options[b]![0] - options[a]![0])[0];
    const winner = better(forDraft === undefined ? SWAP_GAIN : CLEAR_GAIN);
    const next = winner ?? (forDraft === now ? undefined : forDraft);
    if (next === undefined) {
      if (asked(now).length > 0) others.push(tip(now));
      continue;
    }
    page[i] = next;
    others.push(tip(next, now, winner ? lead(winner) : undefined));
  }
  // Primero lo que cambia: es lo que el jugador no haría solo.
  others.sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0) || Number(!!b.from) - Number(!!a.from));
  return { page, rate, tips: [...tips, ...others.filter((t, i) => t.from || i < MAX_TIPS)], spells: spellsOf(own.spells) };
}

function spellsOf(options: RunePages['spells']): RuneAdvice['spells'] {
  const [usual, ...rest] = options;
  if (!usual) return null;
  const best = rest.reduce((a, b) => (b[2] > a[2] ? b : a), usual);
  const gain = round1(best[2] - usual[2]);
  return gain >= SWAP_GAIN
    ? { pair: best[0].split('-'), rate: best[1], from: usual[0].split('-'), gain }
    : { pair: usual[0].split('-'), rate: usual[1] };
}
