import { BOARD, type Pt, type Terrain, type TerrainKind } from './types';
import { STOREY } from './buildings';
import { LOFTS, SITES } from './sites';
import { DECK, PINES, RUINS, SHRUBS, TOMB, TOWER, container, landmark, makeTerrain } from './terrain';
import { rand } from './rng';

export interface GameMap {
  id: string;
  name: string;
  blurb: string;
  /** The pieces, fresh for each game. The random map rolls for all of them, and the ruined city for which way round it lies. */
  build(s: { rng: number }): Terrain[];
  /** Roads and paths on the ground, by their corners. They are only painted. `roadsOn` says where they lie in a game. */
  roads?: [number, number][][];
  /** Where its first piece is when they lie like that. */
  first?: Pt;
}

const at = (kind: TerrainKind, x: number, y: number, hw: number, hh: number): Terrain => ({ kind, x, y, hw, hh });
const round = (kind: 'woods' | 'mines', x: number, y: number, r: number): Terrain => ({ ...at(kind, x, y, r, r), round: true });
const dock = (x: number, y: number, hw: number, hh: number): Terrain => ({ ...at('high', x, y, hw, hh), h: 2 });
const steel = (x: number, y: number, hw: number, hh: number): Terrain => ({ ...dock(x, y, hw, hh), art: DECK });
const pines = (x: number, y: number, r: number): Terrain => ({ ...round('woods', x, y, r), art: PINES });
const shrubs = (x: number, y: number, r: number): Terrain => ({ ...round('woods', x, y, r), art: SHRUBS });
const shell = (x: number, y: number, turn: number): Terrain => ruin('shell', x, y, turn);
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
  steel(6, 23, 2.5, 2), steel(22, 7, 2, 1.5), steel(32.5, 9.5, 2, 1.5),
  landmark('reactor', 16, 12.5), at('rubble', 14, 22.5, 1.5, 1.5), round('mines', 42.5, 19.5, 1.5), shell(37.7, 4.2, 0),
]);
const QUARTER: Terrain[] = whole([
  round('woods', 24, 24, 3),
  ruin('ruin-c', 14, 16.5, 0), ruin('ruin-a', 33, 15.5, 0), ruin('ruin-e', 6, 23, 1), ruin('ruin-b', 24, 8, 0), ruin('ruin-d', 37, 6.5, 0),
  round('woods', 8.5, 8, 2.5), round('woods', 23.5, 15.5, 2), round('woods', 42.5, 14, 2),
  at('rubble', 15, 23, 2.5, 1.5), round('mines', 37, 20.9, 1.5), dock(31.5, 20.9, 2, 1.4),
  landmark('wall', 16.5, 10.5), landmark('wall', 30, 7, 1),
]);
const TERRACES: Terrain[] = whole([
  // The middle house climbs in a spiral: 2" at the front, 4" at the side, 6" on top.
  storey(24, 24, 2.25, 2.25, 6), storey(28.5, 24, 2.25, 2.25, 4), storey(28.5, 20, 2.25, 1.75, 2),
  // Its 4" roof is a 3" jump away from the houses beside it.
  storey(12, 22.25, 2.25, 2.25, 4), storey(12, 18.25, 2.25, 1.75, 2),
  storey(35.5, 9, 2.25, 1.75, 2), storey(39.75, 9, 2, 1.75, 4),
  ruin('ruin-a', 10, 8.5, 0), ruin('ruin-b', 22, 15, 0),
  landmark('wall', 34, 15.5), landmark('wall', 44.5, 10.5, 1), shrubs(28.5, 9.5, 2), landmark('wall', 4.5, 23, 1),
  at('rubble', 22.5, 7.5, 2, 1.5), round('mines', 41.5, 17.5, 1.5), shrubs(5, 15.5, 2),
]);

const RIDGE: Terrain[] = whole([
  landmark('monolith', 24, 24),
  pines(15, 17.5, 3), pines(33, 19, 3), pines(8, 7.5, 2.5), pines(41.5, 8.5, 3), pines(24, 14.5, 2.5), pines(5, 20, 2),
  landmark('crag', 41, 17), landmark('rock-a', 28, 20), landmark('rock-b', 9.5, 13), landmark('wall', 24, 4.5),
  ruin('chapel', 17, 8, 0), dock(30, 8, 2, 1.5), at('rubble', 34.5, 13, 1.5, 1.5), round('mines', 9.5, 22, 1.5),
]);
const CRASH: Terrain[] = whole([
  landmark('saucer', 24, 24), landmark('robot', 13, 16), ruin('shell', 34, 14, 0),
  landmark('tanks', 22, 16.5), landmark('tanks', 42.5, 20, 1), landmark('reactor', 27, 7), landmark('tanks', 36.5, 6), landmark('rock-b', 26, 12.5),
  steel(33, 21, 3, 1), steel(9, 8.5, 2, 3), container(18, 8.5, 3, 0.75), container(42, 13, 0.75, 2.5), container(5, 17.5, 0.75, 2),
  at('rubble', 17.5, 20.5, 2, 1.4), round('mines', 9.5, 22, 1.5), landmark('rock-a', 43, 6),
]);

