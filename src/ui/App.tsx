import { useEffect, useRef, useState } from 'react';
import { eligibleCount, generateDraft } from '../engine/draft';
import { mulberry32 } from '../engine/rng';
import { scoreDraft, type Ranking } from '../engine/score';
import { UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type RoleData, type Side } from '../shared/types';
import { ChampSelect } from './ChampSelect';
import { BanPhase } from './BanPhase';
import { CustomBuilder } from './CustomBuilder';
import { decode, emptyCustom, fill, toDraft, type Custom } from './customDraft';
import { loadMeta, loadRole, NoDataError } from './loadData';
import { isEmptyPool, loadPool, loadUsePool, savePool, saveUsePool, type Pool } from './pool';
import { PoolEditor } from './PoolEditor';
import { Setup, type RoleChoice, type Seconds } from './Setup';
import { sound } from './sound';
import { read, write } from './storage';
import { TopBar, type Mode } from './TopBar';

// El resultado trae las guías y las explicaciones: se baja aparte, y siempre antes del draft para que no falte al terminar.
let Result: typeof import('./Result').Result;
const loadResult = async () => {
  ({ Result } = await import('./Result'));
};

const INSIDE = 'inside'; // marca la entrada del historial que se agrega al salir del inicio
const LOCKED_PAUSE_MS = 900; // para que se vea el campeón fijado

interface Round {
  id: number;
  meta: Meta;
  draft: Draft;
  ranking: Ranking;
  runes: RoleData['runes'];
  pool: ChampId[] | null; // el del inicio del draft; null: no se usa
  custom: boolean; // armado a mano: "otro draft" vuelve al armado
  timed: boolean;
}

type Screen =
  | { kind: 'setup' | 'loading' }
  | { kind: 'noData'; retry: () => void }
  | { kind: 'pool'; meta: Meta }
  | { kind: 'custom'; meta: Meta; badLink?: boolean }
  | { kind: 'ban'; meta: Meta; role: Role; side: Side; data: RoleData }
  | { kind: 'pick'; round: Round }
  | { kind: 'result'; round: Round; champ: ChampId | null };

const draftFromUrl = () => new URLSearchParams(window.location.search).get('draft');

function seedFromUrl(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get('seed')?.trim();
  const seed = raw ? Number(raw) : NaN;
  return Number.isInteger(seed) ? seed : undefined;
}

// Con movimiento reducido, sin revelado: el draft aparece completo y el reloj arranca.
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const OWN_BAN_KEY = 'contrapick.ownBan';

