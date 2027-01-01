import type { Pt, Terrain } from './types';
import { levelAt, ptInside } from './geometry';
import { TOWERS, heightOf, isLoft } from './terrain';
import { LOFTS, WAYS } from './sites';

/**
 * Buildings that units can go into: the tall towers and the houses of the terraces. They are still platforms to anyone outside.
 * A unit inside has `Unit.inside`, the building's place in the terrain list, and stands on its ground floor, below the roof.
 */

/** Houses, and the floors in the ruined buildings of the cities, with the room below them. The rules treat them much the same. */
export const STOREY = 'storey';
export const isHouse = (t: Terrain) => t.art === STOREY || isLoft(t);
/** Bases of models this tough are wider than any door. */
export const TOO_BIG = 6;
export const enterable = (t: Terrain | undefined): t is Terrain => t?.kind === 'high' && (isHouse(t) || TOWERS.includes(t.art ?? ''));

/** The most that can be climbed without a ladder. */
export const MAX_CLIMB = 3;
/** Buildings have a ladder all the way up. Anything else that is tall is out of reach. */
export const hasLadder = enterable;

/** Is the higher of two points outside on a building, and the other one lower? Then there is a storey between them. Low platforms and containers don't count. */
export function storeysApart(p: Pt, q: Pt, terrain: Terrain[]): boolean {
  const a = levelAt(p, terrain), b = levelAt(q, terrain), top = a > b ? p : q;
  return a !== b && terrain.some(t => enterable(t) && t.h === Math.max(a, b) && ptInside(top, t));
}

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
/** Every way under or out of a ruined building's floors, on the board. */
const waysOf = (t: Terrain): Door[] => WAYS[t.art!].map(([a, b, c, d]) => { const [x, y] = turned(a, b, t.turn), [nx, ny] = turned(c, d, t.turn); return { x: t.x + x, y: t.y + y, nx, ny }; });
/** Is the next part of the building right behind this way out? */
const inner = (t: Terrain, d: Door, terrain: Terrain[]) => terrain.some(o => o !== t && o.kind === 'high' && ptInside({ x: d.x + d.nx * 0.3, y: d.y + d.ny * 0.3 }, o));
/** Houses have a door in the middle of each wall that faces the open. */
export function doorsOf(t: Terrain, terrain: Terrain[]): Door[] {
  if (isLoft(t)) return waysOf(t).filter(d => !inner(t, d, terrain));
  if (!isHouse(t)) {
    const [x, y] = turned(TOWER_DOOR.x, TOWER_DOOR.y, t.turn), [nx, ny] = turned(1, 0, t.turn);
    return [{ x: t.x + x, y: t.y + y, nx, ny }];
  }
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([nx, ny]) => !blocked(t, nx, ny, terrain))
    .map(([nx, ny]) => ({ x: t.x + nx * t.hw, y: t.y + ny * t.hh, nx, ny }));
}

/** Height of one storey, and the way up or down its stairs: they rise as far as they run, and are measured along the slope. */
export const LEVEL = 2, STAIR = Math.hypot(LEVEL, LEVEL);
/** How many floors there are to stand on, without the roof. */
export const floorsOf = (t: Terrain | undefined) => (!enterable(t) ? 0 : isLoft(t) ? LOFTS[t.art!].floors.length : Math.max(1, Math.min(9, Math.floor((t.h ?? 0) / LEVEL))));
/** What it costs to go from one floor to another. Ruined buildings have ladders instead of stairs, which cost only their height. */
export const stairs = (t: Terrain, a: number, b: number) => (isLoft(t) ? Math.abs(heightOf(t, a) - heightOf(t, b)) : Math.abs(a - b) * STAIR);
/** The ladder from the top floor to the roof. */
export const hatch = (t: Terrain) => (t.h ?? 0) - heightOf(t, floorsOf(t) - 1);
/** Which floor lies at this height, or the number of floors for the roof. -1 if none does. */
export const floorAtHeight = (t: Terrain, h: number) => Array.from({ length: floorsOf(t) + 1 }, (_, f) => f).findIndex(f => Math.abs((f < floorsOf(t) ? heightOf(t, f) : t.h ?? 0) - h) < 1e-6);

