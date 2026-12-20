import type { ChampId, Meta } from '../shared/types';

export function portraitUrl(meta: Meta, champ: ChampId): string {
  return `https://ddragon.leagueoflegends.com/cdn/${meta.ddragon}/img/champion/${meta.champions[champ]!.id}.png`;
}
