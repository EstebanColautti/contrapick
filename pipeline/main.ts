import { realpathSync } from 'node:fs';
import { appendFile, mkdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROLES } from '../src/shared/types';
import { CHALLENGER_PATH, collect, type CollectResult } from './collect';
import { addMatch, emptyCounts, mergeCounts, type Counts } from './counts';
import { fetchChampions } from './ddragon';
import { fetchItemCats } from './items';
import type { ParsedMatch } from './parse';
import { realSleep } from './rateLimiter';
import { host, PLATFORMS, type Cluster } from './regions';
import { RiotAuthError, RiotClient } from './riot';
import { encodeDraft, loadState, pruneState, saveState, seenIds, windowCounts, type State } from './state';
import { buildPublished, MIN_PUBLISH_GAMES, type PublishReport } from './stats';
import { validate } from './validate';

const DAY_MS = 86_400_000;
const CHECKPOINT_MS = 30 * 60_000;
const MAX_VALIDATION = 50_000;
const FINAL_SAVE_ATTEMPTS = 3;
const FINAL_SAVE_WAIT_MS = 2_000;

type Env = Record<string, string | undefined>;
type Published = ReturnType<typeof buildPublished>;

export interface Deps {
  now?: () => number;
  log?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
  createClient?: (apiKey: string, deadline: number) => Pick<RiotClient, 'get'>;
  champions?: typeof fetchChampions;
  items?: typeof fetchItemCats;
}

interface Args { state: string; out: string; budgetMin: number; publishOnly: boolean }

interface Context extends Args {
  env: Env;
  start: number;
  today: string;
  now: () => number;
  log: (message: string) => void;
  sleep: (ms: number) => Promise<void>;
  createClient: NonNullable<Deps['createClient']>;
  champions: typeof fetchChampions;
  items: typeof fetchItemCats;
}

export async function run(argv: string[], env: Env, deps: Deps = {}): Promise<number> {
  const { now = Date.now, log = console.log } = deps;
  try {
    const start = now();
    const ctx: Context = {
      ...readArgs(argv),
      env,
      start,
      today: new Date(start).toISOString().slice(0, 10),
      now,
      log,
      sleep: deps.sleep ?? realSleep,
      createClient: deps.createClient ?? ((key, deadline) => new RiotClient(key, { deadline })),
      champions: deps.champions ?? fetchChampions,
      items: deps.items ?? fetchItemCats,
    };
    return ctx.publishOnly ? await publishOnly(ctx) : await collectAndPublish(ctx);
  } catch (e) {
    log(`Error: ${message(e)}`);
    return 1;
  }
}

function readArgs(argv: string[]): Args {
  const { values } = parseArgs({
    args: argv,
    options: {
      state: { type: 'string' },
      out: { type: 'string' },
      'budget-min': { type: 'string' },
      'publish-only': { type: 'boolean', default: false },
    },
  });
  if (!values.state) throw new Error('falta --state');
  if (!values.out) throw new Error('falta --out');
  const publishOnly = values['publish-only'];
  const budget = values['budget-min'];
  const budgetMin = Number(budget);
  if (!(publishOnly && budget === undefined) && !(Number.isFinite(budgetMin) && budgetMin > 0)) {
    throw new Error('--budget-min debe ser un número mayor que 0');
  }
  return { state: values.state, out: values.out, budgetMin, publishOnly };
}

async function publishOnly(ctx: Context): Promise<number> {
  const state = pruneState(await loadState(ctx.state), ctx.today);
  const lines = await publishWindow(ctx, state);
  ctx.log((lines ?? ['sin datos suficientes']).join('\n'));
  return lines ? 0 : 1;
}

