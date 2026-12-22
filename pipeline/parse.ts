import { ROLES, type ChampId, type JungleProfile, type Role } from '../src/shared/types';

export interface ParsedMatch {
  date: string; // YYYY-MM-DD (UTC) en que se creó la partida
  patch: string;
  blue: Record<Role, ChampId>;
  red: Record<Role, ChampId>;
  blueWin: boolean;
  minutes: number;
  bans: ChampId[];
  // Ventaja a los 10 minutos, azul menos rojo: súbditos de línea (campamentos en la jungla; la línea de abajo
  // cuenta tirador y soporte juntos). Mide quién ganó la línea, con menos ruido que la victoria.
  lead?: Record<Role, number>;
  jungle?: { blue: JungleProfile; red: JungleProfile }; // falta si Riot no da los datos
  players?: { blue: Record<Role, Player>; red: Record<Role, Player> }; // falta si Riot no da los datos
  setup?: { blue: Record<Role, Setup>; red: Record<Role, Setup> }; // falta si Riot no da los datos
  econ?: { blue: Record<Role, number[]>; red: Record<Role, number[]> }; // totales en el orden de ECON_STATS; falta si Riot no da los datos
  objectives?: { blue: Objectives; red: Objectives }; // falta si Riot no da los datos
}

/** Lo que armó y lo que hizo un jugador; `perf` sigue el orden de PERF_STATS, por minuto. */
interface Player { items: number[]; perf: number[] }

/** Con qué entró a la partida, en ids de Riot. */
interface Setup {
  runes: string; // `${runa clave}|${árbol secundario}`
  page?: string; // las seis runas: las 4 del árbol principal y las 2 del secundario, estas de menor a mayor id
  shards?: string; // fragmentos: ofensivo, flexible y defensivo
  spells: string; // los dos hechizos de menor a mayor id: la tecla en que van no importa
}

/** Por objetivo de Riot (dragon, baron, tower, champion...): cuántos hizo el equipo y si hizo el primero. */
export type Objectives = Record<string, { kills: number; first: boolean }>;

// Escudos propios no vienen aparte: entran en damageSelfMitigated.
export const PERF_STATS = [
  'totalHeal', 'totalHealsOnTeammates', 'totalDamageShieldedOnTeammates', 'effectiveHealAndShielding',
  'damageSelfMitigated', 'totalDamageTaken', 'physicalDamageDealtToChampions', 'magicDamageDealtToChampions',
  'trueDamageDealtToChampions', 'timeCCingOthers',
] as const;

// Los totales guardados son sumas por posición: si cambia esta lista, los estados viejos dejan de encajar.
export const ECON_STATS = [
  'goldEarned', 'totalMinionsKilled', 'neutralMinionsKilled', 'visionScore', 'wardsPlaced', 'wardsKilled',
  'detectorWardsPlaced', 'kills', 'deaths', 'assists', 'champLevel', 'damageDealtToTurrets',
  'damageDealtToObjectives', 'totalTimeSpentDead',
] as const;

const MIN_SECONDS = 900;
const RANKED_SOLO = 420;

export const utcDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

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

function parseSetup(p: Record<string, unknown>): Setup | null {
  const styles = isObj(p.perks) && Array.isArray(p.perks.styles) ? p.perks.styles.filter(isObj) : [];
  const primary = styles.find((s) => s.description === 'primaryStyle');
  const keystone = Array.isArray(primary?.selections) && isObj(primary.selections[0]) ? primary.selections[0].perk : undefined;
  const second = styles.find((s) => s.description === 'subStyle')?.style;
  const spells = [p.summoner1Id, p.summoner2Id];
  // Riot pone 0 cuando el jugador no eligió.
  if (![keystone, second, ...spells].every((v) => Number.isInteger(v) && (v as number) > 0)) return null;
  return { runes: `${keystone}|${second}`, ...parsePage(p), spells: (spells as number[]).sort((a, b) => a - b).join('|') };
}

function parsePage(p: Record<string, unknown>): Pick<Setup, 'page' | 'shards'> {
  const perks = isObj(p.perks) ? p.perks : {};
  const styles = Array.isArray(perks.styles) ? perks.styles.filter(isObj) : [];
  const runesOf = (description: string): unknown[] => {
    const s = styles.find((x) => x.description === description)?.selections;
    return Array.isArray(s) ? s.map((x) => (isObj(x) ? x.perk : undefined)) : [];
  };
  const valid = (ids: unknown[], n: number): ids is number[] => ids.length === n && ids.every((v) => Number.isInteger(v) && (v as number) > 0);
  const main = runesOf('primaryStyle');
  const second = runesOf('subStyle');
  const stat = isObj(perks.statPerks) ? perks.statPerks : {};
  const shards = [stat.offense, stat.flex, stat.defense];
  return {
    ...(valid(main, 4) && valid(second, 2) && { page: [...main, ...second.sort((a, b) => a - b)].join('-') }),
    ...(valid(shards, 3) && { shards: shards.join('-') }),
  };
}

