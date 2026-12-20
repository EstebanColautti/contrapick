import { ROLES, type ChampId, type JungleProfile, type Role } from '../src/shared/types';

export interface ParsedMatch {
  patch: string;
  blue: Record<Role, ChampId>;
  red: Record<Role, ChampId>;
  blueWin: boolean;
  minutes: number;
  bans: ChampId[];
  jungle?: { blue: JungleProfile; red: JungleProfile }; // falta si Riot no da los datos
  players?: { blue: Record<Role, Player>; red: Record<Role, Player> }; // falta si Riot no da los datos
}

/** Lo que armó y lo que hizo un jugador; `perf` sigue el orden de PERF_STATS, por minuto. */
export interface Player { items: number[]; perf: number[] }

// Escudos propios no vienen aparte: entran en damageSelfMitigated.
export const PERF_STATS = [
  'totalHeal', 'totalHealsOnTeammates', 'totalDamageShieldedOnTeammates', 'effectiveHealAndShielding',
  'damageSelfMitigated', 'totalDamageTaken', 'physicalDamageDealtToChampions', 'magicDamageDealtToChampions',
  'trueDamageDealtToChampions', 'timeCCingOthers',
] as const;

const MIN_SECONDS = 900;
const RANKED_SOLO = 420;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);

function parseJungle(p: Record<string, unknown>): JungleProfile | null {
  const c = p.challenges;
  if (!isObj(c)) return null;
  const read = (...keys: string[]): number =>
    keys.reduce((t, k) => t + (typeof c[k] === 'number' ? c[k] : NaN), 0);
  const profile: JungleProfile = {
    clear: read('jungleCsBefore10Minutes'),
    ganks: read('killsOnLanersEarlyJungleAsJungler'),
    duels: read('soloKills'),
    presence: read('killParticipation'),
    objectives: read('dragonTakedowns', 'riftHeraldTakedowns', 'baronTakedowns', 'voidMonsterKill'),
    invade: read('enemyJungleMonsterKills'),
  };
  return Object.values(profile).every(Number.isFinite) ? profile : null;
}

function parsePlayer(p: Record<string, unknown>, minutes: number): Player | null {
  const c = isObj(p.challenges) ? p.challenges : {};
  const perf = PERF_STATS.map((k) => {
    const v = k === 'effectiveHealAndShielding' ? c[k] : p[k];
    return typeof v === 'number' ? v / minutes : NaN;
  });
  const items = [0, 1, 2, 3, 4, 5].map((i) => p[`item${i}`]).filter((v): v is number => Number.isInteger(v) && (v as number) > 0);
  return perf.every(Number.isFinite) ? { items: [...new Set(items)], perf } : null;
}

export function parseMatch(dto: unknown): ParsedMatch | null {
  const info = isObj(dto) ? dto.info : undefined;
  if (!isObj(info) || info.queueId !== RANKED_SOLO) return null;

  const { gameDuration, gameEndTimestamp, gameVersion, participants, teams } = info;
  if (typeof gameDuration !== 'number' || typeof gameVersion !== 'string') return null;
  const seconds = gameEndTimestamp === undefined ? gameDuration / 1000 : gameDuration;
  if (seconds < MIN_SECONDS) return null;

  const patch = gameVersion.split('.').slice(0, 2).join('.');
  if (!/^\d+\.\d+$/.test(patch)) return null;

  if (!Array.isArray(participants) || participants.length !== 10 || !Array.isArray(teams)) return null;

  const blue: Partial<Record<Role, ChampId>> = {};
  const red: Partial<Record<Role, ChampId>> = {};
  const jungle: { blue?: JungleProfile | null; red?: JungleProfile | null } = {};
  const players: { blue: Partial<Record<Role, Player | null>>; red: Partial<Record<Role, Player | null>> } = { blue: {}, red: {} };
  let blueWin: boolean | undefined;
  for (const p of participants) {
    if (!isObj(p) || !isRole(p.teamPosition) || typeof p.win !== 'boolean') return null;
    if (!Number.isInteger(p.championId) || (p.championId as number) <= 0) return null;
    if (p.gameEndedInEarlySurrender === true) return null;
    const side = p.teamId === 100 ? blue : p.teamId === 200 ? red : null;
    if (!side || side[p.teamPosition] !== undefined) return null;
    side[p.teamPosition] = String(p.championId);
    if (p.teamPosition === 'JUNGLE') jungle[p.teamId === 100 ? 'blue' : 'red'] = parseJungle(p);
    players[p.teamId === 100 ? 'blue' : 'red'][p.teamPosition] = parsePlayer(p, seconds / 60);
    if (p.teamId === 100) blueWin = p.win;
  }
  if (!ROLES.every((r) => blue[r] && red[r]) || blueWin === undefined) return null;

  const bans = new Set<ChampId>();
  for (const t of teams) {
    if (!isObj(t) || !Array.isArray(t.bans)) return null;
    for (const b of t.bans) {
      if (!isObj(b) || !Number.isInteger(b.championId)) return null;
      if ((b.championId as number) > 0) bans.add(String(b.championId));
    }
  }

  return {
    patch,
    blue: blue as Record<Role, ChampId>,
    red: red as Record<Role, ChampId>,
    blueWin,
    minutes: seconds / 60,
    bans: [...bans],
    ...(jungle.blue && jungle.red && { jungle: { blue: jungle.blue, red: jungle.red } }),
    ...(ROLES.every((r) => players.blue[r] && players.red[r]) && {
      players: players as { blue: Record<Role, Player>; red: Record<Role, Player> },
    }),
  };
}
