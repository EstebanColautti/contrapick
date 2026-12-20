import type { JungleStat, Role } from '../shared/types';
import type { RuleId } from '../engine/rules';

export const PRODUCT = 'Contrapick';

export const LEGAL: readonly [string, string] = [
  `${PRODUCT} isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.`,
  `${PRODUCT} was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.`,
];

export const ROLE_NAMES: Record<Role, string> = {
  TOP: 'Top', JUNGLE: 'Jungla', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Soporte',
};

// x: campeón, p: porcentaje con signo
export const STAT_TEXTS: Record<'lane' | 'vs' | 'syn', {
  good: (x: string, p: string) => string;
  bad: (x: string, p: string) => string;
}> = {
  lane: {
    good: (x, p) => `Buen matchup contra ${x} (${p} % de winrate)`,
    bad: (x, p) => `Mal matchup contra ${x} (${p} %)`,
  },
  vs: {
    good: (x, p) => `Le va bien contra ${x} (${p} %)`,
    bad: (x, p) => `Le cuesta contra ${x} (${p} %)`,
  },
  syn: {
    good: (x, p) => `Buena sinergia con ${x} (${p} %)`,
    bad: (x, p) => `Mala sinergia con ${x} (${p} %)`,
  },
};

// x: campeón, d: AD/AP. `fixes` es el primer texto de la regla y `lacks` el segundo;
// las reglas contra el enemigo (`counters`) tienen uno solo.
// `who`: los campeones del draft que activan la regla, o '' si no se pueden nombrar.
export const RULE_TEXTS: Record<RuleId, (v: { x: string; d: string; fixes: boolean; who: string }) => string> = {
  dmgBalance: ({ d, fixes, who }) => (fixes
    ? (who ? `Equilibra el daño: ${who} pegan ${d}` : `Equilibra el daño: tu equipo era casi todo ${d}`)
    : (who ? `Con ${who}, casi todo el daño queda ${d}: al rival le basta una resistencia` : `El equipo queda con casi todo el daño ${d}, fácil de contrarrestar con ítems`)),
  frontline: ({ fixes }) => (fixes
    ? 'Será la primera línea que el equipo no tenía'
    : 'El equipo queda sin primera línea'),
  engage: ({ fixes }) => (fixes
    ? 'Abre las peleas, algo que nadie más del equipo hace'
    : 'El equipo queda sin forma de iniciar peleas'),
  peel: ({ x, fixes }) => (fixes ? `Protege a ${x}, que necesita peel` : `${x} queda sin protección`),
  enemyDmg: ({ d, who }) => (who ? `${who} pegan casi todo ${d}: su resistencia rinde más` : `El enemigo tiene casi todo daño ${d}: su resistencia rinde más`),
  enemyHeal: ({ who }) => (who ? `Corta la curación de ${who}` : 'Corta la curación, que el enemigo tiene de sobra'),
  enemyShields: ({ who }) => (who ? `Rompe los escudos de ${who}` : 'Rompe los escudos, que el enemigo tiene de sobra'),
  enemyTanks: ({ who }) => (who ? `Su daño verdadero atraviesa a ${who}` : 'Su daño verdadero castiga a los tanques enemigos'),
  enemyDive: ({ who }) => (who ? `Frena a ${who} cuando se lanzan sobre tu equipo` : 'Protege a tu equipo del dive enemigo'),
  enemyPoke: ({ who }) => (who ? `Llega rápido sobre ${who} y corta su poke` : 'Puede entrar rápido y castigar el poke enemigo'),
};

export const SAMPLE_TEXT = 'Muestra baja: pocos datos de este campeón en este rol';
export const NEUTRAL_TEXT = 'Pick neutro: ningún factor pesa mucho a favor ni en contra';

