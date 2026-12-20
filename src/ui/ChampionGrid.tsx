import { memo } from 'react';
import { UI } from '../i18n/es';
import type { ChampId, Meta } from '../shared/types';
import { ChampImage } from './ChampImage';

export type Unavailable = ReadonlyMap<ChampId, 'banned' | 'picked'>;

export const ChampionGrid = memo(function ChampionGrid({ champs, meta, unavailable, selected, onSelect, onPreview }: {
  champs: ChampId[];
  meta: Meta;
  unavailable: Unavailable;
  selected: ChampId | null;
  onSelect: (champ: ChampId) => void;
  onPreview: (champ: ChampId | null) => void;
}) {
  if (champs.length === 0) return <p className="grid-empty">{UI.noResults}</p>;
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
          </li>
        );
      })}
    </ul>
  );
});
