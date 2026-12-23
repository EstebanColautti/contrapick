import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { generateDraft } from '../engine/draft';
import { mulberry32 } from '../engine/rng';
import { gradePick, scoreDraft, type Ranking } from '../engine/score';
import { LEGAL, ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type RoleData } from '../shared/types';

// Escala fija: la real se ajusta aparte en config.ts.
vi.mock('../engine/config', async (original) => ({
  ...await original<typeof import('../engine/config')>(), WEIGHTS: { lane: 1.25, vs: 0.5, syn: 0.5, base: 1, lead: 0 }, GRADE_SLOPE: 2, PERFECT_FIT: 1.5, CEILING_SLOPE: 1,
}));

const SEED = 7;
const IDS = Array.from({ length: 80 }, (_, i) => String(i + 1));
const perRole = <T,>(value: T) => Object.fromEntries(ROLES.map((r) => [r, value])) as Record<Role, T>;
const perChamp = (value: number) => Object.fromEntries(IDS.map((c) => [c, value]));

const meta: Meta = {
  generated: '2026-12-20T12:00:00Z', patch: '16.24', ddragon: '16.24.1', off_role: -3, jungle: {}, games: 20_000,
  champions: Object.fromEntries(IDS.map((c) => [c, { id: `Id${c}`, name: `Campeón ${c}` }])),
  pick: perRole(perChamp(0.1)), games_in_role: perRole(perChamp(500)), ban: perChamp(0.1),
};
const roleData = (role: Role): RoleData => ({
  role, base: {}, vs: {}, syn: {},
  // Encaje distinto por campeón, igual contra cualquier rival de línea.
  lane: Object.fromEntries(IDS.map((c, i) => [c, Object.fromEntries(IDS.map((e) => [e, ((i * 7) % 80) / 20 - 2]))])),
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
  localStorage.clear();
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

const advance = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.dynamicImportSettled(); // la pantalla de resultado se baja aparte
  await vi.advanceTimersByTimeAsync(0);
});
// Los de la página, no los de la barra superior.
const button = (name: string) => {
  const found = screen.getAllByRole('button', { name }).filter((b) => !b.closest('nav'));
  if (found.length !== 1) throw new Error(`${found.length} botones "${name}"`);
  return found[0]!;
};
const click = async (name: string) => {
  fireEvent.click(button(name));
  await advance(0);
};
const heading = () => screen.getByRole('heading', { level: 1 });
const picking = () => screen.queryByRole('main', { name: UI.champSelect }) !== null;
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

test('the data starts downloading while the player reads the home screen', async () => {
  render(<App seed={SEED} />);
  await advance(0);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([expect.stringMatching(/meta\.json$/)]);
});

test('full flow with seed: start, lock the top candidate, result shows 5,0', async () => {
  const { ranking } = expected(mulberry32(SEED));
  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await click(UI.start);
  await expire();
  expect(rows()).toHaveLength(1);
  expect(rows()[0]!.textContent).toContain('2,9'); // el mejor disponible, lejos de un encaje perfecto
  expect(screen.queryByRole('button', { name: UI.more })).toBeNull();
});

test('App shows "Aún no hay datos" when data is missing, and retrying works', async () => {
  served = null;
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await click(UI.start);
  expect(heading().textContent).toBe('Aún no hay datos');
  expect(document.activeElement).toBe(heading());

  served = meta;
  await click(UI.retry);
  expect(picking()).toBe(true);
});

test('App shows "Aún no hay datos" when the role has no candidates', async () => {
  served = { ...meta, games_in_role: { ...meta.games_in_role, TOP: perChamp(10) } };
  render(<App seed={SEED} intro={false} ownBan={false} />);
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

  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await click(UI.start);
  await click(UI.backToSetup);
  open();
  await advance(0);
  expect(picking()).toBe(false);
  expect(button(UI.start)).toBeTruthy();
});

test('the seed comes from the URL, and an invalid one is ignored', async () => {
  window.history.replaceState(null, '', `/?seed=${SEED}`);
  const { unmount } = render(<App intro={false} ownBan={false} />);
  await click(UI.start);
  expect(shownBans()).toEqual(expected(mulberry32(SEED)).draft.bans.blue.map(nameOf));
  unmount();

  vi.spyOn(Date, 'now').mockReturnValue(99);
  for (const bad of ['', 'abc', '1.5', 'Infinity']) {
    window.history.replaceState(null, '', `/?seed=${bad}`);
    const view = render(<App intro={false} ownBan={false} />);
    await click(UI.start);
    expect(shownBans()).toEqual(expected(mulberry32(99)).draft.bans.blue.map(nameOf));
    view.unmount();
  }
});

