import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UI } from '../i18n/es';
import type { ChampId, Draft, Meta } from '../shared/types';
import { ChampSelect } from './ChampSelect';
import { sound } from './sound';

const NAMES = [
  'Ahri', 'Akali', 'Kai\'Sa', 'Lux', 'Zed', 'Orianna', 'Yasuo', 'Syndra', 'Viktor', 'Azir', // 1..10 bans
  'Garen', 'Vi', 'Jinx', 'Thresh', 'Darius', 'Lee Sin', 'Annie', 'Ashe', 'Leona', // 11..19 picks
  'Vladimir', 'Cassiopeia', 'Ánivia', 'Ornn', 'Kog\'Maw', // 20..24 libres
];
const key = (name: string): ChampId => String(NAMES.indexOf(name) + 1);
const MID = ['Ahri', 'Annie', 'Vladimir', 'Cassiopeia', 'Ánivia', 'Kog\'Maw'];

const meta: Meta = {
  generated: '', patch: '16.24', ddragon: '16.24.1', off_role: -3, jungle: {}, games: 20_000,
  champions: Object.fromEntries(NAMES.map((name) => [key(name), { id: `Id${key(name)}`, name }])),
  pick: {
    TOP: { [key('Ornn')]: 0.1 }, JUNGLE: {}, BOTTOM: {}, UTILITY: {},
    MIDDLE: { ...Object.fromEntries(MID.map((n) => [key(n), 0.1])), [key('Ornn')]: 0 },
  },
  games_in_role: { TOP: {}, JUNGLE: {}, MIDDLE: {}, BOTTOM: {}, UTILITY: {} },
  ban: {},
};
const draft: Draft = {
  playerSide: 'blue', playerRole: 'MIDDLE',
  blue: { TOP: '11', JUNGLE: '12', MIDDLE: null, BOTTOM: '13', UTILITY: '14' },
  red: { TOP: '15', JUNGLE: '16', MIDDLE: '17', BOTTOM: '18', UTILITY: '19' },
  bans: { blue: ['1', '2', '3', '4', '5'], red: ['6', '7', '8', '9', '10'] },
};

let now = 0;

beforeEach(() => {
  now = 1000;
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  for (const name of ['unlock', 'tick', 'urgent', 'expire', 'lock'] as const) vi.spyOn(sound, name);
});

afterEach(() => {
  cleanup();
  sound.setMuted(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    for (let t = 0; t < ms; t += 250) {
      now += 250;
      vi.advanceTimersByTime(250);
    }
  });
}

