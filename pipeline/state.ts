import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip, createGzip } from 'node:zlib';
import { ROLES, type Meta, type Role } from '../src/shared/types';
import { bump, comparePatch, mergeCounts, type Counts } from './counts';
import { emptyLearned, learnCounts, learnDrafts, type Learned } from './learn';
import { ECON_STATS, utcDate, type ParsedMatch } from './parse';

export interface DayState {
  counts: Counts;
  seen: string[]; // ids de partida contados en ese grupo
  drafts?: string[]; // ver encodeDraft; falta en estados viejos
}
export interface State {
  version: 1;
  // Clave `fecha|parche` de las partidas (UTC), p. ej. '2026-12-22|16.24'. Solo la fecha en los estados viejos,
  // donde es la de la corrida, y para los ids de partidas descartadas.
  days: Record<string, DayState>;
  learned?: Learned[]; // lo aprendido de los días ya borrados; uno por lista de rasgos, se sigue sumando al actual
}

export const bucketOf = (m: Pick<ParsedMatch, 'date' | 'patch'>): string => `${m.date}|${m.patch}`;
export const dateOf = (key: string): string => key.slice(0, 10);

export const WINDOW_DAYS = 14; // lo que entra en la nota publicada: el meta actual
// Conteos y drafts anónimos se guardan 60 días para entrenar y validar (aprobado por el usuario el 2026-12-21).
// Los ids de partida solo sirven para no contar dos veces una partida: 14 días.
// HEAVY sigue entero unos días más: `backtest.ts` usa los 14 días anteriores al de prueba, que suele ser ayer.
const WHOLE_DAYS = WINDOW_DAYS + 3;
const KEEP_DAYS = 60;
const HEAVY = ['answer', 'build', 'choice'] as const; // casi todo el archivo
const DAY_MS = 86_400_000;

/** Draft para entrenar modelos, sin nada que identifique la partida: azules y rojos en orden de ROLES, y 1 si ganó el azul. */
// 10 campeones (azul y rojo por rol), 1 si ganó azul y, si la partida los trae, la ventaja de línea por rol (lead) y cómo terminó.
export function encodeDraft({ blue, red, blueWin, lead, end }: DraftRow): string {
  const fields = [...ROLES.map((r) => blue[r]), ...ROLES.map((r) => red[r]), blueWin ? 1 : 0];
  if (lead) fields.push(...ROLES.map((r) => Math.round(lead[r])));
  if (lead && end) fields.push(Math.round(end.minutes), ...ROLES.map((r) => Math.round(end.gold[r] / 100)));
  return fields.join(',');
}

export type DraftRow = Pick<ParsedMatch, 'blue' | 'red' | 'blueWin' | 'lead'> & {
  end?: { minutes: number; gold: Record<Role, number> }; // oro final, azul menos rojo: una paliza enseña más que una victoria justa
};

const GOLD = ECON_STATS.indexOf('goldEarned');
export function draftOf({ blue, red, blueWin, lead, minutes, econ }: ParsedMatch): DraftRow {
  const gold = econ && Object.fromEntries(ROLES.map((r) => [r, econ.blue[r][GOLD]! - econ.red[r][GOLD]!])) as Record<Role, number>;
  return { blue, red, blueWin, ...(lead && { lead }), ...(gold && { end: { minutes, gold } }) };
}

export function decodeDraft(s: string): DraftRow | null {
  const f = s.split(',');
  if (f.length < 11) return null;
  const team = (from: number) => Object.fromEntries(ROLES.map((r, i) => [r, f[from + i]!])) as DraftRow['blue'];
  const numbers = (from: number, unit = 1) => Object.fromEntries(ROLES.map((r, i) => [r, Number(f[from + i]) * unit])) as Record<Role, number>;
  const row: DraftRow = { blue: team(0), red: team(5), blueWin: f[10] === '1' };
  if (f.length >= 16) row.lead = numbers(11);
  if (f.length >= 22) row.end = { minutes: Number(f[16]), gold: numbers(17, 100) };
  return row;
}

export function emptyState(): State {
  return { version: 1, days: {} };
}

const daysBefore = (today: string, n: number) => utcDate(Date.parse(today) - (n - 1) * DAY_MS);

/** ¿Hay partidas que vencen hoy? Entonces hace falta la lista de campeones para aprender de ellas antes de borrarlas. */
export const hasExpired = (s: State, today: string): boolean =>
  Object.entries(s.days).some(([key, v]) => dateOf(key) < daysBefore(today, KEEP_DAYS) && v.counts.games > 0);

/** Suma a lo aprendido los grupos que vencen. No modifica `s`. */
function learnExpired(s: State, today: string, champions: Meta['champions']): Learned[] {
  const fresh = emptyLearned();
  const learned = structuredClone(s.learned ?? []);
  let now = learned.find((l) => l.names === fresh.names);
  if (!now) learned.push((now = fresh));
  const keep = daysBefore(today, KEEP_DAYS);
  const expired = Object.entries(s.days).filter(([key, v]) => dateOf(key) < keep && v.counts.games > 0).map(([, v]) => v);
  for (const patch of new Set(expired.map((v) => v.counts.patch))) {
    const champ = mergeCounts(Object.values(s.days).filter((v) => v.counts.patch === patch).map((v) => v.counts)).champ;
    const own = expired.filter((v) => v.counts.patch === patch);
    learnDrafts(now, own.flatMap((v) => v.drafts ?? []).flatMap((d) => decodeDraft(d) ?? []), champ, champions);
    for (const v of own) learnCounts(now, v.counts, champions);
  }
  return learned;
}

