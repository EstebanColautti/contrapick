import { expect, test } from 'vitest';
import { ROLES } from './types';

test('ROLES lists the five roles in order', () => {
  expect(ROLES).toEqual(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
});