export const JUNGLE_TEXTS: Record<JungleStat, { name: string; detail: string }> = {
  clear: { name: 'Clear', detail: 'súbditos de jungla al minuto 10' },
  ganks: { name: 'Gankeo', detail: 'asesinatos tempranos a otras líneas' },
  duels: { name: 'Pelea', detail: 'asesinatos en solitario' },
  presence: { name: 'Presencia', detail: 'participación en asesinatos' },
  objectives: { name: 'Objetivos', detail: 'dragones, heraldo, larvas y barón' },
  invade: { name: 'Invasión', detail: 'campamentos robados al rival' },
};

export const UI = {
  jungleDuel: 'Duelo de junglas, promedio por partida',
  champSelect: 'Selección de campeón',
  teams: { blue: 'Equipo azul', red: 'Equipo rojo' },
  bans: { blue: 'Bans del equipo azul', red: 'Bans del equipo rojo' },
  yourPick: 'Tu pick',
  timeLeft: 'Tiempo restante',
  secondsLeft: (n: number) => `Quedan ${n} segundos`,
  timeUp: 'Se acabó el tiempo',
  mute: 'Silenciar',
  search: 'Buscar campeón',
  roleFilter: 'Filtrar por rol',
  allRoles: 'Todos',
  hideUnavailable: 'Ocultar no disponibles',
  champions: 'Campeones',
  unavailable: { banned: 'baneado', picked: 'elegido' },
  noResults: 'Ningún campeón coincide. Borra la búsqueda o cambia de filtro.',
  lock: 'Fijar',
  tagline: 'Eres el último pick',
  intro: 'Nueve picks hechos. Elige el décimo.',
  bansTitle: 'Bans',
  outOf: 'de 5',
  verdict: (grade: number) =>
    grade >= 4.5 ? 'Pick ideal' : grade >= 3.5 ? 'Buen pick' : grade >= 2 ? 'Pick discutible' : 'Hubo opciones mucho mejores',
  whyTitle: 'Por qué',
  lineupsTitle: 'El draft',
  role: 'Rol',
  randomRole: 'Aleatorio',
  time: 'Tiempo',
  seconds: (n: number) => `${n} s`,
  start: 'Empezar',
  loading: 'Cargando datos',
  noData: 'Aún no hay datos',
  noDataDetail: 'Faltan partidas para este rol o no se pudieron descargar.',
  retry: 'Reintentar',
  backToSetup: 'Cambiar rol o tiempo',
  yourGrade: 'Tu nota:',
  noPick: 'No fijaste ningún campeón.',
  winrate: (p: string) => `${p} % de winrate en el rol`,
  pros: 'A favor',
  cons: 'En contra',
  ability: (key: string, name: string) => `${key}, ${name}`,
  ranking: 'Mejores picks',
  more: 'Ver más',
  again: 'Otro draft',
  dataFrom: (date: string, patch: string) => `Datos del ${date}, parche ${patch}`,
  patch: (patch: string) => `Parche ${patch}`,
  myPool: 'Mi pool',
  usePool: 'Usar mi pool',
  usePoolHint: 'Te califica contra lo mejor de tu pool.',
  emptyPoolHint: 'Primero agrega campeones.',
  poolIntro: 'Marca los que juegas en cada rol.',
  poolRole: 'Rol del pool',
  poolCount: (n: number) => (n === 1 ? 'campeón' : 'campeones'),
  poolStar: (x: string, role: string) => `${x} en mi pool de ${role}`,
  poolEmpty: (role: string) => `Tu pool de ${role} está vacío. Para agregar campeones, marca la estrella de su retrato.`,
  poolBack: 'Volver al inicio',
  poolBest: 'Mejor de tu pool',
  absoluteBest: 'Mejor de todos',
  poolDiff: (points: string) => `${points} puntos de winrate más`,
  poolWasBest: (x: string) => `${x}, el mejor de tu pool, era también el mejor de todos.`,
  poolUnused: (role: string) => `Nada de tu pool de ${role} estaba disponible: la nota es contra el mejor de todos.`,
  poolGradeNote: 'Tu nota es contra tu pool; la lista, contra el mejor de todos.',
  legal: 'Aviso legal',
} as const;
