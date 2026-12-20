import { describe, expect, test } from 'vitest';
import { LEGAL, NEUTRAL_TEXT, PRODUCT, ROLE_NAMES, SAMPLE_TEXT } from '../i18n/es';
import type { Meta } from '../shared/types';
import { EXPLAIN_MAX, EXPLAIN_MIN, explain } from './explain';
import type { RuleHit, RuleId } from './rules';
import type { Candidate, Factor } from './score';

const meta = {
  champions: { '1': { id: 'Zed', name: 'Zed' }, '2': { id: 'Jinx', name: 'Jinx' } },
} as unknown as Meta;

const cand = (factors: Factor[], lowSample = false): Candidate =>
  ({ champ: '1', value: 0, grade: 5, factors, lowSample });
const stat = (kind: 'lane' | 'vs' | 'syn' | 'base', raw: number, champ?: string, weight = 1): Factor =>
  ({ kind, raw, points: raw * weight, champ });
const rule = (hit: Partial<RuleHit> & { rule: RuleId; points: number }): Factor =>
  ({ kind: 'rule', points: hit.points, hit: { effect: 'fixes', ...hit } });
const one = (f: Factor): string => explain(cand([f]), meta)[0]!;

describe('explain', () => {
  test('lists top 3 factors by magnitude', () => {
    const out = explain(cand([
      stat('base', 0.5), stat('lane', 2, '1'), stat('vs', -3, '2', 0.5), stat('syn', 1, '2', 0.5),
      rule({ rule: 'frontline', points: 1.6 }),
    ]), meta);
    expect(out).toEqual([
      'Gana la línea contra Zed (+2,0 % de winrate)',
      'Aporta la primera línea que le faltaba al equipo',
      'Le cuesta contra Jinx (-3,0 %)',
    ]);
    expect(out).toHaveLength(EXPLAIN_MAX);
  });

  test('keeps factor order on ties', () => {
    const out = explain(cand([stat('lane', 1, '2'), stat('lane', 1, '1'), stat('base', 1), stat('base', -1)]), meta);
    expect(out).toEqual([
      'Gana la línea contra Jinx (+1,0 % de winrate)',
      'Gana la línea contra Zed (+1,0 % de winrate)',
      'Fuerte en el parche actual (+1,0 % sobre el promedio)',
    ]);
  });

  test('formats lane with champion name and signed percent', () => {
    expect(one(stat('lane', 2.1, '1'))).toBe('Gana la línea contra Zed (+2,1 % de winrate)');
  });

  test('uses the id when the champion is missing from meta', () => {
    expect(one(stat('lane', 2.1, '999'))).toBe('Gana la línea contra 999 (+2,1 % de winrate)');
  });

  test('vs text shows raw delta, not weighted points', () => {
    expect(one(stat('vs', 4, '1', 0.5))).toBe('Le va bien contra Zed (+4,0 %)');
  });

  test.each([
    ['lane', 2.1, 'Gana la línea contra Zed (+2,1 % de winrate)'],
    ['lane', -2.1, 'Pierde la línea contra Zed (-2,1 %)'],
    ['vs', 2.1, 'Le va bien contra Zed (+2,1 %)'],
    ['vs', -2.1, 'Le cuesta contra Zed (-2,1 %)'],
    ['syn', 2.1, 'Buena sinergia con Zed (+2,1 %)'],
    ['syn', -2.1, 'Mala sinergia con Zed (-2,1 %)'],
    ['base', 2.1, 'Fuerte en el parche actual (+2,1 % sobre el promedio)'],
    ['base', -2.1, 'Débil en el parche actual (-2,1 %)'],
  ] as const)('%s with raw %s', (kind, raw, expected) => {
    expect(one(stat(kind, raw, '1'))).toBe(expected);
  });

  test('uses raw sign even when the points disagree', () => {
    expect(one({ kind: 'lane', raw: -2.1, points: 2.1, champ: '1' })).toBe('Pierde la línea contra Zed (-2,1 %)');
  });

  test.each([
    [{ rule: 'dmgBalance', effect: 'fixes', dmg: 'AD' }, 'Equilibra el daño: tu equipo era casi todo AD'],
    [{ rule: 'dmgBalance', effect: 'lacks', dmg: 'AP' }, 'El equipo queda con casi todo el daño AP, fácil de contrarrestar con ítems'],
    [{ rule: 'frontline', effect: 'fixes' }, 'Aporta la primera línea que le faltaba al equipo'],
    [{ rule: 'frontline', effect: 'lacks' }, 'El equipo queda sin primera línea'],
    [{ rule: 'engage', effect: 'fixes' }, 'Aporta engage para iniciar peleas'],
    [{ rule: 'engage', effect: 'lacks' }, 'El equipo queda sin forma de iniciar peleas'],
    [{ rule: 'peel', effect: 'fixes', ref: '2' }, 'Protege a Jinx, que necesita peel'],
    [{ rule: 'peel', effect: 'lacks', ref: '2' }, 'Jinx queda sin protección'],
    [{ rule: 'enemyDmg', effect: 'counters', dmg: 'AP' }, 'El enemigo tiene casi todo daño AP: su resistencia rinde más'],
    [{ rule: 'enemyHeal', effect: 'counters' }, 'Corta la curación, que el enemigo tiene de sobra'],
    [{ rule: 'enemyShields', effect: 'counters' }, 'Rompe los escudos, que el enemigo tiene de sobra'],
    [{ rule: 'enemyTanks', effect: 'counters' }, 'Su daño verdadero castiga a los tanques enemigos'],
    [{ rule: 'enemyDive', effect: 'counters' }, 'Protege a tu equipo del dive enemigo'],
    [{ rule: 'enemyPoke', effect: 'counters' }, 'Puede entrar rápido y castigar el poke enemigo'],
  ] as const)('rule text %j', (hit, expected) => {
    expect(one(rule({ ...hit, points: 0.5 }))).toBe(expected);
  });

  test('peel text names the candidate when it is the carry', () => {
    expect(one(rule({ rule: 'peel', effect: 'lacks', ref: '1', points: -0.6 }))).toBe('Zed queda sin protección');
  });

  test('skips negative counters and still fills the top 3', () => {
    const out = explain(cand([
      rule({ rule: 'enemyDive', effect: 'counters', points: -5 }),
      stat('lane', 1, '1'), stat('base', 1), stat('syn', 1, '2'), stat('vs', 1, '2'),
    ]), meta);
    expect(out).toHaveLength(3);
    expect(out.join()).not.toContain('dive');
  });

  test('always includes low-sample note', () => {
    expect(explain(cand([stat('lane', 2, '1'), { kind: 'sample', points: -1 }], true), meta)).toEqual([
      'Gana la línea contra Zed (+2,0 % de winrate)',
      SAMPLE_TEXT,
    ]);
    const full = explain(cand([
      stat('lane', 5, '1'), stat('base', 4), stat('vs', 8, '2', 0.5), stat('syn', 6, '2', 0.5), { kind: 'sample', points: -1 },
    ], true), meta);
    expect(full).toHaveLength(EXPLAIN_MAX + 1);
    expect(full.at(-1)).toBe('Muestra baja: pocos datos de este campeón en este rol');
  });

  test('only the note when the sample is the only factor', () => {
    expect(explain(cand([{ kind: 'sample', points: -1 }], true), meta)).toEqual([SAMPLE_TEXT]);
  });

  test('neutral text when nothing passes threshold', () => {
    expect(explain(cand([stat('lane', EXPLAIN_MIN - 0.01, '1')]), meta)).toEqual([
      'Pick neutro: ningún factor pesa mucho a favor ni en contra',
    ]);
    expect(explain(cand([]), meta)).toEqual([NEUTRAL_TEXT]);
    expect(explain(cand([stat('lane', EXPLAIN_MIN, '1')]), meta)).toHaveLength(1);
    expect(explain(cand([stat('lane', EXPLAIN_MIN, '1')]), meta)[0]).not.toBe(NEUTRAL_TEXT);
  });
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
