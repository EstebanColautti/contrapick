import type { ItemCat, JungleStat, Role } from '../shared/types';
import type { Effect, How } from '../engine/threats';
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

// Título de una razón: el retrato de al lado dice de quién habla. slight: diferencia tan chica que puede ser azar.
type StatText = (slight: boolean) => string;
export const STAT_TEXTS: Record<'lane' | 'vs' | 'syn', { good: StatText; bad: StatText }> = {
  lane: {
    good: (slight) => (slight ? 'Matchup algo favorable' : 'Buen matchup'),
    bad: (slight) => (slight ? 'Matchup algo difícil' : 'Mal matchup'),
  },
  vs: {
    good: (slight) => (slight ? 'Rival algo favorable' : 'Rival favorable'),
    bad: (slight) => (slight ? 'Rival algo difícil' : 'Rival difícil'),
  },
  syn: {
    good: (slight) => (slight ? 'Leve sinergia' : 'Buena sinergia'),
    bad: (slight) => (slight ? 'Combina algo peor' : 'Mala sinergia'),
  },
};

// Ventaja a los 10 minutos: súbditos de línea (top y mid), del dúo (ADC y soporte) o farm de la jungla.
// `n` es un entero de 4 o más, así que el plural siempre aplica.
export const LEAD_TEXTS = (role: Role, ahead: boolean, n: number, who: string): string => {
  const more = ahead ? `${n} súbditos de ventaja sobre` : `${n} súbditos menos que`;
  if (role === 'JUNGLE') return `Suele llegar a los 10 minutos con ${n} de farm ${ahead ? 'más' : 'menos'} que ${who}.`;
  if (role === 'BOTTOM' || role === 'UTILITY') return `Su línea suele llegar a los 10 minutos con ${more} la línea con ${who}.`;
  return `Suele llegar a los 10 minutos con ${more} ${who}.`;
};

// Por qué pesa el rival de línea cuando ningún rasgo lo explica: lo que muestra la ventaja a los 10 minutos.
export const LANE_WHY = (role: Role, good: boolean, ahead: boolean, n: number): string => {
  const who = role === 'BOTTOM' || role === 'UTILITY' ? 'su línea suele' : 'suele';
  const lead = `A los 10 minutos ${who} ir ${n} ${role === 'JUNGLE' ? 'de farm' : 'súbditos'} por ${ahead ? 'delante' : 'detrás'}`;
  if (good === ahead) return `${lead}: la diferencia se hace pronto.`;
  return good ? `${lead}, y aun así gana más: su ventaja sale de las peleas.` : `${lead}, y aun así gana menos: en las peleas pierde esa ventaja.`;
};

// Alcance base propio y del rival de línea. Los soportes no toman súbditos: hostigan.
export const RANGE_TEXTS = {
  good: (own: number, other: number, who: string, lastHit: boolean) => `Pega desde ${own} de alcance contra ${other} de ${who}: ${lastHit ? 'castiga cada último golpe' : 'puede hostigar desde más lejos'}.`,
  bad: (own: number, other: number, who: string) => `${who} pega desde ${other} de alcance contra sus ${own}: conviene cambiar golpes cuando gaste una habilidad.`,
};

const resist = (d: string) => (d === 'AD' ? 'armadura' : 'resistencia mágica');
const other = (d: string) => (d === 'AD' ? 'AP' : 'AD');

// Cada regla se cuenta en tres partes: título, a quién afecta en este draft y por qué importa. d: AD/AP.
export const RULE_TITLES: Record<RuleId, (good: boolean, d: string) => string> = {
  dmgBalance: (good, d) => (good ? 'Equilibra el daño' : `Demasiado daño ${d}`),
  frontline: (good) => (good ? 'Da primera línea' : 'Sin primera línea'),
  engage: (good) => (good ? 'Abre las peleas' : 'Cuesta abrir las peleas'),
  peel: (good) => (good ? 'Buena protección' : 'Poca protección'),
  enemyDmg: () => 'Aguanta su daño',
  enemyHeal: () => 'Corta la curación',
  enemyShields: () => 'Rompe los escudos',
  enemyTanks: () => 'Baja a los tanques',
  enemyDive: (good) => (good ? 'Frena sus entradas' : 'Expuestos a sus entradas'),
  enemyPoke: (good) => (good ? 'Castiga el poke' : 'Sufre el poke'),
};

// `who`: los campeones del draft que activan la regla, o '' si no se pueden nombrar. En engage y peel, el único aliado que ya lo hace.
// `x`: a quién protege. `hybrid`: el candidato pega físico y mágico a la vez.
export const RULE_TEXTS: Record<RuleId, (v: { x: string; d: string; fixes: boolean; who: string; hybrid?: boolean; via?: 'true' | 'percent' }) => string> = {
  dmgBalance: ({ d, fixes, who, hybrid }) => (fixes
    ? `${who ? `${who} pegan ${d}` : `Tu equipo pegaba sobre todo ${d}`}${hybrid ? ', y tu daño mixto lo compensa' : ''}.`
    : who ? `Con ${who}, casi todo el daño queda ${d}.` : `Casi todo el daño del equipo queda ${d}.`),
  frontline: ({ fixes, who }) => (fixes
    ? `Es la primera línea que le faltaba a${who ? ` ${who}` : 'l equipo'}.`
    : who ? `Nadie aguanta delante contra ${who}.` : 'Nadie del equipo aguanta delante.'),
  engage: ({ fixes, who }) => (fixes
    ? 'Nadie más del equipo puede empezarlas.'
    : who ? `Solo ${who} puede empezarlas.` : 'Al equipo le falta con qué empezarlas.'),
  peel: ({ x, fixes, who }) => (fixes
    ? `Aparta a quien se acerque a ${x}.`
    : who ? `Solo ${who} cuida a ${x}.` : `Nadie aparta a quien llegue hasta ${x}.`),
  enemyDmg: ({ d, who }) => (who ? `${who} pegan casi todo ${d}.` : `El rival pega casi todo ${d}.`),
  enemyHeal: ({ who }) => (who ? `Afecta sobre todo a ${who}.` : 'El rival se cura mucho.'),
  enemyShields: ({ who }) => (who ? `Afecta sobre todo a ${who}.` : 'El rival tiene muchos escudos.'),
  enemyTanks: ({ who, via }) => `${via === 'percent' ? 'Suele armar daño por % de vida, que castiga' : 'Su daño verdadero atraviesa'} a ${who || 'los tanques rivales'}.`,
  enemyDive: ({ who, fixes }) => (fixes
    ? `${who ? `${who} viven` : 'El rival vive'} de llegar a tu retaguardia.`
    : `No cubre a los tuyos cuando ${who ? `${who} se lanzan` : 'el rival se lanza'}.`),
  enemyPoke: ({ who, fixes }) => (fixes
    ? `Puede forzar la pelea sobre ${who || 'quien desgasta de lejos'}.`
    : who ? `Le cuesta entrar sobre ${who} y pierde vida desde lejos.` : 'Le cuesta entrar sobre quien desgasta de lejos.'),
};

