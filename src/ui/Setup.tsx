import type { Ref } from 'react';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type Role } from '../shared/types';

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
              {[0, 1, 2, 3, 4].map((i) => <span key={i} className={team === 0 && i === 3 ? 'motif-slot is-yours' : 'motif-slot'} />)}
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
          <button type="button" className="secondary" onClick={onEditPool}>{UI.myPool}</button>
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
        </div>
        <label className="check">
          <input type="checkbox" checked={ownBan} onChange={(e) => onOwnBan(e.target.checked)} />
          {UI.ownBan.setting}
        </label>
        <button type="submit" className="primary">{UI.start}</button>
      </form>
    </main>
  );
}
