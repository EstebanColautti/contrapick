import { expect, test } from 'vitest';
import { EDGE_TEXTS, PAIR_TEXTS, PAIR_UNKNOWN, RULE_WHY, SOME_RIVAL } from '../i18n/es';
import attributes from '../data/attributes.json';
import type { ChampAttrs, ChampId, Meta, Team } from '../shared/types';
import { joinNames } from './explain';
import { GRADE_SLOPE } from './config';
import { gapText, mentions, traitReasons, whyOf } from './reasons';
import type { Candidate, Factor, PickResult } from './score';

const IDS: Record<ChampId, string> = { 1: 'Malphite', 2: 'Jinx', 3: 'Ashe', 4: 'Zed', 5: 'Lux' };
const meta = { champions: Object.fromEntries(Object.entries(IDS).map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
const enemies: Team = { TOP: null, JUNGLE: null, MIDDLE: '4', BOTTOM: '3', UTILITY: null };
const syn = (champ: ChampId, points: number): Factor => ({ kind: 'syn', champ, role: 'BOTTOM', points } as Factor);
const cand = (champ: ChampId, value: number, factors: Factor[] = []) => ({ champ, value, factors }) as unknown as Candidate;
const result = (pick: Candidate, reference: Candidate, grade: number) => ({ pick, reference, grade }) as unknown as PickResult;

test('a good pair is told as a play on a fragile rival, and never twice', () => {
  const seen = new Set<unknown>();
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).toBe(PAIR_TEXTS.setup('Malphite', 'Jinx', 'Ashe'));
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).not.toContain('pelea por el dragón');
});

test('a bad pair suffers from the rival that dives', () => {
  expect(whyOf(syn('2', -0.5), '5', 'MIDDLE', meta, new Set(), enemies)).toContain('Zed');
  expect(whyOf(syn('2', -0.5), '5', 'MIDDLE', meta, new Set())).toContain(SOME_RIVAL);
});

test('a pair that no trait explains says so only once', () => {
  const seen = new Set<unknown>();
  expect(whyOf(syn('2', -0.5), '1', 'TOP', meta, seen, enemies)).toBe(PAIR_UNKNOWN);
  expect(whyOf(syn('2', -0.5), '1', 'TOP', meta, seen, enemies)).toBeUndefined();
});

test('a pair whose scene was already told adds nothing, instead of claiming that no trait explains it', () => {
  const seen = new Set<unknown>(Object.values(PAIR_TEXTS));
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).toBeUndefined();
});

test('pairs without an engage, a shield or a wall are explained by what each one brings', () => {
  const told = (a: string, b: string, points: number) => {
    const two = { champions: { 1: { id: a, name: a }, 2: { id: b, name: b } } } as unknown as Meta;
    return whyOf(syn('2', points), '1', 'MIDDLE', two, new Set());
  };
  const t = PAIR_TEXTS;
  expect(told('TwistedFate', 'Jhin', 0.5)).toBe(t.catch('TwistedFate', 'Jhin', SOME_RIVAL));
  expect(told('Kaisa', 'Rengar', 0.5)).toBe(t.pincer('Rengar', 'Kaisa', SOME_RIVAL));
  expect(told('Fiora', 'Hecarim', 0.5)).toBe(t.side('Fiora', 'Hecarim', SOME_RIVAL));
  expect(told('Galio', 'Thresh', -0.5)).toBe(t.crowd('Galio', 'Thresh', SOME_RIVAL));
});

test('few pairs are left without an explanation', () => {
  const ids = Object.keys(attributes as Record<string, ChampAttrs>);
  const all = { champions: Object.fromEntries(ids.map((id) => [id, { id, name: id }])) } as unknown as Meta;
  let unknown = 0;
  for (const a of ids) for (const b of ids) if (a !== b && whyOf(syn(b, 0.5), a, 'MIDDLE', all, new Set()) === PAIR_UNKNOWN) unknown++;
  expect(unknown / (ids.length * (ids.length - 1))).toBeLessThan(0.1);
});

test('traits complete the reasons without repeating a champion or going against the data', () => {
  const draftOf = (factors: Factor[], said = '', opposite = '') => traitReasons({
    champ: '1', role: 'TOP', good: true, factors, meta, seen: new Set(), said, opposite,
    enemies: { TOP: null, JUNGLE: null, MIDDLE: '4', BOTTOM: '3', UTILITY: null },
    allies: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: '2', UTILITY: null },
  }).map((r) => r.text);
  expect(draftOf([])).toHaveLength(3); // Zed, Ashe y la escena con Jinx
  expect(draftOf([], 'habla de Zed')).toHaveLength(2);
  expect(draftOf([{ kind: 'vs', champ: '3', role: 'BOTTOM', points: -0.1 } as Factor]).join()).not.toContain('Ashe');
  expect(draftOf([]).at(-1)).toBe('Se complementa con Jinx');
  expect(draftOf([], '', 'critica a Jinx')).not.toContain('Se complementa con Jinx');
});

