import type { JungleStat, Role } from '../shared/types';
import type { RuleId } from '../engine/rules';
import type { Phase, Style } from '../engine/gameplan';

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

// Ventaja a los 10 minutos: súbditos de línea (top y mid), del dúo (ADC y soporte) o monstruos de jungla.
// `n` es un entero de 4 o más, así que el plural siempre aplica.
export const LEAD_TEXTS = (role: Role, ahead: boolean, n: number, who: string): string => {
  const more = ahead ? `${n} súbditos de ventaja sobre` : `${n} súbditos menos que`;
  if (role === 'JUNGLE') return `Suele llegar a los 10 minutos con ${n} monstruos de jungla ${ahead ? 'más' : 'menos'} que ${who}`;
  if (role === 'BOTTOM' || role === 'UTILITY') return `Su línea suele llegar a los 10 minutos con ${more} la línea con ${who}`;
  return `Suele llegar a los 10 minutos con ${more} ${who}`;
};

// Alcance base propio y del rival de línea. Los soportes no toman súbditos: hostigan.
export const RANGE_TEXTS = {
  good: (own: number, other: number, who: string, lastHit: boolean) => `Pega desde ${own} de alcance contra ${other} de ${who}: ${lastHit ? 'castiga cada último golpe' : 'puede hostigar desde más lejos'}`,
  bad: (own: number, other: number, who: string) => `${who} pega desde ${other} de alcance contra sus ${own}: conviene cambiar golpes cuando gaste una habilidad`,
};

// x: campeón, d: AD/AP. `fixes` es el primer texto de la regla y `lacks` el segundo;
// las reglas contra el enemigo (`counters`) tienen uno solo.
// `who`: los campeones del draft que activan la regla, o '' si no se pueden nombrar.
// `hybrid`: el candidato pega físico y mágico a la vez.
export const RULE_TEXTS: Record<RuleId, (v: { x: string; d: string; fixes: boolean; who: string; hybrid?: boolean; via?: 'true' | 'percent' }) => string> = {
  dmgBalance: ({ d, fixes, who, hybrid }) => (fixes
    ? (hybrid
      ? (who ? `Su daño mixto compensa a ${who}, que pegan ${d}: no alcanza una sola resistencia` : 'Su daño mixto no deja al rival cubrirse con una sola resistencia')
      : who ? `Equilibra el daño: ${who} pegan ${d}` : `Equilibra el daño: tu equipo era casi todo ${d}`)
    : (who ? `Con ${who}, casi todo el daño queda ${d}: al rival le basta una resistencia` : `El equipo queda con casi todo el daño ${d}, fácil de contrarrestar con ítems`)),
  frontline: ({ fixes, who }) => (fixes
    ? (who ? `Será la primera línea que le faltaba a ${who}` : 'Será la primera línea que el equipo no tenía')
    : (who ? `El equipo queda sin primera línea contra ${who}` : 'El equipo queda sin primera línea')),
  engage: ({ fixes }) => (fixes
    ? 'Abre las peleas, algo que nadie más del equipo hace'
    : 'El equipo queda sin forma de iniciar peleas'),
  peel: ({ x, fixes }) => (fixes ? `Protege a ${x}, que necesita peel` : `${x} queda sin protección`),
  enemyDmg: ({ d, who }) => (who ? `${who} pegan casi todo ${d}: su resistencia rinde más` : `El enemigo tiene casi todo daño ${d}: su resistencia rinde más`),
  enemyHeal: ({ who }) => (who ? `Corta la curación de ${who}` : 'Corta la curación, que el enemigo tiene de sobra'),
  enemyShields: ({ who }) => (who ? `Rompe los escudos de ${who}` : 'Rompe los escudos, que el enemigo tiene de sobra'),
  enemyTanks: ({ who, via }) => (via === 'percent'
    ? (who ? `Suele armar daño por % de vida, que castiga a ${who}` : 'Suele armar daño por % de vida, que castiga a los tanques enemigos')
    : who ? `Su daño verdadero atraviesa a ${who}` : 'Su daño verdadero castiga a los tanques enemigos'),
  enemyDive: ({ who }) => (who ? `Frena a ${who} cuando se lanzan sobre tu equipo` : 'Protege a tu equipo del dive enemigo'),
  enemyPoke: ({ who }) => (who ? `Llega rápido sobre ${who} y corta su poke` : 'Puede entrar rápido y castigar el poke enemigo'),
};

