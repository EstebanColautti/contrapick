const MUTED_KEY = 'contrapick.muted';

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
    play((ac) => beep(ac, 880, 0, 0.06, 0.12, 'triangle'));
  },
  urgent(): void {
    play((ac) => {
      beep(ac, 1320, 0, 0.08, 0.18, 'square');
      beep(ac, 1320, 0.14, 0.08, 0.18, 'square');
    });
  },
  // Cada ban: un golpe grave. Cada pick revelado: un toque suave.
  ban(): void {
    play((ac) => {
      beep(ac, 98, 0, 0.22, 0.22, 'sawtooth');
      beep(ac, 196, 0, 0.08, 0.1, 'square');
    });
  },
  reveal(): void {
    play((ac) => beep(ac, 660, 0, 0.05, 0.07, 'triangle'));
  },
  expire(): void {
    play((ac) => {
      beep(ac, 330, 0, 0.18, 0.2, 'sawtooth');
      beep(ac, 220, 0.18, 0.45, 0.2, 'sawtooth');
    });
  },
  lock(): void {
    const ac = ctx;
    if (!ac || sound.muted) return;
    // Al fijar, el contexto puede estar recién creado: se espera a que arranque.
    ac.resume().then(() => {
      beep(ac, 523, 0, 0.1, 0.2, 'triangle');
      beep(ac, 784, 0.09, 0.28, 0.2, 'triangle');
    }, () => {});
  },
};
