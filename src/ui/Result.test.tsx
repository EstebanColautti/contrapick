import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, expect, test } from 'vitest';
import { joinNames } from '../engine/explain';
import type { Candidate, Factor, Ranking } from '../engine/score';
import { NEUTRAL_TEXT, PLAN_TEXTS, UI } from '../i18n/es';
import { ROLES, type AbilityKey, type ChampInfo, type Draft, type Meta, type Role } from '../shared/types';
import { Explain } from './Explain';
import { matchRank } from './champions';
import { Result } from './Result';
import { Rich } from './Rich';
import { RuneTips } from './RuneTips';

afterEach(cleanup);

const abilities = Object.fromEntries([...'PQWER'].map((k) => [k, { name: `Habilidad ${k}`, img: `Img${k}.png` }])) as
  Record<AbilityKey, { name: string; img: string }>;
const perRole = <T,>(value: T) => Object.fromEntries(ROLES.map((r) => [r, value])) as Record<Role, T>;
const champions: Record<string, ChampInfo> = { 32: { id: 'Amumu', name: 'Amumu', abilities }, 50: { id: 'TestX', name: 'Equis' } };
for (let c = 1; c <= 9; c++) champions[c] = { id: `Test${c}`, name: `Campeón ${c}` };
const meta: Meta = {
  generated: '', patch: '16.24', ddragon: '16.24.1', off_role: -3, jungle: {}, games: 1, champions, pick: perRole({}), games_in_role: perRole({}), ban: {},
};
meta.jungle = {
  50: { clear: 60, ganks: 1.2, duels: 1, presence: 0.5, objectives: 3, invade: 9 },
  6: { clear: 55, ganks: 1.4, duels: 1.01, presence: 0.45, objectives: 2.5, invade: 10 },
};
const draft: Draft = {
  playerSide: 'blue', playerRole: 'JUNGLE', bans: { blue: [], red: [] },
  blue: { TOP: '1', JUNGLE: null, MIDDLE: '2', BOTTOM: '3', UTILITY: '4' },
  red: { TOP: '5', JUNGLE: '6', MIDDLE: '7', BOTTOM: '8', UTILITY: '9' },
};
const FACTORS: Factor[] = [
  { kind: 'base', raw: 2.1, points: 2.1 }, { kind: 'lane', raw: 2, points: 2, champ: '6' }, { kind: 'vs', raw: -2, points: -1, champ: '7' },
];
const cand = (champ: string, factors: Factor[] = FACTORS, lowSample = false): Candidate =>
  ({ champ, value: 0, se: 0, grade: 5, factors, lowSample });
function show(pick: Candidate, pickValue = 0, bestGrade = 5) {
  const best = { ...cand('32'), grade: bestGrade };
  const picked = { ...pick, value: pickValue };
  const ranking: Ranking = {
    eligible: [best, picked], all: new Map([['32', best], [pick.champ, picked]]), best, bestIsFallback: false,
  };
  render(<Result
    headingRef={createRef()} meta={{ ...meta }} draft={draft} ranking={ranking} champ={pick.champ} pool={null}
    onAgain={() => {}} onBack={() => {}}
  />);
}
const explained = (over = {}) => ({ winrate: null, plan: null, pros: [], cons: [], note: null, ...over });

/** El texto como se lee, con el nombre que lleva cada icono de campeón. */
function textOf(e: Element): string {
  const copy = e.cloneNode(true) as Element;
  copy.querySelectorAll('.name-icon img, .subject img').forEach((i) => i.replaceWith(i.getAttribute('alt')!));
  return copy.textContent!;
}

test('the pick shows winrate, reasons for and reasons against', () => {
  show(cand('50'));
  const verdict = document.querySelector<HTMLElement>('.side')!;
  expect(within(document.querySelector<HTMLElement>('.result-hero')!).getByText('Muy fuerte: 52,1 % de winrate en el rol')).toBeTruthy();
  const lines = [...verdict.querySelectorAll('.reasons > *')].map(textOf);
  expect(lines.slice(0, 2)).toEqual([UI.pros, 'Campeón 6Buen matchup+2,0']);
  const cons = lines.indexOf(UI.cons);
  expect(lines[cons + 1]).toBe('Campeón 7Rival difícil−1,0');
  expect(lines[cons + 2]).toMatch(/Pueden chocar/); // se completa con rasgos
});

