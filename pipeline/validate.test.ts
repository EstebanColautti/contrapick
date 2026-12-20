import { describe, expect, it } from 'vitest';
import { ROLES, type ChampId, type Role, type RoleData } from '../src/shared/types';
import type { ParsedMatch } from './parse';
import { matchScore, validate } from './validate';

// Azul usa los campeones 1..5 y rojo 6..10, en el orden de ROLES.
const team = (first: number) => Object.fromEntries(ROLES.map((r, i) => [r, String(first + i)])) as Record<Role, ChampId>;
const match = (blueWin: boolean, swap = false): ParsedMatch => ({
  patch: '16.24', blue: team(swap ? 6 : 1), red: team(swap ? 1 : 6), blueWin, bans: [],
});
const roleData = (base: number) =>
  Object.fromEntries(
    ROLES.map((r, i) => [r, { role: r, base: { [String(i + 1)]: base }, lane: {}, vs: {}, syn: {} }]),
  ) as unknown as Record<Role, RoleData>;
const repeat = (n: number, f: (i: number) => ParsedMatch) => Array.from({ length: n }, (_, i) => f(i));

describe('matchScore', () => {
  it('is positive when blue has the better base', () => {
    expect(matchScore(match(true), roleData(2))).toBeCloseTo(10, 10);
    expect(matchScore(match(true, true), roleData(2))).toBeCloseTo(-10, 10);
  });

  it('weighs lane, vs and syn, and baseOnly ignores them', () => {
    const roles = roleData(0);
    roles.TOP.lane['1'] = { '6': 3 };
    roles.TOP.vs['1'] = { '6': 100, '7': 2, '8': 4 }; // 6 es su rival de línea: no cuenta en vs
    roles.TOP.syn['1'] = { JUNGLE: { '2': 5 }, MIDDLE: { '2': 100 } };
    roles.JUNGLE.lane['7'] = { '2': 1 };
    expect(matchScore(match(true), roles)).toBeCloseTo(3 + 0.5 * 6 + 0.5 * 5 - 1, 10);
    expect(matchScore(match(true), roles, true)).toBe(0);
  });
});

describe('validate', () => {
  it('accuracy is 1 when the higher score always wins', () => {
    const r = validate(repeat(2500, (i) => match(i % 2 === 0, i % 2 === 1)), roleData(2));
    expect(r.full.n).toBe(2500);
    expect(r.full.accuracy).toBe(1);
    expect(r.full.logLoss).toBeCloseTo(Math.log(1 + Math.exp(-1)), 10);
    expect(r.full.ci95[0]).toBeCloseTo(1 - 0.0196, 10);
    expect(r.full.ci95[1]).toBeCloseTo(1 + 0.0196, 10);
    expect(r.pass).toBe(true);
  });

  it('does not pass when the lower bound is not above 0.5', () => {
    const r = validate(repeat(2500, (i) => match(i % 100 < 51)), roleData(2));
    expect(r.full.accuracy).toBeCloseTo(0.51, 10);
    expect(r.pass).toBe(false);
  });

  it('does not pass when base alone does better', () => {
    const roles = roleData(1);
    for (const [i, r] of ROLES.entries()) roles[r].lane[String(i + 1)] = { [String(i + 6)]: i === 0 ? -20 : 0 };
    const r = validate([...repeat(1500, () => match(false)), ...repeat(1600, () => match(true))], roles);
    expect(r.baseOnly.accuracy).toBeGreaterThan(r.full.accuracy);
    expect(r.pass).toBe(false);
  });

  it('no matches gives finite numbers and does not pass', () => {
    const r = validate([], roleData(2));
    expect(r.full).toEqual({ n: 0, accuracy: 0, ci95: [0, 0], logLoss: 0 });
    expect(r.pass).toBe(false);
  });
});
