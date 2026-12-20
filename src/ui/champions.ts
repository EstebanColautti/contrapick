import type { ChampId, Meta } from '../shared/types';

// "Kai'Sa" y "kaisa" quedan iguales.
const normalize = (s: string): string =>
  s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

export function matches(meta: Meta, champ: ChampId, query: string): boolean {
  return normalize(meta.champions[champ]!.name).includes(normalize(query));
}

export function sortedByName(meta: Meta): ChampId[] {
  return Object.keys(meta.champions).sort((a, b) =>
    meta.champions[a]!.name.localeCompare(meta.champions[b]!.name, 'es'));
}
