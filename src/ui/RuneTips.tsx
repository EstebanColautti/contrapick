import { useState } from 'react';
import type { RuneAdvice } from '../engine/runes';
import { UI } from '../i18n/es';
import type { Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { runeInfo } from './gameInfo';
import { InfoButton } from './InfoButton';
import { runeUrl } from './portrait';

function Icon({ meta, rune }: { meta: Meta; rune: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="rune-icon">{!failed && <img src={runeUrl(meta, rune)} alt="" width={64} height={64} onError={() => setFailed(true)} />}</span>;
}

function RuneIcon({ meta, rune }: { meta: Meta; rune: string }) {
  const { name } = meta.runes![rune]!;
  return (
    <InfoButton
      label={UI.info.item(name)}
      head={<><Icon meta={meta} rune={rune} /><div><strong>{name}</strong></div></>}
      load={() => runeInfo(meta, rune)}
      body={(text) => <p>{text}</p>}
    >
      <Icon meta={meta} rune={rune} />
    </InfoButton>
  );
}

/** La página para este draft y por qué: primero la runa clave, después lo que el draft pide. */
export function RuneTips({ advice, meta }: { advice: RuneAdvice | null; meta: Meta }) {
  if (!advice) return null;
  const { page, rate, tips } = advice;
  return (
    <section className="item-tips rune-tips">
      <h4>{UI.runes.title}</h4>
      <ul className="rune-page">
        {page.map((rune) => <li key={rune}><RuneIcon meta={meta} rune={rune} /></li>)}
      </ul>
      <ul>
        {tips.map(({ rune, from, who, side }, i) => (
          <li key={rune}>
            <RuneIcon meta={meta} rune={rune} />
            <div>
              <p className="reason-title">{meta.runes![rune]!.name}</p>
              {who.length > 0 && (
                <p className="item-who">
                  {side === 'allies' ? UI.runes.with : UI.items.against}{' '}
                  {who.map((c) => <ChampImage key={c} meta={meta} champ={c} label={meta.champions[c]!.name} />)}
                </p>
              )}
              <p className="why">{[who.length > 0 && UI.runes.asks[rune], UI.runes.does[rune]].filter(Boolean).join(' ').replaceAll(' %', '\u00a0%')}</p>
              {from && <p className="item-rate">{UI.runes.instead(meta.runes![from]!.name)}</p>}
              {i === 0 && <p className="item-rate">{UI.runes.rate(Math.round(rate * 100)).replace(' %', '\u00a0%')}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
