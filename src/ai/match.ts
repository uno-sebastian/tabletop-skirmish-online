import type { Action, Bonuses, GameState, Player, Team } from '../engine/types';
import { actor, newGame, reduce, score } from '../engine/game';
import type { AI } from './shared';

export interface MatchResult {
  winner: Player | 'draw';
  score: [number, number];
  rounds: number;
  actions: number;
  wipeout: boolean;
  /** Slowest single decision per side, in milliseconds. */
  slowest: [number, number];
}

/** Plays one game between two AIs. The same arguments always give the same game. */
export function playMatch(
  ais: [AI, AI], teams: [Team, Team], seed: number,
  watch?: (before: GameState, action: Action, after: GameState) => void, map?: string, bonuses: Bonuses | null = null, layout?: string,
): MatchResult {
  let s = newGame(teams, [ais[0].name, ais[1].name], seed, null, map, bonuses, false, layout);
  const slowest: [number, number] = [0, 0];
  let actions = 0;
  while (s.phase !== 'over') {
    if (++actions > 600) throw new Error(`Game never ended (seed ${seed})`);
    const p = actor(s), t = performance.now();
    const a = ais[p].choose(s);
    slowest[p] = Math.max(slowest[p], performance.now() - t);
    const next = reduce(s, a, p);
    watch?.(s, a, next);
    s = next;
  }
  const alive = ([0, 1] as Player[]).map(p => s.units.some(u => u.owner === p && u.status !== 'dead'));
  return { winner: s.winner ?? 'draw', score: score(s), rounds: s.round, actions, wipeout: !alive[0] || !alive[1], slowest };
}
