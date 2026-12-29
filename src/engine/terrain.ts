import { BOARD, type Terrain, type TerrainKind } from './types';
import { rand } from './rng';

export const TERRAIN_INFO: Record<TerrainKind, { name: string; text: string }> = {
  block: { name: 'Bulkhead', text: 'Impassable, blocks line of sight' },
  woods: { name: 'Fungal woods', text: 'Cover, difficult; no sight through' },
  ruin: { name: 'Ruins', text: 'Cover' },
  rubble: { name: 'Rubble', text: 'Difficult ground' },
  mines: { name: 'Minefield', text: 'Dangerous ground' },
  high: { name: 'Platform', text: 'Raised: climbing costs its height in movement' },
};

const GAP = 2;
/** Cuts a piece in two across its long side. */
function split(t: Terrain): Terrain[] {
  const wide = t.hw > t.hh, half = Math.max(t.hw, t.hh), k = (half - GAP / 2) / 2, d = half - k;
  return [-1, 1].map(i => (wide ? { ...t, x: t.x + i * d, hw: k } : { ...t, y: t.y + i * d, hh: k }));
}

/**
 * 26 pieces, mirrored through the board centre. A symmetric board makes choosing a
 * table edge meaningless, so the engine can fix player 1 to the bottom edge.
 */
export function makeTerrain(s: { rng: number }): Terrain[] {
  const out: Terrain[] = [];
  const plan: (TerrainKind | 'twin')[] = ['twin', 'high', 'block', 'block', 'block', 'block', 'woods', 'woods', 'ruin', 'ruin', 'rubble', 'mines'];
  const r = (a: number, b: number) => Math.round((a + rand(s) * (b - a)) * 2) / 2;
  const apart = (a: Terrain, b: Terrain, g: number) =>
    Math.abs(a.x - b.x) > a.hw + b.hw + g || Math.abs(a.y - b.y) > a.hh + b.hh + g;

  for (const kind of plan) {
    for (let tries = 0; tries < 400; tries++) {
      let hw: number, hh: number, round = false;
      if (kind === 'block') {
        [hw, hh] = rand(s) < 0.5 ? [r(2, 3.5), 0.75] : [0.75, r(2, 3.5)];
        if (rand(s) < 0.35) hw = hh = 1.5;
      } else if (kind === 'woods' || kind === 'mines') {
        hw = hh = kind === 'woods' ? r(2, 3) : 1.5;
        round = true;
      } else { hw = r(1.5, 3); hh = r(1.5, 2.5); }
      const twin = kind === 'twin';
      // Two tall platforms with a gap to jump; placed as one piece and then split.
      if (twin) [hw, hh] = rand(s) < 0.5 ? [r(4, 5), 1.75] : [1.75, r(4, 5)];
      const t: Terrain = { kind: twin ? 'high' : kind, x: r(3, BOARD - 3), y: r(6, BOARD / 2), hw, hh, round, ...(twin ? { h: 4 } : kind === 'high' ? { h: 2 } : {}) };
      const m: Terrain = { ...t, x: BOARD - t.x, y: BOARD - t.y };
      // Blocks keep a gap wide enough for the largest base to pass.
      const g = kind === 'block' ? 2.5 : 1;
      if (t.x - hw < 1 || t.x + hw > BOARD - 1 || !apart(t, m, g)) continue;
      if (out.every(o => apart(o, t, g))) { out.push(...(twin ? [...split(t), ...split(m)] : [t, m])); break; }
    }
  }
  return out;
}
