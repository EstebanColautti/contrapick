import { expect, test } from 'vitest';
import type { AiModel, Meta, Role } from '../shared/types';
import { aiFor } from './ai';

// Annie: ap 1, engage 2. Malphite: ap 1, engage 3. Zed: ap 0, engage 0.
const ai: AiModel = {
  games: 1000, traits: ['ap', 'engage', 'play1'], mean: [0.5, 1], std: [0.5, 2],
  play: { '1|TOP': [2], '3|TOP': [-1] },
  ally: [[0, 1, 0], [1, 0, 0], [0, 0, 0]],
  enemy: [[0, 2, 0], [-2, 0, 0], [0, 0, 0]],
  lane: [[0, 0, 3], [0, 0, 0], [-3, 0, 0]],
};
const champions = { 1: { id: 'Annie', name: 'Annie' }, 2: { id: 'Malphite', name: 'Malphite' }, 3: { id: 'Zed', name: 'Zed' } };
const meta = { champions, ai } as unknown as Meta;
// Rasgos estandarizados: Annie [1, 0.5], Malphite [1, 1], Zed [-1, -0.5].
const only = (role: Role, champ: string, allies: [Role, string][], enemies: [Role, string][]) => aiFor(role, allies, enemies, meta)!(champ);

test('adds the trait pairs with allies, rivals and the lane rival, each with its table', () => {
  expect(only('TOP', '1', [['JUNGLE', '2']], []).points).toBeCloseTo(1 * 1 + 0.5 * 1, 10);
  expect(only('TOP', '1', [], [['JUNGLE', '2']]).points).toBeCloseTo(2 * 1 * 1 - 2 * 0.5 * 1, 10);
  expect(only('TOP', '1', [], [['TOP', '3']]).points).toBeCloseTo(3 * 1 * -1 - 3 * 2 * -1, 10); // con `play`
  expect(only('TOP', '1', [['JUNGLE', '2']], [['TOP', '3']]).points).toBeCloseTo(1.5 + 3, 10);
});

test('names the pair that pushes hardest the same way as the total', () => {
  expect(only('TOP', '1', [['JUNGLE', '2']], []).hit).toEqual(
    { trait: 'ap', high: true, champ: '2', ally: true, otherTrait: 'engage', otherHigh: true });
  expect(only('TOP', '3', [], [['JUNGLE', '2']])).toMatchObject({ points: -1, hit: { trait: 'ap', high: false, ally: false } });
});

test('no opinion without a draft, and nothing at all without a model', () => {
  expect(only('TOP', '1', [], [])).toEqual({ points: 0, hit: undefined });
  expect(aiFor('TOP', [['JUNGLE', '2']], [], { champions } as unknown as Meta)).toBeNull();
});
