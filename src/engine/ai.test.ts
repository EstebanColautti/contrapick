import { expect, test } from 'vitest';
import type { AiModel, Meta, Role } from '../shared/types';
import { aiFor } from './ai';

// Dos componentes por tramo: aliados, rivales y línea.
const ai: AiModel = {
  games: 1000, signs: [1, -1],
  pairs: { '1|TOP': [1, 2, 1, 0, 2, 1], '2|JUNGLE': [3, 1, 0, 2, 0, 0], '3|TOP': [0, 0, 0, 0, 1, 3], '3|BOTTOM': [0, 1, 0, 0, 0, 0] },
};
const champions = { 1: { id: 'Annie', name: 'Annie' }, 2: { id: 'Malphite', name: 'Malphite' }, 3: { id: 'Zed', name: 'Zed' } };
const meta = { champions, ai } as unknown as Meta;
const only = (role: Role, champ: string, allies: [Role, string][], enemies: [Role, string][]) => aiFor(role, allies, enemies, meta)!(champ);
const sum = (...args: Parameters<typeof only>) => only(...args).reduce((t, h) => t + h.points, 0);

test('adds the points of each pair: allies, rivals and the lane rival', () => {
  expect(sum('TOP', '1', [['JUNGLE', '2']], [])).toBeCloseTo(1 * 3 - 2 * 1, 10);
  expect(sum('TOP', '1', [], [['JUNGLE', '2']])).toBeCloseTo(1 * 2 - 0 * 0, 10);
  expect(sum('TOP', '1', [], [['TOP', '3']])).toBeCloseTo(2 * 3 - 1 * 1, 10);
  expect(sum('TOP', '1', [['JUNGLE', '2']], [['TOP', '3']])).toBeCloseTo(1 + 5, 10);
});

test('what one gains in a matchup the other loses', () => {
  expect(sum('TOP', '3', [], [['TOP', '1']])).toBeCloseTo(-sum('TOP', '1', [], [['TOP', '3']]), 10);
  expect(sum('JUNGLE', '2', [], [['TOP', '1']])).toBeCloseTo(-sum('TOP', '1', [], [['JUNGLE', '2']]), 10);
});

test('tells what each pair adds or subtracts', () => {
  expect(only('TOP', '1', [['JUNGLE', '2'], ['BOTTOM', '3']], [['TOP', '3']])).toEqual([
    { kind: 'syn', role: 'JUNGLE', champ: '2', points: 1 },
    { kind: 'syn', role: 'BOTTOM', champ: '3', points: -2 },
    { kind: 'lane', role: 'TOP', champ: '3', points: 5 },
  ]);
});

test('a champion the model does not know in that role has no points', () => {
  expect(only('MIDDLE', '1', [['JUNGLE', '2']], [])).toEqual([]);
  expect(only('TOP', '1', [['MIDDLE', '2']], [])).toEqual([]);
});

test('no opinion without a draft, and nothing at all without a model', () => {
  expect(only('TOP', '1', [], [])).toEqual([]);
  expect(aiFor('TOP', [['JUNGLE', '2']], [], { champions } as unknown as Meta)).toBeNull();
});