async function collectAndPublish(ctx: Context): Promise<number> {
  const apiKey = ctx.env.RIOT_API_KEY?.trim();
  if (!apiKey) throw new Error('falta RIOT_API_KEY');
  const deadline = ctx.start + ctx.budgetMin * 60_000;
  const client = ctx.createClient(apiKey, deadline);
  try {
    await client.get(host('na1'), CHALLENGER_PATH);
  } catch (e) {
    if (e instanceof RiotAuthError) throw new Error('RIOT_API_KEY sin permiso o vencida');
    ctx.log(`Llamada de prueba: ${message(e)}`);
  }

  // Antes de recolectar, para no descubrir una ruta mala horas después.
  await mkdir(dirname(ctx.state), { recursive: true });
  const state = pruneState(await loadState(ctx.state), ctx.today);
  const summary: string[] = [];
  const previous = windowCounts(state, ctx.today);

  const { result, matches, saved } = await collectDay(ctx, client, state, deadline);
  summary.push(...(await validationLines(ctx, matches, previous)));
  summary.push(`fetched: ${result.fetched}, skipped: ${result.skipped}, failed: ${result.failed}, aborted: ${result.aborted ?? 'no'}`);
  if (result.aborted === 'auth') {
    summary.push('Aviso: la clave venció o perdió el permiso durante la corrida; se conserva lo recolectado.');
  }
  if (!saved) summary.push('Aviso: no se pudo guardar el estado.');

  try {
    summary.push(...((await publishWindow(ctx, state)) ?? ['No se publica: sin datos suficientes.']));
  } catch (e) {
    summary.push(`No se publicó: ${message(e)}`);
  }
  await writeSummary(ctx, summary);
  return saved ? 0 : 1;
}

async function collectDay(
  ctx: Context,
  client: Pick<RiotClient, 'get'>,
  state: State,
  deadline: number,
): Promise<{ result: CollectResult; matches: ParsedMatch[]; saved: boolean }> {
  const loaded = state.days[ctx.today] ?? { counts: emptyCounts(), seen: [] };
  const known = seenIds(state);
  const seen = new Set(known);
  // Sin categorías se cuenta todo menos `answer`: no vale perder la corrida por esto.
  const cats = await ctx.items().catch((e: unknown) => {
    ctx.log(`Sin categorías de ítems: ${message(e)}`);
    return {};
  });
  const counts = emptyCounts();
  const drafts: string[] = [];
  let withItems = 0;
  const matches: ParsedMatch[] = [];

  let announced = false;
  const save = async (): Promise<boolean> => {
    // Siempre desde lo cargado al inicio: sumar sobre un guardado previo contaría doble.
    state.days[ctx.today] = {
      counts: mergeCounts([loaded.counts, counts]),
      seen: [...loaded.seen, ...[...seen].filter((id) => !known.has(id))],
      drafts: [...(loaded.drafts ?? []), ...drafts].sort(), // ordenados: no siguen el orden de `seen`
    };
    try {
      const tmp = `${ctx.state}.tmp`;
      await saveState(tmp, state);
      await rename(tmp, ctx.state);
      if (!announced && ctx.env.GITHUB_OUTPUT) await appendFile(ctx.env.GITHUB_OUTPUT, 'saved=true\n');
      announced = true;
      ctx.log(`Guardado: ${counts.games} partidas nuevas, ${withItems} con ítems`);
      return true;
    } catch (e) {
      ctx.log(`No se pudo guardar el estado: ${message(e)}`);
      return false;
    }
  };

  let lastSave = ctx.start;
  let saving: Promise<unknown> = Promise.resolve();
  let saved = false;
  let result: CollectResult;
  try {
    result = await collect({
      client,
      clusters: Object.keys(PLATFORMS) as Cluster[],
      since: Math.floor((ctx.start - DAY_MS) / 1000),
      until: Math.floor(ctx.start / 1000),
      deadline,
      seed: ctx.start,
      seen,
      now: ctx.now,
      log: ctx.log,
      onMatch: (_id, m) => {
        addMatch(counts, m, cats);
        if (m.players) withItems++;
        drafts.push(encodeDraft(m));
        if (matches.length < MAX_VALIDATION) matches.push(m);
        if (ctx.now() - lastSave >= CHECKPOINT_MS) {
          lastSave = ctx.now();
          saving = saving.then(save);
        }
      },
    });
  } finally {
    await saving;
    for (let attempt = 1; ; attempt++) {
      saved = await save();
      if (saved || attempt >= FINAL_SAVE_ATTEMPTS) break;
      await ctx.sleep(FINAL_SAVE_WAIT_MS);
    }
  }
  return { result, matches, saved };
}

