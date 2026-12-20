import rawGuides from '../data/guides.json';
import { NEUTRAL_TEXT, RULE_TEXTS, SAMPLE_TEXT, STAT_TEXTS } from '../i18n/es';
import type { AbilityKey, ChampId, Meta } from '../shared/types';
import { specificity, type Condition, type MetConditions } from './conditions';
import type { RuleHit } from './rules';
import type { Candidate, Factor } from './score';

export interface Tip { when: Condition; text: string }
export interface Guide { plan: string; good: Tip[]; bad: Tip[] }

export type Part = string | { ability: AbilityKey };
export interface Line {
  parts: Part[];
  key?: string; // solo en las razones genéricas (reglas), para no repetirlas en el ranking
}
export interface Explanation {
  winrate: number | null; // del campeón en el rol, en %
  plan: Part[] | null;
  pros: Line[];
  cons: Line[];
  note: string | null; // muestra baja o pick neutro
}
export interface Limits { pros: number; cons: number }

export const EXPLAIN_MIN = 0.3; // |points| mínimo para mencionar un factor
export const PICK_LIMITS: Limits = { pros: 3, cons: 2 };
export const ROW_LIMITS: Limits = { pros: 2, cons: 1 };
const MAX_NAMES = 3;

const guides = rawGuides as Record<string, Guide>;

export function guideOf(champ: ChampId, meta: Meta): Guide | undefined {
  return guides[meta.champions[champ]?.id ?? ''];
}

const nameOf = (meta: Meta, champ: ChampId | undefined): string =>
  (champ === undefined ? '' : meta.champions[champ]?.name ?? champ);

/** "A, B y C"; "e" ante sonido i, pero no ante diptongo ("y Hielo"). */
export function joinNames(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES);
  const last = shown.pop() ?? '';
  if (shown.length === 0) return last;
  return `${shown.join(', ')} ${/^h?[ií](?![aeou])/i.test(last) ? 'e' : 'y'} ${last}`;
}

export function resolve(text: string, who: string[]): Part[] {
  return text
    .replaceAll('{who}', joinNames(who))
    .split(/\{([PQWER])\}/) // las posiciones impares son habilidades
    .map((part, i): Part => (i % 2 === 1 ? { ability: part as AbilityKey } : part))
    .filter((part) => part !== '');
}

const percent = (raw: number): string =>
  (raw < 0 ? '-' : '+') + Math.abs(raw).toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// El signo de los puntos decide el texto y el grupo, para que nunca se contradigan.
function factorLine(f: Factor, meta: Meta): Line {
  const good = f.points > 0;
  if (f.kind === 'rule') {
    const { rule, ref, dmg } = f.hit!;
    const text = RULE_TEXTS[rule]({ x: nameOf(meta, ref), d: dmg ?? '', fixes: good });
    return { parts: [text], key: `${rule}-${good ? 'good' : 'bad'}` };
  }
  const t = STAT_TEXTS[f.kind as keyof typeof STAT_TEXTS];
  return { parts: [(good ? t.good : t.bad)(nameOf(meta, f.champ), percent(f.raw ?? 0))] };
}

/** Condiciones cuyo consejo diría lo mismo que la regla. */
function sameAs({ rule, dmg }: RuleHit): Condition[] {
  switch (rule) {
    case 'dmgBalance': return [dmg === 'AD' ? 'allyAD' : 'allyAP'];
    case 'enemyDmg': return [dmg === 'AD' ? 'enemyAD' : 'enemyAP'];
    case 'frontline': return ['allyNoTank'];
    case 'engage': return ['allyNoEngage'];
    case 'peel': return ['allyNoPeel', 'allyCarry'];
    default: return [rule];
  }
}

// Alterna consejos y factores; las razones genéricas ya usadas solo entran si no hay otra cosa.
function choose(tips: Line[], factors: Line[], limit: number, used: Set<string>): Line[] {
  const isUsed = (l: Line) => l.key !== undefined && used.has(l.key);
  const fresh = factors.filter((l) => !isUsed(l));
  const chosen = new Set<Line>();
  const takeFrom = (lines: Line[]) => {
    const next = lines.find((l) => !chosen.has(l));
    if (next && chosen.size < limit) chosen.add(next);
  };
  for (let i = 0; i < limit; i++) {
    takeFrom(tips);
    takeFrom(fresh);
  }
  if (chosen.size === 0) takeFrom(factors);
  for (const { key } of chosen) if (key) used.add(key);
  return [...chosen];
}

export function explain(
  { candidate, guide, meta, met }: { candidate: Candidate; guide?: Guide; meta: Meta; met: MetConditions },
  limits: Limits,
  used: Set<string> = new Set(), // claves ya mostradas; se agregan las de esta explicación
): Explanation {
  const { factors, lowSample } = candidate;
  const relevant = factors
    // 'counters' negativo: el candidato sufre una amenaza; no hay texto para eso.
    .filter((f) => f.kind !== 'sample' && f.kind !== 'base' && Math.abs(f.points) >= EXPLAIN_MIN
      && !(f.hit?.effect === 'counters' && f.points < 0))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));

  const side = (tips: Tip[], good: boolean, limit: number): Line[] => {
    const lines = new Map<Condition, Line>();
    for (const { when, text } of [...tips].sort((a, b) => specificity(a.when) - specificity(b.when))) {
      const who = met[when];
      // Sin punto final, como los textos de los factores con los que se mezcla.
      if (who) lines.set(when, { parts: resolve(text.replace(/\.$/, ''), who.map((c) => nameOf(meta, c))) });
    }
    const reasons = relevant.filter((f) => f.points > 0 === good).map((f) => {
      const same = f.hit && sameAs(f.hit).find((c) => lines.has(c));
      return same ? lines.get(same)! : factorLine(f, meta);
    });
    return choose([...lines.values()], reasons, limit, used);
  };

  const plan = guide ? resolve(guide.plan, []) : null;
  const pros = side(guide?.good ?? [], true, limits.pros);
  const cons = side(guide?.bad ?? [], false, limits.cons);
  const empty = !plan && pros.length === 0 && cons.length === 0;
  const base = factors.find((f) => f.kind === 'base')?.raw ?? 0; // sin factor con muestra suficiente: 50 % justo
  return {
    winrate: lowSample ? null : Math.round((50 + base) * 10) / 10,
    plan,
    pros,
    cons,
    note: lowSample ? SAMPLE_TEXT : empty ? NEUTRAL_TEXT : null,
  };
}

/** En orden: una razón genérica ya mostrada cede su lugar a otra del mismo campeón, si la hay. */
export function explainRanking(
  candidates: Candidate[],
  meta: Meta,
  met: MetConditions,
  guide: (champ: ChampId, meta: Meta) => Guide | undefined = guideOf,
): Explanation[] {
  const used = new Set<string>();
  return candidates.map((candidate) =>
    explain({ candidate, guide: guide(candidate.champ, meta), meta, met }, ROW_LIMITS, used));
}
