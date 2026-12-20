import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Meta, RoleData } from '../shared/types';

const roles = () => ({ TOP: {}, JUNGLE: {}, MIDDLE: {}, BOTTOM: {}, UTILITY: {} });
const meta: Meta = {
  generated: '2026-12-20T12:00:00Z', patch: '16.24', ddragon: '16.24.1', off_role: -3, jungle: {}, games: 100,
  champions: {}, pick: roles(), games_in_role: roles(), ban: {},
};
const top: RoleData = { role: 'TOP', base: {}, lane: {}, vs: {}, syn: {} };

const fetchMock = vi.fn();
const respond = (body: unknown, ok = true) => ({ ok, json: async () => body });
let data: typeof import('./loadData');

beforeEach(async () => {
  vi.resetModules(); // la caché vive en el módulo
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  data = await import('./loadData');
});

afterEach(() => vi.unstubAllGlobals());

test('loadMeta throws NoDataError on 404', async () => {
  fetchMock.mockResolvedValue(respond(meta, false));
  await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
});

test('loadMeta throws NoDataError when games is 0', async () => {
  fetchMock.mockResolvedValue(respond({ ...meta, games: 0 }));
  await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
});

test('a network failure and invalid JSON count as no data', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => JSON.parse('<!doctype html>') });
  await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
});

test.each([null, [], 'x', { ...meta, champions: undefined }, { ...meta, pick: { TOP: {} } }])(
  'loadMeta rejects an unexpected shape: %j',
  async (body) => {
    fetchMock.mockResolvedValue(respond(body));
    await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
  },
);

test('loadRole rejects an unexpected shape', async () => {
  fetchMock.mockResolvedValue(respond({ ...top, vs: null }));
  await expect(data.loadRole('TOP')).rejects.toBeInstanceOf(data.NoDataError);
});

test('each file is requested once, under the base path', async () => {
  fetchMock.mockImplementation(async (url: string) => respond(url.includes('meta') ? meta : top));
  expect(await data.loadMeta()).toEqual(meta);
  await data.loadMeta();
  expect(await data.loadRole('TOP')).toEqual(top);
  await data.loadRole('TOP');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
    ['meta.json', 'role-TOP.json'].map((f) => `${import.meta.env.BASE_URL}data/${f}`),
  );
});

test('a failed load is not cached', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(respond(meta));
  await expect(data.loadMeta()).rejects.toBeInstanceOf(data.NoDataError);
  expect(await data.loadMeta()).toEqual(meta);
});
