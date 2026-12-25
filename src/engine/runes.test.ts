import { afterAll, beforeAll, expect, test } from 'vitest';
import rawAttributes from '../data/attributes.json';
import { ROLES, type ChampAttrs, type ChampId, type Meta, type Role, type RunePages } from '../shared/types';
import { NEUTRAL } from './config';
import { runeAdvice } from './runes';

const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const CHAMPS: Record<ChampId, Partial<ChampAttrs>> = {
  me: {}, tank: { frontline: 3 }, tank2: { frontline: 2 }, squishy: { frontline: 0 }, poker: { poke: 3 }, burster: { style: 'burst', poke: 0 }, plain: {},
};
beforeAll(() => { for (const [c, a] of Object.entries(CHAMPS)) attributes[`rune-${c}`] = { ...NEUTRAL, frontline: 1, ...a }; });
afterAll(() => { for (const c of Object.keys(CHAMPS)) delete attributes[`rune-${c}`]; });

const ROWS: Record<string, string> = {
  8010: '8000-0', 8021: '8000-0', 9111: '8000-1', 9105: '8000-2', 8014: '8000-3', 8017: '8000-3', 8299: '8000-3',
  8229: '8200-0', 8444: '8400-2', 8473: '8400-2', 8451: '8400-3',
};
const meta = {
  champions: Object.fromEntries(Object.keys(CHAMPS).map((c) => [c, { id: `rune-${c}`, name: c }])),
  runes: Object.fromEntries(Object.entries(ROWS).map(([id, row]) => [id, { name: id, icon: '', row }])),
} as unknown as Meta;
const CONQUEROR = '8010-9111-9105-8299-8444-8451';
const FLEET = '8021-9111-9105-8014-8444-8451';
type Options = RunePages['pages'][number][2];
const OPTIONS: Options = Object.fromEntries(Object.entries({ 9111: 0.9, 9105: 0.9, 8299: 0.5, 8014: 0.2, 8017: 0.2, 8444: 0.6, 8473: 0.3, 8451: 0.9 }).map(([id, rate]) => [id, [rate, 0]]));
const own = (options: Options = {}, over: Partial<RunePages> = {}): RunePages =>
  ({ pages: [[CONQUEROR, 0.8, { ...OPTIONS, ...options }]], spells: [], ...over });
const team = (...champs: ChampId[]): [Role, ChampId][] => champs.map((c, i) => [ROLES[i]!, c]);
const PLAIN = team('plain', 'plain', 'plain', 'plain', 'plain');
const advise = (enemies: [Role, ChampId][], pages: Record<ChampId, RunePages> = { me: own() }, role: Role = 'TOP') =>
  runeAdvice('me', role, { enemies, allies: [] }, meta, pages);

test('a draft that asks for nothing keeps the most used page', () => {
  expect(advise(PLAIN)).toEqual({ page: CONQUEROR.split('-'), rate: 0.8, tips: [{ rune: '8010', who: [], side: 'enemies' }], spells: null });
});

test('a rune changes only for another of its row that the champion uses, and says who asks for it', () => {
  const enemies = team('plain', 'tank', 'tank2', 'plain', 'plain');
  const { page, tips } = advise(enemies)!;
  expect(page).toEqual(['8010', '9111', '9105', '8017', '8444', '8451']);
  expect(tips).toEqual([
    { rune: '8010', who: ['tank', 'tank2'], side: 'enemies' },
    { rune: '8017', from: '8299', who: ['tank', 'tank2'], side: 'enemies' },
  ]);
  const { 8017: _, ...without } = OPTIONS;
  expect(advise(enemies, { me: { pages: [[CONQUEROR, 0.8, without]], spells: [] } })!.page).toEqual(CONQUEROR.split('-'));
});

