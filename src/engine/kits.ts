import kitsData from '../data/kits.json';
import type { AbilityKey, ChampId, Meta } from '../shared/types';

/** Lo que hace una habilidad concreta y ningún atributo cuenta. Sale de leerlas en el parche 16.24: revisarlas en cada parche. */
// `skillshot`: su habilidad clave se detiene en el primer enemigo que toca. `pass`: pega sin proyectiles.
export type Trick = 'dodge' | 'morph' | 'stopDash' | 'block' | 'pass' | 'summon' | 'skillshot' | 'farHit' | 'global';

const TRICKS = kitsData as unknown as Record<Trick, Record<string, AbilityKey | undefined>>;
const ATTACKERS = new Set(kitsData.attacks);
const RIDERS = new Set(kitsData.rides);
const idOf = (champ: ChampId, meta: Meta) => meta.champions[champ]?.id ?? '';

/** Hace la mayor parte de su daño con ataques básicos. */
export const attacks = (champ: ChampId, meta: Meta): boolean => ATTACKERS.has(idOf(champ, meta));

/** Pelea unida a un aliado: mientras tanto, ningún rival puede tocarla. */
export const rides = (champ: ChampId, meta: Meta): boolean => RIDERS.has(idOf(champ, meta));

/** La habilidad con la que lo hace, como marca de texto (`{Q:17}`); undefined si no lo hace. */
export function trickOf(trick: Trick, champ: ChampId, meta: Meta): string | undefined {
  const key = TRICKS[trick][idOf(champ, meta)];
  return key && `{${key}:${champ}}`;
}

export type Part = string | { ability: AbilityKey; champ?: ChampId }; // sin `champ`, del campeón explicado

/** Separa el texto de sus habilidades: `{Q}` o, si es de otro campeón, `{Q:17}`. */
export const withAbilities = (text: string): Part[] => text
  .split(/(\{[PQWER](?::[^}]+)?\})/)
  .map((part, i): Part => {
    if (i % 2 === 0) return part;
    const [ability, champ] = part.slice(1, -1).split(':') as [AbilityKey, ChampId?];
    return champ === undefined ? { ability } : { ability, champ };
  })
  .filter((part) => part !== '');