/** Con `champions`, aprende de lo que vence antes de borrarlo. Sin ellos no guardar el resultado si `hasExpired`. */
export function pruneState(s: State, today: string, champions?: Meta['champions']): State {
  const learned = champions && hasExpired(s, today) ? learnExpired(s, today, champions) : s.learned;
  const window = daysBefore(today, WINDOW_DAYS);
  const whole = daysBefore(today, WHOLE_DAYS);
  const keep = daysBefore(today, KEEP_DAYS);
  const days: Record<string, DayState> = {};
  for (const [key, v] of Object.entries(s.days)) {
    const d = dateOf(key);
    if (d > today || d < keep) continue;
    days[key] = d >= window ? v : { ...v, seen: [], ...(d < whole && { counts: { ...v.counts, ...Object.fromEntries(HEAVY.map((k) => [k, {}])) } }) };
  }
  // Después, lo de HEAVY se junta por parche, donde las claves se repiten, en el grupo más viejo: así nada pasa de los 60 días.
  const first: Record<string, string> = {};
  for (const key of Object.keys(days).filter((k) => dateOf(k) < whole).sort()) {
    const v = s.days[key]!;
    const to = (first[v.counts.patch] ??= key);
    for (const k of HEAVY) {
      if (to === key) days[to]!.counts[k] = { ...v.counts[k] };
      else for (const [id, [g, w]] of Object.entries(v.counts[k] ?? {})) {
        const map = days[to]!.counts[k];
        if (map[id]) map[id] = [...map[id]]; // no tocar el estado de entrada
        bump(map, id, g, w);
      }
    }
  }
  return { version: 1, days, ...(learned && { learned }) };
}

/** Conteos de los últimos `n` días hasta `today` (por defecto, el día más reciente guardado), con el parche de la mayoría. */
export function windowCounts(s: State, today = dateOf(Object.keys(s.days).sort().at(-1) ?? ''), n = WINDOW_DAYS): Counts {
  const from = today ? daysBefore(today, n) : '';
  const list = Object.entries(s.days).filter(([key]) => dateOf(key) >= from && dateOf(key) <= today).map(([, v]) => v.counts);
  const games: Record<string, number> = {};
  for (const c of list) games[c.patch] = (games[c.patch] ?? 0) + c.games;
  const [patch = ''] = Object.keys(games).sort((a, b) => games[b]! - games[a]! || comparePatch(b, a));
  return { ...mergeCounts(list), patch };
}

export function seenIds(s: State): Set<string> {
  return new Set(Object.values(s.days).flatMap((d) => d.seen));
}

// Formato: gzip de una línea de cabecera {version, count, learned} y una línea [clave, DayState] por grupo.
// `count` delata un archivo cortado. También se lee el formato viejo: un solo objeto State.
export async function loadState(path: string): Promise<State> {
  type Header = { version?: unknown; count?: unknown; days?: unknown; learned?: Learned[] };
  let header = undefined as Header | undefined;
  let old = undefined as State | undefined;
  const days: Record<string, DayState> = {};
  let n = 0;
  const onLine = (line: string) => {
    if (!header) {
      header = JSON.parse(line) as Header;
      if (header?.version !== 1) throw new Error(`Versión de estado no soportada: ${String(header?.version)}`);
      if (header.days && typeof header.days === 'object') old = header as State;
    } else if (old) {
      throw new Error('Estado con líneas de más');
    } else {
      const [key, v] = JSON.parse(line) as [string, DayState];
      days[key] = v;
      n++;
    }
  };
  try {
    await pipeline(createReadStream(path), createGunzip(), async (source: AsyncIterable<Buffer>) => {
      const decoder = new StringDecoder('utf8');
      let open: string[] = []; // trozos de la línea en curso: volver a unirlos en cada bloque sería cuadrático
      const close = () => {
        const line = open.join('');
        open = [];
        if (line) onLine(line);
      };
      for await (const chunk of source) {
        const [first, ...more] = decoder.write(chunk).split('\n');
        open.push(first!);
        for (const part of more) {
          close();
          open.push(part);
        }
      }
      open.push(decoder.end());
      close();
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyState();
    throw e;
  }
  if (old) return old;
  if (!header) throw new Error('Estado vacío');
  if (n !== header.count) throw new Error(`Estado incompleto: ${n} grupos de ${String(header.count)}`);
  return { version: 1, days, ...(header.learned && { learned: header.learned }) };
}

/** Escribe por partes: ni el texto de todo el estado ni el de un archivo entero llegan a estar en memoria. */
export async function saveState(path: string, s: State): Promise<void> {
  const entries = Object.entries(s.days);
  async function* lines() {
    yield `${JSON.stringify({ version: 1, count: entries.length, learned: s.learned })}\n`;
    for (const e of entries) yield `${JSON.stringify(e)}\n`;
  }
  await pipeline(Readable.from(lines()), createGzip(), createWriteStream(path));
}
