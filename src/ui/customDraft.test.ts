import { expect, test } from 'vitest';
import { mulberry32 } from '../engine/rng';
import { ROLES, type Draft, type Meta } from '../shared/types';
import { decode, emptyCustom, encode, fill, get, missing, set, slotsOf, toDraft, used, withPlayer } from './customDraft';

const ids = Array.from({ length: 40 }, (_, i) => String(i + 1));
const meta = {
  champions: Object.fromEntries(ids.map((c) => [c, { id: `Id${c}`, name: `C${c}` }])),
  games_in_role: Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(ids.map((c) => [c, 100]))])),
  pick: Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(ids.map((c) => [c, 0.1]))])),
} as unknown as Meta;

const full = () => slotsOf(emptyCustom('red', 'BOTTOM')).reduce((c, s, i) => set(c, s, ids[i]!), emptyCustom('red', 'BOTTOM'));

test('19 places: 10 bans and the 9 picks that are not the player', () => {
  const c = emptyCustom('red', 'BOTTOM');
  expect(slotsOf(c)).toHaveLength(19);
  expect(slotsOf(c).some((s) => s.kind === 'pick' && s.side === 'red' && s.role === 'BOTTOM')).toBe(false);
  expect(missing(c)).toBe(19);
  expect(toDraft(c)).toBeNull();
});

test('a full draft becomes a Draft with the player slot empty, and survives the link', () => {
  const c = full();
  const d = toDraft(c)!;
  expect(d).toMatchObject({ playerSide: 'red', playerRole: 'BOTTOM' });
  expect(d.red.BOTTOM).toBeNull();
  expect(d.bans.blue).toEqual(['1', '2', '3', '4', '5']);
  expect(encode(c).startsWith('r3.1.2.')).toBe(true);
  expect(decode(encode(c), meta)).toEqual(c);
  const partial = set(c, slotsOf(c)[12]!, null);
  expect(decode(encode(partial), meta)).toEqual(partial);
});

test('bad links are refused', () => {
  const link = encode(full());
  expect(decode('x3' + link.slice(2), meta)).toBeNull();
  expect(decode(link.replace('.2.', '.1.'), meta)).toBeNull(); // repetido
  expect(decode(link.replace('.2.', '.999.'), meta)).toBeNull(); // no existe
  expect(decode(link.replace('.2.', '.constructor.'), meta)).toBeNull(); // propiedad heredada
  expect(decode(link.split('.').slice(0, -1).join('.'), meta)).toBeNull();
});

test('moving the player frees that place', () => {
  const c = withPlayer(full(), 'blue', 'TOP');
  expect(c.picks.blue.TOP).toBeNull();
  expect(missing(c)).toBe(1); // el viejo lugar del jugador quedó vacío
});

test('fill replaces a taken pick with one that plays the role', () => {
  const c = set(emptyCustom(), slotsOf(emptyCustom())[0]!, '17');
  const generated = { playerSide: 'blue', playerRole: 'MIDDLE', bans: { blue: ['7', '8', '9', '10', '11'], red: ['12', '13', '14', '15', '16'] },
    blue: { TOP: '17', JUNGLE: '18', MIDDLE: null, BOTTOM: '19', UTILITY: '20' }, red: { TOP: '21', JUNGLE: '22', MIDDLE: '23', BOTTOM: '24', UTILITY: '25' } } as Draft;
  // Solo el 30 y el 17 se juegan en top; el resto tiene partidas sueltas.
  const onlyTop = { ...meta, pick: { ...meta.pick, TOP: { ...Object.fromEntries(ids.map((x) => [x, 0.0001])), 17: 0.1, 30: 0.1 } } };
  for (let seed = 0; seed < 20; seed++) expect(fill(c, generated, onlyTop, mulberry32(seed)).picks.blue.TOP).toBe('30');
});

test('fill completes the empty places without repeating champions', () => {
  const c = set(emptyCustom(), slotsOf(emptyCustom())[0]!, '7');
  const generated = { playerSide: 'blue', playerRole: 'MIDDLE', bans: { blue: ['7', '8', '9', '10', '11'], red: ['12', '13', '14', '15', '16'] },
    blue: { TOP: '17', JUNGLE: '18', MIDDLE: null, BOTTOM: '19', UTILITY: '20' }, red: { TOP: '21', JUNGLE: '22', MIDDLE: '23', BOTTOM: '24', UTILITY: '25' } } as Draft;
  const out = fill(c, generated, meta, mulberry32(1));
  expect(missing(out)).toBe(0);
  expect(used(out).size).toBe(19);
  expect(get(out, slotsOf(out)[0]!)).toBe('7');
});
