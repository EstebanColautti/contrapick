import rawGuides from '../data/guides.json';
import { AI_TEXT, AI_WHOLE, AI_WHY, LEAD_TEXTS, NEUTRAL_TEXT, OFF_ROLE_GUESS, OFF_ROLE_TEXT, OFF_ROLE_WHY, PAIR_UNKNOWN, RANGE_TEXTS, RULE_TEXTS, RULE_WHY, SAMPLE_TEXT, STAT_TEXTS } from '../i18n/es';
import type { AbilityKey, ChampId, Meta, Role, Team } from '../shared/types';
import type { AiHit } from './ai';
import { isAbsence, rangeConditions, specificity, type Condition, type MetConditions } from './conditions';
import { OFF_ROLE_MIN, traitReasons, whyOf } from './reasons';
import type { RuleHit } from './rules';
import { attrsOf, filled, isClear, type Candidate, type Factor } from './score';

interface Tip { when: Condition; text: string }
export interface Guide { plan: string; good: Tip[]; bad: Tip[] }

export type Part = string | { ability: AbilityKey };
export interface Line {
  parts: Part[];
  points?: number; // lo que suma o resta a la nota, en puntos de winrate; sin ellos, es un consejo
  why?: string; // la frase que explica por qué pesa, solo en el pick
  key?: string; // solo en las razones genéricas (reglas), para no repetirlas en el ranking
}
export interface Explanation {
  winrate: number | null; // del campeón en el rol, en %
  plan: Part[] | null; // solo si no hay razones propias del draft
  pros: Line[];
  cons: Line[];
  note: string | null; // muestra baja o pick neutro
}
export interface Limits {
  pros: number; cons: number; min?: number; why?: boolean;
  fill?: [number, number]; // a favor y en contra que se completan con rasgos si lo demás no alcanza
}

export const EXPLAIN_MIN = 0.3; // |points| mínimo para mencionar un factor
const DECISIVE = 0.5; // |points| desde el que un factor le gana el lugar a un consejo en el pick
export const LEAD_MIN = 4; // súbditos de ventaja que vale la pena nombrar
/** Con nota baja se explica sobre todo lo que restó, también lo mediano. */
export const pickLimits = (grade: number): Limits =>
  (grade < 2.5
    ? { pros: 3, cons: 4, min: 0.15, why: true, fill: [2, 4] }
    : { pros: 4, cons: 3, min: 0.15, why: true, fill: [4, 2] });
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
  // "Nunu y Willump" en una lista se confunde con dos campeones.
  const shown = names.slice(0, MAX_NAMES).map((n, _, all) => (all.length > 1 ? n.replace(' y ', ' & ') : n));
  const last = shown.pop() ?? '';
  if (shown.length === 0) return last;
  return `${shown.join(', ')} ${/^h?[ií](?![aeou])/i.test(last) ? 'e' : 'y'} ${last}`;
}

export function resolve(text: string, who: string[]): Part[] {
  return text
    .replaceAll('{who}', joinNames(who))
    // {n:singular|plural}: el verbo concuerda con cuántos nombra {who}.
    .replace(/\{n:([^|}]*)\|([^}]*)\}/g, (_, one: string, many: string) => (who.length > 1 ? many : one))
    .split(/\{([PQWER])\}/) // las posiciones impares son habilidades
    .map((part, i): Part => (i % 2 === 1 ? { ability: part as AbilityKey } : part))
    .filter((part) => part !== '');
}

/** Los puntos que se muestran; nada si se redondean a 0,0. */
const pointsOf = ({ points }: Factor): Pick<Line, 'points'> => (Math.abs(points) >= 0.05 ? { points } : {});

/** Condición cuyos campeones nombra el texto de cada regla. */
function ruleWho({ rule, dmg, points }: RuleHit): Condition | undefined {
  switch (rule) {
    case 'frontline': return points > 0 ? 'allyCarry' : 'enemyDive';
    case 'engage': return 'allyEngage';
    case 'peel': return 'allyPeel';
    case 'dmgBalance': return dmg === 'AD' ? 'allyADMost' : 'allyAPMost';
    case 'enemyDmg': return dmg === 'AD' ? 'enemyADMost' : 'enemyAPMost';
    case 'enemyHeal': case 'enemyShields': case 'enemyTanks': case 'enemyDive': case 'enemyPoke': return rule;
    default: return undefined;
  }
}

