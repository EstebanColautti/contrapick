import { describe, expect, test } from 'vitest';
import { EDGE_TEXTS, LANE_WHY, LEGAL, NEUTRAL_TEXT, PRODUCT, ROLE_NAMES, SAMPLE_TEXT } from '../i18n/es';
import type { Meta } from '../shared/types';
import { CONDITIONS, type MetConditions } from './conditions';
import {
  EXPLAIN_MIN, explain, explainRanking, guideOf, joinNames, pickLimits, resolve, ROW_LIMITS,
  type Guide, type Line,
} from './explain';
import type { Part } from './kits';
import type { RuleHit, RuleId } from './rules';
import type { Candidate, Factor } from './score';

const NAMES = { 1: 'Zed', 2: 'Jinx', 3: 'Annie', 4: 'Irelia', 5: 'Azir' };
const meta = {
  champions: Object.fromEntries(Object.entries(NAMES).map(([c, name]) => [c, { id: name, name }])),
} as unknown as Meta;

const cand = (factors: Factor[], lowSample = false, champ = '1'): Candidate =>
  ({ champ, value: 0, se: 0, grade: 5, factors, lowSample });
const stat = (kind: 'lane' | 'vs' | 'syn' | 'base', raw: number, champ?: string, weight = 1): Factor =>
  ({ kind, raw, points: raw * weight, champ });
const rule = (hit: Partial<RuleHit> & { rule: RuleId; points: number }): Factor =>
  ({ kind: 'rule', points: hit.points, hit: { effect: hit.points > 0 ? 'fixes' : 'lacks', ...hit } });
const met = (some: Partial<MetConditions> = {}): MetConditions =>
  ({ ...Object.fromEntries(CONDITIONS.map((c) => [c, null])), ...some }) as MetConditions;

const flat = (parts: Part[]): string => parts.map((p) => (typeof p === 'string' ? p : `[${p.ability}]`)).join('');
/** "Título (Campeón): qué pasa en este draft". */
const told = ({ parts, champ, body }: Line): string =>
  flat(parts) + (champ === undefined ? '' : ` (${NAMES[champ as '1'] ?? champ})`) + (body ? `: ${flat(body)}` : '');
const texts = (lines: Line[]): string[] => lines.map(told);
const run = (factors: Factor[], guide?: Guide, conditions = met(), limits = pickLimits(5)) => {
  const e = explain({ candidate: cand(factors), guide, meta, met: conditions }, limits);
  return { ...e, pros: texts(e.pros), cons: texts(e.cons) };
};

const GUIDE: Guide = {
  plan: 'Entra con {Q} y cierra con {R}.',
  good: [
    { when: 'allyNoTank', text: 'Haces de tanque con {W}.' },
    { when: 'enemyTanks', text: '{P} derrite a {who}.' },
    { when: 'enemyMelee', text: '{who} quedan cerca de {R}.' },
    { when: 'laneMelee', text: 'Castiga a {who} con {Q}.' },
  ],
  bad: [
    { when: 'enemyDive', text: '{who} te alcanzan.' },
    { when: 'laneRanged', text: '{who} te gana de lejos.' },
    { when: 'allyNoPeel', text: 'Nadie te cuida.' },
  ],
};

describe('text', () => {
  test('resolve splits abilities and joins the rest', () => {
    expect(resolve('Usa {Q}, luego {R}.', [])).toEqual(['Usa ', { ability: 'Q' }, ', luego ', { ability: 'R' }, '.']);
    expect(resolve('{P}{E}', [])).toEqual([{ ability: 'P' }, { ability: 'E' }]);
    expect(resolve('Cuida a {who} hoy.', ['Jinx', 'Zed'])).toEqual(['Cuida a Jinx y Zed hoy.']);
    expect(resolve('{who}', ['Kled', 'Nunu y Willump'])).toEqual(['Kled y Nunu & Willump']);
    expect(resolve('{who}', ['Nunu y Willump'])).toEqual(['Nunu y Willump']);
    expect(resolve('{who} {n:se queda|se quedan} atrás', ['Karma'])).toEqual(['Karma se queda atrás']);
    expect(resolve('{who} {n:se queda|se quedan} atrás', ['Karma', 'Lulu'])).toEqual(['Karma y Lulu se quedan atrás']);
  });

  test.each([
    [['Annie'], 'Annie'],
    [['Annie', 'Azir'], 'Annie y Azir'],
    [['Annie', 'Azir', 'Zed'], 'Annie, Azir y Zed'],
    [['Annie', 'Azir', 'Zed', 'Jinx'], 'Annie, Azir y Zed'],
    [['Annie', 'Irelia'], 'Annie e Irelia'],
    [['Annie', 'Illaoi', 'Ivern'], 'Annie, Illaoi e Ivern'],
    [['Annie', 'Yasuo'], 'Annie y Yasuo'],
    [['Annie', 'Hwei'], 'Annie y Hwei'],
    [['Annie', 'Hilda'], 'Annie e Hilda'],
    [['Annie', 'Hielo'], 'Annie y Hielo'],
  ])('joins %j', (names, expected) => {
    expect(joinNames(names)).toBe(expected);
  });
});

