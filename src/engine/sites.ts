/**
 * The buildings of the ruined cities, in inches, before turning: x to the right and y to the front, from the middle of each. Their sizes
 * follow a real set of terrain as players have measured it. The models are made from these numbers too (`npm run city`), so what players see is what the
 * rules measure.
 */

/** A straight stretch of wall: its middle, its half-sizes and the height from which it can be seen over. What is left of a tall one reaches higher. */
export type Wall = [x: number, y: number, hw: number, hh: number, h: number];
/** A window in a tall wall: its middle, half its width, and the height of the floor it belongs to. */
export type Pane = [x: number, y: number, half: number, floor: number];
/** A doorway through a wall, by the middle of its outer side, and which way is out. */
export type Way = [x: number, y: number, nx: number, ny: number];
/** A floor between the walls of a site. Units can stand below it (`floors[0]` is the ground), on further floors, and on top at the height `h`. */
export interface Loft { site: string; x: number; y: number; hw: number; hh: number; h: number; floors: number[] }
export interface Site { hw: number; hh: number; walls: Wall[]; doors: Way[]; /** Where the tallest corner is, and how high it reaches. */ peak: [x: number, y: number, h: number] }

/** Walls up to here are low: units see and shoot over them, but are in cover behind them. */
export const LOW = 1.8;
/** Thickness of the walls, and the width of doorways and of the places where a low wall has fallen over. */
const T = 0.175, DOOR = 0.85;
const YARD = 1.77, DECK = 3.5, TOP = 6;
/** Stretches of wall along x or y, from start to end. */
const row = (y: number, ...list: [number, number, number][]): Wall[] => list.map(([a, b, h]) => [(a + b) / 2, y, (b - a) / 2, T, h]);
const column = (x: number, ...list: [number, number, number][]): Wall[] => list.map(([a, b, h]) => [x, (a + b) / 2, T, (b - a) / 2, h]);

