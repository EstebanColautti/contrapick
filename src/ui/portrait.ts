import type { AbilityKey, ChampId, Meta } from '../shared/types';

const imgUrl = (meta: Meta, path: string): string =>
  `https://ddragon.leagueoflegends.com/cdn/${meta.ddragon}/img/${path}`;

export function portraitUrl(meta: Meta, champ: ChampId): string {
  return imgUrl(meta, `champion/${meta.champions[champ]!.id}.png`);
}

export function abilityUrl(meta: Meta, key: AbilityKey, img: string): string {
  return imgUrl(meta, `${key === 'P' ? 'passive' : 'spell'}/${img}`);
}

export const itemUrl = (meta: Meta, item: string): string => imgUrl(meta, `item/${item}.png`);

export const spellUrl = (meta: Meta, spell: string): string => imgUrl(meta, `spell/${meta.spells![spell]!.img}`);
export const runeUrl = (meta: Meta, rune: string): string => `https://ddragon.leagueoflegends.com/cdn/img/${meta.runes![rune]!.icon}`;

type ArtKind = 'centered' | 'loading' | 'tiles';

/** Arte grande sin versión: `centered` es 16:9 con el campeón al centro; `loading`, vertical; `tiles`, cuadrado y liviano. */
export const artOf = (id: string, kind: ArtKind = 'centered'): string =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/${kind}/${id}_0.jpg`;

export const artUrl = (meta: Meta, champ: ChampId, kind?: ArtKind): string =>
  artOf(meta.champions[champ]!.id, kind);