function Screen({ onDone, initialPool }: { onDone: (champ: ChampId | null) => void; initialPool: ChampId[] }) {
  const [pool, setPool] = useState(initialPool);
  const toggle = (c: ChampId) => setPool((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  return <ChampSelect draft={draft} meta={meta} totalMs={30_000} pool={pool} onTogglePool={toggle} onDone={onDone} />;
}

function setup(strict = false, pool: ChampId[] = []) {
  const onDone = vi.fn<(champ: ChampId | null) => void>();
  const screenEl = <Screen onDone={onDone} initialPool={pool} />;
  const view = render(strict ? <StrictMode>{screenEl}</StrictMode> : screenEl);
  return { ...view, onDone };
}

const grid = () => screen.getByRole('list', { name: UI.champions });
const champ = (name: string) => within(grid()).getByRole<HTMLButtonElement>('button', { name });
const champNames = () => [...grid().querySelectorAll('.champ')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
const search = () => screen.getByRole<HTMLInputElement>('searchbox', { name: UI.search });
const lockButton = () => screen.getByRole<HTMLButtonElement>('button', { name: UI.lock });
const role = (name: string) => screen.getByRole('button', { name });
const slot = () => screen.getByTestId('player-slot');
const root = () => screen.getByRole('main', { name: UI.champSelect });
const enter = (el: Element, init = {}) => fireEvent.keyDown(el, { key: 'Enter', ...init });

test('banned champion is disabled', () => {
  const { onDone } = setup();
  fireEvent.click(role(UI.allRoles));
  expect(champ('Ahri, baneado').disabled).toBe(true);
  expect(champ('Garen, elegido').disabled).toBe(true);
  fireEvent.click(champ('Ahri, baneado'));
  expect(lockButton().disabled).toBe(true);
  expect(onDone).not.toHaveBeenCalled();
});

test('lock button disabled until a champion is selected', () => {
  const { onDone } = setup();
  expect(lockButton().disabled).toBe(true);
  fireEvent.click(champ('Vladimir'));
  expect(champ('Vladimir').getAttribute('aria-pressed')).toBe('true');
  expect(champ('Cassiopeia').getAttribute('aria-pressed')).toBe('false');
  expect(lockButton().disabled).toBe(false);
  fireEvent.click(lockButton());
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
  expect(sound.unlock).toHaveBeenCalledTimes(1);
  expect(sound.lock).toHaveBeenCalledTimes(1);
});

test('Enter locks the champion shown in the slot', () => {
  const { onDone } = setup();
  expect(document.activeElement).toBe(root());
  fireEvent.mouseDown(champ('Vladimir'));
  fireEvent.click(champ('Vladimir'));
  fireEvent.mouseOver(champ('Cassiopeia'));
  expect(slot().textContent).toContain('Vladimir');
  expect(slot().textContent).not.toContain('Cassiopeia');
  enter(document.activeElement!);
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
});

test('clicking a champion with the mouse moves focus off the previous button', () => {
  setup();
  champ('Cassiopeia').focus();
  fireEvent.mouseDown(champ('Vladimir'));
  expect(document.activeElement).toBe(root());
});

test('Enter does nothing without a selection, on repeat or while composing', () => {
  const { onDone } = setup();
  enter(root());
  fireEvent.change(search(), { target: { value: 'vla' } });
  enter(search(), { isComposing: true });
  enter(search(), { repeat: true });
  expect(lockButton().disabled).toBe(true);
  fireEvent.click(champ('Vladimir'));
  enter(root(), { repeat: true });
  expect(onDone).not.toHaveBeenCalled();
});

test('Enter in search with no selection selects the first match, second Enter locks it', () => {
  const { onDone } = setup();
  fireEvent.change(search(), { target: { value: 'a' } });
  // Ahri (baneado) y Annie (elegido) van antes, pero no están disponibles.
  enter(search());
  expect(slot().textContent).toContain('Ánivia');
  expect(onDone).not.toHaveBeenCalled();
  enter(search());
  expect(onDone.mock.calls).toEqual([[key('Ánivia')]]);
});

test('Enter in search changes a selection that the search left out, instead of locking it', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  fireEvent.change(search(), { target: { value: 'xyz' } });
  enter(search());
  fireEvent.change(search(), { target: { value: 'cassio' } });
  enter(search());
  expect(onDone).not.toHaveBeenCalled();
  expect(slot().textContent).toContain('Cassiopeia');
  enter(search());
  expect(onDone.mock.calls).toEqual([[key('Cassiopeia')]]);
});

test('Enter in an empty search locks the selection even under another role filter', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  fireEvent.click(role('Top'));
  enter(search());
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
});

test('Enter on the champion already selected locks it once', () => {
  const { onDone } = setup();
  enter(champ('Vladimir'));
  expect(onDone).not.toHaveBeenCalled();
  fireEvent.click(champ('Vladimir')); // el clic nativo que sigue al Enter
  enter(champ('Vladimir'), { repeat: true });
  expect(onDone).not.toHaveBeenCalled();
  expect(enter(champ('Vladimir'))).toBe(false); // sin clic nativo
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
});

test('Enter on a focused button does not lock twice', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  lockButton().focus();
  enter(lockButton());
  expect(onDone).not.toHaveBeenCalled();
  fireEvent.click(lockButton()); // el clic nativo que sigue al Enter
  fireEvent.click(lockButton());
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(sound.lock).toHaveBeenCalledTimes(1);
});

test('search ignores accents', () => {
  setup();
  fireEvent.click(role(UI.allRoles));
  fireEvent.change(search(), { target: { value: 'kaisa' } });
  expect(champNames()).toEqual(['Kai\'Sa, baneado']);
  fireEvent.change(search(), { target: { value: 'ANÍ' } });
  expect(champNames()).toEqual(['Ánivia']);
});

test('filters by the player role by default, sorted by name', () => {
  setup();
  expect(role('Mid').getAttribute('aria-pressed')).toBe('true');
  expect(champNames()).toEqual(['Ahri, baneado', 'Ánivia', 'Annie, elegido', 'Cassiopeia', 'Kog\'Maw', 'Vladimir']);
  fireEvent.click(role('Top'));
  expect(champNames()).toEqual(['Ornn']);
  fireEvent.click(role(UI.allRoles));
  expect(champNames()).toHaveLength(NAMES.length);
});