/** The same map turned a number of quarters, the way `Terrain.turn` counts. */
const spun = (list: Terrain[], quarters: number): Terrain[] => list.map(t => {
  let { x, y, hw, hh } = t;
  for (let i = 0; i < quarters; i++) [x, y, hw, hh] = [y, BOARD - x, hh, hw];
  return { ...t, x, y, hw, hh, ...(t.art ? { turn: ((t.turn ?? 0) + quarters) % 4 } : {}) };
});

/**
 * The ruined cities. In the middle, 30" by 22", stands a layout as tournaments for smaller skirmish games use it, with strongholds, ruins and
 * rubble at their real places. A ring of ruins fills the rest of the table. What grows or stands between the ruins belongs to the story of
 * each city. Each piece is its kind, its place on the table and its quarter turns. A number after `:` is a size.
 */
type Piece = [kind: string, x: number, y: number, turn?: number];
/** A ruined building: its walls, and every floor between them. */
export function site(k: string, x: number, y: number, turn: number): Terrain[] {
  return [ruin(k, x, y, turn), ...Object.entries(LOFTS).filter(([, l]) => l.site === k).map(([art, l]): Terrain => {
    let { x: dx, y: dy, hw, hh } = l;
    for (let i = 0; i < turn; i++) [dx, dy, hw, hh] = [dy, -dx, hh, hw];
    return { ...at('high', x + dx, y + dy, hw, hh), h: l.h, art, turn };
  })];
}
function city(pieces: Piece[]): Terrain[] {
  return pieces.flatMap(([name, x, y, turn = 0]) => {
    const [k, size] = name.split(':'), n = +size;
    if (k in SITES) return site(k, x, y, turn);
    const sized = (kind: 'rubble', hw: number, hh: number) => (turn % 2 ? at(kind, x, y, hh, hw) : at(kind, x, y, hw, hh));
    switch (k) {
      case 'rubble': return sized('rubble', 1.79, 0.98);
      case 'blocks': return sized('rubble', 1.42, 0.87);
      case 'scree': return sized('rubble', 1.08, 0.57);
      case 'spores': return round('woods', x, y, n);
      case 'pines': return pines(x, y, n);
      case 'shrubs': return shrubs(x, y, n);
      case 'mines': return round('mines', x, y, 1.5);
      case 'cargo': return turn % 2 ? container(x, y, 0.75, n) : container(x, y, n, 0.75);
      case 'deck': return turn % 2 ? steel(x, y, 1.5, 2) : steel(x, y, 2, 1.5);
      default: return landmark(k, x, y, turn);
    }
  });
}
/** The same on every table: the larger ruins by the edges. */
const RING: Piece[] = [
  ['corner', 15, 4, 2], ['hall', 33, 5, 2], ['corner', 42, 4.5, 1], ['house', 4, 18, 2], ['facade', 4.5, 24],
  ['corner', 33, 44], ['hall', 15, 43], ['corner', 6, 43.5, 3], ['house', 44, 30], ['facade', 43.5, 24, 2],
];
/** The gaps in that ring, which each city fills in its own way: three large ones on either side, then three small ones. */
const GAPS: [x: number, y: number][] = [[6, 5.5], [23.5, 5.5], [4.2, 30.5], [42, 42.5], [24.5, 42.5], [43.8, 17.5], [11.5, 10], [28.2, 9.8], [38.5, 10.3], [36.5, 38], [19.8, 38.2], [9.5, 37.7]];
const fill = (...list: [kind: string, turn?: number][]): Piece[] => GAPS.map(([x, y], i) => { const [k, turn] = list[i < 6 ? i % 3 : 3 + i % 3]; return [k, x, y, turn]; });
const CITY: Piece[][] = [
  [
    ['works', 15, 29, 2], ['bastion', 33, 23, 1], ['hall', 15.75, 20.75], ['house', 24.375, 17.875, 1], ['corner', 23.75, 27.5, 2],
    ['facade', 26.375, 31.25], ['barricade', 23.5, 21.5], ['barricade', 14.375, 16.5], ['scree', 34.75, 31.625], ['scree', 35, 16.375],
  ],
  [
    ['works', 36, 22, 3], ['bastion', 24, 31], ['hall', 22.25, 17.75, 3], ['house', 13.875, 24.875, 1], ['corner', 29.75, 17.5, 2], ['facade', 15.375, 16.75, 2],
    ['barricade', 34.5, 31.5], ['spores:1.6', 14.5, 32], ['spores:1.5', 28, 23.3], ['scree', 13.25, 27.5],
  ],
  [
    ['works', 15, 31, 3], ['bastion', 28, 17, 2], ['hall', 27.25, 29.75], ['house', 13.875, 17.875, 1], ['corner', 24.75, 25.5, 2], ['facade', 34.625, 24.5, 2],
    ['barricade', 29.5, 26.7], ['barricade', 12.375, 21.5], ['pines:1.4', 20, 21.2], ['scree', 35.25, 16.375], ['pines:1.6', 35, 31.5],
  ],
  [
    ['works', 15, 19, 2], ['bastion', 24, 29], ['hall', 31.75, 17.75], ['house', 14.875, 28.875, 2], ['corner', 33.5, 30, 1], ['facade', 23.75, 18.375, 3],
    ['barricade', 28.5, 21.9, 1], ['reactor', 27, 15.5], ['scree', 34, 25.9], ['scree', 36.3, 18, 1],
  ],
  [
    ['works', 31, 30, 2], ['bastion', 17, 29], ['hall', 18.75, 17.25], ['house', 32.125, 16.875, 1], ['corner', 23.5, 25.75, 1], ['facade', 12.5, 17.375, 1],
    ['barricade', 27.5, 16.5, 1], ['barricade', 29.5, 23.625, 1], ['shrubs:1.6', 35, 23], ['shrubs:1.3', 18.4, 22.2],
  ],
  [
    ['works', 17, 21], ['bastion', 24, 31, 2], ['hall', 32.75, 19.25, 1], ['house', 14.875, 29.875, 2], ['corner', 28.5, 21.25, 3], ['facade', 34.25, 29.625, 1],
    ['barricade', 24, 16.5, 1], ['mines', 24, 23.75], ['scree', 31.625, 33.75, 1], ['rock-a', 20, 14.5],
  ],
];

