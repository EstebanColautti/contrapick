// Ítems que responden a algo del rival, leídos de Data Dragon. Se cuentan por ítem contra cada enemigo; la
// categoría solo los elige, así que es amplia a propósito: el análisis puede descartar ítems después.
export const ITEM_CATS = ['antiHeal', 'shieldBreak', 'armorPen', 'magicPen', 'percentHp', 'armor', 'magicResist'] as const;
export type ItemCat = (typeof ITEM_CATS)[number];

const BASE = 'https://ddragon.leagueoflegends.com';

interface ItemFile {
  data: Record<string, { description?: string; tags?: string[]; maps?: Record<string, boolean> }>;
}

// Daño por % de vida del rival: una frase con el porcentaje, la vida del blanco y "damage". Las que hablan de
// la vida propia ("your health") o la usan de umbral ("of a champion's") no cuentan.
const PERCENT_HP = /(\d+(\.\d+)?\s*%|% |percentage)\s*(of )?(the |an? )?(target's |enemy's |their |enemies' )?(current|max(imum)?|missing) health/i;
const percentHp = (text: string) =>
  text.split(/(?<=\.)\s/).some((s) => PERCENT_HP.test(s) && /damage|\bdeals?\b|\bburns?\b/i.test(s) && !/\byour (bonus |max(imum)? )?health|of a champion's/i.test(s));

export function itemCats({ data }: ItemFile): Record<string, ItemCat[]> {
  const out: Record<string, ItemCat[]> = {};
  for (const [id, item] of Object.entries(data)) {
    if (item.maps?.['11'] === false) continue; // solo la Grieta del Invocador
    const text = (item.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const tags = item.tags ?? [];
    const cats: ItemCat[] = [];
    if (/\bWounds\b/i.test(text)) cats.push('antiHeal');
    if (/Shield Reaver|reduces? (any )?shields/i.test(text)) cats.push('shieldBreak');
    if (tags.includes('ArmorPenetration') || /Lethality|Armor Penetration/i.test(text)) cats.push('armorPen');
    if (tags.includes('MagicPenetration') || /Magic Penetration/i.test(text)) cats.push('magicPen');
    if (percentHp(text)) cats.push('percentHp');
    if (tags.includes('Armor')) cats.push('armor');
    if (tags.includes('SpellBlock')) cats.push('magicResist');
    if (cats.length) out[id] = cats;
  }
  return out;
}

// En inglés: los patrones buscan los nombres de los efectos.
export async function fetchItemCats(fetchFn: typeof fetch = fetch): Promise<Record<string, ItemCat[]>> {
  const get = async <T>(url: string): Promise<T> => {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Data Dragon: ${res.status}`);
    return (await res.json()) as T;
  };
  const [version] = await get<string[]>(`${BASE}/api/versions.json`);
  if (!version) throw new Error('Data Dragon: sin versiones');
  return itemCats(await get<ItemFile>(`${BASE}/cdn/${version}/data/en_US/item.json`));
}