/** The part of every floor that models can stand on, without the stairs of a house. */
export function roomOf(t: Terrain): { x: number; y: number; hw: number; hh: number } {
  if (isLoft(t)) return { x: t.x, y: t.y, hw: t.hw - 0.05, hh: t.hh - 0.05 };
  if (isHouse(t)) return { x: t.x, y: t.y, hw: t.hw - WALL - 0.05, hh: t.hh - WALL - 0.05 };
  const [x, y] = turned(TOWER_ROOM.x, TOWER_ROOM.y, t.turn), side = (t.turn ?? 0) % 2 !== 0;
  return { x: t.x + x, y: t.y + y, hw: side ? TOWER_ROOM.hh : TOWER_ROOM.hw, hh: side ? TOWER_ROOM.hw : TOWER_ROOM.hh };
}

/** Half the width of the winding stairs in a house. */
export const WINDING = 0.42;
/** The middle of the winding stairs of a house, in a corner. The tallest have two, so that both players find the same. A tower's stairs are outside its rooms. */
export function stairsOf(t: Terrain): Pt[] {
  if (!isHouse(t) || isLoft(t) || floorsOf(t) < 2) return [];
  const r = roomOf(t);
  const at = (k: number): Pt => { const [x, y] = turned(-k * (r.hw - WINDING), -k * (r.hh - WINDING), (t.turn ?? 0) & 2); return { x: t.x + x, y: t.y + y }; };
  return floorsOf(t) > 2 ? [at(1), at(-1)] : [at(1)];
}
/** The hall of a tower, behind its room: how far the floor goes on, the corner cut off it, as x - y, and the stairs. From the middle before turning, measured on the model. */
const TOWER_HALL = { back: -2.9, cut: 2.77 }, TOWER_STAIRS = { x: -1.63, y: -1.07, hw: 0.57, hh: 0.88 };
/**
 * How badly a base stands at a spot on a floor: how far it sticks into the outer walls, and whether it is on the stairs. A tower's hall is good
 * floor here, although it is too narrow for a unit to line up in.
 */
export function crampedAt(t: Terrain, p: Pt, r: number): { wall: number; stairs: boolean } {
  const room = roomOf(t), over = (d: number) => Math.max(0, d + r);
  if (isHouse(t)) return { wall: over(Math.abs(p.x - room.x) - room.hw) + over(Math.abs(p.y - room.y) - room.hh), stairs: stairsOf(t).some(k => Math.hypot(k.x - p.x, k.y - p.y) < r + WINDING) };
  const [x, y] = turned(p.x - t.x, p.y - t.y, 4 - ((((t.turn ?? 0) | 0) % 4) + 4) % 4), R = TOWER_ROOM, S = TOWER_STAIRS;
  return {
    wall: over(Math.abs(x - R.x) - R.hw) + Math.max(over(y - R.y - R.hh) + over(TOWER_HALL.back - y), over((x - y - TOWER_HALL.cut) / Math.SQRT2)),
    stairs: Math.hypot(Math.max(0, Math.abs(x - S.x) - S.hw), Math.max(0, Math.abs(y - S.y) - S.hh)) < r,
  };
}
/** Where the ladder of a ruined building stands: on an open side, the last of them. */
export const ladderOf = (t: Terrain): Door => { const all = waysOf(t).filter(d => Math.abs((d.x - t.x) * d.nx + (d.y - t.y) * d.ny - (d.nx ? t.hw : t.hh)) < 0.01); return all[all.length - 1]; };
/** Where feet go between two floors, for showing it only: the foot and the head of a flight, and a spot in front of a tower's. */
export function flight(t: Terrain, from: Pt): [Pt[], Pt] {
  if (isLoft(t)) { const l = ladderOf(t), s = { x: l.x - l.nx * 0.4, y: l.y - l.ny * 0.4 }; return [[s], s]; }
  if (isHouse(t)) {
    const all = stairsOf(t), s = all.length > 1 && Math.hypot(all[1].x - from.x, all[1].y - from.y) < Math.hypot(all[0].x - from.x, all[0].y - from.y) ? all[1] : all[0] ?? from;
    return [[s], s];
  }
  const at = (x: number, y: number): Pt => { const [a, b] = turned(x, y, t.turn); return { x: t.x + a, y: t.y + b }; };
  return [[at(0, -1.6), at(-1.46, -2.1)], at(-1.46, -0.4)];
}