/** A tomb of halls and passages. Its walls are 1/2" thick, and every opening is 2" wide, enough for any base: start, end, and the middle of each opening. */
const PASSAGES: [number, number, number, number, number[]][] = [
  [0, 12, 20, 12, [6, 14]], [24, 12, 48, 12, [30, 42]], [12, 12, 12, 28, [16, 24]], [12, 20, 24, 20, [18]], [24, 12, 24, 20, [16]], [0, 28, 12, 28, [6]], [16, 0, 16, 5, []], [33, 6, 33, 12, []],
];
const passage = ([x0, y0, x1, y1, gaps]: typeof PASSAGES[number]): Terrain[] => {
  const flat = y0 === y1, T = 0.25, from = flat ? x0 : y0, to = flat ? x1 : y1;
  // Ends reach into the wall they meet, so that corners are closed.
  const stops = [Math.max(0, from - T), ...gaps.flatMap(g => [g - 1, g + 1]), Math.min(BOARD, to + T)];
  return Array.from({ length: stops.length / 2 }, (_, i) => {
    const [a, b] = [stops[2 * i], stops[2 * i + 1]];
    return { ...(flat ? at('block', (a + b) / 2, y0, (b - a) / 2, T) : at('block', x0, (a + b) / 2, T, (b - a) / 2)), art: TOMB };
  });
};
const TOMBS: Terrain[] = whole([
  ...PASSAGES.flatMap(passage),
  landmark('sarcophagus', 8, 5.5), landmark('sarcophagus', 25, 5.5, 1), landmark('sarcophagus', 41, 5.5),
  at('rubble', 19.5, 9.5, 1.25, 1), at('rubble', 8, 21, 1.25, 1.5), at('rubble', 20.5, 17, 1.25, 1.25), at('rubble', 33, 16.5, 1, 1.5), at('rubble', 16.5, 24, 1.5, 1.25), at('rubble', 2.5, 31.5, 1.25, 1.5),
]);

