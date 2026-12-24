import type { AbilityKey, ChampId, Meta } from '../shared/types';

// Textos de Data Dragon: se piden la primera vez que alguien abre un ítem o una habilidad.
interface Piece { id: string; name: string; gold: number }
export interface ItemInfo {
  buy: number;
  sell: number;
  recipe: number; // oro que cuesta unir los componentes
  stats: { amount: string; name: string }[];
  effects: { name: string; active: boolean; text: string }[];
  from: Piece[];
  into: Piece[];
}
export interface AbilityInfo { text: string; cooldown: string | null; cost: string | null }

interface RawItem {
  name: string; description: string; from?: string[]; into?: string[]; maps: Record<string, boolean>;
  gold: { base: number; total: number; sell: number; purchasable: boolean };
}
interface RawSpell { description: string; cooldownBurn: string; costBurn: string; resource?: string }
interface RawSummoner { key: string; description: string; cooldownBurn: string }
interface RawTree { slots: { runes: { id: number; shortDesc: string; longDesc: string }[] }[] }
interface RawChampion { partype: string; passive: { description: string }; spells: RawSpell[] }

const RIFT = '11'; // el mapa de la Grieta del Invocador
const cache = new Map<string, Promise<unknown>>();

function load<T>(meta: Meta, file: string): Promise<T> {
  const url = `https://ddragon.leagueoflegends.com/cdn/${meta.ddragon}/data/es_MX/${file}.json`;
  let pending = cache.get(url) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const body = (await res.json()) as T | { data: T };
      return Array.isArray(body) ? body : (body as { data: T }).data; // las runas vienen en una lista suelta
    });
    cache.set(url, pending);
    pending.catch(() => cache.delete(url)); // así se puede reintentar
  }
  return pending;
}

/** Texto sin etiquetas. Data Dragon deja en 0 los valores que calcula el juego: se quitan. */
export function plain(html: string): string {
  const text = new DOMParser().parseFromString(html.replace(/<(br|li)\b[^>]*>/gi, '\n'), 'text/html').body.textContent!;
  return text
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n+ ?/g, '\n').replace(/ ([.,;:])/g, '$1')
    .replace(/ ?\(0 seg\)\n?/g, '').replace(/ en un 0 ?%/g, '').replace(/(^|\s)0 de (?=\p{L})/gu, '$1')
    .replace(/(\d)\.(\d)/g, '$1,$2').replace(/''(.+?)''/g, '«$1»')
    .trim();
}

export function parseItem(description: string): Pick<ItemInfo, 'stats' | 'effects'> {
  const [, stats = '', rest = ''] = /<stats>(.*?)<\/stats>(.*)/s.exec(description) ?? [];
  return {
    stats: plain(stats).split('\n').flatMap((line) => {
      const m = /^(\S+) de (.+)$/.exec(line);
      return m ? [{ amount: m[1]!, name: m[2]!.toLowerCase() }] : [];
    }),
    effects: rest.replace(/<flavorText>.*?<\/flavorText>/gs, '').split(/(?:<br\s*\/?>\s*){2,}/).flatMap((block) => {
      // Los nombres van al principio: "<passive>Nombre</passive><br>texto", a veces con "<active>Activa</active>" antes.
      const names: string[] = [];
      let active = false;
      const body = block.replace(/<(passive|active)>(.*?)<\/\1>(?=(?:\s*\([^)]*\))?\s*<br)/gs, (_, kind: string, name: string) => {
        active ||= kind === 'active';
        if (!/^activa$/i.test(plain(name))) names.push(plain(name));
        return '';
      });
      const text = plain(body);
      return text ? [{ name: names.join(' '), active, text }] : [];
    }),
  };
}

export async function itemInfo(meta: Meta, id: string): Promise<ItemInfo> {
  const items = await load<Record<string, RawItem>>(meta, 'item');
  const item = items[id];
  if (!item) throw new Error(id);
  const pieces = (ids: string[] = []): Piece[] => ids.flatMap((i) => {
    const x = items[i];
    return x?.gold.purchasable && x.maps[RIFT] ? [{ id: i, name: x.name, gold: x.gold.total }] : [];
  });
  return {
    ...parseItem(item.description),
    buy: item.gold.total, sell: item.gold.sell, recipe: item.gold.base,
    from: pieces(item.from), into: pieces(item.into),
  };
}

const burn = (values: string) => values.replaceAll('/', ' / ').replaceAll('.', ',');

export function parseSpell({ description, cooldownBurn, costBurn, resource = '' }: RawSpell, partype: string): AbilityInfo {
  const cost = /^0?$/.test(costBurn) ? '' : resource
    .replace(/\{\{ ?cost ?\}\}/, burn(costBurn)).replace(/\{\{ ?abilityresourcename ?\}\}/, partype.toLowerCase());
  return {
    text: plain(description),
    cooldown: /^0?$/.test(cooldownBurn) ? null : burn(cooldownBurn),
    cost: !cost || cost.includes('{{') ? null : plain(cost).toLowerCase(),
  };
}

export async function abilityInfo(meta: Meta, champ: ChampId, key: AbilityKey): Promise<AbilityInfo> {
  const { id } = meta.champions[champ]!;
  const data = (await load<Record<string, RawChampion>>(meta, `champion/${id}`))[id]!;
  if (key === 'P') return { text: plain(data.passive.description), cooldown: null, cost: null };
  return parseSpell(data.spells['QWER'.indexOf(key)]!, data.partype);
}

/** Sin la frase de ambientación; donde el juego calcula el valor (@Valor@), queda el texto corto. */
export function parseRune({ shortDesc, longDesc }: Pick<RawTree['slots'][number]['runes'][number], 'shortDesc' | 'longDesc'>): string {
  const text = plain((/@\w+@/.test(longDesc) ? shortDesc : longDesc).replace(/\[([^\]|]+)\|\|([^\]]+)\]/g, '$1/ $2'));
  return text.split('\n').filter((line) => !/^«.*»$/.test(line) && !/@\w+@/.test(line)).join('\n');
}

export async function runeInfo(meta: Meta, id: string): Promise<string> {
  const trees = await load<RawTree[]>(meta, 'runesReforged');
  const rune = trees.flatMap((t) => t.slots.flatMap((s) => s.runes)).find((r) => String(r.id) === id);
  if (!rune) throw new Error(id);
  return parseRune(rune);
}

export async function spellInfo(meta: Meta, key: string): Promise<AbilityInfo> {
  const spell = Object.values(await load<Record<string, RawSummoner>>(meta, 'summoner')).find((s) => s.key === key);
  if (!spell) throw new Error(key);
  return { text: plain(spell.description), cooldown: burn(spell.cooldownBurn), cost: null };
}