export const RULE_WHY: Record<RuleId, (good: boolean, d: string, who?: string) => string> = {
  dmgBalance: (good, d) => (good
    ? `Si el rival compra ${resist(d)}, tu daño ${other(d)} le entra igual.`
    : `Al rival le basta con ${resist(d)} para frenar a casi todo tu equipo.`),
  frontline: (good) => (good
    ? 'El rival tiene que rodearla, y mientras tanto los demás pegan sin riesgo.'
    : 'Cuando el rival avanza, todos retroceden y dejan de pegar: mejor atrapar a alguien solo que pelear de frente.'),
  engage: (good, _, who) => (good
    ? 'Quien empieza elige el momento y el blanco.'
    : who ? 'Si cae o está lejos, la pelea empieza cuando el rival quiera: vayan juntos a cada objetivo.'
    : 'Solo se pelea cuando el rival quiere: espera su entrada y responde.'),
  peel: (good, _, who) => (good
    ? 'Cuanto más vive, más daño hace.'
    : who ? 'Cuando gaste sus habilidades, nadie más aparta a quien llega: peleen sin separarse.'
    : 'Tendrá que pegar desde más atrás, y hará menos daño.'),
  enemyDmg: (_, d) => `Con ${resist(d)} temprana ya se cubre de casi todo el equipo rival.`,
  enemyHeal: () => 'Sin ese corte, el daño del principio de la pelea se borra solo.',
  enemyShields: () => 'Los escudos tapan justo el momento de matar.',
  enemyTanks: () => 'El daño normal se queda corto contra tanta vida y resistencia.',
  enemyDive: (good) => (good
    ? 'Si su entrada no mata, quedan solos en medio de tu equipo.'
    : 'Peleen agrupados y guarden un escape para esa primera entrada.'),
  enemyPoke: (good) => (good
    ? 'Quieren pelear cuando ya estés a media vida: empezar pronto les quita ese tiempo.'
    : 'Cada segundo de espera cuesta vida: pega solo cuando gasten sus habilidades o deja el objetivo.'),
};
export const OFF_ROLE_WHY = 'Suele llegar tarde a sus ítems y niveles clave, y deja sin hacer lo que el equipo espera de ese puesto.';

// Por qué `a` saca ventaja sobre `b`; se usa en los dos sentidos.
// k: la habilidad de `a`; j: la de `b`.
type Duo = (a: string, b: string, k: string, j: string) => string;
export const EDGE_TEXTS = {
  // Por una habilidad concreta (k), que se muestra con su icono.
  dodge: (a, b, k) => `${a} anula los ataques básicos por un momento con ${k}, y ${b} vive de ellos.`,
  morph: (a, b, k) => `${a} deja a ${b} sin atacar ni usar habilidades con ${k}, justo cuando más daño haría.`,
  stopDash: (a, b, k) => `${a} corta los saltos con ${k}, y ${b} los necesita para entrar o salir.`,
  pass: (a, b, k, j) => `${b} borra proyectiles con ${j}, pero ${k} de ${a} no lanza ninguno y pega igual.`,
  block: (a, b, k) => `${a} borra proyectiles con ${k}, y casi todo el daño de ${b} viaja así.`,
  summon: (a, b, k) => `${a} llena la pelea de blancos extra con ${k}, y ${b} gasta tiempo y golpes en ellos.`,
  inTheWay: (a, b, k, j) => `${b} necesita acertar ${j}, y lo que ${a} invoca con ${k} se pone delante.`,
  farHit: (a, b, k) => `${b} se protege con la distancia, pero ${k} de ${a} le llega esté donde esté.`,
  lock: (a, b) => `${a} tiene mucho control y ${b} casi no puede escapar: un acierto basta para recibir todo el daño.`,
  reach: (a, b) => `${a} se lanza encima y ${b} necesita distancia: sin ese espacio deja de rendir.`,
  burst: (a, b) => `${a} junta su daño en un instante y ${b} aguanta poco: puede acabar antes de que responda.`,
  host: (a, b) => `${b} va unida a un aliado y nadie puede tocarla, pero ${a} sí puede matar a quien la lleva: entonces se queda sola.`,
  outlast: (a, b) => `${a} recupera vida al pelear y borra el desgaste con el que ${b} quiere ganar.`,
  soak: (a, b) => `${a} aguanta la ráfaga de ${b}, que después se queda sin nada mientras recarga.`,
  shut: (a, b) => `${a} protege bien a los suyos, y ${b} vive de entrar a buscarlos.`,
  early: (a, b) => `${a} es fuerte pronto y ${b} necesita tiempo: los primeros niveles deciden mucho.`,
  slip: (a, b) => `${a} se mueve con facilidad y ${b} casi no: decide cuándo empieza y termina cada intercambio.`,
  cut: (a, b) => `${a} puede cortar lo que ${b} canaliza, y le obliga a esperar.`,
  kite: (a, b) => `${a} pega de lejos y ${b} tiene que acercarse: recibe varios golpes antes de dar el primero.`,
  wear: (a, b) => `${a} desgasta de lejos y ${b} casi no se recupera: llega a la pelea con menos vida.`,
  outscale: (a, b) => `${a} crece con el tiempo y ${b} rinde más al principio: una partida larga favorece a ${a}.`,
  // Más generales: solo explican lo medido, cuando nada de lo anterior lo hace.
  stop: (a, b) => `${b} aporta sobre todo al entrar, y ${a} tiene control para frenar esa entrada.`,
  grind: (a, b) => `${a} pega de forma constante, y ${b} aguanta golpes sueltos, pero no una pelea larga.`,
  evade: (a, b) => `${a} se mueve lo suficiente para salir del combo de ${b}, que si falla tiene que esperar.`,
  force: (a, b) => `${a} decide cuándo empieza la pelea, y ${b} aguanta poco si queda fuera de lugar.`,
  halt: (a, b) => `${a} tiene control para frenar a ${b}, que no tiene con qué devolverlo.`,
  melt: (a, b) => `${a} pega de verdad y ${b} vive de ayudar a otros: a solas, no gana el intercambio.`,
  agile: (a, b) => `${a} tiene más formas de moverse que ${b}: entra y sale cuando le conviene.`,
  reachOut: (a, b) => `${a} pega desde más lejos que ${b}, y suele dar el primer golpe.`,
  later: (a, b) => `${a} gana más fuerza con los minutos que ${b}: alargar la partida le conviene.`,
  chase: (a, b) => `${b} tiene que llegar hasta ${a} y seguir cerca para hacer daño, y recibe golpes todo ese tiempo.`,
  shove: (a, b) => `${b} necesita seguir junto a su blanco para hacer daño, y ${a} tiene con qué echar atrás a quien se acerca.`,
  hold: (a, b) => `${a} tiene control y ${b} pocas salidas: si las gasta antes de tiempo, queda a su alcance.`,
} satisfies Record<string, Duo>;

