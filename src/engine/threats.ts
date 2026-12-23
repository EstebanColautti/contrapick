import appliesData from '../data/applies.json';
import attributesData from '../data/attributes.json';
import threatsData from '../data/threats.json';
import type { AbilityKey, ChampId, ItemCat, Meta, Role } from '../shared/types';

export type Effect = 'heal' | 'shield';
export type How = 'area' | 'far' | 'repeat' | 'attacks';
/** De dónde sale la curación o el escudo de un campeón. Nivel: 1 algo, 2 bastante, 3 pide respuesta por sí solo. */
export type Source = { effect: Effect; level: number } & ({ keys: AbilityKey[]; to: 'self' | 'team' } | { item: string });

// Los tres archivos de datos salen de leer las habilidades del parche 16.24: revisarlos en cada parche.
// El nivel lo confirman las partidas: contra los de nivel 3 se compra al menos 1,5 veces más el ítem que los responde;
// contra los de nivel 2, 1,15.
const KITS = threatsData as unknown as Record<Effect, Record<string, [string, 'self' | 'team', number] | undefined>>;
// Con qué aplica cada campeón un cortacuras o cortaescudos. Quien no está no lo aplica bien, aunque lo arme.
const APPLIES = appliesData as unknown as Record<string, [string, How] | undefined>;
const AP_SHARE = attributesData as unknown as Record<string, { ap: number } | undefined>;
const INNATE: Partial<Record<ItemCat, Record<string, AbilityKey | undefined>>> = {
  antiHeal: { Katarina: 'R', Singed: 'R', Varus: 'E' },
  shieldBreak: { Blitzcrank: 'R', Rell: 'Q', Renekton: 'W' },
};

// La Cota de Espinas y su Vesta solo hieren a quien da ataques básicos: contra quien cura con hechizos no hacen nada.
const THORNS = new Set(['3075', '3076']);
// El Orbe del Olvido y el Morellonomicón solo cortan con daño mágico; los demás, con daño físico.
const MAGIC_CUTS = new Set(['3916', '3165']);
const ATTACK_HEALERS = new Set([
  'Aatrox', 'Belveth', 'Briar', 'Fiora', 'Gwen', 'Illaoi', 'Irelia', 'MasterYi', 'Nasus', 'Nilah', 'Olaf', 'Renekton', 'Trundle', 'Viego',
  'Volibear', 'Warwick', 'XinZhao', 'Yorick', 'Zaahen',
]);

// Traerlo en el kit no ocupa un ítem, pero depende de acertar una sola habilidad: cuenta algo más que medio ítem.
const INNATE_RATE = 0.15;
const OFTEN = 0.25; // fracción de partidas desde la que un ítem cuenta como habitual
const BIG_SHIELDS = new Set(['3040', '3053', '6673']); // Serafín, Sterak y Arcoescudo: el escudo salva a quien lo lleva
const ITEM_CAT: Record<Effect, ItemCat> = { heal: 'lifesteal', shield: 'shield' };

const idOf = (champ: ChampId, meta: Meta) => meta.champions[champ]?.id ?? '';
const buildsOf = (champ: ChampId, role: Role, meta: Meta): [string, number][] =>
  Object.entries(meta.kit?.[`${champ}|${role}`]?.builds ?? {}).sort(([, a], [, b]) => b - a);
const has = (meta: Meta, item: string, cat: ItemCat) => meta.items?.[item]?.cats.includes(cat) ?? false;

