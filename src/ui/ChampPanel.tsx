import { attrsOf } from '../engine/score';
import { ROLE_NAMES, UI } from '../i18n/es';
import type { ChampAttrs, ChampId, Draft, Meta } from '../shared/types';
import { ChampArt } from './ChampImage';

const STRENGTHS = ['engage', 'peel', 'cc', 'frontline', 'waveclear', 'poke', 'dive', 'mobility', 'sustain', 'split'] as const;

/** Lo que se sabe del campeón señalado antes de fijarlo, sin adelantar la nota. */
export function ChampPanel({ meta, draft, champ, showRival }: { meta: Meta; draft: Draft; champ: ChampId | null; showRival: boolean }) {
  const enemy = showRival && draft[draft.playerSide === 'blue' ? 'red' : 'blue'][draft.playerRole];
  if (!champ) {
    return (
      <aside className="champ-panel is-empty" aria-label={UI.panel.label}>
        <p>{UI.panel.hint}</p>
        {enemy && <p className="panel-lane">{UI.panel.lane(ROLE_NAMES[draft.playerRole], meta.champions[enemy]!.name)}</p>}
      </aside>
    );
  }
  const a: ChampAttrs = attrsOf(champ, meta, draft.playerRole);
  const damage = a.ap >= 0.65 ? UI.panel.magic : a.ap <= 0.35 ? UI.panel.physical : UI.panel.mixed;
  const strong = STRENGTHS.filter((k) => a[k] >= 2).sort((x, y) => a[y] - a[x]).slice(0, 4);
  return (
    <aside className="champ-panel" aria-label={UI.panel.label}>
      <div className="panel-art">
        <ChampArt key={champ} meta={meta} champ={champ} kind="loading" className="panel-img" />
      </div>
      <h3 className="panel-name">{meta.champions[champ]!.name}</h3>
      <ul className="panel-tags">
        <li>{damage}</li>
        <li>{a.ranged ? UI.panel.ranged : UI.panel.melee}</li>
        <li>{UI.panel.scaling[a.scaling]}</li>
      </ul>
      {strong.length > 0 && (
        <>
          <h4>{UI.panel.strong}</h4>
          <ul className="panel-strong">{strong.map((k) => <li key={k}>{UI.panel.traits[k]}</li>)}</ul>
        </>
      )}
      {enemy && <p className="panel-lane">{UI.panel.lane(ROLE_NAMES[draft.playerRole], meta.champions[enemy]!.name)}</p>}
    </aside>
  );
}
