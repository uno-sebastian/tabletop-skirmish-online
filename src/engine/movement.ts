import { BOARD, other, type GameState, type Player, type Pt, type Terrain, type Unit } from './types';
import { betweenZones, outOfZone } from './layouts';
import { baseRadius, rangeOn, unitHas } from './rules';
import { crossing, dist, formation, gap, inBoard, levelAt, ptInside, segCrosses, segPt, segTerrain } from './geometry';
import { heightOf, solids } from './terrain';
import { MAX_CLIMB, TOO_BIG, doorsOf, enterable, flight, floorAtHeight, floorsOf, hasLadder, hatch, stairs, openingsOf, crampedAt, roomOf, stairsOf, storeysApart, WINDING, type Door, type Opening } from './buildings';

/**
 * Units move as a rigid formation anchored on models[0]. Where that is too wide to pass, its models go one by one and line up
 * again behind the gap: see `singly`. Routes are found on a half-inch grid with any-angle shortcuts, so a move is measured
 * along the real path around obstacles.
 */
const STEP = 0.5;
const EPS = 1e-6;
const CONTACT = 0.02;

/** A roll needed on the way, between pts[i] and pts[i + 1]. `fall` is how far down a failure drops. */
export interface Jump { i: number; dice: number; fall: number }
/** A point on a route. `h` is the height of the floor it is on. Without one it lies on whatever is there. */
export interface Step extends Pt { h?: number }
export interface Path {
  pts: Step[]; len: number; difficult: boolean; dangerous: boolean; jumps: Jump[];
  /** Through narrow gaps, and in, out of and through buildings, models go one by one: the way of each of them, from where it stands to where it ends. `into` and `floor` are where they end up inside, if they do. */
  lanes?: Step[][]; into?: number; floor?: number;
}
export interface Node extends Pt { g: number; prev: Node | null }

interface Ctx {
  offs: Pt[];
  /** How far any model stands from the anchor, along either axis. */
  span: number;
  r: number;
  /** How much closer than that it may pass scenery. */
  brush: number;
  fly: boolean;
  blocks: Terrain[];
  high: Terrain[];
  /** Other models, with the centre distance that must be kept. */
  bodies: { x: number; y: number; d: number }[];
}

const onBoard = (s: GameState) => s.units.filter(u => u.status === 'board');
/** Those that can be in the way. Whoever is inside a building isn't. */
const outside = (s: GameState) => onBoard(s).filter(u => u.inside === undefined);

/** `range` is how far the unit could get, so that anything it can't touch is left out. `fresh` is for a unit that isn't really there yet. */
function context(s: GameState, u: Unit, target?: Unit, range = Infinity, fresh = false): Ctx {
  const r = baseRadius(u.def);
  const near = (t: Terrain) => range === Infinity || u.models.some(m => segTerrain(m, m, t) <= range + r);
  const a = u.models[0];
  const bodies: Ctx['bodies'] = [];
  for (const o of outside(s)) {
    if (o.id === u.id) continue;
    // Keep 1" from other units, unless already closer (then just don't get closer). Whoever squeezed in somewhere can even stand in their way.
    const rr = r + baseRadius(o.def), now = fresh ? Infinity : Math.min(...u.models.map(k => Math.min(...o.models.map(m => dist(k, m))))) - rr;
    const d = Math.min(o.id === target?.id ? 0 : 1, now) + rr - EPS;
    for (const m of o.models) if (u.models.some(k => dist(k, m) <= range + d)) bodies.push({ x: m.x, y: m.y, d });
  }
  const offs = u.models.map(m => ({ x: m.x - a.x, y: m.y - a.y }));
  return {
    offs,
    span: Math.max(...offs.map(o => Math.max(Math.abs(o.x), Math.abs(o.y)))) + EPS,
    r,
    brush: 0,
    fly: unitHas(u, 'Flying'),
    blocks: solids(s.terrain).filter(near),
    high: s.terrain.filter(t => t.kind === 'high' && near(t)),
    bodies,
  };
}

/** Quick box test: could the segment pass within `r` of the piece at all? */
const close = (p: Pt, q: Pt, t: Terrain, r: number) =>
  (p.x < q.x ? p.x : q.x) - r <= t.x + t.hw && (p.x > q.x ? p.x : q.x) + r >= t.x - t.hw
  && (p.y < q.y ? p.y : q.y) - r <= t.y + t.hh && (p.y > q.y ? p.y : q.y) + r >= t.y - t.hh;

function segOk(c: Ctx, a: Pt, b: Pt): boolean {
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    if (!inBoard(q, c.r - EPS)) return false;
    for (const t of c.blocks) if (close(p, q, t, c.r) && segTerrain(p, q, t) < c.r - c.brush - EPS) return false;
    const x0 = p.x < q.x ? p.x : q.x, x1 = p.x < q.x ? q.x : p.x, y0 = p.y < q.y ? p.y : q.y, y1 = p.y < q.y ? q.y : p.y;
    for (const m of c.bodies) {
      // Most are nowhere near, which a box shows sooner.
      const d = m.d + EPS;
      if (x0 - d > m.x || x1 + d < m.x || y0 - d > m.y || y1 + d < m.y) continue;
      if (segPt(p, q, m) < m.d) return false;
    }
  }
  return true;
}

/** Would a base be pushed into the side of something higher than what its centre stands on? */
const pressed = (p: Pt, r: number, high: Terrain[]) => {
  let level = -1;
  for (const t of high) {
    if (Math.abs(p.x - t.x) >= t.hw + r || Math.abs(p.y - t.y) >= t.hh + r || ptInside(p, t) || segTerrain(p, p, t) >= r - EPS) continue;
    if (level < 0) level = levelAt(p, high);
    if (t.h! > level) return true;
  }
  return false;
};
/** Can the unit end up here? Passing by is easier: see `segOk`. */
const restOk = (c: Ctx, to: Pt) => segOk(c, to, to) && !c.offs.some(o => pressed({ x: to.x + o.x, y: to.y + o.y }, c.r, c.high));

function crosses(c: Ctx, a: Pt, b: Pt, ts: Terrain[]): boolean {
  for (const t of ts) {
    if (!close(a, b, t, c.span)) continue;
    for (const o of c.offs) if (segCrosses({ x: a.x + o.x, y: a.y + o.y }, { x: b.x + o.x, y: b.y + o.y }, t)) return true;
  }
  return false;
}

export const isDifficult = (t: Terrain) => t.kind === 'woods' || t.kind === 'rubble';

/** `snug` looks for gaps that are barely wide enough, which the grid alone can miss. */
interface Pass { avoid: Terrain[]; max: number; jump?: boolean; snug?: boolean }

/** Drops up to here are free, gaps up to here are free, and gaps up to here can be jumped. */
const FREE_DROP = 3, FREE_GAP = 1, MAX_JUMP = 6;
export const FALL_MIN = 2;
/** How far over a whole inch a gap can be before it costs another die, so a slightly slanted jump doesn't. */
const GAP_SLACK = 0.1;

/** The platforms under one model's step, in the order it meets them. Reused, because route finding needs it millions of times. */
const met: { t: Terrain; from: number; to: number }[] = [];
const FLAT = { cost: 0, skip: 0, dice: 0, fall: 0 };

/** What going from one height to another costs. Too far without a `ladder` can't be done at all. A long drop is a roll instead when jumping, noted in `out`. */
function climb(from: number, to: number, ladder: boolean, jump: boolean, out: { dice: number; fall: number }): number {
  if (to > from) return ladder || to - from <= MAX_CLIMB ? to - from : Infinity;
  const h = from - to;
  if (h <= FREE_DROP) return 0;
  if (!jump) return ladder || h <= MAX_CLIMB ? h : Infinity;
  out.dice = Math.max(out.dice, Math.ceil(h));
  out.fall = Math.max(out.fall, h);
  return 0;
}

/**
 * The vertical part of a straight step: movement it costs, distance that doesn't count because it
 * is jumped, and the roll needed. Climbing costs the height, up or down. Only a jump may drop
 * more than 3" at once. Platforms that touch are the storeys of one building, so only the
 * difference between them counts.
 */
function vertical(c: Ctx, a: Pt, b: Pt, jump: boolean): { cost: number; skip: number; dice: number; fall: number } {
  // Most steps are nowhere near a platform.
  let some = false;
  for (const t of c.high) if (close(a, b, t, c.span)) { some = true; break; }
  if (!some) return FLAT;
  const out = { cost: 0, skip: Infinity, dice: 0, fall: 0 }, len = dist(a, b);
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    let cost = 0, skip = 0, level = 0, edge = 0, ladder = false;
    met.length = 0;
    for (const t of c.high) {
      if (!close(p, q, t, 0)) continue;
      const x = crossing(p, q, t);
      if (!x) continue;
      if (x[0] === 0 && t.h! > level) { level = t.h!; ladder = hasLadder(t); }
      // Only a corner or edge of it under the starting point.
      if (x[1] === 0) continue;
      let i = met.length;
      met.push({ t, from: x[0], to: x[1] });
      for (; i && met[i - 1].from > met[i].from; i--) [met[i - 1], met[i]] = [met[i], met[i - 1]];
    }
    for (const m of met) {
      const g = (m.from - edge) * len;
      if (level && g > FREE_GAP) {
        // Only from one roof straight to the next.
        if (jump && g <= MAX_JUMP && met.length === 2 && ptInside(p, met[0].t) && ptInside(q, m.t)) {
          skip = g;
          out.dice = Math.max(out.dice, Math.ceil(g - GAP_SLACK));
          out.fall = Math.max(out.fall, level);
        } else { cost += climb(level, 0, ladder, jump, out); level = 0; }
      }
      // The ladder belongs to whatever is higher.
      const next = hasLadder(m.t);
      cost += climb(level, m.t.h!, m.t.h! > level ? next : ladder, jump, out);
      level = m.t.h!;
      ladder = next;
      edge = m.to;
    }
    if (level && !c.high.some(t => ptInside(q, t))) cost += climb(level, 0, ladder, jump, out);
    out.cost = Math.max(out.cost, cost);
    out.skip = Math.min(out.skip, skip);
  }
  return out;
}

