import { expect, test } from 'vitest';
import type { AiModel, Meta, Role } from '../shared/types';
import { aiFor } from './ai';
import type { MetConditions } from './conditions';
import { explain, pickLimits } from './explain';
import type { Factor } from './score';

// Annie: ap 1, engage 2. Malphite: ap 1, engage 3. Zed: ap 0, engage 0.
const ai: AiModel = {
  games: 1000, traits: ['ap', 'engage', 'play1'], mean: [0.5, 1], std: [0.5, 2],
  levels: { 1: [1, 2], 2: [1, 3], 3: [0, 0] },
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
  expect(only('TOP', '1', [['JUNGLE', '2']], []).hits).toEqual(
    [{ trait: 'ap', high: true, champ: '2', ally: true, otherTrait: 'engage', otherHigh: true }]);
  expect(only('TOP', '3', [], [['JUNGLE', '2']])).toMatchObject({ points: -1, hits: [{ trait: 'ap', high: false, ally: false }] });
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
