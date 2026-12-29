import type { Action, GameState, Team } from '../engine/types';
import { reduce } from '../engine/game';
import { cleanTeam } from '../data/storage';

/** What the host does with things the guest sends. Nothing here trusts the guest. */

export function guestIdentity(name: unknown, team: unknown, hostName: string): { name: string; team: Team } | null {
  const t = cleanTeam(team);
  if (!t?.units.length) return null;
  const n = (typeof name === 'string' && name.trim().slice(0, 20)) || 'Guest';
  return { name: n === hostName ? `${n} 2` : n, team: t };
}

/** Returns the new state, the same state if the request was out of date, or why it was refused. */
export function judgeGuest(state: GameState, a: Action, seq: number): { state: GameState } | { why: string } {
  if (seq !== state.seq) return { state };
  try {
    return { state: reduce(state, a, 1) };
  } catch (e) {
    return { why: e instanceof Error ? e.message : 'Not allowed' };
  }
}
