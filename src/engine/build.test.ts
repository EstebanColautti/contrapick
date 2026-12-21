import { afterAll, beforeAll, expect, test } from 'vitest';
import rawAttributes from '../data/attributes.json';
import { ROLES, type ChampAttrs, type ChampId, type ItemCat, type Kit, type Meta, type Role } from '../shared/types';
import { buildTip } from './build';
import { NEUTRAL } from './config';

// Atributos propios de la prueba, para no depender de los valores del archivo.
const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const CHAMPS: Record<ChampId, Partial<ChampAttrs>> = {
  marksman: { ap: 0 }, mage: { ap: 1 },
  healer: { sustain: 3 }, drain: { sustain: 2 }, shielder: { shields: 3 }, tank: { frontline: 3 },
  ad: { ap: 0 }, ap: { ap: 1 }, neutral: {},
};
beforeAll(() => {
  for (const [c, a] of Object.entries(CHAMPS)) attributes[`test-${c}`] = { ...NEUTRAL, ...a };
});
afterAll(() => {
  for (const c of Object.keys(CHAMPS)) delete attributes[`test-${c}`];
});

const ITEMS: Record<string, ItemCat[]> = {
  wounds: ['antiHeal', 'armorPen'], reaver: ['shieldBreak'], ruined: ['percentHp'], dominik: ['armorPen'],
  void: ['magicPen'], plate: ['armor'], rookern: ['magicResist'],
};
const team = (...champs: ChampId[]): [Role, ChampId][] => champs.map((c, i) => [ROLES[i]!, c]);
function tip(champ: ChampId, enemies: [Role, ChampId][], builds?: Record<string, number>, items: Record<string, ItemCat[]> = ITEMS) {
  const kit: Kit = { games: 0, sustain: 0, shields: 0, build: {}, builds };
  const meta = {
    champions: Object.fromEntries(Object.keys(CHAMPS).map((c) => [c, { id: `test-${c}`, name: c }])),
    items: Object.fromEntries(Object.entries(items).map(([id, cats]) => [id, { name: id, cats }])),
    kit: { [`${champ}|BOTTOM`]: kit },
  } as unknown as Meta;
  return buildTip(champ, 'BOTTOM', enemies, meta);
}

const HEALERS = team('drain', 'neutral', 'neutral', 'neutral', 'healer');
const HEALERS3 = team('drain', 'neutral', 'healer', 'neutral', 'healer');

test('against healing, the anti-heal item the champion builds', () => {
  expect(tip('marksman', HEALERS3, { wounds: 0.3, dominik: 0.5 })).toEqual({
    item: 'wounds', cat: 'antiHeal', rate: 0.3, who: ['drain', 'healer', 'healer'],
  });
  expect(tip('marksman', HEALERS, { wounds: 0.3 })).toBeNull(); // 5 de curación: no llega al umbral
});

test('never an item the champion does not build', () => {
  expect(tip('marksman', HEALERS3, { ruined: 0.6 })).toBeNull();
  expect(tip('marksman', HEALERS3, {})).toBeNull();
});

test('data without items or builds gives no tip', () => {
  expect(tip('marksman', HEALERS3)).toBeNull();
  expect(tip('marksman', HEALERS3, { wounds: 0.3 }, {})).toBeNull();
});

test('one damage type asks for that resistance and names who deals it', () => {
  const builds = { plate: 0.4, rookern: 0.5 };
  expect(tip('tank', team('ad', 'ad', 'ap', 'ad', 'ad'), builds)).toEqual({
    item: 'plate', cat: 'armor', rate: 0.4, who: ['ad', 'ad', 'ad', 'ad'],
  });
  expect(tip('tank', team('ap', 'ap', 'ap', 'ap', 'ad'), builds)).toMatchObject({ item: 'rookern', cat: 'magicResist' });
  expect(tip('tank', team('ap', 'ap', 'ad', 'ad', 'neutral'), builds)).toBeNull();
});

test('against tanks, % health or the penetration of its own damage, whichever it builds most', () => {
  const tanks = team('tank', 'tank', 'neutral', 'neutral', 'neutral');
  const builds = { ruined: 0.2, dominik: 0.4, void: 0.6 };
  expect(tip('marksman', tanks, builds)).toEqual({ item: 'dominik', cat: 'armorPen', rate: 0.4, who: ['tank', 'tank'] });
  expect(tip('mage', tanks, builds)).toMatchObject({ item: 'void', cat: 'magicPen' });
  expect(tip('marksman', tanks, { ruined: 0.5, dominik: 0.4 })).toMatchObject({ item: 'ruined', cat: 'percentHp' });
});

test('the strongest threat decides, and the next one if there is no item for it', () => {
  // Escudos 9 de 6; curación 6 de 6.
  const enemies = team('shielder', 'healer', 'shielder', 'healer', 'shielder');
  expect(tip('marksman', enemies, { wounds: 0.5, reaver: 0.1 })).toMatchObject({ item: 'reaver', cat: 'shieldBreak' });
  expect(tip('marksman', enemies, { wounds: 0.5 })).toMatchObject({ item: 'wounds', cat: 'antiHeal' });
});
