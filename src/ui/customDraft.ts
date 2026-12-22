import { weightedPick } from '../engine/draft';
import { playsRole } from '../engine/roles';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side } from '../shared/types';

/** Un draft armado a mano: lado y rol del jugador, 10 bans y los 9 picks restantes (null: sin elegir). */
export interface Custom {
  side: Side;
  role: Role;
  bans: Record<Side, (ChampId | null)[]>;
  picks: Record<Side, Record<Role, ChampId | null>>;
}

export type Slot = { kind: 'ban'; side: Side; i: number } | { kind: 'pick'; side: Side; role: Role };

const SIDES: Side[] = ['blue', 'red'];
const emptyTeam = () => Object.fromEntries(ROLES.map((r) => [r, null])) as Record<Role, ChampId | null>;

export function emptyCustom(side: Side = 'blue', role: Role = 'MIDDLE'): Custom {
  return { side, role, bans: { blue: Array(5).fill(null), red: Array(5).fill(null) }, picks: { blue: emptyTeam(), red: emptyTeam() } };
}

/** Los 19 lugares a llenar, en orden: bans azules, bans rojos, picks azules y rojos por rol (sin el del jugador). */
export function slotsOf(c: Custom): Slot[] {
  return [
    ...SIDES.flatMap((side) => [0, 1, 2, 3, 4].map((i): Slot => ({ kind: 'ban', side, i }))),
    ...SIDES.flatMap((side) => ROLES.filter((r) => !(side === c.side && r === c.role)).map((role): Slot => ({ kind: 'pick', side, role }))),
  ];
}

export const slotKey = (s: Slot) => (s.kind === 'ban' ? `ban-${s.side}-${s.i}` : `pick-${s.side}-${s.role}`);
export const get = (c: Custom, s: Slot) => (s.kind === 'ban' ? c.bans[s.side][s.i]! : c.picks[s.side][s.role]);

export function set(c: Custom, s: Slot, champ: ChampId | null): Custom {
  if (s.kind === 'ban') {
    const list = [...c.bans[s.side]];
    list[s.i] = champ;
    return { ...c, bans: { ...c.bans, [s.side]: list } };
  }
  return { ...c, picks: { ...c.picks, [s.side]: { ...c.picks[s.side], [s.role]: champ } } };
}

export const used = (c: Custom) => new Set(slotsOf(c).map((s) => get(c, s)).filter((x): x is ChampId => x !== null));
export const missing = (c: Custom) => slotsOf(c).filter((s) => get(c, s) === null).length;

/** Cambiar lado o rol libera el lugar que pasa a ser del jugador. */
export function withPlayer(c: Custom, side: Side, role: Role): Custom {
  return { ...set(c, { kind: 'pick', side, role }, null), side, role };
}

export function toDraft(c: Custom): Draft | null {
  if (missing(c) > 0) return null;
  const team = (side: Side) => ({ ...c.picks[side], ...(side === c.side ? { [c.role]: null } : {}) });
  return { playerSide: c.side, playerRole: c.role, blue: team('blue'), red: team('red'), bans: { blue: c.bans.blue as ChampId[], red: c.bans.red as ChampId[] } };
}

// Enlace: "b2" (lado y rol) y los 19 ids en el orden de slotsOf; 0 es un lugar vacío.
export function encode(c: Custom): string {
  return [`${c.side[0]}${ROLES.indexOf(c.role)}`, ...slotsOf(c).map((s) => get(c, s) ?? '0')].join('.');
}

export function decode(text: string, meta: Meta): Custom | null {
  const [head, ...ids] = text.split('.');
  const side = head?.[0] === 'b' ? 'blue' : head?.[0] === 'r' ? 'red' : null;
  const role = ROLES[Number(head?.slice(1))];
  if (!side || !role || head!.length !== 2) return null;
  let c = emptyCustom(side, role);
  const slots = slotsOf(c);
  if (ids.length !== slots.length) return null;
  const seen = new Set<ChampId>();
  for (const [i, s] of slots.entries()) {
    const id = ids[i]!;
    if (id === '0') continue;
    if (!Object.hasOwn(meta.champions, id) || seen.has(id)) return null;
    seen.add(id);
    c = set(c, s, id);
  }
  return c;
}

/** Completa lo vacío con un draft generado, sin repetir campeones. */
export function fill(c: Custom, generated: Draft, meta: Meta, rng: () => number): Custom {
  const taken = used(c);
  const from = (s: Slot): ChampId | null => (s.kind === 'ban' ? generated.bans[s.side][s.i] ?? null : generated[s.side][s.role]);
  let out = c;
  for (const s of slotsOf(c)) {
    if (get(out, s) !== null) continue;
    let champ = from(s);
    if (!champ || taken.has(champ)) {
      if (s.kind === 'ban') {
        const open = Object.keys(meta.champions).filter((x) => !taken.has(x));
        champ = open[Math.floor(rng() * open.length)] ?? null;
      } else {
        champ = weightedPick(Object.entries(meta.pick[s.role]).filter(([x]) => !taken.has(x) && playsRole(meta, x, s.role)), rng);
      }
    }
    if (!champ) continue;
    taken.add(champ);
    out = set(out, s, champ);
  }
  return out;
}