/** Movement spent on a straight step, including height. */
function spend(c: Ctx, a: Pt, b: Pt, jump = false): number {
  const d = dist(a, b);
  if (!c.high.length || c.fly) return d;
  const v = vertical(c, a, b, jump);
  return d + v.cost - v.skip;
}

/** Which ground a route may use: anything, anything but dangerous, or neither difficult nor dangerous. */
export type Ground = 'any' | 'noMines' | 'clear';

/** How far a unit can still go over difficult ground, out of `max`. What it has moved already before casting a spell counts too. */
const slowly = (s: GameState, u: Unit, max: number) => Math.max(0, Math.min(6 - (s.start?.unit === u.id ? s.start.used : 0), max));
/** Preferred order: clean route, then slow through difficult, then risk the mines. */
function passes(s: GameState, u: Unit, max: number, ground: Ground): Pass[] {
  if (unitHas(u, 'Flying')) return [{ avoid: [], max }];
  const diff = unitHas(u, 'Strider') ? [] : s.terrain.filter(isDifficult);
  const mine = s.terrain.filter(t => t.kind === 'mines');
  const slow = slowly(s, u, max);
  const out: Pass[] = [{ avoid: [...diff, ...mine], max }];
  if (ground === 'clear') return out;
  if (diff.length) out.push({ avoid: mine, max: slow });
  if (ground === 'any' && mine.length) {
    out.push({ avoid: diff, max });
    if (diff.length) out.push({ avoid: [], max: slow });
  }
  // Jumping is risky, so it is only used for places that can't be walked to.
  const a = u.models[0];
  const edge = (t: Terrain) => segTerrain(a, a, t) < max + 3;
  // It takes something tall to drop from, or two roofs with a gap between them.
  const roofs = ground === 'any' ? s.terrain.filter(t => t.kind === 'high' && edge(t)) : [];
  if (roofs.length > 1 || roofs.some(t => t.h! > FREE_DROP))
    out.push(...out.map(p => ({ ...p, jump: true })));
  return out;
}

/** A model that goes by itself may brush against scenery by this much on its way, but not where it stops. */
export const BRUSH = 0.1;
/** A spot moved away from whatever is close to it, by less than half a step, so that in a narrow gap it ends up in the middle. */
function centred(c: Ctx, spot: Pt, step: number): Pt {
  const r = c.r - c.brush + BRUSH, most = step / 2 - 0.01;
  const near = [
    ...c.blocks.filter(t => close(spot, spot, t, r + most)).map(t => ({ t, d: r + (t.round ? t.hw : 0) })),
    ...c.bodies.filter(m => dist(m, spot) < m.d + BRUSH + most).map(m => ({ t: { ...m, hw: 0, hh: 0 }, d: m.d + BRUSH })),
  ];
  let p = spot;
  for (let n = 0; n < 4 && near.length; n++) {
    let x = p.x, y = p.y;
    for (const { t, d } of near) {
      // From the nearest point of a rectangle, or the middle of anything round.
      const round = 'round' in t && t.round, dx = p.x - (round ? t.x : Math.max(t.x - t.hw, Math.min(t.x + t.hw, p.x))), dy = p.y - (round ? t.y : Math.max(t.y - t.hh, Math.min(t.y + t.hh, p.y)));
      const far = Math.sqrt(dx * dx + dy * dy), k = far > EPS && far < d ? (d - far) / far / 2 : 0;
      x += dx * k;
      y += dy * k;
    }
    p = { x: Math.max(spot.x - most, Math.min(spot.x + most, x)), y: Math.max(spot.y - most, Math.min(spot.y + most, y)) };
  }
  return p;
}

class Heap {
  a: Node[] = [];
  push(n: Node) {
    const a = this.a;
    let i = a.push(n) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p].g <= a[i].g) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): Node | undefined {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length && last) {
      a[0] = last;
      for (let i = 0; ;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1].g < a[c].g) c++;
        if (a[i].g <= a[c].g) break;
        [a[i], a[c]] = [a[c], a[i]];
        i = c;
      }
    }
    return top;
  }
}

/**
 * The last few searches. The search doesn't depend on where the unit wants to go, so asking about many
 * spots, as the board does while the mouse moves, needs only one. The key holds everything it depends on.
 */
const floods = new Map<string, Search>();
function searching(c: Ctx, start: Pt | Node[], pass: Pass, step: number): Search {
  const key = JSON.stringify([c, start instanceof Array ? start.map(n => [n.x, n.y, n.g]) : [start.x, start.y], pass, step]), old = floods.get(key);
  if (old) return old;
  if (floods.size >= 48) floods.clear();
  const made = search(c, start, pass, step);
  floods.set(key, made);
  return made;
}
/** Every spot within reach, the nearest first. */
function flood(c: Ctx, start: Pt | Node[], pass: Pass, step: number): readonly Node[] {
  const s = searching(c, start, pass, step);
  while (s.more());
  return s.out;
}
/** The same one at a time, so whoever stops early saves the rest of the search. */
function* nearest(c: Ctx, start: Pt | Node[], pass: Pass, step: number) {
  const s = searching(c, start, pass, step);
  for (let i = 0; i < s.out.length || s.more(); i++) yield s.out[i];
}

/** A search that goes on as far as it is asked to. `more` adds the next nearest spot to `out`, and is false when there are none left. */
interface Search { out: Node[]; more: () => boolean }
function search(c: Ctx, start: Pt | Node[], pass: Pass, step: number): Search {
  const W = Math.round(BOARD / step) + 1;
  const best = new Float64Array(W * W).fill(Infinity);
  const done = new Uint8Array(W * W);
  const spots: Pt[] = [];
  const out: Node[] = [];
  const heap = new Heap();
  const roots: Node[] = start instanceof Array ? start : [{ x: start.x, y: start.y, g: 0, prev: null }];
  const ok = (a: Pt, b: Pt) => segOk(c, a, b) && !(pass.avoid.length && crosses(c, a, b, pass.avoid));
  const tryEdge = (from: Node, i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= W) return;
    const k = j * W + i;
    if (done[k]) return;
    let p = spots[k];
    if (!p) { p = { x: i * step, y: j * step }; if (pass.snug) p = centred(c, p, step); spots[k] = p; }
    let link: Node | null = null;
    // Any-angle: prefer linking straight to the parent when that line is clear.
    for (const via of from.prev ? [from.prev, from] : [from]) {
      const flat = via.g + dist(via, p);
      // The least it could cost, before looking at heights.
      const least = flat - (pass.jump ? MAX_JUMP : 0);
      if (least > pass.max + EPS || least >= best[k] - EPS) continue;
      const g = via.g + spend(c, via, p, pass.jump);
      if (g > pass.max + EPS || g >= best[k] - EPS) continue;
      if (!ok(via, p)) continue;
      best[k] = g;
      link = via;
      // Nothing beats a straight line, unless it climbs: then the way round may be shorter.
      if (g <= flat + EPS) break;
    }
    if (link) heap.push({ ...p, g: best[k], prev: link });
  };
  const spread = (n: Node, i: number, j: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) tryEdge(n, i + dx, j + dy);
  };
  for (const root of roots) {
    const si = Math.floor(root.x / step), sj = Math.floor(root.y / step);
    for (const i of [si, si + 1]) for (const j of [sj, sj + 1]) tryEdge(root, i, j);
  }
  const more = () => {
    for (let n = heap.pop(); n; n = heap.pop()) {
      const i = Math.round(n.x / step), j = Math.round(n.y / step), k = j * W + i;
      if (done[k]) continue;
      done[k] = 1;
      out.push(n);
      spread(n, i, j);
      return true;
    }
    return false;
  };
  return { out, more };
}

function flyNodes(c: Ctx, start: Pt, max: number, step: number): Node[] {
  const root: Node = { ...start, g: 0, prev: null };
  const out: Node[] = [];
  for (let x = Math.ceil((start.x - max) / step) * step; x <= start.x + max; x += step)
    for (let y = Math.ceil((start.y - max) / step) * step; y <= start.y + max; y += step) {
      const p = { x, y }, g = dist(start, p);
      if (g <= max && restOk(c, p)) out.push({ ...p, g, prev: root });
    }
  return out;
}

interface Box { x0: number; x1: number; y0: number; y1: number }
interface Narrow extends Box { from: number[] }
const toBox = (p: Pt, b: Box) => Math.sqrt(Math.max(0, b.x0 - p.x, p.x - b.x1) ** 2 + Math.max(0, b.y0 - p.y, p.y - b.y1) ** 2);
/**
 * The gaps that one model fits through but the formation may not, and how far each model is from them. Only behind one of these is it
 * worth looking for ways one by one, which takes time. Too many do no harm.
 */
