import { describe, expect, test } from 'vitest';
import champions from '../../pipeline/fixtures/champions.json';
import { CONDITIONS, isAbsence } from '../engine/conditions';
import type { Guide } from '../engine/explain';
import raw from './guides.json';

const guides = raw as Record<string, Guide>;
const ids = champions.map((c) => c.id);
const MAX_LENGTH = 110;

const placeholders = (text: string): string[] => text.match(/\{[^{}]*\}/g) ?? [];
const ABILITIES = ['{P}', '{Q}', '{W}', '{E}', '{R}'];

function checkText(raw: string, allowed: string[]) {
  // {n:singular|plural} solo tiene sentido junto a {who}; se mide con la forma plural.
  if (raw.includes('{n:')) expect(raw, raw).toContain('{who}');
  const text = raw.replace(/\{n:[^|}]*\|([^}]*)\}/g, '$1');
  expect(text.trim(), text).toBe(text);
  expect(text.length, text).toBeGreaterThan(0);
  expect(text.length, text).toBeLessThanOrEqual(MAX_LENGTH);
  expect(placeholders(text).filter((p) => !allowed.includes(p)), text).toEqual([]);
  expect(text.replace(/\{[^{}]*\}/g, ''), text).not.toMatch(/[{}]/); // llave suelta
}

test('all champions have a guide', () => {
  expect(ids.filter((id) => !(id in guides))).toEqual([]);
});

describe.each(Object.entries(guides))('%s', (id, guide) => {
  test('is a known champion with the expected fields', () => {
    expect(ids).toContain(id);
    expect(Object.keys(guide).sort()).toEqual(['bad', 'good', 'plan']);
  });

  test('plan', () => checkText(guide.plan, ABILITIES));

  test.each(['good', 'bad'] as const)('%s tips', (list) => {
    const tips = guide[list];
    expect(tips.length).toBeGreaterThanOrEqual(3);
    expect(tips.length).toBeLessThanOrEqual(7); // hasta dos de línea: contra cuerpo a cuerpo y contra rango
    expect(new Set(tips.map((t) => t.when)).size, 'condición repetida').toBe(tips.length);
    for (const tip of tips) {
      expect(Object.keys(tip).sort()).toEqual(['text', 'when']);
      expect(CONDITIONS).toContain(tip.when);
      checkText(tip.text, isAbsence(tip.when) ? ABILITIES : [...ABILITIES, '{who}']);
    }
  });
});
