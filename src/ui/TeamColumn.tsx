import { memo } from 'react';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Meta, type Role, type Side, type Team } from '../shared/types';
import { ChampArt, ChampImage } from './ChampImage';

export interface PlayerSlot {
  role: Role;
  champ: ChampId | null;
  state: 'preview' | 'selected' | 'locked';
}

const NONE: ReadonlySet<Role> = new Set();

export const TeamColumn = memo(function TeamColumn({ side, team, meta, player, hidden = NONE }: {
  side: Side;
  team: Team;
  meta: Meta;
  player: PlayerSlot | null; // null: el jugador está en el otro equipo
  hidden?: ReadonlySet<Role>; // picks que aún no se revelan
}) {
  return (
    <section className={`team team-${side}`}>
      <h2 id={`team-${side}`}>{UI.teams[side]}</h2>
      <ul aria-labelledby={`team-${side}`}>
        {ROLES.map((role) => {
          const mine = player?.role === role ? player : null;
          const waiting = !mine && hidden.has(role);
          const champ = mine ? mine.champ : waiting ? null : team[role];
          return (
            <li
              key={role}
              className={mine ? `slot slot-player is-${mine.champ ? mine.state : 'empty'}` : waiting ? 'slot is-waiting' : 'slot'}
              data-testid={mine ? 'player-slot' : undefined}
            >
              <div className="slot-body">
                {champ && <ChampArt key={`art-${champ}`} meta={meta} champ={champ} lazy className="slot-art" />}
                <span className="slot-portrait">
                  {champ && <ChampImage key={champ} meta={meta} champ={champ} />}
                </span>
                <span className="slot-text">
                  <span className="slot-role">{ROLE_NAMES[role]}</span>
                  <span className="slot-name">{champ ? meta.champions[champ]!.name : waiting ? '' : UI.yourPick}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