test('any free champion can be compared with the pick, off role too, and the best comes back', () => {
  const [best, pick] = [{ ...cand('32'), value: 3 }, { ...cand('50'), value: 2 }];
  const off = { ...cand('10', [{ kind: 'base', raw: -3, points: -3 }]), value: -3, grade: 0 };
  champions[10] = { id: 'Test10', name: 'Rarito' };
  try {
    const all = new Map([best, pick, off].map((c) => [c.champ, c]));
    render(<Result
      headingRef={createRef()} meta={meta} draft={draft} pool={null} onAgain={() => {}} onBack={() => {}}
      ranking={{ eligible: [best, pick], all, best, bestIsFallback: false }} champ="50"
    />);
    const titles = () => [...document.querySelectorAll('.side h3')].map((h) => h.textContent);
    const input = screen.getByRole('searchbox', { name: UI.compare.search });
    expect(titles()).toEqual(['Tu pick Equis', 'El mejor Amumu']);
    fireEvent.change(input, { target: { value: 'equis' } });
    expect(screen.getByText(UI.compare.shown)).toBeTruthy(); // tu propio pick no se compara
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText(UI.compare.none)).toBeTruthy();
    fireEvent.blur(input);
    expect(screen.queryByText(UI.compare.none)).toBeNull();
    fireEvent.change(input, { target: { value: 'rar' } });
    expect(within(screen.getByRole('list', { name: UI.compare.results })).getByRole('button').textContent).toBe(`Rarito${UI.compare.offRole}`);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(titles()).toEqual(['Tu pick Equis', `${UI.compare.label(true)} Rarito`]);
    expect(document.activeElement).toBe(document.querySelectorAll('.side')[1]);
    expect(screen.getByText(/^Equis encajaba 5,0 puntos de winrate mejor/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: UI.compare.reset }));
    expect(titles()).toEqual(['Tu pick Equis', 'El mejor Amumu']);
    expect(document.activeElement).toBe(document.getElementById('why')); // el botón ya no existe
    fireEvent.change(input, { target: { value: 'amumu' } });
    fireEvent.keyDown(input, { key: 'Enter' }); // el mejor ya está a la vista: solo lleva el foco
    expect(titles()).toEqual(['Tu pick Equis', 'El mejor Amumu']);
    expect(document.activeElement).toBe(document.querySelectorAll('.side')[1]);
  } finally {
    delete champions[10];
  }
});

test('comparing with a second champion keeps nothing from the first', () => {
  const [best, pick] = [{ ...cand('32'), value: 3 }, { ...cand('50'), value: 2 }];
  const others = ['1', '2'].map((c) => cand(c));
  render(<Result
    headingRef={createRef()} meta={meta} draft={draft} pool={null} onAgain={() => {}} onBack={() => {}}
    ranking={{ eligible: [best, pick], all: new Map([best, pick, ...others].map((c) => [c.champ, c])), best, bestIsFallback: false }} champ="50"
  />);
  const compare = (name: string) => {
    const input = screen.getByRole('searchbox', { name: UI.compare.search });
    fireEvent.change(input, { target: { value: name } });
    fireEvent.keyDown(input, { key: 'Enter' });
    return document.querySelectorAll<HTMLElement>('.side header')[1]!;
  };
  fireEvent.error(compare('Campeón 1').querySelector('img')!);
  expect(compare('Campeón 1').querySelector('img')).toBeNull();
  expect(compare('Campeón 2').querySelector('img')).not.toBeNull();
});

test('the exact name goes first in the comparison search', () => {
  const names = { ...meta, champions: { 1: { id: 'Viktor', name: 'Viktor' }, 2: { id: 'Vi', name: 'Vi' }, 3: { id: 'Kaisa', name: "Kai'Sa" }, 4: { id: 'Elvi', name: 'Elvi' } } } as typeof meta;
  expect(['4', '1', '2'].sort((a, b) => matchRank(names, b, 'vi') - matchRank(names, a, 'vi'))).toEqual(['2', '1', '4']);
  expect(matchRank(names, '3', 'kaisa')).toBe(2);
});