describe('factors', () => {
  test('are split by sign, strongest first, without a base text', () => {
    const out = run([
      stat('base', 4), stat('lane', 2, '1'), stat('vs', -3, '2', 0.5), stat('syn', 1, '2', 0.5),
      rule({ rule: 'frontline', points: 1.6 }), rule({ rule: 'engage', points: -2 }),
    ]);
    expect(out.pros).toEqual([
      'Buen matchup (Zed)',
      'Da primera línea: Es la primera línea que le faltaba al equipo.',
      'Buena sinergia (Jinx)',
    ]);
    expect(out.cons).toEqual(['Cuesta abrir las peleas: Al equipo le falta con qué empezarlas.', 'Rival difícil (Jinx)']);
    expect(out).toMatchObject({ plan: null, note: null });
  });

  test('keep their order on ties and respect the limits', () => {
    const many = ['1', '2', '3', '4'].flatMap((c) => [stat('vs', 1, c), stat('vs', -1, c)]);
    const pick = run(many);
    expect(pick.pros).toEqual(['Zed', 'Jinx', 'Annie', 'Irelia'].map((x) => `Rival favorable (${x})`));
    expect(pick.cons).toEqual(['Zed', 'Jinx', 'Annie'].map((x) => `Rival difícil (${x})`));
    const row = run(many, undefined, met(), ROW_LIMITS);
    expect([row.pros.length, row.cons.length]).toEqual([2, 1]);
  });

  test('uses the id when the champion is missing from meta', () => {
    expect(run([stat('lane', 2.1, '999')]).pros).toEqual(['Buen matchup (999)']);
  });

  test.each([
    ['lane', 2.1, 'Buen matchup (Zed)'],
    ['lane', -2.1, 'Mal matchup (Zed)'],
    ['vs', 2.1, 'Rival favorable (Zed)'],
    ['vs', -2.1, 'Rival difícil (Zed)'],
    ['syn', 2.1, 'Buena sinergia (Zed)'],
    ['syn', -2.1, 'Mala sinergia (Zed)'],
  ] as const)('%s with raw %s', (kind, raw, expected) => {
    const out = run([stat(kind, raw, '1', 0.5)]); // se muestra el delta, no los puntos ponderados
    expect(raw > 0 ? out : { pros: out.cons, cons: out.pros }).toMatchObject({ pros: [expected], cons: [] });
  });

  test.each([
    [{ rule: 'dmgBalance', points: 1, dmg: 'AD' }, 'Equilibra el daño: Tu equipo pegaba sobre todo AD.'],
    [{ rule: 'dmgBalance', points: -1, dmg: 'AP' }, 'Demasiado daño AP: Casi todo el daño del equipo queda AP.'],
    [{ rule: 'frontline', points: 1 }, 'Da primera línea: Es la primera línea que le faltaba al equipo.'],
    [{ rule: 'frontline', points: -1 }, 'Sin primera línea: Nadie del equipo aguanta delante.'],
    [{ rule: 'engage', points: 1 }, 'Abre las peleas: Nadie más del equipo puede empezarlas.'],
    [{ rule: 'engage', points: -1 }, 'Cuesta abrir las peleas: Al equipo le falta con qué empezarlas.'],
    [{ rule: 'peel', points: 1, ref: '2' }, 'Buena protección: Aparta a quien se acerque a Jinx.'],
    [{ rule: 'peel', points: -1, ref: '2' }, 'Poca protección: Nadie aparta a quien llegue hasta Jinx.'],
    [{ rule: 'enemyDmg', points: 1, effect: 'counters', dmg: 'AP' }, 'Aguanta su daño: El rival pega casi todo AP.'],
    [{ rule: 'enemyHeal', points: 1, effect: 'counters' }, 'Corta la curación: El rival se cura mucho.'],
    [{ rule: 'enemyShields', points: 1, effect: 'counters' }, 'Rompe los escudos: El rival tiene muchos escudos.'],
    [{ rule: 'enemyTanks', points: 1, effect: 'counters' }, 'Baja a los tanques: Su daño verdadero atraviesa a los tanques rivales.'],
    [{ rule: 'enemyDive', points: 1, effect: 'counters' }, 'Frena sus entradas: El rival vive de llegar a tu retaguardia.'],
    [{ rule: 'enemyPoke', points: 1, effect: 'counters' }, 'Castiga el poke: Puede forzar la pelea sobre quien desgasta de lejos.'],
  ] as const)('rule text %j', (hit, expected) => {
    const out = run([rule(hit)]);
    expect(hit.points > 0 ? out.pros : out.cons).toEqual([expected]);
  });

  test.each([
    ['engage', 'allyEngage', 'Cuesta abrir las peleas: Solo Annie puede empezarlas.'],
    ['peel', 'allyPeel', 'Poca protección: Solo Annie cuida a Jinx.'],
  ] as const)('%s names the only ally who does it instead of claiming that nobody does', (name, cond, expected) => {
    const e = explain({ candidate: cand([rule({ rule: name, points: -1, ref: '2' })]), meta, met: met({ [cond]: ['3'] }), role: 'TOP' }, pickLimits(5));
    expect(texts(e.cons)).toEqual([expected]);
    expect(run([rule({ rule: 'peel', points: -1, ref: '2' })], undefined, met({ allyPeel: ['2'] })).cons).toEqual(['Poca protección: Nadie aparta a quien llegue hasta Jinx.']);
  });

  test('enemy dive and poke that the pick does not answer are told', () => {
    const out = run([
      rule({ rule: 'enemyDive', effect: 'counters', points: -0.2 }), rule({ rule: 'enemyPoke', effect: 'counters', points: -0.2 }),
    ], undefined, met({ enemyDive: ['1', '4'], enemyPoke: ['3', '5'] }));
    expect(out).toMatchObject({ pros: [], cons: [
      'Expuestos a sus entradas: No cubre a los tuyos cuando Zed e Irelia se lanzan.', 'Sufre el poke: Le cuesta entrar sobre Annie y Azir y pierde vida desde lejos.',
    ] });
  });

  test('not protecting the team is not told next to a tip that says what the pick does to those same rivals', () => {
    const dive = rule({ rule: 'enemyDive', effect: 'counters', points: -0.2 });
    const guide: Guide = { plan: 'x', good: [{ when: 'enemyCC', text: '{R} levanta a {who}.' }], bad: [] };
    const cons = (enemyCC: string[]) => run([dive], guide, met({ enemyDive: ['1', '4'], enemyCC })).cons;
    expect(cons(['4', '1'])).toEqual([]);
    expect(cons(['1', '3'])).toHaveLength(1);
  });

  describe('completing a short list', () => {
    const none = { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null };
    const cons = (factors: Factor[], guide?: Guide, some: Partial<MetConditions> = {}) => texts(explain({
      candidate: cand(factors), guide, meta, met: met(some), role: 'TOP', enemies: none, allies: none,
    }, pickLimits(5)).cons);

    test('a small rule does not repeat a tip with the same idea', () => {
      const front = rule({ rule: 'frontline', points: -0.1 });
      const guide: Guide = { plan: 'x', good: [], bad: [{ when: 'allyNoTank', text: 'Necesita a alguien adelante.' }] };
      expect(cons([front], undefined, { allyNoTank: [] })).toEqual(['Sin primera línea: Nadie del equipo aguanta delante.']);
      expect(cons([front], guide, { allyNoTank: [] })).toEqual(['Necesita a alguien adelante.']);
    });

    test('the largest small factor fills it, worded as slight, unless the champion is already praised', () => {
      expect(cons([stat('vs', -0.12, '2'), stat('syn', -0.14, '3')])).toEqual(['Combina algo peor (Annie)']);
      expect(cons([stat('vs', -0.04, '2')])).toEqual([]);
      const guide: Guide = { plan: 'x', good: [{ when: 'enemySquishy', text: '{Q} castiga a {who}.' }], bad: [] };
      expect(cons([stat('vs', -0.12, '2')], guide, { enemySquishy: ['2'] })).toEqual([]);
    });
  });

  test('a difference under half a standard error is called slight', () => {
    const roles = { TOP: { 1: 1000, 2: 1000 }, BOTTOM: { 2: 1000 } };
    const few = { ...meta, K: { base: 1, lane: 100, vs: 100, syn: 100 }, games_in_role: roles } as unknown as Meta; // error de lane: 50 / √600
    const told = (kind: 'lane' | 'vs' | 'syn', raw: number) => {
      const f = { ...stat(kind, raw, '2'), role: kind === 'lane' ? 'TOP' as const : 'BOTTOM' as const };
      const e = explain({ candidate: cand([f]), meta: few, met: met(), role: 'TOP' }, pickLimits(5));
      return texts([...e.pros, ...e.cons]);
    };
    expect(told('lane', 0.9)).toEqual(['Matchup algo favorable (Jinx)']);
    expect(told('lane', 1.1)).toEqual(['Buen matchup (Jinx)']);
    expect(told('lane', -0.9)).toEqual(['Matchup algo difícil (Jinx)']);
    expect(told('vs', 0.5)).toEqual(['Rival algo favorable (Jinx)']);
    expect(told('syn', -0.5)).toEqual(['Combina algo peor (Jinx)']);
    // Lo aprendido por la IA también cuenta como dato claro.
    const learned = { ...stat('lane', 0.1, '2'), points: 0.8, learned: 0.7, role: 'TOP' as const };
    expect(texts(explain({ candidate: cand([learned]), meta: few, met: met(), role: 'TOP' }, pickLimits(5)).pros)).toEqual(['Buen matchup (Jinx)']);
  });

  test('other negative counters and weak factors are skipped', () => {
    expect(run([
      rule({ rule: 'enemyDmg', effect: 'counters', points: -5 }), stat('lane', EXPLAIN_MIN - 0.01, '1'),
    ], undefined, met(), ROW_LIMITS)).toMatchObject({ pros: [], cons: [], note: NEUTRAL_TEXT });
    expect(run([stat('lane', EXPLAIN_MIN, '1')])).toMatchObject({ pros: [expect.any(String)], note: null });
  });
});

