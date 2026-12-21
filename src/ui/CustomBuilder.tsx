import { useMemo, useState, type Ref } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Meta, type Role, type Side } from '../shared/types';
import { ChampionGrid, type Unavailable } from './ChampionGrid';
import { ChampImage } from './ChampImage';
import { matches, sortedByName } from './champions';
import { emptyCustom, encode, get, missing, set, slotKey, slotsOf, used, withPlayer, type Custom, type Slot } from './customDraft';

export function CustomBuilder({ headingRef, meta, value, onChange, onFill, onPlay }: {
  headingRef: Ref<HTMLHeadingElement>;
  meta: Meta;
  value: Custom;
  onChange: (c: Custom) => void;
  onFill: () => void;
  onPlay: (timed: boolean) => void;
}) {
  const slots = useMemo(() => slotsOf(value), [value]);
  const [activeKey, setActiveKey] = useState<string | null>(() => slotKey(slots.find((s) => get(value, s) === null) ?? slots[0]!));
  const active = slots.find((s) => slotKey(s) === activeKey) ?? null;
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | null>(null);
  const [copied, setCopied] = useState(false);
  const left = missing(value);

  const taken = useMemo(() => used(value), [value]);
  const unavailable: Unavailable = useMemo(() => new Map([...taken].map((c) => [c, 'picked' as const])), [taken]);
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
    setCopied(false);
  };

  const slotButton = (s: Slot, label: string) => {
    const champ = get(value, s);
    const key = slotKey(s);
    const name = champ ? meta.champions[champ]!.name : null;
    return (
      <button
        type="button"
        className={`cslot${key === activeKey ? ' is-active' : ''}${champ ? '' : ' is-empty'}`}
        aria-pressed={key === activeKey}
        aria-label={`${label}: ${name ?? UI.custom.empty}`}
        onClick={() => {
          // Tocar el lugar activo con campeón lo vacía.
          if (key === activeKey && champ) onChange(set(value, s, null));
          setActiveKey(key);
          setRoleFilter(null);
        }}
      >
        <span className="cslot-portrait">{champ && <ChampImage meta={meta} champ={champ} />}</span>
        <span className="cslot-text">
          <span className="cslot-label">{label}</span>
          <span className="cslot-name">{name ?? ''}</span>
        </span>
      </button>
    );
  };

  const team = (side: Side) => (
    <section className={`cteam cteam-${side}`} aria-label={UI.teams[side]}>
      <h2>{UI.teams[side]}</h2>
      <div className="cbans" role="group" aria-label={UI.bans[side]}>
        {[0, 1, 2, 3, 4].map((i) => <div key={i}>{slotButton({ kind: 'ban', side, i }, UI.custom.ban(i + 1))}</div>)}
      </div>
      <ul className="cpicks">
        {ROLES.map((role) => (
          <li key={role}>
            {side === value.side && role === value.role
              ? <span className="cslot is-player"><span className="cslot-text"><span className="cslot-label">{ROLE_NAMES[role]}</span><span className="cslot-name">{UI.yourPick}</span></span></span>
              : slotButton({ kind: 'pick', side, role }, ROLE_NAMES[role])}
          </li>
        ))}
      </ul>
    </section>
  );

  const copy = async () => {
    const url = new URL(window.location.href);
    url.search = `?draft=${encode(value)}`;
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
    } catch {
      window.prompt(UI.custom.copyFallback, url.toString());
    }
  };

  return (
    <main className="custom">
      <div className="custom-head">
        <h1 ref={headingRef} tabIndex={-1}>{UI.custom.title}</h1>
        <p>{UI.custom.intro}</p>
        <div className="custom-player">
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
      </div>

      <div className="custom-board">
        {team('blue')}
        <div className="custom-picker">
          <div className="filters">
            <input type="search" aria-label={UI.search} placeholder={UI.search} autoComplete="off" spellCheck={false}
              value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="roles" role="group" aria-label={UI.roleFilter}>
              {ROLES.map((r) => (
                <button key={r} type="button" aria-pressed={filter === r} onClick={() => setRoleFilter(r)}>{ROLE_NAMES[r]}</button>
              ))}
              <button type="button" aria-pressed={filter === null} onClick={() => setRoleFilter(null)}>{UI.allRoles}</button>
            </div>
          </div>
          <p className="custom-target">{active ? UI.custom.choosing(active.kind === 'ban' ? UI.custom.banOf(UI.teams[active.side]) : `${ROLE_NAMES[active.role]}, ${UI.teams[active.side]}`) : UI.custom.pickSlot}</p>
          <div className="grid-scroll">
            <ChampionGrid champs={visible} meta={meta} unavailable={unavailable} selected={null} empty={UI.noResults}
              onSelect={choose} onPreview={() => {}} />
          </div>
        </div>
        {team('red')}
      </div>

      <div className="custom-actions">
        <button type="button" className="secondary" onClick={onFill} disabled={left === 0}>{UI.custom.fill}</button>
        <button type="button" className="quiet" onClick={() => onChange(emptyCustom(value.side, value.role))}>{UI.custom.clear}</button>
        <span className="custom-left" aria-live="polite">{left > 0 ? UI.custom.left(left) : copied ? UI.custom.copied : ''}</span>
        <button type="button" className="secondary" onClick={copy} disabled={left > 0}>{UI.custom.copy}</button>
        <button type="button" className="secondary" onClick={() => onPlay(false)} disabled={left > 0}>{UI.custom.untimed}</button>
        <button type="button" className="primary" onClick={() => onPlay(true)} disabled={left > 0}>{UI.custom.play}</button>
      </div>
    </main>
  );
}
