import { ROLES, type ChampId, type JungleProfile, type Role } from '../src/shared/types';

export interface ParsedMatch {
  patch: string;
  blue: Record<Role, ChampId>;
  red: Record<Role, ChampId>;
  blueWin: boolean;
  bans: ChampId[];
  jungle?: { blue: JungleProfile; red: JungleProfile }; // falta si Riot no da los datos
}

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
  let blueWin: boolean | undefined;
  for (const p of participants) {
    if (!isObj(p) || !isRole(p.teamPosition) || typeof p.win !== 'boolean') return null;
    if (!Number.isInteger(p.championId) || (p.championId as number) <= 0) return null;
    if (p.gameEndedInEarlySurrender === true) return null;
    const side = p.teamId === 100 ? blue : p.teamId === 200 ? red : null;
    if (!side || side[p.teamPosition] !== undefined) return null;
    side[p.teamPosition] = String(p.championId);
    if (p.teamPosition === 'JUNGLE') jungle[p.teamId === 100 ? 'blue' : 'red'] = parseJungle(p);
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
    bans: [...bans],
    ...(jungle.blue && jungle.red && { jungle: { blue: jungle.blue, red: jungle.red } }),
  };
}
