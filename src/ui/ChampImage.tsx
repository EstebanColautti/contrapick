import { useState } from 'react';
import type { ChampId, Meta } from '../shared/types';
import { portraitUrl } from './portrait';

// `label` solo cuando el nombre no está escrito al lado; si la imagen falla, ocupa su lugar.
export function ChampImage({ meta, champ, label }: { meta: Meta; champ: ChampId; label?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return label ? <span>{label}</span> : null;
  return (
    <img
      src={portraitUrl(meta, champ)}
      alt={label ?? ''}
      title={label}
      width={120}
      height={120}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