test('says when nobody fits perfectly, and nothing when someone does', () => {
  show(cand('50'), -1, 4.4);
  expect(screen.getByText(UI.noPerfect('4,4'))).toBeTruthy();
  cleanup();
  show(cand('32'), 0, 4.4);
  expect(screen.getByText(UI.bestAvailable)).toBeTruthy();
  cleanup();
  show(cand('50'));
  expect(document.querySelector('.hero-score')!.textContent).not.toContain('perfecto');
});

test('the ranking explains that strength is apart from the grade', () => {
  show(cand('50'));
  expect(document.querySelector('.ranking')!.textContent).toContain(UI.strengthNote);
});

test('below 2.5 the reasons against go first, only for the pick', () => {
  show(cand('50'), -2.6);
  expect([...document.querySelectorAll('.side:first-child dt')].map((e) => e.textContent)).toEqual([UI.cons, UI.pros]);
  expect([...document.querySelectorAll('.ranking li:first-child dt')].map((e) => e.textContent)).toEqual([UI.pros, UI.cons]);
});

test('low sample has no winrate, and a neutral pick says so without empty groups', () => {
  show(cand('50', [], true));
  expect(document.querySelector('.side')!.textContent).not.toContain('winrate');
  cleanup();
  show(cand('50', []));
  expect(within(document.querySelector<HTMLElement>('.side')!).getByText(NEUTRAL_TEXT)).toBeTruthy();
  for (const dt of document.querySelectorAll('.side dt')) expect(dt.nextElementSibling!.tagName).toBe('DD');
});

test('the passive uses its own folder, and a failed image leaves the letter', () => {
  render(<Explain meta={meta} champ="32" explanation={explained({ plan: [{ ability: 'P' }] })} />);
  const icon = screen.getByRole('button', { name: 'P, Habilidad P' });
  const img = icon.querySelector('img')!;
  expect(img.src).toBe('https://ddragon.leagueoflegends.com/cdn/16.24.1/img/passive/ImgP.png');
  expect(icon.textContent).toBe('P');
  fireEvent.error(img);
  expect(icon.querySelector('img')).toBeNull();
  expect(icon.textContent).toBe('P');
});

test('old data without abilities shows the bare key', () => {
  render(<Explain meta={meta} champ="50" explanation={explained({ plan: ['Usa ', { ability: 'R' }, '.'] })} />);
  const icon = screen.getByRole('img', { name: 'R' });
  expect(icon.querySelector('img')).toBeNull();
  expect(document.querySelector('.plan')!.textContent).toBe('Usa R.');
});

test('an icon stays with the characters attached to it, and the text is unchanged', () => {
  const plan = ['Con (', { ability: 'Q' }, '), ', { ability: 'W' }, '/', { ability: 'E' }, ' y ', { ability: 'R' }, '. Fin'];
  render(<Explain meta={meta} champ="32" explanation={explained({ plan })} />);
  expect([...document.querySelectorAll('.keep')].map((e) => e.textContent)).toEqual(['(Q),', 'W/E', 'R.']);
  expect(document.querySelector('.plan')!.textContent).toBe('Con (Q), W/E y R. Fin');
});

test('a jungle pick is compared with the enemy jungler', () => {
  show(cand('50'));
  const rows = within(screen.getByRole('table', { name: UI.jungleDuel })).getAllByRole('row').slice(1);
  expect(rows.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent + (td.className && '*')))).toEqual([
    ['60*', '55'], ['1,2', '1,4*'], ['1,0', '1,0'], ['50\u00a0%*', '45\u00a0%'], ['3,0*', '2,5'], ['9,0', '10,0*'],
  ]);
});

test('without data for both junglers there is no comparison', () => {
  show(cand('32'));
  expect(screen.queryByRole('table')).toBeNull();
});

test('the pick shows its game plan with both teams and the three phases', () => {
  show(cand('50'));
  const plan = screen.getByRole('region', { name: UI.planTitle });
  expect(within(plan).getByText(UI.planAlly)).toBeTruthy();
  expect(within(plan).getByRole('list', { name: UI.planPhases }).children).toHaveLength(3);
});