test('an invalid date shows only the patch', async () => {
  served = { ...meta, generated: '' };
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await click(UI.start);
  await expire();
  expect(screen.getByText('Parche 16.24')).toBeTruthy();
});

test('the legal notice is one click away on every screen, from the top bar', async () => {
  const legal = () => {
    if (!screen.queryByText(LEGAL[0])) fireEvent.click(screen.getByRole('button', { name: UI.legal }));
    LEGAL.forEach((text) => expect(screen.getByText(text)).toBeTruthy());
  };
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  served = null;
  render(<App seed={SEED} intro={false} ownBan={false} />);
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
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByText(LEGAL[0])).toBeNull();
  await expire();
  expect(rows()).toHaveLength(5);
  legal();
});

test('works under StrictMode and leaves no timer behind', async () => {
  const { unmount } = render(<StrictMode><App seed={SEED} intro={false} ownBan={false} /></StrictMode>);
  await click(UI.start);
  await advance(30_000);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

describe('pool', () => {
  const usePool = () => screen.getByRole<HTMLInputElement>('checkbox', { name: UI.usePool });
  const storedPool = () => JSON.parse(localStorage.getItem('contrapick.pool')!) as Record<Role, ChampId[]>;
  const comma = (n: number) => n.toFixed(1).replace('.', ',');
  const valueOf = (term: string) => screen.getByText(term).nextElementSibling!.textContent;

  // El draft de la semilla, con `pool` guardado para el rol del jugador.
  function seeded(pool: (r: Ranking) => ChampId[], on = true) {
    const { draft, ranking } = expected(mulberry32(SEED));
    localStorage.setItem('contrapick.pool', JSON.stringify({ ...perRole([]), [draft.playerRole]: pool(ranking) }));
    localStorage.setItem('contrapick.usePool', String(on));
    return { ranking, role: ROLE_NAMES[draft.playerRole], playerRole: draft.playerRole };
  }
  async function play(champ: ChampId) {
    await click(UI.start);
    await lock(champ);
    await advance(900);
  }

  test('result shows pool best and absolute best', async () => {
    const { ranking } = seeded((r) => [r.eligible[6]!.champ, r.eligible[3]!.champ]);
    const [best, reference, pick] = [ranking.best, ranking.eligible[3]!, ranking.eligible[6]!];
    render(<App seed={SEED} intro={false} ownBan={false} />);
    expect(usePool().checked).toBe(true);
    await play(pick.champ);

    const grade = comma(gradePick(ranking, pick.champ, [reference.champ]).grade);
    expect(grade).not.toBe(comma(pick.grade));
    expect(heading().textContent).toContain(grade);
    expect(valueOf(UI.poolBest)).toBe(nameOf(reference.champ));
    expect(valueOf(UI.absoluteBest)).toContain(nameOf(best.champ));
    expect(valueOf(UI.absoluteBest)).toContain(UI.poolDiff(comma(best.value - reference.value)));
    expect(screen.getByText(UI.poolGradeNote)).toBeTruthy();
    await click(UI.more);
    expect(rows()[6]!.textContent).toContain(comma(pick.grade)); // la lista sigue contra el mejor de todos
  });

  test('the best of the pool never shows a lower grade than a worse pick', async () => {
    const { ranking } = seeded((r) => [r.eligible[60]!.champ, r.eligible[59]!.champ]);
    const [reference, pick] = [ranking.eligible[59]!, ranking.eligible[60]!];
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await play(pick.champ);
    const shown = (label: string) => {
      const card = screen.getByRole('heading', { level: 3, name: new RegExp(`^${label}`) }).closest('article')!;
      return Number(card.querySelector('header strong')!.textContent!.replace(',', '.'));
    };
    expect(shown(UI.yourPick)).toBe(gradePick(ranking, pick.champ, [reference.champ]).grade);
    expect(shown(UI.bestInPool)).toBe(gradePick(ranking, reference.champ, [reference.champ]).grade);
    expect(shown(UI.bestInPool)).toBeGreaterThanOrEqual(shown(UI.yourPick));
  });

  test('when the pool holds the best overall, the result only says so', async () => {
    const { ranking } = seeded((r) => [r.best.champ]);
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await play(ranking.eligible[2]!.champ);
    expect(screen.getByText(UI.poolWasBest(nameOf(ranking.best.champ)))).toBeTruthy();
    expect(screen.queryByText(UI.absoluteBest)).toBeNull();
    expect(screen.queryByText(UI.poolGradeNote)).toBeNull();
  });

  test('pool on without usable champions says so and grades against the best overall', async () => {
    const { ranking, role } = seeded(() => ['desconocido']);
    const pick = ranking.eligible[2]!;
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await play(pick.champ);
    expect(heading().textContent).toContain(comma(pick.grade));
    expect(screen.getByText(UI.poolUnused(role))).toBeTruthy();
    expect(screen.queryByText(UI.poolBest)).toBeNull();
  });

  test('pool off behaves as before', async () => {
    const { ranking } = seeded((r) => [r.eligible[6]!.champ], false);
    const pick = ranking.eligible[8]!;
    render(<App seed={SEED} intro={false} ownBan={false} />);
    expect(usePool().checked).toBe(false);
    await play(pick.champ);
    expect(heading().textContent).toContain(comma(pick.grade));
    expect(screen.getByRole('main').textContent).not.toContain('pool');
  });

  test('the grade uses the pool from the start of the draft', async () => {
    const { ranking, role, playerRole } = seeded((r) => [r.eligible[6]!.champ]);
    const [added, kept] = [ranking.eligible[1]!.champ, ranking.eligible[6]!.champ];
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await click(UI.start);
    await click(UI.poolStar(nameOf(added), role));
    await click(UI.poolStar(nameOf(kept), role));
    expect(storedPool()[playerRole]).toEqual([added]);
    await lock(kept);
    await advance(900);
    expect(heading().textContent).toContain('5,0');
    expect(valueOf(UI.poolBest)).toBe(nameOf(kept));
  });

  test('a timeout still shows the best of the pool', async () => {
    const { ranking } = seeded((r) => [r.eligible[3]!.champ]);
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await click(UI.start);
    await expire();
    expect(heading().textContent).toContain('0,0');
    expect(valueOf(UI.poolBest)).toBe(nameOf(ranking.eligible[3]!.champ));
  });

  test('marking champions does not turn the pool on, and emptying it turns it off', async () => {
    localStorage.setItem('contrapick.usePool', 'true'); // quedó activo con el pool vacío
    render(<App seed={SEED} intro={false} ownBan={false} />);
    expect(usePool().disabled).toBe(true);
    expect(usePool().checked).toBe(false);
    expect(screen.getByText(UI.emptyPoolHint)).toBeTruthy();

    await click(UI.myPool);
    await click(nameOf('1'));
    await click(UI.poolBack);
    expect(usePool().disabled).toBe(false);
    expect(usePool().checked).toBe(false);
    expect(localStorage.getItem('contrapick.usePool')).toBe('false');
    fireEvent.click(usePool());
    expect(usePool().checked).toBe(true);
    expect(localStorage.getItem('contrapick.usePool')).toBe('true');

    await click(UI.myPool);
    await click(nameOf('1'));
    await click(UI.poolBack);
    expect(usePool().disabled).toBe(true);
    expect(localStorage.getItem('contrapick.usePool')).toBe('false');
  });

  test('the editor marks champions per role, with search, counts and focus', async () => {
    served = { ...meta, pick: { ...perRole(perChamp(0)), TOP: { 1: 0.1, 2: 0.1 }, MIDDLE: { 3: 0.1 } } };
    localStorage.setItem('contrapick.pool', JSON.stringify({ ...perRole([]), TOP: ['9', 'desconocido'] }));
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await click(UI.myPool);
    expect(heading().textContent).toBe(UI.myPool);
    expect(document.activeElement).toBe(heading());

    const list = () => [...screen.getByRole('list', { name: UI.champions }).querySelectorAll('button')].map((b) => b.textContent);
    const tab = (role: Role, n: number) => button(`${ROLE_NAMES[role]} ${n} ${UI.poolCount(n)}`);
    const search = (value: string) =>
      fireEvent.change(screen.getByRole('searchbox', { name: UI.search }), { target: { value } });
    expect(list()).toEqual(['Campeón 1', 'Campeón 2', 'Campeón 9']);
    expect(tab('TOP', 1).getAttribute('aria-pressed')).toBe('true');

    await click('Campeón 2');
    expect(button('Campeón 2').getAttribute('aria-pressed')).toBe('true');
    await click('Campeón 9');
    expect(list()).toContain('Campeón 9'); // desmarcarlo no lo quita de la vista
    expect(storedPool().TOP).toEqual(['desconocido', '2']);

    fireEvent.click(tab('MIDDLE', 0));
    expect(list()).toEqual(['Campeón 3']);
    fireEvent.click(screen.getByRole('checkbox', { name: UI.allRoles }));
    expect(list()).toHaveLength(80);
    expect(list().slice(0, 2)).toEqual(['Campeón 3', 'Campeón 1']);
    search('campeon 44');
    expect(list()).toEqual(['Campeón 44']);
    await click('Campeón 44');
    expect(tab('MIDDLE', 1)).toBeTruthy();
    expect(storedPool()).toMatchObject({ TOP: ['desconocido', '2'], MIDDLE: ['44'] });
    search('xyz');
    expect(screen.getByText(UI.noResults)).toBeTruthy();

    await click(UI.poolBack);
    expect(document.activeElement).toBe(heading());
    expect(button(UI.start)).toBeTruthy();
  });

  test('without data the editor offers a retry that returns to it', async () => {
    served = null;
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await click(UI.myPool);
    expect(heading().textContent).toBe(UI.noData);
    served = meta;
    await click(UI.retry);
    expect(heading().textContent).toBe(UI.myPool);
  });
});

test('the top bar opens each mode and goes home, asking before leaving a draft', async () => {
  render(<App seed={SEED} intro={false} ownBan={false} />);
  const nav = within(screen.getByRole('navigation', { name: UI.nav.label }));
  expect(nav.getByRole('button', { name: UI.nav.play }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(nav.getByRole('button', { name: UI.myPool }));
  await advance(0);
  expect(heading().textContent).toBe(UI.myPool);
  fireEvent.click(screen.getByRole('link', { name: UI.nav.home }));
  await advance(0);
  expect(heading().textContent).toBe(UI.tagline);

  await click(UI.start);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(screen.getByRole('link', { name: UI.nav.home }));
  expect(picking()).toBe(true);
  fireEvent.click(screen.getByRole('link', { name: UI.nav.home }));
  await advance(0);
  expect(picking()).toBe(false);
  expect(heading().textContent).toBe(UI.tagline);
  expect(confirm).toHaveBeenCalledTimes(2);
  confirm.mockRestore();
});

test('leaving right after locking does not bring the result back', async () => {
  const { ranking } = expected(mulberry32(SEED));
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await click(UI.start);
  await lock(ranking.best.champ);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(within(screen.getByRole('navigation', { name: UI.nav.label })).getByRole('button', { name: UI.myPool }));
  await advance(900);
  expect(heading().textContent).toBe(UI.myPool);
});

describe('browser Back', () => {
  // El historial de jsdom avanza con temporizadores reales.
  const back = () => act(() => new Promise<void>((resolve) => {
    window.addEventListener('popstate', () => resolve(), { once: true });
    window.history.back();
  }));

  test('from the result it goes to the start, keeping the address', async () => {
    window.history.replaceState(null, '', `/?seed=${SEED}`);
    render(<App intro={false} ownBan={false} />);
    await click(UI.start);
    await expire();
    await back();
    expect(heading().textContent).toBe(UI.tagline);
    expect(window.location.search).toBe(`?seed=${SEED}`);
  });

  test('during a draft it asks once, and canceling keeps the draft', async () => {
    render(<App seed={SEED} intro={false} ownBan={false} />);
    await click(UI.start);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await back();
    expect(picking()).toBe(true);
    await back();
    expect(heading().textContent).toBe(UI.tagline);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  test('leaving with the buttons of the page leaves no extra entries', async () => {
    render(<App seed={SEED} intro={false} ownBan={false} />);
    const entries = window.history.length;
    for (let i = 0; i < 3; i++) {
      await click(UI.myPool);
      expect(window.history.state).not.toBeNull();
      const returned = new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
      await click(UI.poolBack);
      await act(() => returned);
      expect(window.history.state).toBeNull();
    }
    expect(window.history.length).toBeLessThanOrEqual(entries + 1);
    expect(heading().textContent).toBe(UI.tagline);
  });
});

test('bans and picks are revealed one by one before the clock runs, and the reveal can be skipped', async () => {
  render(<App seed={SEED} ownBan={false} />);
  await click(UI.start);
  const timer = () => screen.getByRole('timer').textContent;
  expect(shownBans()).toEqual([]);
  expect(timer()).toBe('30');
  expect(button(UI.lock).hasAttribute('disabled')).toBe(true);
  // Cada paso agenda el siguiente al renderizar: se avanza de a uno. Los bans esperan en el centro.
  for (let i = 0; i < 10; i++) await advance(900);
  expect(shownBans()).toEqual([]);
  await advance(1600);
  expect(shownBans()).toHaveLength(5);
  for (let i = 0; i < 9; i++) await advance(150);
  expect(screen.queryByText(UI.skip)).toBeNull();
  await advance(2000);
  expect(timer()).toBe('28');

  cleanup();
  render(<App seed={SEED} ownBan={false} />);
  await click(UI.start);
  fireEvent.click(screen.getByRole('button', { name: new RegExp(UI.skip) }));
  await advance(0);
  expect(shownBans()).toHaveLength(5);
  await advance(1000);
  expect(timer()).toBe('29');
});

test('the lane rival stays hidden until the reveal ends', async () => {
  const { draft } = expected(mulberry32(SEED));
  const enemy = draft[draft.playerSide === 'blue' ? 'red' : 'blue'][draft.playerRole]!;
  const rival = UI.panel.lane(ROLE_NAMES[draft.playerRole], nameOf(enemy));
  render(<App seed={SEED} ownBan={false} />);
  await click(UI.start);
  expect(screen.queryByText(rival)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: new RegExp(UI.skip) }));
  await advance(0);
  expect(screen.getByText(rival)).toBeTruthy();
});

test('without storage the page still opens', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
  render(<App seed={SEED} intro={false} />);
  expect(button(UI.start)).toBeTruthy();
});

test('retrying a custom draft from a link keeps that draft', async () => {
  window.history.replaceState(null, '', `/?draft=b2.1${'.0'.repeat(18)}`);
  served = null;
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await advance(0);
  expect(heading().textContent).toBe(UI.noData);
  served = meta;
  await click(UI.retry);
  expect(heading().textContent).toBe(UI.custom.title);
  expect(screen.getByText(UI.custom.left(18))).toBeTruthy();
});

test('an invalid draft link says so until the first change', async () => {
  window.history.replaceState(null, '', '/?draft=b2.1.2.3');
  render(<App seed={SEED} intro={false} ownBan={false} />);
  await advance(0);
  expect(heading().textContent).toBe(UI.custom.title);
  expect(screen.getByRole('status').textContent).toBe(UI.custom.badLink);
  fireEvent.click(screen.getByRole('button', { name: 'Campeón 1' }));
  expect(screen.queryByRole('status')).toBeNull();
});

test('custom mode: typing a name and Enter fills each place and clears the search', async () => {
  render(<App seed={SEED} intro={false} ownBan={false} />);
  fireEvent.click(screen.getByRole('button', { name: UI.nav.custom }));
  await advance(0);
  const search = screen.getByRole<HTMLInputElement>('searchbox', { name: UI.search });
  for (const blank of ['', ' ', '.']) { // sin letras no elige
    fireEvent.change(search, { target: { value: blank } });
    fireEvent.keyDown(search, { key: 'Enter' });
  }
  expect(screen.getByText(UI.custom.left(19))).toBeTruthy();
  for (const n of [3, 4]) {
    fireEvent.change(search, { target: { value: `campeon ${n}` } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(search.value).toBe('');
  }
  expect(screen.getByRole('button', { name: `${UI.custom.ban(1)}: Campeón 3` })).toBeTruthy();
  expect(screen.getByRole('button', { name: `${UI.custom.ban(2)}: Campeón 4` })).toBeTruthy();
});

test('custom mode: the copied notice goes away when the draft changes', async () => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async () => {} } });
  render(<App seed={SEED} intro={false} ownBan={false} />);
  fireEvent.click(screen.getByRole('button', { name: UI.nav.custom }));
  await advance(0);
  await click(UI.custom.fill);
  await click(UI.custom.copy);
  expect(screen.getByText(UI.custom.copied)).toBeTruthy();
  await click(UI.custom.clear);
  expect(screen.getByText(UI.custom.left(19))).toBeTruthy();
});

test('custom mode: build by hand, fill the rest, play without a clock', async () => {
  render(<App seed={SEED} intro={false} ownBan={false} />);
  const nav = within(screen.getByRole('navigation', { name: UI.nav.label }));
  fireEvent.click(nav.getByRole('button', { name: UI.nav.custom }));
  await advance(0);
  expect(heading().textContent).toBe(UI.custom.title);
  expect(screen.getByText(UI.custom.left(19))).toBeTruthy();
  const play = screen.getByRole('button', { name: UI.custom.untimed }) as HTMLButtonElement;
  expect(play.disabled).toBe(true);
  fireEvent.click(screen.getAllByRole('button', { name: /^Ban 1:/ })[0]!);
  fireEvent.click(screen.getAllByRole('button', { name: 'Campeón 1' })[0]!);
  expect(screen.getByText(UI.custom.left(18))).toBeTruthy();
  expect(screen.getByRole('button', { name: `Campeón 1, ${UI.unavailable.banned}` })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: `${UI.custom.ban(1)}: Campeón 1` }));
  fireEvent.click(screen.getByRole('button', { name: UI.custom.remove('Campeón 1') }));
  expect(screen.getByText(UI.custom.left(19))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: UI.custom.fill }));
  expect(play.disabled).toBe(false);
  fireEvent.click(play);
  await advance(0);
  expect(screen.getByRole('timer').textContent).toBe(UI.noClock);
  expect(nav.getByRole('button', { name: UI.nav.custom }).getAttribute('aria-current')).toBe('page');
});

