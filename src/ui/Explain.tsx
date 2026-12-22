import { Fragment } from 'react';
import type { Explanation, Line } from '../engine/explain';
import { UI } from '../i18n/es';
import type { ChampId, Meta } from '../shared/types';
import { Rich } from './Rich';

const CONS_FIRST_BELOW = 2.5;

const signed = (points: number): string =>
  (points < 0 ? '−' : '+') + Math.abs(points).toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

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
              {lines.map((line, i) => (
                <dd key={i} className={line.points === undefined ? tone : `${tone} scored`}>
                  {line.points !== undefined && <><b className="points">{signed(line.points)}</b>{' '}</>}
                  <Rich parts={line.parts} meta={meta} champ={champ} />
                  {line.why && <span className="why"><Rich parts={[line.why]} meta={meta} champ={champ} /></span>}
                </dd>
              ))}
            </Fragment>
          ))}
        </dl>
      )}
      {note && <p className="note">{note}</p>}
    </div>
  );
}
