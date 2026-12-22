import { JUNGLE_STATS, ROLES, type ChampId, type ItemCat } from '../src/shared/types';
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
  perf: Record<string, number[]>; // `${a}|${role}`: partidas, victorias y la suma de cada PERF_STATS
  item: Record<string, WL>; // `${a}|${role}|${item}`
  answer: Record<string, WL>; // `${a}|${role}|${item}|${b}`: ítem de ITEM_CATS, b = cualquier enemigo
  phase: Record<string, WL>; // `${a}|${role}|${fase}`, fase según la duración (phaseOf)
  rune: Record<string, WL>; // `${a}|${role}|${runa clave}|${árbol secundario}`
  spell: Record<string, WL>; // `${a}|${role}|${hechizo}|${hechizo}`, de menor a mayor id
  lead?: Record<string, number[]>; // `${a}|${role}|${b}`, b = rival del mismo rol: partidas, suma y suma de cuadrados de la ventaja
}

export function emptyCounts(): Counts {
  return { games: 0, patch: '', champ: {}, lane: {}, vs: {}, syn: {}, ban: {}, jungle: {}, perf: {}, item: {}, answer: {}, phase: {}, rune: {}, spell: {} };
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

// Duración en minutos que separa las fases: early < 25 ≤ mid < 32 ≤ late. Cerca de los tercios de solo/duo.
const PHASE_CUTS = [25, 32] as const;
export const phaseOf = (minutes: number): 0 | 1 | 2 => (minutes < PHASE_CUTS[0] ? 0 : minutes < PHASE_CUTS[1] ? 1 : 2);

export function addMatch(c: Counts, m: Omit<ParsedMatch, 'date'>, cats: Record<string, ItemCat[]> = {}): void {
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
      bump(c.phase, `${a}|${r}|${phaseOf(m.minutes)}`, 1, w);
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

  if (m.players) {
    for (const [side, team, enemy, won] of [
      ['blue', m.blue, m.red, m.blueWin],
      ['red', m.red, m.blue, !m.blueWin],
    ] as const) {
      const w = won ? 1 : 0;
      for (const r of ROLES) {
        const a = team[r];
        const { items, perf } = m.players[side][r];
        addTo(c.perf, `${a}|${r}`, [1, w, ...perf]);
        for (const item of items) {
          bump(c.item, `${a}|${r}|${item}`, 1, w);
          if (cats[item]) for (const r2 of ROLES) bump(c.answer, `${a}|${r}|${item}|${enemy[r2]}`, 1, w);
        }
      }
    }
  }

  if (m.setup) {
    for (const side of ['blue', 'red'] as const) {
      const w = m.blueWin === (side === 'blue') ? 1 : 0;
      for (const r of ROLES) {
        const { runes, spells } = m.setup[side][r];
        bump(c.rune, `${m[side][r]}|${r}|${runes}`, 1, w);
        bump(c.spell, `${m[side][r]}|${r}|${spells}`, 1, w);
      }
    }
  }

  if (m.lead) {
    c.lead ??= {};
    for (const r of ROLES) {
      const d = m.lead[r];
      addTo(c.lead, `${m.blue[r]}|${r}|${m.red[r]}`, [1, d, d * d]);
      addTo(c.lead, `${m.red[r]}|${r}|${m.blue[r]}`, [1, -d, d * d]);
    }
  }

  for (const b of m.bans) c.ban[b] = (c.ban[b] ?? 0) + 1;
}

export function mergeCounts(list: Counts[]): Counts {
  const out = emptyCounts();
  for (const c of list) {
    out.games += c.games;
    if (c.patch !== '' && (out.patch === '' || comparePatch(c.patch, out.patch) > 0)) out.patch = c.patch;
    for (const k of ['champ', 'lane', 'vs', 'syn', 'item', 'answer', 'phase', 'rune', 'spell'] as const) {
      for (const [key, [g, w]] of Object.entries(c[k] ?? {})) bump(out[k], key, g, w); // de item en adelante faltan en estados viejos
    }
    for (const [id, v] of Object.entries(c.jungle ?? {})) addTo(out.jungle, id, v); // falta en estados viejos
    for (const [key, v] of Object.entries(c.perf ?? {})) addTo(out.perf, key, v);
    for (const [key, v] of Object.entries(c.lead ?? {})) addTo((out.lead ??= {}), key, v); // falta en estados viejos
    for (const [id, n] of Object.entries(c.ban)) out.ban[id] = (out.ban[id] ?? 0) + n;
  }
  return out;
}
