import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { WEIGHTS } from '../src/engine/config';
import { ROLES, type ChampId, type ChampInfo, type Meta } from '../src/shared/types';
import { emptyCounts, type Counts } from './counts';
import { decodeDraft, loadState, windowCounts, WINDOW_DAYS, type DraftRow, type State } from './state';
import { buildPublished } from './stats';
import { FEATURES, features, LOGIT_PER_POINT, logistic, type Feature } from './validate';

export const MIN_BACKTEST = 1000;
const DAY_MS = 86_400_000;

export interface Blocks { train: Counts; calib: DraftRow[]; test: DraftRow[]; testCounts: Counts }
type CountsOf = (s: State, until: string) => Counts;

const dayBefore = (d: string): string => new Date(Date.parse(d) - DAY_MS).toISOString().slice(0, 10);
// `until` queda afuera: solo lo que se sabía antes de ese bloque.
const lastWindow: CountsOf = (s, until) => windowCounts(s, dayBefore(until), WINDOW_DAYS);

/** Prueba: los últimos `days` días con drafts; calibración: los `days` anteriores. */
export function splitByTime(s: State, days: number, countsOf: CountsOf = lastWindow): Blocks {
  const withDrafts = Object.keys(s.days).filter((d) => s.days[d]!.drafts?.length).sort();
  const testDays = withDrafts.slice(-days);
  const calibDays = withDrafts.slice(-2 * days, -days);
  if (testDays.length === 0) return { train: emptyCounts(), calib: [], test: [], testCounts: emptyCounts() };
  const rows = (ds: string[]) =>
    ds.flatMap((d) => s.days[d]!.drafts!.map(decodeDraft)).filter((r): r is DraftRow => r !== null);
  return {
    train: countsOf(s, calibDays[0] ?? testDays[0]!),
    calib: rows(calibDays),
    test: rows(testDays),
    testCounts: countsOf(s, testDays[0]!),
  };
}

interface Score { logLoss: number; gain: number; gainSe: number } // gain: log-loss de solo base menos el del modelo
export interface BacktestResult extends Score {
  n: number;
  baseLogLoss: number;
  free: Score; // pesos libres ajustados en calibración
  fitted: { feature: Feature; coef: number; se: number }[]; // 1: el valor publicado es exacto; 0: no predice
}

/** Ajusta en los días de calibración y mide en los de prueba, siempre con conteos anteriores a cada bloque. */
export function backtest(
  s: State,
  champions: Record<ChampId, ChampInfo>,
  opts: { days?: number; weights?: Partial<Record<Feature, number>>; countsOf?: CountsOf } = {},
): BacktestResult | null {
  const { days = 3, weights = {}, countsOf } = opts;
  const blocks = splitByTime(s, days, countsOf);
  const known = (d: DraftRow) => [d.blue, d.red].every((t) => ROLES.every((r) => Object.hasOwn(champions, t[r])));
  const calib = blocks.calib.filter(known);
  const test = blocks.test.filter(known);
  // Sin conteos anteriores a la calibración, los rasgos valen cero y las pendientes no dicen nada.
  if (test.length < MIN_BACKTEST || calib.length < MIN_BACKTEST || blocks.train.games === 0) return null;

  const rows = (drafts: DraftRow[], counts: Counts) => {
    const { roles, meta } = buildPublished(counts, champions, '', '');
    return drafts.map((d) => features(d, roles, meta));
  };
  const xc = rows(calib, blocks.train);
  const xt = rows(test, blocks.testCounts);
  const yc = calib.map((d) => d.blueWin);
  const yt = test.map((d) => d.blueWin);

  // Las reglas ya vienen multiplicadas por RULE_WEIGHTS en `features`.
  const current = (f: Feature): number => weights[f] ?? (f in WEIGHTS ? WEIGHTS[f as keyof typeof WEIGHTS] : 1);
  const w = FEATURES.map((f) => current(f) * LOGIT_PER_POINT);
  const BASE = FEATURES.indexOf('base');

  // El intercepto de cada modelo es la ventaja de jugar en azul.
  const fit = (cols: (row: number[]) => number[]) => {
    const { coef, se } = logistic(xc.map((r) => [1, ...cols(r)]), yc);
    const losses = xt.map((r, i) => {
      const z = dot([1, ...cols(r)], coef);
      return Math.log1p(Math.exp(yt[i] ? -z : z));
    });
    return { coef, se, losses };
  };
  const base = fit((r) => [r[BASE]! * LOGIT_PER_POINT]);
  const score = (losses: number[]): Score => {
    const gains = losses.map((l, i) => base.losses[i]! - l);
    const gain = mean(gains);
    return { logLoss: mean(losses), gain, gainSe: Math.sqrt(mean(gains.map((g) => (g - gain) ** 2)) / gains.length) };
  };
  const now = fit((r) => [dot(r, w)]);
  const free = fit((r) => r.map((v) => v * LOGIT_PER_POINT));
  return {
    n: test.length,
    baseLogLoss: mean(base.losses),
    ...score(now.losses),
    free: score(free.losses),
    fitted: FEATURES.map((feature, i) => ({ feature, coef: free.coef[i + 1]!, se: free.se[i + 1]! })),
  };
}

export function backtestLines(r: BacktestResult | null): string[] {
  if (!r) return [`Sin validación por tiempo: menos de ${MIN_BACKTEST} drafts de prueba o de calibración, o sin conteos anteriores.`];
  const f = (x: number) => x.toFixed(5);
  return [
    `Validación por tiempo con ${r.n} drafts de prueba (pendiente 1: exacto; 0: no predice)`,
    `solo base: log-loss ${f(r.baseLogLoss)}`,
    `pesos actuales: log-loss ${f(r.logLoss)}, ganancia ${f(r.gain)} ± ${f(r.gainSe)}`,
    `pesos libres: log-loss ${f(r.free.logLoss)}, ganancia ${f(r.free.gain)} ± ${f(r.free.gainSe)}`,
    ...r.fitted.map((s) => `${s.feature}: pendiente ${s.coef.toFixed(2)} ± ${s.se.toFixed(2)}`),
  ];
}

const dot = (a: number[], b: number[]): number => a.reduce((t, v, i) => t + v * b[i]!, 0);
const mean = (v: number[]): number => v.reduce((t, a) => t + a, 0) / v.length;

async function cli(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      state: { type: 'string' },
      meta: { type: 'string', default: 'public/data/meta.json' },
      days: { type: 'string', default: '3' },
    },
  });
  if (!values.state) throw new Error('falta --state');
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1) throw new Error('--days debe ser un entero mayor que 0');
  const { champions } = JSON.parse(await readFile(values.meta, 'utf8')) as Meta;
  console.log(backtestLines(backtest(await loadState(values.state), champions, { days })).join('\n'));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await cli(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
