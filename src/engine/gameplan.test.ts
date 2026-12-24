import { afterEach, describe, expect, test } from 'vitest';
import rawAttributes from '../data/attributes.json';
import { ROLES, type ChampAttrs, type ChampId, type Draft, type JungleProfile, type Meta, type Role, type Team } from '../shared/types';
import { NEUTRAL } from './config';
import { PLAN_TEXTS } from '../i18n/es';
import { laneMatchup } from './explain';
import { curveOf, gamePlan, phases, readTeam } from './gameplan';
import type { Candidate } from './score';

// Atributos propios de la prueba, para no depender de los valores del archivo.
const attributes = rawAttributes as unknown as Record<string, ChampAttrs>;
const ENEMIES = ['e1', 'e2', 'e3', 'e4', 'e5'];
const ALLIES = ['a1', 'a2', 'a3', 'a4', 'me'];
const ids = [...ENEMIES, ...ALLIES];
const jungle = (invade: number, duels: number): JungleProfile =>
  ({ clear: 60, ganks: 1, duels, presence: 0.5, objectives: 5, invade });
let meta = {
  champions: Object.fromEntries(ids.map((c) => [c, { id: `test-${c}`, name: c }])),
  jungle: {} as Record<ChampId, JungleProfile>,
} as unknown as Meta;

// El jugador es JUNGLE en azul; su rival de jungla es e2.
const draft: Draft = {
  playerSide: 'blue', playerRole: 'JUNGLE', bans: { blue: [], red: [] },
  blue: { TOP: 'a1', JUNGLE: null, MIDDLE: 'a2', BOTTOM: 'a3', UTILITY: 'a4' },
  red: Object.fromEntries(ROLES.map((r, i) => [r, ENEMIES[i]!])) as Team,
};
const setAttrs = (changes: Record<ChampId, Partial<ChampAttrs>>) => {
  for (const c of ids) attributes[`test-${c}`] = { ...NEUTRAL, ...changes[c] };
  meta = { ...meta }; // los atributos se recuerdan por `meta`
};
afterEach(() => {
  for (const c of ids) delete attributes[`test-${c}`];
  meta.jungle = {};
  delete meta.phases;
});
const some = (cs: string[], a: Partial<ChampAttrs>) => Object.fromEntries(cs.map((c) => [c, a]));
const members = (cs: string[]) => cs.map((c): [ChampId, ChampAttrs] => [c, attributes[`test-${c}`]!]);
const texts = () => Object.values(gamePlan(draft, meta, 'me').phases).flatMap((p) => p.steps).map((l) => `${l.tone} ${l.step.join(': ')}`);

describe('team style', () => {
  test('a team that stands out in one style takes it, with the champions that make it', () => {
    setAttrs({ ...some(['e1', 'e2', 'e3'], { poke: 3 }), e4: { poke: 2 } });
    expect(readTeam(members(ENEMIES))).toEqual({ style: 'poke', who: ['e1', 'e2', 'e3', 'e4'] });
  });

  test('a team that stands out in nothing has no clear style', () => {
    setAttrs(some(ENEMIES, { engage: 0, frontline: 1, peel: 0, cc: 0 }));
    expect(readTeam(members(ENEMIES)).style).toBeNull();
  });

  test('a style needs someone who carries it: small traits added up are not a plan', () => {
    setAttrs(some(ENEMIES, { engage: 0, frontline: 0, peel: 0, cc: 0, poke: 1, split: 1 }));
    expect(readTeam(members(ENEMIES))).toEqual({ style: null, who: [] });
  });
});

test('phases go to the team whose curves add up 4 points more in each one', () => {
  expect(phases([[2, 0, -2], [1, 1, 0]], [[-2, 0, 2], [0, 0, 0]])).toEqual({
    early: { edge: 'ally', lead: 5 }, mid: { edge: 'even', lead: 1 }, late: { edge: 'enemy', lead: -4 },
  });
});

test('measured curves replace the theory from scaling', () => {
  setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'late' } });
  expect(curveOf(meta, 'me', 'JUNGLE', attributes['test-me']!)).toEqual({ curve: [-2, 0, 2], measured: false });
  expect(gamePlan(draft, meta, 'me').phases.early.edge).toBe('enemy'); // por teoría, cinco de early
  // Medidos, los cinco rinden mejor en partidas largas: el early pasa al propio equipo.
  meta.phases = Object.fromEntries(ENEMIES.map((e, i) => [`${e}|${ROLES[i]}`, [-2, 0, 2]]));
  const plan = gamePlan(draft, meta, 'me');
  expect(plan.phases.early.edge).toBe('ally');
  expect(plan.measured).toBe(false); // 5 de 10
  meta.phases = { ...meta.phases, 'me|JUNGLE': [3, 0, -3] };
  expect(gamePlan(draft, meta, 'me').measured).toBe(true);
});

