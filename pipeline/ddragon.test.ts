import { expect, test } from 'vitest';
import { fetchChampions } from './ddragon';

const spell = (name: string, full: string) => ({ name, image: { full, group: 'spell' } });
const amumu = {
  id: 'Amumu', key: '32', name: 'Amumu', tags: ['Tank', 'Support'],
  stats: { attackrange: 125, movespeed: 335, hp: 685, hpperlevel: 94, armor: 33, spellblock: 32, mp: 285 },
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
        stats: { range: 125, ms: 335, hp: 685, hpLvl: 94, armor: 33, mr: 32 },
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
