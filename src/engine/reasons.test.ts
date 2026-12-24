import { expect, test } from 'vitest';
import { EDGE_TEXTS, PAIR_TEXTS, RULE_WHY, SAME_REASON, SOME_RIVAL } from '../i18n/es';
import attributes from '../data/attributes.json';
import kits from '../data/kits.json';
import type { ChampAttrs, ChampId, Meta, Team } from '../shared/types';
import { GRADE_SLOPE } from './config';
import { withAbilities } from './kits';
import { gapOf, mentions, traitReasons, whyOf, type Seen } from './reasons';
import type { Line } from './explain';
import type { Candidate, Factor, PickResult } from './score';

const IDS: Record<ChampId, string> = { 1: 'Malphite', 2: 'Jinx', 3: 'Ashe', 4: 'Zed', 5: 'Lux' };
const meta = { champions: Object.fromEntries(Object.entries(IDS).map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
const enemies: Team = { TOP: null, JUNGLE: null, MIDDLE: '4', BOTTOM: '3', UTILITY: null };
const syn = (champ: ChampId, points: number): Factor => ({ kind: 'syn', champ, role: 'BOTTOM', points } as Factor);
const cand = (champ: ChampId, value: number, factors: Factor[] = []) => ({ champ, value, factors }) as unknown as Candidate;
/** Título, y entre paréntesis de quién habla. */
const told = ({ parts, champ }: Line, m = meta) => parts.join('') + (champ ? ` (${m.champions[champ]!.name})` : '');
const result = (pick: Candidate, reference: Candidate, grade: number) => ({ pick, reference, grade }) as unknown as PickResult;

test('a good pair is told as a play on a fragile rival, and never twice', () => {
  const seen: Seen = new Map();
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).toBe(PAIR_TEXTS.setup('Malphite', 'Jinx', 'Ashe'));
  expect(whyOf(syn('2', 0.5), '1', 'TOP', meta, seen, enemies)).not.toContain('pelea por el dragón');
});

test('a bad pair suffers from the rival that dives', () => {
  expect(whyOf(syn('2', -0.5), '5', 'MIDDLE', meta, new Map(), enemies)).toContain('Zed');
  expect(whyOf(syn('2', -0.5), '5', 'MIDDLE', meta, new Map())).toContain(SOME_RIVAL);
});

test('the rival of a scene can do what it tells, and is not one the draft puts on the other side', () => {
  const list = Object.entries({ 1: 'Lux', 2: 'Jinx', 3: 'Ashe', 4: 'Zed', 5: 'Soraka', 6: 'Leona' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const foes: Team = { TOP: '6', JUNGLE: null, MIDDLE: '4', BOTTOM: '3', UTILITY: '5' };
  const why = (team: Team, avoid: string[] = []) => whyOf(syn('2', -0.5), '1', 'MIDDLE', wide, new Map(), team, new Set(avoid));
  const { noWall } = PAIR_TEXTS;
  expect(why(foes)).toBe(noWall('Lux', 'Jinx', 'Leona'));
  expect(why(foes, ['6'])).toBe(noWall('Lux', 'Jinx', 'Zed'));
  expect(why({ ...foes, TOP: null, MIDDLE: null })).toBe(noWall('Lux', 'Jinx', SOME_RIVAL)); // ni Ashe ni Soraka entran de golpe
});

test('only a rival that deals damage hits while backing off', () => {
  const list = Object.entries({ 1: 'Darius', 2: 'Garen', 3: 'Thresh', 4: 'Ashe' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const { kited } = PAIR_TEXTS;
  const why = (carry: ChampId | null) => {
    const seen: Seen = new Map(Object.values(PAIR_TEXTS).filter((t) => t !== kited).map((t) => [t, undefined]));
    return whyOf(syn('2', -0.5), '1', 'TOP', wide, seen, { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: carry, UTILITY: '3' });
  };
  expect(why(null)).toBe(kited('Darius', 'Garen', SOME_RIVAL));
  expect(why('4')).toBe(kited('Darius', 'Garen', 'Ashe'));
});

test('only a rival that can take hits is said to buy defences', () => {
  const list = Object.entries({ 1: 'Lux', 2: 'Syndra', 3: 'Nami', 4: 'Malphite' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const { sameAP } = PAIR_TEXTS;
  const why = (top: ChampId | null) => {
    const seen: Seen = new Map(Object.values(PAIR_TEXTS).filter((t) => t !== sameAP).map((t) => [t, undefined]));
    return whyOf(syn('2', -0.5), '1', 'MIDDLE', wide, seen, { TOP: top, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: '3' });
  };
  expect(why(null)).toBe(sameAP('Lux', 'Syndra', SOME_RIVAL));
  expect(why('4')).toBe(sameAP('Lux', 'Syndra', 'Malphite'));
});

test('who starts fights from afar is never said to go in', () => {
  const list = Object.entries({ 1: 'Sona', 2: 'Jinx', 3: 'Leona' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const why = (champ: string) => {
    const seen: Seen = new Map(Object.entries(PAIR_TEXTS).filter(([k]) => k !== 'apart').map(([, t]) => [t, undefined]));
    return whyOf(syn('2', -0.5), champ, 'UTILITY', wide, seen);
  };
  expect(why('3')).toBe(PAIR_TEXTS.apart('Leona', 'Jinx', SOME_RIVAL));
  expect(why('1')).not.toBe(PAIR_TEXTS.apart('Sona', 'Jinx', SOME_RIVAL));
});

test('an ally with dashes is not said to arrive late behind who goes in', () => {
  const wide = { champions: Object.fromEntries(Object.entries({ 1: 'Ornn', 2: 'Ahri' }).map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const why = (me: ChampId, other: ChampId) => whyOf(syn(other, -0.5), me, 'TOP', wide, new Map());
  expect(why('1', '2')).toBe(PAIR_TEXTS.exposed('Ornn', 'Ahri', SOME_RIVAL));
  expect(why('2', '1')).toBe(PAIR_TEXTS.exposed('Ornn', 'Ahri', SOME_RIVAL));
});

test('a support is not said to deal the damage: behind a front line it keeps it alive', () => {
  const list = Object.entries({ 1: 'Leona', 2: 'Jinx', 3: 'Milio' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const whys = (other: string) => {
    const seen: Seen = new Map();
    return [1, 2, 3, 4, 5, 6].map(() => whyOf(syn(other, 0.5), '1', 'TOP', wide, seen));
  };
  const { behind, setup, wall } = PAIR_TEXTS;
  expect(whys('2')).toEqual(expect.arrayContaining([setup('Leona', 'Jinx', SOME_RIVAL), wall('Leona', 'Jinx', SOME_RIVAL)]));
  expect(whys('3')).toContain(behind('Leona', 'Milio', SOME_RIVAL));
  expect(whys('3')).not.toContain(setup('Leona', 'Milio', SOME_RIVAL));
  expect(whys('3')).not.toContain(wall('Leona', 'Milio', SOME_RIVAL));
});

test('only who shields or heals others is said to cover an ally', () => {
  const list = Object.entries({ 1: 'Nautilus', 2: 'Vi', 3: 'Karma', 4: 'Jinx' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const whys = (champ: string, other: string) => {
    const seen: Seen = new Map();
    return [1, 2, 3, 4, 5, 6, 7, 8].map(() => whyOf(syn(other, 0.5), champ, 'UTILITY', wide, seen));
  };
  const { escort, mend } = PAIR_TEXTS;
  expect(whys('3', '2')).toContain(escort('Karma', 'Vi', SOME_RIVAL));
  expect(whys('1', '2')).not.toContain(escort('Nautilus', 'Vi', SOME_RIVAL)); // su escudo es solo suyo
  expect(whys('3', '4')).toContain(mend('Karma', 'Jinx', SOME_RIVAL));
  expect(whys('1', '4')).not.toContain(mend('Nautilus', 'Jinx', SOME_RIVAL));
});

test('a general scene explains a measured pair, but is never guessed without data', () => {
  expect(whyOf(syn('2', -0.5), '1', 'TOP', meta, new Map(), enemies)).toBe(PAIR_TEXTS.apart('Malphite', 'Jinx', 'Ashe'));
  const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
  expect(traitReasons({
    champ: '1', role: 'TOP', good: false, factors: [], meta, seen: new Map(), said: '', opposite: '', enemies: none, allies: { ...none, BOTTOM: '2' },
  })).toEqual([]);
});

test('a reason already told points to the champion it was told with', () => {
  const told = (good: boolean): Seen => new Map(Object.values(PAIR_TEXTS).map((t) => [t, { who: 'Ashe', good }]));
  const why = (seen: Seen) => whyOf(syn('2', -0.5), '5', 'MIDDLE', meta, seen, enemies);
  expect(why(told(false))).toBe(SAME_REASON('Ashe'));
  expect(why(told(true))).toBe(why(new Map())); // en el otro grupo habla de otra cosa
});

test('a concrete ability explains a matchup before any general trait', () => {
  const ids = ['Teemo', 'Vayne', 'Yasuo', 'Malzahar', 'Janna', 'Ezreal', 'Karthus', 'Lulu', 'Garen'];
  const kit = { champions: Object.fromEntries(ids.map((id) => [id, { id, name: id }])) } as unknown as Meta;
  const why = (winner: string, loser: string) => whyOf({ kind: 'vs', champ: loser, role: 'BOTTOM', points: 1 } as Factor, winner, 'MIDDLE', kit, new Map());
  const t = EDGE_TEXTS;
  expect(why('Teemo', 'Vayne')).toBe(t.dodge('Teemo', 'Vayne', '{Q:Teemo}'));
  expect(why('Lulu', 'Vayne')).toBe(t.morph('Lulu', 'Vayne', '{W:Lulu}'));
  expect(why('Malzahar', 'Yasuo')).toBe(t.pass('Malzahar', 'Yasuo', '{R:Malzahar}', '{W:Yasuo}'));
  expect(why('Janna', 'Yasuo')).toBe(t.stopDash('Janna', 'Yasuo', '{Q:Janna}'));
  expect(why('Malzahar', 'Ezreal')).toBe(t.inTheWay('Malzahar', 'Ezreal', '{W:Malzahar}', '{Q:Ezreal}'));
  expect(why('Teemo', 'Garen')).not.toContain('{');
  // En contra, la habilidad es del rival.
  expect(whyOf({ kind: 'vs', champ: 'Teemo', role: 'TOP', points: -1 } as Factor, 'Vayne', 'BOTTOM', kit, new Map())).toBe(t.dodge('Teemo', 'Vayne', '{Q:Teemo}'));
  expect(withAbilities(t.pass('Malzahar', 'Yasuo', '{R:4}', '{W}'))).toEqual([
    'Yasuo borra proyectiles con ', { ability: 'W' }, ', pero ', { ability: 'R', champ: '4' }, ' de Malzahar no lanza ninguno y pega igual.',
  ]);
});

test('who wins the long games comes from the games when there are enough', () => {
  const champions = Object.fromEntries(['Yone', 'Volibear'].map((id) => [id, { id, name: id }]));
  const told = Object.values(EDGE_TEXTS).filter((t) => t !== EDGE_TEXTS.outscale && t !== EDGE_TEXTS.later).map((t) => [t, { who: 'Ashe', good: true }] as const);
  const why = (phases: Meta['phases']) =>
    whyOf({ kind: 'vs', champ: 'Volibear', role: 'TOP', points: 1 } as Factor, 'Yone', 'MIDDLE', { champions, phases } as unknown as Meta, new Map(told));
  const longer = EDGE_TEXTS.outscale('Yone', 'Volibear');
  expect(why({})).toBe(longer);
  expect(why({ 'Yone|MIDDLE': [2, 0, -1], 'Volibear|TOP': [-1, 0, 1] })).not.toBe(longer);
});

test('every champion in the kit data exists', () => {
  const { attacks, rides, ...tricks } = kits;
  for (const id of [...attacks, ...rides, ...Object.values(tricks).flatMap((t) => Object.keys(t))]) expect(attributes).toHaveProperty(id);
});

test('a pair whose scene was already told adds nothing', () => {
  const seen = new Map(Object.values(PAIR_TEXTS).map((t) => [t, undefined]));
  expect(traitReasons({
    champ: '1', role: 'TOP', good: true, factors: [], meta, seen, said: '', opposite: '',
    enemies: { ...enemies, MIDDLE: null, BOTTOM: null }, allies: { ...enemies, MIDDLE: null, BOTTOM: '2' },
  })).toEqual([]);
});

test('pairs without an engage, a shield or a wall are explained by what each one brings', () => {
  const told = (a: string, b: string, points: number) => {
    const two = { champions: { 1: { id: a, name: a }, 2: { id: b, name: b } } } as unknown as Meta;
    return whyOf(syn('2', points), '1', 'MIDDLE', two, new Map());
  };
  const t = PAIR_TEXTS;
  expect(told('TwistedFate', 'Jhin', 0.5)).toBe(t.catch('TwistedFate', 'Jhin', SOME_RIVAL));
  expect(told('Kaisa', 'Rengar', 0.5)).toBe(t.pincer('Rengar', 'Kaisa', SOME_RIVAL));
  expect(told('Fiora', 'Hecarim', 0.5)).toBe(t.side('Fiora', 'Hecarim', SOME_RIVAL));
  expect(told('Galio', 'Thresh', -0.5)).toBe(t.crowd('Galio', 'Thresh', SOME_RIVAL));
});

test('few pairs are left without an explanation', () => {
  const ids = Object.keys(attributes as Record<string, ChampAttrs>);
  const all = { champions: Object.fromEntries(ids.map((id) => [id, { id, name: id }])) } as unknown as Meta;
  let unknown = 0;
  for (const a of ids) for (const b of ids) if (a !== b && whyOf(syn(b, 0.5), a, 'MIDDLE', all, new Map()) === undefined) unknown++;
  expect(unknown / (ids.length * (ids.length - 1))).toBeLessThan(0.1);
});

test('traits complete the reasons without repeating a champion or going against the data', () => {
  const draftOf = (factors: Factor[], said = '', opposite = '') => traitReasons({
    champ: '1', role: 'TOP', good: true, factors, meta, seen: new Map(), said, opposite,
    enemies: { TOP: null, JUNGLE: null, MIDDLE: '4', BOTTOM: '3', UTILITY: null },
    allies: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: '2', UTILITY: null },
  }).map((l) => told(l));
  expect(draftOf([])).toHaveLength(3); // Zed, Ashe y la escena con Jinx
  expect(draftOf([], 'habla de Zed')).toHaveLength(2);
  expect(draftOf([{ kind: 'vs', champ: '3', role: 'BOTTOM', points: -0.1 } as Factor]).join()).not.toContain('Ashe');
  expect(draftOf([]).at(-1)).toBe('Se complementan (Jinx)');
  expect(draftOf([], '', 'critica a Jinx')).not.toContain('Se complementan (Jinx)');
});

test('traits confirmed by the games go first, and only what fits is marked as told', () => {
  const ids = ['Malphite', 'Zed', 'Lissandra', 'Yasuo'];
  const four = { champions: Object.fromEntries(ids.map((id) => [id, { id, name: id }])) } as unknown as Meta;
  const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
  const seen: Seen = new Map();
  const lines = (limit: number) => traitReasons({
    champ: 'Lissandra', role: 'MIDDLE', good: false, factors: [], meta: four, seen, said: '', opposite: '', limit,
    enemies: { ...none, TOP: 'Zed', JUNGLE: 'Malphite' }, allies: none,
  }).map((l) => told(l, four));
  expect(lines(1)).toEqual([EDGE_TEXTS.soak('Malphite', 'Lissandra')]);
  expect([...seen.keys()]).toEqual([EDGE_TEXTS.soak, 'Malphite']);
  expect(lines(9)).toEqual([EDGE_TEXTS.burst('Zed', 'Lissandra')]);
});

test('nobody is told to walk or to lack healing when its kit says otherwise', () => {
  const about = (id: string, rival: string) => {
    const two = { champions: { 1: { id, name: id }, 2: { id: rival, name: rival } } } as unknown as Meta;
    const all = new Map(Object.values(EDGE_TEXTS).filter((t) => t !== EDGE_TEXTS.kite && t !== EDGE_TEXTS.wear).map((t) => [t, undefined]));
    const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
    return traitReasons({
      champ: '1', role: 'MIDDLE', good: true, factors: [], meta: two, seen: all, said: '', opposite: '',
      enemies: { ...none, TOP: '2' }, allies: none,
    }).map((l) => told(l, two));
  };
  expect(about('Jinx', 'Nasus')).toEqual([EDGE_TEXTS.kite('Jinx', 'Nasus')]);
  for (const id of ['Ornn', 'Maokai', 'Poppy', 'Braum', 'Blitzcrank']) expect(about('Jinx', id)).toEqual([]);
  expect(about('Seraphine', 'Veigar')).toEqual([EDGE_TEXTS.wear('Seraphine', 'Veigar')]);
  expect(about('Seraphine', 'Garen')).toEqual([]);
});

test('a pair that also helps each other is never told as a clash', () => {
  const clash = (ally: string) => {
    const two = { champions: { 1: { id: 'Ahri', name: 'Ahri' }, 2: { id: ally, name: ally } } } as unknown as Meta;
    const none: Team = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
    return traitReasons({
      champ: '1', role: 'MIDDLE', good: false, factors: [], meta: two, seen: new Map(), said: '', opposite: '',
      enemies: none, allies: { ...none, JUNGLE: '2' },
    }).map((l) => told(l, two));
  };
  expect(clash('Karthus')).toEqual(['Pueden chocar (Karthus)']);
  expect(clash('Jinx')).toEqual([]); // sin nadie que aguante, pero Ahri le deja al blanco quieto
});

test('a name counts only as a whole word', () => {
  expect(mentions('Rinde más contra Viktor y Viego', 'Vi')).toBe(false);
  expect(mentions('Rinde más contra Viktor y Vi', 'Vi')).toBe(true);
  expect(mentions('Vi, Zed y Lux', 'Vi')).toBe(true);
});

test('the gap lists what the best had, and a 0 says how it gets there', () => {
  const front = { kind: 'rule', points: 0.5, hit: { rule: 'frontline', points: 0.5 } } as Factor;
  const gap = gapOf(result(cand('2', -1), cand('1', 1.5, [front]), 0), meta)!;
  expect(gap).toMatchObject({ title: 'Malphite encajaba 2,5 puntos de winrate mejor', reasons: [{ text: 'Da primera línea', points: 0.5 }] });
  expect(gap.zero).toContain('queda en 0');
  expect(gap.zero).toContain(`Cada ${(1 / GRADE_SLOPE).toLocaleString('es', { maximumFractionDigits: 1 })} puntos`);
  expect(gapOf(result(cand('1', 1.5), cand('1', 1.5), 5), meta)).toBeNull();
  expect(gapOf(result(cand('2', 1), cand('1', 1.5), 4), meta)!.zero).toBeNull();
});

test('the gap says first that the pick is out of its role, and names what the pick subtracts', () => {
  const base = { kind: 'base', points: -2, raw: -2 } as Factor;
  const skew = { kind: 'rule', points: -3, hit: { rule: 'dmgBalance', points: -3, dmg: 'AD' } } as Factor;
  const own = { kind: 'rule', points: -0.4, hit: { rule: 'peel', points: -0.4, ref: '2' } } as Factor;
  const texts = (r: PickResult) => gapOf(r, meta)!.reasons.map((x) => x.text);
  expect(texts(result(cand('2', -5, [skew, base, own]), cand('1', 1, [{ ...base, points: 0 }]), 1)))
    .toEqual(['Sí juega este rol', 'No carga tanto el daño en AD', 'Necesita menos protección']);
  // Dos campeones fuera de rol: ninguno lo juega.
  expect(texts(result(cand('2', -5, [{ ...base, points: -4 }]), cand('1', -2, [base]), 0))).toEqual(['Le cuesta menos jugar fuera de su rol']);
  expect(gapOf(result(cand('2', 2.2), cand('1', 2.3), 4), meta)!.title).toContain('0,1 puntos');
});

test('every rule explains itself', () => {
  for (const why of Object.values(RULE_WHY)) for (const good of [true, false]) expect(why(good, 'AD')).toMatch(/\.$/);
});

test('nobody reaches a champion that fights attached to an ally: only whoever carries it', () => {
  const list = Object.entries({ 1: 'Zed', 2: 'Jinx', 3: 'Yuumi', 4: 'Leona', 5: 'Karthus', 6: 'Orianna' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const vs = (me: ChampId, points: number, other: ChampId, role: 'MIDDLE' | 'UTILITY' = 'MIDDLE') =>
    whyOf({ kind: 'vs', champ: other, role: other === '3' ? 'UTILITY' : 'MIDDLE', points } as Factor, me, role, wide, new Map());
  expect(vs('1', 0.5, '3')).toBe(EDGE_TEXTS.host('Zed', 'Yuumi'));
  expect(vs('3', -0.5, '1', 'UTILITY')).toBe(EDGE_TEXTS.host('Zed', 'Yuumi'));
  expect(vs('5', 0.5, '3') ?? '').not.toContain('le llega esté donde esté'); // la definitiva de Karthus no le pega unida
  expect(vs('6', 0.5, '3') ?? '').not.toContain('control');
});

test('an attached ally rides along, takes no hits for others and is never the target of a scene', () => {
  const list = Object.entries({ 1: 'Leona', 2: 'Jinx', 3: 'Yuumi', 4: 'Zed', 5: 'Lux' });
  const wide = { champions: Object.fromEntries(list.map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
  const foes: Team = { TOP: null, JUNGLE: null, MIDDLE: '4', BOTTOM: null, UTILITY: '3' };
  const withYuumi = (points: number) => whyOf({ kind: 'syn', champ: '3', role: 'UTILITY', points } as Factor, '2', 'BOTTOM', wide, new Map(), { ...foes, UTILITY: null });
  expect(withYuumi(0.5)).toBe(PAIR_TEXTS.ride('Yuumi', 'Jinx'));
  expect(withYuumi(-0.5)).toBe(PAIR_TEXTS.noBody('Yuumi', 'Jinx', 'Zed'));
  for (const points of [0.5, -0.5]) {
    const why = (me: ChampId) => whyOf(syn('2', points), me, 'MIDDLE', wide, new Map(), { ...foes, MIDDLE: null });
    expect(why('1')).not.toContain('Yuumi');
    expect(why('5')).not.toContain('Yuumi');
  }
});

test('basic attack range explains nothing against long spells or a champion that changes form', () => {
  const list: [string, string, number][] = [['1', 'Milio', 525], ['2', 'Karthus', 450], ['3', 'Jayce', 125], ['4', 'Caitlyn', 650], ['5', 'Lucian', 500]];
  const wide = { champions: Object.fromEntries(list.map(([c, id, range]) => [c, { id, name: id, range }])) } as unknown as Meta;
  const every = (me: ChampId, other: ChampId) => {
    const seen: Seen = new Map();
    return Array.from({ length: 12 }, () => whyOf({ kind: 'vs', champ: other, role: 'BOTTOM', points: 0.5 } as Factor, me, 'UTILITY', wide, seen)).join(' ');
  };
  expect(every('1', '2')).not.toContain('desde más lejos');
  expect(every('4', '3')).not.toContain('desde más lejos');
  expect(every('4', '5')).toContain('desde más lejos');
});
