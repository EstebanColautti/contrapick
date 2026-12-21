import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ROLES } from '../src/shared/types';
import { emptyCounts, mergeCounts, type Counts } from './counts';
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

export const WINDOW_DAYS = 14;
// Los drafts anónimos se guardan más tiempo, solo para entrenar la IA (aprobado por el usuario el 2026-12-21).
export const DRAFT_DAYS = 60;
const DAY_MS = 86_400_000;

/** Draft para entrenar modelos, sin nada que identifique la partida: azules y rojos en orden de ROLES, y 1 si ganó el azul. */
export function encodeDraft({ blue, red, blueWin }: Pick<ParsedMatch, 'blue' | 'red' | 'blueWin'>): string {
  return [...ROLES.map((r) => blue[r]), ...ROLES.map((r) => red[r]), blueWin ? 1 : 0].join(',');
}

export function emptyState(): State {
  return { version: 1, days: {} };
}

const daysBefore = (today: string, n: number) => new Date(Date.parse(today) - (n - 1) * DAY_MS).toISOString().slice(0, 10);

/** Conteos e ids de partida: 14 días. Pasado eso, el día conserva solo sus drafts hasta los 60. */
export function pruneState(s: State, today: string): State {
  const window = daysBefore(today, WINDOW_DAYS);
  const drafts = daysBefore(today, DRAFT_DAYS);
  const days: Record<string, DayState> = {};
  for (const [d, v] of Object.entries(s.days)) {
    if (d > today || d < drafts) continue;
    if (d >= window) days[d] = v;
    else if (v.drafts?.length) days[d] = { counts: emptyCounts(), seen: [], drafts: v.drafts };
  }
  return { version: 1, days };
}

export function windowCounts(s: State): Counts {
  return mergeCounts(Object.values(s.days).map((d) => d.counts));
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
