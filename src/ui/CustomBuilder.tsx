import { useMemo, useState, type ReactNode, type Ref } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Meta, type Role, type Side } from '../shared/types';
import { ChampionGrid, type Unavailable } from './ChampionGrid';
import { ChampArt, ChampImage } from './ChampImage';
import { isBlank, matches, sortedByName } from './champions';
import { emptyCustom, encode, get, missing, set, slotKey, slotsOf, withPlayer, type Custom, type Slot } from './customDraft';

export function CustomBuilder({ headingRef, meta, value, badLink, onChange, onFill, onPlay }: {
  headingRef: Ref<HTMLHeadingElement>;
  meta: Meta;
  value: Custom;
  badLink?: boolean; // se abrió con un enlace que no se pudo leer
  onChange: (c: Custom) => void;
  onFill: () => void;
  onPlay: (timed: boolean) => void;
}) {
  const slots = useMemo(() => slotsOf(value), [value]);
  const [activeKey, setActiveKey] = useState<string | null>(() => {
    const empty = slots.find((s) => get(value, s) === null);
    return empty ? slotKey(empty) : null;
  });
  const active = slots.find((s) => slotKey(s) === activeKey) ?? null;
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | null>(null);
  const [copied, setCopied] = useState(''); // el último draft copiado
  const [initial] = useState(value);
  const left = missing(value);

  const unavailable: Unavailable = useMemo(() => new Map(slots.flatMap((s) => {
    const champ = get(value, s);
    return champ ? [[champ, s.kind === 'ban' ? 'banned' : 'picked'] as const] : [];
  })), [slots, value]);
  const sorted = useMemo(() => sortedByName(meta), [meta]);
  // Para un pick, por defecto se ven los del rol de ese lugar.
  const filter = roleFilter ?? (active?.kind === 'pick' ? active.role : null);
  const visible = useMemo(
    () => sorted.filter((c) => (filter === null || playsRole(meta, c, filter)) && matches(meta, c, query)),
    [sorted, meta, filter, query],
  );

  const choose = (champ: ChampId) => {
    if (!active) return;
    const next = set(value, active, champ);
    onChange(next);
    const after = slotsOf(next);
    const i = after.findIndex((s) => slotKey(s) === slotKey(active));
    const empty = [...after.slice(i + 1), ...after.slice(0, i)].find((s) => get(next, s) === null);
    setActiveKey(empty ? slotKey(empty) : null);
    setRoleFilter(null);
    setQuery('');
  };

  const activate = (key: string | null) => {
    setActiveKey(key);
    setRoleFilter(null);
  };
  const current = active && get(value, active);

  const slotButton = (s: Slot, label: string, className: string, content: (champ: ChampId | null, name: string) => ReactNode) => {
    const champ = get(value, s);
    const name = champ ? meta.champions[champ]!.name : '';
    const key = slotKey(s);
    return (
      <button type="button" className={className} aria-pressed={key === activeKey} aria-label={`${label}: ${name || UI.custom.empty}`}
        onClick={() => activate(key)}>
        {content(champ, name)}
      </button>
    );
  };

  // Las mismas piezas que la selección: lo que se arma se ve como lo que se juega.
  const team = (side: Side) => (
    <section className={`team team-${side}`} aria-label={UI.teams[side]}>
      <h2>{UI.teams[side]}</h2>
      <ul className={`bans bans-${side}`} aria-label={UI.bans[side]}>
        {value.bans[side].map((_, i) => (
          <li key={i}>
            {slotButton({ kind: 'ban', side, i }, UI.custom.ban(i + 1), 'ban-slot', (champ) => champ && <ChampImage key={champ} meta={meta} champ={champ} />)}
          </li>
        ))}
      </ul>
      <ul className="custom-picks">
        {ROLES.map((role) => (side === value.side && role === value.role ? (
          <li key={role} className="slot slot-player is-empty">
            <div className="slot-body">
              <span className="slot-portrait" />
              <span className="slot-text"><span className="slot-role">{ROLE_NAMES[role]}</span><span className="slot-name">{UI.yourPick}</span></span>
            </div>
          </li>
        ) : (
          <li key={role} className="slot">
            {slotButton({ kind: 'pick', side, role }, ROLE_NAMES[role], 'slot-body', (champ, name) => (
              <>
                {champ && <ChampArt key={`art-${champ}`} meta={meta} champ={champ} lazy className="slot-art" />}
                <span className="slot-portrait">{champ && <ChampImage key={champ} meta={meta} champ={champ} />}</span>
                <span className="slot-text"><span className="slot-role">{ROLE_NAMES[role]}</span><span className="slot-name">{name || '\u00a0'}</span></span>
              </>
            ))}
          </li>
        )))}
      </ul>
    </section>
  );

  const copy = async () => {
    const url = new URL(window.location.href);
    url.search = `?draft=${encode(value)}`;
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(encode(value));
    } catch {
      window.prompt(UI.custom.copyFallback, url.toString());
    }
  };

  return (
    <main className="custom">
      <div className="custom-head">
        <h1 ref={headingRef} tabIndex={-1}>{UI.custom.title}</h1>
        {badLink && value === initial && <p role="status">{UI.custom.badLink}</p>}
        <div className="custom-player">
          <span className="custom-label" aria-hidden="true">{UI.custom.place}</span>
          <div className="roles" role="group" aria-label={UI.custom.side}>
            {(['blue', 'red'] as const).map((side) => (
              <button key={side} type="button" aria-pressed={value.side === side} onClick={() => onChange(withPlayer(value, side, value.role))}>
                {UI.teams[side]}
              </button>
            ))}
          </div>
          <div className="roles" role="group" aria-label={UI.custom.role}>
            {ROLES.map((role) => (
              <button key={role} type="button" aria-pressed={value.role === role} onClick={() => onChange(withPlayer(value, value.side, role))}>
                {ROLE_NAMES[role]}
              </button>
            ))}
          </div>
        </div>
        <div className="custom-tools">
          <button type="button" className="secondary" onClick={() => { onFill(); activate(null); }} disabled={left === 0}>{UI.custom.fill}</button>
          <button type="button" className="quiet" disabled={left === slots.length} onClick={() => {
            const next = emptyCustom(value.side, value.role);
            onChange(next);
            activate(slotKey(slotsOf(next)[0]!));
          }}>{UI.custom.clear}</button>
          <button type="button" className="quiet" onClick={copy} disabled={left > 0}>{UI.custom.copy}</button>
        </div>
      </div>

      <div className="custom-board">
        {team('blue')}
        <div className="custom-picker">
          <div className={active ? `custom-target team-${active.side}` : 'custom-target'}>
            <p aria-live="polite">
              {active ? (
                <>
                  <strong>{active.kind === 'ban' ? UI.custom.ban(active.i + 1) : ROLE_NAMES[active.role]}</strong>{' '}
                  <span>{UI.custom.ofTeam(UI.teams[active.side])}</span>
                </>
              ) : left > 0 ? UI.custom.pickSlot : UI.custom.complete}
            </p>
            {active && current && (
              <button type="button" className="quiet" onClick={() => onChange(set(value, active, null))}>
                {UI.custom.remove(meta.champions[current]!.name)}
              </button>
            )}
          </div>
          <div className="filters">
            <input type="search" aria-label={UI.search} placeholder={UI.search} autoComplete="off" spellCheck={false}
              value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.repeat || e.nativeEvent.isComposing || isBlank(query)) return;
                const first = visible.find((c) => !unavailable.has(c));
                if (first) choose(first);
              }} />
            <div className="roles" role="group" aria-label={UI.roleFilter}>
              {ROLES.map((r) => (
                <button key={r} type="button" aria-pressed={filter === r} onClick={() => setRoleFilter(r)}>{ROLE_NAMES[r]}</button>
              ))}
              <button type="button" aria-pressed={filter === null} onClick={() => setRoleFilter(null)}>{UI.allRoles}</button>
            </div>
          </div>
          <div className="grid-scroll" inert={active === null}>
            <ChampionGrid champs={visible} meta={meta} unavailable={unavailable} selected={null} empty={UI.noResults}
              onSelect={choose} onPreview={() => {}} />
          </div>
        </div>
        {team('red')}
      </div>

      <div className="custom-actions">
        <div className="custom-progress">
          <span aria-live="polite">{copied === encode(value) ? UI.custom.copied : left > 0 ? UI.custom.left(left) : UI.custom.ready}</span>
          <span className="custom-bar" aria-hidden="true"><span style={{ transform: `scaleX(${1 - left / slots.length})` }} /></span>
        </div>
        <button type="button" className="secondary" onClick={() => onPlay(false)} disabled={left > 0}>{UI.custom.untimed}</button>
        <button type="button" className="primary" onClick={() => onPlay(true)} disabled={left > 0}>{UI.custom.play}</button>
      </div>
    </main>
  );
}
