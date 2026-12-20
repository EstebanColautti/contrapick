import { describe, expect, it } from 'vitest';
import { MIN_GAMES } from '../src/engine/config';
import { ROLES, type ChampInfo, type Role } from '../src/shared/types';
import { emptyCounts, type Counts } from './counts';
import { BASE_K, buildPublished, estimateK, shrink, smoothedWr } from './stats';

const champs: Record<string, ChampInfo> = {
  '1': { id: 'A', name: 'A' },
  '2': { id: 'B', name: 'B' },
  '3': { id: 'C', name: 'C' },
};
const build = (c: Counts) => buildPublished(c, champs, '16.24.1', '2026-12-19T00:00:00Z');

// 1 = a, 2 = b (rival de línea), 3 = c (aliado). Todos con 1000 partidas en su rol.
function base(): Counts {
  const c = emptyCounts();
  c.games = 5000;
  c.patch = '16.24';
  c.champ['1|MIDDLE'] = [1000, 600];
  c.champ['2|MIDDLE'] = [1000, 400];
  c.champ['3|JUNGLE'] = [1000, 500];
  return c;
}

describe('formulas', () => {
  it('smoothedWr', () => {
    expect(smoothedWr(0, 0)).toBe(0.5);
    expect(smoothedWr(150, 150)).toBe(0.75);
  });

  it('shrink', () => {
    expect(shrink(15, 150) * 10).toBeCloseTo(0.9, 1);
    expect(shrink(1500, 150) * 10).toBeCloseTo(9.1, 1);
  });

  it('estimateK recovers the effect spread', () => {
    const pairs = [];
    for (let i = 0; i < 10; i++) pairs.push({ g: 1_000_000, d: i % 2 ? 0.02 : -0.02 });
    expect(Math.abs(estimateK(pairs) - 625) / 625).toBeLessThan(0.05);
  });

  it('estimateK clamps', () => {
    expect(estimateK([{ g: 100, d: 0 }, { g: 50, d: 0 }])).toBe(20000);
    expect(estimateK([])).toBe(20000);
  });
});

