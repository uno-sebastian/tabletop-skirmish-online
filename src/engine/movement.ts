import { BOARD, ZONE, other, type GameState, type Player, type Pt, type Terrain, type Unit } from './types';
import { baseRadius, unitHas } from './rules';
import { crossing, dist, formation, gap, inBoard, levelAt, ptInside, segCrosses, segPt, segTerrain } from './geometry';
import { solids } from './terrain';
import { TOO_BIG, berths, doorsOf, enterable, type Door } from './buildings';

/**
 * Units move as a rigid formation anchored on models[0]. Routes are found on a half-inch
 * grid with any-angle shortcuts, so a move is measured along the real path around obstacles.
 */
const STEP = 0.5;
const EPS = 1e-6;
const CONTACT = 0.02;

/** A roll needed on the way, between pts[i] and pts[i + 1]. `fall` is how far down a failure drops. */
export interface Jump { i: number; dice: number; fall: number }
export interface Path {
  pts: Pt[]; len: number; difficult: boolean; dangerous: boolean; jumps: Jump[];
  /** Through a door models go one by one: the way of each of them, from where it stands to where it ends. `into` is the building they enter, if any. */
  lanes?: Pt[][]; into?: number;
}
export interface Node extends Pt { g: number; prev: Node | null }

interface Ctx {
  offs: Pt[];
  /** How far any model stands from the anchor, along either axis. */
  span: number;
  r: number;
  fly: boolean;
  blocks: Terrain[];
  high: Terrain[];
  /** Other models, with the centre distance that must be kept. */
  bodies: { x: number; y: number; d: number }[];
}

const onBoard = (s: GameState) => s.units.filter(u => u.status === 'board');
/** Those that can be in the way. Whoever is inside a building isn't. */
const outside = (s: GameState) => onBoard(s).filter(u => u.inside === undefined);

/** `range` is how far the unit could get, so that anything it can't touch is left out. */
function context(s: GameState, u: Unit, target?: Unit, range = Infinity): Ctx {
  const r = baseRadius(u.def);
  const near = (t: Terrain) => range === Infinity || u.models.some(m => segTerrain(m, m, t) <= range + r);
  const a = u.models[0];
  const bodies: Ctx['bodies'] = [];
  for (const o of outside(s)) {
    if (o.id === u.id) continue;
    // Keep 1" from other units, unless already closer (then just don't get closer).
    const keep = o.id === target?.id ? 0 : Math.min(1, gap(u, o));
    const d = keep + r + baseRadius(o.def) - EPS;
    for (const m of o.models) if (u.models.some(k => dist(k, m) <= range + d)) bodies.push({ x: m.x, y: m.y, d });
  }
  const offs = u.models.map(m => ({ x: m.x - a.x, y: m.y - a.y }));
  return {
    offs,
    span: Math.max(...offs.map(o => Math.max(Math.abs(o.x), Math.abs(o.y)))) + EPS,
    r,
    fly: unitHas(u, 'Flying'),
    blocks: solids(s.terrain).filter(near),
    high: s.terrain.filter(t => t.kind === 'high' && near(t)),
    bodies,
  };
}

/** Quick box test: could the segment pass within `r` of the piece at all? */
const close = (p: Pt, q: Pt, t: Terrain, r: number) =>
  Math.min(p.x, q.x) - r <= t.x + t.hw && Math.max(p.x, q.x) + r >= t.x - t.hw
  && Math.min(p.y, q.y) - r <= t.y + t.hh && Math.max(p.y, q.y) + r >= t.y - t.hh;