describe('winrate and note', () => {
  const of = (c: Candidate, guide?: Guide) => explain({ candidate: c, guide, meta, met: met() }, pickLimits(5));

  test('winrate is 50 plus the base, even when the base is exactly 0', () => {
    expect(of(cand([stat('base', 2.1)])).winrate).toBe(52.1);
    expect(of(cand([stat('base', -3.3)])).winrate).toBe(46.7);
    expect(of(cand([])).winrate).toBe(50);
  });

  test('low sample has no winrate and shows the note', () => {
    const low = of(cand([stat('base', 2), stat('lane', 2, '1')], true));
    expect(low).toMatchObject({ winrate: null, note: SAMPLE_TEXT });
    expect(low.pros).toHaveLength(1);
    const off = of(cand([stat('base', -3)], true));
    expect(off).toMatchObject({ pros: [], note: SAMPLE_TEXT });
    expect(texts(off.cons)).toEqual(['Fuera de su rol: Casi no se juega aquí: es una estimación con pocos datos.']);
  });

  test('general strength is not a reason, except against a champion outside its role', () => {
    const strong = { kind: 'base' as const, points: 0, raw: 2.1 };
    expect(of(cand([strong]))).toMatchObject({ winrate: 52.1, pros: [], cons: [], note: NEUTRAL_TEXT });
    expect(of(cand([strong]), GUIDE)).toMatchObject({ pros: [], cons: [], note: null });
    const off = of(cand([stat('base', -4.6), stat('lane', -2, '1')]));
    expect(texts(off.cons)).toEqual([
      'Fuera de su rol: Casi no se juega aquí, y rinde peor.', 'Mal matchup (Zed)',
    ]);
    // De la que más pesa a la que menos, y jugar fuera de rol no saca a otra que pesa.
    const small = explain({ candidate: cand([stat('base', -0.6), ...['1', '2', '3'].map((c, i) => stat('vs', -1 - i, c))]), meta, met: met() }, pickLimits(5));
    expect(small.cons.map((l) => l.points)).toEqual([-3, -2, -1, -0.6]);
  });

  test('the frontline reason names who needs it, or who the team has to face', () => {
    const named = (points: number, conditions: MetConditions) => {
      const out = run([rule({ rule: 'frontline', points })], undefined, conditions);
      return [...out.pros, ...out.cons];
    };
    expect(named(1, met({ allyCarry: ['1'] }))).toEqual(['Da primera línea: Es la primera línea que le faltaba a Zed.']);
    expect(named(-1, met({ enemyDive: ['1'] }))).toEqual(['Sin primera línea: Nadie aguanta delante contra Zed.']);
  });

  test('neutral text only when nothing remains', () => {
    expect(of(cand([])).note).toBe('Pick neutro: ningún factor pesa mucho a favor ni en contra');
    const guided = of(cand([]), GUIDE);
    expect(guided.note).toBeNull();
    expect(flat(guided.plan!)).toBe('Entra con [Q] y cierra con [R].');
  });
});

