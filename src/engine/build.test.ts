import { afterAll, beforeAll, expect, test } from 'vitest';
import rawApplies from '../data/applies.json';
import rawAttributes from '../data/attributes.json';
import rawThreats from '../data/threats.json';
import { ROLES, type ChampAttrs, type ChampId, type ItemCat, type Kit, type Meta, type Role } from '../shared/types';
import { buildTips, type BuildTip } from './build';
import { NEUTRAL } from './config';

// Atributos y formas de aplicar propios de la prueba, para no depender de los valores del archivo.
const applies = rawApplies as unknown as Record<string, [string, string]>;
const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const threats = rawThreats as unknown as Record<string, Record<string, [string, string, number]>>;
const CHAMPS: Record<ChampId, Partial<ChampAttrs>> = {
  marksman: { ap: 0 }, mage: { ap: 1 },
  tank: { frontline: 3 },
  ad: { ap: 0 }, ap: { ap: 1 }, neutral: {},
};
const REAL = ['Warwick', 'Olaf', 'Soraka', 'Vladimir', 'Nami', 'Sett', 'Diana', 'Alistar', 'Katarina', 'Mordekaiser', 'Nautilus'];
beforeAll(() => {
  for (const [c, a] of Object.entries(CHAMPS)) attributes[`test-${c}`] = { ...NEUTRAL, ...a };
  applies['test-marksman'] = ['QR', 'area'];
  applies['test-mage'] = ['Q', 'area'];
});
afterAll(() => {
  for (const c of Object.keys(CHAMPS)) delete attributes[`test-${c}`];
  delete applies['test-marksman'];
  delete applies['test-mage'];
});

const ITEMS: Record<string, ItemCat[]> = {
  wounds: ['antiHeal', 'armorPen'], reaver: ['shieldBreak'], ruined: ['percentHp'], dominik: ['armorPen'],
  void: ['magicPen'], plate: ['armor'], rookern: ['magicResist'],
};
const team = (...champs: ChampId[]): [Role, ChampId][] => champs.map((c, i) => [ROLES[i]!, c]);
function tips(champ: ChampId, enemies: [Role, ChampId][], builds?: Record<string, number>, items: Record<string, ItemCat[]> = ITEMS, allies: ChampId[] = []) {
  const kit: Kit = { games: 0, sustain: 0, shields: 0, build: {}, builds };
  const meta = {
    champions: {
      ...Object.fromEntries(Object.keys(CHAMPS).map((c) => [c, { id: `test-${c}`, name: c }])),
      ...Object.fromEntries(REAL.map((c) => [c, { id: c, name: c }])),
    },
    items: Object.fromEntries(Object.entries(items).map(([id, cats]) => [id, { name: id, cats }])),
    kit: { [`${champ}|BOTTOM`]: kit, 'mage|TOP': { ...kit, builds: { wounds: 0.3 } } },
  } as unknown as Meta;
  return buildTips(champ, 'BOTTOM', enemies, meta, team(...allies));
}
const tip = (...args: Parameters<typeof tips>) => tips(...args)[0] ?? null;

const HEALERS3 = team('Soraka', 'neutral', 'Nami', 'neutral', 'neutral');
const names = (t: BuildTip | null) => t?.who.map((w) => w.champ);

test('against healing, the anti-heal item the champion builds, who heals and with what', () => {
  expect(tip('marksman', HEALERS3, { wounds: 0.3, dominik: 0.5 })).toEqual({
    item: 'wounds', cats: ['antiHeal', 'armorPen'], rate: 0.3, instead: { item: 'dominik' }, use: { keys: ['Q', 'R'], how: 'area' },
    who: [
      { champ: 'Soraka', sources: [{ effect: 'heal', level: 3, keys: ['W', 'R'], to: 'team' }] },
      { champ: 'Nami', sources: [{ effect: 'heal', level: 2, keys: ['W'], to: 'team' }] },
    ],
  });
  expect(tip('marksman', team('Nami', 'neutral', 'neutral', 'neutral', 'neutral'), { wounds: 0.3 })).toBeNull(); // una sola con bastante no basta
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
    item: 'plate', cats: ['armor'], rate: 0.4, who: Array(4).fill({ champ: 'ad', sources: [] }),
  });
  expect(tip('tank', team('ap', 'ap', 'ap', 'ap', 'ad'), builds)).toMatchObject({ item: 'rookern', cats: ['magicResist'] });
  expect(tip('tank', team('ap', 'ap', 'ad', 'ad', 'neutral'), builds)).toBeNull();
});

test('against tanks, % health or the penetration of its own damage, whichever it builds most', () => {
  const tanks = team('tank', 'tank', 'neutral', 'neutral', 'neutral');
  const builds = { ruined: 0.2, dominik: 0.4, void: 0.6 };
  expect(tip('marksman', tanks, builds)).toEqual({ item: 'dominik', cats: ['armorPen'], rate: 0.4, who: Array(2).fill({ champ: 'tank', sources: [] }) });
  expect(tip('mage', tanks, builds)).toMatchObject({ item: 'void', cats: ['magicPen'] });
  expect(tip('marksman', tanks, { ruined: 0.5, dominik: 0.4 })).toMatchObject({ item: 'ruined', cats: ['percentHp'] });
});