test('the lane plan follows the measured lead shown in the reasons', () => {
  const top: Draft = { ...draft, playerRole: 'TOP', blue: { ...draft.blue, TOP: null, JUNGLE: '1' } };
  const behind = cand('50', [{ kind: 'lead', raw: -11, points: 0, champ: '5' }]);
  const ranking: Ranking = { eligible: [behind], all: new Map([['50', behind]]), best: behind, bestIsFallback: false };
  render(<Result
    headingRef={createRef()} meta={meta} draft={top} ranking={ranking} champ="50" pool={null} onAgain={() => {}} onBack={() => {}}
  />);
  const plan = textOf(screen.getByRole('region', { name: UI.planTitle }));
  expect(plan).toContain(PLAN_TEXTS.lane.farmBehind('Campeón 5')[0]);
  expect(plan).not.toContain(PLAN_TEXTS.lane.even('Campeón 5')[0]);
});

test('the whole draft stays on top with the pick in its slot', () => {
  show(cand('50'));
  const strip = screen.getByRole('navigation', { name: UI.lineupsTitle });
  const teams = within(strip).getAllByRole('list');
  expect(teams.map((t) => t.children.length)).toEqual([5, 5]);
  expect(strip.querySelectorAll('.is-mine')).toHaveLength(1);
});

test('a technical tie shows its note under the grade', () => {
  const best = { ...cand('32'), value: 2, se: 0.5 };
  const picked = { ...cand('50'), value: 1.8, se: 0.5 };
  const ranking: Ranking = { eligible: [best, picked], all: new Map([['32', best], ['50', picked]]), best, bestIsFallback: false };
  render(<Result
    headingRef={createRef()} meta={meta} draft={draft} ranking={ranking} champ="50" pool={null}
    onAgain={() => {}} onBack={() => {}}
  />);
  expect(within(document.querySelector<HTMLElement>('.hero-score')!).getByText(UI.tie('Amumu'))).toBeTruthy();
});

test('no tie note when the pick is clearly worse', () => {
  const best = { ...cand('32'), value: 5, se: 0.5 };
  const picked = { ...cand('50'), value: 0, se: 0.5 };
  const ranking: Ranking = { eligible: [best, picked], all: new Map([['32', best], ['50', picked]]), best, bestIsFallback: false };
  render(<Result
    headingRef={createRef()} meta={meta} draft={draft} ranking={ranking} champ="50" pool={null}
    onAgain={() => {}} onBack={() => {}}
  />);
  expect(document.querySelector('.tie')).toBeNull();
});

test('the pick shows the item it builds against this draft', () => {
  // Dos rivales que curan mucho; el resto es neutral.
  const kit = { games: 1e9, sustain: 1, shields: 0, build: {} };
  meta.items = { 3033: { name: 'Recordatorio mortal', cats: ['antiHeal', 'armorPen'] }, 3036: { name: 'Dominik', cats: ['armorPen'] } };
  meta.kit = Object.fromEntries([['5|TOP', kit], ['6|JUNGLE', kit], ['50|JUNGLE', { ...kit, games: 0, builds: { 3033: 0.3, 3036: 0.5 } }]]);
  try {
    champions[50]!.id = 'Garen';
    champions[5]!.id = 'Soraka';
    show(cand('50'));
    const tip = screen.getByText(UI.items.title).parentElement!;
    expect(within(tip).getByText('Recordatorio mortal')).toBeTruthy();
    expect(within(tip).getByText(UI.items.cats.antiHeal)).toBeTruthy();
    expect(within(tip).getByText(/cura a su equipo con/)).toBeTruthy();
    expect(tip.textContent).toMatch(/No se puede llevar junto con\s+Dominik\. Aquí rinde más este: se curan más/);
    expect(within(tip).getByText(/^Arma un cortacuras en el 30.% de sus partidas$/)).toBeTruthy();
    cleanup();
    show(cand('32'));
    expect(screen.queryByText(UI.items.title)).toBeNull();
  } finally {
    champions[50]!.id = 'TestX';
    champions[5]!.id = 'Test5';
    delete meta.items;
    delete meta.kit;
  }
});