function narrows(c: Ctx, from: Pt[], p: Pass): Narrow[] {
  // How wide the formation is across gaps between pieces beside each other, and across any other.
  const across = (f: (o: Pt) => number) => Math.max(...c.offs.map(f)) - Math.min(...c.offs.map(f)) + 2 * BRUSH + STEP;
  const wx = across(o => o.x), wy = across(o => o.y), wide = Math.max(...c.offs.map(a => Math.max(...c.offs.map(b => dist(a, b))))) + 2 * BRUSH + STEP, out: Narrow[] = [];
  // Everything to stay clear of, and by how much. Centres may touch the edge of what is only avoided or climbed.
  const box = (t: { x: number; y: number; hw: number; hh: number; round?: boolean }, clear: number) => ({ x0: t.x - t.hw, x1: t.x + t.hw, y0: t.y - t.hh, y1: t.y + t.hh, t, clear });
  const edge = BOARD / 2, rims = [-1, 1].flatMap(k => [{ x: edge + k * (edge + 1), y: edge, hw: 1, hh: edge }, { x: edge, y: edge + k * (edge + 1), hw: edge, hh: 1 }]);
  const all = [...c.blocks.map(t => box(t, c.r - BRUSH)), ...c.bodies.map(m => box({ ...m, hw: 0, hh: 0 }, m.d)), ...[...p.avoid, ...c.high].map(t => box(t, 0)), ...rims.map(t => box(t, c.r))]
    .filter(b => from.some(m => toBox(m, b) <= p.max + b.clear + wide));
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
    const a = all[i], b = all[j], need = a.clear + b.clear;
    const x = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), y = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
    if (x * x + y * y > (need + wide) ** 2) continue;
    // Round ones are farther apart than their boxes.
    const apart = a.t.round && b.t.round ? dist(a.t, b.t) - a.t.hw - b.t.hw : a.t.round ? toBox(a.t, b) - a.t.hw : b.t.round ? toBox(b.t, a) - b.t.hw : Math.sqrt(x * x + y * y);
    if (apart < need - EPS || (!a.t.round && !b.t.round && ((!y && x > need + wx) || (!x && y > need + wy)))) continue;
    const span = (lo: number, hi: number) => (lo < hi ? [lo, hi] : [hi, lo]);
    const [x0, x1] = span(Math.max(a.x0, b.x0), Math.min(a.x1, b.x1)), [y0, y1] = span(Math.max(a.y0, b.y0), Math.min(a.y1, b.y1)), g = { x0, x1, y0, y1 };
    const far = from.map(m => toBox(m, g));
    if (far.some(d => d <= p.max)) out.push({ ...g, from: far });
  }
  return out;
}

const behind = (gaps: Narrow[], c: Ctx, to: Pt, max: number) => gaps.some(g => c.offs.some((o, i) => g.from[i] + toBox({ x: to.x + o.x, y: to.y + o.y }, g) <= max));

/** Everywhere a unit's anchor can get to over the given kind of ground. */
export function reach(s: GameState, u: Unit, max: number, ground: Ground = 'any', step = STEP): Node[] {
  if (u.inside !== undefined) return leaveSpots(s, u, max, ground, step);
  const c = context(s, u, undefined, max + MAX_JUMP);
  const start = { x: u.models[0].x, y: u.models[0].y };
  if (c.fly) return flyNodes(c, start, max, step);
  const seen = new Map<string, Node>(), list = passes(s, u, max, ground);
  for (const p of list)
    for (const n of flood(c, start, p, step)) {
      const k = `${n.x},${n.y}`;
      // Several jumps could lead farther than `pathTo` looks.
      if (!seen.has(k) && dist(start, n) <= p.max + MAX_JUMP + EPS && restOk(c, n)) seen.set(k, n);
    }
  // What the formation can't get to, its models may still reach one by one.
  for (const p of list.filter(p => !p.jump)) {
    const gaps = narrows(c, u.models, p);
    let ways: Lone[] | null = null;
    if (gaps.length) for (let x = Math.ceil((start.x - p.max) / step) * step; x <= start.x + p.max; x += step)
      for (let y = Math.ceil((start.y - p.max) / step) * step; y <= start.y + p.max; y += step) {
        const n = { x, y }, k = `${x},${y}`;
        if (seen.has(k) || dist(start, n) > p.max || !behind(gaps, c, n, p.max) || !restOk(c, n) || crosses(c, n, n, p.avoid)) continue;
        const all = each(ways ??= singly(s, u, max, p, step), moveAll(c.offs, n));
        if (all) seen.set(k, { x, y, g: farthest(all), prev: null });
      }
  }
  return [...seen.values()];
}

function describe(s: GameState, u: Unit, c: Ctx, end: Node, jump = false): Path {
  const pts: Pt[] = [];
  for (let n: Node | null = end; n; n = n.prev) pts.unshift({ x: n.x, y: n.y });
  const over = (f: (t: Terrain) => boolean) => {
    const ts = s.terrain.filter(f);
    return pts.slice(1).some((p, i) => crosses(c, pts[i], p, ts));
  };
  return {
    pts, len: end.g,
    difficult: !c.fly && !unitHas(u, 'Strider') && over(isDifficult),
    dangerous: !c.fly && over(t => t.kind === 'mines'),
    jumps: !jump || c.fly ? [] : pts.slice(1).map((p, i) => ({ i, ...vertical(c, pts[i], p, true) }))
      .filter(v => v.dice).map(({ i, dice, fall }) => ({ i, dice, fall })),
  };
}

export function pathTo(s: GameState, u: Unit, to: Pt, max: number, jumps = true): Path | null {
  if (u.inside !== undefined) return leavePath(s, u, to, max);
  const c = context(s, u, undefined, max + MAX_JUMP);
  const root: Node = { x: u.models[0].x, y: u.models[0].y, g: 0, prev: null };
  const d = dist(root, to);
  // A charge can leave a unit against the side of a platform, and it may always stay there.
  if (!(d < EPS ? segOk(c, to, to) : restOk(c, to))) return null;
  const direct: Node = { ...to, g: d, prev: root };
  if (c.fly) return d > max + EPS ? null : describe(s, u, c, direct);
  for (const p of passes(s, u, max, 'any')) {
    if (p.jump && !jumps) break;
    if (d > p.max + (p.jump ? MAX_JUMP : 0) + EPS) continue;
    const ok = (a: Pt) => segOk(c, a, to) && !crosses(c, a, to, p.avoid);
    const cost = spend(c, root, to, p.jump), straight = cost <= p.max + EPS && ok(root) ? { ...direct, g: cost } : null;
    // A straight line that climbs can be longer than the way round.
    if (straight && cost <= d + EPS) return describe(s, u, c, straight, p.jump);
    let way: Path | null = null;
    // Neither grid always finds the shortest route, so try the coarse one too. Without it, spots
    // that `reach` offers an AI on the 1" grid could be refused here by a fraction of an inch.
    for (const step of [STEP, 1]) {
      const cap = straight ? cost - EPS : p.max + EPS;
      let hit: Node | null = null;
      for (const n of nearest(c, root, p, step)) {
        // The rest can only be longer, unless a jump shortens it.
        if (hit && n.g >= hit.g) { if (p.jump) continue; break; }
        // The least it could cost, before looking at heights, which takes longer.
        const least = n.g + Math.max(0, dist(n, to) - (p.jump ? MAX_JUMP : 0));
        if (least > cap || (hit && least >= hit.g)) continue;
        const g = n.g + spend(c, n, to, p.jump);
        if (g <= cap && (!hit || g < hit.g) && ok(n)) hit = { ...to, g, prev: n };
      }
      if (hit) { way = describe(s, u, c, hit, p.jump); break; }
    }
    if (!way && straight) way = describe(s, u, c, straight, p.jump);
    if (!p.jump && !(way && way.len <= d + DETOUR) && !crosses(c, to, to, p.avoid) && behind(narrows(c, u.models, p), c, to, p.max)) {
      // Both grids again, for the same reason.
      for (const step of [STEP, 1]) {
        const list = singly(s, u, max, p, step), all = each(list, moveAll(c.offs, to));
        if (!all) continue;
        if (!way || farthest(all) < way.len - DETOUR) way = march(s, list, all);
        break;
      }
    }
    if (way) return way;
  }
  return null;
}

/** A formation goes this much farther before its models take a shorter way one by one. */
export const DETOUR = 0.5;
/** One model of a unit in the open, and its way to any spot by itself over one kind of ground. */
interface Lone extends Pick<Walk, 'way'> { one: Unit; c: Ctx }
/** Each model on its own. Nobody in its unit is in its way. */
function singly(s: GameState, u: Unit, max: number, p: Pass, step = STEP, target?: Unit): Lone[] {
  return u.models.map(m => {
    const one = alone(u, m), c = { ...context(s, one, target, max), brush: BRUSH };
    // If one of them can't get there, the others needn't look.
    let w: Walk | null = null;
    return { one, c, way: to => (w ??= walk(c, [{ x: m.x, y: m.y, g: 0, prev: null }], { ...p, snug: true }, step)).way(to) };
  });
}
/** Everyone's way to its own place, or null if somebody can't get there. */
function each(ways: Pick<Walk, 'way'>[], at: Pt[]): Node[] | null {
  const out: Node[] = [];
  for (let k = 0; k < at.length; k++) {
    const n = ways[k].way(at[k]);
    if (!n) return null;
    out.push(n);
  }
  return out;
}
/** The route of a unit whose models go one by one. The one with the longest way decides. */
function march(s: GameState, all: Pick<Lone, 'one' | 'c'>[], ways: Node[]): Path {
  const list = ways.map((n, k) => describe(s, all[k].one, all[k].c, n));
  return { pts: list[0].pts, len: farthest(ways), difficult: list.some(l => l.difficult), dangerous: list.some(l => l.dangerous), jumps: [], lanes: list.map(l => l.pts) };
}

/**
 * Straight step from an anchor into contact along the closest pair of models. `up` is any height left between them, which is too much if
 * one of them stands on a building: nobody fights from one storey to another. A target at a `door` is on the ground.
 */
