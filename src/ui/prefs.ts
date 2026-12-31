import { DICE_MM } from '../net/live';
import { keep, recall } from './dom';

/** Settings that are looked up all the time, so they are read only once. `settings.ts` is where they are changed. */

let mm: number | undefined, still: boolean | undefined;

/** How large this player's dice are, in millimetres. */
export function diceSize(): number {
  if (mm === undefined) { const v = Number(recall('dice')); mm = Number.isInteger(v) && v >= DICE_MM.least && v <= DICE_MM.most ? v : DICE_MM.normal; }
  return mm;
}
export function setDiceSize(v: number) { mm = v; keep('dice', String(v)); }

/** Whether the player has asked this game for less motion, or for the usual, or neither. */
export const lessMotion = (): boolean => (still ??= recall('motion') === 'less');
export function setCalm(on: boolean) { still = on; keep('motion', on ? 'less' : ''); applyMotion(); }
/** For the animations in the styles. */
export const applyMotion = () => document.documentElement.classList.toggle('calm', lessMotion());
