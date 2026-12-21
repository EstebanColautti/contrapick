import type { ChampId } from '../shared/types';

const MUTED_KEY = 'contrapick.muted';

// Audio original del cliente, solo en dev local con VITE_REAL_AUDIO=true (ver realAudio.ts). En el build es false
// y la importación se descarta.
type Real = typeof import('./realAudio').realAudio;
let real: Real | null = null;
if (import.meta.env.DEV && import.meta.env.MODE === 'development' && import.meta.env.VITE_REAL_AUDIO === 'true') {
  void import('./realAudio').then((m) => {
    real = m.realAudio;
    real.setMuted(sound.muted);
  });
}

let ctx: AudioContext | null = null;

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

function beep(ac: AudioContext, freq: number, delay: number, length: number, volume: number, type: OscillatorType) {
  const at = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  // Rampas cortas para que el corte no suene como un clic.
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.005);
  gain.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(at);
  osc.stop(at + length);
}

// Con el contexto suspendido se omite: si no, los sonidos se acumulan y suenan juntos al reanudar.
function play(sounds: (ac: AudioContext) => void) {
  if (ctx?.state === 'running' && !sound.muted) sounds(ctx);
}

export const sound = {
  muted: readMuted(),
  setMuted(m: boolean): void {
    sound.muted = m;
    real?.setMuted(m);
    if (track) track.out.gain.setTargetAtTime(m ? 0 : MUSIC_VOLUME, track.ac.currentTime, 0.05);
    try {
      localStorage.setItem(MUTED_KEY, String(m));
    } catch {
      // Sin almacenamiento, el silencio dura lo que dure la página.
    }
  },
  // Debe llamarse desde un gesto del usuario.
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    try {
      ctx ??= new AudioContext();
      ctx.resume().catch(() => {});
    } catch {
      ctx = null;
    }
  },
  tick(): void {
    if (real) return real.tick(false);
    play((ac) => beep(ac, 880, 0, 0.06, 0.12, 'triangle'));
  },
  urgent(): void {
    if (real) return real.tick(true);
    play((ac) => {
      beep(ac, 1320, 0, 0.08, 0.18, 'square');
      beep(ac, 1320, 0.14, 0.08, 0.18, 'square');
    });
  },
  // Cada ban: un golpe grave. Cada pick revelado: un toque suave.
  ban(ally = false, champ?: ChampId): void {
    if (real && champ) return real.ban(ally);
    play((ac) => {
      beep(ac, 98, 0, 0.22, 0.22, 'sawtooth');
      beep(ac, 196, 0, 0.08, 0.1, 'square');
    });
  },
  reveal(left = true): void {
    if (real) return real.pickRevealed(left);
    play((ac) => beep(ac, 660, 0, 0.05, 0.07, 'triangle'));
  },
  expire(): void {
    play((ac) => {
      beep(ac, 330, 0, 0.18, 0.2, 'sawtooth');
      beep(ac, 220, 0.18, 0.45, 0.2, 'sawtooth');
    });
  },
  // Estos solo suenan con el audio original.
  banIntro: (): void => real?.banIntro(),
  bansLocked: (): void => real?.bansLocked(),
  yourTurn: (): void => real?.yourTurn(),
  hover: (): void => real?.hover(),
  lockHover: (): void => real?.lockHover(),
  lock(champ?: ChampId): void {
    if (real && champ) return real.lock(champ);
    const ac = ctx;
    if (!ac || sound.muted) return;
    // Al fijar, el contexto puede estar recién creado: se espera a que arranque.
    ac.resume().then(() => {
      beep(ac, 523, 0, 0.1, 0.2, 'triangle');
      beep(ac, 784, 0.09, 0.28, 0.2, 'triangle');
    }, () => {});
  },
};