function touch(c: Ctx, target: Unit, n: Pt, door = false): Pt & { d: number; up: number } {
  const rr = c.r + baseRadius(target.def);
  let best = { d: Infinity, x: n.x, y: n.y }, pair: [Pt, Pt] | null = null;
  for (const o of c.offs) for (const m of target.models) {
    const ax = n.x + o.x, ay = n.y + o.y;
    const full = Math.sqrt((m.x - ax) ** 2 + (m.y - ay) ** 2), d = Math.max(0, full - rr - CONTACT);
    if (d < best.d) { best = { d, x: n.x + ((m.x - ax) / full) * d, y: n.y + ((m.y - ay) / full) * d }; pair = [o, m]; }
  }
  if (!c.high.length || !pair || door) return { ...best, up: 0 };
  const end = { x: best.x + pair[0].x, y: best.y + pair[0].y };
  if (storeysApart(end, pair[1], c.high)) return { ...best, up: Infinity };
  return { ...best, up: c.fly ? 0 : climb(levelAt(end, c.high), levelAt(pair[1], c.high), false, false, { dice: 0, fall: 0 }) };
}

/**
 * Shortest route that ends in base contact with the target. The AIs never jump, so they skip looking for it. A unit in a building
 * is charged on its own floor, or at a door if it is on the ground floor and has no room beside it. No unit is safe because it takes up
 * all the room on a floor or a roof: chargers then squeeze in beside it.
 * `max` is the charger's own move, before any Shrouding of the target.
 */
export function chargePath(s: GameState, u: Unit, target: Unit, max: number, jumps = true): Path | null {
  max = rangeOn(max, target, true);
  if (gap(u, target) > max + (jumps ? MAX_JUMP : 0)) return null;
  if (target.inside === undefined) {
    return (u.inside === undefined ? chargeTo(s, u, target, max, jumps) : leaveCharge(s, u, target, max)) ?? squeezeUp(s, u, target, max);
  }
  const i = target.inside, b = s.terrain[i], r = baseRadius(target.def), g = target.floor ?? 0;
  const a = access(s, u, i, max), { path, free } = a ? chargeIn(s, u, target, a) : { path: null, free: true };
  if (path) return path;
  if (u.inside === undefined && !g) {
    const door = shortest(doorsOf(b, s.terrain).map(k => chargeTo(s, u, { ...target, models: [{ x: k.x - k.nx * r, y: k.y - k.ny * r, w: 0 }] }, max, jumps, b)));
    if (door) return door;
  }
  return a && !free ? squeezeIn(s, u, target, a) : null;
}
const shortest = (list: (Path | null)[]) => list.reduce((a, b) => (b && (!a || b.len < a.len) ? b : a), null);

/** `inside` is the building that the target is in. */
function chargeTo(s: GameState, u: Unit, target: Unit, max: number, jumps: boolean, inside?: Terrain): Path | null {
  if (gap(u, target) > max + (jumps ? MAX_JUMP : 0)) return null;
  const c = context(s, u, target, max + MAX_JUMP);
  const root: Node = { x: u.models[0].x, y: u.models[0].y, g: 0, prev: null };
  const rr = c.r + baseRadius(target.def);
  const contact = (n: Pt) => touch(c, target, n, !!inside);
  /** Whoever charges a door stays outside, and off the roof. */
  const clear = (e: Pt) => !inside || c.offs.every(o => !ptInside({ x: e.x + o.x, y: e.y + o.y }, inside));
  const finish = (n: Node, jump = false): Node => {
    const k = contact(n);
    return { x: k.x, y: k.y, g: n.g + spend(c, n, k, jump) + k.up, prev: n };
  };
  if (c.fly) {
    const e = finish(root);
    if (e.g <= max && segOk(c, e, e) && clear(e)) return describe(s, u, c, e);
    const alt = flyNodes(c, root, max, STEP)
      .map(n => ({ n, k: contact(n).d })).filter(a => a.k <= STEP && a.n.g + a.k <= max)
      .sort((a, b) => a.n.g + a.k - b.n.g - b.k)
      .find(a => { const f = finish(a.n); return f.g <= max && segOk(c, f, f) && clear(f); });
    return alt ? describe(s, u, c, finish(alt.n)) : null;
  }
  /**
   * Is there a spot beside the target that could do, if the way there were as short as can be? Looking for one is much
   * quicker than searching for routes, which is wasted if there is none. A jump can be shorter, so this says nothing about those.
   */
  const R = rr + CONTACT + 1.5, xs = c.offs.map(o => o.x), ys = c.offs.map(o => o.y), tx = target.models.map(m => m.x), ty = target.models.map(m => m.y);
  const from = (t: number[], o: number[]) => Math.max(0, Math.floor((Math.min(...t) - Math.max(...o) - R) / STEP));
  const upTo = (t: number[], o: number[]) => Math.min(BOARD / STEP, Math.ceil((Math.max(...t) - Math.min(...o) + R) / STEP));
  const hope = (far: number, ok: (n: Node) => Node | null) => {
    for (let i = from(tx, xs); i <= upTo(tx, xs); i++) for (let j = from(ty, ys); j <= upTo(ty, ys); j++) {
      const n = { x: i * STEP, y: j * STEP }, g = dist(root, n) - EPS;
      if (g <= far + EPS && contact(n).d <= 1.5 && ok({ ...n, g, prev: null })) return true;
    }
    return false;
  };
  let spots: (Pt & { up: number; d: number })[] | null = null;
  /** One by one, if that is shorter than `than`. */
  const filed = (p: Pass, than: number): Path | null => {
    spots ??= beside(c, target, !!inside).filter(clear).map(k => ({ x: k.x, y: k.y, up: k.up, d: dist(root, k) + k.up })).sort((a, b) => a.d - b.d);
    const gaps = narrows(c, u.models, p);
    let list: Lone[] | null = null, best: { all: Node[]; len: number } | null = null;
    for (const k of spots) {
      if (k.d > p.max + EPS || k.d >= (best?.len ?? than)) break;
      if (!behind(gaps, c, k, p.max) || crosses(c, k, k, p.avoid)) continue;
      list ??= singly(s, u, max, p, STEP, target);
      const all = each(list, moveAll(c.offs, k)), len = all ? farthest(all) + k.up : Infinity;
      if (all && len <= p.max + EPS && len < (best?.len ?? than)) best = { all, len };
    }
    return list && best && { ...march(s, list, best.all), len: best.len };
  };
  for (const p of passes(s, u, max, 'any')) {
    if (p.jump && !jumps) break;
    const ok = (n: Node) => {
      const e = finish(n, p.jump);
      return e.g <= p.max + EPS && clear(e) && segOk(c, n, e) && !crosses(c, n, e, p.avoid) ? e : null;
    };
    const direct = ok(root);
    // As in `pathTo`: one that climbs can be longer than the way round.
    if (direct && direct.g <= dist(root, direct) + EPS) return describe(s, u, c, direct, p.jump);
    let best = direct;
    if (direct || p.jump || hope(p.max, ok)) for (const n of nearest(c, root, p, STEP)) {
      // They come nearest first, so the rest can only be longer.
      if (best && n.g >= best.g) break;
      if (contact(n).d > 1.5) continue;
      const e = ok(n);
      if (e && (!best || e.g < best.g - EPS)) best = e;
    }
    // How long it is doesn't matter to the AIs.
    const row = p.jump || (best && !jumps) || (best && best.g <= dist(root, best) + DETOUR) ? null : filed(p, best ? best.g - DETOUR : Infinity);
    if (row) return row;
    if (best) return describe(s, u, c, best, p.jump);
  }
  return null;
}

// ---- Buildings ----

const LAST = <T>(a: T[]) => a[a.length - 1];
const alone = (u: Unit, at: Pt): Unit => { const { inside: _, floor: __, ...rest } = u; return { ...rest, models: [{ x: at.x, y: at.y, w: 0 }] }; };
/** Right outside a door. */
const step = (d: Door, r: number): Pt => ({ x: d.x + d.nx * (r + 0.05), y: d.y + d.ny * (r + 0.05) });

const floorAt = (u: { floor?: number }) => u.floor ?? 0;
/** Are both on the same floor of the same building, or both outside? */
export const sameRoom = (a: { inside?: number; floor?: number }, b: { inside?: number; floor?: number }) =>
  a.inside === b.inside && (a.inside === undefined || floorAt(a) === floorAt(b));

/** The unit as if it stood at `to`, outside or on a floor of a building. It lines up again when it goes in or comes out. */
export function standing(s: GameState, u: Unit, to: Pt, into?: number, floor = 0): Unit {
  const a = u.models[0], { inside: _, floor: __, ...rest } = u;
  const put = (at: Pt[]) => u.models.map((m, i) => ({ ...m, x: at[i].x, y: at[i].y }));
  const spots = into === undefined ? null : lineUp(s, u, into, floor, to);
  if (into !== undefined) return { ...rest, models: put(spots ?? formation(to, u.models.length, baseRadius(u.def))), inside: into, ...(floor ? { floor } : {}) };
  if (u.inside !== undefined) return { ...rest, models: put(formation(to, u.models.length, baseRadius(u.def))) };
  return { ...u, models: u.models.map(m => ({ ...m, x: m.x + to.x - a.x, y: m.y + to.y - a.y })) };
}
/** The unit at the end of a route on which its models go one by one. */
export function arrived(u: Unit, path: Pick<Path, 'lanes' | 'into' | 'floor'>): Unit {
  const out = { ...u, models: u.models.map(m => ({ ...m })) };
  follow(out, { pts: [], len: 0, difficult: false, dangerous: false, jumps: [], ...path });
  return out;
}
/** Makes the move: to the end of a route, and in or out of a building if it leads there. */
export function follow(u: Unit, path: Path) {
  if (!path.lanes) return shift(u, LAST(path.pts));
  path.lanes.forEach((l, i) => { u.models[i].x = LAST(l).x; u.models[i].y = LAST(l).y; });
  delete u.inside; delete u.floor;
  if (path.into !== undefined) { u.inside = path.into; if (path.floor) u.floor = path.floor; }
}

