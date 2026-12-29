import type { GameState } from './types';

/** Tests can queue exact dice results here; empty in normal play. */
export const riggedDice: number[] = [];

/** mulberry32, with its state kept in the game state so games are reproducible. */
export function rand(s: { rng: number }): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const d6 = (s: { rng: number }): number =>
  riggedDice.length ? riggedDice.shift()! : 1 + Math.floor(rand(s) * 6);

export const roll = (s: GameState, n: number): number[] => Array.from({ length: n }, () => d6(s));
