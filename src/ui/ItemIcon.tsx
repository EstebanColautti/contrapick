import { useState } from 'react';
import { UI } from '../i18n/es';
import type { Meta } from '../shared/types';
import { itemInfo, type ItemInfo } from './gameInfo';
import { InfoButton } from './InfoButton';
import { itemUrl } from './portrait';
import { StatIcon, type Stat } from './StatIcon';

function Icon({ meta, item }: { meta: Meta; item: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="item-icon">{!failed && <img src={itemUrl(meta, item)} alt="" width={64} height={64} onError={() => setFailed(true)} />}</span>;
}

// Del más específico al más general: "penetración de armadura" antes que "armadura".
const STATS: [RegExp, Stat][] = [
  [/letalidad|penetración de armadura/, 'apen'], [/penetración/, 'mpen'], [/armadura/, 'armor'], [/resistencia mágica/, 'mr'],
  [/regen.*vida|robo de vida|omnivampirismo|curaci/, 'heal'], [/vida/, 'health'], [/daño de ataque/, 'ad'], [/poder de habilidad/, 'ap'],
  [/velocidad de ataque/, 'as'], [/aceleración/, 'haste'], [/crítico/, 'crit'], [/velocidad de movimiento/, 'speed'], [/maná/, 'mana'], [/tenacidad/, 'tenacity'],
];

function Body({ meta, info }: { meta: Meta; info: ItemInfo }) {
  const { stats, effects, from, into, recipe, buy, sell } = info;
  return (
    <>
      <dl className="info-facts">
        <dt>{UI.info.buy}</dt><dd>{UI.info.gold(buy)}</dd>
        <dt>{UI.info.sell}</dt><dd>{UI.info.gold(sell)}</dd>
      </dl>
      <ul className="info-stats">
        {stats.map(({ amount, name }) => {
          const stat = STATS.find(([re]) => re.test(name))?.[1];
          return <li key={name}>{stat && <StatIcon stat={stat} />}<b>{amount}</b> {name}</li>;
        })}
      </ul>
      {effects.map(({ name, active, text }, i) => (
        <p key={i}>{name && <strong>{active ? UI.info.active(name) : name}</strong>}{text}</p>
      ))}
      {from.length > 0 && (
        <>
          <h5>{UI.info.from}</h5>
          <ul className="info-pieces">
            {from.map((p, i) => <li key={i}><Icon meta={meta} item={p.id} /><span>{p.name}</span><b>{p.gold}</b></li>)}
            {recipe > 0 && <li><span className="info-recipe">{UI.info.recipe}</span><b>{recipe}</b></li>}
          </ul>
        </>
      )}
      {into.length > 0 && (
        <>
          <h5>{UI.info.into}</h5>
          <ul className="info-pieces">{into.map((p) => <li key={p.id}><Icon meta={meta} item={p.id} /><span>{p.name}</span><b>{p.gold}</b></li>)}</ul>
        </>
      )}
    </>
  );
}

export function ItemIcon({ meta, item }: { meta: Meta; item: string }) {
  const { name } = meta.items![item]!;
  return (
    <InfoButton
      label={UI.info.item(name)}
      head={<><Icon meta={meta} item={item} /><div><strong>{name}</strong></div></>}
      load={() => itemInfo(meta, item)}
      body={(info) => <Body meta={meta} info={info} />}
    >
      <Icon meta={meta} item={item} />
    </InfoButton>
  );
}
