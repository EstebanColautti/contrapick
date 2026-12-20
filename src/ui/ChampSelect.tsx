import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side } from '../shared/types';
import { ChampionGrid, type Unavailable } from './ChampionGrid';
import { ChampArt, ChampImage } from './ChampImage';
import { matches, sortedByName } from './champions';
import { sound } from './sound';
import { TeamColumn, type PlayerSlot } from './TeamColumn';
import { useCountdown } from './useCountdown';

const URGENT_SECONDS = 10;

type Filter = Role | 'POOL' | null; // null: todos

function unavailableIn(draft: Draft): Unavailable {
  const out = new Map<ChampId, 'banned' | 'picked'>();
  for (const champ of [...Object.values(draft.blue), ...Object.values(draft.red)]) {
    if (champ) out.set(champ, 'picked');
  }
  for (const champ of [...draft.bans.blue, ...draft.bans.red]) out.set(champ, 'banned');
  return out;
}

function Bans({ side, draft, meta }: { side: Side; draft: Draft; meta: Meta }) {
  return (
    <ul className={`bans bans-${side}`} aria-label={UI.bans[side]}>
      {draft.bans[side].map((champ) => (
        <li key={champ}>
          <ChampImage meta={meta} champ={champ} label={meta.champions[champ]!.name} />
        </li>
      ))}
    </ul>
  );
}

