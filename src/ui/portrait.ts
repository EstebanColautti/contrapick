import type { AbilityKey, ChampId, Meta } from '../shared/types';

const imgUrl = (meta: Meta, path: string): string =>
  `https://ddragon.leagueoflegends.com/cdn/${meta.ddragon}/img/${path}`;

export function portraitUrl(meta: Meta, champ: ChampId): string {
  return imgUrl(meta, `champion/${meta.champions[champ]!.id}.png`);
}

export function abilityUrl(meta: Meta, key: AbilityKey, img: string): string {
  return imgUrl(meta, `${key === 'P' ? 'passive' : 'spell'}/${img}`);
}
