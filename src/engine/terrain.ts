import { BOARD, type Terrain, type TerrainKind } from './types';
import { rand } from './rng';
import { WALLS } from './walls';

const CONTAINER = 'container';
/** A shipping container: a platform as high as the model, so units can climb on it. */
export const container = (x: number, y: number, hw: number, hh: number): Terrain => ({ kind: 'high', x, y, hw, hh, h: 2, art: CONTAINER });
export const isContainer = (t: Terrain) => t.kind === 'high' && t.art === CONTAINER;

export const TERRAIN_INFO: Record<Exclude<TerrainKind, 'block'> | 'container', { name: string; text: string }> = {
  container: { name: 'Container', text: 'Climb on top for its height in movement. Stops line of sight between units on the ground' },
  woods: { name: 'Fungal woods', text: 'Cover, difficult; no sight through' },
  ruin: { name: 'Ruins', text: 'Cover inside. Standing walls stop movement and line of sight' },
  rubble: { name: 'Rubble', text: 'Difficult ground' },
  mines: { name: 'Minefield', text: 'Dangerous ground' },
  high: { name: 'Platform', text: 'Raised: climbing costs its height in movement. From one storey to the next, only the difference' },
};
/** What to tell players about a piece. The kind may come from another player. */
export const infoOf = (t: Terrain) => {
  const k = isContainer(t) ? CONTAINER : t.kind;
  return Object.hasOwn(TERRAIN_INFO, k) ? TERRAIN_INFO[k as keyof typeof TERRAIN_INFO] : null;
};

/**
 * The building models, as half-sizes in inches before turning. These are the real sizes of the files in
 * `src/models/terrain`, so what players see is what the rules measure.
 */
export const RUINS: Record<string, [number, number]> = {
  'ruin-a': [4.03, 2.85], 'ruin-b': [2.17, 2.15], 'ruin-c': [3.81, 2.18], 'ruin-d': [3.63, 2.18], 'ruin-e': [3.8, 2.17],
};
/** Whatever rises above this is a wall, in inches from the table: one inch above the floorboards, which are about 1/8" thick. */
export const STEP = 1.13;
const built = new Map<string, Terrain[]>();
const NONE: Terrain[] = [];
/** The standing walls of a ruin, as solid pieces where they are on the board. Nothing here is stored in the game state. */
export function wallsOf(t: Terrain): Terrain[] {
  if (t.kind !== 'ruin' || !t.art || !Object.hasOwn(WALLS, t.art)) return NONE;
  const k = `${t.art} ${t.x} ${t.y} ${t.turn} ${t.flip}`, old = built.get(k);
  if (old) return old;
  const turn = (((t.turn ?? 0) % 4) + 4) % 4;
  const out = WALLS[t.art].map(([a, b, w, h]): Terrain => {
    let x = t.flip ? -a : a, y = b;
    // The same quarter turns as the model makes on the table.
    for (let i = 0; i < turn; i++) [x, y, w, h] = [y, -x, h, w];
    return { kind: 'block', x: t.x + x, y: t.y + y, hw: w, hh: h };
  });
  // Every game has other places, so don't keep them forever.
  if (built.size > 400) built.clear();
  built.set(k, out);
  return out;
}
/** Everything that can't be walked through. */
export const solids = (terrain: Terrain[]) => terrain.flatMap(t => (t.kind === 'block' ? t : wallsOf(t)));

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
 * Up to 26 pieces, mirrored through the board centre. A symmetric board makes choosing a
 * table edge meaningless, so the engine can fix player 1 to the bottom edge.
 */
export function makeTerrain(s: { rng: number }): Terrain[] {
  const out: Terrain[] = [];
  const plan: (Exclude<TerrainKind, 'block'> | 'twin' | 'container')[] = ['twin', 'ruin', 'ruin', 'high', 'container', 'container', 'container', 'container', 'woods', 'woods', 'rubble', 'mines'];
  const r = (a: number, b: number) => Math.round((a + rand(s) * (b - a)) * 2) / 2;
  const apart = (a: Terrain, b: Terrain, g: number) =>
    Math.abs(a.x - b.x) > a.hw + b.hw + g || Math.abs(a.y - b.y) > a.hh + b.hh + g;

  const pick = <T>(a: T[]) => a[Math.floor(rand(s) * a.length)];

  for (const kind of plan) {
    // Chosen once per piece: picking again on every try would favour small ruins.
    const art = kind === 'twin' ? pick(TOWERS) : kind === 'ruin' ? pick(Object.keys(RUINS)) : undefined;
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
        [hw, hh] = twin ? [2 * TOWER[0] + GAP / 2, TOWER[1]] : RUINS[art];
        if (turn % 2) [hw, hh] = [hh, hw];
      }
      const t: Terrain = {
        kind: twin || kind === 'container' ? 'high' : kind, x: r(3, BOARD - 3), y: r(6, BOARD / 2), hw, hh, round, ...(kind === 'container' ? { h: 2, art: CONTAINER } : twin ? { h: 4 } : kind === 'high' ? { h: 2 } : {}),
        ...(art ? { art, turn, ...(!twin && rand(s) < 0.5 ? { flip: true } : {}) } : {}),
      };
      const m: Terrain = { ...t, x: BOARD - t.x, y: BOARD - t.y, ...(art ? { turn: (turn + 2) % 4 } : {}) };
      // Containers keep a gap wide enough for the largest base to pass.
      const g = kind === 'container' ? 2.5 : 1;
      if (t.x - hw < 1 || t.x + hw > BOARD - 1 || t.y - hh < 1 || !apart(t, m, g)) continue;
      if (out.every(o => apart(o, t, g))) { out.push(...(twin ? [...split(t), ...split(m)] : [t, m])); break; }
    }
  }
  return out;
}
