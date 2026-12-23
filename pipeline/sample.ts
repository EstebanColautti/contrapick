import { fileURLToPath } from 'node:url';
import { MIN_GAMES } from '../src/engine/config';
import { mulberry32 } from '../src/engine/rng';
import { ROLES, type ChampId, type Role } from '../src/shared/types';
import { addMatch, emptyCounts } from './counts';
import { fetchChampions } from './ddragon';
import { fetchBuildItems } from './items';
import { writePublished } from './main';
import { fetchRunes } from './runes';
import { buildPublished } from './stats';

const GAMES = 20_000;
const ROLE_TAGS: Record<Role, string[]> = {
  TOP: ['Fighter', 'Tank'],
  JUNGLE: ['Fighter', 'Tank'],
  MIDDLE: ['Mage', 'Assassin'],
  BOTTOM: ['Marksman'],
  UTILITY: ['Support'],
};

// Ítems que arma cada clase, para que la demo muestre el consejo de build.
const TAG_ITEMS: Record<string, string[]> = {
  Fighter: ['3071', '3153', '6333', '3156', '6609'],
  Tank: ['3075', '3068', '4401'],
  Mage: ['3165', '3135', '6653', '3157', '3102'],
  Assassin: ['6694', '6695', '3156'],
  Marksman: ['3033', '3036', '3153', '3139'],
  Support: ['3109'],
};
// Páginas de cada clase, y las runas que puede cambiar según el draft.
const TAG_RUNES: Record<string, string[]> = {
  Fighter: ['8010-9111-9105-8299-8444-8451', '8437-8446-8473-8451-8304-8345'],
  Tank: ['8439-8446-8473-8451-8345-8347', '8437-8446-8444-8451-8345-8347'],
  Mage: ['8229-8226-8210-8237-8345-8347', '8112-8139-8140-8106-8226-8210'],
  Assassin: ['8112-8143-8140-8105-8304-8347', '8010-9111-9105-8014-8143-8105'],
  Marksman: ['8008-8009-9103-8014-8304-8345', '8021-8009-9103-8014-8304-8345'],
  Support: ['8214-8226-8210-8237-8453-8473', '8465-8463-8473-8453-8345-8347'],
};
const ROLE_SPELLS: Record<Role, string[]> = {
  TOP: ['4-12', '4-14'], JUNGLE: ['4-11', '6-11'], MIDDLE: ['4-12', '4-14'], BOTTOM: ['4-21', '4-7'], UTILITY: ['4-14', '3-4'],
};
const SWAPS = ['8014', '8017', '8444', '8473', '8242', '8237', '8236'];

const { version, champions, tags } = await fetchChampions();
const rng = mulberry32(1);
const ids = Object.keys(champions);
const pools = Object.fromEntries(
  ROLES.map((r) => [r, ids.filter((id) => tags[id]!.some((t) => ROLE_TAGS[r].includes(t)))]),
) as Record<Role, ChampId[]>;

// Efecto fijo por clave, en probabilidad de ganar, uniforme en ±size.
const effects = new Map<string, number>();
function effect(key: string, size: number): number {
  let e = effects.get(key);
  if (e === undefined) effects.set(key, (e = (rng() * 2 - 1) * size));
  return e;
}

function draw(pool: ChampId[], used: Set<ChampId>): ChampId {
  for (;;) {
    // Al cuadrado: unos campeones son mucho más populares y sus pares juntan partidas suficientes.
    const id = pool[Math.floor(rng() ** 2 * pool.length)]!;
    if (used.has(id)) continue;
    used.add(id);
    return id;
  }
}

type Picks = Record<Role, ChampId>;
function strength(team: Picks, enemy: Picks): number {
  let s = 0;
  for (const r of ROLES) {
    s += effect(`${team[r]}|${r}`, 0.04) + effect(`${team[r]}|${r}|${enemy[r]}`, 0.05);
    for (const r2 of ROLES) {
      if (r2 === r) continue;
      s += effect(`vs|${team[r]}|${r}|${enemy[r2]}`, 0.035) + effect(`syn|${team[r]}|${r}|${team[r2]}|${r2}`, 0.035);
    }
  }
  return s;
}

const counts = emptyCounts();
const patch = version.split('.').slice(0, 2).join('.');
for (let i = 0; i < GAMES; i++) {
  const used = new Set<ChampId>();
  const team = () => Object.fromEntries(ROLES.map((r) => [r, draw(pools[r], used)])) as Picks;
  const blue = team();
  const red = team();
  const p = Math.min(0.9, Math.max(0.1, 0.5 + strength(blue, red) - strength(red, blue)));
  const blueWin = rng() < p;
  const bans = Array.from({ length: 10 }, () => draw(ids, used));
  const jungle = (champ: ChampId) => {
    const stat = (name: string, mean: number) => mean * (1 + effect(`${name}|${champ}`, 0.3));
    return {
      clear: stat('clear', 60), ganks: stat('ganks', 1), duels: stat('duels', 1.2),
      presence: stat('presence', 0.5), objectives: stat('objectives', 3), invade: stat('invade', 10),
    };
  };
  addMatch(counts, {
    patch, blue, red, blueWin, minutes: 18 + rng() * 22, bans, jungle: { blue: jungle(blue.JUNGLE), red: jungle(red.JUNGLE) },
  });
}

const published = buildPublished(counts, champions, version, new Date().toISOString());
const items = await fetchBuildItems();
published.meta.items = items;
const setup = await fetchRunes();
Object.assign(published.meta, setup);
for (const r of ROLES) {
  for (const id of pools[r]) {
    const own = new Set(tags[id]!.flatMap((t) => TAG_ITEMS[t] ?? []).filter((item) => items[item]));
    const builds = Object.fromEntries([...own].map((item) => [item, Math.round((0.1 + rng() * 0.4) * 100) / 100]));
    // Sin partidas medidas: el resto del kit no cambia los atributos.
    published.meta.kit![`${id}|${r}`] = { games: 0, sustain: 0, shields: 0, build: {}, builds };
    const [first, second] = tags[id]!.map((t) => TAG_RUNES[t]!);
    const pages = [...first!, second?.[0] ?? first![0]!].filter((p, i, all) => all.findIndex((x) => x.split('-')[0] === p.split('-')[0]) === i);
    (published.roles[r].runes ??= {})[id] = {
      pages: pages.map((p, i) => {
        const own = p.split('-').slice(1);
        const rows = own.map((rune) => setup.runes[rune]!.row);
        const options = [...own, ...SWAPS.filter((rune) => !own.includes(rune) && rows.includes(setup.runes[rune]!.row))];
        return [p, [0.55, 0.25, 0.2][i]!, Object.fromEntries(options.map((rune) =>
          [rune, [own.includes(rune) ? 0.6 : 0.2, Math.round((rng() * 1.6 - 0.8) * 10) / 10]]))];
      }),
      spells: ROLE_SPELLS[r].map((pair, i) => [pair, [0.7, 0.2][i]!, Math.round((rng() * 1.6 - 0.8) * 10) / 10]),
    };
  }
}
const out = fileURLToPath(new URL('../public/data', import.meta.url));
console.log((await writePublished(out, published)).join('\n'));
for (const r of ROLES) {
  const eligible = Object.values(published.meta.games_in_role[r]).filter((g) => g >= MIN_GAMES).length;
  console.log(`${r}: ${eligible} campeones con ${MIN_GAMES} partidas o más`);
}
