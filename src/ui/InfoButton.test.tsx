import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UI } from '../i18n/es';
import type { Meta } from '../shared/types';
import { AbilityIcon } from './AbilityIcon';
import { InfoButton } from './InfoButton';
import { ItemIcon } from './ItemIcon';

const meta = {
  ddragon: '1.1.1', items: { 10: { name: 'Espadón', cats: [] } },
  champions: { 1: { id: 'Garen', name: 'Garen', abilities: { Q: { name: 'Golpe', img: 'q.png' }, P: { name: 'Pasiva', img: 'p.png' } } } },
} as unknown as Meta;
const piece = (name: string, total: number, rest = {}) =>
  ({ name, description: '', maps: { 11: true }, gold: { base: 0, total, sell: 0, purchasable: true }, ...rest });
const FILES: Record<string, unknown> = {
  'item.json': {
    10: { ...piece('Espadón', 3000), description: '<stats>40 de Daño de Ataque</stats><br><br><passive>Filo</passive><br>Corta.', from: ['11', '12'], into: ['13'], gold: { base: 150, total: 3000, sell: 2100, purchasable: true } },
    11: piece('Espada', 350), 12: piece('Pico', 875), 13: piece('De otro mapa', 1, { maps: { 11: false } }),
  },
  'Garen.json': { Garen: { partype: 'Ninguno', passive: { description: 'Se cura.' }, spells: [{ description: 'Silencia.', cooldownBurn: '8', costBurn: '0', resource: 'Sin costo' }] } },
};
const card = () => document.querySelector<HTMLElement>('.info-card');
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(200); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => ({ data: FILES[url.split('/').at(-1)!] }) })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('hovering an item shows what it gives, what builds it, and both prices', async () => {
  render(<ItemIcon meta={meta} item="10" />);
  const button = screen.getByRole('button', { name: UI.info.item('Espadón') });
  fireEvent.pointerEnter(button.parentElement!, { pointerType: 'mouse' });
  expect(card()).toBeNull(); // cruzar con el cursor no la abre
  await settle();
  const text = card()!.textContent!;
  for (const part of ['40 daño de ataque', 'FiloCorta.', 'Espada350', 'Pico875', `${UI.info.recipe}150`, UI.info.gold(3000), UI.info.gold(2100)]) expect(text).toContain(part);
  expect(text).not.toContain('De otro mapa');
  expect(button.getAttribute('aria-describedby')).toBe(card()!.id);
  fireEvent.pointerLeave(button.parentElement!, { pointerType: 'mouse' });
  await settle();
  expect(card()).toBeNull();
});

test('a tap opens an ability, and another tap, Escape or touching outside close it', async () => {
  render(<AbilityIcon meta={meta} champ="1" ability="Q" />);
  const button = screen.getByRole('button', { name: 'Q, Golpe' });
  const tap = () => { fireEvent.pointerDown(button, { pointerType: 'touch' }); fireEvent.click(button); };
  tap();
  await settle();
  expect(card()!.textContent).toContain('Silencia.');
  expect(card()!.textContent).toContain(UI.info.seconds('8'));
  expect(card()!.textContent).not.toContain(UI.info.cost);
  tap();
  expect(card()).toBeNull();
  tap();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(card()).toBeNull();
  tap();
  fireEvent.pointerDown(document.body);
  expect(card()).toBeNull();
});

test('a failed load says so, and opening it again retries', async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce('listo');
  render(<InfoButton label="x" head="Título" load={load} body={(d: string) => <p>{d}</p>}>i</InfoButton>);
  const button = screen.getByRole('button');
  fireEvent.click(button);
  expect(card()!.textContent).toBe(`Título${UI.info.loading}`);
  await settle();
  expect(card()!.textContent).toBe(`Título${UI.info.error}`);
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(button);
  await settle();
  expect(card()!.textContent).toBe('Títulolisto');
});