/** Could this unit be in that building at all? */
export const mayEnter = (s: GameState, u: Unit, i: number) => enterable(s.terrain[i]) && u.def.tough < TOO_BIG;

/** Is there room for these bases on a floor: clear of its walls and stairs, and 1" from other units there? A `target` may be touched. */
function fitsIn(s: GameState, u: Unit, i: number, floor: number, target?: Unit): (at: Pt[]) => boolean {
  const t = s.terrain[i], room = roomOf(t), stairs = stairsOf(t), r = baseRadius(u.def), here = { inside: i, floor };
  const bodies = onBoard(s).filter(o => o.id !== u.id && sameRoom(o, here)).flatMap(o => {
    // Those that are closer already just don't get closer.
    const keep = o.id === target?.id ? 0 : sameRoom(u, here) ? Math.min(1, gap(u, o)) : 1, d = keep + r + baseRadius(o.def) - EPS;
    return o.models.map(m => ({ m, d }));
  });
  return at => at.every(p => Math.abs(p.x - room.x) + r <= room.hw + EPS && Math.abs(p.y - room.y) + r <= room.hh + EPS
    && stairs.every(k => dist(k, p) >= r + WINDING - EPS) && bodies.every(b => dist(b.m, p) >= b.d));
}
/** The ways a unit can line up in a building: as it stands now, or closer together and turned a quarter at a time. */
function lineups(u: Unit): Pt[][] {
  const a = u.models[0], n = u.models.length, k = (2 * baseRadius(u.def) + 0.04) / (2 * baseRadius(u.def) + 0.2);
  const now = u.models.map(m => ({ x: m.x - a.x, y: m.y - a.y }));
  if (n === 1) return [now];
  let o = formation({ x: 0, y: 0 }, n, baseRadius(u.def)).map(p => ({ x: p.x * k, y: p.y * k }));
  const out = [now];
  for (let q = 0; q < 4; q++) { out.push(o); o = o.map(p => ({ x: -p.y, y: p.x })); }
  return out;
}
const moveAll = (offs: Pt[], to: Pt) => offs.map(o => ({ x: to.x + o.x, y: to.y + o.y }));
/** Where the models stand on a floor with the first of them at `to`, or null if they don't fit. `also` is what else must be true of their places. */
function lineUp(s: GameState, u: Unit, i: number, floor: number, to: Pt, also: (at: Pt[]) => boolean = () => true): Pt[] | null {
  const ok = fitsIn(s, u, i, floor);
  for (const o of lineups(u)) { const at = moveAll(o, to); if (ok(at) && also(at)) return at; }
  return null;
}
/** Every way to stand on a floor, on a quarter-inch grid. The first model of each is where the unit goes. */
export function berths(s: GameState, u: Unit, i: number, floor: number, also: (at: Pt[]) => boolean = () => true): Pt[][] {
  if (!mayEnter(s, u, i) || !(floor >= 0 && floor < floorsOf(s.terrain[i]))) return [];
  const ok = fitsIn(s, u, i, floor), all = lineups(u), room = roomOf(s.terrain[i]), out: Pt[][] = [];
  const nx = Math.floor(room.hw / 0.25), ny = Math.floor(room.hh / 0.25);
  for (let x = -nx; x <= nx; x++) for (let y = -ny; y <= ny; y++) for (const o of all) {
    const at = moveAll(o, { x: room.x + x * 0.25, y: room.y + y * 0.25 });
    if (ok(at) && also(at)) { out.push(at); break; }
  }
  return out;
}

/** The way up or down inside a building, for showing it: from one floor to another, near `from`. */
function rise(t: Terrain, from: Pt, a: number, b: number): Step[] {
  const out: Step[] = [], up = b > a;
  for (let f = a; f !== b; f += up ? 1 : -1) {
    const [foot, head] = flight(t, from), low = up ? f : f - 1, way: Step[] = [...foot.map(p => ({ ...p, h: heightOf(t, low) })), { ...head, h: heightOf(t, low + 1) }];
    out.push(...(up ? way : way.reverse()));
  }
  return out;
}

/** How one model can get into a building: what it costs to stand at a spot on one of its floors, right behind a door, window or hatch. */
interface Entry extends Pt { g: number; floor: number; lane: Step[]; difficult: boolean; dangerous: boolean }
/** Every way in for each model of a unit, for `settleIn`. Null if one of them has none. */
export interface Access { i: number; max: number; slow: number; ways: Entry[][] }
export function access(s: GameState, u: Unit, i: number, max: number): Access | null {
  if (!mayEnter(s, u, i)) return null;
  const t = s.terrain[i], r = baseRadius(u.def), slow = unitHas(u, 'Strider') || unitHas(u, 'Flying') ? max : slowly(s, u, max), f = floorAt(u);
  const clean = { difficult: false, dangerous: false }, ways: Entry[][] = u.models.map(() => []);
  if (u.inside === i) {
    u.models.forEach((m, k) => ways[k].push({ x: m.x, y: m.y, g: 0, floor: f, lane: [{ x: m.x, y: m.y, h: heightOf(t, f) }], ...clean }));
    return { i, max, slow, ways };
  }
  if (u.models.every(m => dist(m, t) > max + Math.hypot(t.hw, t.hh))) return null;
  const all = openingsOf(t, s.terrain).filter(d => d.to === undefined);
  if (u.inside !== undefined) {
    const b = s.terrain[u.inside];
    for (const d of openingsOf(b, s.terrain)) if (d.to === i) u.models.forEach((m, k) => {
      const on = floorAtHeight(t, heightOf(b, d.floor)), g = dist(m, d) + stairs(b, d.floor, f);
      if (on >= 0 && on < floorsOf(t) && g <= max) ways[k].push({ x: d.x, y: d.y, g, floor: on, lane: [{ x: m.x, y: m.y, h: heightOf(b, f) }, ...rise(b, m, f, d.floor), { x: d.x, y: d.y, h: heightOf(b, d.floor) }], ...clean });
    });
    // Or out of this one and across.
    if (ways.some(w => !w.length)) for (const e of exits(s, u, max, 'any')) for (const d of all) {
      const n = e.way(step(d, r));
      if (!n || n.g + r > max) continue;
      const p = describe(s, e.one, e.c, n);
      u.models.forEach((_, k) => ways[k].push({ x: d.x, y: d.y, g: n.g + dist(n, d), floor: d.floor, lane: [...outward(s, u, k, e, p), { x: d.x, y: d.y, h: heightOf(t, d.floor) }], difficult: p.difficult, dangerous: p.dangerous }));
    }
  } else for (const [k, m] of u.models.entries()) {
    const level = levelAt(m, s.terrain);
    // Down through the hatch.
    if (level === t.h && ptInside(m, t)) ways[k].push({ x: m.x, y: m.y, g: hatch(t), floor: floorsOf(t) - 1, lane: [{ x: m.x, y: m.y }, { x: m.x, y: m.y, h: heightOf(t, floorsOf(t) - 1) }], ...clean });
    // The nearest ones are enough, and looking for routes takes time.
    const near = all.map(d => ({ d, out: step(d, r) })).map(e => ({ ...e, far: dist(m, e.out) + Math.max(0, heightOf(t, e.d.floor) - level) })).filter(e => e.far <= max).sort((a, b) => a.far - b.far).slice(0, 5);
    for (const { d, out } of near) {
      const p = pathTo(s, alone(u, m), out, max, false);
      if (p) ways[k].push({ x: d.x, y: d.y, g: p.len + dist(out, d), floor: d.floor, lane: [...p.pts, { x: d.x, y: d.y, h: heightOf(t, d.floor) }], difficult: p.difficult, dangerous: p.dangerous });
    }
    // They go in together or not at all, so the others needn't look.
    if (!ways[k].length) return null;
  }
  return ways.every(w => w.length) ? { i, max, slow, ways } : null;
}
/** The shortest way for one model to a spot on a floor. */
function wayIn(t: Terrain, a: Access, k: number, p: Pt, floor: number): { e: Entry; g: number } | null {
  let e: Entry | null = null, g = Infinity;
  for (const w of a.ways[k]) {
    const d = w.g + dist(w, p) + stairs(t, w.floor, floor);
    if (d < g && d <= (w.difficult ? a.slow : a.max) + EPS) { e = w; g = d; }
  }
  return e && { e, g };
}
/** The way to these spots on a floor. Every model walks there by itself, and the one with the longest way decides. */
export function settleIn(s: GameState, a: Access, at: Pt[], floor: number): Path | null {
  const lanes: Step[][] = [], t = s.terrain[a.i];
  let len = 0, difficult = false, dangerous = false;
  for (let k = 0; k < at.length; k++) {
    const way = wayIn(t, a, k, at[k], floor);
    if (!way) return null;
    const { e: best, g } = way;
    lanes.push([...best.lane, ...rise(t, best, best.floor, floor), { ...at[k], h: heightOf(t, floor) }]);
    len = Math.max(len, g);
    difficult ||= best.difficult;
    dangerous ||= best.dangerous;
  }
  if (difficult && len > a.slow + EPS) return null;
  return { pts: lanes[0], len, difficult, dangerous, jumps: [], lanes, into: a.i, ...(floor ? { floor } : {}) };
}
/** To a floor of a building, by doors, windows and stairs. Without `to` it goes as close to the middle as it can. */
export function enterPath(s: GameState, u: Unit, i: number, max: number, floor = 0, to?: Pt): Path | null {
  if (!mayEnter(s, u, i) || !(Number.isInteger(floor) && floor >= 0 && floor < floorsOf(s.terrain[i]))) return null;
  const at = to && lineUp(s, u, i, floor, to);
  if (to && !at) return null;
  const a = access(s, u, i, max);
  if (!a) return null;
  if (at) return settleIn(s, a, at, floor);
  const mid = roomOf(s.terrain[i]), far = (b: Pt[]) => b.reduce((n, p) => n + dist(p, mid), 0);
  for (const { b } of berths(s, u, i, floor).map(b => ({ b, d: far(b) })).sort((x, y) => x.d - y.d)) { const p = settleIn(s, a, b, floor); if (p) return p; }
  return null;
}

