import type { CSSProperties } from 'react';
import { gamePlan, PHASES, type TeamRead } from '../engine/gameplan';
import { PHASE_NAMES, PLAN_TEXTS, STYLE_NAMES, UI } from '../i18n/es';
import type { ChampId, Draft, Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { Rich } from './Rich';

const FULL_BAR = 8; // puntos de ventaja que llenan media barra

function Team({ label, side, read, meta }: { label: string; side: 'ally' | 'enemy'; read: TeamRead; meta: Meta }) {
  return (
    <div className={`plan-team plan-${side}`}>
      <p><span>{label}</span><strong>{read.style ? STYLE_NAMES[read.style] : UI.planNone}</strong></p>
      <ul aria-label={UI.planKey}>
        {read.who.map((c) => <li key={c}><ChampImage meta={meta} champ={c} label={meta.champions[c]!.name} /></li>)}
      </ul>
      <p className="plan-wins">{read.style ? PLAN_TEXTS.wins[read.style] : PLAN_TEXTS.noStyle}</p>
    </div>
  );
}

/** Cómo gana cada equipo y, fase por fase, quién rinde mejor y qué le toca hacer al pick. */
export function GamePlanView({ draft, meta, champ, lane, lead }: { draft: Draft; meta: Meta; champ: ChampId; lane?: number; lead?: number }) {
  const plan = gamePlan(draft, meta, champ, lane, lead);
  const enemySide = draft.playerSide === 'blue' ? 'red' : 'blue';
  const colors = { '--ally': `var(--${draft.playerSide})`, '--enemy': `var(--${enemySide})` } as CSSProperties;
  return (
    <section className="gameplan" aria-labelledby="plan-title" style={colors}>
      <h3 id="plan-title">{UI.planTitle}</h3>
      <div className="plan-teams">
        <Team label={UI.planAlly} side="ally" read={plan.ally} meta={meta} />
        <Team label={UI.planEnemy} side="enemy" read={plan.enemy} meta={meta} />
      </div>
      <ol className="phases" aria-label={UI.planPhases}>
        {PHASES.map((p) => {
          const { edge, lead, steps } = plan.phases[p];
          const size = Math.min(1, Math.abs(lead) / FULL_BAR);
          return (
            <li key={p} className={`phase edge-${edge}`}>
              <header>
                <h4>{PHASE_NAMES[p]}</h4>
                <span className={`phase-bar lead-${lead > 0 ? 'ally' : 'enemy'}`} aria-hidden="true"><span style={{ transform: `scaleX(${size})` }} /></span>
                <span className="phase-edge">{UI.planEdge(lead)}</span>
              </header>
              <ul className="plan-lines">
                {steps.map((l) => <li key={l.text} className={`tone-${l.tone}`}><Rich parts={[l.text]} meta={meta} champ={champ} /></li>)}
              </ul>
            </li>
          );
        })}
      </ol>
      <p className="phase-source">{plan.measured ? UI.planMeasured : UI.planTheory}</p>
    </section>
  );
}
