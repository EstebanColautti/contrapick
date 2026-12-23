import { expect, it } from 'vitest';
import { buildItems, fetchBuildItems, fetchItemCats, finishedItems, itemCats } from './items';

it('picks the items that answer something of the enemy, only on Summoner\'s Rift', () => {
  const cats = itemCats({
    data: {
      '3075': { description: '<stats>75 Armor</stats> apply <status>40% Wounds</status>', tags: ['Armor'], maps: { 11: true } },
      '6695': { description: '<passive>Shield Reaver</passive> reduces shields', tags: ['ArmorPenetration'], maps: { 11: true } },
      '3135': { description: '40% Magic Penetration', tags: ['MagicPenetration'], maps: { 11: true } },
      '3153': { description: 'deal <scale>a percentage</scale> of enemy\'s current Health', tags: [], maps: { 11: true } },
      '6653': { description: 'burn enemies for 2% max Health magic damage per second', tags: [], maps: { 11: true } },
      '2501': { description: 'Gain 2.5% of your bonus Health as Attack Damage.', tags: [], maps: { 11: true } },
      '4646': { description: 'Dealing 25% of a champion\'s maximum Health within 2.5s applies Squall.', tags: [], maps: { 11: true } },
      '1001': { description: 'Move Speed', tags: ['Boots'], maps: { 11: true } },
      '223075': { description: '40% Wounds', tags: [], maps: { 11: false } },
    },
  });
  expect(cats).toEqual({
    '3075': ['antiHeal', 'armor'],
    '6695': ['shieldBreak', 'armorPen'],
    '3135': ['magicPen'],
    '3153': ['percentHp'],
    '6653': ['percentHp'],
  });
});

it('finished items include upgraded boots and leave out components, starters and other maps', () => {
  const item = (total: number, extra = {}) => ({ gold: { purchasable: true, total }, maps: { 11: true }, ...extra });
  expect([...finishedItems({ data: {
    '3075': item(2450), '3047': item(1200, { tags: ['Boots'], from: ['1001'], into: ['3174'] }),
    '1001': item(300, { tags: ['Boots'], into: ['3047'] }), '1037': item(900, { into: ['3031'] }),
    '1055': item(450), '223075': item(2450), '4403': item(5000, { maps: { 11: false } }),
  } })]).toEqual(['3047', '3075']);
});

const SR = { maps: { 11: true }, gold: { purchasable: true }, from: ['1'] };
const ITEMS = {
  '3036': { ...SR, description: '35% Armor Penetration', tags: ['ArmorPenetration'] },
  '3071': { ...SR, description: '<b>Carve</b> reduces the target\'s <x>Armor</x> by 6%', tags: ['ArmorPenetration'] },
  '3302': { ...SR, description: 'grant 10% Armor Penetration and Magic Penetration', tags: ['ArmorPenetration', 'MagicPenetration'] },
  '8010': { ...SR, description: 'reduces their Magic Resist by 7.5%', tags: ['MagicPenetration'] },
  '3075': { ...SR, description: '40% Wounds', tags: ['Armor'] },
  '3142': { ...SR, description: '18 Lethality', tags: ['ArmorPenetration'] },
  '4645': { ...SR, description: '15 Magic Penetration', tags: ['MagicPenetration'] },
  '3107': { ...SR, description: '10% Heal and Shield Power. Deals 10% max Health true damage', tags: [] },
  '6699': { ...SR, description: '10 Lethality. Energized Attack deals % target\'s Current Health as bonus physical damage', tags: ['ArmorPenetration'] },
  '3050': { ...SR, description: '25 Armor 25 Magic Resist', tags: ['Armor', 'SpellBlock'] },
  '3035': { ...SR, description: '18% Armor Penetration', tags: [], into: ['3036'] },
  '3047': { ...SR, description: '', tags: ['Armor', 'Boots'] },
  '1120': { ...SR, description: '', tags: ['Armor'], from: undefined },
  '3042': { ...SR, description: '', tags: ['Armor'], gold: { purchasable: false } },
  '223075': { ...SR, description: '', tags: ['Armor'] },
  '3076': { ...SR, description: '40% Wounds', tags: ['Armor'], into: ['3075'] },
  '1031': { ...SR, description: '', tags: ['Armor'], maps: { 11: false } },
};

it('recommends finished items that really answer the threat, and the cheap anti-heal', () => {
  expect(buildItems({ data: ITEMS })).toEqual({
    '3036': ['armorPen'],
    '3071': ['armorPen'],
    '3302': ['armorPen', 'magicPen'],
    '8010': ['magicPen'],
    '3075': ['antiHeal', 'armor'],
    '3076': ['antiHeal'],
  });
});

it('takes the names in Spanish from the same version', async () => {
  const urls: string[] = [];
  const reply = (url: string) => {
    if (url.endsWith('versions.json')) return ['16.24.1'];
    return url.includes('/es_MX/') ? { data: { '3075': { name: 'Cota de espinas' } } } : { data: { '3075': ITEMS['3075'] } };
  };
  const fetchFn = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(reply(url)));
  }) as typeof fetch;
  expect(await fetchBuildItems(fetchFn)).toEqual({ '3075': { name: 'Cota de espinas', cats: ['antiHeal', 'armor'] } });
  expect(urls.slice(1).every((u) => u.includes('/16.24.1/'))).toBe(true);
});

it('retries a transient failure of the item files', async () => {
  let failed = false;
  const fetchFn = (async (url: string) => {
    if (url.endsWith('versions.json')) return Response.json(['16.24.1']);
    if (!failed) {
      failed = true;
      return new Response('', { status: 503 });
    }
    return Response.json({ data: { '3075': ITEMS['3075'] } });
  }) as typeof fetch;
  const waits: number[] = [];
  expect(await fetchItemCats(fetchFn, async (ms) => void waits.push(ms))).toEqual({ '3075': ['antiHeal', 'armor'] });
  expect(waits).toHaveLength(1);
});

it('marks the items that heal or shield whoever carries them', () => {
  const item = (description: string, over = {}) => ({ ...SR, description, tags: [], ...over });
  expect(buildItems({ data: {
    '3072': item('80 Attack Damage 15% Life Steal Convert excess healing to a Shield .'),
    '6673': item('Taking damage grants a Shield for 3 seconds.'),
    '3040': item('Lifeline', { gold: { purchasable: false }, from: undefined }),
    '3102': item('Annul Grants a Spell Shield that blocks the next enemy Ability.'),
    '3504': item('10% Heal and Shield Power'),
    '3172': item('45% Attack Speed 5% Life Steal'),
  } })).toEqual({ '3072': ['lifesteal', 'shield'], '6673': ['shield'], '3040': ['shield'] });
});

it('does not count Knight\'s Vow as an answer to physical damage', () => {
  const item = (description: string) => ({ description, tags: ['Armor'], maps: { 11: true }, gold: { purchasable: true }, from: ['1'] });
  expect(buildItems({ data: {
    '3109': item('40 Armor While near your Worthy ally, take 14% of the damage they receive.'),
    '3742': item('55 Armor 300 Health'),
  } })).toEqual({ '3742': ['armor'] });
});
