import { BOARD, type Terrain, type TerrainKind } from './types';
import { STOREY } from './buildings';
import { DECK, PINES, RUINS, TOWER, container, landmark, makeTerrain } from './terrain';

export interface GameMap {
  id: string;
  name: string;
  blurb: string;
  /** The pieces, fresh for each game. Only the random map uses the dice. */
  build(s: { rng: number }): Terrain[];
}

const at = (kind: TerrainKind, x: number, y: number, hw: number, hh: number): Terrain => ({ kind, x, y, hw, hh });
const round = (kind: 'woods' | 'mines', x: number, y: number, r: number): Terrain => ({ ...at(kind, x, y, r, r), round: true });
const dock = (x: number, y: number, hw: number, hh: number): Terrain => ({ ...at('high', x, y, hw, hh), h: 2 });
const steel = (x: number, y: number, hw: number, hh: number): Terrain => ({ ...dock(x, y, hw, hh), art: DECK });
const pines = (x: number, y: number, r: number): Terrain => ({ ...round('woods', x, y, r), art: PINES });
const ruin = (art: string, x: number, y: number, turn: number, flip = false): Terrain => {
  const [w, h] = RUINS[art];
  return { ...(turn % 2 ? at('ruin', x, y, h, w) : at('ruin', x, y, w, h)), art, turn, ...(flip ? { flip } : {}) };
};
/** One storey-high step of a building. Steps that touch are climbed one by one. */
const storey = (x: number, y: number, hw: number, hh: number, h: 2 | 4 | 6): Terrain => ({ ...at('high', x, y, hw, hh), h, art: STOREY });
const tower = (x: number, y: number, turn: number): Terrain =>
  ({ ...(turn % 2 ? at('high', x, y, TOWER[1], TOWER[0]) : at('high', x, y, TOWER[0], TOWER[1])), h: 4, art: 'hab', turn });

/** Adds the other half: every piece again, turned 180 degrees around the middle. A piece in the very middle is its own twin. */
function whole(half: Terrain[]): Terrain[] {
  const mid = BOARD / 2;
  return half.flatMap(t => (t.x === mid && t.y === mid ? [t]
    : [t, { ...t, x: BOARD - t.x, y: BOARD - t.y, ...(t.art ? { turn: ((t.turn ?? 0) + 2) % 4 } : {}) }]));
}

/** The far half of each map; `whole` makes the near one. Containers need 2" around them for the largest base. */
const YARD: Terrain[] = whole([
  tower(27.25, 24, 0),
  // Two long lanes run from edge to edge on either side of the towers.
  container(8, 17, 3.5, 0.75), container(24, 15, 3, 0.75), container(38, 16.5, 0.75, 3), container(43.5, 11, 0.75, 2.5), container(9, 8.5, 2.5, 0.75),
  dock(6, 23, 2.5, 2), dock(22, 7, 2, 1.5), dock(32.5, 9.5, 2, 1.5),
  ruin('ruin-b', 16, 13, 0), at('rubble', 14, 22.5, 1.5, 1.5), round('mines', 42.5, 19.5, 1.5), ruin('ruin-b', 38.5, 6, 0),
]);
const QUARTER: Terrain[] = whole([
  round('woods', 24, 24, 3),
  ruin('ruin-c', 14, 16.5, 0), ruin('ruin-a', 33, 15.5, 0), ruin('ruin-e', 6, 23, 1), ruin('ruin-b', 24, 8, 0), ruin('ruin-d', 37, 6.5, 0),
  round('woods', 8.5, 8, 2.5), round('woods', 23.5, 15.5, 2), round('woods', 42.5, 14, 2),
  at('rubble', 15, 23, 2.5, 1.5), round('mines', 37, 20.9, 1.5), dock(31.5, 20.9, 2, 1.4),
  container(16.5, 10.5, 2, 0.75), container(30, 7, 0.75, 2),
]);
const TERRACES: Terrain[] = whole([
  // The middle house climbs in a spiral: 2" at the front, 4" at the side, 6" on top.
  storey(24, 24, 2.25, 2.25, 6), storey(28.5, 24, 2.25, 2.25, 4), storey(28.5, 20, 2.25, 1.75, 2),
  // Its 4" roof is a 3" jump away from the houses beside it.
  storey(12, 22.25, 2.25, 2.25, 4), storey(12, 18.25, 2.25, 1.75, 2),
  storey(35.5, 9, 2.25, 1.75, 2), storey(39.75, 9, 2, 1.75, 4),
  ruin('ruin-a', 10, 8.5, 0), ruin('ruin-b', 22, 15, 0),
  container(34, 15.5, 2.5, 0.75), container(44.5, 10.5, 0.75, 2), container(28.5, 10, 0.75, 2.5), container(4.5, 23, 0.75, 2),
  at('rubble', 22.5, 7.5, 2, 1.5), round('mines', 41.5, 17.5, 1.5), round('woods', 5, 15.5, 2),
]);

const RIDGE: Terrain[] = whole([
  landmark('monolith', 24, 24),
  pines(15, 17.5, 3), pines(33, 19, 3), pines(8, 7.5, 2.5), pines(41.5, 8.5, 3), pines(24, 14.5, 2.5), pines(5, 20, 2),
  landmark('crag', 41, 17), landmark('rock-a', 28, 20), landmark('rock-b', 9.5, 13), landmark('wall', 24, 4.5),
  ruin('chapel', 17, 8, 0), dock(30, 8, 2, 1.5), at('rubble', 34.5, 13, 1.5, 1.5), round('mines', 9.5, 22, 1.5),
]);
const CRASH: Terrain[] = whole([
  landmark('saucer', 24, 24), landmark('robot', 13, 16), ruin('shell', 34, 14, 0),
  landmark('tanks', 22, 16.5), landmark('tanks', 42.5, 20, 1), landmark('wall', 27, 7), landmark('wall', 36.5, 6), landmark('rock-b', 26, 12.5),
  steel(33, 21, 3, 1), steel(9, 8.5, 2, 3), container(18, 8.5, 3, 0.75), container(42, 13, 0.75, 2.5), container(5, 17.5, 0.75, 2),
  at('rubble', 17.5, 20.5, 2, 1.4), round('mines', 9.5, 22, 1.5), pines(43, 5.5, 2),
]);

export const MAPS: GameMap[] = [
  { id: 'random', name: 'Random', blurb: 'A different battlefield every game, with a bit of everything.', build: makeTerrain },
  { id: 'yard', name: 'Container yard', blurb: 'Open lanes between containers, with two tall towers in the middle to fight over.', build: () => structuredClone(YARD) },
  { id: 'quarter', name: 'Overgrown quarter', blurb: 'Broken walls and fungal woods everywhere. Plenty of cover, and few long shots.', build: () => structuredClone(QUARTER) },
  { id: 'terraces', name: 'High terraces', blurb: 'Houses with roofs on up to three storeys. Climb from one to the next, or jump across the street.', build: () => structuredClone(TERRACES) },
  { id: 'ridge', name: 'Pine ridge', blurb: 'Dark woods and tall rocks around an alien monolith. Slow going, and good places to hide.', build: () => structuredClone(RIDGE) },
  { id: 'wreck', name: 'Crash site', blurb: 'A saucer came down between a chemical plant and its empty housing. Solid cover and steel platforms.', build: () => structuredClone(CRASH) },
];
/** The map with this id, or the random one. Ids can come from another player or an old save. */
export const mapOf = (id: unknown): GameMap => MAPS.find(m => m.id === id) ?? MAPS[0];
