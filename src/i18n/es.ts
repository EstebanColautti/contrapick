import type { ItemCat, JungleStat, Role } from '../shared/types';
import type { AiHit, Trait } from '../engine/ai';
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

// x: campeón, p: porcentaje con signo, slight: diferencia tan chica que puede ser azar
type StatText = (x: string, slight: boolean) => string;
export const STAT_TEXTS: Record<'lane' | 'vs' | 'syn', { good: StatText; bad: StatText }> = {
  lane: {
    good: (x, slight) => (slight ? `Leve ventaja contra ${x}` : `Buen matchup contra ${x}`),
    bad: (x, slight) => `${slight ? 'Leve desventaja' : 'Mal matchup'} contra ${x}`,
  },
  vs: {
    good: (x, slight) => `Le va ${slight ? 'algo mejor' : 'bien'} contra ${x}`,
    bad: (x, slight) => `Le cuesta ${slight ? 'un poco ' : ''}contra ${x}`,
  },
  syn: {
    good: (x, slight) => `${slight ? 'Leve' : 'Buena'} sinergia con ${x}`,
    bad: (x, slight) => `${slight ? 'Combina algo peor' : 'Mala sinergia'} con ${x}`,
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
// las reglas contra el enemigo (`counters`) tienen uno solo, salvo el dive y el poke.
// `who`: los campeones del draft que activan la regla, o '' si no se pueden nombrar. En engage y peel, el único aliado que ya lo hace.
// `hybrid`: el candidato pega físico y mágico a la vez.
export const RULE_TEXTS: Record<RuleId, (v: { x: string; d: string; fixes: boolean; who: string; hybrid?: boolean; via?: 'true' | 'percent' }) => string> = {
  dmgBalance: ({ d, fixes, who, hybrid }) => (fixes
    ? (hybrid
      ? (who ? `Su daño mixto compensa a ${who}, que pegan ${d}: no alcanza una sola resistencia` : 'Su daño mixto no deja al rival cubrirse con una sola resistencia')
      : who ? `Equilibra el daño: ${who} pegan ${d}` : `Equilibra el daño: tu equipo pegaba sobre todo ${d}`)
    : (who ? `Con ${who}, la mayor parte del daño queda ${d}: al rival le rinde mucho una sola resistencia` : `El equipo queda con la mayor parte del daño ${d}, fácil de contrarrestar con ítems`)),
  frontline: ({ fixes, who }) => (fixes
    ? (who ? `Será la primera línea que le faltaba a ${who}` : 'Será la primera línea que el equipo no tenía')
    : (who ? `El equipo queda sin primera línea contra ${who}` : 'El equipo queda sin primera línea')),
  engage: ({ fixes, who }) => (fixes
    ? 'Abre las peleas, algo que nadie más del equipo hace'
    : (who ? `Solo ${who} puede abrir las peleas` : 'El equipo queda sin forma de iniciar peleas')),
  peel: ({ x, fixes, who }) => (fixes
    ? `Protege a ${x}, que necesita peel`
    : (who ? `Solo ${who} protege a ${x}` : `${x} queda sin protección`)),
  enemyDmg: ({ d, who }) => (who ? `${who} pegan casi todo ${d}: su resistencia rinde más` : `El enemigo tiene casi todo daño ${d}: su resistencia rinde más`),
  enemyHeal: ({ who }) => (who ? `Corta la curación de ${who}` : 'Corta la curación, que el enemigo tiene de sobra'),
  enemyShields: ({ who }) => (who ? `Rompe los escudos de ${who}` : 'Rompe los escudos, que el enemigo tiene de sobra'),
  enemyTanks: ({ who, via }) => (via === 'percent'
    ? (who ? `Suele armar daño por % de vida, que castiga a ${who}` : 'Suele armar daño por % de vida, que castiga a los tanques enemigos')
    : who ? `Su daño verdadero atraviesa a ${who}` : 'Su daño verdadero castiga a los tanques enemigos'),
  enemyDive: ({ who, fixes }) => (fixes
    ? (who ? `Frena a ${who} cuando se lanzan sobre tu equipo` : 'Protege a tu equipo del dive enemigo')
    : (who ? `No protege a los tuyos cuando ${who} se lanzan` : 'No protege a los tuyos del dive enemigo')),
  enemyPoke: ({ who, fixes }) => (fixes
    ? (who ? `Llega rápido sobre ${who} y corta su poke` : 'Puede entrar rápido y castigar el poke enemigo')
    : (who ? `Le cuesta entrar sobre ${who}, que desgastan de lejos` : 'Le cuesta entrar sobre quien desgasta de lejos')),
};

// El porqué de cada razón: una frase que acompaña a la línea, sin repetirla. d: AD/AP, who: como en RULE_TEXTS.
const resist = (d: string) => (d === 'AD' ? 'armadura' : 'resistencia mágica');
export const RULE_WHY: Record<RuleId, (good: boolean, d: string, who?: string) => string> = {
  dmgBalance: (good, d) => (good
    ? 'Con dos tipos de daño, cada ítem defensivo del rival cubre solo a una parte del equipo.'
    : `Cada compra de ${resist(d)} frena a casi todo tu equipo a la vez, y con dos o tres ítems hasta los frágiles aguantan.`),
  frontline: (good) => (good
    ? 'El rival tiene que pasar por ahí o rodearlo, y mientras tanto los demás pegan sin riesgo.'
    : 'Cuando el rival avanza, todos retroceden a la vez y dejan de pegar. Mejor atrapar a alguien solo que pelear de frente.'),
  engage: (good, _, who) => (good
    ? 'Quien empieza elige el momento y el blanco, y así un rival mal colocado lo paga.'
    : who ? `Si ${who} cae o está lejos, la pelea empieza cuando el rival quiera. Vayan juntos a cada objetivo.`
    : 'Solo se pelea cuando el rival quiere, y nadie castiga a quien se coloca mal. Mejor esperar su entrada y responder.'),
  peel: (good, _, who) => (good
    ? 'Cuanto más vive, más daño hace: apartar a quien se le acerca vale tanto como matar.'
    : who ? `Cuando ${who} ya gastó sus habilidades, nadie más aparta a quien llega. Conviene pelear sin separarse.`
    : 'Basta que un rival llegue una vez para apagar casi todo el daño, así que tendrá que pegar desde más atrás.'),
  enemyDmg: (_, d) => `Con ${resist(d)} temprana ya se cubre de casi todo el equipo rival.`,
  enemyHeal: () => 'Sin ese corte, el daño del principio de la pelea se borra solo.',
  enemyShields: () => 'Los escudos tapan justo el momento de matar: sin ellos, la ráfaga del equipo vuelve a contar.',
  enemyTanks: () => 'El daño normal se queda corto contra tanta vida y resistencia, y la pelea larga les conviene a ellos.',
  enemyDive: (good) => (good
    ? 'Viven de llegar a tu retaguardia: si la entrada no mata, quedan solos en medio de tu equipo.'
    : 'Los de atrás tendrán que cubrirse solos: pelea agrupado y guarda un escape para esa primera entrada.'),
  enemyPoke: (good) => (good
    ? 'Quieren pelear cuando ya estés a media vida: entrar pronto les quita ese tiempo.'
    : 'Cada segundo de espera cuesta vida: busca el flanco o deja el objetivo antes de que te desgasten.'),
};
export const OFF_ROLE_WHY = 'Suele llegar tarde a sus ítems y niveles clave, y deja sin hacer lo que el equipo espera de ese puesto.';

// Por qué `a` saca ventaja sobre `b`; se usa en los dos sentidos.
type Duo = (a: string, b: string) => string;
export const EDGE_TEXTS = {
  lock: (a, b) => `${a} tiene mucho control y ${b} poco con que escapar: un acierto basta para recibir todo el daño.`,
  reach: (a, b) => `${a} se lanza encima y ${b} necesita distancia: al cerrarse el espacio, ${b} deja de rendir.`,
  burst: (a, b) => `${a} junta su daño en un instante y ${b} aguanta poco: puede acabar antes de que responda.`,
  outlast: (a, b) => `${a} recupera vida al pelear, y borra el desgaste con el que ${b} quiere ganar.`,
  soak: (a, b) => `${a} aguanta la ráfaga de ${b}, que después se queda sin nada mientras recarga.`,
  shut: (a, b) => `${a} protege bien a los suyos, y ${b} vive de entrar a buscarlos.`,
  early: (a, b) => `${a} es fuerte pronto y ${b} necesita tiempo: los primeros niveles deciden mucho.`,
  slip: (a, b) => `${a} se mueve con facilidad y ${b} casi no: ${a} elige cuándo empieza y termina cada intercambio.`,
  cut: (a, b) => `${a} tiene control para cortar lo que ${b} canaliza: ${b} tiene que esperar a que lo gaste.`,
  kite: (a, b) => `${a} pega de lejos y ${b} tiene que acercarse para pegar: recibe varios golpes antes de dar el primero.`,
  wear: (a, b) => `${a} desgasta de lejos y ${b} tiene poco con que recuperarse: llega a la pelea con menos margen de error.`,
  outscale: (a, b) => `${a} crece con el tiempo y ${b} rinde más al principio: si la partida se alarga, el tiempo juega para ${a}.`,
} satisfies Record<string, Duo>;

// Una jugada imaginada que muestra por qué dos aliados se ayudan o se estorban. v: un rival de este draft.
type Scene = (a: string, b: string, v: string) => string;
export const PAIR_TEXTS = {
  setup: (a, b, v) => `Imagina la pelea por el dragón: ${a} entra y sujeta a ${v}, y ${b} descarga todo sobre un blanco quieto. Sin esa entrada, tendría que acertar en movimiento.`,
  guard: (a, b, v) => `Imagina que ${v} se lanza sobre ${b}: ${a} corta esa entrada, y ${b} sigue pegando en vez de correr.`,
  wall: (a, b, v) => `Imagina un pasillo de la jungla: ${a} va delante y ${v} gasta ahí sus habilidades. ${b} pega desde atrás con vida completa.`,
  dive: (a, b, v) => `Imagina que ${a} y ${b} entran por dos lados sobre ${v}: el rival frena a uno, y el otro llega igual.`,
  escort: (a, b, v) => `Imagina que ${b} salta sobre ${v}: el escudo de ${a} absorbe la respuesta, y ${b} tiene tiempo de matar y salir.`,
  chain: (a, b, v) => `Imagina que ${a} atrapa a ${v} en el río: cuando está por soltarse, ${b} encadena su control y ya no llega a responder.`,
  siege: (a, b, v) => `Imagina el asedio a una torre: ${a} y ${b} desgastan de lejos a ${v}, que tiene que irse o pelear a media vida.`,
  rush: (a, b, v) => `Imagina el primer dragón: ${a} y ${b} ya pegan fuerte cuando ${v} todavía junta oro, y pueden forzar la pelea.`,
  catch: (a, b, v) => `Imagina que ${a} acierta su control sobre ${v}: ${b} aprovecha para pegarle mientras no se mueve, y ${v} sale con poca vida o no sale.`,
  pincer: (a, b, v) => `Imagina que ${v} guarda su defensa para cuando entre ${a}: mientras tanto, ${b} pega de lejos con calma. Si la gasta antes, ${a} tiene el camino libre.`,
  side: (a, b, v) => `Imagina que ${a} empuja solo una línea lateral: alguien tiene que ir a pararlo, y ${b} pelea contra ${v} con un rival menos.`,
  twoTypes: (a, b, v) => `Imagina que ${v} compra armadura por ${a}: el daño AP de ${b} le entra igual. Para cubrirse de los dos necesita más ítems y más tiempo.`,
  noWall: (a, b, v) => `Imagina que ${v} entra de golpe: ni ${a} ni ${b} aguantan, los dos retroceden y nadie cubre al otro.`,
  slow: (a, b, v) => `Imagina que ${v} fuerza el primer dragón: a ${a} y ${b} todavía les faltan ítems, y toca ceder o pelear en desventaja.`,
  tempo: (a, b, v) => `Imagina que ${a} entra sobre ${v} con toda su vida: ${b} necesitaba desgastar antes, y la pelea empieza sin ese daño.`,
  leave: (a, b, v) => `Imagina una pelea en mid: ${a} se va a la retaguardia rival y ${b} queda sin nadie cerca cuando llega ${v}.`,
  blunt: (a, b, v) => `Imagina una pelea larga: ${a} y ${b} aguantan mucho, pero ninguno remata, y ${v} sigue pegando sin presión.`,
  waiting: (a, b, v) => `Imagina que ${v} se coloca mal cerca del barón: ni ${a} ni ${b} tienen cómo entrar con seguridad, y el error no le cuesta nada.`,
  kited: (a, b, v) => `Imagina una pelea en campo abierto: ${a} y ${b} tienen que acercarse para pegar, y ${v} retrocede mientras los golpea a los dos.`,
  crowd: (a, b, v) => `Imagina que ${a} y ${b} entran a la vez sobre ${v}: lo sujetan bien, pero falta quien pegue de forma constante mientras dura.`,
  sameAD: (a, b, v) => `Imagina que ${v} compra armadura: ${a} y ${b} pegan AD, y ese único ítem frena a los dos.`,
  sameAP: (a, b, v) => `Imagina que ${v} compra resistencia mágica: ${a} y ${b} pegan AP, y ese único ítem frena a los dos.`,
} satisfies Record<string, Scene>;
export const PAIR_TRAIT = (x: string, good: boolean) => (good ? `Se complementa con ${x}` : `Puede chocar con ${x}`);
export const SOME_RIVAL = 'un rival';
export const PAIR_UNKNOWN = 'Lo muestran las partidas, aunque ningún rasgo claro de los dos lo explica.';

// Qué tenía el mejor que el pick no.
type GapText = (x: string, d: string) => string;
// Lo aprendido por la IA, según si el campeón tiene el rasgo o le falta: como sujeto y como descripción de otro.
const AI_TRAITS: Record<Trait, { have: [string, string]; lack: [string, string] }> = {
  ap: { have: ['Su daño mágico', 'hace daño mágico'], lack: ['Su daño físico', 'hace daño físico'] },
  engage: { have: ['Su iniciación', 'inicia peleas'], lack: ['Su falta de iniciación', 'apenas inicia peleas'] },
  peel: { have: ['Su protección', 'protege a los suyos'], lack: ['Su poca protección', 'apenas protege a los suyos'] },
  cc: { have: ['Su control', 'tiene mucho control'], lack: ['Su poco control', 'tiene poco control'] },
  frontline: { have: ['Su aguante', 'aguanta al frente'], lack: ['Su fragilidad', 'es frágil'] },
  waveclear: { have: ['Su limpieza de oleadas', 'limpia rápido las oleadas'], lack: ['Su lenta limpieza de oleadas', 'limpia lento las oleadas'] },
  trueDamage: { have: ['Su daño verdadero', 'hace daño verdadero'], lack: ['Su falta de daño verdadero', 'no hace daño verdadero'] },
  poke: { have: ['Su poke', 'desgasta de lejos'], lack: ['Su falta de poke', 'no desgasta de lejos'] },
  dive: { have: ['Su entrada a la línea trasera', 'se lanza a la línea trasera'], lack: ['Su poca entrada a la línea trasera', 'no llega a la línea trasera'] },
  mobility: { have: ['Su movilidad', 'se mueve mucho'], lack: ['Su poca movilidad', 'se mueve poco'] },
  ranged: { have: ['Su ataque a distancia', 'ataca a distancia'], lack: ['Su pelea cuerpo a cuerpo', 'pelea cuerpo a cuerpo'] },
  early: { have: ['Su fuerza temprana', 'es fuerte al principio'], lack: ['Su inicio sin ventaja', 'no destaca al principio'] },
  late: { have: ['Su fuerza al final', 'es fuerte al final'], lack: ['Su final sin ventaja', 'no destaca al final'] },
  burst: { have: ['Su daño de golpe', 'hace el daño de golpe'], lack: ['Su daño repartido', 'no hace el daño de golpe'] },
  utility: { have: ['Su utilidad', 'aporta más utilidad que daño'], lack: ['Su poca utilidad', 'no se centra en la utilidad'] },
};
export const AI_TEXT = (h: AiHit, who: string, good: boolean): string => {
  const own = AI_TRAITS[h.trait][h.high ? 'have' : 'lack'][0];
  const other = AI_TRAITS[h.otherTrait][h.otherHigh ? 'have' : 'lack'][1];
  return `${own} rinde ${good ? 'más' : 'menos'} ${h.ally ? 'junto a' : 'contra'} ${who}, que ${other}`;
};
export const AI_WHOLE = (good: boolean): string => `El conjunto de los diez campeones ${good ? 'le favorece' : 'lo complica'}`;
export const AI_WHY = (games: number): string =>
  `La IA comparó ${games.toLocaleString('es')} partidas. Los puntos suman todo lo que aprendió de los diez campeones juntos.`;

export const GAP_TEXTS = {
  ai: 'encaja mejor según lo que la IA aprendió de las partidas',
  base: 'sí juega este rol',
  baseLess: 'le cuesta menos jugar fuera de su rol',
  summary: (best: string, gap: number, reasons: string, perGrade: number | null) => { // puntos por nota; null si no quedó en 0
    const tenths = (n: number) => n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const why = reasons ? `: ${reasons}` : '';
    return `${best} encajaba ${tenths(gap)} puntos de winrate mejor en este draft${why}.${perGrade === null ? '' : ` Cada ${tenths(perGrade)} puntos de distancia bajan la nota un punto entero, y por eso queda en 0.`}`;
  },
  lane: (x: string) => `sale mejor contra ${x}`,
  vs: (x: string) => `rinde mejor contra ${x}`,
  syn: (x: string) => `combina mejor con ${x}`,
  rules: {
    dmgBalance: () => 'reparte el daño del equipo',
    frontline: () => 'da primera línea',
    engage: () => 'abre las peleas',
    peel: (x) => `protege a ${x}`,
    enemyDmg: (_, d) => `aprovecha la ${resist(d)}`,
    enemyHeal: () => 'corta la curación rival',
    enemyShields: () => 'rompe los escudos rivales',
    enemyTanks: () => 'baja a los tanques rivales',
    enemyDive: () => 'frena a quienes se lanzan encima',
    enemyPoke: () => 'castiga el poke rival',
  } satisfies Record<RuleId, GapText> as Record<RuleId, GapText>,
  // Cuando la distancia es lo que resta el pick, no lo que suma el mejor. x: a quién no protege, o '' si es él mismo.
  less: {
    dmgBalance: (_, d) => `no carga tanto el daño en ${d}`,
    engage: () => 'ayuda más a abrir peleas',
    peel: (x) => (x ? `cuida mejor a ${x}` : 'necesita menos protección'),
    enemyDive: () => 'ayuda más contra quienes se lanzan encima',
    enemyPoke: () => 'llega antes a quienes desgastan de lejos',
  } satisfies Partial<Record<RuleId, GapText>> as Partial<Record<RuleId, GapText>>,
};

export const STYLE_NAMES: Record<Style, string> = {
  teamfight: 'Pelea en grupo', poke: 'Poke y asedio', pick: 'Picks', dive: 'Dive', protect: 'Proteger al tirador', split: 'Split push',
};
export const PHASE_NAMES: Record<Phase, string> = { early: 'Early', mid: 'Mid', late: 'Late' };

type Pair = (who: string, c: string) => string;
type LaneTexts = Record<'ahead' | 'behind' | 'even' | 'farmAhead' | 'farmBehind' | 'farmAheadHard' | 'farmBehindFine', (r: string) => string>;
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
    teamfight: (w, c) => `Pelea junto a ${w}: ${c} suma a esa pelea en grupo. Ejemplo: esperan juntos en el dragón, entran a la vez y nadie pelea solo`,
    poke: (w, c) => `Desgasta de lejos junto a ${w}: ${c} suma alcance al asedio. Ejemplo: frente a una torre, el rival pierde vida sin poder responder y termina cediéndola`,
    pick: (w, c) => `Caza rivales sueltos junto a ${w}: ${c} suma control o daño para rematarlos. Ejemplo: esperan en un arbusto sin visión, cae uno y el objetivo se juega cinco contra cuatro`,
    dive: (w, c) => `Entra a la retaguardia junto a ${w}. Ejemplo: ${c} llega por un lado y el resto por el otro, y el tirador rival no tiene a dónde ir`,
    protect: (w, c) => `Protege al tirador junto a ${w}: ${c} encaja en ese plan. Ejemplo: dejan que el rival entre primero, lo frenan y el tirador pega con calma`,
    split: (w, c) => `Presiona un costado mientras otro lo hace en el opuesto, con ${w}. Ejemplo: ${c} empuja abajo, el rival no alcanza a cubrir las dos torres y una cae`,
  } satisfies Record<Style, Pair>,
  // Cuando el campeón no es parte del estilo del equipo, pero tampoco lo estorba.
  follow: {
    teamfight: (w, c) => `Quédate cerca de ${w}: cuando empiece la pelea, ${c} tiene que estar ahí y no en una línea lejana`,
    poke: (w, c) => `Da tiempo a ${w} para desgastar: ${c} cuida que nadie llegue hasta ahí y pelea cuando el rival ya perdió vida`,
    pick: (w, c) => `Muévete con ${w}: si atrapan a alguien, ${c} llega rápido y la baja se cambia por un dragón o una torre`,
    dive: (w, c) => `Entra justo después de ${w}: el rival gasta su defensa en esa primera entrada y ${c} pega con menos riesgo`,
    protect: (w, c) => `Pelea cerca de ${w}: ahí está la protección del equipo, y lejos de ella ${c} corre más riesgo`,
    split: (w, c) => `Aguanta con el resto mientras presionan el costado con ${w}: ${c} no debe forzar una pelea de cuatro contra cinco`,
  } satisfies Record<Style, Pair>,
  clash: {
    teamfight: (w, c) => `Tu equipo quiere pelear junto con ${w}, y ${c} rinde más solo en un costado. Ejemplo: si empieza la pelea del dragón mientras empuja lejos, son cuatro contra cinco`,
    poke: (w, c) => `Tu equipo desgasta de lejos con ${w}, pero ${c} quiere pelear de cerca. Ejemplo: si entra antes de que el rival pierda vida, entra solo`,
    protect: (w, c) => `Tu equipo juega a proteger con ${w}, y ${c} se lanza adelante sin cubrir a nadie. Ejemplo: mientras persigue a uno, otro rival llega libre al tirador`,
  } satisfies Partial<Record<Style, Pair>>,
  alone: (c: string) => `El plan del equipo depende de ${c}: muévete siempre con un aliado, porque si caes antes de la pelea nadie más puede hacerlo`,
  noPlan: (c: string) => `Tu equipo no tiene un plan marcado: con ${c}, llega antes al dragón, pon visión y pelea solo si son más`,
  // Cómo negar lo que quiere el rival.
  deny: {
    teamfight: (w) => `El rival quiere a los cinco juntos, con ${w} al frente. No pelees en pasillos: abre espacio o cambia el objetivo por otro`,
    poke: (w) => `El rival quiere tiempo para desgastar con ${w}. No te quedes parado frente a la torre: pelea pronto o retírate con vida`,
    pick: (w) => `El rival busca a alguien suelto para ${w}. No entres solo a una zona sin visión, sobre todo antes de un objetivo`,
    dive: (w) => `El rival quiere caer sobre los de atrás con ${w}. Guarda tu control para su entrada: si la frenas, quedan en medio de tu equipo`,
    protect: (w) => `El rival cuida a su tirador con ${w}. Oblígalos a gastar esa protección primero y pelea de nuevo antes de que vuelva`,
    split: (w) => `El rival presiona los costados con ${w}. Decide antes quién responde: si nadie va, pierdes torres sin pelear`,
  } satisfies Record<Style, (who: string) => string>,
  lanes: { TOP: 'top', MIDDLE: 'mid', BOTTOM: 'bot' },
  gank: (lane: string, a: string, r: string) => `Mira primero ${lane}: ${a} puede sujetar a ${r}, que tiene poco con que escapar`,
  // Consejo de línea según el matchup y la ventaja de súbditos (`farm`), que pueden ir en sentidos opuestos.
  lane: {
    ahead: (r) => `Juega agresivo contra ${r}: el matchup te favorece. Pégale cuando vaya por un súbdito y usa la ventaja para empujar`,
    behind: (r) => `Ten paciencia contra ${r}: el matchup te cuesta. Cede algún súbdito, pelea cerca de tu torre y no regales la primera baja`,
    even: (r) => `La línea contra ${r} es pareja: gana quien falle menos. Cambia golpes cuando gaste una habilidad importante`,
    farmAhead: (r) => `Sueles sacarle súbditos a ${r}: castiga cada último golpe y vuelve a base primero, con mejor ítem`,
    farmBehind: (r) => `Sueles ir por detrás en súbditos contra ${r}: asegura los que caen cerca de tu torre y no pelees por los demás`,
    farmAheadHard: (r) => `Sueles sacarle súbditos a ${r}, aunque el matchup no te favorece: junta oro y no alargues los duelos`,
    farmBehindFine: (r) => `Sueles ir por detrás en súbditos contra ${r}, aunque el matchup no es malo: no fuerces y llega entero a las peleas`,
  } satisfies LaneTexts,
  duo: {
    ahead: (r) => `Toma los arbustos y busca pelea contra ${r}: el matchup te favorece, y cada retirada suya es oro para tu tirador`,
    behind: (r) => `Juega detrás de tus súbditos contra ${r}: el matchup te cuesta. Que tu tirador farmee tranquilo ya es ganar`,
    even: (r) => `La línea contra ${r} es pareja: controla la visión del río y pelea cuando gaste una habilidad importante`,
    farmAhead: (r) => `Tu línea suele ir por delante en súbditos contra ${r}: mantén los arbustos y usa esa prioridad para poner visión`,
    farmBehind: (r) => `Tu línea suele ir por detrás en súbditos contra ${r}: cuida a tu tirador mientras farmea cerca de la torre`,
    farmAheadHard: (r) => `Tu línea suele ir por delante en súbditos contra ${r}, aunque el matchup no te favorece: toma visión y evita las peleas largas`,
    farmBehindFine: (r) => `Tu línea suele ir por detrás en súbditos contra ${r}, aunque el matchup no es malo: espera su error en vez de forzar`,
  } satisfies LaneTexts,
  gankRisk: (j: string) => `${j} entra con fuerza y te cuesta escapar: pon visión en el río antes de empujar`,
  surviveEarly: (w: string, c: string) => `El rival es más fuerte ahora (${w}): ${c} solo tiene que llegar a su late sin regalar bajas`,
  matchEarly: (w: string, c: string) => `El rival es fuerte ahora (${w}), pero ${c} también: responde a sus peleas en vez de cederlas`,
  pushEarly: (w: string) => `Busca peleas ya: con ${w}, este es el mejor momento de tu equipo`,
  closeEarly: (w: string, c: string) => `No alargues la partida: el rival escala mejor (${w}) y ${c} pierde fuerza. Convierte cada ventaja en torres`,
  matchLate: (w: string, c: string) => `No hay prisa: el rival escala (${w}), pero ${c} también llega fuerte`,
  waitLate: (w: string, c: string) => `El tiempo juega a favor: con ${w}, tu equipo pega más ahora. ${c} no necesita forzar una pelea dudosa`,
  bridgeLate: (w: string, c: string) => `Da paso a ${w}: su momento es ahora, y ${c} abre espacio en vez de buscar la baja`,
  guard: (c: string, w: string, t: string) => `No te separes de ${w}: guarda el control de ${c} para cuando entre ${t}`,
  open: (c: string, t: string) => `Abre tú la pelea con ${c}, sobre ${t} si queda a tu alcance, y solo cuando tu equipo esté cerca para seguirte`,
  reach: (c: string, t: string) => `Busca a ${t} con ${c}: es quien más daño hace desde atrás. Espera a que gasten su control antes de entrar`,
  beware: (c: string, t: string) => `Cuidado con ${t}: ${c} aguanta poco. Pega desde el fondo y no avances hasta que gaste su entrada`,
  front: (c: string, w: string) => `Ponte delante de ${w}: ${c} recibe los golpes y no debe perseguir a nadie lejos de su equipo`,
  steady: (c: string, t: string) => `Pega a quien tengas más cerca sin exponer a ${c}, y cambia a ${t} apenas quede a tu alcance`,
  junglePrio: (w: string) => `Invade y pelea los primeros objetivos: ${w} ganan prioridad en sus líneas y llegan antes`,
  jungleNoPrio: 'Juega de tu lado del mapa: ninguna línea tiene prioridad clara, e invadir es arriesgado',
  midPrio: (c: string, j: string) => `Limpia la oleada y muévete: ${c} lo hace rápido y deja a ${j} llegar primero al río`,
  invades: (c: string, v: string, r: string, rv: string) => `Roba monstruos: ${c} se lleva ${v} de la jungla rival por partida, contra ${rv} de ${r}`,
  holdsInvade: (r: string, v: string, c: string) => `${r} invade seguido (${v} monstruos de la jungla rival por partida). Defiende la tuya: ${c} gana más duelos`,
  losesInvade: (r: string, v: string, c: string) => `${r} invade seguido (${v} monstruos de la jungla rival por partida) y ${c} pierde el duelo: pide ayuda a tu mid antes de responder`,
  interrupts: (c: string, w: string) => `Guarda un control de ${c} para cortar lo que canaliza ${w}`,
  interrupted: (w: string, c: string) => `Espera a que gasten su control antes de canalizar con ${c}: lo pueden cortar ${w}`,
  splits: (c: string) => `Presiona un costado con ${c}: obliga a un rival a responder y tu equipo pelea contra uno menos`,
};