/** Where one model can walk from `roots` over one kind of ground. `way` gives its route to any spot. */
interface Walk { nodes: readonly Node[]; way: (to: Pt) => Node | null }
function walk(c: Ctx, roots: Node[], p: Pass, step = STEP): Walk {
  if (c.fly) return { nodes: roots.flatMap(n => flyNodes(c, n, p.max - n.g, STEP).map(k => ({ ...k, g: k.g + n.g, prev: n }))), way: to => {
    const from = roots.reduce((x, y) => (y.g + dist(y, to) < x.g + dist(x, to) ? y : x)), g = from.g + dist(from, to);
    return g <= p.max + EPS ? { ...to, g, prev: from } : null;
  } };
  const nodes = flood(c, roots, p, step), grid = new Map(nodes.map(n => [Math.round(n.x / step) * 1000 + Math.round(n.y / step), n]));
  return { nodes, way: to => {
    let best: Node | null = null;
    const i = Math.floor(to.x / step), j = Math.floor(to.y / step);
    for (const n of [...roots, grid.get(i * 1000 + j), grid.get(i * 1000 + j + 1), grid.get(i * 1000 + 1000 + j), grid.get(i * 1000 + 1000 + j + 1)]) {
      if (!n || n.g + dist(n, to) > (best?.g ?? p.max + EPS)) continue;
      const g = n.g + spend(c, n, to);
      if (g > p.max + EPS || (best && g >= best.g) || !segOk(c, n, to) || crosses(c, n, to, p.avoid)) continue;
      best = { x: to.x, y: to.y, g, prev: n };
    }
    return best;
  } };
}

/** All the ways out of a building over one kind of ground. The way to the door or window is in the length of a route. */
interface Exit extends Walk { one: Unit; c: Ctx; doors: { d: Opening; root: Node }[] }
/** The best kinds of ground come first. `past` says which other models can be passed. */
function exits(s: GameState, u: Unit, max: number, ground: Ground, target?: Unit, past: (p: Pt) => boolean = () => false): Exit[] {
  const r = baseRadius(u.def), b = s.terrain[u.inside!], one = alone(u, b), c = context(s, one, target, Infinity, true);
  c.bodies = c.bodies.filter(m => !past(m));
  const doors = openingsOf(b, s.terrain).filter(d => d.to === undefined).map(d => {
    const out = step(d, r);
    return { d, root: { ...out, g: Math.max(...u.models.map(m => dist(m, d))) + stairs(b, d.floor, floorAt(u)) + dist(d, out), prev: null } as Node };
  }).filter(e => e.root.g <= max && segOk(c, e.root, e.root));
  if (!doors.length) return [];
  return passes(s, one, max, ground).filter(p => !p.jump).map(p => ({ one, c, doors, ...walk(c, doors.map(e => e.root), p) }));
}
/** One model's way from where it stands in a building to the end of a route outside. */
function outward(s: GameState, u: Unit, k: number, e: Exit, p: Path): Step[] {
  const m = u.models[k], from = p.pts[0], f = floorAt(u), b = s.terrain[u.inside!], { d } = e.doors.find(x => x.root.x === from.x && x.root.y === from.y)!;
  return [{ x: m.x, y: m.y, h: heightOf(b, f) }, ...rise(b, m, f, d.floor), { x: d.x, y: d.y, h: heightOf(b, d.floor) }, ...p.pts];
}
/** The unit lined up outside, to see where it could stand. */
const linedUp = (s: GameState, u: Unit, target?: Unit) => {
  const { inside: _, floor: __, ...rest } = u, at = doorsOf(s.terrain[u.inside!], s.terrain)[0] ?? u.models[0];
  return context(s, { ...rest, models: formation(at, u.models.length, baseRadius(u.def)).map(p => ({ ...p, w: 0 })) }, target, Infinity, true);
};
/** Everyone's way out to the formation at `to`, or null if somebody can't get there. */
const file = (e: Exit, offs: Pt[], to: Pt) => each(offs.map(() => e), moveAll(offs, to));
const farthest = (ways: Node[]) => Math.max(...ways.map(n => n.g));
function leave(s: GameState, u: Unit, e: Exit, ways: Node[]): Path {
  const all = ways.map(n => describe(s, e.one, e.c, n)), lanes = all.map((p, k) => outward(s, u, k, e, p));
  return { pts: lanes[0], len: farthest(ways), difficult: all.some(p => p.difficult), dangerous: all.some(p => p.dangerous), jumps: [], lanes };
}
/** Up the stairs and the ladder to the roof right above. The ladder costs only its height. */
function roofPath(s: GameState, u: Unit, at: Pt[], max: number): Path | null {
  const b = s.terrain[u.inside!], top = floorsOf(b) - 1, f = floorAt(u);
  if (!at.every(p => ptInside(p, b) && levelAt(p, s.terrain) === b.h)) return null;
  const len = Math.max(...at.map((p, k) => dist(p, u.models[k]))) + stairs(b, top, f) + hatch(b);
  if (len > max + EPS) return null;
  const lanes = u.models.map((m, k): Step[] => [{ x: m.x, y: m.y, h: heightOf(b, f) }, ...rise(b, m, f, top), { x: m.x, y: m.y, h: heightOf(b, top) }, { x: m.x, y: m.y, h: b.h! }, at[k]]);
  return { pts: lanes[0], len, difficult: false, dangerous: false, jumps: [], lanes };
}
function leavePath(s: GameState, u: Unit, to: Pt, max: number): Path | null {
  const c = linedUp(s, u);
  if (!restOk(c, to)) return null;
  const roof = roofPath(s, u, moveAll(c.offs, to), max);
  if (roof) return roof;
  for (const e of exits(s, u, max, 'any')) { const ways = file(e, c.offs, to); if (ways) return leave(s, u, e, ways); }
  return null;
}
function leaveSpots(s: GameState, u: Unit, max: number, ground: Ground, step: number): Node[] {
  const c = linedUp(s, u), seen = new Map<string, Node>(), b = s.terrain[u.inside!];
  for (let x = Math.ceil((b.x - b.hw) / step) * step; x <= b.x + b.hw; x += step) for (let y = Math.ceil((b.y - b.hh) / step) * step; y <= b.y + b.hh; y += step) {
    const p = roofPath(s, u, moveAll(c.offs, { x, y }), max);
    if (p && restOk(c, { x, y })) seen.set(`${x},${y}`, { x, y, g: p.len, prev: null });
  }
  for (const e of exits(s, u, max, ground)) for (const n of e.nodes) {
    const k = `${n.x},${n.y}`;
    if (n.x % step || n.y % step || seen.has(k) || !restOk(c, n)) continue;
    const ways = file(e, c.offs, n);
    if (ways) seen.set(k, { x: n.x, y: n.y, g: farthest(ways), prev: null });
  }
  return [...seen.values()];
}
/** Everywhere outside that the unit could stand in contact with the target, going by what is in the way there. */
function beside(c: Ctx, target: Unit, door = false): (Pt & { up: number })[] {
  const R = 3 + c.r + baseRadius(target.def), out: (Pt & { up: number })[] = [];
  const lo = (a: number[], o: number[]) => Math.floor((Math.min(...a) - Math.max(...o) - R) / STEP), hi = (a: number[], o: number[]) => Math.ceil((Math.max(...a) - Math.min(...o) + R) / STEP);
  const xs = c.offs.map(o => o.x), ys = c.offs.map(o => o.y), tx = target.models.map(m => m.x), ty = target.models.map(m => m.y);
  for (let i = lo(tx, xs); i <= hi(tx, xs); i++) for (let j = lo(ty, ys); j <= hi(ty, ys); j++) {
    const k = touch(c, target, { x: i * STEP, y: j * STEP }, door);
    if (k.d <= 1.5 && segOk(c, k, k)) out.push(k);
  }
  return out;
}
/** Out of a building and into an enemy, also up the ladder to its roof. */
function leaveCharge(s: GameState, u: Unit, target: Unit, max: number): Path | null {
  const c = linedUp(s, u, target), spots = beside(c, target);
  const up = shortest(spots.filter(k => !k.up).map(k => roofPath(s, u, moveAll(c.offs, k), max)));
  if (up) return up;
  for (const e of exits(s, u, max, 'any', target)) {
    let best: { ways: Node[]; len: number } | null = null;
    for (const k of spots) {
      const ways = file(e, c.offs, k), len = ways ? farthest(ways) + k.up : Infinity;
      if (ways && len <= max + EPS && (!best || len < best.len)) best = { ways, len };
    }
    if (best) return { ...leave(s, u, e, best.ways), len: best.len };
  }
  return null;
}
/** Into contact with an enemy on the floor where it stands. `free` is whether there is any room beside it, near enough or not. */
function chargeIn(s: GameState, u: Unit, target: Unit, a: Access): { path: Path | null; free: boolean } {
  const i = a.i, floor = floorAt(target);
  const ok = fitsIn(s, u, i, floor, target), all = lineups(u), d = baseRadius(u.def) + baseRadius(target.def) + CONTACT;
  let path: Path | null = null, free = false;
  for (const m of target.models) for (let k = 0; k < 16; k++) for (const o of all) {
    const at = moveAll(o, { x: m.x + Math.cos(k * Math.PI / 8) * d, y: m.y + Math.sin(k * Math.PI / 8) * d });
    if (!ok(at)) continue;
    free = true;
    const p = settleIn(s, a, at, floor);
    if (p && (!path || p.len < path.len)) path = p;
  }
  return { path, free };
}