describe('guide tips', () => {
  const all = met({ allyNoTank: [], enemyTanks: ['3', '5'], enemyMelee: ['1', '3', '4'], laneMelee: ['1'] });

  test('only met conditions, by specificity: lane, named champions, absences', () => {
    const out = run([], GUIDE, all, { pros: 9, cons: 9 });
    expect(out.pros).toEqual([
      'Castiga a Zed con [Q].', '[P] derrite a Annie y Azir.', 'Zed, Annie e Irelia quedan cerca de [R].', 'Haces de tanque con [W].',
    ]);
    expect(out.cons).toEqual([]);
  });

  test('a measured matchup is explained with the tip about that rival, measured first', () => {
    const factors = [stat('syn', 1, '2'), stat('lane', 2, '1')];
    expect(run(factors, GUIDE, all).pros).toEqual([
      'Buen matchup (Zed): Castiga a Zed con [Q].', 'Buena sinergia (Jinx)', '[P] derrite a Annie y Azir.', 'Zed, Annie e Irelia quedan cerca de [R].',
    ]);
    expect(run(factors, GUIDE, all, ROW_LIMITS).pros).toEqual(['Buen matchup (Zed): Castiga a Zed con [Q].', '[P] derrite a Annie y Azir.']);
  });

  test('what moves the grade goes first, with its points, and takes the place of tips', () => {
    const lines = (factors: Factor[]) => explain({ candidate: cand(factors), guide: GUIDE, meta, met: all }, pickLimits(5)).pros
      .map((l) => [told(l), l.points]);
    expect(lines([stat('syn', 0.6, '2'), stat('lane', 2, '1'), stat('vs', 0.2, '4')])).toEqual([
      ['Buen matchup (Zed): Castiga a Zed con [Q].', 2], ['Buena sinergia (Jinx)', 0.6],
      ['Rival favorable (Irelia): Irelia, Zed y Annie quedan cerca de [R].', 0.2], ['[P] derrite a Annie y Azir.', undefined],
    ]);
    expect(lines([stat('syn', 0.6, '2'), stat('lane', 2, '1'), stat('vs', 0.9, '4'), stat('syn', 0.7, '3')]).map(([, p]) => p)).toEqual([2, 0.9, 0.7, 0.6]);
  });

  test('the measured champion goes first in its tip, without those measured on the other side', () => {
    expect(run([stat('vs', 1.5, '5')], GUIDE, all).pros[0]).toBe('Rival favorable (Azir): [P] derrite a Azir y Annie.');
    expect(run([stat('vs', 1.5, '5'), stat('vs', -1, '3')], GUIDE, all).pros[0]).toBe('Rival favorable (Azir): [P] derrite a Azir.');
  });

  test('a champion named as an example in favour is not named against', () => {
    const tips = (who: string[]) => run([stat('vs', 1.5, '5')], GUIDE, met({ enemyTanks: ['3', '5'], enemyDive: who }));
    expect(tips(['1', '3']).cons).toEqual(['Zed te alcanzan.']);
    expect(tips(['3', '5']).cons).toEqual([]);
  });

  test('a tip does not praise the lane rival that usually takes more farm', () => {
    const farm: Factor = { kind: 'lead', raw: -9, points: 0, champ: '1' };
    const out = run([farm], GUIDE, met({ laneMelee: ['1'], enemyTanks: ['1', '5'] }));
    expect(out.pros).toEqual(['[P] derrite a Azir.']);
    expect(out.cons).toEqual([expect.stringContaining('9 súbditos menos que Zed')]);
  });

  test('rules name the champions that trigger them', () => {
    const out = run([rule({ rule: 'enemyTanks', effect: 'counters', points: 2 })], undefined, met({ enemyTanks: ['3', '5'] }));
    expect(out.pros).toEqual(['Baja a los tanques: Su daño verdadero atraviesa a Annie y Azir.']);
  });

  test('a condition with tips on both sides only shows when a factor backs it', () => {
    const guide: Guide = { ...GUIDE, bad: [...GUIDE.bad, { when: 'laneMelee', text: '{who} te gana.' }] };
    const conds = met({ laneMelee: ['1'] });
    expect(run([], guide, conds)).toMatchObject({ pros: [], cons: [] });
    expect(run([stat('lane', -2, '1')], guide, conds)).toMatchObject({ pros: [], cons: ['Mal matchup (Zed): Zed te gana.'] });
  });

  test('a lane tip that contradicts the measured matchup is left out', () => {
    expect(run([stat('lane', -0.1, '1')], GUIDE, met({ laneMelee: ['1'] })).pros).toEqual([]);
  });

  test('in the jungle, lane tips speak of the duel and those about the wave are dropped', () => {
    const guide: Guide = { ...GUIDE, good: [
      { when: 'laneMelee', text: 'Gana a {who} en la línea.' }, { when: 'laneTank', text: 'Limpia la oleada.' },
    ] };
    const e = explain({ candidate: cand([]), guide, meta, met: met({ laneMelee: ['1'], laneTank: ['1'] }), role: 'JUNGLE' }, pickLimits(5));
    expect(texts(e.pros)).toEqual(['Gana a Zed en el duelo.']);
  });

  test('the general plan only shows when nothing is specific to the draft', () => {
    expect(run([stat('lane', 2, '1')], GUIDE, all).plan).toBeNull();
  });

  test('a rule is told with the met tip that says the same', () => {
    const tanks = rule({ rule: 'enemyTanks', effect: 'counters', points: 2 });
    const noTank = rule({ rule: 'frontline', points: 1 });
    expect(run([tanks, noTank], GUIDE, all, ROW_LIMITS).pros).toEqual(['Baja a los tanques: [P] derrite a Annie y Azir.', 'Castiga a Zed con [Q].']);
    expect(run([tanks, noTank], GUIDE, all, { pros: 9, cons: 9 }).pros.join()).not.toMatch(/daño verdadero|le faltaba/);
    expect(run([tanks], GUIDE).pros).toEqual(['Baja a los tanques: Su daño verdadero atraviesa a los tanques rivales.']); // consejo no cumplido
  });

  test('a tip only replaces a rule on the same side', () => {
    const out = run([rule({ rule: 'frontline', points: -1 })], GUIDE, met({ allyNoTank: [] }));
    expect(out).toMatchObject({ pros: ['Haces de tanque con [W].'], cons: ['Sin primera línea: Nadie del equipo aguanta delante.'] });
  });

  test('enemy and team damage rules match the tip of their damage type', () => {
    const guide: Guide = {
      ...GUIDE, good: [{ when: 'enemyAD', text: 'Contra AD.' }, { when: 'allyAP', text: 'Aliados AP.' }],
    };
    const out = run([
      rule({ rule: 'enemyDmg', effect: 'counters', points: 1, dmg: 'AD' }), rule({ rule: 'dmgBalance', points: 1, dmg: 'AP' }),
    ], guide, met({ enemyAD: ['1'], allyAP: ['2'] }));
    expect(out.pros).toEqual(['Aguanta su daño: Contra AD.', 'Equilibra el daño: Aliados AP.']);
  });

  test('does not depend on previous calls', () => {
    const factors = [rule({ rule: 'engage', points: 2 })];
    expect(run(factors, GUIDE, all)).toEqual(run(factors, GUIDE, all));
  });
});