// Una jugada que muestra por qué dos aliados se ayudan o se estorban. v: un rival de este draft.
type Scene = (a: string, b: string, v: string, k: string) => string;
export const PAIR_TEXTS = {
  setup: (a, b, v) => `En el dragón, ${a} sujeta a ${v} y ${b} descarga todo sobre un blanco quieto.`,
  guard: (a, b, v) => `Si ${v} se lanza sobre ${b}, ${a} corta la entrada y ${b} sigue pegando.`,
  wall: (a, b, v) => `En un pasillo, ${v} gasta sus habilidades en ${a}, que va delante, y ${b} pega con vida completa.`,
  dive: (a, b, v) => `${a} y ${b} entran por dos lados sobre ${v}: el rival frena a uno y el otro llega igual.`,
  ride: (a, b) => `Si ${a} se une a ${b}, le da vida y escudo mientras pelea, y a ella nadie puede tocarla.`,
  escort: (a, b, v) => `Cuando ${b} salta sobre ${v}, el escudo de ${a} absorbe la respuesta y le da tiempo de salir.`,
  chain: (a, b, v) => `Si ${a} atrapa a ${v}, ${b} encadena su control antes de que se suelte.`,
  siege: (a, b, v) => `En un asedio, ${a} y ${b} desgastan de lejos a ${v}, que tiene que irse o pelear a media vida.`,
  rush: (a, b, v) => `En el primer dragón, ${a} y ${b} ya son fuertes y ${v} todavía junta oro.`,
  catch: (a, b, v) => `Si ${a} acierta su control sobre ${v}, ${b} le pega mientras no se mueve.`,
  pincer: (a, b, v) => `Si ${v} guarda su defensa para ${a}, ${b} pega de lejos con calma; si la gasta antes, ${a} entra libre.`,
  side: (a, b, v) => `Si ${a} empuja una lateral, alguien tiene que ir a responder, y ${b} pelea contra ${v} con un rival menos.`,
  twoTypes: (a, b, v) => `Si ${v} compra armadura por ${a}, el daño AP de ${b} le entra igual: necesita dos defensas.`,
  noWall: (a, b, v) => `Si ${v} entra de golpe, ni ${a} ni ${b} aguantan mucho: toca retroceder y ceder terreno.`,
  noBody: (a, b, v) => `${a} va unida a un aliado y no ocupa sitio en la pelea: si ${v} entra de golpe, a ${b} le falta alguien que aguante a su lado.`,
  slow: (a, b, v) => `Si ${v} fuerza el primer dragón, a ${a} y ${b} les faltan ítems: toca ceder o pelear en desventaja.`,
  tempo: (a, b, v) => `Si ${a} abre la pelea pronto sobre ${v}, ${b} todavía no ha desgastado a nadie y falta ese daño.`,
  leave: (a, b, v) => `Cuando ${a} se va a la retaguardia rival, deja de cubrir a ${b}, y ${v} tiene un obstáculo menos para llegar.`,
  blunt: (a, b, v) => `${a} y ${b} aguantan mucho, pero ninguno mata de golpe: ${v} tiene tiempo para seguir pegando.`,
  waiting: (a, b, v) => `Si ${v} se coloca mal, ni ${a} ni ${b} pueden entrar con seguridad, y el error no le cuesta nada.`,
  kited: (a, b, v) => `En campo abierto, ${a} y ${b} tienen que acercarse para pegar, y ${v} retrocede mientras los golpea.`,
  crowd: (a, b, v) => `${a} y ${b} sujetan bien a ${v}, pero ninguno pega de forma constante mientras dura.`,
  sameAD: (a, b, v) => `${a} y ${b} pegan AD: si ${v} compra armadura, ese único ítem frena a los dos.`,
  sameAP: (a, b, v) => `${a} y ${b} pegan AP: si ${v} compra resistencia mágica, ese único ítem frena a los dos.`,
  // Más generales: solo explican lo medido.
  reachAll: (a, b, v, k) => `Si ${b} se mete a fondo sobre ${v}, ${a} le ayuda desde cualquier parte del mapa con ${k}.`,
  mend: (a, b, v) => `Cuando ${v} busca a ${b}, la vida o los escudos que da ${a} le dejan seguir haciendo daño.`,
  behind: (a, b, v) => `En un pasillo, ${a} va delante y recibe lo de ${v}, y ${b} lo mantiene en pie desde atrás.`,
  apart: (a, b, v) => `Si ${a} entra a fondo sobre ${v}, ${b} queda lejos y no llega a tiempo para acompañar la entrada.`,
  exposed: (a, b, v) => `Si ${a} entra a fondo sobre ${v}, ${b} tiene que elegir: lo sigue y queda a tiro, o lo deja solo.`,
  feet: (a, b, v) => `Ni ${a} ni ${b} tienen mucha movilidad: si ${v} retrocede, cuesta alcanzarlo.`,
} satisfies Record<string, Scene>;
/** El motivo ya se explicó con otro campeón. */
export const SAME_REASON = (who: string) => `Es el mismo caso que ${who}.`;
export const PAIR_TRAIT = (good: boolean) => (good ? 'Se complementan' : 'Pueden chocar');
export const SOME_RIVAL = 'un rival';

/** "A, B y C"; "e" ante sonido i, pero no ante diptongo ("y Hielo"). Si ya hay una "y" dentro, coma antes de la última. */
export function joinList(items: string[]): string {
  const last = items.at(-1) ?? '';
  if (items.length < 2) return last;
  const comma = items.some((t) => t.includes(' y ')) ? ',' : '';
  return `${items.slice(0, -1).join(', ')}${comma} ${/^h?[ií](?![aeou])/i.test(last) ? 'e' : 'y'} ${last}`;
}

