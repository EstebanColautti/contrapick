import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { RULE_WEIGHTS, WEIGHTS } from '../src/engine/config';
import type { RuleId } from '../src/engine/rules';
import { ROLES, type ChampId, type ChampInfo, type ItemCat, type Meta } from '../src/shared/types';
import { addMatch, emptyCounts, mergeCounts, type Counts } from './counts';
import { emptyLearned, fitLearned, strengthOdds, traitRow } from './learn';
import { fetchBuildItems, fetchItemCats } from './items';
import { utcDate } from './parse';
import { dateOf, decodeDraft, loadState, windowCounts, WINDOW_DAYS, type DraftRow, type State } from './state';
import { buildPublished } from './stats';
import { dot, FEATURES, features, LOGIT_PER_POINT, logistic, type Feature } from './validate';

export const MIN_BACKTEST = 1000;
// Una corrida deja a medias su última fecha: con menos drafts, un día no sirve de prueba.
export const MIN_TEST_DAY = 5000;
export const FOLDS = 5;
export const MAX_CALIB = 150_000; // con 60 días serían ~1.8 M drafts: solo los más nuevos
const DAY_MS = 86_400_000;

// El draft calib[i] se mide con calibCounts[i % FOLDS]: testCounts sin las partidas de su pliegue.
export interface Blocks { calib: DraftRow[]; calibCounts: Counts[]; test: DraftRow[]; testCounts: Counts }
type CountsOf = (s: State, until: string) => Counts;

const dayBefore = (d: string): string => utcDate(Date.parse(d) - DAY_MS);
// `until` queda afuera: solo lo que se sabía antes de ese bloque.
const lastWindow: CountsOf = (s, until) => windowCounts(s, dayBefore(until), WINDOW_DAYS);

/** Resta las partidas de `rows` de las tablas que usa `features` (incluida la ventaja de línea); el resto de `c` queda igual. */
function without(c: Counts, rows: DraftRow[]): Counts {
  const out = mergeCounts([c]);
  const own = emptyCounts();
  for (const r of rows) addMatch(own, { blue: r.blue, red: r.red, blueWin: r.blueWin, lead: r.lead, patch: '', minutes: 0, bans: [] });
  out.games -= own.games;
  for (const k of ['champ', 'lane', 'vs', 'syn'] as const) {
    for (const [key, [g, w]] of Object.entries(own[k])) {
      const e = out[k][key];
      if (!e) continue;
      e[0] -= g;
      e[1] -= w;
      if (e[0] <= 0) delete out[k][key];
    }
  }
  for (const [key, v] of Object.entries(own.lead ?? {})) {
    const e = out.lead?.[key];
    if (!e) continue;
    for (const [i, x] of v.entries()) e[i]! -= x;
    if (e[0]! <= 0) delete out.lead![key];
  }
  return out;
}

/**
 * Prueba: los drafts de los últimos `days` días con al menos `minDay`. Calibración: los drafts de los WINDOW_DAYS
 * anteriores (los únicos que están en testCounts), con validación cruzada por pliegues para que ningún
 * draft vea conteos que lo incluyan.
 */
export function splitByTime(s: State, days: number, minDay = MIN_TEST_DAY, countsOf: CountsOf = lastWindow, maxCalib = MAX_CALIB): Blocks {
  const drafts: Record<string, string[]> = {}; // por fecha, con todos sus parches
  for (const key of Object.keys(s.days).sort()) {
    drafts[dateOf(key)] = [...(drafts[dateOf(key)] ?? []), ...(s.days[key]!.drafts ?? [])];
  }
  const dates = Object.keys(drafts);
  const testDays = dates.filter((d) => drafts[d]!.length >= minDay).slice(-days);
  if (testDays.length === 0) return { calib: [], calibCounts: [], test: [], testCounts: emptyCounts() };
  const rows = (ds: string[]) =>
    ds.flatMap((d) => drafts[d]!.map(decodeDraft)).filter((r): r is DraftRow => r !== null);
  const first = testDays[0]!;
  const since = utcDate(Date.parse(first) - WINDOW_DAYS * DAY_MS);
  const calib = rows(dates.filter((d) => d >= since && d < first)).slice(-maxCalib);
  const testCounts = countsOf(s, first);
  const calibCounts = Array.from({ length: FOLDS }, (_, f) => without(testCounts, calib.filter((_, i) => i % FOLDS === f)));
  return { calib, calibCounts, test: rows(testDays), testCounts };
}