describe('ranking', () => {
  const engage = rule({ rule: 'engage', points: 2 });
  const rank = (list: Candidate[], conditions = met(), guides: Record<string, Guide> = {}) =>
    explainRanking(list, meta, conditions, (c) => guides[c]).map((e) => texts(e.pros));

  test('a generic reason already used gives way to the next one', () => {
    const others = [stat('lane', 1.5, '2'), stat('vs', 1, '3')];
    expect(rank([cand([engage, ...others], false, '1'), cand([engage, ...others], false, '4')])).toEqual([
      ['Abre las peleas: Nadie más del equipo puede empezarlas.', 'Buen matchup (Jinx)'],
      ['Buen matchup (Jinx)', 'Rival favorable (Annie)'],
    ]);
  });

  test('it stays when there is no other', () => {
    expect(rank([cand([engage], false, '1'), cand([engage], false, '4')])).toEqual([
      ['Abre las peleas: Nadie más del equipo puede empezarlas.'], ['Abre las peleas: Nadie más del equipo puede empezarlas.'],
    ]);
  });

  test('it is dropped when the champion already has something else to show', () => {
    const second = cand([engage, rule({ rule: 'frontline', points: 1 })], false, '4');
    expect(rank([cand([engage], false, '1'), second])[1]).toEqual(['Da primera línea: Es la primera línea que le faltaba al equipo.']);
  });

  test('a reason that was not shown does not count as used', () => {
    const strong = [stat('lane', 5, '2'), stat('vs', 4, '3')];
    expect(rank([cand([...strong, engage], false, '1'), cand([engage], false, '4')])[1]).toEqual(['Abre las peleas: Nadie más del equipo puede empezarlas.']);
  });

  test('the replacement still mixes tips and factors', () => {
    const conditions = met({ laneMelee: ['2'], enemyTanks: ['3', '5'] });
    const out = rank(
      [cand([engage], false, '1'), cand([engage, stat('lane', 1, '2')], false, '4')], conditions, { 4: GUIDE },
    );
    expect(out[1]).toEqual(['Buen matchup (Jinx): Castiga a Jinx con [Q].', '[P] derrite a Annie y Azir.']);
  });
});