// Qué tenía el mejor que el pick no: un título y una lista, con los puntos de cada diferencia.
type GapText = (x: string, d: string) => string;
const tenths = (n: number) => n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const GAP_TEXTS = {
  title: (best: string, gap: number) => `${best} encajaba ${tenths(gap)} puntos de winrate mejor`,
  zero: (perGrade: number) => `Cada ${tenths(perGrade)} puntos de distancia bajan la nota un punto: por eso queda en 0.`,
  base: 'Sí juega este rol',
  baseLess: 'Le cuesta menos jugar fuera de su rol',
  lane: (x: string) => `Mejor matchup contra ${x}`,
  vs: (x: string) => `Rinde mejor contra ${x}`,
  syn: (x: string) => `Combina mejor con ${x}`,
  rules: {
    dmgBalance: () => 'Reparte el daño del equipo',
    frontline: () => 'Da primera línea',
    engage: () => 'Abre las peleas',
    peel: (x) => `Protege a ${x}`,
    enemyDmg: (_, d) => `Aprovecha la ${resist(d)}`,
    enemyHeal: () => 'Corta la curación rival',
    enemyShields: () => 'Rompe los escudos rivales',
    enemyTanks: () => 'Baja a los tanques rivales',
    enemyDive: () => 'Frena a quienes se lanzan encima',
    enemyPoke: () => 'Castiga el poke rival',
  } satisfies Record<RuleId, GapText> as Record<RuleId, GapText>,
  // Cuando la distancia es lo que resta el pick, no lo que suma el mejor. x: a quién no protege, o '' si es él mismo.
  less: {
    dmgBalance: (_, d) => `No carga tanto el daño en ${d}`,
    engage: () => 'Ayuda más a abrir peleas',
    peel: (x) => (x ? `Cuida mejor a ${x}` : 'Necesita menos protección'),
    enemyDive: () => 'Ayuda más contra quienes se lanzan encima',
    enemyPoke: () => 'Fuerza mejor la pelea contra el poke',
  } satisfies Partial<Record<RuleId, GapText>> as Partial<Record<RuleId, GapText>>,
};

export const STYLE_NAMES: Record<Style, string> = {
  teamfight: 'Pelea en grupo', poke: 'Poke y asedio', pick: 'Picks', dive: 'Dive', protect: 'Proteger al tirador', split: 'Split push',
};
export const PHASE_NAMES: Record<Phase, string> = { early: 'Early', mid: 'Mid', late: 'Late' };

