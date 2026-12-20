import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { generateDraft } from '../engine/draft';
import { mulberry32 } from '../engine/rng';
import { scoreDraft, type Ranking } from '../engine/score';
import { LEGAL, ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type RoleData } from '../shared/types';

const SEED = 7;
const IDS = Array.from({ length: 80 }, (_, i) => String(i + 1));
const perRole = <T,>(value: T) => Object.fromEntries(ROLES.map((r) => [r, value])) as Record<Role, T>;
const perChamp = (value: number) => Object.fromEntries(IDS.map((c) => [c, value]));

const meta: Meta = {
  generated: '2026-12-20T12:00:00Z', patch: '16.24', ddragon: '16.24.1', games: 20_000,
  champions: Object.fromEntries(IDS.map((c) => [c, { id: `Id${c}`, name: `Campeón ${c}` }])),
  pick: perRole(perChamp(0.1)), games_in_role: perRole(perChamp(500)), ban: perChamp(0.1),
};
const roleData = (role: Role): RoleData => ({
  role, lane: {}, vs: {}, syn: {},
  base: Object.fromEntries(IDS.map((c, i) => [c, ((i * 7) % 80) / 20 - 2])),
});

let served: Meta | null;
let gate: Promise<void> | undefined;
const fetchMock = vi.fn(async (url: string) => {
  await gate;
  const role = ROLES.find((r) => url.endsWith(`role-${r}.json`));
  return { ok: served !== null, json: async () => (role ? roleData(role) : served) };
});

let App: typeof import('./App').App;
let sound: typeof import('./sound').sound;

