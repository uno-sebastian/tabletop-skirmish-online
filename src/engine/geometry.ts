import { BOARD, type Pt, type Terrain, type Unit } from './types';
import { baseRadius } from './rules';
import { heightOf, isLoft, isLow, wallsOf, type Standing } from './terrain';
import { PANE_RISE } from './sites';

/** Length of a vector. `Math.hypot` is several times slower, and browsers may round it differently. */
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

export const dist = (a: Pt, b: Pt) => len(a.x - b.x, a.y - b.y);

/** Distance from point p to segment ab. */
export function segPt(a: Pt, b: Pt, p: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return len(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

export function ptInside(p: Pt, t: Terrain): boolean {
  return t.round ? dist(p, t) <= t.hw : Math.abs(p.x - t.x) <= t.hw && Math.abs(p.y - t.y) <= t.hh;
}

/** Is a base of radius r entirely inside? */
export function baseInside(p: Pt, r: number, t: Terrain): boolean {
  return t.round ? dist(p, t) + r <= t.hw + 1e-6
    : Math.abs(p.x - t.x) + r <= t.hw + 1e-6 && Math.abs(p.y - t.y) + r <= t.hh + 1e-6;
}

/** Where a segment enters and leaves a rectangle, as fractions of its length, or null if it misses. */
export function crossing(a: Pt, b: Pt, t: Terrain): [number, number] | null {
  // Written without inner arrays because route finding calls this millions of times.
  let lo = 0, hi = 1;
  for (let axis = 0; axis < 2; axis++) {
    const s = axis ? a.y : a.x, d = axis ? b.y - a.y : b.x - a.x, c = axis ? t.y : t.x, h = axis ? t.hh : t.hw;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(s - c) > h) return null;
    } else {
      const t1 = (c - h - s) / d, t2 = (c + h - s) / d;
      lo = Math.max(lo, Math.min(t1, t2));
      hi = Math.min(hi, Math.max(t1, t2));
      if (lo > hi) return null;
    }
  }
  return [lo, hi];
}
const segCrossesRect = (a: Pt, b: Pt, t: Terrain) => crossing(a, b, t) !== null;

/** Height of the ground at a point. */
export const levelAt = (p: Pt, terrain: Terrain[]) =>
  terrain.reduce((h, t) => (t.kind === 'high' && ptInside(p, t) ? Math.max(h, t.h ?? 0) : h), 0);

export const segCrosses = (a: Pt, b: Pt, t: Terrain) =>
  t.round ? segPt(a, b, t) <= t.hw : segCrossesRect(a, b, t);

const ptRect = (p: Pt, t: Terrain) =>
  len(Math.max(0, Math.abs(p.x - t.x) - t.hw), Math.max(0, Math.abs(p.y - t.y) - t.hh));

/** Clearance between a segment and a terrain piece. */
export function segTerrain(a: Pt, b: Pt, t: Terrain): number {
  if (t.round) return Math.max(0, segPt(a, b, t) - t.hw);
  if (segCrossesRect(a, b, t)) return 0;
  let d = Math.min(ptRect(a, t), ptRect(b, t));
  for (const sx of [-1, 1]) for (const sy of [-1, 1])
    d = Math.min(d, segPt(a, b, { x: t.x + sx * t.hw, y: t.y + sy * t.hh }));
  return d;
}

export const inBoard = (p: Pt, r: number) =>
  p.x >= r && p.y >= r && p.x <= BOARD - r && p.y <= BOARD - r;

/** Hex packing, ordered so that dropping models from the end always leaves a coherent unit. */
const HEX: [number, number][] = [[0, 0], [1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]];

export function formation(at: Pt, n: number, r: number): Pt[] {
  const s = 2 * r + 0.2;
  return HEX.slice(0, n).map(([x, y]) => ({ x: at.x + x * s, y: at.y + y * s }));
}

/** Base-to-base gap between the closest models of two units. */
export function gap(a: Unit, b: Unit): number {
  const rr = baseRadius(a.def) + baseRadius(b.def);
  let d = Infinity;
  for (const m of a.models) for (const n of b.models) d = Math.min(d, dist(m, n) - rr);
  return Math.max(0, d);
}

/** Base-edge distance from a unit to a point. */
export const gapTo = (u: Unit, p: Pt) =>
  Math.max(0, Math.min(...u.models.map(m => dist(m, p))) - baseRadius(u.def));

