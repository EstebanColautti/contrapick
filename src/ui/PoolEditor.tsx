import { useMemo, useState, type Ref } from 'react';
import { playsRole } from '../engine/roles';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Meta, type Role } from '../shared/types';
import { ChampImage } from './ChampImage';
import { matches, sortedByName } from './champions';
import type { Pool } from './pool';
import { StarIcon } from './StarIcon';

export function PoolEditor({ headingRef, meta, pool, onToggle, onBack }: {
  headingRef: Ref<HTMLHeadingElement>;
  meta: Meta;
  pool: Pool;
  onToggle: (role: Role, champ: ChampId) => void;
  onBack: () => void;
}) {
  // `kept`: los que ya estaban en el pool se ven aunque no se jueguen en el rol, y siguen a la vista al desmarcarlos.
  const [view, setView] = useState({ role: ROLES[0]!, all: false, kept: pool });
  const [query, setQuery] = useState('');
  const { role, all, kept } = view;

  const sorted = useMemo(() => sortedByName(meta), [meta]);
  const visible = useMemo(() => {
    const ofRole = (c: ChampId) => playsRole(meta, c, role) || kept[role].includes(c);
    const rest = all ? sorted.filter((c) => !ofRole(c)) : [];
    return [...sorted.filter(ofRole), ...rest].filter((c) => matches(meta, c, query));
  }, [sorted, meta, role, all, kept, query]);

  return (
    <main className="pool-editor">
      <div className="pool-head">
        <h1 ref={headingRef} tabIndex={-1}>{UI.myPool}</h1>
        <button type="button" className="quiet" onClick={onBack}>{UI.poolBack}</button>
      </div>
      <p>{UI.poolIntro}</p>
      <div className="filters">
        <div className="roles" role="group" aria-label={UI.poolRole}>
          {ROLES.map((r) => {
            const count = sorted.filter((c) => pool[r].includes(c)).length;
            return (
              <button key={r} type="button" aria-pressed={r === role} onClick={() => setView({ role: r, all, kept: pool })}>
                {ROLE_NAMES[r]} {count}{' '}
                <span className="visually-hidden">{UI.poolCount(count)}</span>
              </button>
            );
          })}
        </div>
        <input
          type="search"
          aria-label={UI.search}
          placeholder={UI.search}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setView({ role, all: e.target.checked, kept: pool })} />
          {UI.allRoles}
        </label>
      </div>
      <div className="grid-scroll">
        {visible.length === 0 ? <p className="grid-empty">{UI.noResults}</p> : (
          <ul className="grid" aria-label={UI.champions}>
            {visible.map((champ) => {
              const marked = pool[role].includes(champ);
              return (
                <li key={champ}>
                  <button type="button" className="champ champ-pool" aria-pressed={marked} onClick={() => onToggle(role, champ)}>
                    <span className="champ-portrait">
                      <ChampImage meta={meta} champ={champ} />
                      {marked && <StarIcon />}
                    </span>
                    <span className="champ-name">{meta.champions[champ]!.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
