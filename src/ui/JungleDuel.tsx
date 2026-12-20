import { JUNGLE_TEXTS, UI } from '../i18n/es';
import { JUNGLE_STATS, type ChampId, type Draft, type JungleStat, type Meta } from '../shared/types';

const shown = (stat: JungleStat, v: number): string => {
  if (stat === 'presence') return `${Math.round(v * 100)}\u00a0%`;
  const digits = stat === 'clear' ? 0 : 1;
  return v.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** Promedios del pick contra los del jungla rival. */
export function JungleDuel({ draft, meta, champ }: { draft: Draft; meta: Meta; champ: ChampId }) {
  if (draft.playerRole !== 'JUNGLE') return null;
  const rival = draft[draft.playerSide === 'blue' ? 'red' : 'blue'].JUNGLE;
  const own = meta.jungle[champ];
  const other = rival === null ? undefined : meta.jungle[rival];
  if (!own || !other) return null;
  return (
    <table className="duel">
      <caption>{UI.jungleDuel}</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">{meta.champions[champ]!.name}</th>
          <th scope="col">{meta.champions[rival!]!.name}</th>
        </tr>
      </thead>
      <tbody>
        {JUNGLE_STATS.map((stat) => {
          const a = shown(stat, own[stat]);
          const b = shown(stat, other[stat]);
          const wins = (x: number, y: number) => (a !== b && x > y ? 'wins' : undefined);
          return (
            <tr key={stat}>
              <th scope="row">{JUNGLE_TEXTS[stat].name} <span>{JUNGLE_TEXTS[stat].detail}</span></th>
              <td className={wins(own[stat], other[stat])}>{a}</td>
              <td className={wins(other[stat], own[stat])}>{b}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
