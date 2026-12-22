import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side, type Team } from '../shared/types';
import { MIN_GAMES } from './config';
import { playsRole } from './roles';

export const MIN_CANDIDATES = 10;
const MAX_ATTEMPTS = 20;
const BANS_PER_SIDE = 5;
const SIDES: readonly Side[] = ['blue', 'red'];

const eligible = (meta: Meta, role: Role): ChampId[] =>
  Object.entries(meta.games_in_role[role])
    .filter(([c, g]) => g >= MIN_GAMES && playsRole(meta, c, role))
    .map(([c]) => c);

export function eligibleCount(meta: Meta, role: Role): number {
  return eligible(meta, role).length;
}

// Nunca devuelve un ítem de peso <= 0; el orden de `weights` fija el resultado para una semilla.
export function weightedPick(weights: [ChampId, number][], rng: () => number): ChampId | null {
  const positive = weights.filter(([, w]) => w > 0);
  const total = positive.reduce((sum, [, w]) => sum + w, 0);
  if (positive.length === 0) return null;
  let r = rng() * total;
  for (const [champ, w] of positive) {
    if (r < w) return champ;
    r -= w;
  }
  return positive[positive.length - 1]![0]; // el redondeo puede dejar r apenas por encima del total
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function build(meta: Meta, rng: () => number, playerRole: Role, playerSide: Side, playerBan?: ChampId): Draft | null {
  const used = new Set<ChampId>(playerBan ? [playerBan] : []);
  const bans: ChampId[] = [];
  for (let i = playerBan ? 1 : 0; i < 2 * BANS_PER_SIDE; i++) {
    const open = Object.keys(meta.champions).filter((c) => !used.has(c));
    const ban = weightedPick(open.map((c) => [c, (meta.ban[c] ?? 0) + 0.001]), rng);
    if (ban === null) break;
    used.add(ban);
    bans.push(ban);
  }

  const teams: Record<Side, Team> = {
    blue: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null },
    red: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null },
  };
  const slots = SIDES.flatMap((side) => ROLES.map((role) => ({ side, role })))
    .filter((s) => !(s.side === playerSide && s.role === playerRole));
  for (const { side, role } of shuffle(slots, rng)) {
    const open = Object.entries(meta.pick[role]).filter(([c]) => !used.has(c) && playsRole(meta, c, role));
    const champ = weightedPick(open, rng);
    if (champ === null) return null;
    used.add(champ);
    teams[side][role] = champ;
  }

  // El ban del jugador va en su equipo, en el lugar de su rol.
  if (playerBan) bans.splice((playerSide === 'blue' ? 0 : BANS_PER_SIDE) + ROLES.indexOf(playerRole), 0, playerBan);
  return {
    playerSide, playerRole,
    blue: teams.blue, red: teams.red,
    bans: { blue: bans.slice(0, BANS_PER_SIDE), red: bans.slice(BANS_PER_SIDE) },
  };
}

function candidates(draft: Draft, meta: Meta): number {
  const taken = new Set<ChampId | null>([
    ...draft.bans.blue, ...draft.bans.red,
    ...Object.values(draft.blue), ...Object.values(draft.red),
  ]);
  return eligible(meta, draft.playerRole).filter((c) => !taken.has(c)).length;
}

export function generateDraft(meta: Meta, rng: () => number, role?: Role, side?: Side, playerBan?: ChampId): Draft {
  const roles = ROLES.filter((r) => eligibleCount(meta, r) >= 1);
  if (role === undefined && roles.length === 0) throw new Error('Ningún rol tiene campeones con partidas suficientes');
  const playerRole = role ?? roles[Math.floor(rng() * roles.length)]!;
  const playerSide = side ?? SIDES[Math.floor(rng() * SIDES.length)]!;

  let last: Draft | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const draft = build(meta, rng, playerRole, playerSide, playerBan);
    if (draft === null) continue;
    last = draft;
    if (candidates(draft, meta) >= MIN_CANDIDATES) break;
  }
  if (last === null) throw new Error('No hay campeones suficientes para completar un draft');
  return last;
}