test('nobody is told to walk or to lack healing when its kit says otherwise', () => {
  const told = (id: string, rival: string) => {
    const two = { champions: { 1: { id, name: id }, 2: { id: rival, name: rival } } } as unknown as Meta;
    const all = new Set<unknown>(Object.values(EDGE_TEXTS).filter((t) => t !== EDGE_TEXTS.kite && t !== EDGE_TEXTS.wear));
    const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
    return traitReasons({
      champ: '1', role: 'MIDDLE', good: true, factors: [], meta: two, seen: all, said: '', opposite: '',
      enemies: { ...none, TOP: '2' }, allies: none,
    }).map((r) => r.text);
  };
  expect(told('Jinx', 'Nasus')).toEqual([EDGE_TEXTS.kite('Jinx', 'Nasus').slice(0, -1)]);
  for (const id of ['Ornn', 'Maokai', 'Poppy', 'Braum', 'Blitzcrank']) expect(told('Jinx', id)).toEqual([]);
  expect(told('Seraphine', 'Veigar')).toEqual([EDGE_TEXTS.wear('Seraphine', 'Veigar').slice(0, -1)]);
  expect(told('Seraphine', 'Garen')).toEqual([]);
});

test('a pair that also helps each other is never told as a clash', () => {
  const clash = (ally: string) => {
    const two = { champions: { 1: { id: 'Ahri', name: 'Ahri' }, 2: { id: ally, name: ally } } } as unknown as Meta;
    const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
    return traitReasons({
      champ: '1', role: 'MIDDLE', good: false, factors: [], meta: two, seen: new Set(), said: '', opposite: '',
      enemies: none, allies: { ...none, JUNGLE: '2' },
    }).map((r) => r.text);
  };
  expect(clash('Karthus')).toEqual(['Puede chocar con Karthus']);
  expect(clash('Jinx')).toEqual([]); // sin nadie que aguante, pero Ahri le deja al blanco quieto
});

test('a name counts only as a whole word', () => {
  expect(mentions('Rinde más contra Viktor y Viego', 'Vi')).toBe(false);
  expect(mentions('Rinde más contra Viktor y Vi', 'Vi')).toBe(true);
  expect(mentions('Vi, Zed y Lux', 'Vi')).toBe(true);
});

test('the gap names what the best had, and a 0 says how it gets there', () => {
  const front = { kind: 'rule', points: 0.5, hit: { rule: 'frontline', points: 0.5 } } as Factor;
  const text = gapText(result(cand('2', -1), cand('1', 1.5, [front]), 0), meta, joinNames)!;
  expect(text).toContain('Malphite encajaba 2,5 puntos de winrate mejor en este draft: da primera línea.');
  expect(text).toContain('queda en 0');
  expect(text).toContain(`Cada ${(1 / GRADE_SLOPE).toLocaleString('es', { maximumFractionDigits: 1 })} puntos`);
  expect(gapText(result(cand('1', 1.5), cand('1', 1.5), 5), meta, joinNames)).toBeNull();
  expect(gapText(result(cand('2', 1), cand('1', 1.5), 4), meta, joinNames)).not.toContain('queda en 0');
});

test('the gap says first that the pick is out of its role, and names what the pick subtracts', () => {
  const base = { kind: 'base', points: -2, raw: -2 } as Factor;
  const skew = { kind: 'rule', points: -3, hit: { rule: 'dmgBalance', points: -3, dmg: 'AD' } } as Factor;
  const own = { kind: 'rule', points: -0.4, hit: { rule: 'peel', points: -0.4, ref: '2' } } as Factor;
  const text = gapText(result(cand('2', -5, [skew, base, own]), cand('1', 1, [{ ...base, points: 0 }]), 1), meta, joinNames);
  expect(text).toContain('sí juega este rol, no carga tanto el daño en AD y necesita menos protección.');
  // Dos campeones fuera de rol: ninguno lo juega.
  const both = gapText(result(cand('2', -5, [{ ...base, points: -4 }]), cand('1', -2, [base]), 0), meta, joinNames);
  expect(both).toContain(': le cuesta menos jugar fuera de su rol.');
  expect(gapText(result(cand('2', 2.2), cand('1', 2.3), 4), meta, joinNames)).toContain('0,1 puntos');
  // Lo aprendido por la IA nombra las parejas: las del mejor, o las que le restan al pick.
  const ai = (points: number): Factor => ({ kind: 'ai', points, ai: [{ champ: '4', role: 'JUNGLE', relation: 'ally', points }] });
  const gap = (mine: number, theirs: number) => gapText(result(cand('2', 0, [ai(mine)]), cand('1', 1, [ai(theirs)]), 3), meta, joinNames);
  expect(gap(0.1, 1)).toContain(`rinde más junto a ${meta.champions['4']!.name}`);
  const two: Factor = { kind: 'ai', points: 2, ai: [{ champ: '4', role: 'JUNGLE', relation: 'ally', points: 1 }, { champ: '5', role: 'MIDDLE', relation: 'enemy', points: 1 }] };
  expect(gapText(result(cand('2', 0), cand('1', 3, [two, syn('3', 1)]), 3), meta, joinNames)).toContain('rinde más junto a Zed y contra Lux, y combina mejor con Ashe');
  expect(gap(-1, -0.1)).toContain(`sufre menos junto a ${meta.champions['4']!.name}`);
});

test('every rule explains itself', () => {
  for (const why of Object.values(RULE_WHY)) for (const good of [true, false]) expect(why(good, 'AD')).toMatch(/\.$/);
});
