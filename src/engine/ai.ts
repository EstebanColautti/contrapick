import type { AiModel, ChampId, Meta, Role } from '../shared/types';

/**
 * Mini IA: cuánto cambia el winrate cada pareja de campeones (aliados, rivales y rivales de línea) según drafts reales,
 * en lo que el resto del motor no explica. Es un proceso gaussiano: una pareja con pocas partidas aprende de las parecidas,
 * por rasgos, forma de jugar e ítems. Se entrena fuera del sitio; aquí solo se aplica `meta.ai`. No incluye la fuerza
 * general del campeón.
 */
export type Trait = 'ap' | 'engage' | 'peel' | 'cc' | 'frontline' | 'waveclear' | 'trueDamage' | 'poke' | 'dive' | 'mobility'
  | 'ranged' | 'early' | 'late' | 'burst' | 'utility';
/** Una pareja que empuja hacia el resultado: un rasgo del candidato con (o contra) un rasgo de otro campeón. */
export interface AiHit {
  trait: Trait; high: boolean; // si al candidato le sobra o le falta
  champ: ChampId; ally: boolean;
  otherTrait: Trait; otherHigh: boolean;
}
const LACK = 0.6; // cuánto cuenta un rasgo que falta al elegir qué nombrar
/** Rasgos estandarizados; un campeón que el modelo no conoce queda en la media. */
const traitsOf = (champ: ChampId, { levels, mean, std }: AiModel): number[] =>
  mean.map((m, i) => (levels[champ] ? (levels[champ][i]! - m) / std[i]! : 0));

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
  ].map((o) => ({ ...o, traits: traitsOf(o.champ, model), weights: weightsOf(model.pairs[`${o.champ}|${o.role}`], o.relation, model) }));
  return (champ) => {
    const own = model.pairs[`${champ}|${role}`];
    if (!own) return { points: 0, hits: [] };
    const parts = others.map(({ weights }) => own.reduce((t, v, k) => t + v * weights[k]!, 0));
    const points = parts.reduce((t, p) => t + p, 0);
    const sign = Math.sign(points);
    const traits = traitsOf(champ, model);
    // De cada pareja que empuja hacia el resultado, de más a menos puntos, los rasgos que mejor lo cuentan. Se prefiere
    // lo que el candidato tiene a lo que le falta: enseña más. Si los rasgos no lo explican, no se nombra.
    const hits = others.flatMap((o, n) => {
      if (parts[n]! * sign <= 0) return [];
      const named = traits.map((v, i) => {
        const row = o.traits.map((x, j) => v * model[o.relation][i]![j]! * x * sign);
        const j = row.indexOf(Math.max(...row));
        const hit: AiHit = {
          trait: model.traits[i] as Trait, high: v > 0, champ: o.champ, ally: o.relation === 'ally',
          otherTrait: model.traits[j] as Trait, otherHigh: o.traits[j]! > 0,
        };
        return { hit, weight: row.reduce((x, y) => x + y, 0) * (v > 0 ? 1 : LACK) };
      });
      const best = named.reduce((x, y) => (y.weight > x.weight ? y : x));
      return best.weight > 0 ? [{ hit: best.hit, part: parts[n]! * sign }] : [];
    }).sort((x, y) => y.part - x.part).map(({ hit }) => hit);
    return { points, hits };
  };
}