describe('lead', () => {
  const lead = (raw: number): Factor => ({ kind: 'lead', raw, points: 0, champ: '2' });
  const run2 = (factors: Factor[], role: 'TOP' | 'MIDDLE' | 'BOTTOM' | 'UTILITY' | 'JUNGLE' = 'TOP', guide?: Guide, limits = pickLimits(5)) => {
    const e = explain({ candidate: cand(factors), guide, meta, met: met(), role }, limits);
    return { pros: texts(e.pros), cons: texts(e.cons), note: e.note };
  };

  test('a lead of 4 or more goes to pros, a deficit to cons, with a natural sentence', () => {
    expect(run2([lead(7.6)]).pros).toEqual(['Suele llegar a los 10 minutos con 8 súbditos de ventaja sobre Jinx.']);
    expect(run2([lead(-4)]).cons).toEqual(['Suele llegar a los 10 minutos con 4 súbditos menos que Jinx.']);
    expect(run2([lead(-4)]).pros).toEqual([]);
  });

  test('under 4 says nothing', () => {
    expect(run2([lead(3.9)])).toMatchObject({ pros: [], cons: [] });
    expect(run2([lead(-3.9)])).toMatchObject({ pros: [], cons: [] });
  });

  test('the text fits the role', () => {
    expect(run2([lead(6)], 'BOTTOM').pros[0]).toMatch(/^Su línea suele llegar a los 10 minutos con 6 súbditos de ventaja sobre la línea con Jinx\.$/);
    expect(run2([lead(-6)], 'UTILITY').cons[0]).toMatch(/^Su línea .* 6 súbditos menos que la línea con Jinx\.$/);
    expect(run2([lead(6)], 'JUNGLE').pros[0]).toBe('Suele llegar a los 10 minutos con 6 de farm más que Jinx.');
    expect(run2([lead(-6)], 'JUNGLE').cons[0]).toBe('Suele llegar a los 10 minutos con 6 de farm menos que Jinx.');
    for (const role of ['TOP', 'MIDDLE', 'BOTTOM', 'UTILITY', 'JUNGLE'] as const) expect(run2([lead(-6)], role).cons.join()).not.toContain('-');
  });

  test('without a lane rival there is no line', () => {
    expect(run2([{ kind: 'lead', raw: 9, points: 0 }])).toMatchObject({ pros: [], cons: [] });
  });

  test('a lane matchup that says the opposite hides it, one that agrees comes first', () => {
    expect(run2([lead(9), stat('lane', -2, '2')])).toMatchObject({ pros: [], cons: ['Mal matchup (Jinx)'] });
    expect(run2([lead(9), stat('lane', -0.1, '2')]).pros).toEqual([expect.stringContaining('9 súbditos de ventaja')]); // demasiado chico para contradecir
    // Nada más explica el matchup: la ventaja es su porqué, y no se repite aparte.
    const why = (lane: number, ahead: number) => {
      const e = explain({ candidate: cand([lead(ahead), stat('lane', lane, '2')]), guide: undefined, meta, met: met(), role: 'TOP' }, { pros: 5, cons: 5 });
      return [...e.pros, ...e.cons].map((l) => (l.why ?? l.parts).join(''));
    };
    expect(why(2, 9)).toEqual([LANE_WHY('TOP', true, true, 9)]);
    expect(why(2, -9)).toEqual([LANE_WHY('TOP', true, false, 9)]);
    expect(why(-2, 9)).toEqual([LANE_WHY('TOP', false, true, 9)]);
  });

  test('comes after guide tips and before the generic range line', () => {
    const guide: Guide = { plan: 'x', good: [{ when: 'laneMelee', text: 'Castiga a {who}.' }], bad: [] };
    const rangeMeta = { champions: { 1: { id: 'Zed', name: 'Zed', range: 125 }, 2: { id: 'Jinx', name: 'Jinx', range: 525 } } } as unknown as Meta;
    const candidate = cand([{ kind: 'lead', raw: 9, points: 0, champ: '1' }], false, '2');
    const e = explain({ candidate, guide, meta: rangeMeta, met: met({ laneMelee: ['1'] }), role: 'TOP' }, { pros: 5, cons: 2 });
    expect(texts(e.pros)).toEqual([
      'Castiga a Zed.', 'Suele llegar a los 10 minutos con 9 súbditos de ventaja sobre Zed.',
      'Pega desde 525 de alcance contra 125 de Zed: castiga cada último golpe.',
    ]);
  });

  test('a weighted lead is not a scored factor and no line repeats it', () => {
    const e = run2([{ ...lead(9), points: 5 }]);
    expect(e.pros).toEqual(['Suele llegar a los 10 minutos con 9 súbditos de ventaja sobre Jinx.']);
  });

  test('repeats into the ranking as a line in every row', () => {
    const out = explainRanking([cand([lead(9)]), cand([lead(9)])], meta, met(), () => undefined, 'TOP');
    expect(out.map((e) => texts(e.pros).length)).toEqual([1, 1]);
  });
});