describe('lines', () => {
  test('a late pick against an early enemy has to survive the early game', () => {
    setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'late' } });
    expect(texts()).toContain('bad No regales bajas: Es el momento fuerte de e1, e2 y e3: me solo tiene que llegar a su late');
  });

  test('cutting channels, and having them cut', () => {
    setAttrs({ e3: { channel: 2 }, me: { interrupt: 2 } });
    expect(texts()).toContain('good Interrumpe a quien canaliza: Un control de me corta lo que canaliza e3');
    setAttrs({ ...some(['e1', 'e4'], { interrupt: 2 }), me: { channel: 2 } });
    expect(texts()).toContain('bad Espera antes de canalizar: e1 y e4 pueden cortar a me: deja que gasten su control primero');
  });

  test('jungle priority comes from lanes that clear fast and are not late', () => {
    setAttrs(some(['a1', 'a2'], { waveclear: 2 }));
    expect(texts()).toContain('good Invade y pelea los objetivos: a1 y a2 ganan prioridad en sus líneas y llegan antes');
    setAttrs({ ...some(ENEMIES, { mobility: 2 }), a1: { waveclear: 2 } });
    expect(texts()).toContain('good Juega hacia donde hay prioridad: a1 limpia rápido su línea y llega primero: pelea los objetivos de ese lado');
    setAttrs(some(['a1', 'a2', 'a3'], { waveclear: 0 }));
    expect(texts()).toContain('bad Juega de tu lado del mapa: Ninguna línea tiene prioridad clara: invadir es arriesgado');
  });

  test('invades and defending them use the measured jungle numbers', () => {
    setAttrs(some(['a1'], { waveclear: 2 }));
    meta.jungle = { me: jungle(15, 1.5), e2: jungle(10, 1), x: jungle(10, 1), y: jungle(10, 1) };
    expect(texts()).toContain('good Roba monstruos: me se lleva 15 de la jungla rival por partida, contra 10 de e2');
    setAttrs({}); // sin una línea que llegue a ayudar, invadir se aconseja una sola vez y con cuidado
    expect(texts()).toContain('good Roba sin que te vean: me se lleva 15 monstruos rivales por partida, pero ninguna línea llega a ayudar: entra cuando e2 esté en otro lado');
    expect(texts().join()).not.toMatch(/Roba monstruos|Juega de tu lado del mapa/);
    meta.jungle = { me: jungle(9, 0.8), e2: jungle(15, 1.5), x: jungle(10, 1), y: jungle(10, 1) };
    expect(texts()).toContain('bad Pide ayuda antes de responder: e2 roba 15 monstruos por partida, y me pierde el duelo');
  });

  test('the jungle duel is not told against the measured matchup', () => {
    setAttrs({});
    meta.jungle = { me: jungle(9, 0.8), e2: jungle(15, 1.5), x: jungle(10, 1), y: jungle(10, 1) };
    const early = (lane: number) => gamePlan(draft, meta, 'me', lane).phases.early.steps.map(({ step }) => step[0]);
    expect(early(-1)).toContain('Pide ayuda antes de responder');
    expect(early(1)).not.toContain('Pide ayuda antes de responder');
  });

  test('a lost duel turns the advice to invade into fighting for objectives', () => {
    setAttrs(some(['a1', 'a2'], { waveclear: 2 }));
    meta.jungle = { me: jungle(15, 1), e2: jungle(10, 1), x: jungle(10, 1), y: jungle(10, 1) };
    const early = (lane: number) => gamePlan(draft, meta, 'me', lane).phases.early.steps.map(({ step }) => step[0]);
    expect(early(1)).toEqual(expect.arrayContaining(['Roba monstruos']));
    expect(early(-1)).toContain('Pelea los objetivos sin invadir');
    expect(early(-1)).not.toContain('Roba monstruos');
  });

  test('a split pusher can pressure a side lane', () => {
    setAttrs({ me: { split: 2 } });
    expect(texts()).toContain('good Presiona un costado: me obliga a un rival a responder, y tu equipo pelea contra uno menos');
  });

  test('every phase says what to do, and never more than two things', () => {
    for (const role of ROLES) {
      setAttrs({ e2: { dive: 3, engage: 3 }, e3: { channel: 2, scaling: 'late', ranged: true }, me: { interrupt: 2, dive: 2 } });
      const d: Draft = { ...draft, playerRole: role, blue: { ...draft.blue, JUNGLE: 'a1', TOP: 'a2', MIDDLE: 'a3', BOTTOM: 'a4', UTILITY: 'a4', [role]: null } };
      for (const p of Object.values(gamePlan(d, meta, 'me').phases)) {
        expect(p.steps.length).toBeGreaterThan(0);
        expect(p.steps.length).toBeLessThanOrEqual(2);
      }
    }
  });

  test('a plan that only the pick carries is not called a missing plan', () => {
    setAttrs({ ...some(ALLIES, { poke: 1 }), me: { poke: 3 } });
    expect(gamePlan(draft, meta, 'me').ally).toEqual({ style: 'poke', who: ['me'] });
    expect(texts().join()).not.toContain('no tiene un plan marcado');
  });

  test('the lane advice follows the measured matchup', () => {
    setAttrs({});
    const d: Draft = { ...draft, playerRole: 'TOP', blue: { ...draft.blue, TOP: null, JUNGLE: 'a1' } };
    const first = (lane: number) => gamePlan(d, meta, 'me', lane).phases.early.steps[0]!.step.join(': ');
    expect(first(1)).toContain('Juega agresivo: El matchup contra e1');
    expect(first(-1)).toContain('Ten paciencia: El matchup contra e1');
    expect(first(0)).toContain('contra e1 es pareja');
  });

  test('the lane advice also follows the measured minion lead, and says when the two disagree', () => {
    setAttrs({});
    for (const role of ['TOP', 'UTILITY'] as const) {
      const d: Draft = { ...draft, playerRole: role, blue: { ...draft.blue, JUNGLE: 'a1', TOP: 'a2', [role]: null } };
      const first = (lane: number, lead: number) => gamePlan(d, meta, 'me', lane, lead).phases.early.steps[0]!;
      const texts = PLAN_TEXTS[role === 'TOP' ? 'lane' : 'duo'];
      const rival = d.red[role]!;
      expect(first(1, 9)).toEqual({ tone: 'good', step: texts.ahead(rival) });
      expect(first(0, 9)).toEqual({ tone: 'good', step: texts.farmAhead(rival) });
      expect(first(0, -9)).toEqual({ tone: 'bad', step: texts.farmBehind(rival) });
      expect(first(1, -9)).toEqual({ tone: 'bad', step: texts.farmBehindFine(rival) });
      expect(first(-1, 9)).toEqual({ tone: 'good', step: texts.farmAheadHard(rival) });
      expect(first(1, -3.9).step).toEqual(texts.ahead(rival));
    }
  });

  test('the plan calls the lane what the explanation calls it: by its points, and even if it may be chance', () => {
    const few = { ...meta, K: { base: 1, lane: 100, vs: 1, syn: 1 }, games_in_role: { TOP: {} } } as unknown as Meta; // error: 5 puntos
    const lane = (raw: number, points: number, learned?: number) =>
      laneMatchup({ champ: 'me', factors: [{ kind: 'lane', champ: 'e1', role: 'TOP', raw, points, learned }] } as unknown as Candidate, 'TOP', few);
    expect(lane(2, 1.25)).toBe(0);
    expect(lane(3, 1.9)).toBe(1.9);
    expect(lane(-1, 0.6, 1.2)).toBe(0.6); // lo aprendido pesa más que lo medido
    expect(lane(3, 0.1, -1.8)).toBe(0);
    expect(laneMatchup({ champ: 'me', factors: [] } as unknown as Candidate, 'TOP', few)).toBe(0);
  });

  describe('steps that go together', () => {
    const plan = (role: Role, lane = 0) => gamePlan({ ...draft, playerRole: role, blue: { ...draft.blue, JUNGLE: 'a1', TOP: 'a2', [role]: null } }, meta, 'me', lane).phases;
    const titles = (role: Role, lane = 0) => Object.values(plan(role, lane)).flatMap((p) => p.steps.map((l) => l.step[0]));

    test('the early advice of the team does not go against the lane', () => {
      setAttrs({ ...some(ENEMIES, { scaling: 'late' }), ...some(ALLIES, { scaling: 'early' }) });
      expect(titles('TOP', 1)).toContain('Busca peleas ya');
      expect(titles('TOP', -1)).toEqual(expect.arrayContaining(['Pelea fuera de tu línea', 'Ten paciencia']));
      expect(titles('TOP', -1)).not.toContain('Busca peleas ya');

      setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'late' } });
      expect(titles('TOP', -1)).toContain('No regales bajas');
      expect(plan('TOP', 1).early.steps[0]!.step.join(': ')).toBe('Cuida el resto del mapa: Es el momento fuerte de e2, e3 y e4: gana tu línea, pero no pelees lejos de ella');

      setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'early' } });
      expect(titles('TOP', 1)).toContain('Responde a sus peleas');
      expect(titles('TOP', -1)).not.toContain('Responde a sus peleas');
    });

    test('a mid who loses the lane is not told to roam', () => {
      setAttrs({ me: { waveclear: 2 } });
      expect(titles('MIDDLE', 1)).toContain('Limpia la oleada y muévete');
      expect(titles('MIDDLE', -1)).not.toContain('Limpia la oleada y muévete');
    });

    test('two teams with the same plan do not get opposite advice', () => {
      setAttrs(some(ids, { poke: 2 }));
      expect(titles('TOP')).toEqual(expect.arrayContaining(['Desgasta antes de pelear', 'Esquiva su desgaste']));
      expect(titles('TOP')).not.toContain('No esperes frente a la torre');
      setAttrs(some(ids, { engage: 2, frontline: 2 }));
      expect(titles('TOP')).toEqual(expect.arrayContaining(['Peleen los cinco juntos', 'Colócate antes que ellos']));
      expect(titles('TOP')).not.toContain('No pelees en pasillos');
    });

    test('nobody is told to save a control that they do not have', () => {
      setAttrs({ ...some(ENEMIES, { dive: 2, mobility: 2 }), me: { cc: 0 } });
      expect(titles('TOP')).toContain('Espera su entrada');
      setAttrs({ ...some(ENEMIES, { dive: 2, mobility: 2 }), me: { cc: 1 } });
      expect(titles('TOP')).toContain('Guarda tu control');
      setAttrs({ e1: { dive: 2 }, a3: { frontline: 0 }, me: { cc: 0, peel: 2 } });
      expect(plan('UTILITY').late.steps[0]!.step[1]).toBe('No te separes de a3: guarda la protección de me para cuando entre e1');
    });

    test('the marksman is protected instead of told to protect the marksman', () => {
      const carry = { ranged: true, scaling: 'late', style: 'sustained' } as const;
      setAttrs({ ...some(['a1', 'a2', 'a4'], { peel: 2 }), me: carry });
      expect(titles('BOTTOM')).toContain('Pega detrás de tu protección');
      setAttrs({ ...some(['a1', 'a2', 'me'], { peel: 2 }), a3: carry });
      expect(titles('UTILITY')).toContain('Protege al tirador');
    });

    test('a support does not push a side lane alone, and an enchanter stays with the one who hits', () => {
      setAttrs({ me: { split: 3 } });
      expect(titles('TOP')).toContain('Presiona un costado');
      expect(titles('UTILITY')).not.toContain('Presiona un costado');
      setAttrs({ a3: { frontline: 0 }, me: { style: 'utility' } });
      expect(plan('UTILITY').late.steps[0]!.step).toEqual(['Quédate junto a quien más pega', 'Guarda la ayuda de me para cuando ataquen a a3']);
    });

    test('the damage to look for is the marksman when nobody else stands out', () => {
      setAttrs({ ...some(['e1', 'e3', 'e4'], { ranged: true }), me: { dive: 2 } });
      expect(plan('TOP').late.steps[0]!.step[1]).toContain('Es e4');
    });
  });

  test('the jungler counts the control of the support to choose a lane', () => {
    setAttrs({ a4: { cc: 3 }, e4: { mobility: 0 } });
    expect(texts()).toContain('good Mira primero bot: a4 puede sujetar a e4, que tiene poco con que escapar');
  });

  test('early allies and the pick are named in a single list', () => {
    setAttrs({ ...some(ALLIES, { scaling: 'early' }), ...some(ENEMIES, { scaling: 'late' }) });
    expect(texts()).toContain('good Busca peleas ya: Con a1, a2 y me, este es el mejor momento de tu equipo');
  });

  test('an early pick makes way only for allies who carry, and never as the marksman', () => {
    setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'early' }, ...some(['a1', 'a2', 'a3'], { scaling: 'late' }), a4: { scaling: 'late', style: 'utility' } });
    expect(texts().join()).toContain('Da paso a quien escala: Es el momento de a1, a2 y a3');
    setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'early' }, ...some(['a1', 'a2', 'a3', 'a4'], { scaling: 'late', style: 'utility' }) });
    expect(texts().join()).not.toContain('Da paso');
    setAttrs({ ...some(ENEMIES, { scaling: 'early' }), me: { scaling: 'early' }, ...some(['a1', 'a2', 'a4'], { scaling: 'late' }) });
    const adc: Draft = { ...draft, playerRole: 'BOTTOM', blue: { ...draft.blue, JUNGLE: 'a3', BOTTOM: null } };
    const late = gamePlan(adc, meta, 'me').phases.late.steps.map((l) => l.step.join(': ')).join();
    expect(late).toContain('No fuerces peleas dudosas');
    expect(late).not.toContain('Da paso');
  });
});