/** Somewhere to get through an outer wall: a door, or an open window with its sill below 1". `to` is the building right behind it, if it leads there. */
export interface Opening extends Door { floor: number; window: boolean; to?: number }
/** The windows of a tower's room, measured on the model: middle, and which way is out. */
const TOWER_PANES: [number, number, number, number][] = [[2.25, 0.71, 1, 0], [-2.25, 1.02, -1, 0], [-2.25, 1.97, -1, 0], [-0.97, 3.28, 0, 1], [0, 3.28, 0, 1], [0.98, 3.28, 0, 1]];
/** The middles of the windows in one wall of a house, from its middle. `door` is whether there is a door below them. */
export function panes(half: number, floor: number, door: boolean): number[] {
  const n = Math.floor(half * 2 / 1.4);
  return Array.from({ length: n }, (_, i) => ((i + 0.5) / n * 2 - 1) * half).filter(x => !door || floor > 0 || Math.abs(x) >= 1.1);
}
/** Every way through the walls on every floor. A window counts only if there is something as high as its floor behind it. */
export function openingsOf(t: Terrain, terrain: Terrain[]): Opening[] {
  const doors = doorsOf(t, terrain), out: Opening[] = doors.map(d => ({ ...d, floor: 0, window: false })), steps = stairsOf(t);
  for (let floor = 0; floor < floorsOf(t); floor++) {
    const list: Door[] = !isHouse(t) ? TOWER_PANES.map(([a, b, c, d]) => { const [x, y] = turned(a, b, t.turn), [nx, ny] = turned(c, d, t.turn); return { x: t.x + x, y: t.y + y, nx, ny }; })
      : isLoft(t) ? waysOf(t) : [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([nx, ny]) => panes(nx ? t.hh : t.hw, floor, doors.some(d => d.nx === nx && d.ny === ny))
        .map(k => ({ x: t.x + nx * t.hw + (nx ? 0 : k), y: t.y + ny * t.hh + (nx ? k : 0), nx, ny })));
    // The upper door of a tower leads onto its balcony, so it is a window to the rules.
    if (floor && !isHouse(t)) list.push(...doors);
    for (const w of list) {
      if (steps.some(k => Math.hypot(k.x - w.x, k.y - w.y) < 1)) continue;
      const p = { x: w.x + w.nx * 0.3, y: w.y + w.ny * 0.3 };
      let high = 0, to: number | undefined;
      terrain.forEach((o, i) => { if (o !== t && o.kind === 'high' && Math.abs(p.x - o.x) <= o.hw && Math.abs(p.y - o.y) <= o.hh && (o.h ?? 0) > high) { high = o.h ?? 0; to = i; } });
      const level = heightOf(t, floor);
      // On the ground the ways of a ruined building are its doors, which are in the list already.
      if (isLoft(t) && !floor && !high) continue;
      if (high === level) out.push({ ...w, floor, window: true });
      else if (high > level && to !== undefined && floorsOf(terrain[to]) > floor && !stairsOf(terrain[to]).some(k => Math.hypot(k.x - w.x, k.y - w.y) < 1)) out.push({ ...w, floor, window: true, to });
    }
  }
  return out;
}