function ruleNames(hit: RuleHit, meta: Meta, met: MetConditions): string {
  const cond = ruleWho(hit);
  return joinNames((cond && met[cond] || []).filter((c) => c !== hit.ref).map((c) => nameOf(meta, c)));
}

function rangeText(meta: Meta, champ: ChampId, rival: ChampId, good: boolean, role?: Role): string {
  const own = meta.champions[champ]!.range!;
  const other = meta.champions[rival]!.range!;
  const who = nameOf(meta, rival);
  return good ? RANGE_TEXTS.good(own, other, who, role !== 'UTILITY') : RANGE_TEXTS.bad(own, other, who);
}

/** Las una o dos parejas que más pesan, sin contar a quien salga en `avoid`. */
function aiPairs(f: Factor, meta: Meta, avoid = ''): AiHit[] {
  const free = f.ai!.filter((h) => !avoid.includes(nameOf(meta, h.champ)));
  return free.slice(0, 2).filter((h) => Math.abs(h.points) >= Math.abs(free[0]!.points) / 2);
}

/** Nombra las parejas; si no queda ninguna, solo dice el resultado. */
function aiText(f: Factor, pairs: AiHit[], meta: Meta): string {
  const names = (ally: boolean) => joinNames(pairs.filter((h) => (h.relation === 'ally') === ally).map((h) => nameOf(meta, h.champ)));
  return pairs.length > 0 ? AI_TEXT(names(true), names(false), f.points > 0) : AI_WHOLE(f.points > 0);
}

// El signo de los puntos decide el texto y el grupo, para que nunca se contradigan.
function factorLine(f: Factor, meta: Meta, met: MetConditions, slight: boolean): Line {
  const good = f.points > 0;
  if (f.kind === 'rule') {
    const { rule, ref, dmg, hybrid, via } = f.hit!;
    const who = ruleNames(f.hit!, meta, met);
    const text = RULE_TEXTS[rule]({ x: nameOf(meta, ref), d: dmg ?? '', fixes: good, who, hybrid, via });
    return { parts: [text], key: `${rule}-${good ? 'good' : 'bad'}` };
  }
  if (f.ai) return { parts: [aiText(f, aiPairs(f, meta), meta)], key: `ai-${good ? 'good' : 'bad'}` };
  const t = STAT_TEXTS[f.kind as keyof typeof STAT_TEXTS];
  return { parts: [(good ? t.good : t.bad)(nameOf(meta, f.champ), slight)] };
}

/** En jungla el rival "de línea" es el otro jungla: se adapta el texto o se descarta si habla de la oleada. */
function inJungle(t: Tip): Tip | null {
  if (/súbdit|oleada|hostig/i.test(t.text)) return null;
  const text = t.text
    .replace(/en la línea/g, 'en el duelo').replace(/de la línea/g, 'del duelo')
    .replace(/a la línea/g, 'a su jungla').replace(/la línea/g, 'el duelo').replace(/en línea/g, 'en el duelo');
  return { ...t, text };
}