test('the strongest threat decides, and the next one if there is no item for it', () => {
  // Escudos 6 de 4; curación 3 de 3.
  const enemies = team('Sett', 'Soraka', 'Diana', 'neutral', 'Diana');
  expect(tip('marksman', enemies, { wounds: 0.5, reaver: 0.1 })).toMatchObject({ item: 'reaver', cats: ['shieldBreak'] });
  expect(tip('marksman', enemies, { wounds: 0.5 })).toMatchObject({ item: 'wounds', cats: ['antiHeal', 'armorPen'] });
});

test('only one armor penetration item: the one that adds most against this team', () => {
  const items: Record<string, ItemCat[]> = { 3033: ['antiHeal', 'armorPen'], 3036: ['armorPen'] };
  const builds = { 3036: 0.5, 3033: 0.1 };
  const pick = (enemies: ChampId[], allies: ChampId[] = []) => tips('marksman', team(...enemies), builds, items, allies);
  // Mucha vida y un solo rival que se cura.
  expect(pick(['tank', 'tank', 'Soraka', 'tank', 'neutral'])).toMatchObject([{ item: '3036', cats: ['armorPen'], instead: { item: '3033' } }]);
  // Curación sin tanques: Recordatorio, que también penetra.
  expect(pick(['Soraka', 'neutral', 'Vladimir', 'neutral', 'neutral'])).toMatchObject([{ item: '3033', cats: ['antiHeal', 'armorPen'], instead: { item: '3036' } }]);
  // Tanques sin curación: no hay nada que explicar.
  expect(pick(['tank', 'tank', 'neutral', 'neutral', 'neutral'])[0]!.instead).toBeUndefined();
});

test('Terminus and Mortal Reminder do not fit together either, even when Terminus answers with magic penetration', () => {
  const cats: Record<string, ItemCat[]> = { 3033: ['antiHeal', 'armorPen'], 3302: ['armorPen', 'magicPen'] };
  const meta = {
    champions: Object.fromEntries([['a', 'test-marksman'], ['t', 'test-tank'], ['s', 'Soraka'], ['v', 'Vladimir']].map(([c, id]) => [c, { id, name: id }])),
    items: Object.fromEntries(Object.entries(cats).map(([id, c]) => [id, { name: id, cats: c }])),
    kit: { 'a|BOTTOM': { games: 0, build: {}, builds: { 3302: 0.5, 3033: 0.2 } } },
    damage: { 'a|BOTTOM': [0.3, 0.7, 0, 1e6] }, // escrito como físico, pero en partidas hace más daño mágico
  } as unknown as Meta;
  const found = buildTips('a', 'BOTTOM', [['TOP', 't'], ['JUNGLE', 't'], ['MIDDLE', 'v'], ['UTILITY', 's']], meta);
  expect(found).toMatchObject([{ item: '3033', cats: ['antiHeal', 'armorPen'], instead: { item: '3302' } }]);
});

test('an ally who already cuts healing leaves the slot to the penetration item', () => {
  const items: Record<string, ItemCat[]> = { 3033: ['antiHeal', 'armorPen'], 6694: ['armorPen'] };
  const enemies = team('Warwick', 'Olaf', 'Vladimir', 'neutral', 'Soraka');
  const pick = (allies: ChampId[]) => tips('marksman', enemies, { 6694: 0.5, 3033: 0.2 }, items, allies);
  expect(pick([])).toMatchObject([{ item: '3033' }]);
  expect(pick(['Katarina'])).toMatchObject([{ item: '6694', instead: { item: '3033', ally: 'Katarina' } }]);
});

test('Bramble Vest becomes Thornmail when both answer', () => {
  const items: Record<string, ItemCat[]> = { 3075: ['antiHeal', 'armor'], 3076: ['antiHeal'] };
  const found = tips('tank', team('Warwick', 'Olaf', 'ad', 'ad', 'ad'), { 3076: 0.3, 3075: 0.2 }, items);
  expect(found.map((t) => t.item)).toEqual(['3075']);
});

test('no anti-heal or shield breaker for a champion that cannot apply it well, even if it builds it', () => {
  expect(tips('ad', HEALERS3, { wounds: 0.5 })).toEqual([]);
  expect(tips('ad', team('Sett', 'Diana', 'neutral', 'neutral', 'neutral'), { reaver: 0.5 })).toEqual([]);
});