describe('range', () => {
  // Zed (1) cuerpo a cuerpo y Jinx (2) a distancia, como en attributes.json.
  const rangeMeta = { champions: { 1: { id: 'Zed', name: 'Zed', range: 125 }, 2: { id: 'Jinx', name: 'Jinx', range: 525 } } } as unknown as Meta;
  const GOOD = 'Pega desde 525 de alcance contra 125 de Zed: castiga cada último golpe.';
  const BAD = 'Jinx pega desde 525 de alcance contra sus 125: conviene cambiar golpes cuando gaste una habilidad.';
  const duel = (champ: '1' | '2', factors: Factor[] = [], guide?: Guide, role: 'TOP' | 'JUNGLE' | 'UTILITY' = 'TOP', limits = pickLimits(5)) => {
    const conditions = champ === '2' ? met({ laneMelee: ['1'] }) : met({ laneRanged: ['2'] });
    const e = explain({ candidate: cand(factors, false, champ), guide, meta: rangeMeta, met: conditions, role }, limits);
    return { pros: texts(e.pros), cons: texts(e.cons), conditions };
  };

  test('shows the advantage as a pro and the disadvantage as a con, once', () => {
    expect(duel('2')).toMatchObject({ pros: [GOOD], cons: [] });
    expect(duel('1')).toMatchObject({ pros: [], cons: [BAD] });
  });

  test('supports do not last hit', () => {
    expect(duel('2', [], undefined, 'UTILITY').pros).toEqual(['Pega desde 525 de alcance contra 125 de Zed: puede hostigar desde más lejos.']);
  });

  test('does not touch the shared conditions', () => {
    const { conditions } = duel('2');
    expect(conditions.laneOutranges).toBeNull();
  });

  test('nothing in jungle', () => {
    expect(duel('2', [], undefined, 'JUNGLE').pros).toEqual([]);
  });

  test('a guide tip on the same condition replaces the generic line', () => {
    const guide: Guide = { plan: 'x', good: [{ when: 'laneOutranges', text: 'Pega y retrocede con {Q}.' }], bad: [] };
    expect(duel('2', [], guide).pros).toEqual(['Pega y retrocede con [Q].']);
  });

  test('a guide tip can use the condition', () => {
    const guide: Guide = { plan: 'x', good: [], bad: [{ when: 'laneOutranged', text: 'No te quedes en su alcance.' }] };
    expect(duel('1', [], guide).cons).toEqual(['No te quedes en su alcance.']);
  });

  test('a measured matchup comes first and a contrary one hides the line', () => {
    expect(duel('2', [stat('lane', 2, '1')]).pros).toEqual(['Buen matchup (Zed)', GOOD]);
    expect(duel('2', [stat('lane', -2, '1')])).toMatchObject({ pros: [], cons: ['Mal matchup (Zed)'] });
  });

  test('a tip that already praises the same rival hides the line', () => {
    const guide: Guide = { plan: 'x', good: [{ when: 'laneRanged', text: 'Bloquea los disparos de {who}.' }], bad: [] };
    expect(duel('1', [], guide)).toMatchObject({ pros: ['Bloquea los disparos de Jinx.'], cons: [] });
  });

  test('a lead line that says the opposite hides the range line, a small one does not', () => {
    const lead = (raw: number, champ: '1' | '2'): Factor => ({ kind: 'lead', raw, points: 0, champ });
    expect(duel('2', [lead(-6, '1')])).toMatchObject({ pros: [], cons: [expect.stringContaining('6 súbditos menos que Zed')] });
    expect(duel('1', [lead(6, '2')])).toMatchObject({ pros: [expect.stringContaining('6 súbditos de ventaja sobre Jinx.')], cons: [] });
    expect(duel('2', [lead(-3.9, '1')]).pros).toEqual([GOOD]);
    expect(duel('2', [lead(6, '1')]).pros).toEqual([expect.stringContaining('súbditos de ventaja'), GOOD]);
  });

  test('the ranking shows it once', () => {
    const conditions = met({ laneMelee: ['1'] });
    const out = explainRanking([cand([], false, '2'), cand([], false, '2')], rangeMeta, conditions, () => undefined, 'TOP');
    expect(out.map((e) => texts(e.pros))).toEqual([[GOOD], []]);
  });
});

test('a tip does not name a rival the measured matchup puts on the other side, and is dropped if nobody else is left', () => {
  const guide: Guide = { plan: '', good: [{ when: 'enemySquishy', text: 'Elimina a {who}' }], bad: [] };
  const losing = [stat('vs', -1, '3')];
  expect(run(losing, guide, met({ enemySquishy: ['3', '5'] })).pros).toContain('Elimina a Azir');
  expect(run(losing, guide, met({ enemySquishy: ['3'] })).pros).toEqual([]);
  expect(run([], guide, met({ enemySquishy: ['3', '5'] })).pros).toContain('Elimina a Annie y Azir');
});