// Música del pick, sintetizada: re menor (re, si bemol, fa, do), bajo en corcheas, acordes de fondo y hi-hat de ruido.
// En los últimos segundos sube el tempo y el hi-hat pasa a semicorcheas. Se programa por adelantado en ventanas cortas.
const MUSIC_VOLUME = 0.09;
const TEMPO = { calm: 104, urgent: 132 };
const ROOTS = [38, 34, 41, 36];
const CHORDS = [[62, 65, 69], [58, 62, 65], [57, 60, 65], [60, 64, 67]];
const LOOKAHEAD_S = 0.12;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Track { ac: AudioContext; out: GainNode; step: number; next: number; urgent: boolean; timer: ReturnType<typeof setInterval>; noise: AudioBuffer | null }
let track: Track | null = null;

function tone(t: Track, freq: number, at: number, length: number, volume: number, type: OscillatorType) {
  const osc = t.ac.createOscillator();
  const gain = t.ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.01);
  gain.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(gain).connect(t.out);
  osc.start(at);
  osc.stop(at + length);
}

function hat(t: Track, at: number, volume: number) {
  if (!t.noise) return;
  const src = t.ac.createBufferSource();
  const gain = t.ac.createGain();
  src.buffer = t.noise;
  gain.gain.setValueAtTime(volume, at);
  gain.gain.linearRampToValueAtTime(0, at + 0.04);
  src.connect(gain).connect(t.out);
  src.start(at);
  src.stop(at + 0.05);
}

function playStep(t: Track, at: number, eighth: number) {
  const bar = Math.floor(t.step / 8) % 4;
  const i = t.step % 8;
  const root = ROOTS[bar]!;
  tone(t, hz(root + (i === 2 || i === 6 ? 12 : 0)), at, eighth * 0.8, 0.5, 'sawtooth');
  if (i === 0) for (const n of CHORDS[bar]!) tone(t, hz(n), at, eighth * 8, 0.12, 'triangle');
  if (i % 2 === 1) hat(t, at, 0.35);
  if (t.urgent) {
    hat(t, at + eighth / 2, 0.25);
    if (i % 2 === 0) tone(t, hz(root + 36), at, eighth * 0.4, 0.12, 'square');
  }
}

function schedule(t: Track) {
  const now = t.ac.currentTime;
  if (t.ac.state !== 'running') {
    t.next = now + 0.05; // sin acumular notas mientras está suspendido
    return;
  }
  while (t.next < now + LOOKAHEAD_S) {
    const eighth = 60 / (t.urgent ? TEMPO.urgent : TEMPO.calm) / 2;
    playStep(t, t.next, eighth);
    t.next += eighth;
    t.step++;
  }
}

export const music = {
  start(phase: 'bans' | 'picks' = 'picks'): void {
    if (real) return phase === 'bans' ? real.musicBans() : real.musicPicks();
    if (track || !ctx) return;
    const ac = ctx;
    try {
      const out = ac.createGain();
      out.gain.value = sound.muted ? 0 : MUSIC_VOLUME;
      out.connect(ac.destination);
      let noise: AudioBuffer | null = null;
      try {
        noise = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.05), ac.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      } catch {
        noise = null;
      }
      const t: Track = { ac, out, step: 0, next: ac.currentTime + 0.05, urgent: false, noise, timer: setInterval(() => schedule(t), 25) };
      track = t;
    } catch {
      track = null;
    }
  },
  toPicks(): void {
    real?.musicPicks();
  },
  level(secondsLeft: number): void {
    real?.intensity(secondsLeft);
  },
  urgent(on: boolean): void {
    if (track) track.urgent = on;
  },
  stop(): void {
    real?.stopMusic();
    const t = track;
    if (!t) return;
    track = null;
    clearInterval(t.timer);
    try {
      t.out.gain.setTargetAtTime(0, t.ac.currentTime, 0.12);
      setTimeout(() => t.out.disconnect(), 800);
    } catch {
      // ya cerrado
    }
  },
  get playing(): boolean {
    return track !== null;
  },
};
