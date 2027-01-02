import { BOARD, type Terrain, type TerrainKind } from './types';
import { rand } from './rng';
import { WALLS } from './walls';
import { LOFTS, LOW, PANES, SITES, type Pane } from './sites';

const CONTAINER = 'container';
/** A shipping container: a platform as high as the model, so units can climb on it. */
export const container = (x: number, y: number, hw: number, hh: number): Terrain => ({ kind: 'high', x, y, hw, hh, h: 2, art: CONTAINER });
export const isContainer = (t: Terrain) => t.kind === 'high' && t.art === CONTAINER;

/** What platforms and woods look like if not the usual way. */
export const DECK = 'deck', PINES = 'pine', SHRUBS = 'shrubs';
/** Walls of the tomb. They have no height, so nobody sees over them. */
export const TOMB = 'tomb';

/**
 * Solid pieces that nobody can enter: half-sizes and height in inches, the real ones of the files in `src/models/terrain`. Round ones
 * have a radius instead, about the middle between their widest and narrowest side.
 */
export const LANDMARKS: Record<string, { name: string; hw: number; hh: number; h: number; round?: boolean }> = {
  'rock-a': { name: 'Rock pillar', hw: 0.9, hh: 0.9, h: 4.09, round: true }, 'rock-b': { name: 'Rock pillar', hw: 1.2, hh: 1.2, h: 4.29, round: true },
  crag: { name: 'Crag', hw: 1.75, hh: 1.75, h: 3.54, round: true }, monolith: { name: 'Alien monolith', hw: 1.89, hh: 1.19, h: 3.83 },
  robot: { name: 'Buried robot', hw: 1.7, hh: 1.7, h: 3.28, round: true }, saucer: { name: 'Crashed saucer', hw: 2.3, hh: 2.3, h: 1.83, round: true },
  tanks: { name: 'Chemical tanks', hw: 1.96, hh: 0.68, h: 2.33 }, wall: { name: 'Gothic wall', hw: 2.17, hh: 0.48, h: 2.17 },
  barricade: { name: 'Barricade', hw: 1.46, hh: 0.43, h: 1.73 }, sarcophagus: { name: 'Sarcophagus', hw: 2.5, hh: 1.75, h: 2.23 },
  reactor: { name: 'Reactor', hw: 1.3, hh: 1.3, h: 2.9, round: true },
};
export const landmark = (art: string, x: number, y: number, turn = 0): Terrain => {
  const { hw, hh, h, round } = LANDMARKS[art];
  return { kind: 'block', x, y, ...(turn % 2 ? { hw: hh, hh: hw } : { hw, hh }), h, ...(round ? { round } : {}), art, turn };
};

export const TERRAIN_INFO: Record<Exclude<TerrainKind, 'block'> | 'container' | 'pines' | 'shrubs' | 'landmark' | 'low' | 'wall' | 'building', { name: string; text: string }> = {
  container: { name: 'Container', text: 'Climb on top for its height in movement. Stops line of sight between units on the ground' },
  building: { name: 'Building', text: 'Go in through a door or window for cover, and shoot out of the windows. Take the stairs to other floors, or climb onto the roof' },
  woods: { name: 'Fungal woods', text: 'Cover, difficult; no sight through' },
  pines: { name: 'Pine woods', text: 'Cover, difficult; no sight through' },
  shrubs: { name: 'Shrubs', text: 'Cover, difficult; no sight through' },
  wall: { name: 'Wall', text: 'Solid: go through the openings. Nobody sees through or over it' },
  landmark: { name: 'Landmark', text: 'Solid: go around it. Stops line of sight, except from higher up' },
  low: { name: 'Low wall', text: 'Solid: go around it. Units see and shoot over it, but are in cover behind it' },
  ruin: { name: 'Ruins', text: 'Cover inside. Standing walls stop movement and line of sight, but units shoot through their windows. Low ones can be seen over' },
  rubble: { name: 'Rubble', text: 'Difficult ground' },
  mines: { name: 'Minefield', text: 'Dangerous ground' },
  high: { name: 'Platform', text: 'Raised: climbing costs its height in movement. From one story to the next, only the difference' },
};
/** What to tell players about a piece. The kind may come from another player. */
export const infoOf = (t: Terrain) => {
  const k = isContainer(t) ? CONTAINER : t.kind === 'high' && (t.art === 'storey' || isLoft(t) || TOWERS.includes(t.art ?? '')) ? 'building' : t.kind === 'block' ? (t.art === TOMB ? 'wall' : isLow(t) ? 'low' : 'landmark') : t.kind === 'woods' && t.art === PINES ? 'pines' : t.kind === 'woods' && t.art === SHRUBS ? 'shrubs' : t.kind;
  return Object.hasOwn(TERRAIN_INFO, k) ? TERRAIN_INFO[k as keyof typeof TERRAIN_INFO] : null;
};

