import { BOARD, ZONE, other, type GameState, type Player, type Pt } from './types';

/**
 * Where each side starts and where objectives lie, after the scenarios in OPR's free Tournament and Narrative Packs. Only their zones and
 * objectives are used: the game is always scored as in the core rules. Any layout goes with any map.
 */
export interface Layout {
  id: string;
  name: string;
  blurb: string;
  /** The zones of player 1, who sits at the bottom of the board, and of player 2. */
  zones: [Pt[][], Pt[][]];
  /** Objectives with a place of their own. */
  fixed: Pt[];
  /** How many objectives there are in all, or null for D3+2. */
  total: number | null;
  /** The zones differ in size, so the dice say who gets which. */
  uneven?: true;
}

const C = BOARD / 2, B = BOARD;
const poly = (...p: [number, number][]): Pt[] => p.map(([x, y]) => ({ x, y }));
const strip = (from: number, to: number) => poly([0, from], [B, from], [B, to], [0, to]);
const turned = (list: Pt[][]): Pt[][] => list.map(z => z.map(p => ({ x: B - p.x, y: B - p.y })));
/** The zone at the bottom, and the same one turned half way round for the other side. */
const pair = (...near: Pt[][]): [Pt[][], Pt[][]] => [near, turned(near)];
/** The lower left quarter without everything within 12" of the middle. The arc is made of short straight lines, just outside the circle. */
const quarter = (): Pt[] => {
  const n = 24, r = 12 / Math.cos(Math.PI / 4 / n);
  return [...poly([0, C], [C - 12, C]), ...Array.from({ length: n }, (_, i) => { const a = (i + 0.5) / n * Math.PI / 2; return { x: C - r * Math.cos(a), y: C + r * Math.sin(a) }; }), ...poly([C, C + 12], [C, B], [0, B])];
};
const MID: Pt = { x: C, y: C };

export const LAYOUTS: Layout[] = [
  { id: 'standard', name: 'Standard', blurb: 'The first 12" from your edge. Three to five objectives, all placed by the players.', zones: pair(strip(B - ZONE, B)), fixed: [], total: null },
  { id: 'lines', name: 'Tournament 1', blurb: 'The first 12" from your edge. One objective in the middle, and four placed by the players.', zones: pair(strip(B - ZONE, B)), fixed: [MID], total: 5 },
  { id: 'corners', name: 'Tournament 2', blurb: 'Two corners each, so you start split up. One objective in the middle, and two placed by the players.',
    zones: [[poly([0, C], [C, B], [0, B]), poly([B, C], [B, B], [C, B])], [poly([0, 0], [C, 0], [0, C]), poly([C, 0], [B, 0], [B, C])]], fixed: [MID], total: 3 },
  { id: 'spearhead', name: 'Tournament 3', blurb: 'Close to the enemy in the middle, far away at the sides. One objective in the middle, and two placed by the players.',
    zones: pair(poly([0, B - 6], [12, B - 6], [12, B - 12], [36, B - 12], [36, B - 6], [B, B - 6], [B, B], [0, B])), fixed: [MID], total: 3 },
  { id: 'cornered', name: 'Tournament 4', blurb: 'One side holds two whole edges, the other a single corner. The dice say who. One objective in the middle, and four placed by the players.',
    zones: [[poly([0, B - 12], [12, B - 12], [12, B], [0, B])], [poly([0, 0], [B, 0], [B, B], [B - 12, B], [B - 12, 12], [0, 12])]], fixed: [MID], total: 5, uneven: true },
  { id: 'slant', name: 'Weightless', blurb: 'The front runs at a slant. Three to five objectives, all placed by the players.', zones: pair(poly([0, C], [42, B], [0, B])), fixed: [], total: null },
  { id: 'quarters', name: 'Spec-Ops', blurb: 'Opposite quarters, at least 12" from the middle. Five objectives with a place of their own.',
    zones: pair(quarter()), fixed: [MID, ...poly([12, 12], [36, 12], [12, 36], [36, 36])], total: 5 },
  { id: 'far', name: 'Lab Raid', blurb: 'Only the first 6" from your edge, with a wide field between you. Five objectives placed by the players.', zones: pair(strip(B - 6, B)), fixed: [], total: 5 },
];
/** The layout with this id, or the standard one. Ids can come from another player or an old save. */
export const layoutOf = (id: unknown): Layout => LAYOUTS.find(l => l.id === id) ?? LAYOUTS[0];

/** Each side's zones in this game, player 1 first. */
export function zonesOf(s: Pick<GameState, 'layout' | 'swapped'>): [Pt[][], Pt[][]] {
  const { zones, uneven } = layoutOf(s.layout);
  return uneven && s.swapped ? [turned(zones[1]), turned(zones[0])] : zones;
}

interface Edge { a: Pt; b: Pt; open: boolean }
/** Edges on the rim of the board don't keep anyone away from it. */
const rim = (a: Pt, b: Pt) => (a.x === b.x && (a.x === 0 || a.x === B)) || (a.y === b.y && (a.y === 0 || a.y === B));
const edges = (z: Pt[]): Edge[] => z.map((a, i) => { const b = z[(i + 1) % z.length]; return { a, b, open: !rim(a, b) }; });
/** The sides of a zone that face the rest of the board. */
export const fronts = (z: Pt[]): [Pt, Pt][] => edges(z).filter(e => e.open).map(e => [e.a, e.b]);

const known = new Map<string, Edge[][]>();
function edgesOf(s: Pick<GameState, 'layout' | 'swapped'>, p: Player): Edge[][] {
  const k = `${layoutOf(s.layout).id} ${!!s.swapped} ${p}`;
  let e = known.get(k);
  if (!e) known.set(k, e = zonesOf(s)[p].map(edges));
  return e;
}
const far = (p: Pt, { a, b }: Edge) => {
  const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))), x = a.x + k * dx - p.x, y = a.y + k * dy - p.y;
  return Math.sqrt(x * x + y * y);
};
/** How far a point is outside a side's zone. Inside it is less than 0: how deep it is, not counting the rim of the board. */
export function outOfZone(s: Pick<GameState, 'layout' | 'swapped'>, side: Player, p: Pt): number {
  let least = Infinity;
  for (const z of edgesOf(s, side)) {
    let inside = false, all = Infinity, open = Infinity;
    for (const e of z) {
      if ((e.a.y > p.y) !== (e.b.y > p.y) && p.x < e.a.x + ((p.y - e.a.y) / (e.b.y - e.a.y)) * (e.b.x - e.a.x)) inside = !inside;
      const d = far(p, e);
      if (d < all) all = d;
      if (e.open && d < open) open = d;
    }
    const v = inside ? -open : all;
    if (v < least) least = v;
  }
  return least;
}
/** How far a point is from both zones, or less than 0 in one of them. */
export const betweenZones = (s: Pick<GameState, 'layout' | 'swapped'>, p: Pt) => Math.min(outOfZone(s, 0, p), outOfZone(s, other(0), p));
/** Where a layout asks players to start, for the prompts. */
export const zoneText = (s: Pick<GameState, 'layout'>) => { const d = { standard: 12, lines: 12, far: 6 }[layoutOf(s.layout).id]; return d ? `within ${d}" of your edge` : 'in your coloured zone'; };
/** Has nobody done anything yet? Some layouts start with objectives on the board, and one that has them all starts with deployment. */
export function untouched(s: GameState): boolean {
  const { fixed, total } = layoutOf(s.layout);
  return s.round === 0 && s.phase === (fixed.length === total ? 'deploy' : 'objectives') && s.objectives.length === fixed.length && s.units.every(u => u.status === 'waiting');
}
