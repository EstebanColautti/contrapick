import type { AiModel, ChampId, Meta, Role } from '../shared/types';

/**
 * Mini IA: cuánto cambia el winrate cada pareja de campeones (aliados, rivales y rivales de línea) según drafts reales,
 * en lo que el resto del motor no explica. Es un proceso gaussiano: una pareja con pocas partidas aprende de las parecidas,
 * por rasgos, forma de jugar e ítems. Se entrena fuera del sitio; aquí solo se aplica `meta.ai`. No incluye la fuerza
 * general del campeón.
 */
type Kind = 'syn' | 'vs' | 'lane';
/** Lo que aporta una pareja del candidato, en puntos de winrate. */
export interface AiHit { kind: Kind; champ: ChampId; role: Role; points: number }

/** Por cuánto se multiplica cada componente del candidato para dar los puntos de su pareja con `other`. */
function weightsOf(other: number[] | undefined, kind: Kind, { signs }: AiModel): number[] {
  const n = signs.length;
  const out = new Array<number>(3 * n).fill(0);
  if (!other) return out;
  if (kind === 'syn') signs.forEach((s, k) => { out[k] = s * other[k]!; });
  else {
    // Lo que gana uno lo pierde el otro: los componentes van de dos en dos, cruzados.
    const from = kind === 'vs' ? n : 2 * n;
    for (let k = from; k < from + n; k += 2) {
      out[k] = other[k + 1]!;
      out[k + 1] = -other[k]!;
    }
  }
  return out;
}

/** Prepara el draft una vez y devuelve lo que suma o resta cada pareja de un candidato; null sin modelo. */
export function aiFor(
  role: Role, allies: [Role, ChampId][], enemies: [Role, ChampId][], meta: Meta,
): ((champ: ChampId) => AiHit[]) | null {
  const model = meta.ai;
  if (!model) return null;
  const others = [
    ...allies.map(([r, c]) => ({ role: r, champ: c, kind: 'syn' as const })),
    ...enemies.map(([r, c]) => ({ role: r, champ: c, kind: r === role ? 'lane' as const : 'vs' as const })),
  ].map((o) => ({ ...o, weights: weightsOf(model.pairs[`${o.champ}|${o.role}`], o.kind, model) }));
  return (champ) => {
    const own = model.pairs[`${champ}|${role}`] ?? [];
    return others.map(({ weights, ...o }): AiHit => ({ ...o, points: own.reduce((t, v, k) => t + v * weights[k]!, 0) })).filter((h) => h.points !== 0);
  };
}
