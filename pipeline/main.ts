import { realpathSync } from 'node:fs';
import { appendFile, mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROLES, type AiModel } from '../src/shared/types';
import { CHALLENGER_PATH, collect, type CollectResult } from './collect';
import { addMatch, emptyCounts, mergeCounts } from './counts';
import { fetchChampions } from './ddragon';
import { fetchBuildItems, fetchFinishedItems, fetchItemCats } from './items';
import { utcDate } from './parse';
import { realSleep } from './rateLimiter';
import { host, PLATFORMS, type Cluster } from './regions';
import { RiotAuthError, RiotClient } from './riot';
import { fetchRunes } from './runes';
import { bucketOf, draftOf, encodeDraft, hasExpired, loadState, pruneState, saveState, seenIds, windowCounts, type DayState, type State } from './state';
import { buildPublished, MIN_PUBLISH_GAMES, type PublishReport } from './stats';
import { backtest, backtestLines, learnedLines } from './backtest';

const DAY_MS = 86_400_000;
// Con un solo día, casi todos los pedidos se iban en listas de ids sin nada nuevo. No pasar de WINDOW_DAYS:
// los ids ya contados se olvidan ahí y una partida contaría doble.
const COLLECT_DAYS = 7;
const CHECKPOINT_MS = 30 * 60_000;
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
  buildItems?: typeof fetchBuildItems;
  finished?: typeof fetchFinishedItems;
  runes?: typeof fetchRunes;
}

interface Args { state: string; out: string; budgetMin: number; publishOnly: boolean; ai?: string } // ai: pesos de la IA que se publican con los datos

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
  buildItems: typeof fetchBuildItems;
  finished: typeof fetchFinishedItems;
  runes: typeof fetchRunes;
}

