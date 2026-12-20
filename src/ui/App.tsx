import { useEffect, useRef, useState } from 'react';
import { eligibleCount, generateDraft } from '../engine/draft';
import { mulberry32 } from '../engine/rng';
import { scoreDraft, type Ranking } from '../engine/score';
import { UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role } from '../shared/types';
import { ChampSelect } from './ChampSelect';
import { Footer } from './Footer';
import { loadMeta, loadRole, NoDataError } from './loadData';
import { Result } from './Result';
import { Setup, type RoleChoice, type Seconds } from './Setup';
import { sound } from './sound';

const LOCKED_PAUSE_MS = 900; // para que se vea el campeón fijado

interface Round {
  id: number;
  meta: Meta;
  draft: Draft;
  ranking: Ranking;
}

type Screen =
  | { kind: 'setup' | 'loading' | 'noData' }
  | { kind: 'pick'; round: Round }
  | { kind: 'result'; round: Round; champ: ChampId | null };

function seedFromUrl(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get('seed')?.trim();
  const seed = raw ? Number(raw) : NaN;
  return Number.isInteger(seed) ? seed : undefined;
}

export function App({ seed }: { seed?: number }) {
  const [rng] = useState(() => mulberry32(seed ?? seedFromUrl() ?? Date.now()));
  const [choice, setChoice] = useState<RoleChoice>('RANDOM');
  const [seconds, setSeconds] = useState<Seconds>(30);
  const [screen, setScreen] = useState<Screen>({ kind: 'setup' });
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

  const start = async () => {
    const id = ++runId.current;
    const left = () => id !== runId.current;
    sound.unlock();
    setScreen({ kind: 'loading' });
    let next: Screen;
    try {
      const meta = await loadMeta();
      if (left()) return;
      const roles = ROLES.filter((r) => eligibleCount(meta, r) >= 1);
      const role: Role | undefined = choice === 'RANDOM'
        ? roles[Math.floor(rng() * roles.length)]
        : roles.find((r) => r === choice);
      if (!role) throw new NoDataError();
      const data = await loadRole(role);
      if (left()) return;
      const draft = generateDraft(meta, rng, role);
      const ranking = scoreDraft(draft, meta, data);
      if (!ranking) throw new NoDataError();
      next = { kind: 'pick', round: { id, meta, draft, ranking } };
    } catch (error) {
      if (left()) return;
      if (!(error instanceof NoDataError)) console.error(error);
      next = { kind: 'noData' };
    }
    setScreen(next);
  };

  const backToSetup = () => {
    cancel();
    setScreen({ kind: 'setup' });
  };

  const back = <button type="button" className="quiet" onClick={backToSetup}>{UI.backToSetup}</button>;

  return (
    <>
      {screen.kind === 'setup' && (
        <Setup
          headingRef={heading}
          role={choice}
          seconds={seconds}
          onRole={setChoice}
          onSeconds={setSeconds}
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
          <button type="button" className="primary" onClick={start}>{UI.retry}</button>
          {back}
        </main>
      )}
      {screen.kind === 'pick' && (
        <ChampSelect
          key={screen.round.id}
          draft={screen.round.draft}
          meta={screen.round.meta}
          totalMs={seconds * 1000}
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
          champ={screen.champ}
          onAgain={start}
          onBack={backToSetup}
        />
      )}
      <Footer />
    </>
  );
}
