import type { Ref } from 'react';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type Role } from '../shared/types';
import { artOf } from './portrait';

export type RoleChoice = Role | 'RANDOM';
const SECONDS = [30, 40] as const;
export type Seconds = (typeof SECONDS)[number];

function Options<T extends string | number>({ name, legend, options, value, onChange }: {
  name: string;
  legend: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={`options options-${name}`}>
      <legend>{legend}</legend>
      <div>
        {options.map(([option, label]) => (
          <label key={option}>
            <input
              type="radio"
              className="visually-hidden"
              name={name}
              checked={option === value}
              onChange={() => onChange(option)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const ROLE_OPTIONS: [RoleChoice, string][] = [
  ['RANDOM', UI.randomRole],
  ...ROLES.map((role): [RoleChoice, string] => [role, ROLE_NAMES[role]]),
];
// Un draft de ejemplo; el hueco es el tuyo. Por id, porque aquí todavía no hay datos cargados.
const MOTIF = [['Garen', 'LeeSin', 'Ahri', null, 'Thresh'], ['Darius', 'Vi', 'Syndra', 'Jinx', 'Leona']];
const TIME_OPTIONS = SECONDS.map((n) => [n, UI.seconds(n)] as const);

export function Setup({ headingRef, role, seconds, usePool, poolEmpty, ownBan, onRole, onSeconds, onUsePool, onOwnBan, onEditPool, onStart }: {
  headingRef: Ref<HTMLHeadingElement>;
  role: RoleChoice;
  seconds: Seconds;
  usePool: boolean;
  poolEmpty: boolean;
  ownBan: boolean;
  onOwnBan: (on: boolean) => void;
  onRole: (role: RoleChoice) => void;
  onSeconds: (seconds: Seconds) => void;
  onUsePool: (on: boolean) => void;
  onEditPool: () => void;
  onStart: () => void;
}) {
  return (
    <main className="setup">
      <div className="setup-hero">
        <h1 ref={headingRef} tabIndex={-1}>{UI.tagline}</h1>
        <p className="setup-intro">{UI.intro}</p>
        {/* Nueve lugares ocupados y el décimo, el tuyo, vacío. */}
        <div className="draft-motif" aria-hidden="true">
          {[0, 1].map((team) => (
            <span key={team} className={`motif-team motif-${team ? 'red' : 'blue'}`}>
              {MOTIF[team]!.map((id) => (id
                ? (
                  <span key={id} className="motif-slot">
                    <picture>
                      <source media="(max-width: 899px)" srcSet={artOf(id, 'tiles')} />
                      <img src={artOf(id)} alt="" decoding="async" onError={(e) => e.currentTarget.remove()} />
                    </picture>
                  </span>
                )
                : <span key="yours" className="motif-slot is-yours" />))}
            </span>
          ))}
        </div>
      </div>
      <form className="setup-panel"
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
      >
        <Options name="role" legend={UI.role} options={ROLE_OPTIONS} value={role} onChange={onRole} />
        <Options name="time" legend={UI.time} options={TIME_OPTIONS} value={seconds} onChange={onSeconds} />
        <div className="pool-options">
          <div>
            <label className="check">
              <input
                type="checkbox"
                checked={usePool}
                disabled={poolEmpty}
                aria-describedby="pool-hint"
                onChange={(e) => onUsePool(e.target.checked)}
              />
              {UI.usePool}
            </label>
            <p id="pool-hint">{poolEmpty ? UI.emptyPoolHint : UI.usePoolHint}</p>
          </div>
          <button type="button" className="secondary" onClick={onEditPool}>{UI.myPool}</button>
          <label className="check">
            <input type="checkbox" checked={ownBan} onChange={(e) => onOwnBan(e.target.checked)} />
            {UI.ownBan.setting}
          </label>
        </div>
        <button type="submit" className="primary">{UI.start}</button>
      </form>
    </main>
  );
}
