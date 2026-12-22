import { useId, useState } from 'react';
import type { Ranking } from '../engine/score';
import { UI } from '../i18n/es';
import type { ChampId, Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { matches } from './champions';

const MAX = 6;

/** Busca entre todos los campeones libres del draft, jueguen o no el rol. */
export function CompareSearch({ meta, ranking, exclude, onSelect }: {
  meta: Meta; ranking: Ranking; exclude: ChampId; onSelect: (champ: ChampId) => void;
}) {
  const [query, setQuery] = useState('');
  const list = useId();
  const inRole = new Set(ranking.eligible.map((c) => c.champ));
  const typed = query.trim() !== '';
  const starts = (champ: ChampId) => meta.champions[champ]!.name.toLowerCase().startsWith(query.trim().toLowerCase());
  const found = typed
    ? [...ranking.all.keys()].filter((c) => c !== exclude && matches(meta, c, query)).sort((a, b) => Number(starts(b)) - Number(starts(a))).slice(0, MAX)
    : [];
  const select = (champ: ChampId) => {
    setQuery('');
    onSelect(champ);
  };
  return (
    <div className="compare" onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}>
      <input
        type="search"
        value={query}
        placeholder={UI.compare.search}
        aria-label={UI.compare.search}
        aria-controls={typed ? list : undefined}
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && found[0]) select(found[0]);
        }}
      />
      {typed && (
        <div className="compare-results" id={list}>
          {found.length > 0 ? (
            <ul aria-label={UI.compare.results}>
              {found.map((c) => (
                <li key={c}>
                  <button type="button" onClick={() => select(c)}>
                    <ChampImage meta={meta} champ={c} />
                    <span>{meta.champions[c]!.name}</span>
                    {!inRole.has(c) && <small>{UI.compare.offRole}</small>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status">{UI.compare.none}</p>}
        </div>
      )}
    </div>
  );
}
