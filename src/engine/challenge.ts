import { d6 } from './rng';
import { other, type GameState, type Player } from './types';

/** OPR's optional challenge bonuses for a computer player: the `solo.challenge.*` rules. */

/** Objectives held by each side. They only change hands at the end of a round. */
export const score = (s: GameState): [number, number] =>
  [s.objectives.filter(o => o.owner === 0).length, s.objectives.filter(o => o.owner === 1).length];

const NONE = { hit: 0, def: 0 };

/** What this side adds to its rolls to hit and to block right now. */
export function edge(s: GameState, p: Player): { hit: number; def: number } {
  const c = s.challenge;
  if (!c || c.side !== p) return NONE;
  const held = score(s), lead = held[p] - held[other(p)];
  if (lead === 0 && c.tied) return { hit: 1, def: 0 };
  return lead < 0 && c.losing ? { hit: 1, def: 1 } : NONE;
}

/** Rolls for how many units act in a row, as this side's turn begins. Without a choice to make, there is nothing to roll for. */
export function rollBurst(s: GameState, units: number, foes: number) {
  const c = s.challenge;
  if (!c?.activations || c.side !== s.turn) return;
  c.left = 0;
  if (units < 2 || !foes) return;
  const d = d6(s), n = Math.ceil(d / 2);
  c.left = n - 1;
  s.log.push({ k: 'dice', p: c.side, dice: [d], text: `${s.names[c.side]} activates ${n} unit${n === 1 ? '' : 's in a row'}` });
}
