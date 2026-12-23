import { Fragment, useState } from 'react';
import type { BuildTip } from '../engine/build';
import type { Part } from '../engine/explain';
import { UI } from '../i18n/es';
import type { Source } from '../engine/threats';
import type { ChampId, Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { itemUrl } from './portrait';
import { AbilityIcon } from './AbilityIcon';
import { Rich } from './Rich';
import { CAT_STAT, StatIcon } from './StatIcon';

function ItemIcon({ meta, item }: { meta: Meta; item: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="item-icon">{!failed && <img src={itemUrl(meta, item)} alt="" width={64} height={64} onError={() => setFailed(true)} />}</span>;
}

/** El icono y el nombre; en un renglón corto se parte el nombre, no se separa del icono. */
function ItemName({ meta, item }: { meta: Meta; item: string }) {
  const [first, ...rest] = meta.items![item]!.name.split(' ');
  return <><span className="keep"><ItemIcon meta={meta} item={item} /> {first}</span>{rest.map((w) => ` ${w}`)}</>;
}

/** "se cura con Q y suele armar La Sanguinaria", con los iconos del campeón que lo hace. */
function SourceText({ meta, champ, sources }: { meta: Meta; champ: ChampId; sources: Source[] }) {
  return sources.map((s, i) => (
    <Fragment key={i}>
      {i > 0 && ' y '}
      {'item' in s
        ? <>{UI.items.builds} <ItemName meta={meta} item={s.item} /></>
        : <>{UI.items.source[s.effect][s.to]} <span className="keep">{s.keys.map((k) => <AbilityIcon key={k} meta={meta} champ={champ} ability={k} />)}</span></>}
    </Fragment>
  ));
}

/** Qué armar contra este draft, por qué y con qué habilidad se aplica. */
export function ItemTips({ tips, meta, champ }: { tips: BuildTip[]; meta: Meta; champ: ChampId }) {
  if (tips.length === 0) return null;
  return (
    <section className="item-tips">
      <h4>{UI.items.title}</h4>
      <ul>
        {tips.map(({ item, cats, rate, who, use, instead }, n) => {
          const how: Part[] = use?.how
            ? [' ', ...use!.keys.flatMap((k, i): Part[] => (i > 0 ? [' y ', { ability: k }] : [{ ability: k }])), UI.items.how[use!.how!](use!.keys.length)]
            : [];
          return (
            <li key={n}>
              {item ? <ItemIcon meta={meta} item={item} /> : <AbilityIcon meta={meta} champ={champ} ability={use!.keys[0]!} />}
              <div>
                <p className="reason-title">{item ? meta.items![item]!.name : UI.items.innate}</p>
                <ul className="item-cats">
                  {cats.map((c) => <li key={c}><StatIcon stat={CAT_STAT[c]} />{UI.items.cats[c]}</li>)}
                </ul>
                {who.some((w) => w.sources.length > 0) ? (
                  <ul className="item-sources">
                    {who.map((w) => (
                      <li key={w.champ}>
                        <ChampImage meta={meta} champ={w.champ} label={meta.champions[w.champ]!.name} />
                        <span><SourceText meta={meta} champ={w.champ} sources={w.sources} /></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="item-who">
                    {UI.items.against}{' '}
                    {who.map((w) => <ChampImage key={w.champ} meta={meta} champ={w.champ} label={meta.champions[w.champ]!.name} />)}
                  </p>
                )}
                <p className="why"><Rich parts={[(item && UI.items.byItem[item]) || UI.items.byCat[cats[0]!]!, ...how]} meta={meta} champ={champ} /></p>
                {instead && (
                  <p className="why">
                    {UI.items.onlyOne} <ItemName meta={meta} item={instead.item} />
                    {instead.ally
                      ? <>. <Rich parts={[UI.items.allyCuts(meta.champions[instead.ally]!.name)]} meta={meta} champ={champ} /></>
                      : UI.items.better[cats.includes('antiHeal') ? 'cut' : 'pen']}
                  </p>
                )}
                {item && <p className="item-rate">{UI.items.rate(Math.round(rate * 100), cats.includes('antiHeal')).replace(' %', '\u00a0%')}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
