import type { ItemCat, Meta } from '../src/shared/types';
import { BASE, getJson } from './ddragon';
import { realSleep } from './rateLimiter';

interface ItemFile {
  data: Record<string, {
    name?: string; description?: string; tags?: string[]; maps?: Record<string, boolean>;
    from?: string[]; into?: string[]; gold?: { purchasable: boolean; total?: number };
  }>;
}

const plain = (description = '') => description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Daño por % de vida del rival: una frase con el porcentaje, la vida del blanco y "damage". Las que hablan de
// la vida propia ("your health") o la usan de umbral ("of a champion's") no cuentan.
const PERCENT_HP = /(\d+(\.\d+)?\s*%|% |percentage)\s*(of )?(the |an? )?(target's |enemy's |their |enemies' )?(current|max(imum)?|missing) health/i;
const percentHp = (text: string) =>
  text.split(/(?<=\.)\s/).some((s) => PERCENT_HP.test(s) && /damage|\bdeals?\b|\bburns?\b/i.test(s) && !/\byour (bonus |max(imum)? )?health|of a champion's/i.test(s));

// Se cuentan por ítem contra cada enemigo; la categoría solo los elige, así que es amplia a propósito: el
// análisis puede descartar ítems después.
export function itemCats({ data }: ItemFile): Record<string, ItemCat[]> {
  const out: Record<string, ItemCat[]> = {};
  for (const [id, item] of Object.entries(data)) {
    if (item.maps?.['11'] === false) continue; // solo la Grieta del Invocador
    const text = plain(item.description);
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

// Contra tanques solo sirve la penetración porcentual o bajar la resistencia: la letalidad y la plana no.
const ARMOR_PEN = /\d% Armor Penetration|reduces (the target's|their) Armor/i;
const MAGIC_PEN = /\d% (Armor Penetration and )?Magic Penetration|reduces (the target's|their) Magic Resist/i;

// Los que curan a quien los lleva o ponen un escudo que un cortaescudos reduce: no el que bloquea una habilidad.
const SERAPH = '3040';
const LIFESTEAL = /\b[1-9]\d% (Life Steal|Omnivamp)|gain Omnivamp/i; // las botas con 5 % no cuentan
const SHIELD = /(grants? (you |nearby allies )?an? (?!Spell)[^.]{0,20}Shield\b(?! Power)|gain a magic shield|to a Shield)/i;

// Orbe del Olvido, Verdugo y Vesta Espinosa: por 800 de oro ya cortan curación, y muchos acaban la partida sin mejorarlos.
const EARLY_CUT = new Set(['3916', '3123', '3076']);

/** Ítems que se pueden aconsejar o que piden respuesta: terminados (con receta y sin mejora) o cortacuras baratos, con categorías más estrictas. */
export function buildItems(file: ItemFile): Record<string, ItemCat[]> {
  const out: Record<string, ItemCat[]> = {};
  const broad = itemCats(file);
  for (const [id, item] of Object.entries(file.data)) {
    if (Number(id) >= 100_000 || item.maps?.['11'] === false || (item.into?.length && !EARLY_CUT.has(id)) || item.tags?.includes('Boots')) continue;
    // El Abrazo de Serafín no se compra: el ítem anterior se convierte en él.
    if (id !== SERAPH && (!item.gold?.purchasable || !item.from?.length)) continue;
    if (EARLY_CUT.has(id)) {
      if (broad[id]?.includes('antiHeal')) out[id] = ['antiHeal'];
      continue;
    }
    const all = broad[id] ?? [];
    const text = plain(item.description);
    const cats = all.filter((cat) => {
      if (cat === 'armorPen') return ARMOR_PEN.test(text);
      if (cat === 'magicPen') return MAGIC_PEN.test(text);
      // Fuera Redemption (de soporte) y Cyclosword (letalidad, con un solo golpe por % de vida).
      if (cat === 'percentHp') return !/Heal and Shield Power|Lethality/i.test(text);
      // La Promesa del Caballero se arma para cuidar a un aliado, no contra el daño físico.
      if (cat === 'armor' && /Worthy ally/i.test(text)) return false;
      // Lo que da las dos resistencias se arma igual contra cualquier daño: no responde a uno solo.
      return cat !== 'armor' && cat !== 'magicResist' || !(all.includes('armor') && all.includes('magicResist'));
    });
    if (LIFESTEAL.test(text)) cats.push('lifesteal');
    if (id === SERAPH || SHIELD.test(text)) cats.push('shield');
    if (cats.length) out[id] = cats;
  }
  return out;
}

const MIN_FINISHED_GOLD = 900; // deja fuera los ítems iniciales, de jungla y de soporte, que tampoco tienen mejora

/** Ítems terminados, botas incluidas: los que describen una build. */
export function finishedItems({ data }: ItemFile): Set<string> {
  return new Set(Object.entries(data).filter(([id, i]) =>
    Number(id) < 100_000 && i.maps?.['11'] !== false && (i.gold?.total ?? 0) >= MIN_FINISHED_GOLD
    && (!i.into?.length || (i.tags?.includes('Boots') && i.from?.length))).map(([id]) => id));
}

async function itemFiles<L extends string>(langs: L[], fetchFn: typeof fetch, sleep: typeof realSleep): Promise<Record<L, ItemFile>> {
  const [version] = await getJson<string[]>(`${BASE}/api/versions.json`, fetchFn, sleep);
  if (!version) throw new Error('Data Dragon: sin versiones');
  const files = await Promise.all(langs.map(async (lang) =>
    [lang, await getJson<ItemFile>(`${BASE}/cdn/${version}/data/${lang}/item.json`, fetchFn, sleep)] as const));
  return Object.fromEntries(files) as Record<L, ItemFile>;
}

// En inglés: los patrones buscan los nombres de los efectos.
export async function fetchItemCats(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<Record<string, ItemCat[]>> {
  return itemCats((await itemFiles(['en_US'], fetchFn, sleep)).en_US);
}

export async function fetchFinishedItems(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<Set<string>> {
  return finishedItems((await itemFiles(['en_US'], fetchFn, sleep)).en_US);
}

export async function fetchBuildItems(fetchFn: typeof fetch = fetch, sleep = realSleep): Promise<NonNullable<Meta['items']>> {
  const { en_US, es_MX } = await itemFiles(['en_US', 'es_MX'], fetchFn, sleep);
  return Object.fromEntries(Object.entries(buildItems(en_US)).flatMap(([id, cats]) => {
    const name = es_MX.data[id]?.name;
    return name ? [[id, { name, cats }]] : [];
  }));
}
