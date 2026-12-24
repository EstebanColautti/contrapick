import { attrsOf } from '../engine/score';
import { ROLE_NAMES, UI } from '../i18n/es';
import type { ChampAttrs, ChampId, Draft, Meta } from '../shared/types';
import { ChampArt } from './ChampImage';

const STRENGTHS = ['engage', 'peel', 'cc', 'frontline', 'waveclear', 'poke', 'dive', 'mobility', 'healing', 'split'] as const;

/** Lo que se sabe del campeón señalado antes de fijarlo, sin adelantar la nota. */
export function ChampPanel({ meta, draft, champ, showRival }: { meta: Meta; draft: Draft; champ: ChampId | null; showRival: boolean }) {
  const enemy = showRival && draft[draft.playerSide === 'blue' ? 'red' : 'blue'][draft.playerRole];
  const lane = enemy && UI.panel.lane(ROLE_NAMES[draft.playerRole], meta.champions[enemy]!.name);
  if (!champ) {
    return (
      <aside className={enemy ? 'champ-panel' : 'champ-panel is-empty'} aria-label={UI.panel.label}>
        {enemy && <><h3 className="panel-rival">{lane}</h3><Profile meta={meta} draft={draft} champ={enemy} /></>}
        <p className="panel-hint">{UI.panel.hint}</p>
      </aside>
    );
  }
  return (
    <aside className="champ-panel" aria-label={UI.panel.label}>
      <Profile meta={meta} draft={draft} champ={champ} named />
      {lane && <p className="panel-lane">{lane}</p>}
    </aside>
  );
}

function Profile({ meta, draft, champ, named = false }: { meta: Meta; draft: Draft; champ: ChampId; named?: boolean }) {
  const a: ChampAttrs = attrsOf(champ, meta, draft.playerRole);
  const damage = a.ap >= 0.65 ? UI.panel.magic : a.ap <= 0.35 ? UI.panel.physical : UI.panel.mixed;
  const strong = STRENGTHS.filter((k) => (a[k] ?? 0) >= 2).sort((x, y) => a[y]! - a[x]!).slice(0, 4);
  return (
    <>
      <div className="panel-art">
        <ChampArt key={champ} meta={meta} champ={champ} className="panel-img" />
      </div>
      {named && <h3 className="panel-name">{meta.champions[champ]!.name}</h3>}
      <ul className="panel-tags">
        <li>{damage}</li>
        <li>{a.ranged ? UI.panel.ranged : UI.panel.melee}</li>
        <li>{UI.panel.scaling[a.peak ?? a.scaling]}</li>
      </ul>
      {strong.length > 0 && (
        <>
          <h4>{UI.panel.strong}</h4>
          <ul className="panel-strong">{strong.map((k) => <li key={k}>{UI.panel.traits[k]}</li>)}</ul>
        </>
      )}
    </>
  );
}