/** Curación o escudos del campeón: los de su kit y el ítem que más suele armar para eso. */
export function sourcesOf(champ: ChampId, role: Role, meta: Meta, effect: Effect): Source[] {
  const kit = KITS[effect][idOf(champ, meta)];
  const item = buildsOf(champ, role, meta).find(([i, rate]) => rate >= OFTEN && has(meta, i, ITEM_CAT[effect]));
  return [
    ...(kit ? [{ effect, level: kit[2], keys: [...kit[0]] as AbilityKey[], to: kit[1] }] : []),
    ...(item ? [{ effect, level: BIG_SHIELDS.has(item[0]) && item[1] >= 2 * OFTEN ? 2 : 1, item: item[0] }] : []),
  ];
}
/** La fuente más fuerte: un ítem que también cura o escuda no hace de un kit flojo una amenaza. */
export const levelOf = (sources: Source[]): number => Math.max(0, ...sources.map((s) => s.level));
/** Nivel de curación que la Cota de Espinas sí corta. */
export const attackHealing = (champ: ChampId, role: Role, meta: Meta): number =>
  levelOf(sourcesOf(champ, role, meta, 'heal').filter((s) => 'item' in s || ATTACK_HEALERS.has(idOf(champ, meta))));

/** Cuánto pide respuesta un equipo: desde 1 la merece. Basta un campeón que vive de eso o dos que tienen bastante. */
export const need = (levels: number[]): number =>
  Math.max(levels.filter((l) => l >= 2).reduce((a, b) => a + b, 0) / 4, Math.max(0, ...levels) / 3);

export interface Answer { item?: string; rate: number; use?: { keys: AbilityKey[]; how?: How } }
/** El ítem que más arma de esos y en cuántas partidas lleva alguno: el barato se convierte en el caro, así que no coinciden. */
function anyOf(builds: [string, number][], fits: (item: string) => boolean): { item: string; rate: number } | null {
  const own = builds.filter(([i]) => fits(i));
  return own[0] ? { item: own[0][0], rate: Math.min(1, own.reduce((t, [, r]) => t + r, 0)) } : null;
}
export const thornsOf = (champ: ChampId, role: Role, meta: Meta) => anyOf(buildsOf(champ, role, meta), (i) => THORNS.has(i));

/** Cómo responde el campeón a curación o escudos: con su kit o con el ítem que arma y sabe aplicar. Sin contar las espinas. */
export function answerTo(champ: ChampId, role: Role, meta: Meta, cat: 'antiHeal' | 'shieldBreak'): Answer | null {
  const id = idOf(champ, meta);
  const own = INNATE[cat]![id];
  if (own) return { rate: INNATE_RATE, use: { keys: [own] } };
  const use = APPLIES[id];
  const magic = (AP_SHARE[id]?.ap ?? 0) >= 0.5;
  const item = use && anyOf(buildsOf(champ, role, meta), (i) =>
    has(meta, i, cat) && !THORNS.has(i) && (cat !== 'antiHeal' || MAGIC_CUTS.has(i) === magic));
  return item ? { ...item, use: { keys: [...use![0]] as AbilityKey[], how: use![1] } } : null;
}

const FULL_RATE = 0.25; // armarlo en 1 de cada 4 partidas ya es saber armarlo cuando toca
export const usual = (rate = 0) => Math.min(1, rate / FULL_RATE);

/** Lo mismo en números, para la nota. */
/** Si su kit cura o escuda a otros, no solo a sí mismo. */
const aids = (champ: ChampId, meta: Meta, effect: Effect): boolean => KITS[effect][idOf(champ, meta)]?.[1] === 'team';

export function itemAttrs(champ: ChampId, role: Role, meta: Meta) {
  return {
    healing: levelOf(sourcesOf(champ, role, meta, 'heal')),
    attackHealing: attackHealing(champ, role, meta),
    shielding: levelOf(sourcesOf(champ, role, meta, 'shield')),
    healsAllies: aids(champ, meta, 'heal'),
    shieldsAllies: aids(champ, meta, 'shield'),
    cutsHeal: usual(answerTo(champ, role, meta, 'antiHeal')?.rate),
    cutsShields: usual(answerTo(champ, role, meta, 'shieldBreak')?.rate),
    thorns: usual(thornsOf(champ, role, meta)?.rate),
  };
}
