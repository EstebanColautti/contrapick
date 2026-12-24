export type Role = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
export const ROLES: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
export type Side = 'blue' | 'red';
export type ChampId = string; // "key" numérico de Data Dragon como string, p. ej. "238"
export type AbilityKey = 'P' | 'Q' | 'W' | 'E' | 'R';
export interface ChampInfo {
  id: string; // de Data Dragon ("MonkeyKing")
  name: string; // es_MX ("Wukong")
  abilities?: Record<AbilityKey, { name: string; img: string }>; // falta en datos viejos
  range?: number; // alcance base de Data Dragon; falta en datos viejos
}
export const JUNGLE_STATS = ['clear', 'ganks', 'duels', 'presence', 'objectives', 'invade'] as const;
export type JungleStat = (typeof JUNGLE_STATS)[number];
/** Promedios por partida de un campeón como jungla. */
export type JungleProfile = Record<JungleStat, number>;
// Ítems que responden a algo del rival; `lifesteal` y `shield` son los que piden una respuesta a quien los lleva.
const ITEM_CATS = ['antiHeal', 'shieldBreak', 'armorPen', 'magicPen', 'percentHp', 'armor', 'magicResist', 'lifesteal', 'shield'] as const;
export type ItemCat = (typeof ITEM_CATS)[number];
export interface Meta {
  generated: string; // ISO
  patch: string; // "16.24"
  ddragon: string; // versión de Data Dragon para imágenes
  games: number;
  champions: Record<ChampId, ChampInfo>;
  pick: Record<Role, Record<ChampId, number>>; // pickrate 0..1 en el rol
  games_in_role: Record<Role, Record<ChampId, number>>;
  ban: Record<ChampId, number>; // banrate 0..1
  off_role: number; // base de un campeón sin partidas en el rol, en puntos
  jungle: Record<ChampId, JungleProfile>; // solo campeones con muestra suficiente
  // `${champ}|${role}`: puntos de winrate en partidas cortas, medias y largas respecto de su winrate total.
  // Falta en datos viejos y para campeones con poca muestra en alguna fase.
  phases?: Record<string, [number, number, number]>;
  // `${champ}|${role}`: fracción de daño físico, mágico y verdadero a campeones, y partidas medidas.
  damage?: Record<string, [number, number, number, number]>;
  kit?: Record<string, Kit>; // `${champ}|${role}`, medido en partidas
  items?: Record<string, { name: string; cats: ItemCat[] }>; // ítems que se pueden aconsejar
  runes?: Record<string, { name: string; icon: string; row: string }>; // `row`: árbol y fila, p. ej. '8000-3'; la fila 0 es la runa clave
  spells?: Record<string, { name: string; img: string }>; // hechizos de invocador
  K?: Record<'base' | 'lane' | 'vs' | 'syn', number>; // encogimiento de cada tabla; sin él no hay margen de error
  ai?: AiModel; // sin él, la nota no usa la IA
}
/** Lo aprendido por la mini IA (`src/engine/ai.ts`), entrenada fuera del sitio. */
export interface AiModel {
  games: number; // partidas del entrenamiento
  // `${champ}|${role}`: tres tramos iguales de componentes, para sus aliados, los demás rivales y el rival de línea.
  // Los puntos de winrate de una pareja salen de multiplicar los tramos de los dos.
  pairs: Record<string, number[]>;
  signs: number[]; // signo de cada componente de aliados
}
/** Lo que un campeón hace de verdad en partidas. Percentiles entre todos los campeones-rol medidos. */
export interface Kit {
  games: number;
  sustain: number; // percentil de curación propia y a aliados por minuto
  shields: number; // percentil de escudos a aliados por minuto
  build: Partial<Record<'antiHeal' | 'shieldBreak' | 'percentHp', number>>; // fracción de partidas con ese ítem
  builds?: Record<string, number>; // fracción de partidas con cada ítem de `Meta.items`, desde 0,1
  vsHeal?: number; // fracción con cortacuras cuando un rival cura mucho
  vsShield?: number; // fracción con rompe escudos cuando un rival escuda mucho
}
export interface RoleData {
  role: Role;
  base: Record<ChampId, number>; // puntos de winrate sobre 50 %, suavizado
  lane: Record<ChampId, Record<ChampId, number>>; // delta en puntos contra el rival de línea
  vs: Record<ChampId, Record<ChampId, number>>; // delta contra otro enemigo (cualquier rol)
  syn: Record<ChampId, Partial<Record<Role, Record<ChampId, number>>>>; // aliado por rol
  // Súbditos de ventaja a los 10 minutos contra el rival del rol (en BOTTOM y UTILITY, la del dúo; en JUNGLE, de jungla).
  lead?: Record<ChampId, Record<ChampId, number>>;
  runes?: Record<ChampId, RunePages>; // campeones con partidas suficientes
}
export interface RunePages {
  // La página más usada con cada runa clave habitual: las 4 runas del árbol principal y las 2 del secundario, unidas con '-';
  // en qué fracción de sus partidas lleva esa runa clave (de más a menos), y las opciones de cada fila de la página.
  pages: [page: string, rate: number, options: Record<string, [rate: number, gain: number]>][];
  spells: [pair: string, rate: number, gain: number][]; // parejas de hechizos ('4-12'), de más a menos usada
} // rate: fracción de partidas; gain: cuánto se aparta su winrate del de las que van en su lugar, en puntos
export interface ChampAttrs {
  ap: number; // 0..1, proporción de daño mágico
  engage: 0 | 1 | 2 | 3; peel: 0 | 1 | 2 | 3; cc: 0 | 1 | 2 | 3;
  frontline: 0 | 1 | 2 | 3; waveclear: 0 | 1 | 2 | 3;
  ranged: boolean;
  scaling: 'early' | 'mid' | 'late'; // cuándo tiene sus ítems y niveles clave
  peak?: 'early' | 'mid' | 'late'; // en qué partidas gana más, cortas o largas; sin medir, se supone `scaling`
  style: 'burst' | 'sustained' | 'utility';
  // niveles 0..3; 0 = no tiene
  sustain: 0 | 1 | 2 | 3; antiHeal: 0 | 1 | 2 | 3; shields: 0 | 1 | 2 | 3; shieldBreak: 0 | 1 | 2 | 3;
  trueDamage: 0 | 1 | 2 | 3; poke: 0 | 1 | 2 | 3; dive: 0 | 1 | 2 | 3;
  mobility: 0 | 1 | 2 | 3; // 0 = sin escape. No afecta la nota
  // Solo para explicar el plan de partida; no afectan la nota.
  interrupt: 0 | 1 | 2 | 3; // control que corta canalizaciones y desplazamientos
  channel: 0 | 1 | 2 | 3; // habilidad clave que se canaliza o se carga quieta
  split: 0 | 1 | 2 | 3; // presión lateral en solitario
  review?: true; // campeón nuevo o dudoso, por revisar
  rider?: true; // pelea unida a un aliado y nadie puede tocarla (kits.json); la pone attrsOf
  // Fracción del daño a campeones que es verdadero. No está en attributes.json: la pone attrsOf.
  trueShare?: number;
  dmgWeight?: number; // cuánto cuenta en el reparto de daño del equipo; sin valor, 1
  percentHp?: number; // fracción de partidas con un ítem de daño por % de vida; también la pone attrsOf
  // Curación y escudos que el rival debe contestar (0..3) y cuánto los contesta este campeón (0..1). Las pone attrsOf.
  healing?: number; attackHealing?: number; shielding?: number;
  healsAllies?: boolean; shieldsAllies?: boolean; // con su kit; `sustain` y `shields` no distinguen si es solo para sí mismo
  cutsHeal?: number; cutsShields?: number; thorns?: number;
}
export type Team = Record<Role, ChampId | null>;
export interface Draft {
  playerSide: Side; playerRole: Role;
  blue: Team; red: Team; // solo el slot del jugador es null
  bans: Record<Side, ChampId[]>; // 5 por lado
}
