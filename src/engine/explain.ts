import type { Meta } from '../shared/types';
import { NEUTRAL_TEXT, RULE_TEXTS, SAMPLE_TEXT, STAT_TEXTS } from '../i18n/es';
import type { Candidate, Factor } from './score';

export const EXPLAIN_MIN = 0.3; // |points| mínimo para mencionar un factor
export const EXPLAIN_MAX = 3;

const percent = (raw: number): string =>
  (raw < 0 ? '-' : '+') + Math.abs(raw).toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function text(f: Factor, meta: Meta): string {
  const name = (id: string | undefined): string => (id === undefined ? '' : meta.champions[id]?.name ?? id);
  if (f.kind === 'rule') {
    const hit = f.hit!;
    return RULE_TEXTS[hit.rule]({ x: name(hit.ref), d: hit.dmg ?? '', fixes: hit.effect === 'fixes' });
  }
  const raw = f.raw ?? 0;
  const t = STAT_TEXTS[f.kind as keyof typeof STAT_TEXTS];
  return (raw < 0 ? t.bad : t.good)(name(f.champ), percent(raw));
}

export function explain(c: Candidate, meta: Meta): string[] {
  const lines = c.factors
    // 'counters' negativo: el candidato sufre una amenaza; no hay texto para eso.
    .filter((f) => f.kind !== 'sample' && Math.abs(f.points) >= EXPLAIN_MIN
      && !(f.kind === 'rule' && f.hit?.effect === 'counters' && f.points < 0))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    .slice(0, EXPLAIN_MAX)
    .map((f) => text(f, meta));
  if (c.factors.some((f) => f.kind === 'sample')) lines.push(SAMPLE_TEXT);
  return lines.length > 0 ? lines : [NEUTRAL_TEXT];
}