async function publishWindow(ctx: Context, state: State): Promise<string[] | null> {
  const counts = windowCounts(state, ctx.today);
  if (counts.games < MIN_PUBLISH_GAMES) {
    await clearPublished(ctx.out);
    return null;
  }
  const { champions, version } = await ctx.champions();
  // Sin categorías de ítems se publica igual, sin tasas de ítems.
  const cats = await ctx.items().catch((e: unknown) => {
    ctx.log(`Sin categorías de ítems: ${message(e)}`);
    return {};
  });
  return writePublished(ctx.out, buildPublished(counts, champions, version, new Date(ctx.now()).toISOString(), cats));
}

const ROLE_FILES = ROLES.map((role) => ({ role, file: `role-${role}.json` }));

export async function writePublished(out: string, { meta, roles, report }: Published): Promise<string[]> {
  await mkdir(out, { recursive: true });
  const sizes: string[] = [];
  for (const [file, data] of [
    ...ROLE_FILES.map(({ role, file }) => [file, roles[role]] as const),
    ['meta.json', meta] as const,
  ]) {
    const json = JSON.stringify(data);
    await writeFile(join(out, file), json);
    sizes.push(`${file}: ${(Buffer.byteLength(json) / 1024).toFixed(1)} KB`);
  }
  return [...reportLines(report), ...sizes];
}

async function clearPublished(out: string): Promise<void> {
  const ignore = (...codes: string[]) => (e: NodeJS.ErrnoException) => {
    if (!codes.includes(e.code ?? '')) throw e;
  };
  for (const file of ['meta.json', ...ROLE_FILES.map((r) => r.file)]) {
    await unlink(join(out, file)).catch(ignore('ENOENT', 'ENOTDIR'));
  }
  await rmdir(out).catch(ignore('ENOENT', 'ENOTDIR', 'ENOTEMPTY', 'EEXIST'));
}

function reportLines({ games, K, entries, synByRolePair }: PublishReport): string[] {
  return [
    `Partidas en la ventana: ${games}`,
    ...(['lane', 'vs', 'syn'] as const).map((t) => `${t}: K=${Math.round(K[t])}, entradas=${entries[t]}`),
    `syn por par de roles: ${Object.entries(synByRolePair).map(([pair, n]) => `${pair}=${n}`).join(', ') || 'ninguna'}`,
  ];
}

async function validationLines(ctx: Context, matches: ParsedMatch[], previous: Counts): Promise<string[]> {
  try {
    const { champions } = await ctx.champions();
    const v = validate(matches, previous, champions);
    if (!v) return ['Sin validación: pocas partidas nuevas.'];
    const models = Object.entries(v.models).map(([name, m]) =>
      `${name}: acierto ${(m.accuracy * 100).toFixed(1)} %, log loss ${m.logLoss.toFixed(5)}, mejora sobre base ${m.gain.toFixed(5)} ± ${m.gainSe.toFixed(5)}`);
    const slopes = v.slopes.map((s) =>
      `${s.feature}: pendiente ${s.coef.toFixed(2)} ± ${s.se.toFixed(2)}, activa en ${(s.active * 100).toFixed(0)} %`);
    return [`Validación cruzada con ${v.n} partidas (pendiente 1: exacto; 0: no predice)`, ...models, ...slopes, `pass: ${v.pass ? 'sí' : 'no'}`];
  } catch (e) {
    return [`Sin validación: ${message(e)}`];
  }
}

async function writeSummary(ctx: Context, lines: string[]): Promise<void> {
  const file = ctx.env.GITHUB_STEP_SUMMARY;
  if (file) {
    try {
      await appendFile(file, lines.map((l) => `- ${l}\n`).join(''));
      return;
    } catch (e) {
      ctx.log(`No se pudo escribir el resumen: ${message(e)}`);
    }
  }
  ctx.log(lines.join('\n'));
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await run(process.argv.slice(2), process.env);
}
