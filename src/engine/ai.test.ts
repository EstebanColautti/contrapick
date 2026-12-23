import { expect, test } from 'vitest';
import type { AiModel, Meta, Role } from '../shared/types';
import { aiFor } from './ai';
import type { MetConditions } from './conditions';
import { explain, pickLimits } from './explain';
import type { Factor } from './score';

// Dos componentes por tramo: aliados, rivales y línea.
const ai: AiModel = {
  games: 1000, signs: [1, -1],
  pairs: { '1|TOP': [1, 2, 1, 0, 2, 1], '2|JUNGLE': [3, 1, 0, 2, 0, 0], '3|TOP': [0, 0, 0, 0, 1, 3], '3|BOTTOM': [0, 1, 0, 0, 0, 0] },
  traits: ['ap', 'engage'], mean: [0.5, 1], std: [0.5, 2],
  levels: { 1: [1, 2], 2: [1, 3], 3: [0, 0] }, // estandarizados: [1, 0.5], [1, 1], [-1, -0.5]
  ally: [[0, 1], [1, 0]], enemy: [[0, 2], [-2, 0]], lane: [[0, 1], [-1, 0]],
};
const champions = { 1: { id: 'Annie', name: 'Annie' }, 2: { id: 'Malphite', name: 'Malphite' }, 3: { id: 'Zed', name: 'Zed' } };
const meta = { champions, ai } as unknown as Meta;
const only = (role: Role, champ: string, allies: [Role, string][], enemies: [Role, string][]) => aiFor(role, allies, enemies, meta)!(champ);

test('adds the points of each pair: allies, rivals and the lane rival', () => {
  expect(only('TOP', '1', [['JUNGLE', '2']], []).points).toBeCloseTo(1 * 3 - 2 * 1, 10);
  expect(only('TOP', '1', [], [['JUNGLE', '2']]).points).toBeCloseTo(1 * 2 - 0 * 0, 10);
  expect(only('TOP', '1', [], [['TOP', '3']]).points).toBeCloseTo(2 * 3 - 1 * 1, 10);
  expect(only('TOP', '1', [['JUNGLE', '2']], [['TOP', '3']]).points).toBeCloseTo(1 + 5, 10);
});

test('what one gains in a matchup the other loses', () => {
  expect(only('TOP', '3', [], [['TOP', '1']]).points).toBeCloseTo(-only('TOP', '1', [], [['TOP', '3']]).points, 10);
  expect(only('JUNGLE', '2', [], [['TOP', '1']]).points).toBeCloseTo(-only('TOP', '1', [], [['JUNGLE', '2']]).points, 10);
});

test('names who weighs most, with the traits that tell it, and only those who push the same way as the total', () => {
  expect(only('TOP', '1', [['JUNGLE', '2']], [['TOP', '3']]).hits).toEqual([
    { trait: 'engage', high: true, champ: '3', ally: false, otherTrait: 'ap', otherHigh: false },
    { trait: 'ap', high: true, champ: '2', ally: true, otherTrait: 'engage', otherHigh: true },
  ]);
  // Su aliado Zed resta 2 y su rival de línea suma 5.
  expect(only('TOP', '1', [['BOTTOM', '3']], [['TOP', '3']])).toMatchObject({ points: 3, hits: [{ champ: '3', ally: false }] });
});

test('a champion the model does not know in that role has no points', () => {
  expect(only('MIDDLE', '1', [['JUNGLE', '2']], [])).toEqual({ points: 0, hits: [] });
  expect(only('TOP', '1', [['MIDDLE', '2']], [])).toEqual({ points: 0, hits: [] });
});

test('no opinion without a draft, and nothing at all without a model', () => {
  expect(only('TOP', '1', [], [])).toEqual({ points: 0, hits: [] });
  expect(aiFor('TOP', [['JUNGLE', '2']], [], { champions } as unknown as Meta)).toBeNull();
});

test('the explanation does not name in the AI line someone another reason already names', () => {
  const pair = (champ: string) => ({ trait: 'ap', high: true, champ, ally: false, otherTrait: 'poke', otherHigh: true }) as const;
  const factors = [
    { kind: 'lane', points: -1, raw: -1, champ: '3', role: 'TOP' },
    { kind: 'ai', points: 1, ai: [pair('3'), pair('2')] },
  ] as Factor[];
  const text = (list: Factor[]) => {
    const candidate = { champ: '1', value: 0, se: 0, grade: 3, factors: list, lowSample: false };
    return explain({ candidate, meta, met: {} as MetConditions }, pickLimits(3)).pros.flatMap((l) => l.parts).join('');
  };
  expect(text(factors)).toContain('contra Malphite');
  expect(text([factors[0]!, { ...factors[1]!, ai: [pair('3')] }])).toBe('El conjunto de los diez campeones le favorece');
});
