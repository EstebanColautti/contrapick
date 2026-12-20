import type { AbilityKey, ChampId, Meta } from '../shared/types';

const imgUrl = (meta: Meta, path: string): string =>
  `https://ddragon.leagueoflegends.com/cdn/${meta.ddragon}/img/${path}`;

export function portraitUrl(meta: Meta, champ: ChampId): string {
  return imgUrl(meta, `champion/${meta.champions[champ]!.id}.png`);
}

export function abilityUrl(meta: Meta, key: AbilityKey, img: string): string {
  return imgUrl(meta, `${key === 'P' ? 'passive' : 'spell'}/${img}`);
}

/** Arte grande sin versión: `centered` es 16:9 con el campeón al centro; `loading`, vertical. */
export function artUrl(meta: Meta, champ: ChampId, kind: 'centered' | 'loading' = 'centered'): string {
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/${kind}/${meta.champions[champ]!.id}_0.jpg`;
}
