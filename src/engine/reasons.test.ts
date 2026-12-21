import { expect, test } from 'vitest';
import { PAIR_TEXTS, PAIR_UNKNOWN, RULE_WHY, SOME_RIVAL } from '../i18n/es';
import type { ChampId, Meta, Team } from '../shared/types';
import { joinNames } from './explain';
import { gapText, whyOf } from './reasons';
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
  const seen = new Set<unknown>(Object.values(PAIR_TEXTS));
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).toBe(PAIR_UNKNOWN);
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).toBeUndefined();
});

test('the gap names what the best had, and a 0 says how it gets there', () => {
  const front = { kind: 'rule', points: 0.5, hit: { rule: 'frontline', points: 0.5 } } as Factor;
  const text = gapText(result(cand('2', -1), cand('1', 1.5, [front]), 0), meta, joinNames)!;
  expect(text).toContain('Malphite encajaba 2,5 puntos de winrate mejor en este draft: da primera línea.');
  expect(text).toContain('queda en 0');
  expect(gapText(result(cand('1', 1.5), cand('1', 1.5), 5), meta, joinNames)).toBeNull();
  expect(gapText(result(cand('2', 1), cand('1', 1.5), 4), meta, joinNames)).not.toContain('queda en 0');
});

test('every rule explains itself', () => {
  for (const why of Object.values(RULE_WHY)) for (const good of [true, false]) expect(why(good, 'AD')).toMatch(/\.$/);
});
