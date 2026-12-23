import type { AiModel, ChampId, Meta, Role } from '../shared/types';

/**
 * Mini IA: cuánto cambia el winrate cada pareja de campeones (aliados, rivales y rivales de línea) según drafts reales,
 * en lo que el resto del motor no explica. Es un proceso gaussiano: una pareja con pocas partidas aprende de las parecidas,
 * por rasgos, forma de jugar e ítems. Se entrena fuera del sitio; aquí solo se aplica `meta.ai`. No incluye la fuerza
 * general del campeón.
 */
/** Lo que aporta una pareja del candidato, en puntos de winrate. */
export interface AiHit { champ: ChampId; role: Role; relation: 'ally' | 'enemy' | 'lane'; points: number }

/** Las una o dos parejas que más pesan de las que ya vienen ordenadas, sin los campeones de `skip`. */
export function topPairs(hits: AiHit[], skip: (champ: ChampId) => boolean): AiHit[] {
  const free = hits.filter((h) => !skip(h.champ));
  return free.slice(0, 2).filter((h) => Math.abs(h.points) >= Math.abs(free[0]!.points) / 2);
}

/** Por cuánto se multiplica cada componente del candidato para dar los puntos de su pareja con `other`. */
function weightsOf(other: number[] | undefined, relation: 'ally' | 'enemy' | 'lane', { signs }: AiModel): number[] {
  const n = signs.length;
  const out = new Array<number>(3 * n).fill(0);
  if (!other) return out;
  if (relation === 'ally') signs.forEach((s, k) => { out[k] = s * other[k]!; });
  else {
    // Lo que gana uno lo pierde el otro: los componentes van de dos en dos, cruzados.
    const from = relation === 'enemy' ? n : 2 * n;
    for (let k = from; k < from + n; k += 2) {
      out[k] = other[k + 1]!;
      out[k + 1] = -other[k]!;
    }
  }
  return out;
}

/** Prepara el draft una vez y devuelve lo que suma o resta cada candidato, en puntos de winrate; null sin modelo. */
export function aiFor(
  role: Role, allies: [Role, ChampId][], enemies: [Role, ChampId][], meta: Meta,
): ((champ: ChampId) => { points: number; hits: AiHit[] }) | null {
  const model = meta.ai;
  if (!model) return null;
  const others = [
    ...allies.map(([r, c]) => ({ role: r, champ: c, relation: 'ally' as const })),
    ...enemies.map(([r, c]) => ({ role: r, champ: c, relation: r === role ? 'lane' as const : 'enemy' as const })),
  ].map((o) => ({ ...o, weights: weightsOf(model.pairs[`${o.champ}|${o.role}`], o.relation, model) }));
  return (champ) => {
    const own = model.pairs[`${champ}|${role}`] ?? [];
    const pairs = others.map(({ weights, ...o }): AiHit => ({ ...o, points: own.reduce((t, v, k) => t + v * weights[k]!, 0) }));
    const points = pairs.reduce((t, p) => t + p.points, 0);
    // Las parejas que empujan hacia el resultado, de más a menos.
    const hits = pairs.filter((p) => p.points * points > 0).sort((x, y) => Math.abs(y.points) - Math.abs(x.points));
    return { points, hits };
  };
}