beforeEach(async () => {
  vi.resetModules(); // la caché de datos vive en el módulo
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  served = meta;
  gate = undefined;
  ({ App } = await import('./App'));
  ({ sound } = await import('./sound'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string) => screen.getByRole('button', { name });
const click = async (name: string) => {
  fireEvent.click(button(name));
  await advance(0);
};
const heading = () => screen.getByRole('heading', { level: 1 });
const picking = () => screen.queryByRole('region', { name: UI.champSelect }) !== null;
const nameOf = (champ: ChampId) => meta.champions[champ]!.name;
const rows = () => [...screen.getByRole('list', { name: UI.ranking }).children] as HTMLElement[];
const shownBans = () => [...screen.getByRole('list', { name: UI.bans.blue }).querySelectorAll('img')].map((i) => i.alt);

function expected(rng: () => number, role?: Role): { draft: Draft; ranking: Ranking } {
  const draft = generateDraft(meta, rng, role);
  return { draft, ranking: scoreDraft(draft, meta, roleData(draft.playerRole))! };
}

async function lock(champ: ChampId) {
  fireEvent.click(within(screen.getByRole('list', { name: UI.champions })).getByRole('button', { name: nameOf(champ) }));
  await click(UI.lock);
}

async function expire(ms = 30_000) {
  await advance(ms);
  await advance(900);
}

test('full flow with seed: start, lock the top candidate, result shows 5,0', async () => {
  const { ranking } = expected(mulberry32(SEED));
  render(<App seed={SEED} />);
  await click(UI.start);
  await lock(ranking.best.champ);

  expect(picking()).toBe(true); // el fijado se alcanza a ver
  await advance(900);
  expect(picking()).toBe(false);

  expect(heading().textContent).toContain('5,0');
  expect(document.activeElement).toBe(heading());
  expect(rows()).toHaveLength(5);
  expect(rows()[0]!.textContent).toContain(nameOf(ranking.best.champ));
  expect(within(rows()[0]!).getByText(UI.yourPick)).toBeTruthy();
  expect(screen.getByText('Datos del 20 de diciembre de 2026, parche 16.24')).toBeTruthy();
});

test('a lower pick shows its grade and is marked in the list once expanded', async () => {
  const { ranking } = expected(mulberry32(SEED));
  const pick = ranking.eligible[9]!;
  render(<App seed={SEED} />);
  await click(UI.start);
  await lock(pick.champ);
  await advance(900);

  const grade = pick.grade.toFixed(1).replace('.', ',');
  expect(heading().textContent).toContain(grade);
  expect(within(screen.getByRole('list', { name: UI.ranking })).queryByText(UI.yourPick)).toBeNull();
  await click(UI.more);
  expect(rows()).toHaveLength(20);
  expect(document.activeElement).toBe(rows()[5]);
  expect(screen.queryByRole('button', { name: UI.more })).toBeNull();
  expect(within(rows()[9]!).getByText(UI.yourPick)).toBeTruthy();
  expect(rows()[9]!.textContent).toContain(grade);
});

test('dodge shows 0,0 and the top 5', async () => {
  const { ranking } = expected(mulberry32(SEED));
  render(<App seed={SEED} />);
  await click(UI.start);
  await expire();
  expect(heading().textContent).toContain('0,0');
  expect(screen.getByText(UI.timeUp)).toBeTruthy();
  expect(rows()).toHaveLength(5);
  ranking.eligible.slice(0, 5).forEach((c, i) => expect(rows()[i]!.textContent).toContain(nameOf(c.champ)));
});

test('without eligible champions after the draft, the ranking is the fallback alone', async () => {
  // El único con partidas suficientes tiene tanto ban que siempre queda fuera.
  served = { ...meta, games_in_role: perRole({ ...perChamp(10), 1: 500 }), ban: { ...perChamp(0), 1: 1e9 } };
  render(<App seed={SEED} />);
  await click(UI.start);
  await expire();
  expect(rows()).toHaveLength(1);
  expect(rows()[0]!.textContent).toContain('5,0');
  expect(screen.queryByRole('button', { name: UI.more })).toBeNull();
});

test('App shows "Aún no hay datos" when data is missing, and retrying works', async () => {
  served = null;
  render(<App seed={SEED} />);
  await click(UI.start);
  expect(heading().textContent).toBe('Aún no hay datos');
  expect(document.activeElement).toBe(heading());

  served = meta;
  await click(UI.retry);
  expect(picking()).toBe(true);
});

test('App shows "Aún no hay datos" when the role has no candidates', async () => {
  served = { ...meta, games_in_role: { ...meta.games_in_role, TOP: perChamp(10) } };
  render(<App seed={SEED} />);
  fireEvent.click(screen.getByRole('radio', { name: ROLE_NAMES.TOP }));
  await click(UI.start);
  expect(heading().textContent).toBe(UI.noData);

  await click(UI.backToSetup);
  expect(document.activeElement).toBe(heading());
  expect(screen.getByRole<HTMLInputElement>('radio', { name: ROLE_NAMES.TOP }).checked).toBe(true);
});

test('"Otro draft" keeps role and time, and gives a different reproducible draft', async () => {
  const unlock = vi.spyOn(sound, 'unlock');
  const rng = mulberry32(SEED);
  const first = expected(rng, 'JUNGLE').draft;
  const second = expected(rng, 'JUNGLE').draft;
  expect(second).not.toEqual(first);

  render(<App seed={SEED} />);
  fireEvent.click(screen.getByRole('radio', { name: ROLE_NAMES.JUNGLE }));
  fireEvent.click(screen.getByRole('radio', { name: UI.seconds(40) }));
  await click(UI.start);
  expect(shownBans()).toEqual(first.bans.blue.map(nameOf));
  expect(screen.getByRole('timer').textContent).toBe('40');
  await expire(40_000);

  unlock.mockClear();
  await click(UI.again);
  expect(unlock).toHaveBeenCalledTimes(1);
  expect(shownBans()).toEqual(second.bans.blue.map(nameOf));
  expect(screen.getByRole('timer').textContent).toBe('40');
  expect(screen.getByTestId('player-slot').textContent).toContain(ROLE_NAMES.JUNGLE);
});

test('two quick clicks start a single draft', async () => {
  const { draft } = expected(mulberry32(SEED));
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  render(<App seed={SEED} />);
  const start = button(UI.start);
  act(() => {
    start.click();
    start.click();
  });
  expect(screen.getByText(UI.loading)).toBeTruthy();
  open();
  await advance(0);
  expect(shownBans()).toEqual(draft.bans.blue.map(nameOf));
  expect(fetchMock).toHaveBeenCalledTimes(2); // meta y rol
});

test('a load that ends after leaving does not change the screen', async () => {
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  render(<App seed={SEED} />);
  await click(UI.start);
  await click(UI.backToSetup);
  open();
  await advance(0);
  expect(picking()).toBe(false);
  expect(button(UI.start)).toBeTruthy();
});

test('the seed comes from the URL, and an invalid one is ignored', async () => {
  window.history.replaceState(null, '', `/?seed=${SEED}`);
  const { unmount } = render(<App />);
  await click(UI.start);
  expect(shownBans()).toEqual(expected(mulberry32(SEED)).draft.bans.blue.map(nameOf));
  unmount();

  vi.spyOn(Date, 'now').mockReturnValue(99);
  for (const bad of ['', 'abc', '1.5', 'Infinity']) {
    window.history.replaceState(null, '', `/?seed=${bad}`);
    const view = render(<App />);
    await click(UI.start);
    expect(shownBans()).toEqual(expected(mulberry32(99)).draft.bans.blue.map(nameOf));
    view.unmount();
  }
});

test('an invalid date shows only the patch', async () => {
  served = { ...meta, generated: '' };
  render(<App seed={SEED} />);
  await click(UI.start);
  await expire();
  expect(screen.getByText('Parche 16.24')).toBeTruthy();
});

test('legal footer is always rendered', async () => {
  const legal = () => LEGAL.forEach((text) => expect(screen.getByText(text)).toBeTruthy());
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  served = null;
  render(<App seed={SEED} />);
  legal();
  await click(UI.start);
  expect(screen.getByText(UI.loading)).toBeTruthy();
  legal();
  open();
  await advance(0);
  expect(heading().textContent).toBe(UI.noData);
  legal();
  served = meta;
  await click(UI.retry);
  expect(picking()).toBe(true);
  legal();
  await expire();
  expect(rows()).toHaveLength(5);
  legal();
});

test('works under StrictMode and leaves no timer behind', async () => {
  const { unmount } = render(<StrictMode><App seed={SEED} /></StrictMode>);
  await click(UI.start);
  await advance(30_000);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
