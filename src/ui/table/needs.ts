import type { GameState, Terrain } from '../../engine/types';
import { DECK, LANDMARKS, PINES, RUINS, SHRUBS, TOWERS, isContainer } from '../../engine/terrain';
import { LOFTS } from '../../engine/sites';
import { MINIS } from '../../data/minis';
import { num } from '../dom';
import { CONTAINERS, MINES, PLANTS, ROCKS, containerOf } from './assets';
import { miniOf } from './figure';

/** The files that `Scenery` draws a piece with. None if it is drawn in code. */
function modelsOf(t: Terrain): string[] {
  // The name may come from another player, so it is only looked up among those we have.
  const own = (list: string[]) => list.filter(f => f === t.art);
  if (isContainer(t)) { const [a, b] = [2 * num(t.hw), 2 * num(t.hh)], f = containerOf(Math.max(a, b), Math.min(a, b)); return CONTAINERS.filter(c => c === f); }
  switch (t.kind) {
    case 'high': return own([...TOWERS, DECK, ...Object.keys(LOFTS)]);
    case 'woods': return t.art === PINES ? [PINES] : t.art === SHRUBS ? [] : PLANTS;
    case 'ruin': return own(Object.keys(RUINS));
    case 'block': return own(Object.keys(LANDMARKS));
    case 'rubble': return ROCKS;
    case 'mines': return MINES;
    default: return [];
  }
}

/** Every model file that this match draws: each pose of both teams' miniatures, and the scenery. */
export const modelsFor = (s: Pick<GameState, 'units' | 'terrain'>): string[] =>
  [...new Set([...s.units.flatMap(u => MINIS[miniOf(u.def)].files), ...s.terrain.flatMap(modelsOf)])];