/** How near a charger has to get to its target where there is no room beside it. */
const SQUEEZED = 0.25;
/**
 * Where chargers stand if a floor or roof has no room beside their target: each of them by itself, as near to it as can be. Half off the
 * edge or on the stairs will do, and into another base only if there is nowhere else. `poor` is how bad a spot is for other reasons, in
 * inches, and `way` how far a model has to go there. Null if they don't get there.
 */
function squeeze(s: GameState, u: Unit, target: Unit, foes: Pt[], spots: Pt[], poor: (p: Pt) => number, way: (k: number, p: Pt) => number): Pt[] | null {
  const r = baseRadius(u.def), rr = r + baseRadius(target.def), at: (Pt | undefined)[] = u.models.map(() => undefined);
  const bodies = onBoard(s).filter(o => o.id !== u.id && sameRoom(o, target)).flatMap(o => o.models.map(m => ({ x: m.x, y: m.y, d: r + baseRadius(o.def) })));
  const list = spots.map(p => ({ p, gap: Math.max(0, Math.min(...foes.map(m => dist(p, m))) - rr), bad: poor(p) }));
  const into = (p: Pt) => bodies.reduce((a, b) => a + Math.max(0, b.d - dist(p, b)), 0);
  // If even the nearest free spot is farther away than that, because others stand around the target, it is near enough.
  const near = Math.max(SQUEEZED, Math.min(...list.filter(e => into(e.p) < 0.05).map(e => e.gap)) + 0.1);
  for (let n = 0; n < at.length; n++) {
    let best: { k: number; p: Pt; v: number } | null = null;
    for (const e of list) {
      if (!n && e.gap > (Number.isFinite(near) ? near : SQUEEZED)) continue;
      const v = e.gap + e.bad + 10 * into(e.p);
      if (best && v >= best.v) continue;
      // Whoever is closest goes there.
      for (let k = 0; k < at.length; k++) {
        if (at[k]) continue;
        const g = way(k, e.p) * 0.1;
        if (v + g < (best?.v ?? Infinity)) best = { k, p: e.p, v: v + g };
      }
    }
    if (!best) return null;
    at[best.k] = { x: best.p.x, y: best.p.y };
    bodies.push({ ...best.p, d: 2 * r });
  }
  return inLine(at as Pt[], 2 * r + 1, way);
}
/** The same spots, shared out so that whoever is left stays together when losses come off the end, if everyone can get to theirs. */
function inLine(at: Pt[], link: number, way: (k: number, p: Pt) => number): Pt[] {
  for (const first of at) {
    const out = [first], rest = at.filter(p => p !== first);
    for (let n; (n = rest.findIndex(p => out.some(o => dist(o, p) <= link))) >= 0;) out.push(...rest.splice(n, 1));
    if (!rest.length && out.every((p, k) => Number.isFinite(way(k, p)))) return out;
  }
  return at;
}
/** Spots to squeeze in at: all over a building, and right beside each enemy. */
function crannies(t: Terrain, foes: Pt[], d: number): Pt[] {
  const out: Pt[] = foes.flatMap(m => Array.from({ length: 16 }, (_, k) => ({ x: m.x + Math.cos(k * Math.PI / 8) * d, y: m.y + Math.sin(k * Math.PI / 8) * d })));
  const nx = Math.floor(t.hw / 0.25), ny = Math.floor(t.hh / 0.25);
  for (let x = -nx; x <= nx; x++) for (let y = -ny; y <= ny; y++) out.push({ x: t.x + x * 0.25, y: t.y + y * 0.25 });
  return out.filter(p => ptInside(p, t));
}
/** How far a base sticks out of a rectangle, at half its worth: better there than far from the enemy. */
const sticksOut = (p: Pt, r: number, t: { x: number; y: number; hw: number; hh: number }) =>
  (Math.max(0, Math.abs(p.x - t.x) + r - t.hw) + Math.max(0, Math.abs(p.y - t.y) + r - t.hh)) / 2;

/** Onto a full floor. Farther from the enemy is better than in a wall, as models strike from 3" away. */
function squeezeIn(s: GameState, u: Unit, target: Unit, a: Access): Path | null {
  const t = s.terrain[a.i], floor = floorAt(target), r = baseRadius(u.def);
  const at = squeeze(s, u, target, target.models, crannies(t, target.models, r + baseRadius(target.def) + CONTACT),
    p => { const c = crampedAt(t, p, r); return 3 * c.wall + (c.stairs ? 0.5 : 0); }, (k, p) => wayIn(t, a, k, p, floor)?.g ?? Infinity);
  return at && settleIn(s, a, at, floor);
}
/** Onto a full roof. */
function squeezeUp(s: GameState, u: Unit, target: Unit, max: number): Path | null {
  const roofs = s.terrain.filter(t => enterable(t) && target.models.some(m => ptInside(m, t) && levelAt(m, s.terrain) === t.h));
  if (!roofs.length) return null;
  if (beside(u.inside === undefined ? context(s, u, target) : linedUp(s, u, target), target).some(k => Number.isFinite(k.up))) return null;
  const r = baseRadius(u.def), d = r + baseRadius(target.def) + CONTACT, past = (p: Pt) => roofs.some(t => ptInside(p, t)), solid = solids(s.terrain);
  let best: Path | null = null;
  for (const t of roofs) {
    const foes = target.models.filter(m => ptInside(m, t) && levelAt(m, s.terrain) === t.h);
    const spots = crannies(t, foes, d).filter(p => levelAt(p, s.terrain) === t.h && inBoard(p, r) && solid.every(b => segTerrain(p, p, b) >= r));
    const fit = (way: (k: number, p: Pt) => number) => squeeze(s, u, target, foes, spots, p => sticksOut(p, r, t), way);
    const list: (Path | null)[] = [best];
    if (u.inside !== undefined && s.terrain[u.inside] === t) {
      const up = stairs(t, floorsOf(t) - 1, floorAt(u)) + hatch(t), at = fit((k, p) => { const g = dist(u.models[k], p) + up; return g <= max ? g : Infinity; });
      if (at) list.push(roofPath(s, u, at, max));
    } else if (u.inside !== undefined) {
      for (const e of exits(s, u, max, 'any', target, past)) {
        const at = fit((_, p) => e.way(p)?.g ?? Infinity);
        if (at) { list.push(leave(s, u, e, at.map(p => e.way(p)!))); break; }
      }
    } else {
      const all = u.models.map(m => { const one = alone(u, m), c = context(s, one, target); c.bodies = c.bodies.filter(b => !past(b)); return { one, c, root: { x: m.x, y: m.y, g: 0, prev: null } as Node }; });
      for (const p of passes(s, u, max, 'any').filter(p => !p.jump)) {
        const ways = all.map(e => walk(e.c, [e.root], p)), at = fit((k, q) => ways[k].way(q)?.g ?? Infinity);
        if (!at) continue;
        list.push(march(s, all, each(ways, at)!));
        break;
      }
    }
    best = shortest(list);
  }
  return best;
}
/** Can the unit stand at `to`, ignoring how it got there? */
export function canStand(s: GameState, u: Unit, to: Pt): boolean {
  const c = context(s, u);
  return restOk(c, to);
}

const levels = (s: GameState, u: Unit, to: Pt) => u.models.map(m => {
  const a = u.models[0];
  return [levelAt(m, s.terrain), levelAt({ x: m.x - a.x + to.x, y: m.y - a.y + to.y }, s.terrain)];
});

/** Can a unit be moved straight to `to` within `max`? Pushed units can go over an edge but not up one. */
export function canSlide(s: GameState, u: Unit, to: Pt, max: number, push: boolean): boolean {
  // Whoever is in a building stays there until its next activation.
  if (u.inside !== undefined) return false;
  const c = context(s, u);
  if (dist(u.models[0], to) > max + EPS || !restOk(c, to)) return false;
  // Not through a wall either.
  if (!c.fly && !segOk({ ...c, bodies: [] }, u.models[0], to)) return false;
  return push ? levels(s, u, to).every(([a, b]) => b <= a) : spend(c, u.models[0], to) <= max + EPS;
}

/** Can a unit that teleports be put down here? Only the distance counts, not what is in between. */
export const canBlink = (s: GameState, u: Unit, to: Pt, max: number): boolean =>
  u.inside === undefined && dist(u.models[0], to) <= max + EPS && canStand(s, u, to);

/** Does a straight move cross a minefield? */
export const slidesOverMines = (s: GameState, u: Unit, to: Pt): boolean => {
  const a = u.models[0], x = to.x - a.x, y = to.y - a.y;
  return !unitHas(u, 'Flying') && s.terrain.some(t => t.kind === 'mines' && u.models.some(m => segCrosses(m, { x: m.x + x, y: m.y + y }, t)));
};

