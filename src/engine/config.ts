import type { ChampAttrs } from '../shared/types';

export const WEIGHTS = { lane: 1.0, vs: 0.5, syn: 0.5, base: 1.0 };
export const GRADE_SLOPE = 1.0;
export const MIN_GAMES = 200;
// Un pick fuera de rol suavizado parecería un 50 % neutro; se penaliza.
export const LOW_SAMPLE_PENALTY = -1.0;
export const NEUTRAL: ChampAttrs = {
  ap: 0.5, engage: 1, peel: 1, cc: 1, frontline: 1, waveclear: 1, ranged: false,
  scaling: 'mid', style: 'sustained', sustain: 0, antiHeal: 0, shields: 0, shieldBreak: 0,
  trueDamage: 0, poke: 0, dive: 0, mobility: 1,
};