export const OFF_ROLE_TEXT = 'Casi no se juega en este rol, y ahí rinde peor';
// p: puntos de winrate que resta, sin signo
export const OFF_ROLE_GUESS = 'Casi no se juega en este rol (estimación con pocos datos)';
export const SAMPLE_TEXT = 'Muestra baja: pocos datos de este campeón en este rol';
export const NEUTRAL_TEXT = 'Pick neutro: ningún factor pesa mucho a favor ni en contra';

export const JUNGLE_TEXTS: Record<JungleStat, { name: string; detail: string }> = {
  clear: { name: 'Clear', detail: 'súbditos de jungla al minuto 10' },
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
  bansTitle: 'Bans',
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
    even: (a: string, b: string) => `${a} y ${b} encajan casi igual en este draft.`,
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
  planMeasured: 'La barra compara cómo rinde cada equipo en partidas cortas, medias y largas de solo/duo',
  planTheory: 'La barra compara el escalado de cada campeón',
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
  // Por separado de la nota: qué tan bien le va al campeón en general.
  strength: (winrate: number) =>
    winrate >= 51.5 ? 'Muy fuerte' : winrate >= 50.5 ? 'Fuerte' : winrate > 49.5 ? 'Promedio' : winrate > 48.5 ? 'Flojo' : 'Muy flojo',
  strengthNote: 'La nota mide qué tan bien encaja en este draft, y el 5 es un encaje perfecto. La fuerza general del campeón va aparte.',
  pros: 'A favor',
  pointsNote: 'El número es lo que cada razón suma o resta, en puntos de winrate. Las que llevan un rombo son consejos: no cambian la nota.',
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
      3033: 'Hace dos cosas a la vez: su daño físico deja Heridas Graves, para que cada curación rival rinda menos, e ignora parte de su armadura.',
      3036: 'Pega más cuanta más vida extra tiene el rival, y además ignora parte de su armadura.',
      3071: 'Cada golpe le baja la armadura al rival, y eso lo aprovecha todo aliado AD.',
      3075: 'Le deja Heridas Graves a quien te pega con ataques básicos: si se cura golpeándote, se cura menos.',
      3076: 'Por 800 de oro ya le deja Heridas Graves a quien te pega con ataques básicos.',
      3123: 'Por 800 de oro, su daño físico ya deja Heridas Graves: cada curación rival rinde menos.',
      3153: 'Cada ataque básico quita parte de la vida actual: rinde más contra quien tiene mucha.',
      3165: 'Su daño mágico deja Heridas Graves: cada curación rival rinde menos.',
      3916: 'Por 800 de oro, su daño mágico ya deja Heridas Graves: cada curación rival rinde menos.',
      6653: 'Las habilidades queman según la vida máxima: a un tanque le duele más que a nadie.',
      6695: 'Reduce los escudos que ya tienen puestos y los que reciben después.',
      8010: 'Su daño le baja la resistencia mágica al rival, y cada golpe siguiente entra mejor.',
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
  ability: (key: string, name: string) => `${key}, ${name}`,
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
