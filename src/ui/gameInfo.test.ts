import { expect, test } from 'vitest';
import { parseItem, parseRune, parseSpell, plain } from './gameInfo';

test('an item description splits into stats and named effects', () => {
  expect(parseItem(
    '<mainText><stats><attention>40</attention> de Daño de Ataque<br><attention>25%</attention> de Velocidad de Ataque</stats><br><br>'
    + '<passive>Filo Neblina</passive><br>Los ataques infligen <physicalDamage>daño</physicalDamage> <OnHit>al impacto</OnHit>.<br><br>'
    + '<active>ACTIVA</active> (0 seg)<br><active>Relámpago</active><br>Inflige 0 de daño mágico durante 1.5 seg.</mainText>',
  )).toEqual({
    stats: [{ amount: '40', name: 'daño de ataque' }, { amount: '25%', name: 'velocidad de ataque' }],
    effects: [
      { name: 'Filo Neblina', active: false, text: 'Los ataques infligen daño al impacto.' },
      { name: 'Relámpago', active: true, text: 'Inflige daño mágico durante 1,5 seg.' },
    ],
  });
  expect(parseItem('')).toEqual({ stats: [], effects: [] });
});

test('text has no tags and keeps real numbers', () => {
  expect(plain('Causa 120 de daño.<br />Dura 10 seg &amp; <script>x</script>más')).toBe('Causa 120 de daño.\nDura 10 seg & xmás');
  expect(plain("Lanza su dado ''de la suerte'' y reduce los escudos en un 0% durante 3 seg.")).toBe('Lanza su dado «de la suerte» y reduce los escudos durante 3 seg.');
  expect(plain('Reduce el escudo en un 0%. Cura un 10% y en un 0,5% más.')).toBe('Reduce el escudo. Cura un 10% y en un 0,5% más.');
});

test('an ability shows cooldown and cost only when Data Dragon gives them', () => {
  const spell = { description: 'Golpea.', cooldownBurn: '9/8.5/8', costBurn: '45/50', resource: '{{ cost }} de {{ abilityresourcename }}' };
  expect(parseSpell(spell, 'Maná')).toEqual({ text: 'Golpea.', cooldown: '9 / 8,5 / 8', cost: '45 / 50 de maná' });
  expect(parseSpell({ ...spell, cooldownBurn: '0', costBurn: '0' }, 'Maná')).toMatchObject({ cooldown: null, cost: null });
  expect(parseSpell({ ...spell, resource: '{{ healthcost }}% de la Vida' }, 'Maná').cost).toBeNull();
});

test('a rune drops the flavour text and falls back to the short text when a value is missing', () => {
  expect(parseRune({ shortDesc: 'Corto.', longDesc: "Otorga [6% cuerpo a cuerpo || 4% a distancia] de Velocidad de Ataque.<br><br><i>''Frase.''</i>" }))
    .toBe('Otorga 6% cuerpo a cuerpo / 4% a distancia de Velocidad de Ataque.');
  expect(parseRune({ shortDesc: 'Te cura al matar.', longDesc: 'Te cura por @HealAmount@.' })).toBe('Te cura al matar.');
});