test('hide unavailable removes banned and picked champions', () => {
  setup();
  fireEvent.click(screen.getByRole('checkbox', { name: UI.hideUnavailable }));
  expect(champNames()).toEqual(['Ánivia', 'Cassiopeia', 'Kog\'Maw', 'Vladimir']);
});

test('an empty result says what to do', () => {
  setup();
  fireEvent.change(search(), { target: { value: 'xyz' } });
  expect(screen.getByText(UI.noResults)).toBeTruthy();
});

test('hover and keyboard focus preview a champion only without a selection', () => {
  setup();
  expect(slot().textContent).toContain(UI.yourPick);
  fireEvent.mouseOver(champ('Cassiopeia'));
  expect(slot().textContent).toContain('Cassiopeia');
  fireEvent.mouseOut(champ('Cassiopeia'));
  expect(slot().textContent).not.toContain('Cassiopeia');
  act(() => champ('Vladimir').focus());
  expect(slot().textContent).toContain('Vladimir');
  act(() => champ('Vladimir').blur());
  expect(slot().textContent).not.toContain('Vladimir');
  expect(lockButton().disabled).toBe(true);
});

test('filtering clears the preview of a champion that may no longer be there', () => {
  setup();
  fireEvent.mouseOver(champ('Cassiopeia'));
  fireEvent.change(search(), { target: { value: 'vla' } });
  expect(slot().textContent).not.toContain('Cassiopeia');
});

test('expiry calls onDone(null) once', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  advance(32_000);
  fireEvent.click(lockButton());
  enter(root());
  expect(onDone.mock.calls).toEqual([[null]]);
  expect(sound.expire).toHaveBeenCalledTimes(1);
  expect(sound.lock).not.toHaveBeenCalled();
});

test('lock right at expiry produces a single onDone', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  advance(29_750);
  now += 250;
  fireEvent.click(lockButton());
  act(() => { vi.advanceTimersByTime(1000); });
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
  expect(sound.expire).not.toHaveBeenCalled();
});

test('input is ignored after locking', () => {
  setup();
  fireEvent.click(champ('Vladimir'));
  fireEvent.click(lockButton());
  fireEvent.click(champ('Cassiopeia'));
  expect(slot().textContent).toContain('Vladimir');
  expect(lockButton().disabled).toBe(true);
});