export function App({ seed, intro = true, ownBan: ownBanDefault = true }: { seed?: number; intro?: boolean; ownBan?: boolean }) {
  const [rng] = useState(() => mulberry32(seed ?? seedFromUrl() ?? Date.now()));
  const [choice, setChoice] = useState<RoleChoice>('RANDOM');
  const [seconds, setSeconds] = useState<Seconds>(30);
  const [ownBan, setOwnBan] = useState(() => ownBanDefault && read(OWN_BAN_KEY) !== 'false');
  const changeOwnBan = (on: boolean) => {
    setOwnBan(on);
    write(OWN_BAN_KEY, String(on));
  };
  const [pool, setPool] = useState(loadPool);
  const [usePool, setUsePool] = useState(() => loadUsePool() && !isEmptyPool(pool));
  const [screen, setScreen] = useState<Screen>(() => ({ kind: draftFromUrl() ? 'loading' : 'setup' }));
  const [custom, setCustom] = useState<Custom>(() => emptyCustom());
  const heading = useRef<HTMLHeadingElement>(null);
  const runId = useRef(0); // solo la última carga iniciada puede cambiar la pantalla
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  const cancel = () => {
    runId.current++;
    clearTimeout(pause.current);
  };
  useEffect(() => cancel, []);

  const lastKind = useRef(screen.kind);
  useEffect(() => {
    if (lastKind.current === screen.kind) return;
    lastKind.current = screen.kind;
    document.documentElement.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [screen.kind]);

  // Fuera del inicio hay una sola entrada de más en el historial, para que Atrás vuelva al inicio y no salga del sitio.
  const atHome = screen.kind === 'setup';
  const returning = useRef(false); // se pidió volver a la entrada del inicio y aún no llega
  const syncHistory = () => {
    const inside = window.history.state === INSIDE;
    if (returning.current || inside !== atHome) return;
    if (inside) {
      returning.current = true;
      window.history.back();
    } else window.history.pushState(INSIDE, '');
  };
  useEffect(syncHistory, [atHome]);
  useEffect(() => {
    const onPop = () => {
      const own = returning.current;
      returning.current = false;
      if (!own && !atHome && window.history.state !== INSIDE && mayLeave()) backToSetup();
      else syncHistory();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });

  const changeUsePool = (on: boolean) => {
    setUsePool(on);
    saveUsePool(on);
  };

  const togglePool = (role: Role, champ: ChampId) => {
    const ids = pool[role];
    const next: Pool = { ...pool, [role]: ids.includes(champ) ? ids.filter((c) => c !== champ) : [...ids, champ] };
    setPool(next);
    savePool(next);
    changeUsePool(usePool && !isEmptyPool(next)); // vacío se apaga, para que no se active solo al volver a marcar
  };

  // `prepare` devuelve null si se abandonó la carga.
  const load = async (retry: () => void, prepare: (left: () => boolean) => Promise<Screen | null>) => {
    cancel();
    const id = runId.current;
    const left = () => id !== runId.current;
    setScreen({ kind: 'loading' });
    let next: Screen | null;
    try {
      next = await prepare(left);
    } catch (error) {
      if (!left() && !(error instanceof NoDataError)) console.error(error);
      next = { kind: 'noData', retry };
    }
    if (next && !left()) setScreen(next);
  };

  // Un enlace con ?draft= abre el armado con ese draft.
  useEffect(() => {
    loadMeta().then(loadResult).catch(() => {}); // mientras se lee el inicio; si falla, se reintenta al empezar
    const link = draftFromUrl();
    if (link) void openCustom(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCustom = (link?: string): Promise<void> => load(() => openCustom(link), async () => {
    const meta = await loadMeta();
    const fromLink = link ? decode(link, meta) : null;
    if (fromLink) setCustom(fromLink);
    return { kind: 'custom', meta, badLink: !!link && !fromLink };
  });

  const playCustom = (meta: Meta, timed: boolean): void => {
    const draft = toDraft(custom);
    if (!draft) return;
    sound.unlock();
    void load(() => playCustom(meta, timed), async (left) => {
      const [data] = await Promise.all([loadRole(draft.playerRole), loadResult()]);
      if (left()) return null;
      const ranking = scoreDraft(draft, meta, data);
      if (!ranking) throw new NoDataError();
      return { kind: 'pick', round: { id: runId.current, meta, draft, ranking, runes: data.runes, pool: usePool ? pool[draft.playerRole] : null, custom: true, timed } };
    });
  };

  const editPool = (): Promise<void> => load(editPool, async () => ({ kind: 'pool', meta: await loadMeta() }));

  const start = (): Promise<void> => {
    sound.unlock();
    return load(start, async (left) => {
      const meta = await loadMeta();
      if (left()) return null;
      const roles = ROLES.filter((r) => eligibleCount(meta, r) >= 1);
      const role: Role | undefined = choice === 'RANDOM'
        ? roles[Math.floor(rng() * roles.length)]
        : roles.find((r) => r === choice);
      if (!role) throw new NoDataError();
      const [data] = await Promise.all([loadRole(role), loadResult()]);
      if (left()) return null;
      if (ownBan) return { kind: 'ban', meta, role, data, side: rng() < 0.5 ? 'blue' : 'red' };
      return toPick(meta, data, generateDraft(meta, rng, role));
    });
  };

  const toPick = (meta: Meta, data: RoleData, draft: Draft): Screen => {
    const ranking = scoreDraft(draft, meta, data);
    if (!ranking) throw new NoDataError();
    return {
      kind: 'pick',
      round: { id: runId.current, meta, draft, ranking, runes: data.runes, pool: usePool ? pool[draft.playerRole] : null, custom: false, timed: true },
    };
  };

  const banned = (s: Extract<Screen, { kind: 'ban' }>, ban: ChampId | null) => {
    try {
      setScreen(toPick(s.meta, s.data, generateDraft(s.meta, rng, s.role, s.side, ban ?? undefined)));
    } catch {
      setScreen({ kind: 'noData', retry: start });
    }
  };

  const backToSetup = () => {
    cancel();
    setScreen({ kind: 'setup' });
  };

  // Con el reloj corriendo, un toque accidental no debe tirar el draft.
  const mayLeave = () => (screen.kind !== 'pick' && screen.kind !== 'ban') || window.confirm(UI.leaveDraft);

  const go = (to: Mode | 'home') => {
    if (!mayLeave()) return;
    if (to === 'pool') editPool();
    else if (to === 'custom') openCustom();
    else backToSetup();
  };
  const mode: Mode | null = screen.kind === 'pool' ? 'pool'
    : screen.kind === 'custom' || ((screen.kind === 'pick' || screen.kind === 'result') && screen.round.custom) ? 'custom'
    : screen.kind === 'setup' || screen.kind === 'ban' || screen.kind === 'pick' || screen.kind === 'result' ? 'play' : null;

  const back = <button type="button" className="quiet" onClick={backToSetup}>{UI.backToSetup}</button>;

  return (
    <>
      <TopBar mode={mode} onGo={go} />
      {screen.kind === 'setup' && (
        <Setup
          headingRef={heading}
          role={choice}
          seconds={seconds}
          onRole={setChoice}
          onSeconds={setSeconds}
          usePool={usePool}
          poolEmpty={isEmptyPool(pool)}
          onUsePool={changeUsePool}
          ownBan={ownBan}
          onOwnBan={changeOwnBan}
          onEditPool={editPool}
          onStart={start}
        />
      )}
      {screen.kind === 'loading' && (
        <main className="notice">
          <h1 ref={heading} tabIndex={-1}>{UI.loading}</h1>
          {back}
        </main>
      )}
      {screen.kind === 'noData' && (
        <main className="notice">
          <h1 ref={heading} tabIndex={-1}>{UI.noData}</h1>
          <p>{UI.noDataDetail}</p>
          <button type="button" className="primary" onClick={screen.retry}>{UI.retry}</button>
          {back}
        </main>
      )}
      {screen.kind === 'pool' && (
        <PoolEditor headingRef={heading} meta={screen.meta} pool={pool} onToggle={togglePool} onBack={backToSetup} />
      )}
      {screen.kind === 'ban' && (
        <BanPhase key={runId.current} headingRef={heading} meta={screen.meta} role={screen.role} side={screen.side}
          onDone={(ban) => banned(screen, ban)} />
      )}
      {screen.kind === 'custom' && (
        <CustomBuilder
          headingRef={heading}
          meta={screen.meta}
          value={custom}
          badLink={screen.badLink}
          onChange={setCustom}
          onFill={() => setCustom(fill(custom, generateDraft(screen.meta, rng, custom.role, custom.side), screen.meta, rng))}
          onPlay={(timed) => playCustom(screen.meta, timed)}
        />
      )}
      {screen.kind === 'pick' && (
        <ChampSelect
          key={screen.round.id}
          draft={screen.round.draft}
          meta={screen.round.meta}
          totalMs={screen.round.timed ? seconds * 1000 : Infinity}
          intro={intro && !reducedMotion()}
          pool={pool[screen.round.draft.playerRole]}
          onTogglePool={(champ) => togglePool(screen.round.draft.playerRole, champ)}
          onDone={(champ) => {
            pause.current = setTimeout(
              () => setScreen({ kind: 'result', round: screen.round, champ }),
              LOCKED_PAUSE_MS,
            );
          }}
        />
      )}
      {screen.kind === 'result' && (
        <Result
          headingRef={heading}
          meta={screen.round.meta}
          draft={screen.round.draft}
          ranking={screen.round.ranking}
          runes={screen.round.runes}
          champ={screen.champ}
          pool={screen.round.pool}
          onAgain={screen.round.custom ? () => setScreen({ kind: 'custom', meta: screen.round.meta }) : start}
          onBack={backToSetup}
        />
      )}
    </>
  );
}