/**
 * Can `from` see `to`? Solid blocks and the walls of ruins stop sight; woods can be seen into and out of, not through.
 * Low walls are seen over, and tall ones through their windows. Platforms and landmarks stop sight between models that both stand lower than their top.
 * A building can be seen into and out of on every side, through its windows, but not through to the other side, nor through its
 * floors. `a` and `b` say which floor of which building `from` and `to` are on, if any.
 */
export interface Room { inside?: number; floor?: number }
const levelOf = (p: Pt, r: Room, terrain: Terrain[]) => (r.inside === undefined ? levelAt(p, terrain) : heightOf(terrain[r.inside], r.floor ?? 0));
/** Does this line, which crosses the wall, stay within one of its windows all the way through? The higher of the two, at `eye`, looks through those of its own floor. */
function throughPane(a: Pt, b: Pt, w: Standing, eye: number): boolean {
  if (!w.panes) return false;
  const k = crossing(a, b, w);
  if (!k) return true;
  const wide = w.hw >= w.hh, from = wide ? a.x : a.y, run = wide ? b.x - a.x : b.y - a.y;
  return w.panes.some(([x, y, half, floor]) => eye >= floor && eye < floor + PANE_RISE && k.every(f => Math.abs(from + f * run - (wide ? x : y)) <= half));
}
export function clearRay(from: Pt, to: Pt, terrain: Terrain[], a: Room = {}, b: Room = {}): boolean {
  if (a.inside !== undefined && a.inside === b.inside) return (a.floor ?? 0) === (b.floor ?? 0);
  let eye = -1;
  const top = () => (eye < 0 ? (eye = Math.max(levelOf(from, a, terrain), levelOf(to, b, terrain))) : eye);
  const over = (w: Terrain) => top() >= w.h!;
  for (let i = 0; i < terrain.length; i++) {
    const t = terrain[i];
    if (i === a.inside || i === b.inside) {
      if (ptInside(i === a.inside ? to : from, t)) return false;
    } else if (t.kind === 'high') {
      // You look under and over the floor of a ruined building. Only its walls are in the way, and they belong to the ruin around it.
      if (isLoft(t) || ptInside(from, t) || ptInside(to, t) || !segCrosses(from, to, t)) continue;
      if (top() < (t.h ?? 0)) return false;
    } else if (t.kind === 'block') {
      if (isLow(t) || !segCrosses(from, to, t)) continue;
      if (t.h === undefined || !over(t)) return false;
    } else if (t.kind === 'ruin') {
      // Whoever is under its floors uses the windows.
      if (!segCrosses(from, to, t) || (a.inside !== undefined && ptInside(from, t)) || (b.inside !== undefined && ptInside(to, t))) continue;
      for (const w of wallsOf(t)) if (!isLow(w) && segCrosses(from, to, w) && (w.h === undefined || !over(w)) && !throughPane(from, to, w, top())) return false;
    } else if (t.kind === 'woods') {
      if (!ptInside(from, t) && !ptInside(to, t) && segCrosses(from, to, t)) return false;
    }
  }
  return true;
}

/**
 * Is there a wall between them that gives cover to `to` although it can be seen: a low one, or one with windows? `a` and `b` are as in `clearRay`.
 * Whoever is in a building stands right at its windows, so these don't count.
 */
export function wallBetween(from: Pt, to: Pt, terrain: Terrain[], a: Room = {}, b: Room = {}): boolean {
  let eye = -1;
  const top = () => (eye < 0 ? (eye = Math.max(levelOf(from, a, terrain), levelOf(to, b, terrain))) : eye);
  return terrain.some(t => {
    if (t.kind === 'block') return isLow(t) && segCrosses(from, to, t);
    if (t.kind !== 'ruin' || !segCrosses(from, to, t)) return false;
    const own = (a.inside !== undefined && ptInside(from, t)) || (b.inside !== undefined && ptInside(to, t));
    return wallsOf(t).some(w => (isLow(w) || (!own && w.panes)) && segCrosses(from, to, w) && (isLow(w) || top() < w.h!));
  });
}

/** Number of the 5 sample points on the target base visible from `from`. */
export function visiblePoints(from: Pt, to: Pt, r: number, terrain: Terrain[], a?: Room, b?: Room): number {
  const k = r * 0.9;
  let n = 0;
  for (const [x, y] of [[0, 0], [k, 0], [-k, 0], [0, k], [0, -k]])
    if (clearRay(from, { x: to.x + x, y: to.y + y }, terrain, a, b)) n++;
  return n;
}
