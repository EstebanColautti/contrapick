import rawGuides from '../data/guides.json';
import {
  joinList, LANE_WHY, LEAD_TEXTS, NEUTRAL_TEXT, OFF_ROLE_GUESS, OFF_ROLE_TEXT, OFF_ROLE_TITLE, OFF_ROLE_WHY, RANGE_TEXTS, RULE_TEXTS, RULE_TITLES, RULE_WHY,
  SAMPLE_TEXT, STAT_TEXTS,
} from '../i18n/es';
import type { ChampId, Meta, Role, Team } from '../shared/types';
import { isAbsence, rangeConditions, specificity, type Condition, type MetConditions } from './conditions';
import { withAbilities, type Part } from './kits';
import { ideaTold, LEARNED_MIN, mentions, OFF_ROLE_MIN, tellIdea, traitReasons, whyOf, type Seen } from './reasons';
import type { RuleHit } from './rules';
import { attrsOf, filled, isClear, type Candidate, type Factor } from './score';

interface Tip { when: Condition; text: string }
export interface Guide { plan: string; good: Tip[]; bad: Tip[] }

export interface Line {
  parts: Part[]; // el título de una razón, o el consejo entero
  champ?: ChampId; // de quién habla el título: se muestra su retrato, no su nombre
  ally?: boolean; // si `champ` es aliado o rival
  hit?: RuleHit; // la regla de la que sale, para su símbolo
  body?: Part[]; // qué pasa en este draft
  why?: Part[]; // por qué importa; en el ranking, solo si no hay `body`
  points?: number; // lo que suma o resta a la nota, en puntos de winrate; sin ellos, es un consejo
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
const PICK_MIN = 0.15; // en la explicación completa del pick
const DECISIVE = 0.5; // |points| desde el que un factor le gana el lugar a un consejo en el pick
/** Una diferencia chica, medida con pocas partidas, se cuenta como leve. */
const isSlightPair = (f: Factor, champ: ChampId, role: Role, meta: Meta): boolean => f.champ !== undefined && f.role !== undefined
  && Math.abs(f.learned ?? 0) < LEARNED_MIN && !isClear(f.raw ?? 0, f.kind as 'lane' | 'vs' | 'syn', [role, champ], [f.role, f.champ], meta);

/** Puntos del rival de línea si la explicación lo llama bueno o malo; 0 si es pareja o leve. */
export function laneMatchup({ champ, factors }: Candidate, role: Role, meta: Meta): number {
  const f = factors.find((x) => x.kind === 'lane');
  return !f || Math.abs(f.points) < PICK_MIN || isSlightPair(f, champ, role, meta) ? 0 : f.points;
}

export const LEAD_MIN = 4; // súbditos de ventaja que vale la pena nombrar
/** Con nota baja se explica sobre todo lo que restó, también lo mediano. */
export const pickLimits = (grade: number): Limits =>
  (grade < 2.5
    ? { pros: 3, cons: 4, min: PICK_MIN, why: true, fill: [2, 4] }
    : { pros: 4, cons: 3, min: PICK_MIN, why: true, fill: [4, 2] });
export const ROW_LIMITS: Limits = { pros: 2, cons: 1 };
const MAX_NAMES = 3;

const guides = rawGuides as Record<string, Guide>;

export function guideOf(champ: ChampId, meta: Meta): Guide | undefined {
  return guides[meta.champions[champ]?.id ?? ''];
}

const nameOf = (meta: Meta, champ: ChampId | undefined): string =>
  (champ === undefined ? '' : meta.champions[champ]?.name ?? champ);

/** "Nunu y Willump" en una lista se confunde con dos campeones. */
export const inList = (name: string): string => name.replace(' y ', ' & ');

export function joinNames(names: string[]): string {
  return joinList(names.slice(0, MAX_NAMES).map((n, _, all) => (all.length > 1 ? inList(n) : n)));
}

export function resolve(text: string, who: string[]): Part[] {
  return withAbilities(text
    .replaceAll('{who}', joinNames(who))
    // {n:singular|plural}: el verbo concuerda con cuántos nombra {who}.
    .replace(/\{n:([^|}]*)\|([^}]*)\}/g, (_, one: string, many: string) => (who.length > 1 ? many : one)));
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

