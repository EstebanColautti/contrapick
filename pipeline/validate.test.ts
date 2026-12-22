import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import { ROLES, type ChampId, type ChampInfo, type Meta, type Role, type RoleData } from '../src/shared/types';
import type { ParsedMatch } from './parse';
import { FEATURES, features, logistic } from './validate';

// Ids sin atributos: las reglas no distinguen a un campeón de otro.
const champions: Record<ChampId, ChampInfo> = Object.fromEntries(
  Array.from({ length: 50 }, (_, i) => [String(i), { id: `Test${i}`, name: `T${i}` }]),
);
const team = (first: number) => Object.fromEntries(ROLES.map((r, i) => [r, String(first + i)])) as Record<Role, ChampId>;
const match: ParsedMatch = { date: '2026-12-18', patch: '16.24', blue: team(1), red: team(6), blueWin: true, minutes: 30, bans: [] };
const meta = { champions, off_role: 0 } as unknown as Meta;
const emptyRoles = () =>
  Object.fromEntries(ROLES.map((r) => [r, { role: r, base: {}, lane: {}, vs: {}, syn: {} }])) as unknown as Record<Role, RoleData>;
const value = (m: ParsedMatch, roles: Record<Role, RoleData>, f: (typeof FEATURES)[number]) =>
  features(m, roles, meta)[FEATURES.indexOf(f)];

describe('features', () => {
  it('counts each pair once although both sides carry it', () => {
    const roles = emptyRoles();
    roles.TOP.base = { '1': 2, '6': -1 };
    roles.TOP.lane = { '1': { '6': 3 }, '6': { '1': -3 } };
    roles.TOP.syn = { '1': { JUNGLE: { '2': 4 } } };
    roles.JUNGLE.syn = { '2': { TOP: { '1': 4 } } };
    roles.TOP.vs = { '1': { '6': 100, '7': 2 } }; // 6 es su rival de línea: no cuenta en vs
    expect(value(match, roles, 'base')).toBe(3);
    expect(value(match, roles, 'lane')).toBe(3);
    expect(value(match, roles, 'syn')).toBe(4);
    expect(value(match, roles, 'vs')).toBe(1);
  });

  it('counts the lead like the lane, once per side, and zero without data', () => {
    const roles = emptyRoles();
    expect(value(match, roles, 'lead')).toBe(0);
    roles.TOP.lead = { '1': { '6': 6 }, '6': { '1': -6 } };
    expect(value(match, roles, 'lead')).toBe(6);
  });

  it('swapping sides flips every sign', () => {
    const named = {
      off_role: 0,
      champions: { ...champions, '6': { id: 'Ashe', name: '' }, '7': { id: 'Zed', name: '' }, '8': { id: 'Lux', name: '' } },
    } as unknown as Meta;
    const roles = emptyRoles();
    roles.TOP.base = { '1': 2 };
    const a = features(match, roles, named);
    const b = features({ ...match, blue: match.red, red: match.blue }, roles, named);
    expect(a.some((v, i) => i > 3 && v !== 0)).toBe(true);
    for (const [i, v] of a.entries()) expect(v + b[i]!).toBeCloseTo(0, 10);
  });
});

describe('logistic', () => {
  it('recovers known coefficients', () => {
    const rng = mulberry32(3);
    const x = Array.from({ length: 20_000 }, () => [1, rng() * 2 - 1, rng() * 2 - 1]);
    const y = x.map(([, a, b]) => rng() < 1 / (1 + Math.exp(-(0.2 + 1.5 * a! - 0.5 * b!))));
    const { coef, se } = logistic(x, y);
    for (const [i, real] of [0.2, 1.5, -0.5].entries()) {
      expect(Math.abs(coef[i]! - real)).toBeLessThan(4 * se[i]!);
      expect(se[i]).toBeLessThan(0.05);
    }
  });

  it('a feature that never varies gets 0 and breaks nothing', () => {
    const { coef } = logistic([[1, 0], [1, 0], [1, 0]], [true, false, true]);
    expect(coef[0]).toBeCloseTo(Math.log(2), 4);
    expect(coef[1]).toBe(0);
  });
});