interface Score { logLoss: number; gain: number; gainSe: number } // gain: log-loss de solo base menos el del modelo
export interface BacktestResult extends Score {
  n: number;
  baseLogLoss: number;
  free: Score; // pesos libres ajustados en calibración
  // Pendientes en puntos de valor. Stats: el peso mismo; reglas: multiplicador de RULE_WEIGHTS (1 = igual).
  // 1: el valor publicado es exacto; 0: no predice.
  fitted: { feature: Feature; coef: number; se: number }[];
  scale: { coef: number; se: number }; // pendiente de "pesos actuales con una escala"
  proposal?: Proposal; // solo con `propose`
}
export interface Proposal {
  weights: Record<Feature, number>; // misma escala que `fitted`
  gain: number; // log-loss de los pesos actuales menos el de los propuestos, por draft emparejado
  gainSe: number;
}

/** Pesos actuales en la escala de `fitted`: las reglas ya vienen multiplicadas por RULE_WEIGHTS. */
export const currentWeights = (over: Partial<Record<Feature, number>> = {}): Record<Feature, number> =>
  Object.fromEntries(FEATURES.map((f) => [f, over[f] ?? (f in WEIGHTS ? WEIGHTS[f as keyof typeof WEIGHTS] : 1)])) as Record<Feature, number>;

/**
 * Pesos libres solo donde se alejan del actual más de 2 errores estándar, nunca negativos. La escala común
 * se aplica al resto solo si ella misma se aleja de 1 más de 2 errores estándar. Un se infinito (columna
 * sin variación, p. ej. una regla con peso 0) deja el actual.
 */
export function proposeWeights(r: Pick<BacktestResult, 'fitted' | 'scale'>, current: Record<Feature, number>): Record<Feature, number> {
  const { coef: c, se } = r.scale;
  const k = c > 0 && Math.abs(c - 1) > 2 * se ? c : 1;
  return Object.fromEntries(
    r.fitted.map((f) => [f.feature, Math.max(0, Math.abs(f.coef - current[f.feature]) > 2 * f.se ? f.coef : current[f.feature] * k)]),
  ) as Record<Feature, number>;
}

/** Ajusta en la calibración y mide en la prueba; ningún draft se mide con conteos que lo incluyan. */
export function backtest(
  s: State,
  champions: Record<ChampId, ChampInfo>,
  // Obligatorios: sin ellos las reglas de curación, escudos y tanques no son las que usa el sitio.
  cats: Record<string, ItemCat[]>,
  items: NonNullable<Meta['items']>,
  opts: { days?: number; minDay?: number; weights?: Partial<Record<Feature, number>>; countsOf?: CountsOf; propose?: boolean } = {},
): BacktestResult | null {
  const { days = 1, minDay, weights = {}, countsOf, propose = false } = opts;
  const blocks = splitByTime(s, days, minDay, countsOf);
  const known = (d: DraftRow) => [d.blue, d.red].every((t) => ROLES.every((r) => Object.hasOwn(champions, t[r])));
  const calibIdx = [...blocks.calib.keys()].filter((i) => known(blocks.calib[i]!));
  const test = blocks.test.filter(known);
  if (test.length < MIN_BACKTEST || calibIdx.length < MIN_BACKTEST) return null;

  const published = (c: Counts) => buildPublished(c, champions, '', '', cats, items);
  const folds = blocks.calibCounts.map(published);
  const xc = calibIdx.map((i) => {
    const { roles, meta } = folds[i % FOLDS]!;
    return features(blocks.calib[i]!, roles, meta);
  });
  const { roles, meta } = published(blocks.testCounts);
  const xt = test.map((d) => features(d, roles, meta));
  const yc = calibIdx.map((i) => blocks.calib[i]!.blueWin);
  const yt = test.map((d) => d.blueWin);

  const cur = currentWeights(weights);
  const w = FEATURES.map((f) => cur[f] * LOGIT_PER_POINT);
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
  const result: BacktestResult = {
    n: test.length,
    baseLogLoss: mean(base.losses),
    ...score(now.losses),
    free: score(free.losses),
    fitted: FEATURES.map((feature, i) => ({ feature, coef: free.coef[i + 1]!, se: free.se[i + 1]! })),
    scale: { coef: now.coef[1]!, se: now.se[1]! },
  };
  if (!propose) return result;

  // Ambos modelos con pesos fijos: en calibración solo se ajusta el intercepto, así la escala también cuenta.
  const fixedLosses = (wt: Record<Feature, number>): number[] => {
    const v = FEATURES.map((f) => wt[f] * LOGIT_PER_POINT);
    const b = interceptFit(xc.map((r) => dot(r, v)), yc);
    return xt.map((r, i) => Math.log1p(Math.exp(yt[i] ? -(dot(r, v) + b) : dot(r, v) + b)));
  };
  const weightsP = proposeWeights(result, cur);
  const lossCur = fixedLosses(cur);
  const diff = fixedLosses(weightsP).map((l, i) => lossCur[i]! - l);
  const gain = mean(diff);
  result.proposal = { weights: weightsP, gain, gainSe: Math.sqrt(mean(diff.map((g) => (g - gain) ** 2)) / diff.length) };
  return result;
}