/** What each city is about: its name and story, what fills its gaps, and its roads. */
const CITIES: { name: string; blurb: string; gaps: Piece[]; roads?: [number, number][][] }[] = [
  {
    name: "Pilgrims' Cross", blurb: 'Two roads meet between two great abbeys. Pilgrims came here to see the tombs of their saints, and some never left.',
    gaps: fill(['sarcophagus'], ['sarcophagus', 1], ['sarcophagus', 1], ['barricade', 1], ['rubble'], ['barricade']),
    roads: [[[20, 0], [20, 48]], [[0, 24.5], [48, 24.5]]],
  },
  {
    name: 'Sporefall', blurb: 'The mushrooms came up through the cellars, and everybody fled. Now they grow between the ruins and hide whoever stays low.',
    gaps: fill(['spores:2.4'], ['spores:2.2'], ['spores:2.4'], ['spores:1.4'], ['rubble'], ['scree']),
    roads: [[[0, 20.5], [10, 20.5], [17.5, 22], [18.5, 30], [18, 36], [20.5, 48]]],
  },
  {
    name: 'Winterwatch', blurb: 'The last garrison swore to hold the frozen road until spring. A stronghold stands on either side, one nearer to each player.',
    gaps: fill(['pines:2.4'], ['pines:2.2'], ['pines:2.4'], ['barricade', 1], ['rubble'], ['pines:1.4']),
    roads: [[[0, 27], [8, 27], [14, 24.5], [22, 23], [32, 22.5], [38, 21.5], [48, 21.5]]],
  },
  {
    name: 'Foundry Nine', blurb: 'The reactors still hum along the road where the heavy loads went out. Containers and steel decks stand between the workshops.',
    gaps: fill(['cargo:3'], ['deck', 1], ['cargo:2.5', 1], ['reactor'], ['scree'], ['tanks']),
    roads: [[[0, 23.4], [48, 23.4]], [[19.5, 0], [19.5, 48]]],
  },
  {
    name: 'The Lost Gardens', blurb: 'Gravel paths, tall hedges, and villas where nobody has danced for a hundred years. Both strongholds lie on the same side.',
    gaps: fill(['shrubs:2.4'], ['shrubs:2.2'], ['shrubs:2.4'], ['shrubs:1.5'], ['rubble'], ['shrubs:1.5']),
    roads: [[[0, 23.2], [48, 23.2]], [[24.2, 0], [24.2, 48]]],
  },
  {
    name: 'Cinder Gate', blurb: 'The city burned for a year, and the ground still glows. The largest stronghold watches the mined square in the middle.',
    gaps: fill(['crag'], ['rock-b'], ['mines'], ['barricade', 1], ['rubble'], ['scree']),
  },
];
const RUINED = CITIES.map(({ gaps, roads, ...rest }, i): GameMap => {
  // The last three are played from their short sides.
  const q = i < 3 ? 0 : 1, pieces = spun(city([...CITY[i], ...RING, ...gaps]), q);
  // No two sides are alike, so the dice decide who gets which.
  return {
    id: `city-${i + 1}`, ...rest, build: s => spun(structuredClone(pieces), rand(s) < 0.5 ? 0 : 2),
    first: { x: pieces[0].x, y: pieces[0].y }, roads: roads?.map(l => l.map(([x, y]): [number, number] => (q ? [y, BOARD - x] : [x, y]))),
  };
});

export const MAPS: GameMap[] = [
  { id: 'random', name: 'Random', blurb: 'A different battlefield every game, with a bit of everything.', build: makeTerrain },
  ...RUINED,
  { id: 'tomb', name: 'Tomb halls', blurb: 'Dark halls and passages with narrow openings. Every corner hides something, and hardly a shot is long.', build: () => structuredClone(TOMBS) },
  { id: 'yard', name: 'Container yard', blurb: 'A freight yard on a cold moon. Open lanes run between the containers, and two tall towers in the middle watch them all.', build: () => structuredClone(YARD) },
  { id: 'quarter', name: 'Overgrown quarter', blurb: 'An old abbey quarter that the jungle took back. Broken walls and fungal woods give plenty of cover, and few long shots.', build: () => structuredClone(QUARTER) },
  { id: 'terraces', name: 'High terraces', blurb: 'A brick town on a hillside, with roofs on up to three storeys. Climb from one to the next, or jump across the street.', build: () => structuredClone(TERRACES) },
  { id: 'ridge', name: 'Pine ridge', blurb: 'Dark woods and tall rocks around an alien monolith, and the chapel of those who prayed to it. Slow going, and good places to hide.', build: () => structuredClone(RIDGE) },
  { id: 'wreck', name: 'Crash site', blurb: 'A saucer came down between a chemical plant and its empty housing. Solid cover and steel platforms.', build: () => structuredClone(CRASH) },
];
/** The map with this id, or the random one. Ids can come from another player or an old save. */
export const mapOf = (id: unknown): GameMap => MAPS.find(m => m.id === id) ?? MAPS[0];
/** The roads of a map as they lie in this game: the other way round if its pieces do. */
export function roadsOn(id: unknown, terrain: Terrain[]): [number, number][][] {
  const m = mapOf(id), first = terrain[0];
  if (!m.roads || !first) return [];
  const same = !m.first || Math.abs(first.x - m.first.x) + Math.abs(first.y - m.first.y) < 0.01;
  return same ? m.roads : m.roads.map(l => l.map(([x, y]) => [BOARD - x, BOARD - y]));
}