export async function run(argv: string[], env: Env, deps: Deps = {}): Promise<number> {
  const { now = Date.now, log = console.log } = deps;
  try {
    const start = now();
    const ctx: Context = {
      ...readArgs(argv),
      env,
      start,
      today: utcDate(start),
      now,
      log,
      sleep: deps.sleep ?? realSleep,
      createClient: deps.createClient ?? ((key, deadline) => new RiotClient(key, { deadline })),
      champions: deps.champions ?? fetchChampions,
      items: deps.items ?? fetchItemCats,
      buildItems: deps.buildItems ?? fetchBuildItems,
      finished: deps.finished ?? fetchFinishedItems,
      runes: deps.runes ?? fetchRunes,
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
      ai: { type: 'string' },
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
  return { state: values.state, out: values.out, budgetMin, publishOnly, ai: values.ai };
}

async function publishOnly(ctx: Context): Promise<number> {
  const state = pruneState(await loadState(ctx.state), ctx.today);
  const lines = await publishWindow(ctx, state);
  ctx.log((lines ?? ['sin datos suficientes']).join('\n'));
  return lines ? 0 : 1;
}

/** Borra lo vencido después de aprender de ello. Sin la lista de campeones no se puede aprender: se borra en la próxima corrida. */
async function loadAndLearn(ctx: Context): Promise<State> {
  const state = await loadState(ctx.state);
  if (!hasExpired(state, ctx.today)) return pruneState(state, ctx.today);
  try {
    return pruneState(state, ctx.today, (await ctx.champions()).champions);
  } catch (e) {
    ctx.log(`Lo vencido se conserva hasta la próxima corrida, sin campeones no se puede aprender de ello: ${message(e)}`);
    return state;
  }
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
  const state = await loadAndLearn(ctx);
  const summary: string[] = [];
  const { result, saved } = await collectGames(ctx, client, state, deadline);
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
  // Después de publicar: el banco es lo más pesado y un fallo suyo no debe impedirlo.
  summary.push(...(await validationLines(ctx, state)));
  await writeSummary(ctx, summary);
  return saved ? 0 : 1;
}

async function collectGames(
  ctx: Context,
  client: Pick<RiotClient, 'get'>,
  state: State,
  deadline: number,
): Promise<{ result: CollectResult; saved: boolean }> {
  const loaded = { ...state.days };
  const filed = seenIds(state); // ids que ya están en algún grupo
  const seen = new Set(filed);
  // Sin categorías se cuenta todo menos `answer`: no vale perder la corrida por esto.
  const cats = await ctx.items().catch((e: unknown) => {
    ctx.log(`Sin categorías de ítems: ${message(e)}`);
    return {};
  });
  const finished = await ctx.finished().catch((e: unknown) => {
    ctx.log(`Sin lista de ítems terminados, no se cuentan builds: ${message(e)}`);
    return new Set<string>();
  });
  const fresh: Record<string, Required<DayState>> = {}; // lo nuevo de esta corrida, por grupo
  let games = 0;
  let withItems = 0;

  let announced = false;
  const save = async (): Promise<boolean> => {
    const done = `${games} partidas nuevas, ${withItems} con ítems`; // antes de escribir: mientras tanto llegan más
    // Siempre desde lo cargado al inicio: sumar sobre un guardado previo contaría doble.
    for (const [key, b] of Object.entries(fresh)) {
      const base = loaded[key];
      state.days[key] = {
        counts: mergeCounts([...(base ? [base.counts] : []), b.counts]),
        seen: [...(base?.seen ?? []), ...b.seen],
        drafts: [...(base?.drafts ?? []), ...b.drafts].sort(), // ordenados: no siguen el orden de `seen`
      };
    }
    // Las descartadas no se cuentan, pero su id evita volver a pedirlas.
    const discarded = [...seen].filter((id) => !filed.has(id));
    if (discarded.length > 0) {
      const base = loaded[ctx.today] ?? { counts: emptyCounts(), seen: [] };
      state.days[ctx.today] = { ...base, seen: [...base.seen, ...discarded] };
    }
    try {
      const tmp = `${ctx.state}.tmp`;
      await saveState(tmp, state);
      await rename(tmp, ctx.state);
      if (!announced && ctx.env.GITHUB_OUTPUT) await appendFile(ctx.env.GITHUB_OUTPUT, 'saved=true\n');
      announced = true;
      ctx.log(`Guardado: ${done}`);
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
      since: Math.floor((ctx.start - COLLECT_DAYS * DAY_MS) / 1000),
      until: Math.floor(ctx.start / 1000),
      deadline,
      seed: ctx.start,
      seen,
      now: ctx.now,
      log: ctx.log,
      onMatch: (id, m) => {
        const b = (fresh[bucketOf(m)] ??= { counts: emptyCounts(), seen: [], drafts: [] });
        addMatch(b.counts, m, cats, finished);
        b.seen.push(id);
        b.drafts.push(encodeDraft(draftOf(m)));
        filed.add(id);
        games++;
        if (m.players) withItems++;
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
  return { result, saved };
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
  const items = await ctx.buildItems().catch((e: unknown) => {
    ctx.log(`Sin ítems para aconsejar: ${message(e)}`);
    return {};
  });
  const runes = await ctx.runes().catch((e: unknown) => {
    ctx.log(`Sin runas para aconsejar: ${message(e)}`);
    return undefined;
  });
  const published = buildPublished(counts, champions, version, new Date(ctx.now()).toISOString(), cats, items, runes);
  if (ctx.ai) published.meta.ai = JSON.parse(await readFile(ctx.ai, 'utf8')) as AiModel;
  return writePublished(ctx.out, published);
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

async function validationLines(ctx: Context, state: State): Promise<string[]> {
  try {
    // Sin los ítems mediría reglas distintas de las publicadas: mejor no medir.
    const [{ champions }, cats, items] = await Promise.all([ctx.champions(), ctx.items(), ctx.buildItems()]);
    return [...backtestLines(backtest(state, champions, cats, items)), ...learnedLines(state, champions)];
  } catch (e) {
    return [`Sin validación por tiempo: ${message(e)}`];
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