function interceptFit(offset: number[], y: boolean[]): number {
  let b = 0;
  for (let step = 0; step < 25; step++) {
    let g = 0;
    let h = 0;
    for (const [i, o] of offset.entries()) {
      const p = 1 / (1 + Math.exp(-(o + b)));
      g += (y[i] ? 1 : 0) - p;
      h += p * (1 - p);
    }
    b += g / h;
    if (Math.abs(g / h) < 1e-9) break;
  }
  return b;
}

export function backtestLines(r: BacktestResult | null): string[] {
  if (!r) return [`Sin validación por tiempo: ningún día con ${MIN_TEST_DAY} drafts o menos de ${MIN_BACKTEST} de calibración.`];
  const f = (x: number) => x.toFixed(5);
  return [
    `Validación por tiempo con ${r.n} drafts de prueba (pendiente 1: exacto; 0: no predice)`,
    `solo base: log-loss ${f(r.baseLogLoss)}`,
    `pesos actuales: log-loss ${f(r.logLoss)}, ganancia ${f(r.gain)} ± ${f(r.gainSe)}`,
    `pesos libres: log-loss ${f(r.free.logLoss)}, ganancia ${f(r.free.gain)} ± ${f(r.free.gainSe)}`,
    `escala común de los pesos actuales: pendiente ${r.scale.coef.toFixed(2)} ± ${r.scale.se.toFixed(2)}`,
    ...r.fitted.map((s) => `${s.feature}: pendiente ${s.coef.toFixed(2)} ± ${s.se.toFixed(2)}`),
    ...(r.proposal ? proposalLines(r.proposal) : []),
  ];
}

const MIN_LEARNED = 20_000;
// Elegido con los días 2026-12-20 y 21, aprendiendo de uno y probando en el otro (+0,0005 y +0,0006, ± 0,00015).
const LEARNED_RIDGE = 100;

/** Cuánto predice en el último día lo aprendido de los datos ya borrados, sobre la fuerza de los campeones. No entra en la nota. */
export function learnedLines(s: State, champions: Meta['champions'], minLearned = MIN_LEARNED, minDay = MIN_TEST_DAY): string[] {
  const l = s.learned?.find((x) => x.names === emptyLearned().names);
  if (!l || l.drafts < minLearned) return [];
  const { test, testCounts } = splitByTime(s, 1, minDay);
  if (test.length === 0) return [];
  const w = fitLearned(l, LEARNED_RIDGE);
  const loss = (z: number, won: boolean) => Math.log1p(Math.exp(won ? -z : z));
  const gains = test.map((d) => {
    const z = strengthOdds(d, testCounts.champ, false);
    return loss(z, d.blueWin) - loss(z + dot(traitRow(d, champions), w), d.blueWin);
  });
  const m = mean(gains);
  const se = Math.sqrt(mean(gains.map((g) => (g - m) ** 2)) / gains.length);
  return [`Lo aprendido de ${l.drafts} drafts ya borrados gana ${m.toFixed(5)} ± ${se.toFixed(5)} sobre la fuerza de los campeones`];
}

// Pesos en las unidades de WEIGHTS y RULE_WEIGHTS, listos para pegar.
function proposalLines(p: Proposal): string[] {
  const unit = (f: Feature): number => (f in WEIGHTS ? 1 : RULE_WEIGHTS[f as RuleId] ?? 1);
  const cur = currentWeights();
  const n = (x: number) => x.toFixed(2);
  const ratio = p.gain / p.gainSe;
  return [
    'peso: actual -> propuesto',
    ...FEATURES.map((f) => `${f}: ${n(cur[f] * unit(f))} -> ${n(p.weights[f] * unit(f))}`),
    `ganancia de los propuestos sobre los actuales (emparejada): ${p.gain.toFixed(5)} ± ${p.gainSe.toFixed(5)}`,
    ratio > 2 ? 'supera 2 errores estándar: entra' : 'no supera 2 errores estándar: no entra',
  ];
}

const mean = (v: number[]): number => v.reduce((t, a) => t + a, 0) / v.length;

async function cli(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      state: { type: 'string' },
      meta: { type: 'string', default: 'public/data/meta.json' },
      days: { type: 'string', default: '1' },
      propose: { type: 'boolean', default: false },
    },
  });
  if (!values.state) throw new Error('falta --state');
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1) throw new Error('--days debe ser un entero mayor que 0');
  const { champions } = JSON.parse(await readFile(values.meta, 'utf8')) as Meta;
  const [cats, items] = await Promise.all([fetchItemCats(), fetchBuildItems()]);
  console.log(backtestLines(backtest(await loadState(values.state), champions, cats, items, { days, propose: values.propose })).join('\n'));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await cli(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