describe('a tip and a general reason never tell the same idea twice', () => {
  const against = (champ: string, role: 'TOP' | 'MIDDLE', factors: Factor[], tip: Guide['bad'][number], who: string[]) => {
    const guide: Guide = { plan: '', good: [], bad: [tip] };
    return explain({ candidate: cand(factors, false, champ), guide, meta, met: met({ [tip.when]: who }), role }, pickLimits(5)).cons;
  };
  const rival = (kind: 'lane' | 'vs', champ: string, raw: number, role: string) => ({ ...stat(kind, raw, champ), role }) as Factor;

  test('a loose tip is dropped if a measured rival already told it', () => {
    const tip = { when: 'enemyBurst', text: 'La descarga de {who} llega antes que {E}.' } as const;
    const burst = EDGE_TEXTS.burst('Annie', 'Azir');
    const cons = against('5', 'MIDDLE', [rival('lane', '3', -1, 'MIDDLE')], tip, ['1', '3']);
    expect(cons.map(({ why }) => flat(why ?? []))).toEqual([burst]);
    expect(texts(against('5', 'MIDDLE', [], tip, ['1', '3']))).toEqual(['La descarga de Zed y Annie llega antes que [E].']);
  });

  test('after a tip about control, another rival gets a different reason', () => {
    const ids = { 1: 'Camille', 2: 'Lissandra', 3: 'Varus' };
    const wide = { champions: Object.fromEntries(Object.entries(ids).map(([c, id]) => [c, { id, name: id }])) } as unknown as Meta;
    const guide: Guide = { plan: '', good: [], bad: [{ when: 'enemyCC', text: 'Un control de {who} corta {E}.' }] };
    const why = (factors: Factor[]) => explain(
      { candidate: cand(factors), guide, meta: wide, met: met({ enemyCC: ['2', '3'] }), role: 'TOP' }, pickLimits(5),
    ).cons.map((l) => flat(l.body ?? l.why ?? []));
    const [mid, bot] = [rival('vs', '2', -2, 'MIDDLE'), rival('vs', '3', -1, 'BOTTOM')];
    expect(why([mid, bot])).toEqual(['Un control de Lissandra y Varus corta [E].', expect.not.stringContaining('control')]);
  });

  test('being harassed from range by the same rival is told once', () => {
    const guide: Guide = { plan: '', good: [], bad: [
      { when: 'lanePoke', text: 'El hostigamiento de {who} lo desgasta.' },
      { when: 'laneRanged', text: '{who} lo hostiga de lejos.' },
      { when: 'enemyPoke', text: 'El asedio de {who} lo deja sin vida.' },
    ] };
    const cons = (factors: Factor[], enemyPoke: string[]) => run(factors, guide, met({ lanePoke: ['3'], laneRanged: ['3'], enemyPoke })).cons;
    expect(cons([], ['3'])).toEqual(['El hostigamiento de Annie lo desgasta.']);
    expect(cons([stat('lane', -1, '3')], ['3'])).toEqual(['Mal matchup (Annie): El hostigamiento de Annie lo desgasta.']);
    expect(cons([], ['3', '5'])).toEqual(['El hostigamiento de Annie lo desgasta.', 'El asedio de Annie y Azir lo deja sin vida.']);
  });

  test('the range line is left out if a tip already says that rival hits from afar', () => {
    const ranges = { champions: { 1: { id: 'Zed', name: 'Zed', range: 125 }, 3: { id: 'Annie', name: 'Annie', range: 625 } } } as unknown as Meta;
    const cons = (bad: Guide['bad'], some: Partial<MetConditions>) => texts(explain({
      candidate: cand([]), guide: { plan: '', good: [], bad }, meta: ranges, met: met(some), role: 'TOP',
      enemies: { TOP: '3', JUNGLE: null, MIDDLE: null, BOTTOM: null, UTILITY: null },
    }, pickLimits(5)).cons);
    expect(cons([], { laneRanged: ['3'] })).toEqual([expect.stringContaining('Annie pega desde 625')]);
    expect(cons([{ when: 'lanePoke', text: 'El hostigamiento de {who} lo desgasta.' }], { laneRanged: ['3'], lanePoke: ['3'] })).toEqual(['El hostigamiento de Annie lo desgasta.']);
  });

  test('dodging and engaging are told once per rival too', () => {
    const guide: Guide = { plan: '', good: [], bad: [
      { when: 'laneMobile', text: 'Los saltos de {who} esquivan {Q}.' }, { when: 'enemyMobile', text: '{who} escapan de {E}.' },
      { when: 'laneEngage', text: 'Una entrada de {who} lo alcanza.' }, { when: 'enemyDive', text: 'Nada frena a {who}.' },
    ] };
    const cons = (team: string[]) => run([], guide, met({ laneMobile: ['3'], enemyMobile: team, laneEngage: ['4'], enemyDive: ['4'] })).cons;
    expect(cons(['3'])).toEqual(['Los saltos de Annie esquivan [Q].', 'Una entrada de Irelia lo alcanza.']);
    expect(cons(['3', '5'])).toContain('Annie y Azir escapan de [E].');
  });

  test('the poke rule does not name a rival the other side already judged', () => {
    const poke = (points: number) => rule({ rule: 'enemyPoke', points, effect: 'counters' });
    const seen = met({ enemyPoke: ['3', '5'] });
    expect(run([poke(-0.3), stat('vs', 1, '3')], undefined, seen).cons).toEqual(['Sufre el poke: Le cuesta entrar sobre Azir y pierde vida desde lejos.']);
    expect(run([poke(-0.3), stat('vs', 1, '3'), stat('vs', 1, '5')], undefined, seen).cons).toEqual(['Sufre el poke: Le cuesta entrar sobre quien desgasta de lejos.']);
    const guide: Guide = { plan: '', good: [], bad: [{ when: 'enemyPoke', text: 'El asedio de {who} lo alcanza.' }] };
    expect(run([poke(-0.3), stat('vs', 1, '3'), stat('vs', 1, '5')], guide, seen).cons).toEqual(['Sufre el poke: Le cuesta entrar sobre quien desgasta de lejos.']);
    expect(run([poke(0.3), stat('vs', -1, '3')], undefined, seen).pros).toEqual(['Castiga el poke: Puede forzar la pelea sobre Azir.']);
  });

  test('a tip about tanks already told by a matchup is not repeated by the rule', () => {
    const tanks = rule({ rule: 'enemyTanks', points: 0.4, effect: 'counters', via: 'true' });
    const pros = (factors: Factor[]) => run(factors, GUIDE, met({ enemyTanks: ['4'] })).pros;
    expect(pros([tanks])).toEqual([expect.stringContaining('[P] derrite a Irelia.')]);
    expect(pros([stat('vs', 1, '4'), tanks])).toEqual(['Rival favorable (Irelia): [P] derrite a Irelia.', expect.not.stringContaining('Irelia')]);
  });
});

test('guideOf looks up by Data Dragon id', () => {
  const m = { champions: { 32: { id: 'Amumu', name: 'Amumu' }, 999: { id: 'Nadie', name: 'Nadie' } } } as unknown as Meta;
  expect(guideOf('32', m)?.plan).toEqual(expect.any(String));
  expect(guideOf('999', m)).toBeUndefined();
  expect(guideOf('x', m)).toBeUndefined();
});

describe('es', () => {
  test('LEGAL is verbatim', () => {
    expect(PRODUCT).toBe('Contrapick');
    expect(LEGAL).toEqual([
      "Contrapick isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.",
      'Contrapick was created under Riot Games\' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.',
    ]);
  });

  test('role names', () => {
    expect(ROLE_NAMES).toEqual({ TOP: 'Top', JUNGLE: 'Jungla', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Soporte' });
  });
});