function segOk(c: Ctx, a: Pt, b: Pt): boolean {
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    if (!inBoard(q, c.r - EPS)) return false;
    for (const t of c.blocks) if (close(p, q, t, c.r) && segTerrain(p, q, t) < c.r - EPS) return false;
    for (const m of c.bodies) {
      // Most are nowhere near, which a box shows sooner.
      const d = m.d + EPS;
      if (Math.min(p.x, q.x) - d > m.x || Math.max(p.x, q.x) + d < m.x || Math.min(p.y, q.y) - d > m.y || Math.max(p.y, q.y) + d < m.y) continue;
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

const crosses = (c: Ctx, a: Pt, b: Pt, ts: Terrain[]) =>
  ts.some(t => c.offs.some(o => segCrosses({ x: a.x + o.x, y: a.y + o.y }, { x: b.x + o.x, y: b.y + o.y }, t)));

export const isDifficult = (t: Terrain) => t.kind === 'woods' || t.kind === 'rubble';

interface Pass { avoid: Terrain[]; max: number; jump?: boolean }

/** Drops up to here are free, gaps up to here are free, and gaps up to here can be jumped. */
const FREE_DROP = 3, FREE_GAP = 1, MAX_JUMP = 6;
export const FALL_MIN = 2;
/** How far over a whole inch a gap can be before it costs another die, so a slightly slanted jump doesn't. */
const GAP_SLACK = 0.1;

/** The platforms under one model's step, in the order it meets them. Reused, because route finding needs it millions of times. */
const met: { t: Terrain; from: number; to: number }[] = [];
const FLAT = { cost: 0, skip: 0, dice: 0, fall: 0 };

/** What going from one height to another costs. A long drop is a roll instead when jumping, noted in `out`. */
function climb(from: number, to: number, jump: boolean, out: { dice: number; fall: number }): number {
  if (to > from) return to - from;
  const h = from - to;
  if (h <= FREE_DROP) return 0;
  if (!jump) return h;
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
  if (!c.high.some(t => close(a, b, t, c.span))) return FLAT;
  const out = { cost: 0, skip: Infinity, dice: 0, fall: 0 }, len = dist(a, b);
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    let cost = 0, skip = 0, level = 0, edge = 0;
    met.length = 0;
    for (const t of c.high) {
      if (!close(p, q, t, 0)) continue;
      const x = crossing(p, q, t);
      if (!x) continue;
      if (x[0] === 0) level = Math.max(level, t.h!);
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
        } else { cost += climb(level, 0, jump, out); level = 0; }
      }
      cost += climb(level, m.t.h!, jump, out);
      level = m.t.h!;
      edge = m.to;
    }
    if (level && !c.high.some(t => ptInside(q, t))) cost += climb(level, 0, jump, out);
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

/** Preferred order: clean route, then slow through difficult, then risk the mines. */
function passes(s: GameState, u: Unit, max: number, ground: Ground): Pass[] {
  if (unitHas(u, 'Flying')) return [{ avoid: [], max }];
  const diff = unitHas(u, 'Strider') ? [] : s.terrain.filter(isDifficult);
  const mine = s.terrain.filter(t => t.kind === 'mines');
  const slow = Math.min(6, max);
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
const floods = new Map<string, readonly Node[]>();
function flood(c: Ctx, start: Pt, pass: Pass, step: number): readonly Node[] {
  const key = JSON.stringify([c, start.x, start.y, pass, step]), old = floods.get(key);
  if (old) return old;
  if (floods.size >= 16) floods.clear();
  const out = search(c, start, pass, step);
  floods.set(key, out);
  return out;
}

function search(c: Ctx, start: Pt, pass: Pass, step: number): Node[] {
  const W = Math.round(BOARD / step) + 1;
  const best = new Float64Array(W * W).fill(Infinity);
  const done = new Uint8Array(W * W);
  const out: Node[] = [];
  const heap = new Heap();
  const root: Node = { x: start.x, y: start.y, g: 0, prev: null };
  const ok = (a: Pt, b: Pt) => segOk(c, a, b) && !(pass.avoid.length && crosses(c, a, b, pass.avoid));
  const tryEdge = (from: Node, i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= W) return;
    const k = j * W + i;
    if (done[k]) return;
    const p = { x: i * step, y: j * step };
    // Any-angle: prefer linking straight to the parent when that line is clear.
    for (const via of from.prev ? [from.prev, from] : [from]) {
      // The least it could cost, before looking at heights.
      const least = via.g + dist(via, p) - (pass.jump ? MAX_JUMP : 0);
      if (least > pass.max + EPS || least >= best[k] - EPS) continue;
      const g = via.g + spend(c, via, p, pass.jump);
      if (g > pass.max + EPS || g >= best[k] - EPS) continue;
      if (!ok(via, p)) continue;
      best[k] = g;
      heap.push({ ...p, g, prev: via });
      break;
    }
  };
  const spread = (n: Node, i: number, j: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) tryEdge(n, i + dx, j + dy);
  };
  const si = Math.floor(start.x / step), sj = Math.floor(start.y / step);
  for (const i of [si, si + 1]) for (const j of [sj, sj + 1]) tryEdge(root, i, j);
  for (let n = heap.pop(); n; n = heap.pop()) {
    const i = Math.round(n.x / step), j = Math.round(n.y / step), k = j * W + i;
    if (done[k]) continue;
    done[k] = 1;
    out.push(n);
    spread(n, i, j);
  }
  return out;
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

/** Everywhere a unit's anchor can get to over the given kind of ground. */
export function reach(s: GameState, u: Unit, max: number, ground: Ground = 'any', step = STEP): Node[] {
  if (u.inside !== undefined) return leaveSpots(s, u, max, ground, step);
  const c = context(s, u, undefined, max + MAX_JUMP);
  const start = { x: u.models[0].x, y: u.models[0].y };
  if (c.fly) return flyNodes(c, start, max, step);
  const seen = new Map<string, Node>();
  for (const p of passes(s, u, max, ground))
    for (const n of flood(c, start, p, step)) {
      const k = `${n.x},${n.y}`;
      // Several jumps could lead farther than `pathTo` looks.
      if (!seen.has(k) && dist(start, n) <= p.max + MAX_JUMP + EPS && restOk(c, n)) seen.set(k, n);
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
    const cost = spend(c, root, to, p.jump);
    if (cost <= p.max + EPS && ok(root)) return describe(s, u, c, { ...direct, g: cost }, p.jump);
    // Neither grid always finds the shortest route, so try the coarse one too. Without it, spots
    // that `reach` offers an AI on the 1" grid could be refused here by a fraction of an inch.
    for (const step of [STEP, 1]) {
      const near = flood(c, root, p, step)
        .map(n => ({ n, g: n.g + spend(c, n, to, p.jump) }))
        .filter(e => e.g <= p.max + EPS)
        .sort((a, b) => a.g - b.g);
      const hit = near.find(e => ok(e.n));
      if (hit) return describe(s, u, c, { ...to, g: hit.g, prev: hit.n }, p.jump);
    }
  }
  return null;
}

/** Straight step from an anchor into contact along the closest pair of models. `up` is any height left between them. A target at a `door` is on the ground. */
function touch(c: Ctx, target: Unit, n: Pt, door = false): Pt & { d: number; up: number } {
  const rr = c.r + baseRadius(target.def);
  let best = { d: Infinity, x: n.x, y: n.y }, pair: [Pt, Pt] | null = null;
  for (const o of c.offs) for (const m of target.models) {
    const ax = n.x + o.x, ay = n.y + o.y;
    const full = Math.hypot(m.x - ax, m.y - ay), d = Math.max(0, full - rr - CONTACT);
    if (d < best.d) { best = { d, x: n.x + ((m.x - ax) / full) * d, y: n.y + ((m.y - ay) / full) * d }; pair = [o, m]; }
  }
  if (!c.high.length || c.fly || !pair) return { ...best, up: 0 };
  const h = (door ? 0 : levelAt(pair[1], c.high)) - levelAt({ x: best.x + pair[0].x, y: best.y + pair[0].y }, c.high);
  return { ...best, up: h > 0 ? h : -h > FREE_DROP ? -h : 0 };
}

/**
 * Shortest route that ends in base contact with the target. The AIs never jump, so they skip looking for it. A unit inside a
 * building is charged at one of its doors, as if it stood right behind it.
 */
export function chargePath(s: GameState, u: Unit, target: Unit, max: number, jumps = true): Path | null {
  if (u.inside !== undefined) return target.inside === undefined ? leaveCharge(s, u, target, max) : null;
  if (target.inside === undefined) return chargeTo(s, u, target, max, jumps);
  const b = s.terrain[target.inside], r = baseRadius(target.def);
  return shortest(doorsOf(b, s.terrain).map(k => chargeTo(s, u, { ...target, models: [{ x: k.x - k.nx * r, y: k.y - k.ny * r, w: 0 }] }, max, jumps, b)));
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
      .find(a => { const f = finish(a.n); return segOk(c, f, f) && clear(f); });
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
  for (const p of passes(s, u, max, 'any')) {
    if (p.jump && !jumps) break;
    const ok = (n: Node) => {
      const e = finish(n, p.jump);
      return e.g <= p.max + EPS && clear(e) && segOk(c, n, e) && !crosses(c, n, e, p.avoid) ? e : null;
    };
    const direct = ok(root);
    if (direct) return describe(s, u, c, direct, p.jump);
    if (!p.jump && !hope(p.max, ok)) continue;
    let best: Node | null = null;
    for (const n of flood(c, root, p, STEP)) {
      // They come nearest first, so the rest can only be longer.
      if (best && n.g >= best.g) break;
      if (contact(n).d > 1.5) continue;
      const e = ok(n);
      if (e && (!best || e.g < best.g)) best = e;
    }
    if (best) return describe(s, u, c, best, p.jump);
  }
  return null;
}

// ---- Buildings ----

const LAST = <T>(a: T[]) => a[a.length - 1];
const alone = (u: Unit, at: Pt): Unit => { const { inside: _, ...rest } = u; return { ...rest, models: [{ x: at.x, y: at.y, w: 0 }] }; };
/** Right outside a door. */
const step = (d: Door, r: number): Pt => ({ x: d.x + d.nx * (r + 0.05), y: d.y + d.ny * (r + 0.05) });

/** The unit as if it stood at `to`, or inside a building. It lines up again when it goes in or comes out. */
export function standing(s: GameState, u: Unit, to: Pt, into?: number): Unit {
  const a = u.models[0], r = baseRadius(u.def), { inside: _, ...rest } = u;
  const put = (at: Pt[]) => u.models.map((m, i) => ({ ...m, x: at[i].x, y: at[i].y }));
  const spots = into === undefined ? null : berths(s.terrain[into], u.models.length, r);
  if (spots) return { ...rest, models: put(spots), inside: into };
  if (u.inside !== undefined) return to.x === a.x && to.y === a.y ? u : { ...rest, models: put(formation(to, u.models.length, r)) };
  return { ...u, models: u.models.map(m => ({ ...m, x: m.x + to.x - a.x, y: m.y + to.y - a.y })) };
}
/** Makes the move: to the end of a route, and in or out of a building if it leads there. */
export function follow(u: Unit, path: Path) {
  if (!path.lanes) return shift(u, LAST(path.pts));
  path.lanes.forEach((l, i) => { u.models[i].x = LAST(l).x; u.models[i].y = LAST(l).y; });
  if (path.into === undefined) delete u.inside; else u.inside = path.into;
}

/** Could this unit be in that building at all? Each has room for one unit. */
export const roomFor = (s: GameState, u: Unit, i: number) => enterable(s.terrain[i]) && u.def.tough < TOO_BIG && !onBoard(s).some(o => o.inside === i)
  && berths(s.terrain[i], u.models.length, baseRadius(u.def)) !== null;

/** Into a building through its nearest door. Every model walks there by itself, and the one with the longest way decides. */
export function enterPath(s: GameState, u: Unit, i: number, max: number): Path | null {
  if (u.inside !== undefined || !roomFor(s, u, i)) return null;
  const b = s.terrain[i], r = baseRadius(u.def), spots = berths(b, u.models.length, r)!, slow = unitHas(u, 'Strider') || unitHas(u, 'Flying') ? max : Math.min(6, max);
  return shortest(doorsOf(b, s.terrain).map(door => {
    const out = step(door, r), rest = spots.map(p => dist(out, door) + dist(door, p));
    if (u.models.some((m, k) => dist(m, out) + rest[k] > max + EPS)) return null;
    const ways: Path[] = [];
    for (let k = 0; k < u.models.length; k++) {
      const p = pathTo(s, alone(u, u.models[k]), out, max - rest[k], false);
      if (!p) return null;
      ways.push(p);
    }
    const len = Math.max(...ways.map((p, k) => p.len + rest[k])), difficult = ways.some(p => p.difficult);
    if (difficult && len > slow + EPS) return null;
    const lanes = ways.map((p, k) => [...p.pts, { x: door.x, y: door.y }, spots[k]]);
    return { pts: lanes[0], len, difficult, dangerous: ways.some(p => p.dangerous), jumps: [], lanes, into: i };
  }));
}

/** A way out through one door over one kind of ground. `way` gives a single model's route from the door. */
interface Exit { door: Door; lead: number; one: Unit; c: Ctx; nodes: readonly Node[]; way: (to: Pt) => Node | null }
/** The best kinds of ground come first. */
function exits(s: GameState, u: Unit, max: number, ground: Ground, target?: Unit): Exit[][] {
  const r = baseRadius(u.def), doors = doorsOf(s.terrain[u.inside!], s.terrain).map(door => {
    const out = step(door, r), one = alone(u, out);
    return { door, out, one, lead: Math.max(...u.models.map(m => dist(m, door))) + dist(door, out), c: context(s, one, target, max) };
  });
  // The same kinds for every door, since they depend on the terrain only.
  return passes(s, doors[0]?.one ?? u, max, ground).filter(p => !p.jump).map(p => doors.flatMap(({ door, out, one, lead, c }): Exit[] => {
    const left = p.max - lead, root: Node = { ...out, g: 0, prev: null };
    if (left < 0) return [];
    if (c.fly) return [{ door, lead, one, c, nodes: flyNodes(c, out, left, STEP), way: to => { const g = dist(out, to); return g <= left + EPS ? { ...to, g, prev: root } : null; } }];
    const nodes = flood(c, out, { ...p, max: left }, STEP), grid = new Map(nodes.map(n => [Math.round(n.x / STEP) * 1000 + Math.round(n.y / STEP), n]));
    const way = (to: Pt) => {
      let best: Node | null = null;
      const i = Math.floor(to.x / STEP), j = Math.floor(to.y / STEP);
      for (const n of [root, grid.get(i * 1000 + j), grid.get(i * 1000 + j + 1), grid.get(i * 1000 + 1000 + j), grid.get(i * 1000 + 1000 + j + 1)]) {
        if (!n || n.g + dist(n, to) > (best?.g ?? left + EPS)) continue;
        const g = n.g + spend(c, n, to);
        if (g > left + EPS || (best && g >= best.g) || !segOk(c, n, to) || crosses(c, n, to, p.avoid)) continue;
        best = { x: to.x, y: to.y, g, prev: n };
      }
      return best;
    };
    return [{ door, lead, one, c, nodes, way }];
  }));
}
/** The unit lined up outside, to see where it could stand. */
const linedUp = (s: GameState, u: Unit, target?: Unit) => {
  const { inside: _, ...rest } = u, at = doorsOf(s.terrain[u.inside!], s.terrain)[0] ?? u.models[0];
  return context(s, { ...rest, models: formation(at, u.models.length, baseRadius(u.def)).map(p => ({ ...p, w: 0 })) }, target);
};
/** Everyone's way from the door to the formation at `to`, or null if somebody can't get there. */
function file(e: Exit, offs: Pt[], to: Pt): Node[] | null {
  const out: Node[] = [];
  for (const o of offs) {
    const n = e.way({ x: to.x + o.x, y: to.y + o.y });
    if (!n) return null;
    out.push(n);
  }
  return out;
}
const farthest = (e: Exit, ways: Node[]) => e.lead + Math.max(...ways.map(n => n.g));
function leave(s: GameState, u: Unit, e: Exit, ways: Node[]): Path {
  const all = ways.map(n => describe(s, e.one, e.c, n)), lanes = all.map((p, k) => [{ x: u.models[k].x, y: u.models[k].y }, { x: e.door.x, y: e.door.y }, ...p.pts]);
  return { pts: lanes[0], len: farthest(e, ways), difficult: all.some(p => p.difficult), dangerous: all.some(p => p.dangerous), jumps: [], lanes };
}
function leavePath(s: GameState, u: Unit, to: Pt, max: number): Path | null {
  const c = linedUp(s, u);
  if (!restOk(c, to)) return null;
  for (const list of exits(s, u, max, 'any')) {
    const best = shortest(list.map(e => { const ways = file(e, c.offs, to); return ways && leave(s, u, e, ways); }));
    if (best) return best;
  }
  return null;
}
function leaveSpots(s: GameState, u: Unit, max: number, ground: Ground, step: number): Node[] {
  const c = linedUp(s, u), seen = new Map<string, Node>();
  for (const list of exits(s, u, max, ground)) for (const e of list) for (const n of e.nodes) {
    const k = `${n.x},${n.y}`;
    if (n.x % step || n.y % step || seen.has(k) || !restOk(c, n)) continue;
    const ways = file(e, c.offs, n);
    if (ways) seen.set(k, { x: n.x, y: n.y, g: farthest(e, ways), prev: null });
  }
  return [...seen.values()];
}
/** Out of a building and into an enemy. */
function leaveCharge(s: GameState, u: Unit, target: Unit, max: number): Path | null {
  const c = linedUp(s, u, target), R = 3 + c.r + baseRadius(target.def), spots: (Pt & { up: number })[] = [];
  const lo = (a: number[], o: number[]) => Math.floor((Math.min(...a) - Math.max(...o) - R) / STEP), hi = (a: number[], o: number[]) => Math.ceil((Math.max(...a) - Math.min(...o) + R) / STEP);
  const xs = c.offs.map(o => o.x), ys = c.offs.map(o => o.y), tx = target.models.map(m => m.x), ty = target.models.map(m => m.y);
  for (let i = lo(tx, xs); i <= hi(tx, xs); i++) for (let j = lo(ty, ys); j <= hi(ty, ys); j++) {
    const k = touch(c, target, { x: i * STEP, y: j * STEP });
    if (k.d <= 1.5 && segOk(c, k, k)) spots.push(k);
  }
  for (const list of exits(s, u, max, 'any', target)) {
    let best: { e: Exit; ways: Node[]; len: number } | null = null;
    for (const e of list) for (const k of spots) {
      const ways = file(e, c.offs, k), len = ways ? farthest(e, ways) + k.up : Infinity;
      if (ways && len <= max + EPS && (!best || len < best.len)) best = { e, ways, len };
    }
    if (best) return { ...leave(s, u, best.e, best.ways), len: best.len };
  }
  return null;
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
  if (unitHas(u, 'Immobile') || u.inside !== from.inside || gap(u, from) >= 1) return;
  const a = { x: u.models[0].x, y: u.models[0].y };
  const base = Math.atan2(a.y - from.models[0].y, a.x - from.models[0].x);
  const c = context(s, u, from);
  for (let i = 0; i < 16; i++) {
    const ang = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
    for (let d = 0.25; d <= 2.5; d += 0.25) {
      const to = { x: a.x + Math.cos(ang) * d, y: a.y + Math.sin(ang) * d };
      if (!segOk(c, to, to)) break;
      shift(u, to);
      if (gap(u, from) >= 1) return;
      shift(u, a);
    }
  }
}

// ---- Placement ----

export const depth = (p: Player, y: number) => (p === 0 ? BOARD - y : y);

/** Could a base be set down here, going by the board and its terrain? The same for miniatures and objectives. */
const fits = (p: Pt, r: number, solid: Terrain[], high: Terrain[]) =>
  inBoard(p, r) && solid.every(t => !close(p, p, t, r) || segTerrain(p, p, t) >= r) && !pressed(p, r, high);

export function canDeploy(s: GameState, u: Unit, to: Pt): boolean {
  const r = baseRadius(u.def);
  const models = formation(to, u.def.models, r).map(m => ({ ...m, w: 0 }));
  const ghost: Unit = { ...u, models };
  // The AIs ask this about every spot on the board, so what is quick to check comes first.
  const limit = s.phase === 'deploy' ? ZONE : s.phase === 'scout' ? ZONE + 9 : BOARD;
  if (models.some(m => !inBoard(m, r) || depth(u.owner, m.y) + r > limit + EPS)) return false;
  const near = (o: Unit) => gap(ghost, o);
  // A unit that is already down may be moved while its side arranges its army.
  if (outside(s).some(o => o.id !== u.id && near(o) < 1)) return false;
  const foes = onBoard(s).filter(o => o.owner !== u.owner);
  if (s.phase === 'ambush' && !foes.every(o => near(o) > (unitHas(o, 'Repel Ambushers') ? 12 : unitHas(u, 'Infiltrate') ? 3 : 9))) return false;
  if (s.phase === 'scout' && !foes.every(o => unitHas(o, 'Scout') || near(o) > 9)) return false;
  const solid = solids(s.terrain), high = s.terrain.filter(t => t.kind === 'high');
  return models.every(m => fits(m, r, solid, high));
}

/** Half the width of an objective's base, in inches. */
export const FLAG = 0.85;
export function canPlaceObjective(s: GameState, to: Pt): boolean {
  return to.y > ZONE && to.y < BOARD - ZONE && s.objectives.every(o => dist(o, to) > 9)
    && s.terrain.every(t => t.kind !== 'woods' || segTerrain(to, to, t) >= FLAG)
    && fits(to, FLAG, solids(s.terrain), s.terrain.filter(t => t.kind === 'high'));
}

export const inMines = (s: GameState, u: Unit) =>
  !unitHas(u, 'Flying') && u.inside === undefined && s.terrain.some(t => t.kind === 'mines' && u.models.some(m => ptInside(m, t)));

export const foesOf = (s: GameState, u: Unit) => onBoard(s).filter(o => o.owner === other(u.owner));
