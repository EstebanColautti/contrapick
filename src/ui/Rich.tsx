import { Fragment, type ReactNode } from 'react';
import { inList } from '../engine/explain';
import type { Part } from '../engine/kits';
import type { ChampId, Meta } from '../shared/types';
import { AbilityIcon } from './AbilityIcon';
import { ChampImage } from './ChampImage';
import { StatIcon, type Stat } from './StatIcon';

// Palabras que llevan delante el símbolo de su estadística.
const TERMS: [Stat, string][] = [
  ['mr', 'resistencia mágica'], ['armor', 'armadura'], ['apen', 'penetración de armadura|letalidad'], ['mpen', 'penetración mágica'],
  ['as', 'velocidad de ataque'], ['heal', 'curación|curaciones'], ['shield', 'escudos?'], ['ad', 'AD'], ['ap', 'AP'],
];
const TERM_LIST = [...TERMS].sort((a, b) => b[1].length - a[1].length).map(([, t]) => t).join('|');
// «y» pasa a «e» ante el sonido i: «e Irelia», pero «y Yone».
const BEFORE_I = /(?<!\p{L})y(?= I[^aeiou\s])/gu;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const byName = new WeakMap<Meta, { find: RegExp; ids: Map<string, ChampId> }>();
/** Busca nombres de campeones y estadísticas ("Heridas Graves" no es Graves); el patrón se arma una vez por carga de datos. */
function finder(meta: Meta) {
  let f = byName.get(meta);
  if (!f) {
    const ids = new Map(Object.entries(meta.champions).flatMap(([id, { name }]) => [[name, id], [inList(name), id]]));
    const names = [...ids.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
    f = { ids, find: new RegExp(`(?<![\\p{L}]|Heridas )(${names}|${TERM_LIST})(?![\\p{L}])`, 'gu') };
    byName.set(meta, f);
  }
  return f;
}
const statOf = (word: string): Stat => TERMS.find(([, t]) => new RegExp(`^(${t})$`, 'u').test(word))![0];

/** Texto con iconos: el del campeón reemplaza a su nombre; el de una estadística va delante, una vez por texto. */
export function Rich({ parts, meta, champ }: { parts: Part[]; meta: Meta; champ: ChampId }) {
  // Un ícono puede quedar separado de la coma o el paréntesis que lo toca: cada palabra con íconos va en un bloque sin cortes.
  const words: { nodes: ReactNode[]; hasIcon: boolean }[] = [{ nodes: [], hasIcon: false }];
  const icon = (node: ReactNode) => {
    words.at(-1)!.nodes.push(node);
    words.at(-1)!.hasIcon = true;
  };
  const write = (text: string) => text.split(/( +)/).forEach((t, i) => {
    if (i % 2 === 1) words.push({ nodes: [t], hasIcon: false }, { nodes: [], hasIcon: false });
    else if (t) words.at(-1)!.nodes.push(t);
  });
  const { find, ids } = finder(meta);
  const seen = new Set<Stat>();
  for (const part of parts) {
    if (typeof part !== 'string') {
      icon(<AbilityIcon key={words.at(-1)!.nodes.length} meta={meta} champ={part.champ ?? champ} ability={part.ability} />);
      continue;
    }
    part.replaceAll(' %', '\u00a0%').replace(BEFORE_I, 'e').split(find).forEach((text, i) => {
      const key = words.at(-1)!.nodes.length;
      const who = i % 2 === 1 ? ids.get(text) : undefined;
      if (who) {
        icon(<span key={key} className="name-icon"><ChampImage meta={meta} champ={who} label={meta.champions[who]!.name} /></span>);
        return;
      }
      const stat = i % 2 === 1 ? statOf(text) : undefined;
      if (stat && !seen.has(stat)) {
        seen.add(stat);
        icon(<StatIcon key={key} stat={stat} />);
      }
      write(text);
    });
  }
  return words.map(({ nodes, hasIcon }, i) =>
    (hasIcon ? <span key={i} className="keep">{nodes}</span> : <Fragment key={i}>{nodes}</Fragment>));
}