/** How far the unit falls if pushed to `to`. 0 when it stays level or the drop is too small to hurt. */
export function dropTo(s: GameState, u: Unit, to: Pt): number {
  if (unitHas(u, 'Flying')) return 0;
  const h = Math.max(...levels(s, u, to).map(([a, b]) => a - b));
  return h >= FALL_MIN ? h : 0;
}

/** Closest place at the bottom where a fallen unit fits. `level` is the height of what it lands on. */
export function landing(s: GameState, u: Unit, near: Pt, level = 0): Pt | null {
  for (let r = 0; r <= 10; r += 0.5) for (let i = 0; i < (r ? 24 : 1); i++) {
    const p = { x: near.x + Math.cos((i * Math.PI) / 12) * r, y: near.y + Math.sin((i * Math.PI) / 12) * r };
    if (canStand(s, u, p) && levels(s, u, p).every(([, b]) => b === level)) return p;
  }
  // No room on that storey, so all the way down.
  return level ? landing(s, u, near) : null;
}

export function shift(u: Unit, to: Pt) {
  const dx = to.x - u.models[0].x, dy = to.y - u.models[0].y;
  for (const m of u.models) { m.x += dx; m.y += dy; }
}

/** After a melee, step the charger straight back until there is 1" between the units. */
export function separate(s: GameState, u: Unit, from: Unit) {
  if (unitHas(u, 'Immobile') || !sameRoom(u, from) || gap(u, from) >= 1) return;
  const a = { x: u.models[0].x, y: u.models[0].y };
  const base = Math.atan2(a.y - from.models[0].y, a.x - from.models[0].x);
  const c = context(s, u, from), room = u.inside === undefined ? null : fitsIn(s, u, u.inside, floorAt(u), from);
  for (let i = 0; i < 16; i++) {
    const ang = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
    for (let d = 0.25; d <= 2.5; d += 0.25) {
      const to = { x: a.x + Math.cos(ang) * d, y: a.y + Math.sin(ang) * d };
      if (room ? !room(moveAll(c.offs, to)) : !segOk(c, to, to) || c.offs.some((o, k) => storeysApart(u.models[k], { x: to.x + o.x, y: to.y + o.y }, c.high))) break;
      shift(u, to);
      if (gap(u, from) >= 1) return;
      shift(u, a);
    }
  }
}

/** After a melee, a charger that had to squeeze in lines up properly, if there is room for it by now. Otherwise it stays as it is. */
export function regroup(s: GameState, u: Unit, from: Unit) {
  const now = u.models.map(m => ({ x: m.x, y: m.y })), r = baseRadius(u.def), shape = formation(now[0], now.length, r);
  let all: Pt[][];
  if (u.inside !== undefined) {
    if (fitsIn(s, u, u.inside, floorAt(u))(now)) return;
    all = berths(s, u, u.inside, floorAt(u));
  } else {
    if (now.every((p, i) => dist(p, shape[i]) < 0.01)) return;
    const c = { ...context(s, u), offs: shape.map(p => ({ x: p.x - now[0].x, y: p.y - now[0].y })) };
    c.span = 3;
    all = [];
    for (let x = -12; x <= 12; x++) for (let y = -12; y <= 12; y++) {
      const to = { x: now[0].x + x * 0.25, y: now[0].y + y * 0.25 }, at = moveAll(c.offs, to);
      if (restOk(c, to) && at.every((p, i) => !storeysApart(p, now[i], s.terrain))) all.push(at);
    }
  }
  let best: Pt[] | null = null, least = Infinity;
  for (const at of all) {
    const far = Math.max(...at.map((p, i) => dist(p, now[i])));
    // No farther than any other step after a melee, and preferably 1" from the enemy.
    const v = far + 3 * Math.max(0, 1 - (from.status === 'board' ? gap({ ...u, models: at.map(p => ({ ...p, w: 0 })) }, from) : 1));
    if (far <= 3 && v < least) { best = at; least = v; }
  }
  best?.forEach((p, i) => { u.models[i].x = p.x; u.models[i].y = p.y; });
}

// ---- Placement ----

export const depth = (p: Player, y: number) => (p === 0 ? BOARD - y : y);

/** Could a base be set down here, going by the board and its terrain? The same for miniatures and objectives. */
const fits = (p: Pt, r: number, solid: Terrain[], high: Terrain[]) =>
  inBoard(p, r) && solid.every(t => !close(p, p, t, r) || segTerrain(p, p, t) >= r) && !pressed(p, r, high);

/** The unit as it is before it is put down: at full strength, and in no building. */
export function fresh(u: Unit, to: Pt): Unit {
  const { inside: _, floor: __, ...rest } = u;
  return { ...rest, models: formation(to, u.def.models, baseRadius(u.def)).map(m => ({ ...m, w: 0 })) };
}
/** Are these places in the unit's own zone, or close enough to it? */
function inZone(s: GameState, u: Unit, at: Pt[]): boolean {
  const r = baseRadius(u.def), beyond = s.phase === 'deploy' ? 0 : s.phase === 'scout' ? 9 : Infinity;
  return at.every(m => inBoard(m, r) && (beyond === Infinity || outOfZone(s, u.owner, m) + r <= beyond + EPS));
}
/** Scouts stay away from enemies, also from those on another floor. */
const farOff = (s: GameState, ghost: Unit) =>
  s.phase !== 'scout' || onBoard(s).every(o => o.owner === ghost.owner || unitHas(o, 'Scout') || gap(ghost, o) > 9);

/** Units can start the game in a building, but Ambushers don't arrive in one. */
const maySettle = (s: GameState) => s.phase === 'deploy' || s.phase === 'scout';
const settles = (s: GameState, u: Unit) => (at: Pt[]) => inZone(s, u, at) && farOff(s, { ...u, models: at.map(p => ({ ...p, w: 0 })) });
/** Every way to be deployed on a floor of a building, like `berths`. */
export const bays = (s: GameState, u: Unit, i: number, floor: number): Pt[][] =>
  maySettle(s) ? berths(s, fresh(u, { x: 0, y: 0 }), i, floor, settles(s, u)) : [];
/** Where the models stand when the unit is deployed with the first of them at `to`, on a floor of a building or outside. Null if it can't be there. */
export function deployAt(s: GameState, u: Unit, to: Pt, into?: number, floor = 0): Pt[] | null {
  if (into === undefined) return canDeploy(s, u, to) ? formation(to, u.def.models, baseRadius(u.def)) : null;
  if (!maySettle(s) || !Number.isInteger(into) || !mayEnter(s, u, into) || !(Number.isInteger(floor) && floor >= 0 && floor < floorsOf(s.terrain[into]))) return null;
  return to && Number.isFinite(to.x) && Number.isFinite(to.y) ? lineUp(s, fresh(u, to), into, floor, to, settles(s, u)) : null;
}

/** Can the unit be deployed here, on the ground or on a roof? */
export function canDeploy(s: GameState, u: Unit, to: Pt): boolean {
  const r = baseRadius(u.def), ghost = fresh(u, to), models = ghost.models;
  // The AIs ask this about every spot on the board, so what is quick to check comes first.
  if (!inZone(s, u, models)) return false;
  const near = (o: Unit) => gap(ghost, o);
  // A unit that is already down may be moved while its side arranges its army.
  if (outside(s).some(o => o.id !== u.id && near(o) < 1)) return false;
  const foes = onBoard(s).filter(o => o.owner !== u.owner);
  if (s.phase === 'ambush' && !foes.every(o => near(o) > (unitHas(o, 'Repel Ambushers') ? 12 : unitHas(u, 'Infiltrate') ? 3 : 9))) return false;
  if (!farOff(s, ghost)) return false;
  const solid = solids(s.terrain), high = s.terrain.filter(t => t.kind === 'high');
  return models.every(m => fits(m, r, solid, high));
}

/** Is there anywhere at all to put this unit down? Looks at every spot, so don't ask too often. */
export function hasRoom(s: GameState, u: Unit): boolean {
  for (let x = 0.5; x < BOARD; x += 0.5) for (let y = 0.5; y < BOARD; y += 0.5) if (canDeploy(s, u, { x, y })) return true;
  return false;
}

/** Half the width of an objective's base, in inches. */
export const FLAG = 0.85;
export function canPlaceObjective(s: GameState, to: Pt): boolean {
  return s.objectives.every(o => dist(o, to) > 9) && betweenZones(s, to) > 0 && flagFits(s, to);
}
/** Could an objective lie here, going by the board and its terrain? */
export const flagFits = (s: GameState, to: Pt) => s.terrain.every(t => t.kind !== 'woods' || segTerrain(to, to, t) >= FLAG)
  && fits(to, FLAG, solids(s.terrain), s.terrain.filter(t => t.kind === 'high'));
/** The closest spot on the ground to where a scenario wants an objective, if something stands there. */
export function flagSpot(s: GameState, p: Pt): Pt {
  const open = (q: Pt) => flagFits(s, q) && levelAt(q, s.terrain) === 0;
  for (let r = 0; r < 12; r += 0.25) for (let i = 0, n = Math.max(1, Math.round(r * 16)); i < n; i++) {
    const a = i / n * 2 * Math.PI, q = { x: Math.round((p.x + r * Math.cos(a)) * 100) / 100, y: Math.round((p.y + r * Math.sin(a)) * 100) / 100 };
    if (open(q)) return q;
  }
  return p;
}

export const inMines = (s: GameState, u: Unit) =>
  !unitHas(u, 'Flying') && u.inside === undefined && s.terrain.some(t => t.kind === 'mines' && u.models.some(m => ptInside(m, t)));

export const foesOf = (s: GameState, u: Unit) => onBoard(s).filter(o => o.owner === other(u.owner));