test('ticks in the last ten seconds, also under StrictMode', () => {
  const { onDone } = setup(true);
  advance(19_000);
  expect(sound.tick).not.toHaveBeenCalled();
  advance(11_000);
  expect(sound.tick).toHaveBeenCalledTimes(7); // 10..4
  expect(sound.urgent).toHaveBeenCalledTimes(3); // 3, 2, 1
  expect(sound.expire).toHaveBeenCalledTimes(1);
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('announces only ten seconds and the end', () => {
  const { container } = setup();
  const live = container.querySelectorAll('[aria-live]');
  expect(live).toHaveLength(1);
  advance(19_000);
  expect(live[0]!.textContent).toBe('');
  advance(1000);
  expect(screen.getByRole('timer').textContent).toBe('10');
  expect(live[0]!.textContent).toBe(UI.secondsLeft(10));
  advance(5000);
  expect(live[0]!.textContent).toBe(UI.secondsLeft(10));
  advance(5000);
  expect(live[0]!.textContent).toBe(UI.timeUp);
});

test('mute button toggles the sound', () => {
  setup();
  const mute = screen.getByRole('button', { name: UI.mute });
  expect(mute.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(mute);
  expect(mute.getAttribute('aria-pressed')).toBe('true');
  expect(sound.muted).toBe(true);
});

test('the screen has a heading', () => {
  setup();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(UI.champSelect);
});

test('shows both teams and their bans', () => {
  setup();
  const red = screen.getByRole('list', { name: UI.teams.red });
  expect(within(red).getAllByRole('listitem').map((li) => li.textContent)).toEqual(
    ['TopDarius', 'JunglaLee Sin', 'MidAnnie', 'ADCAshe', 'SoporteLeona']);
  const bans = screen.getByRole('list', { name: UI.bans.blue });
  expect(within(bans).getAllByRole('img').map((i) => i.getAttribute('alt'))).toEqual(
    ['Ahri', 'Akali', 'Kai\'Sa', 'Lux', 'Zed']);
});

test('the name stays readable when a portrait fails to load', () => {
  setup();
  const bans = screen.getByRole('list', { name: UI.bans.blue });
  fireEvent.error(within(bans).getByRole('img', { name: 'Ahri' }));
  expect(within(bans).getByText('Ahri')).toBeTruthy();
  fireEvent.error(champ('Vladimir').querySelector('img')!);
  expect(champ('Vladimir').querySelector('img')).toBeNull();
  // Un fallo no se arrastra al campeón siguiente del mismo slot.
  fireEvent.click(champ('Vladimir'));
  fireEvent.error(slot().querySelector('img')!);
  fireEvent.click(champ('Cassiopeia'));
  expect(slot().querySelector('img')).not.toBeNull();
});

const star = (name: string) => within(grid()).getByRole<HTMLButtonElement>('button', { name: UI.poolStar(name, 'Mid') });
const pressed = (el: Element) => el.getAttribute('aria-pressed');

test('star toggles the pool without selecting the champion', () => {
  setup();
  expect(pressed(star('Vladimir'))).toBe('false');
  expect(star('Vladimir').closest('.champ')).toBeNull();
  fireEvent.click(star('Vladimir'));
  expect(pressed(star('Vladimir'))).toBe('true');
  expect(pressed(star('Cassiopeia'))).toBe('false');
  expect(pressed(champ('Vladimir'))).toBe('false');
  expect(lockButton().disabled).toBe(true);
  fireEvent.click(star('Vladimir'));
  expect(pressed(star('Vladimir'))).toBe('false');
});

test('star works on banned champions and marks for the player role under any filter', () => {
  setup();
  fireEvent.click(star('Ahri'));
  expect(pressed(star('Ahri'))).toBe('true');
  fireEvent.click(role('Top'));
  fireEvent.click(star('Ornn'));
  fireEvent.click(role(UI.myPool));
  expect(champNames()).toEqual(['Ahri, baneado', 'Ornn']);
});

test('after clicking a star with the mouse, Enter locks the selection', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  act(() => search().focus());
  fireEvent.mouseDown(star('Cassiopeia'));
  fireEvent.click(star('Cassiopeia'));
  expect(document.activeElement).toBe(root());
  enter(document.activeElement!);
  expect(onDone.mock.calls).toEqual([[key('Vladimir')]]);
  expect(pressed(star('Cassiopeia'))).toBe('true');
});

test('Enter on a star does not lock', () => {
  const { onDone } = setup();
  fireEvent.click(champ('Vladimir'));
  act(() => star('Cassiopeia').focus());
  enter(star('Cassiopeia'));
  expect(onDone).not.toHaveBeenCalled();
});

test('pool filter shows only starred champions', () => {
  setup(false, [key('Vladimir'), key('Ornn'), 'desconocido']);
  fireEvent.click(role(UI.myPool));
  expect(pressed(role(UI.myPool))).toBe('true');
  expect(pressed(role('Mid'))).toBe('false');
  expect(champNames()).toEqual(['Ornn', 'Vladimir']);
  fireEvent.change(search(), { target: { value: 'xyz' } });
  expect(screen.getByText(UI.noResults)).toBeTruthy();
});

test('an empty pool says how to add champions', () => {
  setup(false, ['desconocido']);
  fireEvent.click(role(UI.myPool));
  expect(screen.getByText(UI.poolEmpty('Mid'))).toBeTruthy();
});

test('removing a star under the pool filter keeps the keyboard working', () => {
  const { onDone } = setup(false, [key('Vladimir'), key('Cassiopeia')]);
  fireEvent.click(champ('Cassiopeia'));
  fireEvent.click(role(UI.myPool));
  act(() => star('Vladimir').focus());
  fireEvent.click(star('Vladimir'));
  expect(champNames()).toEqual(['Cassiopeia']);
  expect(document.activeElement).toBe(root());
  enter(document.activeElement!);
  expect(onDone.mock.calls).toEqual([[key('Cassiopeia')]]);
});

test('removing a star under the pool filter clears its preview', () => {
  setup(false, [key('Vladimir')]);
  fireEvent.click(role(UI.myPool));
  fireEvent.mouseOver(champ('Vladimir'));
  fireEvent.click(star('Vladimir'));
  expect(slot().textContent).not.toContain('Vladimir');
});