export function ChampSelect({ draft, meta, totalMs, pool, onTogglePool, onDone }: {
  draft: Draft;
  meta: Meta;
  totalMs: number;
  pool: ChampId[]; // el del rol del jugador
  onTogglePool: (champ: ChampId) => void;
  onDone: (champ: ChampId | null) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const done = useRef(false);
  const [ended, setEnded] = useState<'locked' | 'expired' | null>(null);
  const [selected, setSelected] = useState<ChampId | null>(null);
  const [preview, setPreview] = useState<ChampId | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(draft.playerRole);
  const [hideUnavailable, setHideUnavailable] = useState(false);
  const [muted, setMuted] = useState(sound.muted);
  const [announcement, setAnnouncement] = useState('');

  // `done` es un ref para que el primero en llegar, fijar o expirar, cierre el paso al otro en el acto.
  const finish = (how: 'locked' | 'expired'): boolean => {
    if (done.current) return false;
    done.current = true;
    setEnded(how);
    setPreview(null);
    return true;
  };

  const { leftMs, stop } = useCountdown(
    totalMs,
    (left) => {
      if (left > URGENT_SECONDS || left === 0) return;
      setAnnouncement((prev) => prev || UI.secondsLeft(left));
      if (left > 3) sound.tick();
      else sound.urgent();
    },
    () => {
      if (!finish('expired')) return;
      setAnnouncement(UI.timeUp);
      sound.expire();
      onDone(null);
    },
  );

  const lock = () => {
    if (selected === null || !finish('locked')) return;
    stop();
    sound.unlock();
    sound.lock();
    onDone(selected);
  };

  const select = useCallback((champ: ChampId) => {
    if (!done.current) setSelected(champ);
  }, []);
  const showPreview = useCallback((champ: ChampId | null) => {
    if (!done.current) setPreview(champ);
  }, []);

  // Con el foco en la raíz, Enter llega al manejador aunque no haya ningún control enfocado.
  useEffect(() => root.current?.focus({ preventScroll: true }), []);

  const unavailable = useMemo(() => unavailableIn(draft), [draft]);
  const sorted = useMemo(() => sortedByName(meta), [meta]);
  const visible = useMemo(() => {
    const inFilter = (c: ChampId) =>
      filter === null || (filter === 'POOL' ? pool.includes(c) : playsRole(meta, c, filter));
    return sorted.filter((c) =>
      inFilter(c) && !(hideUnavailable && unavailable.has(c)) && matches(meta, c, query));
  }, [sorted, meta, query, filter, pool, hideUnavailable, unavailable]);
  const poolEmpty = filter === 'POOL' && !sorted.some((c) => pool.includes(c));

  const togglePool = useCallback((champ: ChampId) => {
    onTogglePool(champ);
    if (filter !== 'POOL') return;
    // Al quitarla con este filtro, la fila desaparece con el foco y la vista previa dentro.
    setPreview(null);
    root.current?.focus({ preventScroll: true });
  }, [onTogglePool, filter]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.repeat || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return; // lo maneja el clic nativo
    if (selected !== null) {
      lock();
    } else if (target.matches('input[type="search"]')) {
      const first = visible.find((c) => !unavailable.has(c));
      if (first) select(first);
    }
  };

  // Tras elegir con el mouse el foco no queda en el botón, así Enter fija en vez de volver a elegir.
  const keepFocusOnRoot = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    root.current?.focus({ preventScroll: true });
  };

  const seconds = Math.ceil(leftMs / 1000);
  const shown = selected ?? preview;
  const slotState = ended === 'locked' ? 'locked' : selected ? 'selected' : 'preview';
  const player = useMemo<PlayerSlot>(
    () => ({ role: draft.playerRole, champ: shown, state: slotState }),
    [draft, shown, slotState],
  );
  const filters: [Filter, string][] = [
    ...ROLES.map((r): [Filter, string] => [r, ROLE_NAMES[r]]),
    [null, UI.allRoles],
    ['POOL', UI.myPool],
  ];

  return (
    <section
      ref={root}
      className={seconds <= URGENT_SECONDS ? 'select is-urgent' : 'select'}
      aria-label={UI.champSelect}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="select-top">
        <Bans side="blue" draft={draft} meta={meta} />
        <div className="clock">
          <span className="clock-number" role="timer" aria-label={UI.timeLeft}>{seconds}</span>
          <span className="clock-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${leftMs / totalMs})` }} />
          </span>
          <button
            type="button"
            className="mute"
            aria-label={UI.mute}
            aria-pressed={muted}
            title={UI.mute}
            onClick={() => {
              sound.setMuted(!muted);
              setMuted(!muted);
            }}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M3 9v6h4l6 5V4L7 9z" fill="currentColor" />
              <path d={muted ? 'M16 9l6 6M22 9l-6 6' : 'M16 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13'} />
            </svg>
          </button>
        </div>
        <Bans side="red" draft={draft} meta={meta} />
        <p className="visually-hidden" aria-live="polite">{announcement}</p>
      </header>

      <TeamColumn side="blue" team={draft.blue} meta={meta} player={draft.playerSide === 'blue' ? player : null} />

      <div className="picker" inert={ended !== null}>
        {shown && <ChampArt key={shown} meta={meta} champ={shown} className="picker-art" />}
        <div className="filters">
          <input
            type="search"
            aria-label={UI.search}
            placeholder={UI.search}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPreview(null);
            }}
          />
          <div className="roles" role="group" aria-label={UI.roleFilter}>
            {filters.map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  setPreview(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={hideUnavailable} onChange={(e) => setHideUnavailable(e.target.checked)} />
            {UI.hideUnavailable}
          </label>
        </div>
        <div className="grid-scroll" onMouseDown={keepFocusOnRoot}>
          <ChampionGrid
            champs={visible}
            meta={meta}
            unavailable={unavailable}
            selected={selected}
            pool={pool}
            poolRole={draft.playerRole}
            empty={poolEmpty ? UI.poolEmpty(ROLE_NAMES[draft.playerRole]) : UI.noResults}
            onSelect={select}
            onPreview={showPreview}
            onTogglePool={togglePool}
          />
        </div>
      </div>

      <TeamColumn side="red" team={draft.red} meta={meta} player={draft.playerSide === 'red' ? player : null} />

      <div className="lock-bar">
        <button type="button" className="lock" disabled={selected === null || ended !== null} onClick={lock}>
          {UI.lock}
        </button>
      </div>
    </section>
  );
}
