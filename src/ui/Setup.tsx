import type { Ref } from 'react';
import { PRODUCT, ROLE_NAMES, UI } from '../i18n/es';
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

export function Setup({ headingRef, role, seconds, usePool, poolEmpty, onRole, onSeconds, onUsePool, onEditPool, onStart }: {
  headingRef: Ref<HTMLHeadingElement>;
  role: RoleChoice;
  seconds: Seconds;
  usePool: boolean;
  poolEmpty: boolean;
  onRole: (role: RoleChoice) => void;
  onSeconds: (seconds: Seconds) => void;
  onUsePool: (on: boolean) => void;
  onEditPool: () => void;
  onStart: () => void;
}) {
  return (
    <main className="setup">
      <h1 ref={headingRef} tabIndex={-1}>{PRODUCT}</h1>
      <p>{UI.intro}</p>
      <form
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
        <button type="submit" className="primary">{UI.start}</button>
      </form>
    </main>
  );
}