export const SITES: Record<string, Site> = {
  // A yard with a tall corner that has two floors, and one floor along the rest of the back.
  bastion: {
    hw: 3.84, hh: 3.84, peak: [-3.84, -3.84, 7.48], doors: [[0.6, -3.84, 0, -1]],
    walls: [...row(-3.665, [-3.84, -0.49, TOP], [-0.49, 0.6 - DOOR, DECK], [0.6 + DOOR, 3.84, DECK]), ...column(-3.665, [-3.49, -0.3, TOP], [-0.3, 3.49, YARD]),
      ...column(3.665, [-3.49, -0.3, DECK], [-0.3, 0.3, YARD], [2.5, 3.49, YARD]), ...row(3.665, [-3.84, -1.6, YARD], [0.6, 3.84, YARD])],
  },
  // A smaller yard with one floor across the back, and three tanks beside it.
  works: {
    hw: 3.75, hh: 2.75, peak: [-3.75, -2.75, 5.9], doors: [[-3.75, -1, -1, 0]],
    walls: [...row(-2.575, [-3.75, 1.75, DECK]), ...column(-3.575, [-2.4, -1 - DOOR, DECK], [-1 + DOOR, 0.65, DECK], [0.65, 2.4, YARD]),
      ...column(1.575, [-2.4, 0.65, DECK], [0.65, 2.4, YARD]), ...row(2.575, [-3.75, -2.1, YARD], [0.1, 1.75, YARD]), [2.75, 0, 1, 2.4, 3.74]],
  },
  // Two walls around a corner with a floor, one long and one short.
  hall: {
    hw: 3.15, hh: 2.065, peak: [3.15, 2.065, 5.1], doors: [[3.15, 0.65, 1, 0]],
    walls: [...row(1.89, [-3.15, 3.15, DECK]), ...column(2.975, [-2.065, 0.65 - DOOR, DECK], [0.65 + DOOR, 1.715, DECK])],
  },
  house: {
    hw: 1.87, hh: 2.75, peak: [1.87, 2.75, 5], doors: [[1.87, 1.2, 1, 0]],
    walls: [...row(2.575, [-1.87, 1.87, DECK]), ...column(1.695, [-2.75, 1.2 - DOOR, DECK], [1.2 + DOOR, 2.4, DECK])],
  },
  // Walls without a floor.
  corner: { hw: 2.75, hh: 1.28, peak: [2.75, 1.28, 2.9], doors: [], walls: [...row(1.105, [-2.75, 2.75, 2.5]), ...column(2.575, [-1.28, 0.93, 2.5])] },
  facade: { hw: 2.065, hh: 0.785, peak: [-2.065, 0.785, 2.1], doors: [], walls: [...row(0.61, [-2.065, 2.065, 1.97]), ...column(-1.89, [-0.785, 0.435, 1.97])] },
};
/** The windows of the tall walls. The models have exactly these, so whoever sees through one on the table does so in the rules too. */
export const PANES: Record<string, Pane[]> = {
  bastion: [[-2.985, -3.665, 0.5, DECK], [-1.345, -3.665, 0.5, DECK], [-3.665, -2.675, 0.48, DECK], [-3.665, -1.115, 0.48, DECK]],
  works: [[-1.679, -2.575, 0.379, 0], [1.036, -2.575, 0.379, 0], [1.575, -0.13, 0.445, 0]],
  hall: [[0.779, 1.89, 0.479, 0]],
  house: [[0.918, 2.575, 0.5, 0]],
  corner: [[-2.036, 1.105, 0.379, 0], [-0.679, 1.105, 0.379, 0], [0.679, 1.105, 0.379, 0], [2.036, 1.105, 0.379, 0], [2.575, -0.175, 0.5, 0]],
};
/** Who stands this much above the floor of a window is on the next floor, and looks out of the windows there. */
export const PANE_RISE = DECK;
export const LOFTS: Record<string, Loft> = {
  'bastion-top': { site: 'bastion', x: -1.99, y: -1.99, hw: 1.5, hh: 1.5, h: TOP, floors: [0, DECK] },
  'bastion-deck': { site: 'bastion', x: 1.5, y: -1.99, hw: 1.99, hh: 1.5, h: DECK, floors: [0] },
  'works-deck': { site: 'works', x: -1, y: -0.925, hw: 2.4, hh: 1.475, h: DECK, floors: [0] },
  'hall-deck': { site: 'hall', x: 0.5, y: 0.315, hw: 2.3, hh: 1.4, h: DECK, floors: [0] },
  'house-deck': { site: 'house', x: 0.12, y: 0.25, hw: 1.4, hh: 2.15, h: DECK, floors: [0] },
};
/** Every way under a floor or out again, from its own middle: along its open sides, and through the doorways. */
export const WAYS: Record<string, Way[]> = Object.fromEntries(Object.entries(LOFTS).map(([k, l]) => {
  const { walls, doors } = SITES[l.site], out: Way[] = [];
  for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const half = nx ? l.hh : l.hw, n = Math.max(1, Math.floor(half * 2 / 1.4));
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.5) / n * 2 - 1) * half, x = l.x + nx * l.hw + (nx ? 0 : at), y = l.y + ny * l.hh + (nx ? at : 0), [px, py] = [x + nx * 0.2, y + ny * 0.2];
      const shut = walls.some(w => Math.abs(px - w[0]) < w[2] && Math.abs(py - w[1]) < w[3]) || doors.some(d => (nx ? d[2] === nx && Math.abs(d[1] - py) < DOOR : d[3] === ny && Math.abs(d[0] - px) < DOOR));
      if (!shut) out.push([x - l.x, y - l.y, nx, ny]);
    }
  }
  for (const [x, y, nx, ny] of doors) if (nx ? Math.abs(y - l.y) < l.hh && Math.abs(x - l.x) < l.hw + 0.5 : Math.abs(x - l.x) < l.hw && Math.abs(y - l.y) < l.hh + 0.5) out.push([x - l.x, y - l.y, nx, ny]);
  return [k, out];
}));
