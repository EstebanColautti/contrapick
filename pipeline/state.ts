import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ROLES } from '../src/shared/types';
import { mergeCounts, type Counts } from './counts';
import type { ParsedMatch } from './parse';

export interface DayState {
  counts: Counts;
  seen: string[]; // ids de partida contados ese día
  drafts?: string[]; // ver encodeDraft; falta en estados viejos
}
export interface State {
  version: 1;
  days: Record<string, DayState>; // clave YYYY-MM-DD (UTC)
}

export const WINDOW_DAYS = 14; // lo que entra en la nota publicada: el meta actual
// Conteos y drafts anónimos se guardan 60 días para entrenar y validar (aprobado por el usuario el 2026-12-21).
// Los ids de partida solo sirven para no contar dos veces una partida: 14 días.
export const KEEP_DAYS = 60;
const DAY_MS = 86_400_000;

/** Draft para entrenar modelos, sin nada que identifique la partida: azules y rojos en orden de ROLES, y 1 si ganó el azul. */
// 10 campeones (azul y rojo por rol), 1 si ganó azul y, si la partida la trae, la ventaja de línea por rol (lead).
export function encodeDraft({ blue, red, blueWin, lead }: Pick<ParsedMatch, 'blue' | 'red' | 'blueWin' | 'lead'>): string {
  const fields = [...ROLES.map((r) => blue[r]), ...ROLES.map((r) => red[r]), blueWin ? 1 : 0];
  return [...fields, ...(lead ? ROLES.map((r) => Math.round(lead[r])) : [])].join(',');
}

export type DraftRow = Pick<ParsedMatch, 'blue' | 'red' | 'blueWin' | 'lead'>;

export function decodeDraft(s: string): DraftRow | null {
  const f = s.split(',');
  if (f.length < 11) return null;
  const team = (from: number) => Object.fromEntries(ROLES.map((r, i) => [r, f[from + i]!])) as DraftRow['blue'];
  const row: DraftRow = { blue: team(0), red: team(5), blueWin: f[10] === '1' };
  if (f.length >= 16) row.lead = Object.fromEntries(ROLES.map((r, i) => [r, Number(f[11 + i])])) as DraftRow['lead'];
  return row;
}

export function emptyState(): State {
  return { version: 1, days: {} };
}

const daysBefore = (today: string, n: number) => new Date(Date.parse(today) - (n - 1) * DAY_MS).toISOString().slice(0, 10);

export function pruneState(s: State, today: string): State {
  const window = daysBefore(today, WINDOW_DAYS);
  const keep = daysBefore(today, KEEP_DAYS);
  const days: Record<string, DayState> = {};
  for (const [d, v] of Object.entries(s.days)) {
    if (d > today || d < keep) continue;
    days[d] = d >= window ? v : { ...v, seen: [] };
  }
  return { version: 1, days };
}

/** Conteos de los últimos `n` días hasta `today` (por defecto, el día más reciente guardado). */
export function windowCounts(s: State, today = Object.keys(s.days).sort().at(-1) ?? '', n = WINDOW_DAYS): Counts {
  const from = today ? daysBefore(today, n) : '';
  return mergeCounts(Object.entries(s.days).filter(([d]) => d >= from && d <= today).map(([, v]) => v.counts));
}

export function seenIds(s: State): Set<string> {
  return new Set(Object.values(s.days).flatMap((d) => d.seen));
}

export async function loadState(path: string): Promise<State> {
  let raw: Buffer;
  try {
    raw = await readFile(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyState();
    throw e;
  }
  const s = JSON.parse(gunzipSync(raw).toString('utf8')) as State;
  if (s?.version !== 1) throw new Error(`Versión de estado no soportada: ${String(s?.version)}`);
  return s;
}

export async function saveState(path: string, s: State): Promise<void> {
  await writeFile(path, gzipSync(JSON.stringify(s)));
}
