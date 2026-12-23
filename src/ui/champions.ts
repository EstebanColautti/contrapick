import type { KeyboardEvent } from 'react';
import type { ChampId, Meta } from '../shared/types';

// "Kai'Sa" y "kaisa" quedan iguales.
const normalize = (s: string): string =>
  s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Sin letras ni números no se busca nada: coincidirían todos. */
export const isBlank = (query: string): boolean => normalize(query) === '';

export function matches(meta: Meta, champ: ChampId, query: string): boolean {
  return normalize(meta.champions[champ]!.name).includes(normalize(query));
}

/** Qué tan buena es la coincidencia: 2 el nombre completo, 1 el comienzo, 0 en medio. "Vi" no debe dar Viktor. */
export function matchRank(meta: Meta, champ: ChampId, query: string): number {
  const [name, q] = [normalize(meta.champions[champ]!.name), normalize(query)];
  return name === q ? 2 : name.startsWith(q) ? 1 : 0;
}

export function sortedByName(meta: Meta): ChampId[] {
  return Object.keys(meta.champions).sort((a, b) =>
    meta.champions[a]!.name.localeCompare(meta.champions[b]!.name, 'es'));
}

/** Enter en el buscador elige `first` si nada está elegido o la búsqueda dejó fuera lo elegido; si no, confirma. */
export function onEnter(e: KeyboardEvent, { query, visible, first, selected, select, confirm }: {
  query: string;
  visible: ChampId[];
  first: ChampId | undefined; // el primero disponible de `visible`
  selected: ChampId | null;
  select: (champ: ChampId) => void;
  confirm: () => void;
}): void {
  if (e.key !== 'Enter' || e.repeat || e.nativeEvent.isComposing) return;
  const target = e.target as HTMLElement;
  // Los botones los maneja el clic nativo, salvo el del campeón ya elegido: ahí Enter confirma.
  if (target.closest('button') && !target.matches('.champ[aria-pressed="true"]')) return;
  const searching = target.matches('input[type="search"]');
  if (searching && (selected === null || (query && !visible.includes(selected)))) {
    if (first) select(first);
  } else if (selected !== null) {
    e.preventDefault();
    confirm();
  }
}
