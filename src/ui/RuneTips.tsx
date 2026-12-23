import { useState } from 'react';
import type { RuneAdvice } from '../engine/runes';
import { UI } from '../i18n/es';
import type { Meta } from '../shared/types';
import { ChampImage } from './ChampImage';
import { runeInfo, spellInfo } from './gameInfo';
import { InfoButton } from './InfoButton';
import { runeUrl, spellUrl } from './portrait';

function Icon({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={className}>{!failed && <img src={src} alt="" width={64} height={64} onError={() => setFailed(true)} />}</span>;
}

function RuneIcon({ meta, rune }: { meta: Meta; rune: string }) {
  const { name } = meta.runes![rune]!;
  const icon = <Icon className="rune-icon" src={runeUrl(meta, rune)} />;
  return (
    <InfoButton
      label={UI.info.item(name)} head={<>{icon}<div><strong>{name}</strong></div></>}
      load={() => runeInfo(meta, rune)} body={(text) => <p>{text}</p>}
    >
      {icon}
    </InfoButton>
  );
}

function SpellIcon({ meta, spell }: { meta: Meta; spell: string }) {
  const { name } = meta.spells![spell]!;
  const icon = <Icon className="item-icon" src={spellUrl(meta, spell)} />;
  return (
    <InfoButton
      label={UI.info.item(name)} head={<>{icon}<div><strong>{name}</strong></div></>}
      load={() => spellInfo(meta, spell)}
      body={({ text, cooldown }) => (
        <>
          <dl className="info-facts"><dt>{UI.info.cooldown}</dt><dd>{UI.info.seconds(cooldown!)}</dd></dl>
          <p>{text}</p>
        </>
      )}
    >
      {icon}
    </InfoButton>
  );
}

const percent = (rate: number, text: (n: number) => string): string => text(Math.round(rate * 100)).replace(' %', '\u00a0%');

/** Runas y hechizos para este draft y por qué: primero la runa clave, después lo que cambia. */
export function RuneTips({ advice, meta }: { advice: RuneAdvice | null; meta: Meta }) {
  if (!advice) return null;
  const { page, rate, tips, spells } = advice;
  const nameOf = (rune: string) => meta.runes![rune]!.name;
  const pairOf = (pair: string[]) => UI.runes.spells(pair.map((id) => meta.spells![id]!.name));
  return (
    <section className="item-tips rune-tips">
      <h4>{UI.runes.title}</h4>
      <ul className="rune-page">
        {page.map((rune) => <li key={rune}><RuneIcon meta={meta} rune={rune} /></li>)}
      </ul>
      <ul>
        {tips.map(({ rune, from, gain, who, side }, i) => (
          <li key={rune}>
            <RuneIcon meta={meta} rune={rune} />
            <div>
              <p className="reason-title">{nameOf(rune)}</p>
              {who.length > 0 && (
                <p className="item-who">
                  {side === 'allies' ? UI.runes.with : UI.items.against}{' '}
                  {who.map((c) => <ChampImage key={c} meta={meta} champ={c} label={meta.champions[c]!.name} />)}
                </p>
              )}
              <p className="why">{[who.length > 0 && UI.runes.asks[rune], UI.runes.does[rune]].filter(Boolean).join(' ').replaceAll(' %', '\u00a0%')}</p>
              {from && <p className="item-rate">{gain ? UI.runes.wins(gain, nameOf(from)) : UI.runes.instead(nameOf(from))}</p>}
              {i === 0 && <p className="item-rate">{percent(rate, UI.runes.rate)}</p>}
            </div>
          </li>
        ))}
        {spells && (
          <li className="spells">
            <div className="spell-pair">{spells.pair.map((id) => <SpellIcon key={id} meta={meta} spell={id} />)}</div>
            <div>
              <p className="reason-title">{pairOf(spells.pair)}</p>
              <p className="item-rate">
                {spells.from ? UI.runes.spellsWin(spells.gain!, pairOf(spells.from)) : percent(spells.rate, UI.runes.spellsRate)}
              </p>
            </div>
          </li>
        )}
      </ul>
    </section>
  );
}