/** What this very piece is called. */
export const nameOf = (t: Terrain) => (t.kind === 'block' && t.art && Object.hasOwn(LANDMARKS, t.art) ? LANDMARKS[t.art].name : infoOf(t)?.name ?? '');

/**
 * The building models, as half-sizes in inches before turning. These are the real sizes of the files in
 * `src/models/terrain`, so what players see is what the rules measure.
 */
export const RUINS: Record<string, [number, number]> = {
  'ruin-a': [4.03, 2.85], 'ruin-b': [2.17, 2.15], 'ruin-c': [3.81, 2.18], 'ruin-d': [3.63, 2.18], 'ruin-e': [3.8, 2.17],
  chapel: [2.36, 2.90], shell: [2.93, 2.25],
  ...Object.fromEntries(Object.entries(SITES).map(([k, s]): [string, [number, number]] => [k, [s.hw, s.hh]])),
};
/** A floor in a ruined building. Its walls belong to the ruin around it. */
export const isLoft = (t: Terrain) => t.kind === 'high' && !!t.art && Object.hasOwn(LOFTS, t.art);
/** How high a floor of a building lies. One more than there are is the roof. */
export const heightOf = (t: Terrain, floor: number) => (isLoft(t) ? LOFTS[t.art!].floors[floor] ?? t.h ?? 0 : floor * 2);
/** A wall that units see over. */
export const isLow = (t: Terrain) => t.kind === 'block' && t.h !== undefined && t.h <= LOW;
/** The pieces of the ruined city and the tomb, made by `npm run city`. They belong together, so the random map leaves them out. */
export const CITY = [...Object.keys(SITES), ...Object.keys(LOFTS), 'barricade', 'sarcophagus', 'reactor'];
const wild = (all: object) => Object.keys(all).filter(k => !CITY.includes(k));
/** Whatever rises above this is a wall, in inches from the table: one inch above the floorboards, which are about 1/8" thick. */
export const STEP = 1.13;
/** A wall of a ruin. `panes` are its windows on the board, as in `PANES`. */
export interface Standing extends Terrain { panes?: Pane[] }
const built = new Map<string, Standing[]>();
const NONE: Standing[] = [];
/** The standing walls of a ruin, as solid pieces where they are on the board. Nothing here is stored in the game state. */
export function wallsOf(t: Terrain): Standing[] {
  if (t.kind !== 'ruin' || !t.art) return NONE;
  const list: [number, number, number, number, number?][] | null = Object.hasOwn(SITES, t.art) ? SITES[t.art].walls : Object.hasOwn(WALLS, t.art) ? WALLS[t.art] : null;
  if (!list) return NONE;
  const k = `${t.art} ${t.x} ${t.y} ${t.turn} ${t.flip}`, old = built.get(k);
  if (old) return old;
  const turn = (((t.turn ?? 0) % 4) + 4) % 4;
  const holes = Object.hasOwn(PANES, t.art) ? PANES[t.art] : [];
  const out = list.map(([a, b, w, h, tall]): Standing => {
    const mine = holes.filter(p => Math.abs(p[0] - a) < w && Math.abs(p[1] - b) < h);
    // The same quarter turns as the model makes on the table.
    const spot = (x: number, y: number): [number, number] => { if (t.flip) x = -x; for (let i = 0; i < turn; i++) [x, y] = [y, -x]; return [t.x + x, t.y + y]; };
    const [x, y] = spot(a, b), side = turn % 2 !== 0;
    return { kind: 'block', x, y, hw: side ? h : w, hh: side ? w : h, ...(tall ? { h: tall } : {}), ...(mine.length ? { panes: mine.map(([px, py, half, floor]): Pane => [...spot(px, py), half, floor]) } : {}) };
  });
  // Every game has other places, so don't keep them forever.
  if (built.size > 400) built.clear();
  built.set(k, out);
  return out;
}
const firm = new WeakMap<Terrain[], { pieces: Terrain[]; out: Terrain[] }>();
/** Everything that can't be walked through. Asked for every spot on the board, so the answer is kept for as long as the list holds the same pieces. */
export function solids(terrain: Terrain[]): Terrain[] {
  const old = firm.get(terrain);
  if (old && old.pieces.length === terrain.length && old.pieces.every((t, i) => t === terrain[i])) return old.out;
  const out = terrain.flatMap(t => (t.kind === 'block' ? t : wallsOf(t)));
  firm.set(terrain, { pieces: [...terrain], out });
  return out;
}

