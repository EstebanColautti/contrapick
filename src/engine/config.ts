import type { ChampAttrs, Role } from '../shared/types';
import type { RuleId } from './rules';

// lead: puntos de winrate por súbdito de ventaja a los 10 minutos. En 0 solo alimenta las explicaciones;
// pasa a la pendiente medida solo si el banco de pruebas por tiempo mejora más de 2 errores estándar con él.
// lane: 1,25 por decisión de diseño, para que la línea pese más frente a las reglas de equipo. Con 76 655 partidas
// no predice ni mejor ni peor que 1.
export const WEIGHTS = { lane: 1.25, vs: 0.5, syn: 0.5, base: 1.0, lead: 0 };
// Multiplica los puntos de cada regla; sin entrada vale 1. enemyHeal y enemyShields cuentan si el campeón arma
// y aplica bien la respuesta, por decisión de diseño: con ellos la predicción no cambia (−0,00003 ± 0,00008, emparejada, en 35 383 drafts).
// Con 0,7 y 0,5 suman 0,4 notas de media y el mejor pick cambia en el 16 % de los drafts; con 1 o más, el ítem mandaba.
// enemyShields pesa menos porque por sí sola no mejoró la predicción (−0,00005 ± 0,00004).
// Los de 0,2 y 0,5 acercan la clase del mejor pick a lo que se juega en cada rol en 16.24, dentro del margen de lo
// medido salvo engage (medido negativo). Son una decisión de diseño: predicen igual que con 1. Revisar en cada parche.
export const RULE_WEIGHTS: Partial<Record<RuleId, number>> = {
  frontline: 0.2, engage: 0.5, enemyDmg: 0.5, enemyHeal: 0.7, enemyShields: 0.5, enemyTanks: 0.5,
};
// Puntos de winrate que cuesta cada unidad de daño de un solo tipo por encima de `from`. Medido con 69 394 drafts
// (43 ± 5 y 37 ± 8) y con el soporte a la mitad.
export const DAMAGE_SKEW = { from: 0.6, phys: 43, magic: 37 } as const;
// Cuánto cuenta cada rol en el reparto de daño; sin entrada vale 1. Un soporte hace cerca de la mitad del daño a
// campeones que los demás. Contra contarlos a todos igual, gana 0,00028 ± 0,00008 en 35 383 drafts y 0,00031 ± 0,00017
// en otros 10 061 que no se usaron para ajustar nada.
export const DAMAGE_WEIGHT: Partial<Record<Role, number>> = { UTILITY: 0.5 };
// Notas por punto de winrate de diferencia. Con 1,25, el campeón mediano del rol queda cerca de 2,4 y unos 5 por draft
// pasan de 3,5.
export const GRADE_SLOPE = 1.25;
// Puntos de winrate que el draft le suma a un encaje perfecto: solo desde aquí hay un 5,0. Con 97 000 partidas lo
// alcanza el mejor de ~1 de cada 6 drafts. Por debajo, el tope del draft baja CEILING_SLOPE notas por punto.
// Con más datos o reglas más fuertes los encajes se separan más: volver a medir los tres.
export const PERFECT_FIT = 2.5;
export const CEILING_SLOPE = 0.75;
// Empate técnico: diferencia menor que esta fracción del error estándar combinado. Con este límite el pick
// todavía tiene ~38 % o más de probabilidad de ser el mejor; con 1,0 casi todo el ranking empataba con el primero.
export const TIE_SE = 0.3;
// Sin daño medido, fracción de daño verdadero que se supone por nivel de `trueDamage`.
export const TRUE_PRIOR = [0, 0.04, 0.08, 0.14] as const;
// Partidas medidas que pesan lo mismo que los atributos escritos a mano al mezclar el reparto de daño.
export const DAMAGE_K = 40;
// Igual para la curación, los escudos y los ítems medidos.
export const KIT_K = 40;
// Percentiles que separan los niveles 0|1|2|3, en la misma proporción que los atributos escritos a mano.
export const SUSTAIN_CUTS = [0.53, 0.77, 0.96] as const;
export const SHIELD_CUTS = [0.65, 0.83, 0.96] as const;
// Fracción de partidas en que arma el ítem contra un rival que lo pide, para los niveles 1|2|3.
export const ANSWER_CUTS = [0.12, 0.3, 0.5] as const;
// Desde aquí el rival pide respuesta: fracción del daño de un solo tipo y suma de niveles de sus cinco campeones.
export const THREATS = { damage: 0.7, tanks: 7 } as const;
export const MIN_GAMES = 200;
export const NEUTRAL: ChampAttrs = {
  ap: 0.5, engage: 1, peel: 1, cc: 1, frontline: 1, waveclear: 1, ranged: false,
  scaling: 'mid', style: 'sustained', sustain: 0, antiHeal: 0, shields: 0, shieldBreak: 0,
  trueDamage: 0, poke: 0, dive: 0, mobility: 1, interrupt: 1, channel: 0, split: 0,
};