test('cheap and finished anti-heal add up, and only the one of its own damage type counts', () => {
  const items: Record<string, ItemCat[]> = { 3916: ['antiHeal'], 3165: ['antiHeal'], 3123: ['antiHeal'] };
  const mage = tip('mage', HEALERS3, { 3916: 0.3, 3165: 0.1, 3123: 0.5 }, items);
  expect(mage).toMatchObject({ item: '3916', cats: ['antiHeal'] });
  expect(mage!.rate).toBeCloseTo(0.4, 9);
  expect(tip('marksman', HEALERS3, { 3916: 0.3, 3123: 0.1 }, items)).toMatchObject({ item: '3123', rate: 0.1 });
});

test('Thornmail only for a tank, and only against those who heal by attacking', () => {
  const items: Record<string, ItemCat[]> = { 3075: ['antiHeal', 'armor'] };
  const attackers = team('Warwick', 'Olaf', 'Soraka', 'neutral', 'neutral');
  const [thorn] = tips('tank', attackers, { 3075: 0.4 }, items);
  expect(thorn).toMatchObject({ item: '3075', cats: ['antiHeal'] });
  expect(thorn!.use).toBeUndefined();
  expect(names(thorn!)).toEqual(['Warwick', 'Olaf']);
  expect(tips('tank', team('Soraka', 'Vladimir', 'neutral', 'neutral', 'neutral'), { 3075: 0.4 }, items)).toEqual([]);
  expect(tips('neutral', attackers, { 3075: 0.4 }, items)).toEqual([]);
});

test('one tip per threat, without repeating an item', () => {
  const enemies = team('Sett', 'Soraka', 'Diana', 'neutral', 'Diana');
  expect(tips('marksman', enemies, { wounds: 0.5, reaver: 0.1 }).map((t) => t.item)).toEqual(['reaver', 'wounds']);
  expect(tips('marksman', enemies, { both: 0.5 }, { both: ['shieldBreak', 'antiHeal'] })).toMatchObject([{ item: 'both', cats: ['shieldBreak', 'antiHeal'] }]);
});

test('marksmen apply anti-heal with their basic attacks', () => {
  for (const id of ['Jinx', 'Lucian', 'Tristana', 'Xayah', 'Yunara', 'Corki', 'Samira', 'Draven', 'Twitch', 'Smolder']) {
    expect(applies[id], id).toEqual(['', 'attacks']);
  }
});

test('every champion in applies.json exists', () => {
  for (const id of Object.keys(applies)) expect(attributes[id], id).toBeDefined();
});

test('a shield breaker names only those who really shield', () => {
  const broken = (...c: ChampId[]) => tips('marksman', team(...c, 'neutral', 'neutral', 'neutral'), { reaver: 0.5 });
  expect(broken('Alistar', 'Mordekaiser').map(names)).toEqual([['Mordekaiser']]);
  expect(broken('Alistar', 'Diana')).toEqual([]); // un escudo normal solo no lo justifica
});

test('a champion that breaks it with its own kit needs no item', () => {
  expect(tips('Katarina', HEALERS3)).toMatchObject([{ cats: ['antiHeal'], use: { keys: ['R'] } }]);
  expect(tips('Katarina', HEALERS3)[0]!.item).toBeUndefined();
});

test('the items an enemy usually builds count as its shields', () => {
  const items: Record<string, ItemCat[]> = { ...ITEMS, 6673: ['shield'], 3190: ['shield'] };
  const meta = {
    champions: { a: { id: 'test-marksman', name: 'a' }, d: { id: 'Diana', name: 'Diana' }, n: { id: 'test-neutral', name: 'n' }, t: { id: 'Nautilus', name: 'Nautilus' } },
    items: Object.fromEntries(Object.entries(items).map(([id, cats]) => [id, { name: id, cats }])),
    kit: { 'a|BOTTOM': { games: 0, build: {}, builds: { reaver: 0.3 } }, 'n|MIDDLE': { games: 0, build: {}, builds: { 6673: 0.8 } }, 't|UTILITY': { games: 0, build: {}, builds: { 3190: 0.8 } } },
  } as unknown as Meta;
  const foes = (role: Role, champ: ChampId): [Role, ChampId][] => [['JUNGLE', 'd'], [role, champ]];
  expect(buildTips('a', 'BOTTOM', foes('MIDDLE', 'n'), meta)[0]!.who[1]!.sources).toEqual([{ effect: 'shield', level: 2, item: '6673' }]);
  expect(buildTips('a', 'BOTTOM', foes('TOP', 'n'), meta)).toEqual([]); // en ese rol no lo arma
  expect(buildTips('a', 'BOTTOM', foes('UTILITY', 't'), meta)).toEqual([]); // escudo flojo e ítem que escuda poco: no se suman
});

test('every champion and key in threats.json exists', () => {
  for (const group of Object.values(threats)) {
    for (const [id, [keys, to, level]] of Object.entries(group)) {
      expect(attributes[id], id).toBeDefined();
      expect(keys, id).toMatch(/^[PQWER]+$/);
      expect(['self', 'team'], id).toContain(to);
      expect([1, 2, 3], id).toContain(level);
    }
  }
});