/** Un paso del plan: qué hacer y por qué. */
export type Step = [action: string, why: string];
type Pair = (who: string, c: string) => Step;
type LaneTexts = Record<'ahead' | 'behind' | 'even' | 'farmAhead' | 'farmBehind' | 'farmAheadHard' | 'farmBehindFine', (r: string) => Step>;
export const PLAN_TEXTS = {
  // Cómo gana un equipo con ese estilo; sirve para los dos.
  wins: {
    teamfight: 'Gana si pelean los cinco juntos en un espacio cerrado.',
    poke: 'Gana si desgasta antes de cada objetivo y nadie lo alcanza.',
    pick: 'Gana si atrapa a alguien solo antes de que empiece la pelea.',
    dive: 'Gana si llega a los de atrás con la primera entrada.',
    protect: 'Gana si su tirador pega durante toda la pelea.',
    split: 'Gana si obliga al otro a repartirse por el mapa.',
  } satisfies Record<Style, string>,
  noStyle: 'No destaca en nada concreto: depende de quién llegue con ventaja.',
  fits: {
    teamfight: (w, c) => ['Peleen los cinco juntos', `${c} suma a la pelea en grupo con ${w}: esperen en el dragón y entren a la vez`],
    poke: (w, c) => ['Desgasta antes de pelear', `${c} suma alcance junto a ${w}: frente a una torre, el rival pierde vida sin poder responder`],
    pick: (w) => ['Caza a quien esté suelto', `Espera con ${w} en un arbusto sin visión: cae uno y el objetivo se juega cinco contra cuatro`],
    dive: (w, c) => ['Entra a la retaguardia', `${c} llega por un lado y ${w} por el otro: el tirador rival no tiene a dónde ir`],
    protect: (w) => ['Protege al tirador', `Junto a ${w}, deja que el rival entre primero: lo frenan y el tirador pega con calma`],
    split: (w, c) => ['Presiona un costado', `${c} empuja un lado y ${w} el otro: el rival no alcanza a cubrir las dos torres`],
  } satisfies Record<Style, Pair>,
  // Cuando el campeón no es parte del estilo del equipo, pero tampoco lo estorba.
  follow: {
    teamfight: (w) => ['Quédate cerca del grupo', `Pelea junto a ${w}: si todo empieza y estás en una línea lejana, son cuatro contra cinco`],
    poke: (w) => ['Da tiempo para desgastar', `Cuida que nadie llegue hasta ${w}, y pelea cuando el rival ya perdió vida`],
    pick: (w) => ['Muévete con quien atrapa', `Sigue a ${w}: cada baja se cambia por un dragón o una torre`],
    dive: (w, c) => ['Entra en segundo lugar', `El rival gasta su defensa en ${w}, y ${c} llega después con menos riesgo`],
    protect: (w, c) => ['Pelea cerca de tu equipo', `La protección está junto a ${w}: lejos de ahí, ${c} corre más riesgo`],
    split: (w) => ['Aguanta con el resto', `Con ${w} en un costado, no fuerces una pelea de cuatro contra cinco`],
  } satisfies Record<Style, Pair>,
  clash: {
    teamfight: (w, c) => ['No te quedes en un costado', `Tu equipo pelea en grupo con ${w}: si empieza el dragón mientras ${c} empuja lejos, son cuatro contra cinco`],
    poke: (w, c) => ['No entres antes de tiempo', `Tu equipo desgasta de lejos con ${w}: si ${c} entra antes, entra sin apoyo`],
    protect: (w, c) => ['No persigas lejos', `Tu equipo protege con ${w}: si ${c} se va adelante, otro rival llega libre al tirador`],
  } satisfies Partial<Record<Style, Pair>>,
  guarded: (w: string, c: string): Step => ['Pega detrás de tu protección', `Con ${w} cerca, quien se lance sobre ${c} queda frenado: quédate ahí y pega toda la pelea`],
  alone: (c: string): Step => ['Muévete siempre con alguien', `El plan del equipo depende de ${c}: si cae antes de la pelea, nadie más puede hacerlo`],
  noPlan: (c: string): Step => ['Llega antes al dragón', `Tu equipo no tiene un plan marcado: pon visión con ${c} y peleen solo si son más`],
  // Cómo negar lo que quiere el rival.
  deny: {
    teamfight: (w) => ['No pelees en pasillos', `El rival quiere a los cinco juntos, con ${w} al frente: abre espacio o cambia de objetivo`],
    poke: (w) => ['No esperes frente a la torre', `El rival quiere tiempo para desgastar con ${w}: pelea pronto o retírate con vida`],
    pick: (w) => ['No entres solo sin visión', `El rival busca a alguien suelto con ${w}, sobre todo antes de un objetivo`],
    dive: (w) => ['Guarda tu control', `El rival quiere caer sobre los de atrás con ${w}: si frenas esa entrada, quedan en medio de tu equipo`],
    protect: (w) => ['Haz que gasten su protección', `El rival cuida a su tirador con ${w}: retírate y vuelve a pelear antes de que la recuperen`],
    split: (w) => ['Decide quién responde', `El rival presiona los costados con ${w}: si nadie va, pierdes torres sin pelear`],
  } satisfies Record<Style, (who: string) => Step>,
  // Contra un equipo que juega a lo mismo.
  mirror: {
    teamfight: (w) => ['Colócate antes que ellos', `El rival también pelea en grupo, con ${w} al frente: quien llega primero elige cuándo empezar`],
    poke: (w) => ['Esquiva su desgaste', `El rival también pega de lejos, con ${w}: retrocede con cada habilidad suya y responde mientras la recupera`],
  } as Partial<Record<Style, (who: string) => Step>>,
  noControl: (w: string): Step => ['Espera su entrada', `El rival quiere caer sobre los de atrás con ${w}: quédate con tu equipo y respondan cuando ya estén dentro`],
  lanes: { TOP: 'top', MIDDLE: 'mid', BOTTOM: 'bot' },
  gank: (lane: string, a: string, r: string): Step => [`Mira primero ${lane}`, `${a} puede sujetar a ${r}, que tiene poco con que escapar`],
  // Consejo de línea según el matchup y la ventaja de súbditos (`farm`), que pueden ir en sentidos opuestos.
  lane: {
    ahead: (r) => ['Juega agresivo', `El matchup contra ${r} te favorece: pégale cuando vaya por un súbdito y empuja`],
    behind: (r) => ['Ten paciencia', `El matchup contra ${r} te cuesta: cede algún súbdito y pelea cerca de tu torre`],
    even: (r) => ['Elige bien cada golpe', `La línea contra ${r} es pareja: pelea cuando gaste una habilidad importante`],
    farmAhead: (r) => ['Castiga cada último golpe', `Sueles sacarle súbditos a ${r}: vuelve a base primero, con mejor ítem`],
    farmBehind: (r) => ['Asegura los súbditos cerca de tu torre', `Sueles ir por detrás contra ${r}: no pelees por los demás`],
    farmAheadHard: (r) => ['Junta oro sin alargar duelos', `Sueles sacarle súbditos a ${r}, aunque el matchup no te favorece`],
    farmBehindFine: (r) => ['No fuerces la línea', `Sueles ir por detrás en súbditos contra ${r}, aunque el matchup no es malo: llega entero a las peleas`],
  } satisfies LaneTexts,
  duo: {
    ahead: (r) => ['Toma los arbustos', `El matchup contra ${r} te favorece: cada retirada suya es oro para tu tirador`],
    behind: (r) => ['Juega detrás de tus súbditos', `El matchup contra ${r} te cuesta: que tu tirador farmee tranquilo ya es ganar`],
    even: (r) => ['Controla la visión del río', `La línea contra ${r} es pareja: pelea cuando gaste una habilidad importante`],
    farmAhead: (r) => ['Mantén los arbustos', `Tu línea suele ir por delante en súbditos contra ${r}: usa esa prioridad para poner visión`],
    farmBehind: (r) => ['Cuida a tu tirador', `Tu línea suele ir por detrás en súbditos contra ${r}: que farmee cerca de la torre`],
    farmAheadHard: (r) => ['Toma visión y evita peleas largas', `Tu línea suele ir por delante en súbditos contra ${r}, aunque el matchup no te favorece`],
    farmBehindFine: (r) => ['Espera su error', `Tu línea suele ir por detrás en súbditos contra ${r}, aunque el matchup no es malo`],
  } satisfies LaneTexts,
  gankRisk: (j: string): Step => ['Pon visión antes de empujar', `${j} entra con fuerza y te cuesta escapar`],
  surviveEarly: (w: string, c: string): Step => ['No regales bajas', `Es el momento fuerte de ${w}: ${c} solo tiene que llegar a su late`],
  matchEarly: (w: string, c: string): Step => ['Responde a sus peleas', `Es el momento fuerte de ${w}, pero también el de ${c}`],
  pushEarly: (w: string): Step => ['Busca peleas ya', `Con ${w}, este es el mejor momento de tu equipo`],
  joinEarly: (w: string): Step => ['Pelea fuera de tu línea', `Es el mejor momento de ${w}: súmate a sus peleas por los objetivos`],
  surviveMap: (w: string): Step => ['Cuida el resto del mapa', `Es el momento fuerte de ${w}: gana tu línea, pero no pelees lejos de ella`],
  closeEarly: (w: string, c: string): Step => ['No alargues la partida', `El rival escala mejor con ${w}, y ${c} pierde fuerza: convierte cada ventaja en torres`],
  matchLate: (w: string, c: string): Step => ['No hay prisa', `El rival escala con ${w}, pero ${c} también llega fuerte`],
  waitLate: (w: string): Step => ['No fuerces peleas dudosas', `El tiempo juega a favor: con ${w}, tu equipo rinde más ahora`],
  bridgeLate: (w: string, c: string): Step => ['Da paso a quien escala', `Es el momento de ${w}: ${c} abre espacio en vez de buscar la baja`],
  guard: (c: string, w: string, t: string, control: boolean): Step => ['Cuida a quien más pega', `No te separes de ${w}: guarda ${control ? 'el control' : 'la protección'} de ${c} para cuando entre ${t}`],
  stay: (c: string, w: string): Step => ['Quédate junto a quien más pega', `Guarda la ayuda de ${c} para cuando ataquen a ${w}`],
  open: (c: string, t: string): Step => ['Abre tú la pelea', `Entra con ${c} sobre ${t} si queda a tu alcance, y solo con tu equipo cerca`],
  reach: (c: string, t: string): Step => ['Busca su daño de atrás', `Es ${t}: espera a que gasten su control antes de entrar con ${c}`],
  beware: (c: string, t: string): Step => ['Pega desde el fondo', `${c} aguanta poco: no avances hasta que ${t} gaste su entrada`],
  front: (c: string, w: string): Step => ['Ponte delante', `${c} recibe los golpes por ${w}: no persigas a nadie lejos de tu equipo`],
  steady: (c: string, t: string): Step => ['Pega a quien tengas más cerca', `Cambia a ${t} en cuanto quede a tu alcance, sin exponer a ${c}`],
  junglePrio: (w: string): Step => ['Invade y pelea los objetivos', `${w} ganan prioridad en sus líneas y llegan antes`],
  junglePrioHard: (w: string, r: string): Step => ['Pelea los objetivos sin invadir', `${w} llegan antes al río: úsalo para el dragón y no para entrar a la jungla de ${r}`],
  junglePrioOne: (w: string): Step => ['Juega hacia donde hay prioridad', `${w} limpia rápido su línea y llega primero: pelea los objetivos de ese lado`],
  jungleNoPrio: ['Juega de tu lado del mapa', 'Ninguna línea tiene prioridad clara: invadir es arriesgado'] as Step,
  midPrio: (c: string, j: string): Step => ['Limpia la oleada y muévete', `${c} lo hace rápido, y así ${j} llega primero al río`],
  invades: (c: string, v: string, r: string, rv: string): Step => ['Roba monstruos', `${c} se lleva ${v} de la jungla rival por partida, contra ${rv} de ${r}`],
  sneaks: (c: string, v: string, r: string): Step => ['Roba sin que te vean', `${c} se lleva ${v} monstruos rivales por partida, pero ninguna línea llega a ayudar: entra cuando ${r} esté en otro lado`],
  holdsInvade: (r: string, v: string, c: string): Step => ['Defiende tu jungla', `${r} roba ${v} monstruos por partida, pero ${c} gana más duelos`],
  losesInvade: (r: string, v: string, c: string): Step => ['Pide ayuda antes de responder', `${r} roba ${v} monstruos por partida, y ${c} pierde el duelo`],
  interrupts: (c: string, w: string): Step => ['Interrumpe a quien canaliza', `Un control de ${c} corta lo que canaliza ${w}`],
  interrupted: (w: string, c: string): Step => ['Espera antes de canalizar', `${w} pueden cortar a ${c}: deja que gasten su control primero`],
  splits: (c: string): Step => ['Presiona un costado', `${c} obliga a un rival a responder, y tu equipo pelea contra uno menos`],
};

