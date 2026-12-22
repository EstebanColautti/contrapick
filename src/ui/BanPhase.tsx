import { useMemo, useRef, useState, type Ref } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Meta, type Role, type Side } from '../shared/types';
import { ChampionGrid, type Unavailable } from './ChampionGrid';
import { matches, onEnter, sortedByName } from './champions';
import { sound } from './sound';
import { useCountdown } from './useCountdown';

const BAN_SECONDS = 30;
const NONE: Unavailable = new Map();

/** Fase de bans: el jugador elige uno; los otros nueve los pone el generador. Sin elegir a tiempo, no banea. */
export function BanPhase({ headingRef, meta, role, side, onDone }: {
  headingRef: Ref<HTMLHeadingElement>;
  meta: Meta;
  role: Role;
  side: Side;
  onDone: (ban: ChampId | null) => void;
}) {
  const [selected, setSelected] = useState<ChampId | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Role | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const done = useRef(false);
  const sorted = useMemo(() => sortedByName(meta), [meta]);
  const visible = useMemo(
    () => sorted.filter((c) => (filter === null || playsRole(meta, c, filter)) && matches(meta, c, query)),
    [sorted, meta, filter, query],
  );

  const finish = (ban: ChampId | null) => {
    if (done.current) return;
    done.current = true;
    stop();
    if (ban) sound.ban();
    onDone(ban);
  };

  const { leftMs, stop } = useCountdown(
    BAN_SECONDS * 1000,
    (left) => {
      if (left > 10 || left === 0) return;
      setAnnouncement((prev) => prev || UI.secondsLeft(left));
      if (left > 3) sound.tick();
      else sound.urgent();
    },
    () => finish(null),
  );

  const select = (champ: ChampId) => {
    if (!done.current) setSelected(champ);
  };

  return (
    <main
      className={`ban-phase team-${side}`}
      onKeyDown={(e) => onEnter(e, { query, visible, first: visible[0], selected, select, confirm: () => finish(selected) })}
    >
      <header className="ban-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>{UI.ownBan.title}</h1>
          <p>{UI.ownBan.intro(ROLE_NAMES[role], UI.teams[side])}</p>
        </div>
        <div className="clock">
          <span className="clock-number" role="timer" aria-label={UI.timeLeft}>{Math.ceil(leftMs / 1000)}</span>
          <span className="clock-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${leftMs / (BAN_SECONDS * 1000)})` }} />
          </span>
        </div>
        <p className="visually-hidden" aria-live="polite">{announcement}</p>
      </header>
      <div className="filters">
        <input type="search" aria-label={UI.search} placeholder={UI.search} autoComplete="off" spellCheck={false}
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="roles" role="group" aria-label={UI.roleFilter}>
          {ROLES.map((r) => (
            <button key={r} type="button" aria-pressed={filter === r} onClick={() => setFilter(r)}>{ROLE_NAMES[r]}</button>
          ))}
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>{UI.allRoles}</button>
        </div>
      </div>
      <div className="grid-scroll">
        <ChampionGrid champs={visible} meta={meta} unavailable={NONE} selected={selected} empty={UI.noResults}
          onSelect={select} onPreview={(c) => c && sound.hover()} />
      </div>
      <div className="ban-actions">
        <button type="button" className="quiet" onClick={() => finish(null)}>{UI.ownBan.none}</button>
        <button type="button" className="primary ban-lock" disabled={selected === null} onClick={() => finish(selected)}>
          {selected ? UI.ownBan.lockNamed(meta.champions[selected]!.name) : UI.ownBan.lock}
        </button>
      </div>
    </main>
  );
}