export const STYLE_NAMES: Record<Style, string> = {
  teamfight: 'Pelea en grupo', poke: 'Poke y asedio', pick: 'Picks', dive: 'Dive', protect: 'Proteger al tirador', split: 'Split push',
};
export const PHASE_NAMES: Record<Phase, string> = { early: 'Early', mid: 'Mid', late: 'Late' };

type Pair = (who: string, c: string) => string | null;
export const PLAN_TEXTS = {
  fits: {
    teamfight: (w, c) => `Tu equipo pelea de frente con ${w}, y ${c} suma a esa pelea en grupo`,
    poke: (w, c) => `Tu equipo desgasta de lejos con ${w}, y ${c} suma alcance al asedio`,
    pick: (w, c) => `Tu equipo caza rivales sueltos con ${w}, y ${c} suma control o daño para rematarlos`,
    dive: (w, c) => `Tu equipo se lanza sobre la retaguardia con ${w}, y ${c} llega con ellos`,
    protect: (w, c) => `Tu equipo juega a proteger al tirador con ${w}, y ${c} encaja en ese plan`,
    split: (w, c) => `${w} presionan solos un costado, y ${c} también puede hacerlo`,
  } satisfies Record<Style, Pair>,
  clash: {
    teamfight: (w, c) => `Tu equipo quiere pelear junto con ${w}, y ${c} rinde más solo en un costado`,
    poke: (w, c) => `Tu equipo desgasta de lejos con ${w}, pero ${c} quiere pelear de cerca`,
    pick: () => null,
    dive: () => null,
    protect: (w, c) => `Tu equipo juega a proteger con ${w}, y ${c} se lanza adelante sin cubrir a nadie`,
    split: () => null,
  } satisfies Record<Style, Pair>,
  surviveEarly: (w: string, c: string) => `El rival es más fuerte en early (${w}): ${c} debe aguantar hasta su late`,
  matchEarly: (w: string, c: string) => `El rival es fuerte en early (${w}), y ${c} le responde en esa misma fase`,
  closeEarly: (w: string, c: string) => `El rival escala mejor (${w}): ${c} debe cerrar la partida antes`,
  matchLate: (w: string, c: string) => `El rival escala (${w}), y ${c} también llega fuerte al late`,
  pushEarly: (w: string, c: string) => `Con ${w}, tu equipo pega más en early, y ${c} ayuda a sacar ventaja antes`,
  bridgeLate: (w: string, c: string) => `${c} da fuerza temprana mientras ${w} llegan a su late`,
  junglePrio: (w: string) => `${w} ganan prioridad en sus líneas: puedes invadir y pelear los primeros objetivos`,
  jungleNoPrio: 'Ninguna línea tiene prioridad clara: invadir es arriesgado y conviene jugar del lado propio',
  midPrio: (c: string, j: string) => `${c} limpia rápido la oleada y deja a ${j} llegar primero al río`,
  invades: (c: string, v: string, r: string, rv: string) => `${c} invade mucho: ${v} campamentos rivales por partida, contra ${rv} de ${r}`,
  holdsInvade: (r: string, v: string, c: string) => `${r} invade seguido (${v} campamentos rivales por partida), pero ${c} gana más duelos y puede defenderse`,
  losesInvade: (r: string, v: string, c: string) => `${r} invade seguido (${v} campamentos rivales por partida) y ${c} pierde el duelo: necesita a su mid cerca`,
  interrupts: (c: string, w: string) => `${c} tiene control para cortar las canalizaciones de ${w}`,
  interrupted: (w: string, c: string) => `${w} tienen control de sobra para cortar lo que ${c} canaliza`,
  splits: (c: string) => `${c} puede presionar solo un costado y obligar a un rival a responderle`,
};