export const OFF_ROLE_TITLE = 'Fuera de su rol';
export const OFF_ROLE_TEXT = 'Casi no se juega aquí, y rinde peor.';
export const OFF_ROLE_GUESS = 'Casi no se juega aquí: es una estimación con pocos datos.';
export const SAMPLE_TEXT = 'Muestra baja: pocos datos de este campeón en este rol';
export const NEUTRAL_TEXT = 'Pick neutro: ningún factor pesa mucho a favor ni en contra';

export const JUNGLE_TEXTS: Record<JungleStat, { name: string; detail: string }> = {
  clear: { name: 'Clear', detail: 'farm de la jungla al minuto 10' },
  ganks: { name: 'Gankeo', detail: 'asesinatos tempranos a otras líneas' },
  duels: { name: 'Pelea', detail: 'asesinatos en solitario' },
  presence: { name: 'Presencia', detail: 'participación en asesinatos' },
  objectives: { name: 'Objetivos', detail: 'dragones, heraldo, larvas y barón' },
  invade: { name: 'Invasión', detail: 'monstruos robados al rival' },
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
      mobility: 'Movilidad', healing: 'Curación', split: 'Presión en solitario',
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
    place: 'Tu lugar',
    side: 'Tu equipo',
    role: 'Tu rol',
    empty: 'vacío',
    ban: (n: number) => `Ban ${n}`,
    ofTeam: (team: string) => `del ${team.toLowerCase()}`,
    remove: (name: string) => `Quitar a ${name}`,
    pickSlot: 'Toca un lugar para elegir su campeón.',
    complete: 'Toca un lugar si quieres cambiarlo.',
    ready: 'Draft listo',
    fill: 'Completar al azar',
    clear: 'Vaciar',
    left: (n: number) => (n === 1 ? 'Falta 1 lugar' : `Faltan ${n} lugares`),
    copy: 'Copiar enlace',
    copied: 'Enlace copiado',
    copyFallback: 'Copia este enlace:',
    badLink: 'El enlace está incompleto o ya no es válido.',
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
  outOf: 'de 5',
  verdict: (grade: number) =>
    grade >= 5 ? 'Encaje perfecto' : grade >= 4.5 ? 'Encaje excelente' : grade >= 3.5 ? 'Buen encaje' : grade >= 2 ? 'Encaje discutible' : 'Otros encajaban mucho mejor',
  bestAvailable: 'Era el mejor disponible: nadie encajaba perfecto.',
  noPerfect: (grade: string) => `Nadie encajaba perfecto: el mejor llegaba a ${grade}.`,
  whyTitle: 'Por qué',
  bestTitle: 'Qué convenía fijar',
  bestPick: 'El mejor',
  bestInPool: 'Lo mejor de tu pool',
  compare: {
    search: 'Comparar con otro campeón',
    results: 'Campeones para comparar',
    none: 'Nadie libre con ese nombre: puede estar baneado o ya elegido.',
    shown: 'Ese campeón ya se muestra aquí.',
    offRole: 'fuera de rol',
    label: (offRole: boolean) => (offRole ? 'Comparado, fuera de rol' : 'Comparado'),
    even: (a: string, b: string) => `${joinList([a, b])} encajan casi igual en este draft.`,
    reset: 'Volver al mejor',
    close: 'Quitar comparación',
  },
  lineupsTitle: 'El draft',
  planTitle: 'Plan de partida',
  planAlly: 'Tu equipo',
  planEnemy: 'Rival',
  planNone: 'Sin estilo claro',
  planPhases: 'Qué hacer en cada fase',
  planKey: 'Campeones clave',
  planMeasured: 'La barra compara cómo rinde cada equipo en partidas cortas, medias y largas.',
  planTheory: 'La barra compara el escalado de cada campeón.',
  planEdge: (lead: number) => {
    const size = Math.abs(lead);
    if (size < 2) return 'Parejo';
    return `${size < 4 ? 'Leve ventaja' : 'Ventaja'} ${lead > 0 ? 'tuya' : 'rival'}`;
  },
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
  winrateShort: (p: string, strength: string) => `${p} %, ${strength.toLowerCase()}`,
  // Por separado de la nota: qué tan bien le va al campeón en general.
  strength: (winrate: number) =>
    winrate >= 51.5 ? 'Muy fuerte' : winrate >= 50.5 ? 'Fuerte' : winrate > 49.5 ? 'Promedio' : winrate > 48.5 ? 'Flojo' : 'Muy flojo',
  strengthNote: 'El 5 es un encaje perfecto. El porcentaje es su winrate en el rol, y no cuenta para la nota.',
  pros: 'A favor',
  pointsNote: 'El número es lo que suma o resta cada razón, en puntos de winrate. Las que no llevan número son consejos. Toca una habilidad o un ítem para ver qué hace.',
  cons: 'En contra',
  items: {
    title: 'Qué armar',
    innate: 'Ya lo trae en su kit',
    builds: 'suele armar',
    source: {
      heal: { self: 'se cura con', team: 'cura a su equipo con' },
      shield: { self: 'se pone un escudo con', team: 'da escudos a su equipo con' },
    } satisfies Record<Effect, Record<'self' | 'team', string>>,
    against: 'Contra',
    rate: (n: number, cut: boolean) => (cut ? `Arma un cortacuras en el ${n} % de sus partidas` : `Lo arma en el ${n} % de sus partidas`),
    cats: {
      antiHeal: 'Cortacuras', shieldBreak: 'Cortaescudos', armorPen: 'Penetración de armadura', magicPen: 'Penetración mágica',
      percentHp: 'Daño por % de vida', armor: 'Armadura', magicResist: 'Resistencia mágica',
      lifesteal: 'Robo de vida', shield: 'Escudo',
    } satisfies Record<ItemCat, string>,
    onlyOne: 'No se puede llevar junto con',
    allyCuts: (who: string) => `${who} ya suele llevar un cortacuras, y las Heridas Graves no se suman.`,
    better: {
      cut: '. Aquí rinde más este: se curan más de lo que aguantan.',
      pen: '. Aquí rinde más este: aguantan más de lo que se curan.',
    },
    // Por id de ítem, con el efecto que tiene en 16.24; los demás usan el texto de su categoría.
    byItem: {
      3033: 'Su daño físico deja Heridas Graves y además ignora parte de su armadura.',
      3036: 'Pega más cuanta más vida extra tiene el rival, e ignora parte de su armadura.',
      3071: 'Cada golpe le baja la armadura al rival, y eso lo aprovecha todo aliado AD.',
      3075: 'Deja Heridas Graves a quien te pega con ataques básicos: si se cura golpeándote, se cura menos.',
      3076: 'Por 800 de oro ya deja Heridas Graves a quien te pega con ataques básicos.',
      3123: 'Por 800 de oro, su daño físico ya deja Heridas Graves: se curan menos.',
      3153: 'Cada ataque básico quita parte de la vida actual: rinde más contra quien tiene mucha.',
      3165: 'Su daño mágico deja Heridas Graves: se curan menos.',
      3916: 'Por 800 de oro, su daño mágico ya deja Heridas Graves: se curan menos.',
      6653: 'Las habilidades queman según la vida máxima: a un tanque le duele más que a nadie.',
      6695: 'Reduce los escudos que ya tienen puestos y los que reciben después.',
      8010: 'Su daño baja la resistencia mágica del rival, y cada golpe siguiente entra mejor.',
    } as Record<string, string | undefined>,
    byCat: {
      antiHeal: 'Hace que cada curación rival rinda menos.',
      shieldBreak: 'Reduce los escudos rivales.',
      armorPen: 'Ignora parte de su armadura, que es lo que los hace aguantar.',
      magicPen: 'Ignora parte de su resistencia mágica, que es lo que los hace aguantar.',
      percentHp: 'Pega según la vida del rival: rinde más contra quien tiene mucha.',
      armor: 'La mayor parte de su daño es AD: la armadura es la resistencia que más te rinde.',
      magicResist: 'La mayor parte de su daño es AP: la resistencia mágica es la que más te rinde.',
    } satisfies Partial<Record<ItemCat, string>> as Partial<Record<ItemCat, string>>,
    how: {
      area: (n: number) => (n > 1 ? ' lo aplican a varios a la vez.' : ' lo aplica a varios a la vez.'),
      far: (n: number) => (n > 1 ? ' lo aplican desde lejos, antes de entrar.' : ' lo aplica desde lejos, antes de entrar.'),
      repeat: () => ' pega seguido y mantiene el efecto activo.',
      attacks: () => 'Sus ataques básicos lo mantienen sobre un solo objetivo.',
    } satisfies Record<How, (n: number) => string>,
  },
  runes: {
    title: 'Qué runas y hechizos llevar',
    with: 'Con',
    instead: (name: string) => `En lugar de ${name}, la que suele ir ahí.`,
    wins: (gain: number, name: string) => `Con ella gana ${tenths(gain)} puntos más de winrate que con ${name}, la que suele ir ahí.`,
    rate: (n: number) => `Lleva esta runa clave en el ${n} % de sus partidas`,
    spells: ([a, b]: string[]) => `${a} ${/^[ií]/i.test(b!) ? 'e' : 'y'} ${b}`,
    spellsRate: (n: number) => `Los lleva en el ${n} % de sus partidas`,
    spellsWin: (gain: number, other: string) => `Con ellos gana ${tenths(gain)} puntos más de winrate que con ${other}, los que más lleva.`,
    // Por id de runa: qué hace en 16.24. Las de `asks` dicen por qué la pide el draft. Revisar en cada parche.
    does: {
      8005: 'Tres ataques básicos seguidos al mismo rival hacen daño extra, y desde ahí todo lo que pegas sube un 8 %.',
      8008: 'Cada ataque básico acelera el siguiente: cuanto más dura la pelea, más pegas.',
      8010: 'Mientras sigues pegando ganas daño y, al llegar al máximo, te curas.',
      8021: 'Cada cierto tiempo, un ataque básico te cura y te da velocidad.',
      8112: 'Golpear tres veces seguidas suelta daño extra: necesitas un combo más corto para matar.',
      8128: 'Remata a quien está por debajo de la mitad de vida, y cada alma la hace pegar más el resto de la partida.',
      9923: 'Tus tres primeros ataques básicos salen mucho más rápido: casi todo tu daño entra al principio.',
      8214: 'Cada golpe tuyo suma algo de daño, y cada ayuda a un aliado, un escudo.',
      8229: 'Cada habilidad que aciertas deja caer un cometa: castiga desde lejos.',
      8230: 'Si quitas un buen trozo de vida en poco tiempo, ganas mucha velocidad: pegas y te vas.',
      8992: 'Tus habilidades dejan al rival ardiendo, y arde más cuanto más lo mantienes.',
      8437: 'Cada pocos segundos de pelea, un ataque básico pega según tu vida, te cura y te da vida para siempre.',
      8439: 'Al inmovilizar a alguien ganas mucha resistencia por un momento: puedes entrar primero sin caer.',
      8465: 'Cuando le pegan al aliado que tienes al lado, los dos reciben un escudo.',
      8351: 'Al inmovilizar a alguien dejas zonas heladas que frenan a quien las pisa.',
      8360: 'Cambias tus hechizos de invocador durante la partida, según lo que pida cada momento.',
      8369: 'Si pegas tú primero, haces más daño unos segundos y ganas oro.',
      8014: 'Haces más daño a quien está por debajo del 40 % de vida.',
      8017: 'Haces más daño a quien tiene más del 60 % de la vida.',
      8444: 'Después de cada golpe te devuelve parte de la vida que te falta.',
      8473: 'Debilita los tres golpes que siguen al primero, justo donde está el daño de un combo.',
      8242: 'Te da resistencias mientras te tienen controlado y un poco después.',
      8237: 'Suma daño desde el primer nivel: sirve para sacar ventaja pronto.',
      8236: 'Te da daño cada 10 minutos, y cada vez más.',
      8232: 'En el río te mueves más rápido y pegas más: sirve para pelear por los objetivos.',
      8299: 'Haces más daño cuando te queda poca vida: premia aguantar la pelea hasta el final.',
      9101: 'Cada súbdito o rival que matas te cura un poco: aguantas más en línea.',
      9111: 'Cada derribo te devuelve vida y te da oro: sales vivo de peleas que quedaban justas.',
      8009: 'Dañar a un rival te devuelve maná o energía, y cada derribo mucho más.',
      9104: 'Ganas velocidad de ataque con cada derribo y cada súbdito, para toda la partida.',
      9105: 'Tus habilidades básicas vuelven antes cuanto más matas, para toda la partida.',
      9103: 'Ganas robo de vida con cada derribo y cada súbdito; empieza lenta y rinde más tarde.',
      8126: 'Haces daño extra a quien está frenado o inmovilizado.',
      8139: 'Dañar a un rival te cura un poco: ayuda a aguantar la línea.',
      8143: 'Haces daño extra justo después de saltar, usar Destello o salir de la invisibilidad.',
      8137: 'Te avisa de centinelas rivales que tu equipo todavía no vio.',
      8140: 'Tu baratija vuelve antes con cada derribo: más visión cuanto más avanza la partida.',
      8141: 'Tus centinelas en la jungla rival aguantan un golpe más y duran más.',
      8135: 'Te da oro la primera vez que derribas a cada rival.',
      8105: 'Te mueves más rápido fuera de combate por cada rival distinto que derribas: llegas antes a todos lados.',
      8106: 'Tu definitiva vuelve antes por cada rival distinto que derribas.',
      8306: 'Mientras Destello no está listo, te deja cruzar una pared tras canalizar 2 segundos.',
      8304: 'Te regala unas botas algo más rápidas a los 12 minutos: ese oro va a tu primer ítem.',
      8321: 'Te devuelve parte del oro de cada ítem legendario: el siguiente llega antes.',
      8313: 'Te da un elixir gratis a los niveles 3, 6 y 9.',
      8352: 'Tus pociones curan una buena parte al instante: ganas intercambios que quedaban justos.',
      8345: 'Tres galletas gratis en los primeros 6 minutos: curan y suben tu vida máxima.',
      8347: 'Tus hechizos de invocador y las activas de tus ítems vuelven antes.',
      8410: 'Corres más rápido hacia los rivales frenados, sobre todo si los frenaste tú.',
      8316: 'Te da un poco de todo por armar ítems con estadísticas distintas.',
      8446: 'Un golpe cargado le quita mucha vida a la torre: convierte la ventaja de línea en placas.',
      8463: 'Frenar a un rival te cura a ti y al aliado cercano con menos vida.',
      8401: 'Cada escudo que recibes refuerza tu siguiente ataque básico.',
      8429: 'A los 12 minutos te da armadura y resistencia mágica: rinde en las peleas, no en la línea.',
      8451: 'Tu vida máxima crece con cada súbdito o monstruo que muere cerca.',
      8453: 'Tus curaciones y escudos rinden más, sobre todo en quien está por morir.',
      8224: 'Tu definitiva pega, cura o escuda más.',
      8226: 'Cada habilidad que aciertas sube tu maná máximo: después de unos minutos casi no te falta.',
      8275: 'Después de usar un hechizo de invocador corres más rápido y atraviesas unidades.',
      8210: 'Tus habilidades vuelven antes desde el nivel 5, y más después de cada derribo desde el 11.',
      8234: 'Todo lo que te da velocidad rinde más, y siempre te mueves algo más rápido.',
      8233: 'Pegas más mientras tienes más del 70 % de la vida.',
    } as Record<string, string | undefined>,
    asks: {
      8010: 'Aguantan mucho: la pelea dura lo suficiente para llegar al máximo.',
      8008: 'Aguantan mucho: te dan tiempo de acumularla entera.',
      8992: 'Aguantan mucho, y una pelea larga la deja quemar entera.',
      8112: 'Aguantan poco: un solo combo los deja fuera.',
      8128: 'Aguantan poco y bajan de la mitad de vida enseguida.',
      8021: 'En línea te van a desgastar desde lejos: esa curación te deja quedarte.',
      8230: 'Se te van a echar encima: con esa velocidad te escapas.',
      8465: 'Se van a echar encima de tu equipo: el escudo llega justo cuando entran.',
      8437: 'En línea vas a pelear de cerca, y ahí la activas una y otra vez.',
      8229: 'En línea hay poca movilidad enfrente: el cometa acierta más.',
      8014: 'Casi todos aguantan poco: bajan rápido y solo falta rematarlos.',
      8017: 'Aguantan mucho: tardan en perder vida.',
      8444: 'En línea te van a desgastar desde lejos, golpe a golpe.',
      8473: 'En línea te van a buscar con un combo rápido.',
      8242: 'Traen muchos controles: vas a pasar parte de la pelea sin poder moverte.',
      8237: 'Su equipo crece con los minutos: conviene sacar la ventaja antes.',
      8236: 'Tu equipo rinde mejor tarde: les conviene alargar la partida.',
    } as Record<string, string | undefined>,
  },
  ability: (key: string, name: string) => `${key}, ${name}`,
  // Ficha de un ítem o una habilidad
  info: {
    loading: 'Cargando…',
    error: 'No se pudo cargar. Vuelve a intentarlo.',
    item: (name: string) => `Ver ${name}`,
    ability: (key: string, champ: string) => (key === 'P' ? `Pasiva de ${champ}` : `${key} de ${champ}`),
    active: (name: string) => `Activa: ${name}`,
    cooldown: 'Enfriamiento',
    seconds: (n: string) => `${n} s`,
    cost: 'Costo',
    from: 'Se arma con',
    recipe: 'Unirlos',
    into: 'Se convierte en',
    buy: 'Compra',
    sell: 'Venta',
    gold: (n: number) => `${n} de oro`,
  },
  ranking: 'Los que mejor encajan',
  more: 'Ver más',
  rankWhy: 'Ver por qué',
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
