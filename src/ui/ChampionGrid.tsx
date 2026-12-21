import { memo } from 'react';
import { ROLE_NAMES, UI } from '../i18n/es';
import type { ChampId, Meta, Role } from '../shared/types';
import { ChampImage } from './ChampImage';
import { StarIcon } from './StarIcon';

export type Unavailable = ReadonlyMap<ChampId, 'banned' | 'picked'>;

export const ChampionGrid = memo(function ChampionGrid({ champs, meta, unavailable, selected, pool, poolRole, empty, onSelect, onPreview, onTogglePool }: {
  champs: ChampId[];
  meta: Meta;
  unavailable: Unavailable;
  selected: ChampId | null;
  pool?: ChampId[];
  poolRole?: Role;
  empty: string;
  onSelect: (champ: ChampId) => void;
  onPreview: (champ: ChampId | null) => void;
  onTogglePool?: (champ: ChampId) => void; // sin esto no hay estrella de pool
}) {
  if (champs.length === 0) return <p className="grid-empty">{empty}</p>;
  return (
    <ul className="grid" aria-label={UI.champions}>
      {champs.map((champ) => {
        const name = meta.champions[champ]!.name;
        const reason = unavailable.get(champ);
        return (
          <li key={champ} onMouseEnter={() => onPreview(reason ? null : champ)} onMouseLeave={() => onPreview(null)}>
            <button
              type="button"
              className={reason ? `champ is-${reason}` : 'champ'}
              disabled={reason !== undefined}
              aria-pressed={champ === selected}
              aria-label={reason && `${name}, ${UI.unavailable[reason]}`}
              onClick={() => onSelect(champ)}
              onFocus={() => onPreview(champ)}
              onBlur={() => onPreview(null)}
            >
              <span className="champ-portrait">
                <ChampImage meta={meta} champ={champ} />
                {reason && <span className="champ-reason">{UI.unavailable[reason]}</span>}
              </span>
              <span className="champ-name">{name}</span>
            </button>
            {onTogglePool && poolRole && <button
              type="button"
              className="star"
              aria-pressed={pool?.includes(champ) ?? false}
              aria-label={UI.poolStar(name, ROLE_NAMES[poolRole])}
              onClick={() => onTogglePool(champ)}
            >
              <StarIcon />
            </button>}
          </li>
        );
      })}
    </ul>
  );
});
