import type { Pt, Terrain } from './types';
import { TOWERS } from './terrain';

/**
 * Buildings that units can go into: the tall towers and the houses of the terraces. They are still platforms to anyone outside.
 * A unit inside has `Unit.inside`, the building's place in the terrain list, and stands on its ground floor, below the roof.
 */

export const STOREY = 'storey';
/** Bases of models this tough are wider than any door. */
export const TOO_BIG = 6;
export const enterable = (t: Terrain | undefined): t is Terrain => t?.kind === 'high' && (t.art === STOREY || TOWERS.includes(t.art ?? ''));

/** A door in an outer wall, by its middle, and which way is out. */
export interface Door extends Pt { nx: number; ny: number }

/** The tower's one door and the largest free part of its ground floor, in inches from its middle before turning. Measured on the model. */
const TOWER_DOOR = { x: 2.25, y: 1.87 }, TOWER_ROOM = { x: -0.02, y: 1.38, hw: 1.86, hh: 1.5 };
/** How thick a house's walls are. */
export const WALL = 0.2;
/** The same quarter turns as the model makes on the table. */
function turned(x: number, y: number, turn = 0): [number, number] {
  for (let i = (((turn | 0) % 4) + 4) % 4; i > 0; i--) [x, y] = [y, -x];
  return [x, y];
}

/** Does another storey stand against the middle of this wall? */
const blocked = (t: Terrain, nx: number, ny: number, terrain: Terrain[]) => {
  const p = { x: t.x + nx * (t.hw + 0.1), y: t.y + ny * (t.hh + 0.1) };
  return terrain.some(o => o !== t && o.kind === 'high' && Math.abs(p.x - o.x) < o.hw + (nx ? 0 : 0.6) && Math.abs(p.y - o.y) < o.hh + (ny ? 0 : 0.6));
};
/** Houses have a door in the middle of each wall that faces the open. */
export function doorsOf(t: Terrain, terrain: Terrain[]): Door[] {
  if (t.art !== STOREY) {
    const [x, y] = turned(TOWER_DOOR.x, TOWER_DOOR.y, t.turn), [nx, ny] = turned(1, 0, t.turn);
    return [{ x: t.x + x, y: t.y + y, nx, ny }];
  }
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([nx, ny]) => !blocked(t, nx, ny, terrain))
    .map(([nx, ny]) => ({ x: t.x + nx * t.hw, y: t.y + ny * t.hh, nx, ny }));
}

/** Where `n` models with bases of radius `r` stand inside, or null if they don't fit. */
export function berths(t: Terrain, n: number, r: number): Pt[] | null {
  let { x, y } = t, hw = t.hw - WALL - 0.05, hh = t.hh - WALL - 0.05;
  if (t.art !== STOREY) {
    const [dx, dy] = turned(TOWER_ROOM.x, TOWER_ROOM.y, t.turn), side = (t.turn ?? 0) % 2 !== 0;
    x += dx; y += dy;
    [hw, hh] = side ? [TOWER_ROOM.hh, TOWER_ROOM.hw] : [TOWER_ROOM.hw, TOWER_ROOM.hh];
  }
  if (hw < r || hh < r) return null;
  const pitch = 2 * r + 0.04, most = (h: number) => Math.floor((2 * h - 2 * r) / pitch + 1e-9) + 1;
  const cols = Math.min(n, most(hw)), rows = Math.ceil(n / cols);
  if (rows > most(hh)) return null;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols), wide = Math.min(cols, n - row * cols);
    return { x: x + (i % cols - (wide - 1) / 2) * pitch, y: y + (row - (rows - 1) / 2) * pitch };
  });
}