/** Un consejo habla del campeón de un factor medido si su condición lo incluye y es del mismo grupo. */
function scopeOf(kind: Factor['kind'], when: Condition): boolean {
  if (kind === 'lane') return when.startsWith('lane');
  if (kind === 'vs') return when.startsWith('enemy');
  return kind === 'syn' && when.startsWith('ally') && !isAbsence(when);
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

// Primero los `decisive` factores que más pesan; después alterna factores medidos y consejos; las razones genéricas ya usadas solo entran si no hay otra cosa.
function choose(tips: Line[], factors: Line[], limit: number, used: Set<string>, decisive: number): Line[] {
  const isUsed = (l: Line) => l.key !== undefined && used.has(l.key);
  const fresh = factors.filter((l) => !isUsed(l));
  const chosen = new Set<Line>();
  const takeFrom = (lines: Line[]) => {
    const next = lines.find((l) => !chosen.has(l));
    if (next && chosen.size < limit) chosen.add(next);
  };
  for (let i = 0; i < decisive; i++) takeFrom(fresh);
  for (let i = 0; i < limit; i++) {
    takeFrom(fresh);
    takeFrom(tips);
  }
  if (chosen.size === 0) takeFrom(factors);
  for (const { key } of chosen) if (key) used.add(key);
  return [...chosen];
}

export function explain(
  { candidate, guide, meta, met: shared, role, enemies, allies }: {
    candidate: Candidate; guide?: Guide; meta: Meta; met: MetConditions; role?: Role;
    enemies?: Team; allies?: Team; // para las escenas y para completar con rasgos
  },
  limits: Limits,
  used: Set<string> = new Set(), // claves ya mostradas; se agregan las de esta explicación
): Explanation {
  const { factors, lowSample } = candidate;
  const seen = new Set<unknown>(); // escenas ya contadas
  const met: MetConditions = { ...shared, ...rangeConditions(candidate.champ, role, shared, meta) };
  // La IA dice un patrón, no una causa: solo se cuenta si pesa.
  const isBig = (f: Factor) => Math.abs(f.points) >= (f.ai ? EXPLAIN_MIN : limits.min ?? EXPLAIN_MIN);
  const tellable = factors
    // 'counters' negativo: el candidato sufre una amenaza. Solo hay texto para el dive y el poke.
    .filter((f) => f.kind !== 'base' && f.kind !== 'lead'
      && !(f.hit?.effect === 'counters' && f.points < 0 && f.hit.rule !== 'enemyDive' && f.hit.rule !== 'enemyPoke'))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  const relevant = tellable.filter(isBig);
  const ruleWhy = (f: Factor) => RULE_WHY[f.hit!.rule](f.points > 0, f.hit!.dmg ?? '', ruleNames(f.hit!, meta, met));

  // Una condición con consejo a favor y en contra (p. ej. contra rango) solo la decide el factor medido.
  const twoSided = new Set((guide?.good ?? []).map((t) => t.when).filter((w) => guide!.bad.some((t) => t.when === w)));
  const laneRaw = factors.find((f) => f.kind === 'lane')?.raw ?? 0;
  const leadF = factors.find((f) => f.kind === 'lead');
  const tipWhen = new Map<Line, Condition>(); // condición de cada línea que viene de un consejo
  const textOf = (lines: Line[]) => lines.flatMap((l) => l.parts).filter((p) => typeof p === 'string').join('');
  let own = false; // hay algo propio de este draft, medido o de su guía
  const side = (tips: Tip[], good: boolean, limit: number, other: Line[] = []): Line[] => {
    const met_ = [...tips]
      .map((t) => (role === 'JUNGLE' && t.when.startsWith('lane') ? inJungle(t) : t))
      .filter((t): t is Tip => t !== null)
      .sort((a, b) => specificity(a.when) - specificity(b.when))
      .filter(({ when }) => met[when]);
    // Sin punto final, como los textos de los factores con los que se mezcla.
    const tipLine = ({ text }: Tip, who: ChampId[]): Line =>
      ({ parts: resolve(text.replace(/\.$/, ''), who.map((c) => nameOf(meta, c))) });
    // No proteger ni entrar solo se dice si ningún consejo del otro grupo cuenta qué les hace a esos mismos rivales.
    const answered = ({ hit }: Factor) => {
      if (hit?.rule !== 'enemyDive' && hit?.rule !== 'enemyPoke') return false;
      const level = hit.rule === 'enemyDive' ? 'dive' : 'poke';
      // La regla también salta con un solo rival fuerte, que la condición no nombra.
      const rivals = met[hit.rule] ?? (enemies ? filled(enemies).filter(([r, c]) => attrsOf(c, meta, r)[level] >= 2).map(([, c]) => c) : []);
      return rivals.length > 0 && other.some((l) => tipWhen.has(l) && rivals.slice(0, MAX_NAMES).every((c) => textOf([l]).includes(nameOf(meta, c))));
    };
    const taken = new Set<Condition>();
    const reasons = relevant.filter((f) => f.points > 0 === good && !answered(f)).map((f) => {
      const why = limits.why && role ? (f.ai ? AI_WHY(meta.ai!.games) : f.hit ? ruleWhy(f) : whyOf(f, candidate.champ, role, meta, seen, enemies)) : undefined;
      const { line: told, when } = reason(f);
      const line = { ...told, ...pointsOf(f) };
      // Un consejo del campeón contra ese rival ya trae su propio porqué.
      const full = why && !(f.kind !== 'rule' && f.kind !== 'syn' && when) ? { ...line, why } : line;
      if (when) tipWhen.set(full, when);
      return full;
    });
    function reason(f: Factor): { line: Line; when?: Condition } {
      // Un matchup o sinergia medida se explica con lo que hace el campeón contra ese rival o junto a ese aliado.
      const about = f.champ !== undefined
        && met_.find((t) => !taken.has(t.when) && scopeOf(f.kind, t.when) && met[t.when]!.includes(f.champ!));
      if (about) {
        taken.add(about.when);
        // El medido va primero; el resto del grupo se mantiene para que el texto (escrito en plural) concuerde.
        const who = [f.champ!, ...met[about.when]!.filter((c) => c !== f.champ)];
        const line = tipLine(about, who);
        const which = who.length > 1 ? [` (sobre todo ${f.kind === 'syn' ? 'con' : 'contra'} ${nameOf(meta, f.champ)})`] : [];
        return { line: { parts: [...line.parts, ...which] }, when: about.when };
      }
      const same = f.hit && sameAs(f.hit).map((c) => met_.find((t) => t.when === c && !taken.has(c))).find(Boolean);
      if (same) {
        taken.add(same.when);
        return { line: tipLine(same, met[same.when]!), when: same.when };
      }
      const slight = role !== undefined && f.champ !== undefined && f.role !== undefined
        && !isClear(f.raw ?? 0, f.kind as 'lane' | 'vs' | 'syn', [role, candidate.champ], [f.role, f.champ], meta);
      return { line: factorLine(f, meta, met, slight) };
    }
    // Sin factor que lo respalde: fuera lo de dos lados y lo de línea que contradice el matchup medido.
    // De línea basta el signo del matchup aunque sea chico para nombrarlo como factor.
    const laneClash = laneRaw !== 0 && laneRaw > 0 !== good;
    const contradicts = (when: Condition) => (when.startsWith('lane')
      ? laneRaw === 0 ? twoSided.has(when) : laneClash
      : twoSided.has(when));
    const rest = met_.filter((t) => !taken.has(t.when) && !contradicts(t.when))
      .map((t) => {
        const line = tipLine(t, met[t.when]!);
        tipWhen.set(line, t.when);
        return line;
      });
    // Líneas genéricas al final, en este orden: la ventaja medida y el alcance. Ganar la línea y perder
    // la partida (o al revés) puede ser verdad, pero a un principiante lo confunde: se calla si el matchup
    // contrario es tan grande como para nombrarlo.
    const raw = leadF?.raw ?? 0;
    if (leadF?.champ !== undefined && Math.abs(raw) >= LEAD_MIN && raw > 0 === good
      && !(laneClash && Math.abs(laneRaw) >= EXPLAIN_MIN)) {
      rest.push({ parts: [LEAD_TEXTS(role ?? 'TOP', good, Math.round(Math.abs(raw)), nameOf(meta, leadF.champ))] });
    }
    // La de alcance solo si ningún consejo ni otra fila ya dijo lo mismo, y la ventaja medida no dice lo contrario.
    const leadOpposes = leadF?.champ !== undefined && Math.abs(raw) >= LEAD_MIN && raw > 0 !== good;
    const when = good ? 'laneOutranges' : 'laneOutranged';
    const key = `range-${good ? 'good' : 'bad'}`;
    if (met[when] && !used.has(key) && !met_.some((t) => t.when === when) && !contradicts(when) && !leadOpposes) {
      rest.push({ parts: [rangeText(meta, candidate.champ, met[when]![0]!, good, role)], key });
    }
    const decisive = limits.why ? reasons.filter((l) => Math.abs(l.points ?? 0) >= DECISIVE).length : 0;
    const chosen = choose(rest, reasons, limit, used, decisive);
    own ||= chosen.length > 0;
    return chosen;
  };
  const complete = (lines: Line[], other: Line[], good: boolean, limit: number) => {
    if (!role || !enemies || !allies) return;
    const goal = Math.min(limits.fill?.[good ? 0 : 1] ?? 0, limit);
    // Primero las reglas que mueven poco la nota. La primera línea se mide por suma: solo falta si nadie aguanta.
    const small = tellable.filter((f) => f.hit && !isBig(f) && f.points > 0 === good && !(f.hit.rule === 'frontline' && !met.allyNoTank)
      && ![...lines, ...other].some((l) => tipWhen.has(l) && sameAs(f.hit!).includes(tipWhen.get(l)!)));
    lines.push(...small.slice(0, Math.max(0, goal - lines.length)).map((f) => ({ ...factorLine(f, meta, met, false), ...pointsOf(f), why: ruleWhy(f) })));
    const missing = goal - lines.length;
    if (missing <= 0) return;
    const extra = traitReasons({
      champ: candidate.champ, role, good, factors, meta, seen, enemies, allies, said: textOf(lines), opposite: textOf(other),
    });
    lines.push(...extra.slice(0, missing).map(({ text, why }) => ({ parts: [text], ...(why && { why }) })));
    // Si aún falta, lo medido que mueve poco la nota, sin volver a hablar de los mismos campeones.
    if (lines.length >= goal) return;
    const minor = tellable.find((f) => f.champ !== undefined && Math.abs(f.raw ?? 0) >= 0.1 && f.points > 0 === good
      && !textOf([...lines, ...other]).includes(nameOf(meta, f.champ)));
    if (minor) lines.push({ ...factorLine(minor, meta, met, true), ...pointsOf(minor) });
  };

  const pros = side(guide?.good ?? [], true, limits.pros);
  const cons = side(guide?.bad ?? [], false, limits.cons, pros);
  complete(pros, cons, true, limits.pros);
  complete(cons, pros, false, limits.cons);
  // La IA no nombra a quien sale en el otro grupo: diría lo contrario de él. A quien ya sale en el suyo, solo si no queda nadie más.
  const learned = factors.find((f) => f.ai);
  const aiLine = [...pros, ...cons].find((l) => l.key?.startsWith('ai-'));
  if (learned && aiLine) {
    const [same, opposite] = learned.points > 0 ? [pros, cons] : [cons, pros];
    const fresh = aiPairs(learned, meta, textOf([...same, ...opposite].filter((l) => l !== aiLine)));
    const pairs = fresh.length > 0 ? fresh : aiPairs(learned, meta, textOf(opposite));
    aiLine.parts = [aiText(learned, pairs, meta)];
    if (aiLine.why && role) {
      const kinds = { ally: 'syn', enemy: 'vs', lane: 'lane' } as const;
      const told = pairs.map((h) => whyOf({ kind: kinds[h.relation], points: h.points, champ: h.champ, role: h.role }, candidate.champ, role, meta, seen, enemies))
        .find((t) => t && t !== PAIR_UNKNOWN);
      if (told) aiLine.why = `${told} ${aiLine.why}`;
    }
  }
  // De lo que más mueve la nota a lo que menos; los consejos, al final.
  const byPoints = (a: Line, b: Line) => Math.abs(b.points ?? 0) - Math.abs(a.points ?? 0);
  pros.sort(byPoints);
  cons.sort(byPoints);
  // Cómo se juega en general solo aparece si no hay nada propio de este draft.
  const plan = guide && !own ? resolve(guide.plan, []) : null;
  const baseF = factors.find((f) => f.kind === 'base');
  const base = baseF?.raw ?? 0; // sin factor con muestra suficiente: 50 % justo
  // Solo cuenta en la nota fuera del rol. Ocupa el lugar de la última razón, salvo que esa también pese.
  if (baseF && baseF.points <= -OFF_ROLE_MIN) {
    own = true;
    if (cons.length >= limits.cons && Math.abs(cons.at(-1)!.points ?? 0) < DECISIVE) cons.pop();
    cons.push({ parts: [lowSample ? OFF_ROLE_GUESS : OFF_ROLE_TEXT], ...pointsOf(baseF), ...(limits.why && { why: OFF_ROLE_WHY }) });
    cons.sort(byPoints);
  }
  const empty = !plan && !own;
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
  role?: Role,
): Explanation[] {
  const used = new Set<string>();
  return candidates.map((candidate) =>
    explain({ candidate, guide: guide(candidate.champ, meta), meta, met, role }, ROW_LIMITS, used));
}