function parseEcon(p: Record<string, unknown>): number[] | null {
  const v = ECON_STATS.map((k) => p[k]);
  return v.every((x): x is number => typeof x === 'number' && Number.isFinite(x)) ? v : null;
}

function parseObjectives(t: Record<string, unknown>): Objectives | null {
  if (!isObj(t.objectives)) return null;
  const out: Objectives = {};
  for (const [name, o] of Object.entries(t.objectives)) {
    if (isObj(o) && Number.isInteger(o.kills) && typeof o.first === 'boolean') out[name] = { kills: o.kills as number, first: o.first };
  }
  return Object.keys(out).length ? out : null;
}

function leadOf(early: Record<'blue' | 'red', Partial<Record<Role, number>>>): Record<Role, number> | null {
  const { blue: b, red: r } = early;
  if (!ROLES.every((role) => b[role] !== undefined && r[role] !== undefined)) return null;
  const diff = (role: Role) => b[role]! - r[role]!;
  const bot = diff('BOTTOM') + diff('UTILITY');
  return { TOP: diff('TOP'), JUNGLE: diff('JUNGLE'), MIDDLE: diff('MIDDLE'), BOTTOM: bot, UTILITY: bot };
}

export function parseMatch(dto: unknown): ParsedMatch | null {
  const info = isObj(dto) ? dto.info : undefined;
  if (!isObj(info) || info.queueId !== RANKED_SOLO) return null;

  const { gameCreation, gameDuration, gameEndTimestamp, gameVersion, participants, teams } = info;
  if (typeof gameCreation !== 'number' || typeof gameDuration !== 'number' || typeof gameVersion !== 'string') return null;
  const seconds = gameEndTimestamp === undefined ? gameDuration / 1000 : gameDuration;
  if (seconds < MIN_SECONDS) return null;

  const patch = gameVersion.split('.').slice(0, 2).join('.');
  if (!/^\d+\.\d+$/.test(patch)) return null;

  if (!Array.isArray(participants) || participants.length !== 10 || !Array.isArray(teams)) return null;

  const blue: Partial<Record<Role, ChampId>> = {};
  const red: Partial<Record<Role, ChampId>> = {};
  const early: Record<'blue' | 'red', Partial<Record<Role, number>>> = { blue: {}, red: {} };
  const jungle: { blue?: JungleProfile | null; red?: JungleProfile | null } = {};
  const players: { blue: Partial<Record<Role, Player | null>>; red: Partial<Record<Role, Player | null>> } = { blue: {}, red: {} };
  const setup: { blue: Partial<Record<Role, Setup | null>>; red: Partial<Record<Role, Setup | null>> } = { blue: {}, red: {} };
  const econ: { blue: Partial<Record<Role, number[] | null>>; red: Partial<Record<Role, number[] | null>> } = { blue: {}, red: {} };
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
    setup[p.teamId === 100 ? 'blue' : 'red'][p.teamPosition] = parseSetup(p);
    econ[p.teamId === 100 ? 'blue' : 'red'][p.teamPosition] = parseEcon(p);
    const c = isObj(p.challenges) ? p.challenges : {};
    const cs = p.teamPosition === 'JUNGLE' ? c.jungleCsBefore10Minutes : c.laneMinionsFirst10Minutes;
    if (typeof cs === 'number' && Number.isFinite(cs)) early[p.teamId === 100 ? 'blue' : 'red'][p.teamPosition] = cs;
    if (p.teamId === 100) blueWin = p.win;
  }
  if (!ROLES.every((r) => blue[r] && red[r]) || blueWin === undefined) return null;

  const objectives: { blue?: Objectives | null; red?: Objectives | null } = {};
  const bans = new Set<ChampId>();
  for (const t of teams) {
    if (!isObj(t) || !Array.isArray(t.bans)) return null;
    if (t.teamId === 100 || t.teamId === 200) objectives[t.teamId === 100 ? 'blue' : 'red'] = parseObjectives(t);
    for (const b of t.bans) {
      if (!isObj(b) || !Number.isInteger(b.championId)) return null;
      if ((b.championId as number) > 0) bans.add(String(b.championId));
    }
  }

  const lead = leadOf(early);
  return {
    date: utcDate(gameCreation),
    patch,
    blue: blue as Record<Role, ChampId>,
    red: red as Record<Role, ChampId>,
    blueWin,
    minutes: seconds / 60,
    bans: [...bans],
    ...(lead && { lead }),
    ...(jungle.blue && jungle.red && { jungle: { blue: jungle.blue, red: jungle.red } }),
    ...(ROLES.every((r) => players.blue[r] && players.red[r]) && {
      players: players as { blue: Record<Role, Player>; red: Record<Role, Player> },
    }),
    ...(ROLES.every((r) => setup.blue[r] && setup.red[r]) && {
      setup: setup as { blue: Record<Role, Setup>; red: Record<Role, Setup> },
    }),
    ...(ROLES.every((r) => econ.blue[r] && econ.red[r]) && {
      econ: econ as { blue: Record<Role, number[]>; red: Record<Role, number[]> },
    }),
    ...(objectives.blue && objectives.red && { objectives: { blue: objectives.blue, red: objectives.red } }),
  };
}
