import { expect, test } from 'vitest';
import type { AiModel, Meta, Role } from '../shared/types';
import { aiFor, type AiHit } from './ai';
import type { MetConditions } from './conditions';
import { explain, pickLimits } from './explain';
import type { Factor } from './score';

// Dos componentes por tramo: aliados, rivales y línea.
const ai: AiModel = {
  games: 1000, signs: [1, -1],
  pairs: { '1|TOP': [1, 2, 1, 0, 2, 1], '2|JUNGLE': [3, 1, 0, 2, 0, 0], '3|TOP': [0, 0, 0, 0, 1, 3], '3|BOTTOM': [0, 1, 0, 0, 0, 0] },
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

test('lists the pairs that push the same way as the total, from most to least', () => {
  expect(only('TOP', '1', [['JUNGLE', '2']], [['TOP', '3']]).hits).toEqual([
    { champ: '3', role: 'TOP', relation: 'lane', points: 5 },
    { champ: '2', role: 'JUNGLE', relation: 'ally', points: 1 },
  ]);
  // Su aliado Zed resta 2 y su rival de línea suma 5.
  expect(only('TOP', '1', [['BOTTOM', '3']], [['TOP', '3']])).toMatchObject({ points: 3, hits: [{ champ: '3', relation: 'lane' }] });
});

test('a champion the model does not know in that role has no points', () => {
  expect(only('MIDDLE', '1', [['JUNGLE', '2']], [])).toEqual({ points: 0, hits: [] });
  expect(only('TOP', '1', [['MIDDLE', '2']], [])).toEqual({ points: 0, hits: [] });
});

test('no opinion without a draft, and nothing at all without a model', () => {
  expect(only('TOP', '1', [], [])).toEqual({ points: 0, hits: [] });
  expect(aiFor('TOP', [['JUNGLE', '2']], [], { champions } as unknown as Meta)).toBeNull();
});

test('the AI line names one or two pairs and tells why, without contradicting another reason', () => {
  const pair = (champ: string, relation: AiHit['relation'], points: number): AiHit => ({ champ, role: relation === 'ally' ? 'JUNGLE' : 'MIDDLE', relation, points });
  const lane = { kind: 'lane', points: -1, raw: -1, champ: '3', role: 'TOP' };
  const line = (ai: AiHit[], others: object[] = []) => {
    const candidate = { champ: '1', value: 0, se: 0, grade: 3, factors: [...others, { kind: 'ai', points: 1, ai }] as Factor[], lowSample: false };
    const found = explain({ candidate, meta, met: {} as MetConditions, role: 'TOP' }, pickLimits(3)).pros.find((l) => l.key === 'ai-good')!;
    return { text: found.parts.join(''), why: found.why };
  };
  const both = line([pair('2', 'ally', 1), pair('3', 'enemy', 0.6)]);
  expect(both.text).toBe('Rinde más junto a Malphite y contra Zed');
  expect(both.why).toMatch(/Malphite.+Los puntos los midió la IA en 1000 partidas/);
  expect(line([pair('2', 'ally', 1), pair('3', 'enemy', 0.4)]).text).toBe('Rinde más junto a Malphite'); // la segunda pesa poco
  expect(line([pair('3', 'enemy', 1), pair('2', 'ally', 0.6)], [lane]).text).toBe('Rinde más junto a Malphite');
  expect(line([pair('3', 'enemy', 1)], [lane]).text).toBe('El conjunto de los diez campeones le favorece');
  expect(line([pair('3', 'enemy', 1)], [{ ...lane, points: 1, raw: 1 }]).text).toBe('Rinde más contra Zed'); // ya sale, pero también a favor
});
