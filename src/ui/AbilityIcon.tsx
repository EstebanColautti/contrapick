import { useState } from 'react';
import { UI } from '../i18n/es';
import type { AbilityKey, ChampId, Meta } from '../shared/types';
import { abilityUrl } from './portrait';

// Sin datos de habilidades o si la imagen falla, queda la tecla sola.
export function AbilityIcon({ meta, champ, ability }: { meta: Meta; champ: ChampId; ability: AbilityKey }) {
  const [failed, setFailed] = useState(false);
  const info = meta.champions[champ]?.abilities?.[ability];
  const label = info ? UI.ability(ability, info.name) : ability;
  return (
    <span className="ability" role="img" aria-label={label} title={label}>
      {info && !failed && (
        <img src={abilityUrl(meta, ability, info.img)} alt="" width={64} height={64} onError={() => setFailed(true)} />
      )}
      <span className="ability-key">{ability}</span>
    </span>
  );
}