test('the lane asks for one defensive rune: poke or burst, by traits or by the keystone the rival uses', () => {
  const lane = (rival: ChampId, pages = {}) => advise(team(rival, 'plain', 'plain', 'plain', 'plain'), { me: own(), ...pages })!.page[4];
  expect(lane('burster')).toBe('8473');
  expect(lane('poker')).toBe('8444');
  expect(lane('burster', { burster: own({}, { pages: [['8229-9111-9105-8299-8444-8451', 1, OPTIONS]] }) })).toBe('8444');
  // En la jungla no hay línea.
  expect(advise(team('burster', 'burster', 'plain', 'plain', 'plain'), undefined, 'JUNGLE')!.page[4]).toBe('8444');
});

test('the keystone changes only if the draft asks for another one that is used enough', () => {
  const pages = (rate: number) => ({ me: own({}, { pages: [[FLEET, 0.6, OPTIONS], [CONQUEROR, rate, OPTIONS]] }) });
  const tanks = team('plain', 'tank', 'tank2', 'plain', 'plain');
  expect(advise(tanks, pages(0.3))).toMatchObject({ rate: 0.3, tips: [{ rune: '8010', from: '8021' }, {}] });
  expect(advise(tanks, pages(0.2))!.tips[0]).toMatchObject({ rune: '8021', who: [] });
  expect(advise(PLAIN, pages(0.3))!.page[0]).toBe('8021');
});

test('a rune that clearly wins more goes in, even if the draft asks for the usual one', () => {
  const tanks = team('plain', 'tank', 'tank2', 'plain', 'plain');
  const { page, tips } = advise(tanks, { me: own({ 8299: [0.5, -0.3], 8014: [0.2, 0.9] }) })!;
  expect(page[3]).toBe('8014');
  expect(tips[1]).toEqual({ rune: '8014', from: '8299', gain: 1.2, who: [], side: 'enemies' });
  // Con menos de un punto manda el draft, salvo que la que pide gane claramente menos.
  expect(advise(tanks, { me: own({ 8014: [0.2, 0.9] }) })!.page[3]).toBe('8017');
  expect(advise(tanks, { me: own({ 8017: [0.2, -1.2] }) })!.page[3]).toBe('8299');
});

test('where the draft asks for nothing, half a point more is enough to change a rune', () => {
  const swap = (gain: number) => advise(PLAIN, { me: own({ 8014: [0.2, gain] }) })!;
  expect(swap(0.5).page[3]).toBe('8014');
  expect(swap(0.5).tips[1]).toEqual({ rune: '8014', from: '8299', gain: 0.5, who: [], side: 'enemies' });
  expect(swap(0.4).page[3]).toBe('8299');
  // La que pide el draft va antes que esa ventaja pequeña.
  const tanks = team('plain', 'tank', 'tank2', 'plain', 'plain');
  expect(advise(tanks, { me: own({ 8014: [0.2, 0.7] }) })!.page[3]).toBe('8017');
  const usual = { pages: [[CONQUEROR.replace('8299', '8017'), 0.8, { ...OPTIONS, 8014: [0.2, 0.7] }]] as RunePages['pages'] };
  expect(advise(tanks, { me: own({}, usual) })!.page[3]).toBe('8017');
});

test('spells: the most used pair, or another one that clearly wins more', () => {
  const spells = (gain: number) => advise(PLAIN, { me: own({}, { spells: [['4-12', 0.7, -0.4], ['4-14', 0.2, gain]] }) })!.spells;
  expect(spells(0)).toEqual({ pair: ['4', '12'], rate: 0.7 });
  expect(spells(0.1)).toEqual({ pair: ['4', '14'], rate: 0.2, from: ['4', '12'], gain: 0.5 });
  expect(spells(0.8)).toEqual({ pair: ['4', '14'], rate: 0.2, from: ['4', '12'], gain: 1.2 });
});

test('without rune data there is no advice', () => {
  expect(advise(PLAIN, {})).toBeNull();
  expect(runeAdvice('me', 'TOP', { enemies: PLAIN, allies: [] }, { ...meta, runes: undefined }, { me: own() })).toBeNull();
});