// El signo de los puntos decide el texto y el grupo, para que nunca se contradigan.
function factorLine(f: Factor, meta: Meta, met: MetConditions, slight: boolean): Line {
  const good = f.points > 0;
  if (f.kind === 'rule') {
    const { rule, ref, dmg, hybrid, via } = f.hit!;
    const who = ruleNames(f.hit!, meta, met);
    const text = RULE_TEXTS[rule]({ x: nameOf(meta, ref), d: dmg ?? '', fixes: good, who, hybrid, via });
    return { parts: [RULE_TITLES[rule](good, dmg ?? '')], hit: f.hit, body: [text], key: `${rule}-${good ? 'good' : 'bad'}` };
  }
  const t = STAT_TEXTS[f.kind as keyof typeof STAT_TEXTS];
  return { parts: [(good ? t.good : t.bad)(slight)], champ: f.champ, ally: f.kind === 'syn' };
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

/** Consejos que cuentan lo mismo de un rival: que desgasta de lejos, que esquiva o que se lanza encima. */
const IDEAS: Condition[][] = [
  ['lanePoke', 'laneRanged', 'laneOutranged', 'enemyPoke'], ['laneMobile', 'enemyMobile'], ['laneEngage', 'enemyEngage', 'enemyDive'],
];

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
  const seen: Seen = new Map();
  const met: MetConditions = { ...shared, ...rangeConditions(candidate.champ, role, shared, meta) };
  const isBig = (f: Factor) => Math.abs(f.points) >= (limits.min ?? EXPLAIN_MIN);
  const tellable = factors
    // 'counters' negativo: el candidato sufre una amenaza. Solo hay texto para el dive y el poke.
    .filter((f) => f.kind !== 'base' && f.kind !== 'lead'
      && !(f.hit?.effect === 'counters' && f.points < 0 && f.hit.rule !== 'enemyDive' && f.hit.rule !== 'enemyPoke'))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  const relevant = tellable.filter(isBig);
  // Quien ya sale en el otro grupo por su matchup no se nombra en la regla del desgaste: diría lo contrario.
  const named = (f: Factor): MetConditions => (f.hit?.rule === 'enemyPoke' && met.enemyPoke
    ? { ...met, enemyPoke: met.enemyPoke.filter((c) => !measuredAs(f.points < 0, relevant).has(c)) } : met);
  const ruleWhy = (f: Factor) => RULE_WHY[f.hit!.rule](f.points > 0, f.hit!.dmg ?? '', ruleNames(f.hit!, meta, named(f)));

  const isSlight = (f: Factor) => role !== undefined && isSlightPair(f, candidate.champ, role, meta);

  // Una condición con consejo a favor y en contra (p. ej. contra rango) solo la decide el factor medido.
  const twoSided = new Set((guide?.good ?? []).map((t) => t.when).filter((w) => guide!.bad.some((t) => t.when === w)));
  const lanePoints = factors.find((f) => f.kind === 'lane')?.points ?? 0;
  const leadF = factors.find((f) => f.kind === 'lead');
  let leadTold = false;
  const measuredAs = (good: boolean, list = factors) => new Set(list.filter((f) => f.champ !== undefined && f.points !== 0 && f.points > 0 === good).map((f) => f.champ!));
  const pairWhy = (f: Factor): string | undefined => {
    const why = whyOf(f, candidate.champ, role!, meta, seen, enemies, measuredAs(f.points < 0));
    const lead = leadF?.raw ?? 0;
    if (why || f.kind !== 'lane' || Math.abs(lead) < LEAD_MIN) return why;
    leadTold = true;
    return LANE_WHY(role!, f.points > 0, lead > 0, Math.round(Math.abs(lead)));
  };
  const tipWhen = new Map<Line, Condition>(); // condición de cada línea que viene de un consejo
  const textOf = (lines: Line[]) => lines.map((l) => [nameOf(meta, l.champ), ' ', ...l.parts, ' ', ...l.body ?? []].filter((p) => typeof p === 'string').join('')).join('\n');
  let own = false; // hay algo propio de este draft, medido o de su guía
  const side = (tips: Tip[], good: boolean, limit: number, other: Line[] = []): Line[] => {
    const met_ = [...tips]
      .map((t) => (role === 'JUNGLE' && t.when.startsWith('lane') ? inJungle(t) : t))
      .filter((t): t is Tip => t !== null)
      .sort((a, b) => specificity(a.when) - specificity(b.when))
      .filter(({ when }) => met[when]);
    const tipParts = ({ text }: Tip, who: ChampId[]): Part[] => resolve(text, who.map((c) => nameOf(meta, c)));
    // No proteger ni entrar solo se dice si ningún consejo del otro grupo cuenta qué les hace a esos mismos rivales.
    const answered = ({ hit }: Factor) => {
      if (hit?.rule !== 'enemyDive' && hit?.rule !== 'enemyPoke') return false;
      const level = hit.rule === 'enemyDive' ? 'dive' : 'poke';
      // La regla también salta con un solo rival fuerte, que la condición no nombra.
      const rivals = met[hit.rule] ?? (enemies ? filled(enemies).filter(([r, c]) => attrsOf(c, meta, r)[level] >= 2).map(([, c]) => c) : []);
      return rivals.length > 0 && other.some((l) => tipWhen.has(l) && rivals.slice(0, MAX_NAMES).every((c) => mentions(textOf([l]), nameOf(meta, c))));
    };
    // Un consejo no nombra a quien lo medido pone en el otro grupo, y sobra si no le quedan otros: confunde aunque las dos cosas sean ciertas.
    // Tampoco a quien el otro grupo ya puso de ejemplo, ni al rival de línea si los súbditos dicen lo contrario.
    const said = textOf(other.filter((l) => !l.hit));
    const told = [...new Set(Object.values(met).flatMap((who) => who ?? []))].filter((c) => mentions(said, nameOf(meta, c)));
    const raw = leadF?.raw ?? 0;
    const leadOpposes = leadF?.champ !== undefined && Math.abs(raw) >= LEAD_MIN && raw > 0 !== good;
    const against = new Set([...measuredAs(!good, relevant), ...told, ...(leadOpposes ? [leadF!.champ!] : [])]);
    const taken = new Set<Condition>();
    const ideas = new Set<string>();
    /** Anota lo que se dice de cada rival; falso si ya estaba dicho de todos. */
    const isNew = (when: Condition, who: ChampId[]): boolean => {
      const idea = IDEAS.findIndex((l) => l.includes(when));
      const fresh = who.slice(0, MAX_NAMES).map((c) => `${idea}|${c}`).filter((k) => !ideas.has(k));
      for (const k of fresh) ideas.add(k);
      return idea < 0 || fresh.length > 0;
    };
    const reasons = relevant.filter((f) => f.points > 0 === good && !answered(f)).map((f) => {
      const { line, when } = reason(f);
      // Un consejo del campeón contra ese rival o con ese aliado ya trae su propio porqué.
      const why = !role || (!limits.why && line.body) ? undefined : f.hit ? ruleWhy(f) : when ? undefined : pairWhy(f);
      const full = { ...line, ...pointsOf(f), ...(why && { why: withAbilities(why) }) };
      if (when) tipWhen.set(full, when);
      return full;
    });
    function reason(f: Factor): { line: Line; when?: Condition } {
      // Un matchup o sinergia medida se explica con lo que hace el campeón contra ese rival o junto a ese aliado.
      const about = f.champ !== undefined
        && met_.find((t) => !taken.has(t.when) && scopeOf(f.kind, t.when) && met[t.when]!.includes(f.champ!));
      if (about) {
        taken.add(about.when);
        if (!good) tellIdea(about.when, seen, nameOf(meta, f.champ));
        const who = [f.champ!, ...met[about.when]!.filter((c) => c !== f.champ && !against.has(c))]; // el medido va primero
        isNew(about.when, who);
        return { line: { ...factorLine(f, meta, named(f), isSlight(f)), body: tipParts(about, who) }, when: about.when };
      }
      const same = f.hit && sameAs(f.hit).map((c) => met_.find((t) => t.when === c && !taken.has(c))).find(Boolean);
      if (same && !(same.when === 'enemyPoke' && met.enemyPoke!.every((c) => against.has(c)))) {
        taken.add(same.when);
        const who = met[same.when]!.filter((c) => !against.has(c));
        // Sin clave: con el consejo del campeón, la razón ya no es genérica.
        return { line: { ...factorLine(f, meta, named(f), false), key: undefined, body: tipParts(same, who.length > 0 ? who : met[same.when]!) }, when: same.when };
      }
      const line = factorLine(f, meta, named(f), isSlight(f));
      // El consejo contra tanques ya salió con un rival medido: queda el porqué de la regla, sin nombrarlos otra vez.
      return { line: f.hit?.rule === 'enemyTanks' && taken.has('enemyTanks') ? { ...line, body: undefined } : line };
    }
    // Sin factor que lo respalde: fuera lo de dos lados y lo de línea que contradice el matchup medido.
    // De línea basta el signo del matchup aunque sea chico para nombrarlo como factor.
    const laneClash = lanePoints !== 0 && lanePoints > 0 !== good;
    const contradicts = (when: Condition) => (when.startsWith('lane')
      ? leadOpposes || (lanePoints === 0 ? twoSided.has(when) : laneClash)
      : twoSided.has(when));
    const rest = met_.filter((t) => !taken.has(t.when) && !contradicts(t.when) && (good || !ideaTold(t.when, seen)))
      .map((t) => ({ t, who: met[t.when]!.filter((c) => !against.has(c)) }))
      .filter(({ t, who }) => who.length > 0 || met[t.when]!.length === 0)
      .filter(({ t, who }) => isNew(t.when, who))
      .map(({ t, who }) => {
        const line: Line = { parts: tipParts(t, who) };
        tipWhen.set(line, t.when);
        return line;
      });
    // Líneas genéricas al final, en este orden: la ventaja medida y el alcance. Ganar la línea y perder
    // la partida (o al revés) puede ser verdad, pero a un principiante lo confunde: se calla si el matchup
    // contrario es tan grande como para nombrarlo.
    if (leadF?.champ !== undefined && !leadTold && Math.abs(raw) >= LEAD_MIN && raw > 0 === good
      && !(laneClash && relevant.some((f) => f.kind === 'lane'))) {
      rest.push({ parts: [LEAD_TEXTS(role ?? 'TOP', good, Math.round(Math.abs(raw)), nameOf(meta, leadF.champ))] });
    }
    // La de alcance solo si ningún consejo ni otra fila ya dijo lo mismo.
    const when = good ? 'laneOutranges' : 'laneOutranged';
    const key = `range-${good ? 'good' : 'bad'}`;
    if (met[when] && !against.has(met[when]![0]!) && !used.has(key) && !met_.some((t) => t.when === when) && !contradicts(when) && (good || isNew(when, met[when]!))) {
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
    lines.push(...small.slice(0, Math.max(0, goal - lines.length)).map((f) => ({ ...factorLine(f, meta, named(f), false), ...pointsOf(f), why: [ruleWhy(f)] })));
    const missing = goal - lines.length;
    if (missing <= 0) return;
    const extra = traitReasons({
      champ: candidate.champ, role, good, factors, meta, seen, enemies, allies, said: textOf(lines), opposite: textOf(other),
    });
    lines.push(...extra.slice(0, missing));
    // Si aún falta, lo medido que mueve poco la nota, sin volver a hablar de los mismos campeones.
    if (lines.length >= goal) return;
    const minor = tellable.find((f) => f.champ !== undefined && Math.abs(f.points) >= 0.05 && f.points > 0 === good
      && !mentions(textOf([...lines, ...other]), nameOf(meta, f.champ)));
    if (!minor) return;
    const why = pairWhy(minor);
    lines.push({ ...factorLine(minor, meta, named(minor), true), ...pointsOf(minor), ...(why && { why: withAbilities(why) }) });
  };

  const pros = side(guide?.good ?? [], true, limits.pros);
  const cons = side(guide?.bad ?? [], false, limits.cons, pros);
  complete(pros, cons, true, limits.pros);
  complete(cons, pros, false, limits.cons);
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
    cons.push({ parts: [OFF_ROLE_TITLE], body: [lowSample ? OFF_ROLE_GUESS : OFF_ROLE_TEXT], ...pointsOf(baseF), ...(limits.why && { why: [OFF_ROLE_WHY] }) });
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
  enemies?: Team,
): Explanation[] {
  const used = new Set<string>();
  return candidates.map((candidate) =>
    explain({ candidate, guide: guide(candidate.champ, meta), meta, met, role, enemies }, ROW_LIMITS, used));
}
