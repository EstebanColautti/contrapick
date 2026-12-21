import type { ChampId } from '../shared/types';

// Solo para pruebas locales (`npm run dev` con VITE_REAL_AUDIO=true en .env.local): el audio original del cliente,
// leído en vivo desde CommunityDragon. No entra al build de producción ni se guarda nada.
const CDRAGON = 'https://raw.communitydragon.org/latest/plugins';
const SFX = `${CDRAGON}/rcp-fe-lol-champ-select/global/default/sounds`;
const VO = `${CDRAGON}/rcp-be-lol-game-data/global/default/v1`;

const VOLUME = { sfx: 0.5, voice: 0.8, music: 0.35 };

let muted = false;
const live = new Set<HTMLAudioElement>();

function play(src: string, volume: number): void {
  if (muted) return;
  const a = new Audio(src);
  a.volume = volume;
  live.add(a);
  a.addEventListener('ended', () => live.delete(a));
  a.play().catch(() => live.delete(a));
}
const sfx = (name: string, volume = VOLUME.sfx) => play(`${SFX}/sfx-${name}.ogg`, volume);

// Música por capas: todas arrancan juntas en bucle y la intensidad sube el volumen de una capa más.
interface Layer { audio: HTMLAudioElement; on: boolean }
let layers: Layer[] = [];

function startLayers(names: string[], on: number): void {
  stopMusic();
  layers = names.map((n, i) => {
    const audio = new Audio(`${SFX}/music-cs-draft-${n}.ogg`);
    audio.loop = true;
    audio.volume = !muted && i < on ? VOLUME.music : 0;
    return { audio, on: i < on };
  });
  for (const l of layers) l.audio.play().catch(() => {});
}
function stopMusic(): void {
  for (const l of layers) l.audio.pause();
  layers = [];
}

export const realAudio = {
  setMuted(m: boolean): void {
    muted = m;
    for (const l of layers) l.audio.volume = !m && l.on ? VOLUME.music : 0;
    if (m) for (const a of live) a.pause();
  },
  musicBans(): void {
    startLayers(['ban-base-layer-01', 'ban-intensity-layer-01'], 1);
  },
  musicPicks(): void {
    if (layers.length && !layers[0]!.audio.src.includes('ban-')) return;
    if (layers.length) play(`${SFX}/music-cs-draft-ban-to-pick-trans-01.ogg`, VOLUME.music);
    startLayers(['pick-base-layer-01', ...[1, 2, 3, 4].map((i) => `pick-intensity-layer-0${i}`)], 1);
  },
  // 0 a 4 capas de intensidad según lo que queda.
  intensity(secondsLeft: number): void {
    const level = secondsLeft <= 5 ? 4 : secondsLeft <= 10 ? 3 : secondsLeft <= 15 ? 2 : secondsLeft <= 20 ? 1 : 0;
    layers.forEach((l, i) => {
      l.on = i <= level;
      l.audio.volume = !muted && l.on ? VOLUME.music : 0;
    });
  },
  stopMusic,
  banIntro: () => sfx('cs-draft-10ban-intro'),
  ban(ally: boolean, champ: ChampId): void {
    sfx(ally ? 'cs-draft-10ban-ally-ban' : 'cs-draft-10ban-enemy-ban');
    play(`${VO}/champion-ban-vo/${champ}.ogg`, VOLUME.voice);
  },
  bansLocked: () => sfx('cs-draft-10ban-team-bans-locked'),
  pickRevealed: (left: boolean) => sfx(left ? 'cs-draft-left-pick-single' : 'cs-draft-right-pick-single'),
  yourTurn: () => sfx('cs-draft-notif-yourpick'),
  hover: () => sfx('uikit-grid-hover', 0.25),
  lockHover: () => sfx('cs-lockin-button-hover', 0.35),
  tick: (urgent: boolean) => sfx(urgent ? 'cs-timer-tick' : 'cs-timer-tick-small'),
  lock(champ: ChampId): void {
    sfx('cs-lockin-button-click');
    play(`${VO}/champion-choose-vo/${champ}.ogg`, VOLUME.voice);
  },
};