export const OFF_ROLE_TEXT = (p: string) => `Casi no se juega en este rol, y ahí rinde peor (${p} % de winrate)`;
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
  nav: { label: 'Modos', home: 'Contrapick, ir al inicio', play: 'Jugar', custom: 'Personalizado' },
  demo: { badge: 'Demo con datos inventados', detail: 'Las notas y los winrates de esta demo no son estadísticas reales.' },
  panel: {
    label: 'Campeón señalado',
    hint: 'Pasa el mouse o elige un campeón para ver qué aporta.',
    lane: (role: string, name: string) => `Tu rival de ${role.toLowerCase()}: ${name}`,
    magic: 'Daño mágico',
    physical: 'Daño físico',
    mixed: 'Daño mixto',
    ranged: 'A distancia',
    melee: 'Cuerpo a cuerpo',
    scaling: { early: 'Fuerte temprano', mid: 'Fuerte a mitad', late: 'Escala tarde' },
    strong: 'Destaca en',
    traits: {
      engage: 'Iniciar peleas', peel: 'Proteger aliados', cc: 'Control', frontline: 'Aguantar al frente',
      waveclear: 'Limpiar oleadas', poke: 'Desgastar de lejos', dive: 'Entrar a la retaguardia',
      mobility: 'Movilidad', sustain: 'Curación', split: 'Presión en solitario',
    },
  },
  ownBan: {
    title: 'Tu ban',
    intro: (role: string, team: string) => `Vas de ${role} en el ${team.toLowerCase()}. Elige a quién banear; los otros nueve bans los ponen los demás.`,
    lock: 'Banear',
    lockNamed: (name: string) => `Banear a ${name}`,
    none: 'No banear',
    setting: 'Elegir mi ban',
  },
  custom: {
    title: 'Draft personalizado',
    intro: 'Arma los bans y los picks. Toca un lugar y elige su campeón.',
    side: 'Tu equipo',
    role: 'Tu rol',
    empty: 'vacío',
    ban: (n: number) => `Ban ${n}`,
    banOf: (team: string) => `ban del ${team.toLowerCase()}`,
    choosing: (what: string) => `Eligiendo: ${what}`,
    pickSlot: 'Toca un lugar para elegir su campeón.',
    fill: 'Completar al azar',
    clear: 'Vaciar',
    left: (n: number) => (n === 1 ? 'Falta 1 lugar' : `Faltan ${n} lugares`),
    copy: 'Copiar enlace',
    copied: 'Enlace copiado',
    copyFallback: 'Copia este enlace:',
    untimed: 'Sin tiempo',
    play: 'Jugar con reloj',
  },
  banPhase: 'Baneos',
  pickPhase: 'Picks',
  skip: 'Saltar',
  leaveDraft: '¿Salir del draft? Se pierde este pick.',
  jungleDuel: 'Duelo de junglas, promedio por partida',
  champSelect: 'Selección de campeón',
  teams: { blue: 'Equipo azul', red: 'Equipo rojo' },
  bans: { blue: 'Bans del equipo azul', red: 'Bans del equipo rojo' },
  yourPick: 'Tu pick',
  timeLeft: 'Tiempo restante',
  noClock: '∞',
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
    grade >= 5 ? 'Encaje perfecto' : grade >= 4.5 ? 'Encaje excelente' : grade >= 3.5 ? 'Buen encaje' : grade >= 2 ? 'Encaje discutible' : 'Otros encajaban mucho mejor',
  bestAvailable: 'Era el mejor disponible: nadie encajaba perfecto.',
  noPerfect: (grade: string) => `Nadie encajaba perfecto: el mejor llegaba a ${grade}.`,
  whyTitle: 'Por qué',
  lineupsTitle: 'El draft',
  poolTitle: 'Tu pool',
  planTitle: 'Plan de partida',
  planAlly: 'Tu equipo',
  planEnemy: 'Rival',
  planNone: 'Sin plan claro',
  planPhases: 'Quién pega más en cada fase',
  planMeasured: 'Medido con la duración de partidas de solo/duo',
  planTheory: 'Según el escalado de cada campeón',
  planEdge: { ally: 'Tu equipo', enemy: 'Rival', even: 'Parejo' },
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
  // Por separado de la nota: qué tan bien le va al campeón en general.
  strength: (winrate: number) =>
    winrate >= 51.5 ? 'Muy fuerte' : winrate >= 50.5 ? 'Fuerte' : winrate > 49.5 ? 'Promedio' : winrate > 48.5 ? 'Flojo' : 'Muy flojo',
  strengthNote: 'La nota mide qué tan bien encaja en este draft, y el 5 es un encaje perfecto. La fuerza general del campeón va aparte.',
  pros: 'A favor',
  cons: 'En contra',
  buildLabel: 'Ítem',
  build: (who: string, item: string, rate: number) => `Contra ${who}, arma ${item} (lo lleva en el ${rate} % de sus partidas).`,
  ability: (key: string, name: string) => `${key}, ${name}`,
  ranking: 'Los que mejor encajan',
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
  poolDiff: (points: string) => `${points} puntos de encaje más`,
  poolWasBest: (x: string) => `${x}, el mejor de tu pool, era también el mejor de todos.`,
  poolUnused: (role: string) => `Nada de tu pool de ${role} estaba disponible: la nota es contra el mejor de todos.`,
  poolGradeNote: 'Tu nota es contra tu pool; la lista, contra el mejor de todos.',
  tie: (x: string) => `Podría ser tan bueno como ${x}: con los datos que hay, la diferencia no es segura.`,
  legal: 'Aviso legal',
} as const;
