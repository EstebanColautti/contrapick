import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side } from '../shared/types';
import { ChampionGrid, type Unavailable } from './ChampionGrid';
import { ChampArt, ChampImage } from './ChampImage';
import { matches, sortedByName } from './champions';
import { music, sound } from './sound';
import { TeamColumn, type PlayerSlot } from './TeamColumn';
import { useCountdown } from './useCountdown';

const URGENT_SECONDS = 10;
// Antes del reloj, como en el juego: los 10 bans aparecen uno a uno al centro, se reparten juntos a sus filas
// y luego se revelan los 9 picks; unos 12 s en total.
export const BAN_STEP_MS = 900; // cada ban aparece en el centro y ahí se queda
export const SPREAD_MS = 1600; // con los 10 a la vista, se sostienen y se reparten a sus filas
export const PICK_STEP_MS = 150;
const BAN_COUNT = 10;

/** Orden de revelado de los picks: alterna equipos por rol, sin el slot del jugador. */
function pickOrder(draft: Draft): [Side, Role][] {
  return ROLES.flatMap((r): [Side, Role][] => [['blue', r], ['red', r]])
    .filter(([side, r]) => !(side === draft.playerSide && r === draft.playerRole));
}

type Filter = Role | 'POOL' | null; // null: todos

function unavailableIn(draft: Draft): Unavailable {
  const out = new Map<ChampId, 'banned' | 'picked'>();
  for (const champ of [...Object.values(draft.blue), ...Object.values(draft.red)]) {
    if (champ) out.set(champ, 'picked');
  }
  for (const champ of [...draft.bans.blue, ...draft.bans.red]) out.set(champ, 'banned');
  return out;
}

function Bans({ side, draft, meta, shown }: { side: Side; draft: Draft; meta: Meta; shown: number }) {
  return (
    <ul className={`bans bans-${side}`} aria-label={UI.bans[side]}>
      {draft.bans[side].map((champ, i) => (
        <li key={champ}>
          {i < shown && <ChampImage meta={meta} champ={champ} label={meta.champions[champ]!.name} />}
        </li>
      ))}
    </ul>
  );
}

