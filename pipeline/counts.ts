import { JUNGLE_STATS, ROLES, type ChampId } from '../src/shared/types';
import type { ParsedMatch } from './parse';

export type WL = [games: number, wins: number];
export interface Counts {
  games: number;
  patch: string;
  champ: Record<string, WL>; // `${a}|${role}`
  lane: Record<string, WL>; // `${a}|${role}|${b}`, b = rival del mismo rol
  vs: Record<string, WL>; // `${a}|${role}|${b}`, b = enemigo de otro rol
  syn: Record<string, WL>; // `${a}|${role}|${b}|${roleB}`, b = aliado
  ban: Record<ChampId, number>; // partidas en que fue baneado (una vez por partida)
  jungle: Record<ChampId, number[]>; // partidas y la suma de cada JUNGLE_STATS
}

export function emptyCounts(): Counts {
  return { games: 0, patch: '', champ: {}, lane: {}, vs: {}, syn: {}, ban: {}, jungle: {} };
}

export function comparePatch(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function bump(map: Record<string, WL>, key: string, games: number, wins: number): void {
  const e = (map[key] ??= [0, 0]);
  e[0] += games;
  e[1] += wins;
}

function addTo(map: Record<string, number[]>, key: string, values: number[]): void {
  const e = (map[key] ??= values.map(() => 0));
  values.forEach((v, i) => (e[i]! += v));
}

export function addMatch(c: Counts, m: ParsedMatch): void {
  c.games++;
  if (c.patch === '' || comparePatch(m.patch, c.patch) > 0) c.patch = m.patch;

  for (const [team, enemy, won] of [
    [m.blue, m.red, m.blueWin],
    [m.red, m.blue, !m.blueWin],
  ] as const) {
    const w = won ? 1 : 0;
    for (const r of ROLES) {
      const a = team[r];
      bump(c.champ, `${a}|${r}`, 1, w);
      for (const r2 of ROLES) {
        if (r2 === r) {
          bump(c.lane, `${a}|${r}|${enemy[r2]}`, 1, w);
        } else {
          bump(c.vs, `${a}|${r}|${enemy[r2]}`, 1, w);
          bump(c.syn, `${a}|${r}|${team[r2]}|${r2}`, 1, w);
        }
      }
    }
  }

  if (m.jungle) {
    for (const side of ['blue', 'red'] as const) {
      addTo(c.jungle, m[side].JUNGLE, [1, ...JUNGLE_STATS.map((s) => m.jungle![side][s])]);
    }
  }

  for (const b of m.bans) c.ban[b] = (c.ban[b] ?? 0) + 1;
}

export function mergeCounts(list: Counts[]): Counts {
  const out = emptyCounts();
  for (const c of list) {
    out.games += c.games;
    if (c.patch !== '' && (out.patch === '' || comparePatch(c.patch, out.patch) > 0)) out.patch = c.patch;
    for (const k of ['champ', 'lane', 'vs', 'syn'] as const) {
      for (const [key, [g, w]] of Object.entries(c[k])) bump(out[k], key, g, w);
    }
    for (const [id, v] of Object.entries(c.jungle ?? {})) addTo(out.jungle, id, v); // falta en estados viejos
    for (const [id, n] of Object.entries(c.ban)) out.ban[id] = (out.ban[id] ?? 0) + n;
  }
  return out;
}
