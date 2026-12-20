import { expect, test } from 'vitest';
import { ROLES, type Meta } from '../shared/types';
import { playsRole } from './roles';

const meta = (pick: Partial<Meta['pick']>): Meta => ({
  generated: '', patch: '', ddragon: '', off_role: -3, jungle: {}, games: 10_000, champions: {}, ban: {},
  pick: { ...Object.fromEntries(ROLES.map((r) => [r, {}])), ...pick } as Meta['pick'],
  games_in_role: Object.fromEntries(ROLES.map((r) => [r, {}])) as Meta['games_in_role'],
});

test('a role counts from 10 % of the champion games', () => {
  const m = meta({ TOP: { '1': 0.01, '2': 0.009 }, MIDDLE: { '1': 0.09, '2': 0.091 } });
  expect(playsRole(m, '1', 'TOP')).toBe(true);
  expect(playsRole(m, '2', 'TOP')).toBe(false);
  expect(playsRole(m, '2', 'MIDDLE')).toBe(true);
});

test('a secondary role needs at least 1 % pick rate', () => {
  const m = meta({ TOP: { '1': 0.01, '2': 0.009 }, MIDDLE: { '1': 0.02, '2': 0.02 } });
  expect(playsRole(m, '1', 'TOP')).toBe(true);
  expect(playsRole(m, '2', 'TOP')).toBe(false);
});

test('the main role always counts, however rare the champion is', () => {
  const m = meta({ BOTTOM: { '1': 0.002 }, TOP: { '1': 0.001 } });
  expect(playsRole(m, '1', 'BOTTOM')).toBe(true);
  expect(playsRole(m, '1', 'TOP')).toBe(false);
});

test('a champion without games plays no role', () => {
  expect(playsRole(meta({}), '1', 'TOP')).toBe(false);
});
