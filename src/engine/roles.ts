import { ROLES, type ChampId, type Meta, type Role } from '../shared/types';

const MIN_PICK_RATE = 0.01;
const MIN_ROLE_SHARE = 0.1;

/** Si el campeón se juega de verdad en el rol: su rol principal, o uno secundario que no sean partidas sueltas. */
export function playsRole(meta: Meta, champ: ChampId, role: Role): boolean {
  const rates = ROLES.map((r) => meta.pick[r][champ] ?? 0);
  const pick = meta.pick[role][champ] ?? 0;
  if (pick > 0 && pick === Math.max(...rates)) return true;
  const total = rates.reduce((sum, rate) => sum + rate, 0);
  return pick >= MIN_PICK_RATE && pick / total >= MIN_ROLE_SHARE - 1e-9;
}
