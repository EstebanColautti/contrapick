import type { ItemCat } from '../shared/types';

export type Stat = 'ad' | 'ap' | 'armor' | 'mr' | 'apen' | 'mpen' | 'heal' | 'shield' | 'health' | 'as' | 'haste' | 'crit' | 'speed' | 'mana' | 'tenacity' | 'engage' | 'dive' | 'poke' | 'alert';

export const CAT_STAT: Record<ItemCat, Stat> = {
  antiHeal: 'heal', shieldBreak: 'shield', armorPen: 'apen', magicPen: 'mpen', percentHp: 'health', armor: 'armor', magicResist: 'mr',
  lifesteal: 'heal', shield: 'shield',
};

// Solo en dev local con VITE_REAL_ICONS=true: los iconos originales del cliente, leídos en vivo de CommunityDragon.
// En el build es false y no queda rastro: ese arte no se puede publicar.
const REAL: Partial<Record<Stat, string>> | null = import.meta.env.DEV && import.meta.env.MODE === 'development' && import.meta.env.VITE_REAL_ICONS === 'true'
  ? { ad: 'scalead', ap: 'scaleap', armor: 'scalearmor', mr: 'scalemr', apen: 'scaleapen', mpen: 'scalempen', heal: 'scalehpregen', shield: 'scalehealshield', health: 'scalehealth', as: 'scaleas', haste: 'scaleah', crit: 'scalecrit', speed: 'scalems', mana: 'scalemana', tenacity: 'scaletenacity' }
  : null;

const SHIELD = 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z';
const HEART = 'M12 21L3.5 12.2A5 5 0 0 1 12 6.5a5 5 0 0 1 8.5 5.7z';
const SWORD = 'M21 3l-1.5 5.5-9 9-4-4 9-9zM4 14l6 6-2 1-2-2-3 3-1-1 3-3-2-2z';
const OWN: Record<Stat, [color: string, path: string]> = {
  ad: ['#E8923C', SWORD],
  ap: ['#9A86FF', 'M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z'],
  armor: ['#E9B64F', SHIELD],
  mr: ['#56CFF0', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  // Un escudo partido por un tajo: sirve para penetración y letalidad.
  apen: ['#F0705A', 'M12 2l3 1.1L5.2 16.4A12 12 0 0 1 4 11V5zM17.6 4.1L20 5v6c0 5-3.5 9-8 11a16 16 0 0 1-4.6-3.3z'],
  mpen: ['#C26BF0', 'M14.6 2.4L4.3 18.4A10 10 0 0 1 14.6 2.4zM18.4 4.3A10 10 0 0 1 8 21.2z'],
  heal: ['#4CC97C', `${HEART}M10.8 9v2.8H8v2.4h2.8V17h2.4v-2.8H16v-2.4h-2.8V9z`],
  shield: ['#C9D8DE', `${SHIELD}M12 5L7 7v4c0 3.5 2 6 5 7.7 3-1.7 5-4.2 5-7.7V7z`],
  health: ['#3DB36B', HEART],
  as: ['#F2DA6B', 'M21 3l-1.5 5.5-9 9-4-4 9-9zM2 4h9L9 6H2zM2 9h5L5 11H2z'],
  haste: ['#EEF3F4', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM11 7h2v4.6l3 1.8-1 1.7-4-2.4z'],
  crit: ['#F0705A', 'M12 1l2.2 6.4L20 4l-3.4 5.8L23 12l-6.4 2.2L20 20l-5.8-3.4L12 23l-2.2-6.4L4 20l3.4-5.8L1 12l6.4-2.2L4 4l5.8 3.4z'],
  speed: ['#C9D8DE', 'M8 3h6v8l6 3.5V19H8zM1 6h5v2H1zM2 11h4v2H2zM3 16h3v2H3z'],
  mana: ['#5AA5F0', 'M12 2s7 8 7 13a7 7 0 0 1-14 0c0-5 7-13 7-13z'],
  tenacity: ['#B08DF0', 'M12 2l9 5v10l-9 5-9-5V7zm0 3.4L6 8.8v6.4l6 3.4 6-3.4V8.8z'],
  // Ideas, no estadísticas: abrir la pelea, entrar a la retaguardia, desgastar de lejos y un aviso.
  engage: ['#F2DA6B', 'M3 4l8 8-8 8V15l3-3-3-3zM12 4l9 8-9 8v-5l3-3-3-3z'],
  dive: ['#F0705A', 'M9 2h6v9h5l-8 9-8-9h5zM4 21h16v2H4z'],
  poke: ['#56CFF0', 'M11 1h2v4.1A7 7 0 0 1 18.9 11H23v2h-4.1A7 7 0 0 1 13 18.9V23h-2v-4.1A7 7 0 0 1 5.1 13H1v-2h4.1A7 7 0 0 1 11 5.1zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z'],
  alert: ['#E9B64F', 'M12 2l11 19H1zM11 9v6h2V9zM11 16.5v2h2v-2z'],
};

/** Decorativo: siempre va junto a la palabra que representa. */
export function StatIcon({ stat }: { stat: Stat }) {
  if (REAL?.[stat]) {
    return <img className="stat-icon" alt="" src={`https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/ux/fonts/texticons/lol/statsicon/${REAL[stat]}.png`} />;
  }
  const [color, path] = OWN[stat];
  return <svg className="stat-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill={color} fillRule="evenodd" d={path} /></svg>;
}