test('own ban: the player bans one champion, it lands in their team, then the pick starts; the clock bans nothing', async () => {
  render(<App seed={SEED} intro={false} />);
  await click(UI.start);
  expect(heading().textContent).toBe(UI.ownBan.title);
  const lock = screen.getByRole('button', { name: UI.ownBan.lock }) as HTMLButtonElement;
  expect(lock.disabled).toBe(true);
  fireEvent.click(screen.getAllByRole('button', { name: 'Campeón 3' })[0]!);
  fireEvent.click(screen.getByRole('button', { name: UI.ownBan.lockNamed('Campeón 3') }));
  await advance(0);
  expect(screen.getByRole('main', { name: UI.champSelect })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: `Campeón 3, ${UI.unavailable.banned}` })).toHaveLength(1);

  cleanup();
  render(<App seed={SEED} intro={false} />);
  await click(UI.start);
  await advance(30_000);
  expect(screen.getByRole('main', { name: UI.champSelect })).toBeTruthy();
});

test('own ban: Enter in the search selects and then bans, and the clock warns once at ten seconds', async () => {
  const { container } = render(<App seed={SEED} intro={false} />);
  await click(UI.start);
  const live = container.querySelector('main [aria-live]')!;
  await advance(19_000);
  expect(live.textContent).toBe('');
  await advance(2000);
  expect(live.textContent).toBe(UI.secondsLeft(10));

  const search = screen.getByRole('searchbox', { name: UI.search });
  const type = (value: string) => fireEvent.change(search, { target: { value } });
  const enter = () => fireEvent.keyDown(search, { key: 'Enter' });
  type('campeon 5');
  enter();
  type('campeon 6');
  enter();
  expect(button(UI.ownBan.lockNamed('Campeón 6'))).toBeTruthy();
  enter();
  expect(picking()).toBe(true);
  fireEvent.click(button(UI.allRoles));
  expect(button(`Campeón 6, ${UI.unavailable.banned}`)).toBeTruthy();
});

test('own ban can be turned off from the setup and the choice is kept', async () => {
  render(<App seed={SEED} intro={false} />);
  fireEvent.click(screen.getByRole('checkbox', { name: UI.ownBan.setting }));
  await click(UI.start);
  expect(screen.getByRole('main', { name: UI.champSelect })).toBeTruthy();
  expect(localStorage.getItem('contrapick.ownBan')).toBe('false');
});