test('the best is explained next to the pick, and not twice when it was the pick', () => {
  show(cand('50'), -2.6);
  const sides = [...document.querySelectorAll('.side')];
  expect(sides).toHaveLength(2);
  expect(sides[0]!.querySelector('h3')!.textContent).toContain(UI.yourPick);
  expect(sides[1]!.querySelector('h3')!.textContent).toContain(UI.bestPick);
  expect(sides[1]!.querySelector('.explain')!.textContent).not.toBe('');
});

test('champions show their icon instead of the name, stats get theirs once, and "Heridas Graves" is not Graves', () => {
  champions[104] = { id: 'Graves', name: 'Graves' };
  try {
    const fresh = { ...meta, champions: { ...champions } };
    const { container } = render(<p><Rich parts={['Heridas Graves contra Campeón 5: Campeón 5 compra armadura']} meta={fresh} champ="50" /></p>);
    expect(container.textContent).toBe('Heridas Graves contra :  compra armadura');
    expect([...container.querySelectorAll('.name-icon img')].map((i) => [i.getAttribute('alt'), i.getAttribute('title')])).toEqual([['Campeón 5', 'Campeón 5'], ['Campeón 5', 'Campeón 5']]);
    expect(container.querySelectorAll('.stat-icon')).toHaveLength(1);
  } finally {
    delete champions[104];
  }
});

test('a champion with "y" in the name keeps its icon inside a list', () => {
  champions[20] = { id: 'Nunu', name: 'Nunu y Willump' };
  try {
    const { container } = render(<p><Rich parts={[`Con ${joinNames(['Campeón 5', 'Nunu y Willump'])}, y ${joinNames(['Nunu y Willump'])}`]} meta={{ ...meta, champions: { ...champions } }} champ="50" /></p>);
    expect(container.textContent).toBe('Con  y , y ');
  } finally {
    delete champions[20];
  }
});

test('"y" becomes "e" before a champion that starts with that sound', () => {
  champions[39] = { id: 'Irelia', name: 'Irelia' };
  try {
    const { container } = render(<p><Rich parts={['Deja de cubrir a Campeón 5, y Irelia llega; ya y Yone, y Io']} meta={{ ...meta, champions: { ...champions } }} champ="50" /></p>);
    expect(container.textContent).toBe('Deja de cubrir a , e  llega; ya y Yone, y Io');
  } finally {
    delete champions[39];
  }
});

test('the rune page shows its icons, who asks for each change and what it replaces', () => {
  const runes = Object.fromEntries(['8010-0', '9111-1', '9105-2', '8299-3', '8017-3', '8444-9', '8451-8'].map((x) => {
    const [id, row] = x.split('-');
    return [id, { name: `Runa ${id}`, icon: 'x.png', row: `8000-${row}` }];
  }));
  const spells = { 4: { name: 'Destello', img: 'x.png' }, 12: { name: 'Teleportación', img: 'x.png' }, 14: { name: 'Ignición', img: 'x.png' } };
  render(<RuneTips meta={{ ...meta, runes, spells }} advice={{
    page: ['8010', '9111', '9105', '8017', '8444', '8451'], rate: 0.82,
    tips: [{ rune: '8010', who: [] }, { rune: '8017', from: '8299', who: ['5', '6'], side: 'enemies' }, { rune: '9111', from: '9105', gain: 1.4, who: [] }],
    spells: { pair: ['4', '14'], rate: 0.2, from: ['4', '12'], gain: 1.6 },
  }} />);
  expect(document.querySelectorAll('.rune-page li')).toHaveLength(6);
  const [key, cut, win, cast] = [...document.querySelectorAll<HTMLElement>('.rune-tips > ul:last-child > li')];
  expect(key!.textContent).toContain('Lleva esta runa clave en el 82\u00a0% de sus partidas');
  expect(key!.textContent).not.toContain(UI.items.against);
  expect(within(cut!).getByAltText('Campeón 5')).toBeTruthy();
  expect(cut!.textContent).toContain('En lugar de Runa 8299');
  expect(win!.textContent).toContain('Con ella gana 1,4 puntos más de winrate que con Runa 9105');
  expect(cast!.textContent).toContain('Destello e IgniciónCon ellos gana 1,6 puntos más de winrate que con Destello y Teleportación');
});
