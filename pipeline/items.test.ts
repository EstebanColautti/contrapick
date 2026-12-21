import { expect, it } from 'vitest';
import { itemCats } from './items';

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
