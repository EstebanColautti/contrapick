import type { CSSProperties } from 'react';
import { gamePlan, PHASES } from '../engine/gameplan';
import { PHASE_NAMES, STYLE_NAMES, UI } from '../i18n/es';
import type { ChampId, Draft, Meta } from '../shared/types';

/** Lectura del draft para el pick: estilo de cada equipo, quién pega más en cada fase y su papel. */
export function GamePlanView({ draft, meta, champ }: { draft: Draft; meta: Meta; champ: ChampId }) {
  const plan = gamePlan(draft, meta, champ);
  const enemySide = draft.playerSide === 'blue' ? 'red' : 'blue';
  const colors = { '--ally': `var(--${draft.playerSide})`, '--enemy': `var(--${enemySide})` } as CSSProperties;
  return (
    <section className="gameplan" aria-labelledby="plan-title" style={colors}>
      <h3 id="plan-title">{UI.planTitle}</h3>
      <div className="plan-teams">
        <p className="plan-team plan-ally">
          <span>{UI.planAlly}</span>
          <strong>{plan.ally.style ? STYLE_NAMES[plan.ally.style] : UI.planNone}</strong>
        </p>
        <p className="plan-team plan-enemy">
          <span>{UI.planEnemy}</span>
          <strong>{plan.enemy.style ? STYLE_NAMES[plan.enemy.style] : UI.planNone}</strong>
        </p>
      </div>
      <ol className="phases" aria-label={UI.planPhases}>
        {PHASES.map((p) => (
          <li key={p} className={`phase edge-${plan.phases[p]}`}>
            <span>{PHASE_NAMES[p]}</span>
            <strong>{UI.planEdge[plan.phases[p]]}</strong>
          </li>
        ))}
      </ol>
      <p className="phase-source">{plan.measured ? UI.planMeasured : UI.planTheory}</p>
      {plan.lines.length > 0 && (
        <ul className="plan-lines">
          {plan.lines.map((l) => <li key={l.text} className={`tone-${l.tone}`}>{l.text}</li>)}
        </ul>
      )}
    </section>
  );
}
