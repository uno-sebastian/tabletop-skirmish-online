import type { BufferGeometry } from 'three';
import type { Pt } from '../../engine/types';

/**
 * How things lie on each other, as on a real table: a base rests on whatever is below it, and an objective makes room for whoever
 * stands there. All of it is only for show. The rules know neither the thickness of a marker nor its flag. Pure.
 */

/** A flat thing at rest: how high its middle is, and how much it rises for each inch along `x` and `y`. */
export interface Rest { h: number; ax: number; ay: number }
/** The steepest that a base may lie. Miniatures that lean over more look as if they had been knocked over. */
export const LEAN = 0.2;
/** How much higher a base may lie in order to be level, for each unit of slope. */
const LEVELLING = 0.12;

/** Where a round base touches what is below it, from its middle outwards. */
const SPOTS: Pt[] = [{ x: 0, y: 0 }, ...[[0.35, 8], [0.68, 12], [0.97, 20]].flatMap(([d, n]) => Array.from({ length: n }, (_, i) => ({ x: d * Math.cos(i / n * 2 * Math.PI), y: d * Math.sin(i / n * 2 * Math.PI) })))];

/**
 * How a round base of radius `r` comes to rest on ground of this `height`: as low as it gets without sinking in anywhere, and level
 * if that is almost as low. The best slope is found by looking closer and closer, which works because there is only one lowest place.
 */
export function restOn(at: Pt, r: number, height: (p: Pt) => number, lean = LEAN): Rest {
  const under = SPOTS.map(k => ({ x: k.x * r, y: k.y * r, h: height({ x: at.x + k.x * r, y: at.y + k.y * r }) }));
  const top = Math.max(...under.map(k => k.h));
  if (under.every(k => top - k.h < 0.005)) return { h: top, ax: 0, ay: 0 };
  const high = (ax: number, ay: number) => under.reduce((h, k) => Math.max(h, k.h - ax * k.x - ay * k.y), -Infinity);
  let best = { h: top, ax: 0, ay: 0 }, cost = top;
  for (let wide = lean; wide > lean / 200; wide /= 3) {
    const { ax, ay } = best;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const x = ax + i / 4 * wide, y = ay + j / 4 * wide, steep = Math.hypot(x, y);
      if (steep > lean) continue;
      const h = high(x, y), c = h + steep * LEVELLING;
      if (c < cost - 1e-9) { best = { h, ax: x, ay: y }; cost = c; }
    }
  }
  return best;
}

/** Thickness of an objective's base, where its pole stands on it, and the cloth: where it starts and ends beside the pole, and its lower edge. In inches. */
export const PUCK = 0.14, POLE = 0.6, CLOTH = { from: 0.03, to: 1.13, low: 1.85 };
/** Space to leave around a miniature, which often reaches a little past its base. */
const ROOM = 0.1;

/** A miniature near an objective: the middle of its base, its radius, how high it reaches and how far its arms and weapons do, in all and in each layer. */
export interface Stander extends Pt { r: number; tall: number; wide: number; layers: number[] }

/** Height of a layer, in inches. */
const LAYER = 0.25;
/** How far a shape reaches from its middle in each layer above the ground, whichever way it faces, once it is this much larger and stands at `y`. */
export function layersOf(geo: BufferGeometry, wide: number, high: number, y: number): number[] {
  const p = geo.getAttribute('position'), ix = geo.index, n = ix ? ix.count : p.count, out: number[] = [];
  for (let i = 0; i < n; i += 3) {
    // A long triangle passes through layers in which it has no corner.
    const c = [i, i + 1, i + 2].map(k => (ix ? ix.getX(k) : k)).map(k => ({ r: Math.hypot(p.getX(k), p.getZ(k)) * wide, k: Math.max(0, Math.floor((p.getY(k) * high + y) / LAYER)) }));
    for (const [a, b] of [[c[0], c[1]], [c[1], c[2]], [c[2], c[0]]]) for (let k = Math.min(a.k, b.k), to = Math.max(a.k, b.k); k <= to; k++) {
      const f = a.k === b.k ? 0 : (k - a.k) / (b.k - a.k);
      out[k] = Math.max(out[k] ?? 0, a.k === b.k ? Math.max(a.r, b.r) : a.r + (b.r - a.r) * f);
    }
  }
  return Array.from(out, r => r ?? 0);
}
/** How an objective lies: how far it was pushed from its place, and how far it was turned to the left, in radians. */
export interface Lie { dx: number; dy: number; turn: number }
const HOME: Lie = { dx: 0, dy: 0, turn: 0 };

/** Distance from `p` to the line from `a` to `b`. */
function away(a: Pt, b: Pt, p: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(a.x + k * dx - p.x, a.y + k * dy - p.y);
}
/** Is the flag clear of everyone? Its cloth may hang over somebody small, and both may be within reach of an arm. How much so counts as `over`. */
function clear(at: Pt, l: Lie, side: number, near: Stander[]): { ok: boolean; over: number } {
  const c = Math.cos(l.turn), s = Math.sin(l.turn), spot = (x: number, y: number): Pt => ({ x: at.x + l.dx + x * c + y * s, y: at.y + l.dy - x * s + y * c });
  const pole = spot(0, side * POLE), a = spot(CLOTH.from, side * POLE), b = spot(CLOTH.to, side * POLE);
  let over = 0;
  for (const m of near) {
    const near = Math.hypot(pole.x - m.x, pole.y - m.y), gap = away(a, b, m), high = m.tall > CLOTH.low - ROOM;
    if (near < m.r + ROOM - 1e-6 || (high && gap < m.r)) return { ok: false, over };
    const wide = Math.max(m.r, m.wide);
    over += Math.max(0, wide - near) + Math.max(0, (high ? wide : m.r) - gap);
  }
  return { ok: true, over };
}

/**
 * Makes room for the miniatures that stand on or beside an objective: its flag is turned away from them, as little as possible. Only if
 * that isn't enough the whole marker is pushed aside, just far enough, to a spot where it `fits`. `side` is 1 if its pole stands
 * towards larger `y`, and -1 if it stands towards smaller ones.
 */
export function makeRoom(at: Pt, side: number, standers: Stander[], fits: (p: Pt) => boolean): Lie {
  const near = standers.filter(m => Math.hypot(m.x - at.x, m.y - at.y) < 4);
  const home = clear(at, HOME, side, near);
  if (!near.length || (home.ok && !home.over)) return HOME;
  for (let push = 0; push <= 2; push += 0.1) {
    let best: Lie | null = null, least = Infinity;
    for (let i = 0, n = push ? 16 : 1; i < n; i++) {
      const dx = push * Math.cos(i / n * 2 * Math.PI), dy = push * Math.sin(i / n * 2 * Math.PI);
      if (push && !fits({ x: at.x + dx, y: at.y + dy })) continue;
      for (let k = -18; k < 18; k++) {
        const l = { dx, dy, turn: k * Math.PI / 18 }, { ok, over } = clear(at, l, side, near), cost = Math.abs(l.turn) + over * 6;
        if (ok && cost < least) { best = l; least = cost; }
      }
    }
    if (best) return best;
  }
  return HOME;
}
