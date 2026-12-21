import { describe, expect, test } from 'vitest';
import { fetchChampions, getJson } from './ddragon';

const spell = (name: string, full: string) => ({ name, image: { full, group: 'spell' } });
const amumu = {
  id: 'Amumu', key: '32', name: 'Amumu', tags: ['Tank', 'Support'],
  stats: { attackrange: 125, movespeed: 335 },
  passive: { name: 'Toque Maldito', image: { full: 'Amumu_Passive.png' } },
  spells: [
    spell('Lanzamiento de Vendas', 'BandageToss.png'), spell('Desesperanza', 'AuraofDespair.png'),
    spell('Berrinche', 'Tantrum.png'), spell('Maldición de la Momia Triste', 'CurseoftheSadMummy.png'),
  ],
};

test('fetchChampions reads champions with their abilities', async () => {
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    urls.push(url);
    return Response.json(url.endsWith('versions.json') ? ['16.24.1', '16.23.1'] : { data: { Amumu: amumu } });
  }) as typeof fetch;

  expect(await fetchChampions(fetchFn)).toEqual({
    version: '16.24.1',
    champions: {
      32: {
        id: 'Amumu',
        name: 'Amumu',
        range: 125,
        abilities: {
          P: { name: 'Toque Maldito', img: 'Amumu_Passive.png' },
          Q: { name: 'Lanzamiento de Vendas', img: 'BandageToss.png' },
          W: { name: 'Desesperanza', img: 'AuraofDespair.png' },
          E: { name: 'Berrinche', img: 'Tantrum.png' },
          R: { name: 'Maldición de la Momia Triste', img: 'CurseoftheSadMummy.png' },
        },
      },
    },
    tags: { 32: ['Tank', 'Support'] },
  });
  expect(urls[1]).toBe('https://ddragon.leagueoflegends.com/cdn/16.24.1/data/es_MX/championFull.json');
});

describe('getJson retries', () => {
  const sequence = (...steps: (Response | Error)[]) => {
    let calls = 0;
    const fetchFn = (async () => {
      const step = steps[calls++]!;
      if (step instanceof Error) throw step;
      return step;
    }) as typeof fetch;
    return { fetchFn, calls: () => calls };
  };
  const waits: number[] = [];
  const sleep = async (ms: number) => void waits.push(ms);

  test('a network error or a 5xx is retried', async () => {
    waits.length = 0;
    const f = sequence(new TypeError('fetch failed'), new Response('', { status: 503 }), Response.json({ ok: 1 }));
    expect(await getJson('u', f.fetchFn, sleep)).toEqual({ ok: 1 });
    expect(f.calls()).toBe(3);
    expect(waits).toHaveLength(2);
  });

  test('a truncated body or a 429 is retried', async () => {
    const f = sequence(new Response('{"ok":'), new Response('', { status: 429 }), Response.json({ ok: 1 }));
    expect(await getJson('u', f.fetchFn, sleep)).toEqual({ ok: 1 });
    expect(f.calls()).toBe(3);
  });

  test('gives up after 3 attempts with the last error', async () => {
    const f = sequence(new TypeError('a'), new Response('', { status: 500 }), new Response('', { status: 502 }));
    await expect(getJson('u', f.fetchFn, sleep)).rejects.toThrow('Data Dragon: 502');
    expect(f.calls()).toBe(3);
  });

  test('a 4xx is not retried', async () => {
    const f = sequence(new Response('', { status: 404 }), Response.json({}));
    await expect(getJson('u', f.fetchFn, sleep)).rejects.toThrow('Data Dragon: 404');
    expect(f.calls()).toBe(1);
  });
});
