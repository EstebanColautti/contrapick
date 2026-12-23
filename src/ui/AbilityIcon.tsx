import { useState } from 'react';
import { UI } from '../i18n/es';
import type { AbilityKey, ChampId, Meta } from '../shared/types';
import { abilityInfo } from './gameInfo';
import { InfoButton } from './InfoButton';
import { abilityUrl } from './portrait';

function Icon({ meta, champ, ability }: { meta: Meta; champ: ChampId; ability: AbilityKey }) {
  const [failed, setFailed] = useState(false);
  const info = meta.champions[champ]?.abilities?.[ability];
  return (
    <span className="ability">
      {info && !failed && (
        <img src={abilityUrl(meta, ability, info.img)} alt="" width={64} height={64} onError={() => setFailed(true)} />
      )}
      <span className="ability-key">{ability}</span>
    </span>
  );
}

// Sin datos de habilidades o si la imagen falla, queda la tecla sola.
export function AbilityIcon(props: { meta: Meta; champ: ChampId; ability: AbilityKey }) {
  const { meta, champ, ability } = props;
  const info = meta.champions[champ]?.abilities?.[ability];
  if (!info) return <span role="img" aria-label={ability}><Icon {...props} /></span>;
  return (
    <InfoButton
      label={UI.ability(ability, info.name)}
      head={<><Icon {...props} /><div><strong>{info.name}</strong><span>{UI.info.ability(ability, meta.champions[champ]!.name)}</span></div></>}
      load={() => abilityInfo(meta, champ, ability)}
      body={({ text, cooldown, cost }) => (
        <>
          {(cooldown || cost) && (
            <dl className="info-facts">
              {cooldown && <><dt>{UI.info.cooldown}</dt><dd>{UI.info.seconds(cooldown)}</dd></>}
              {cost && <><dt>{UI.info.cost}</dt><dd>{cost}</dd></>}
            </dl>
          )}
          <p>{text}</p>
        </>
      )}
    >
      <Icon {...props} />
    </InfoButton>
  );
}