export function ChampSelect({ draft, meta, totalMs, pool, onTogglePool, onDone, intro = false }: {
  draft: Draft;
  meta: Meta;
  totalMs: number;
  intro?: boolean; // revelar bans y picks antes de que corra el reloj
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
  const order = useMemo(() => pickOrder(draft), [draft]);
  const steps = BAN_COUNT + 1 + order.length; // el paso BAN_COUNT es el reparto
  const [step, setStep] = useState(intro ? 0 : steps);
  const sounded = useRef(-1);
  const revealing = step < steps;

  useEffect(() => {
    if (!revealing) return;
    // StrictMode repite el efecto al montar: cada paso suena una sola vez.
    const fresh = sounded.current !== step;
    sounded.current = step;
    if (fresh && step === 0) sound.banIntro();
    if (fresh && step < BAN_COUNT) {
      const side: Side = step % 2 === 0 ? 'blue' : 'red';
      sound.ban(side === draft.playerSide, draft.bans[side][Math.floor(step / 2)]); // al aparecer
    }
    if (fresh && step === BAN_COUNT) {
      sound.bansLocked();
      music.toPicks();
    }
    const id = setTimeout(() => {
      if (step > BAN_COUNT) sound.reveal(order[step - BAN_COUNT - 1]?.[0] === 'blue');
      if (step + 1 === steps) sound.yourTurn();
      setStep(step + 1);
    }, step < BAN_COUNT ? BAN_STEP_MS : step === BAN_COUNT ? SPREAD_MS : PICK_STEP_MS);
    return () => clearTimeout(id);
  }, [step, revealing, steps, order, draft]);
  // Orden de los bans: azul y rojo alternan. Hasta el reparto viven en el centro; después, en sus filas.
  const onStage = step <= BAN_COUNT && revealing;
  const staged = (side: Side, i: number) => i * 2 + (side === 'blue' ? 0 : 1) <= step;
  const bansShown = () => (step > BAN_COUNT ? 5 : 0);
  const hidden = useMemo(() => {
    const out: Record<Side, Set<Role>> = { blue: new Set(), red: new Set() };
    order.slice(Math.max(0, step - BAN_COUNT - 1)).forEach(([side, r]) => out[side].add(r));
    return out;
  }, [order, step]);

  // `done` es un ref para que el primero en llegar, fijar o expirar, cierre el paso al otro en el acto.
  const finish = (how: 'locked' | 'expired'): boolean => {
    if (done.current) return false;
    done.current = true;
    music.stop();
    setEnded(how);
    setPreview(null);
    return true;
  };

  const { leftMs, stop } = useCountdown(
    totalMs,
    (left) => {
      music.level(left);
      if (left > URGENT_SECONDS || left === 0) return;
      music.urgent(true);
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
    !revealing,
  );

  const lock = () => {
    if (selected === null || !finish('locked')) return;
    stop();
    sound.unlock();
    sound.lock(selected);
    onDone(selected);
  };

  const select = useCallback((champ: ChampId) => {
    if (!done.current) setSelected(champ);
  }, []);
  const showPreview = useCallback((champ: ChampId | null) => {
    if (done.current) return;
    if (champ) sound.hover();
    setPreview(champ);
  }, []);

  // Música desde que se abre la selección hasta fijar, expirar o salir.
  useEffect(() => {
    music.start(intro ? 'bans' : 'picks');
    return () => music.stop();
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
      className={revealing ? 'select is-revealing' : seconds <= URGENT_SECONDS ? 'select is-urgent' : 'select'}
      aria-label={UI.champSelect}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="select-top">
        <Bans side="blue" draft={draft} meta={meta} shown={bansShown()} />
        <div className="clock">
          <span className="clock-number" role="timer" aria-label={UI.timeLeft}>{Number.isFinite(totalMs) ? seconds : UI.noClock}</span>
          {revealing ? (
            <button type="button" className="skip" onClick={() => setStep(steps)}>
              <span className="skip-phase">{step <= BAN_COUNT ? UI.banPhase : UI.pickPhase}</span>
              {UI.skip}
            </button>
          ) : Number.isFinite(totalMs) && (
            <span className="clock-bar" aria-hidden="true">
              <span style={{ transform: `scaleX(${leftMs / totalMs})` }} />
            </span>
          )}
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
        <Bans side="red" draft={draft} meta={meta} shown={bansShown()} />
        <p className="visually-hidden" aria-live="polite">{announcement}</p>
      </header>

      {onStage && (
        <div className={step === BAN_COUNT ? 'ban-stage is-spreading' : 'ban-stage'} aria-hidden="true">
          {(['blue', 'red'] as const).map((side) => (
            <div key={side} className={`stage-team stage-${side}`}>
              <span className="stage-label">{UI.teams[side]}</span>
              <ul>
                {draft.bans[side].map((champ, i) => (
                  <li key={champ}>
                    {staged(side, i) && (
                      <div className="stage-card">
                        <ChampArt meta={meta} champ={champ} kind="loading" className="stage-art" />
                        <span className="stage-name">{meta.champions[champ]!.name}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <TeamColumn side="blue" team={draft.blue} meta={meta} player={draft.playerSide === 'blue' ? player : null} hidden={hidden.blue} />

      <div className="picker" inert={ended !== null || revealing}>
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

      <TeamColumn side="red" team={draft.red} meta={meta} player={draft.playerSide === 'red' ? player : null} hidden={hidden.red} />

      <div className="lock-bar">
        <button type="button" className="lock" onMouseEnter={() => sound.lockHover()} disabled={selected === null || ended !== null || revealing} onClick={lock}>
          {UI.lock}
        </button>
      </div>
    </section>
  );
}