/** Buildings with a flat roof 4" up. `TOWER` is the roof, without the small brackets on the walls. */
export const TOWERS = ['hab'];
export const TOWER: [number, number] = [2.25, 3.28];

const GAP = 2;
/** Two towers side by side with their doors facing away from the gap between them. */
function split(t: Terrain): Terrain[] {
  const across = t.turn! % 2 === 0, d = TOWER[0] + GAP / 2;
  // An unturned door faces +x, and one quarter turn takes it to -y.
  return [1, -1].map((i, k) => (across
    ? { ...t, x: t.x + i * d, hw: TOWER[0], turn: 2 * k } : { ...t, y: t.y - i * d, hh: TOWER[0], turn: 1 + 2 * k }));
}

/**
 * Up to 28 pieces, mirrored through the board centre. A symmetric board makes choosing a
 * table edge meaningless, so the engine can fix player 1 to the bottom edge.
 */
export function makeTerrain(s: { rng: number }): Terrain[] {
  const out: Terrain[] = [];
  const plan: (TerrainKind | 'twin' | 'container')[] = ['twin', 'ruin', 'ruin', 'high', 'container', 'container', 'container', 'container', 'woods', 'woods', 'block', 'rubble', 'mines'];
  const r = (a: number, b: number) => Math.round((a + rand(s) * (b - a)) * 2) / 2;
  const apart = (a: Terrain, b: Terrain, g: number) =>
    Math.abs(a.x - b.x) > a.hw + b.hw + g || Math.abs(a.y - b.y) > a.hh + b.hh + g;

  const pick = <T>(a: T[]) => a[Math.floor(rand(s) * a.length)];

  for (const kind of plan) {
    // Chosen once per piece: picking again on every try would favour small ruins.
    const art = kind === 'twin' ? pick(TOWERS) : kind === 'ruin' ? pick(wild(RUINS)) : kind === 'block' ? pick(wild(LANDMARKS)) : undefined;
    // These only look different.
    const look = kind === 'high' && rand(s) < 0.5 ? DECK : kind === 'woods' && rand(s) < 0.5 ? PINES : undefined;
    for (let tries = 0; tries < 400; tries++) {
      let hw: number, hh: number, round = false;
      if (kind === 'container') {
        [hw, hh] = rand(s) < 0.5 ? [r(2, 3.5), 0.75] : [0.75, r(2, 3.5)];
        if (rand(s) < 0.35) hw = hh = 1.5;
      } else if (kind === 'woods' || kind === 'mines') {
        hw = hh = kind === 'woods' ? r(2, 3) : 1.5;
        round = true;
      } else { hw = r(1.5, 3); hh = r(1.5, 2.5); }
      const twin = kind === 'twin';
      let turn = 0;
      if (art) {
        turn = Math.floor(rand(s) * 4);
        // Two tall platforms with a gap to jump; placed as one piece and then split.
        [hw, hh] = twin ? [2 * TOWER[0] + GAP / 2, TOWER[1]] : kind === 'block' ? [LANDMARKS[art].hw, LANDMARKS[art].hh] : RUINS[art];
        round = kind === 'block' && !!LANDMARKS[art].round;
        if (turn % 2) [hw, hh] = [hh, hw];
      }
      const t: Terrain = {
        kind: twin || kind === 'container' ? 'high' : kind, x: r(3, BOARD - 3), y: r(6, BOARD / 2), hw, hh, round, ...(kind === 'container' ? { h: 2, art: CONTAINER } : twin ? { h: 4 } : kind === 'high' ? { h: 2 } : kind === 'block' ? { h: LANDMARKS[art!].h } : {}), ...(look ? { art: look } : {}),
        ...(art ? { art, turn, ...(kind === 'ruin' && rand(s) < 0.5 ? { flip: true } : {}) } : {}),
      };
      const m: Terrain = { ...t, x: BOARD - t.x, y: BOARD - t.y, ...(art ? { turn: (turn + 2) % 4 } : {}) };
      // Containers keep a gap wide enough for the largest base to pass.
      const g = kind === 'container' ? 2.5 : 1;
      // The doors of towers are at both ends of the pair, so those stay clear of the edge.
      const room = (end: boolean) => (twin && end ? 3 : 1);
      if (t.x - hw < room(turn % 2 === 0) || t.x + hw > BOARD - room(turn % 2 === 0) || t.y - hh < room(turn % 2 === 1) || !apart(t, m, g)) continue;
      if (out.every(o => apart(o, t, g))) { out.push(...(twin ? [...split(t), ...split(m)] : [t, m])); break; }
    }
  }
  return out;
}
