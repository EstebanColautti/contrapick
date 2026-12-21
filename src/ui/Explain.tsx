import { Fragment, type ReactNode } from 'react';
import type { Explanation, Line, Part } from '../engine/explain';
import { UI } from '../i18n/es';
import type { ChampId, Meta } from '../shared/types';
import { AbilityIcon } from './AbilityIcon';

const CONS_FIRST_BELOW = 2.5;

// Un ícono puede quedar separado de la coma o el paréntesis que lo toca: cada palabra con íconos va en un bloque sin cortes.
function Rich({ parts, meta, champ }: { parts: Part[]; meta: Meta; champ: ChampId }) {
  const words: { nodes: ReactNode[]; hasIcon: boolean }[] = [{ nodes: [], hasIcon: false }];
  for (const part of parts) {
    if (typeof part !== 'string') {
      const word = words.at(-1)!;
      word.nodes.push(<AbilityIcon key={word.nodes.length} meta={meta} champ={champ} ability={part.ability} />);
      word.hasIcon = true;
      continue;
    }
    part.replaceAll(' %', '\u00a0%').split(/( +)/).forEach((text, i) => {
      if (i % 2 === 1) words.push({ nodes: [text], hasIcon: false }, { nodes: [], hasIcon: false });
      else if (text) words.at(-1)!.nodes.push(text);
    });
  }
  return words.map(({ nodes, hasIcon }, i) =>
    (hasIcon ? <span key={i} className="keep">{nodes}</span> : <Fragment key={i}>{nodes}</Fragment>));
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
              {lines.map((line, i) => (
                <dd key={i} className={tone}>
                  <Rich parts={line.parts} meta={meta} champ={champ} />
                  {line.why && <span className="why">{line.why}</span>}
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