describe('buildPublished', () => {
  it('lane delta is zero when pair matches expectation', () => {
    const c = base();
    // wrA - wrB + 0.5 con los winrates suavizados
    const exp = smoothedWr(1000, 600) - smoothedWr(1000, 400) + 0.5;
    c.lane['1|MIDDLE|2'] = [1000, exp * 1000];
    const { roles, report } = build(c);
    expect(roles.MIDDLE.lane['1']?.['2']).toBeUndefined();
    expect(report.entries.lane).toBe(0);
  });

  it('syn uses additive expectation', () => {
    const c = base();
    const exp = smoothedWr(1000, 600) + smoothedWr(1000, 500) - 0.5;
    c.syn['1|MIDDLE|3|JUNGLE'] = [1000, exp * 1000];
    const { roles, report } = build(c);
    expect(roles.MIDDLE.syn['1']?.JUNGLE?.['3']).toBeUndefined();
    expect(report.entries.syn).toBe(0);
  });

  it('pairs under PAIR_MIN_GAMES and low-sample candidates get no pair entries', () => {
    const c = base();
    c.champ['1|TOP'] = [MIN_GAMES - 1, 150];
    c.lane['1|MIDDLE|2'] = [19, 19];
    c.lane['1|TOP|2'] = [100, 100];
    c.vs['1|TOP|2'] = [100, 100];
    c.syn['1|TOP|3|JUNGLE'] = [100, 100];
    const { roles, report } = build(c);
    expect(roles.MIDDLE.lane['1']).toBeUndefined();
    expect(roles.TOP.lane['1']).toBeUndefined();
    expect(roles.TOP.vs['1']).toBeUndefined();
    expect(roles.TOP.syn['1']).toBeUndefined();
    expect(roles.TOP.base['1']).toBeDefined();
    expect(report.entries).toEqual({ lane: 0, vs: 0, syn: 0 });
  });

  it('unknown champion ids are dropped', () => {
    const c = base();
    c.champ['999|MIDDLE'] = [1000, 900];
    c.lane['1|MIDDLE|999'] = [500, 500];
    c.lane['999|MIDDLE|1'] = [500, 0];
    c.ban['999'] = 10;
    const { meta, roles } = build(c);
    expect(roles.MIDDLE.base['999']).toBeUndefined();
    expect(roles.MIDDLE.lane['999']).toBeUndefined();
    expect(roles.MIDDLE.lane['1']?.['999']).toBeUndefined();
    expect(meta.pick.MIDDLE['999']).toBeUndefined();
    expect(meta.ban['999']).toBeUndefined();
  });

  it('values are rounded to one decimal', () => {
    const c = base();
    c.lane['1|MIDDLE|2'] = [700, 300];
    c.lane['2|MIDDLE|1'] = [650, 350];
    const { roles } = build(c);
    for (const v of Object.values(roles.MIDDLE.base)) expect(Math.round(v * 10) / 10).toBe(v);
    for (const row of Object.values(roles.MIDDLE.lane))
      for (const v of Object.values(row)) expect(Math.round(v * 10) / 10).toBe(v);
  });

  it('computes full lane, vs and syn values by hand', () => {
    const c = base();
    c.lane['1|MIDDLE|2'] = [1000, 700];
    c.vs['1|MIDDLE|2'] = [1000, 700];
    c.syn['1|MIDDLE|3|JUNGLE'] = [1000, 700];
    c.champ['2|TOP'] = [1000, 500]; // b también juega TOP: wrB_all lo suma
    // Una sola entrada por tabla: Σg·d² - 0.25 > 0 y K = 0.25/τ²
    // wrA = (600+75)/1150, wrB_MIDDLE = (400+75)/1150, wrB_all = (900+75)/2150, wrC = (500+75)/1150
    const wrA = 675 / 1150;
    const wrBr = 475 / 1150;
    const wrBall = 975 / 2150;
    const wrC = 575 / 1150;
    // lane
    const dLane = 0.7 - (wrA - wrBr + 0.5);
    const tauLane = Math.max(1e-6, (1000 * dLane * dLane - 0.25) / 1000);
    const kLane = Math.min(20000, Math.max(100, 0.25 / tauLane));
    const lane = Math.round(dLane * (1000 / (1000 + kLane)) * 1000) / 10;
    const dVs = 0.7 - (wrA - wrBall + 0.5);
    const tauVs = Math.max(1e-6, (1000 * dVs * dVs - 0.25) / 1000);
    const kVs = Math.min(20000, Math.max(100, 0.25 / tauVs));
    const vs = Math.round(dVs * (1000 / (1000 + kVs)) * 1000) / 10;
    // syn con c en JUNGLE
    const dSyn = 0.7 - (wrA + wrC - 0.5);
    const tauSyn = Math.max(1e-6, (1000 * dSyn * dSyn - 0.25) / 1000);
    const kSyn = Math.min(20000, Math.max(100, 0.25 / tauSyn));
    const syn = Math.round(dSyn * (1000 / (1000 + kSyn)) * 1000) / 10;

    const { roles, report, meta } = build(c);
    expect(roles.MIDDLE.lane['1']?.['2']).toBe(lane);
    expect(roles.MIDDLE.vs['1']?.['2']).toBe(vs);
    expect(roles.MIDDLE.syn['1']?.JUNGLE?.['3']).toBe(syn);
    expect(roles.MIDDLE.base['1']).toBe(Math.round((wrA - 0.5) * 1000) / 10);
    expect(report.K.lane).toBeCloseTo(kLane, 6);
    expect(report.synByRolePair['MIDDLE|JUNGLE']).toBe(1);
    expect(meta.pick.MIDDLE['1']).toBeCloseTo(0.2, 10);
    expect(meta.games_in_role.MIDDLE['1']).toBe(1000);
    expect(BASE_K).toBe(150);
  });

  it('empty counts produce no NaN and every role', () => {
    const { meta, roles, report } = build(emptyCounts());
    for (const r of ROLES as readonly Role[]) {
      expect(roles[r]).toEqual({ role: r, base: {}, lane: {}, vs: {}, syn: {} });
      expect(meta.pick[r]).toEqual({});
      expect(meta.games_in_role[r]).toEqual({});
    }
    expect(JSON.stringify({ meta, roles, report })).not.toMatch(/null|NaN|Infinity/);
  });
});
