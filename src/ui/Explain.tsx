import { Fragment } from 'react';
import type { Explanation, Line } from '../engine/explain';
import type { RuleHit, RuleId } from '../engine/rules';
import { UI } from '../i18n/es';
import type { ChampId, Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { Rich } from './Rich';
import { StatIcon, type Stat } from './StatIcon';

const CONS_FIRST_BELOW = 2.5;

export const signed = (points: number): string =>
  (points < 0 ? '−' : '+') + Math.abs(points).toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** El símbolo de cada regla; las de daño muestran el tipo que se compensa o que sobra. */
const RULE_ICONS: Record<RuleId, Stat | ((hit: RuleHit) => Stat)> = {
  dmgBalance: ({ dmg, points }) => (dmg === 'AD' === points > 0 ? 'ap' : 'ad'),
  frontline: 'armor',
  engage: 'engage',
  peel: 'shield',
  enemyDmg: ({ dmg }) => (dmg === 'AD' ? 'armor' : 'mr'),
  enemyHeal: 'heal',
  enemyShields: 'shield',
  enemyTanks: 'health',
  enemyDive: 'dive',
  enemyPoke: 'poke',
};

/** De quién o de qué habla la razón. */
function Subject({ line: { champ, ally, hit }, meta }: { line: Line; meta: Meta }) {
  if (champ !== undefined) {
    return <span className={`subject ${ally ? 'is-ally' : 'is-enemy'}`}><ChampImage meta={meta} champ={champ} label={meta.champions[champ]?.name ?? champ} /></span>;
  }
  const icon = hit && RULE_ICONS[hit.rule];
  return <span className="subject"><StatIcon stat={typeof icon === 'function' ? icon(hit!) : icon ?? 'alert'} /></span>;
}

export function Explain({ explanation, meta, champ, grade = 5 }: {
  explanation: Explanation;
  meta: Meta;
  champ: ChampId;
  grade?: number;
}) {
  const { plan, pros, cons, note } = explanation;
  const groups: [string, string, Line[]][] = [[UI.pros, 'tone-good', pros], [UI.cons, 'tone-bad', cons]];
  if (grade < CONS_FIRST_BELOW) groups.reverse();
  const shown = groups.filter(([, , lines]) => lines.length > 0);
  return (
    <div className="explain">
      {plan && <p className="plan"><Rich parts={plan} meta={meta} champ={champ} /></p>}
      {shown.length > 0 && (
        <dl className="reasons">
          {shown.map(([label, tone, lines]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              {lines.map((line, i) => {
                const { parts, body = [], why, points } = line;
                // Solo una frase: es un consejo.
                if (line.champ === undefined && points === undefined) return <dd key={i} className={`${tone} tip`}><Rich parts={parts} meta={meta} champ={champ} /></dd>;
                const text = [...body, ...(why ? [' ', ...why] : [])];
                return (
                  <dd key={i} className={`${tone} reason`}>
                    <Subject line={line} meta={meta} />
                    <p className="reason-title"><Rich parts={parts} meta={meta} champ={champ} /></p>
                    {points !== undefined && <b className="points">{signed(points)}</b>}
                    {text.length > 0 && <p className="reason-text"><Rich parts={text} meta={meta} champ={champ} /></p>}
                  </dd>
                );
              })}
            </Fragment>
          ))}
        </dl>
      )}
      {note && <p className="note">{note}</p>}
    </div>
  );
}
