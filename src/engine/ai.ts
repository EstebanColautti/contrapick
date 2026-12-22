import rawAttributes from '../data/attributes.json';
import type { AiModel, ChampAttrs, ChampId, Meta, Role } from '../shared/types';

/**
 * Mini IA: regresión logística sobre pares de rasgos (con cada aliado, contra cada rival y contra el rival de línea),
 * ajustada a lo que el resto del motor no explica. Se entrena fuera del sitio con drafts reales; aquí solo se aplican
 * los pesos de `meta.ai`. Un campeón se describe con sus atributos escritos a mano y con `play`: seis componentes de cómo
 * juega frente a otros de su rol (daño, aguante, control, súbditos, visión...), sin nada que dependa de ganar.
 */
export type Trait = 'ap' | 'engage' | 'peel' | 'cc' | 'frontline' | 'waveclear' | 'trueDamage' | 'poke' | 'dive' | 'mobility'
  | 'ranged' | 'early' | 'late' | 'burst' | 'utility';
/** La pareja que más pesa a favor del resultado: un rasgo del candidato con (o contra) un rasgo de otro campeón. */
export interface AiHit {
  trait: Trait; high: boolean; // si al candidato le sobra o le falta
  champ: ChampId; ally: boolean;
  otherTrait: Trait; otherHigh: boolean;
}
const attributes = rawAttributes as Record<string, ChampAttrs>;

function value(a: ChampAttrs | undefined, t: Trait): number {
  if (!a) return 0;
  switch (t) {
    case 'ap': return a.ap;
    case 'ranged': return +a.ranged;
    case 'early': case 'late': return +(a.scaling === t);
    case 'burst': case 'utility': return +(a.style === t);
    default: return a[t];
  }
}

/** Rasgos estandarizados como en el entrenamiento. */
const traitsOf = (role: Role, champ: ChampId, meta: Meta, model: AiModel): number[] => {
  const a = attributes[meta.champions[champ]?.id ?? ''];
  return model.traits.map((t, i) => (i < model.mean.length
    ? (value(a, t as Trait) - model.mean[i]!) / model.std[i]!
    : model.play[`${champ}|${role}`]?.[i - model.mean.length] ?? 0));
};

/** Prepara el draft una vez y devuelve lo que suma o resta cada candidato, en puntos de winrate; null sin modelo. */
export function aiFor(
  role: Role, allies: [Role, ChampId][], enemies: [Role, ChampId][], meta: Meta,
): ((champ: ChampId) => { points: number; hit?: AiHit }) | null {
  const model = meta.ai;
  if (!model) return null;
  const named = model.mean.length;
  const others = [
    ...allies.map(([r, c]) => ({ role: r, champ: c, ally: true, table: model.ally })),
    ...enemies.map(([r, c]) => ({ role: r, champ: c, ally: false, table: r === role ? model.lane : model.enemy })),
  ].map((o) => {
    const traits = traitsOf(o.role, o.champ, meta, model);
    // Puntos que da cada rasgo del candidato (por unidad) frente a este campeón.
    return { ...o, traits, weights: o.table.map((row) => row.reduce((t, w, j) => t + w * traits[j]!, 0)) };
  });
  return (champ) => {
    const own = traitsOf(role, champ, meta, model);
    let points = 0;
    for (const { weights } of others) own.forEach((v, i) => { points += v * weights[i]!; });
    const sign = Math.sign(points);
    let top = 0;
    let hit: AiHit | undefined;
    for (const { champ: other, ally, table, traits } of others) {
      // Solo se nombra lo que tiene nombre.
      own.slice(0, named).forEach((v, i) => {
        const parts = traits.slice(0, named).map((x, j) => v * table[i]![j]! * x * sign);
        const p = parts.reduce((a, b) => a + b, 0);
        if (p <= top) return;
        top = p;
        const j = parts.indexOf(Math.max(...parts));
        hit = { trait: model.traits[i] as Trait, high: v > 0, champ: other, ally, otherTrait: model.traits[j] as Trait, otherHigh: traits[j]! > 0 };
      });
    }
    return { points, hit };
  };
}
