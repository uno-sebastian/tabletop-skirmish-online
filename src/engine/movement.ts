import { BOARD, ZONE, other, type GameState, type Player, type Pt, type Terrain, type Unit } from './types';
import { baseRadius, unitHas } from './rules';
import { crossing, dist, formation, gap, inBoard, levelAt, ptInside, segCrosses, segPt, segTerrain } from './geometry';

/**
 * Units move as a rigid formation anchored on models[0]. Routes are found on a half-inch
 * grid with any-angle shortcuts, so a move is measured along the real path around obstacles.
 */
const STEP = 0.5;
const EPS = 1e-6;
const CONTACT = 0.02;

/** A roll needed on the way, between pts[i] and pts[i + 1]. `fall` is how far down a failure drops. */
export interface Jump { i: number; dice: number; fall: number }
export interface Path { pts: Pt[]; len: number; difficult: boolean; dangerous: boolean; jumps: Jump[] }
export interface Node extends Pt { g: number; prev: Node | null }

interface Ctx {
  offs: Pt[];
  r: number;
  fly: boolean;
  blocks: Terrain[];
  high: Terrain[];
  /** Other models, with the centre distance that must be kept. */
  bodies: { x: number; y: number; d: number }[];
}

const onBoard = (s: GameState) => s.units.filter(u => u.status === 'board');

function context(s: GameState, u: Unit, target?: Unit): Ctx {
  const r = baseRadius(u.def);
  const a = u.models[0];
  const bodies: Ctx['bodies'] = [];
  for (const o of onBoard(s)) {
    if (o.id === u.id) continue;
    // Keep 1" from other units, unless already closer (then just don't get closer).
    const keep = o.id === target?.id ? 0 : Math.min(1, gap(u, o));
    for (const m of o.models) bodies.push({ x: m.x, y: m.y, d: keep + r + baseRadius(o.def) - EPS });
  }
  return {
    offs: u.models.map(m => ({ x: m.x - a.x, y: m.y - a.y })),
    r,
    fly: unitHas(u, 'Flying'),
    blocks: s.terrain.filter(t => t.kind === 'block'),
    high: s.terrain.filter(t => t.kind === 'high'),
    bodies,
  };
}

function segOk(c: Ctx, a: Pt, b: Pt): boolean {
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    if (!inBoard(q, c.r - EPS)) return false;
    for (const t of c.blocks) if (segTerrain(p, q, t) < c.r - EPS) return false;
    for (const m of c.bodies) if (segPt(p, q, m) < m.d) return false;
  }
  return true;
}

const crosses = (c: Ctx, a: Pt, b: Pt, ts: Terrain[]) =>
  ts.some(t => c.offs.some(o => segCrosses({ x: a.x + o.x, y: a.y + o.y }, { x: b.x + o.x, y: b.y + o.y }, t)));

export const isDifficult = (t: Terrain) => t.kind === 'woods' || t.kind === 'rubble';

interface Pass { avoid: Terrain[]; max: number; jump?: boolean }

/** Drops up to here are free, gaps up to here are free, and gaps up to here can be jumped. */
const FREE_DROP = 3, FREE_GAP = 1, MAX_JUMP = 6;
export const FALL_MIN = 2;

/**
 * The vertical part of a straight step: movement it costs, distance that doesn't count because it
 * is jumped, and the roll needed. Climbing costs the height, up or down. Only a jump may drop
 * more than 3" at once.
 */
function vertical(c: Ctx, a: Pt, b: Pt, jump: boolean): { cost: number; skip: number; dice: number; fall: number } {
  const out = { cost: 0, skip: Infinity, dice: 0, fall: 0 };
  for (const o of c.offs) {
    const p = { x: a.x + o.x, y: a.y + o.y }, q = { x: b.x + o.x, y: b.y + o.y };
    let cost = 0, skip = 0, from: Terrain | null = null, to: Terrain | null = null;
    const down = (h: number) => {
      if (h <= FREE_DROP) return;
      if (jump) { out.dice = Math.max(out.dice, Math.ceil(h)); out.fall = Math.max(out.fall, h); } else cost += h;
    };
    for (const t of c.high) {
      const i = ptInside(p, t), k = ptInside(q, t);
      if (i && k) continue;
      if (i) from = t;
      else if (k) to = t;
      else if (crossing(p, q, t)) { cost += t.h!; down(t.h!); }
    }
    if (from && to) {
      const g = (crossing(p, q, to)![0] - crossing(p, q, from)![1]) * dist(p, q);
      if (g <= (jump ? MAX_JUMP : FREE_GAP)) {
        cost += Math.max(0, to.h! - from.h!);
        down(from.h! - to.h!);
        if (g > FREE_GAP) {
          skip = g;
          out.dice = Math.max(out.dice, Math.ceil(g - EPS));
          out.fall = Math.max(out.fall, from.h!);
        }
      } else { down(from.h!); cost += to.h!; }
    } else if (from) down(from.h!);
    else if (to) cost += to.h!;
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
  if (ground === 'any' && s.terrain.some(t => t.kind === 'high' && t.h! > FREE_DROP && edge(t)))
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

function flood(c: Ctx, start: Pt, pass: Pass, step: number): Node[] {
  const W = Math.round(BOARD / step) + 1;
  const best = new Map<number, number>();
  const done = new Set<number>();
  const out: Node[] = [];
  const heap = new Heap();
  const root: Node = { x: start.x, y: start.y, g: 0, prev: null };
  const ok = (a: Pt, b: Pt) => segOk(c, a, b) && !(pass.avoid.length && crosses(c, a, b, pass.avoid));
  const tryEdge = (from: Node, i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= W) return;
    const k = j * W + i;
    if (done.has(k)) return;
    const p = { x: i * step, y: j * step };
    // Any-angle: prefer linking straight to the parent when that line is clear.
    for (const via of from.prev ? [from.prev, from] : [from]) {
      if (via.g + dist(via, p) - (pass.jump ? MAX_JUMP : 0) > pass.max + EPS) continue;
      const g = via.g + spend(c, via, p, pass.jump);
      if (g > pass.max + EPS || g >= (best.get(k) ?? Infinity) - EPS) continue;
      if (!ok(via, p)) continue;
      best.set(k, g);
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
    if (done.has(k)) continue;
    done.add(k);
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
      if (g <= max && segOk(c, p, p)) out.push({ ...p, g, prev: root });
    }
  return out;
}

/** Everywhere a unit's anchor can get to over the given kind of ground. */
export function reach(s: GameState, u: Unit, max: number, ground: Ground = 'any', step = STEP): Node[] {
  const c = context(s, u);
  const start = { x: u.models[0].x, y: u.models[0].y };
  if (c.fly) return flyNodes(c, start, max, step);
  const seen = new Map<string, Node>();
  for (const p of passes(s, u, max, ground))
    for (const n of flood(c, start, p, step)) {
      const k = `${n.x},${n.y}`;
      if (!seen.has(k)) seen.set(k, n);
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

export function pathTo(s: GameState, u: Unit, to: Pt, max: number): Path | null {
  const c = context(s, u);
  const root: Node = { x: u.models[0].x, y: u.models[0].y, g: 0, prev: null };
  const d = dist(root, to);
  if (!segOk(c, to, to)) return null;
  const direct: Node = { ...to, g: d, prev: root };
  if (c.fly) return d > max + EPS ? null : describe(s, u, c, direct);
  for (const p of passes(s, u, max, 'any')) {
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

/** Shortest route that ends in base contact with the target. The AIs never jump, so they skip looking for it. */
export function chargePath(s: GameState, u: Unit, target: Unit, max: number, jumps = true): Path | null {
  if (gap(u, target) > max + (jumps ? MAX_JUMP : 0)) return null;
  const c = context(s, u, target);
  const root: Node = { x: u.models[0].x, y: u.models[0].y, g: 0, prev: null };
  const rr = c.r + baseRadius(target.def);
  /** Straight step from a node into contact along the closest pair of models. `up` is any height left between them. */
  const contact = (n: Pt): Pt & { d: number; up: number } => {
    let best = { d: Infinity, x: n.x, y: n.y }, pair: [Pt, Pt] | null = null;
    for (const o of c.offs) for (const m of target.models) {
      const ax = n.x + o.x, ay = n.y + o.y;
      const full = Math.hypot(m.x - ax, m.y - ay), d = Math.max(0, full - rr - CONTACT);
      if (d < best.d) { best = { d, x: n.x + ((m.x - ax) / full) * d, y: n.y + ((m.y - ay) / full) * d }; pair = [o, m]; }
    }
    if (!c.high.length || c.fly || !pair) return { ...best, up: 0 };
    const h = levelAt(pair[1], c.high) - levelAt({ x: best.x + pair[0].x, y: best.y + pair[0].y }, c.high);
    return { ...best, up: h > 0 ? h : -h > FREE_DROP ? -h : 0 };
  };
  const finish = (n: Node, jump = false): Node => {
    const k = contact(n);
    return { x: k.x, y: k.y, g: n.g + spend(c, n, k, jump) + k.up, prev: n };
  };
  if (c.fly) {
    const e = finish(root);
    if (e.g <= max && segOk(c, e, e)) return describe(s, u, c, e);
    const alt = flyNodes(c, root, max, STEP)
      .map(n => ({ n, k: contact(n).d })).filter(a => a.k <= STEP && a.n.g + a.k <= max)
      .sort((a, b) => a.n.g + a.k - b.n.g - b.k)
      .find(a => { const f = finish(a.n); return segOk(c, f, f); });
    return alt ? describe(s, u, c, finish(alt.n)) : null;
  }
  for (const p of passes(s, u, max, 'any')) {
    if (p.jump && !jumps) break;
    const ok = (n: Node) => {
      const e = finish(n, p.jump);
      return e.g <= p.max + EPS && segOk(c, n, e) && !crosses(c, n, e, p.avoid) ? e : null;
    };
    const direct = ok(root);
    if (direct) return describe(s, u, c, direct, p.jump);
    let best: Node | null = null;
    for (const n of flood(c, root, p, STEP)) {
      if (contact(n).d > 1.5) continue;
      const e = ok(n);
      if (e && (!best || e.g < best.g)) best = e;
    }
    if (best) return describe(s, u, c, best, p.jump);
  }
  return null;
}

/** Can the unit stand at `to`, ignoring how it got there? */
export function canStand(s: GameState, u: Unit, to: Pt): boolean {
  const c = context(s, u);
  return segOk(c, to, to);
}

const levels = (s: GameState, u: Unit, to: Pt) => u.models.map(m => {
  const a = u.models[0];
  return [levelAt(m, s.terrain), levelAt({ x: m.x - a.x + to.x, y: m.y - a.y + to.y }, s.terrain)];
});

/** Can a unit be moved straight to `to` within `max`? Pushed units can go over an edge but not up one. */
export function canSlide(s: GameState, u: Unit, to: Pt, max: number, push: boolean): boolean {
  const c = context(s, u);
  if (dist(u.models[0], to) > max + EPS || !segOk(c, to, to)) return false;
  return push ? levels(s, u, to).every(([a, b]) => b <= a) : spend(c, u.models[0], to) <= max + EPS;
}

/** How far the unit falls if pushed to `to`. 0 when it stays level or the drop is too small to hurt. */
export function dropTo(s: GameState, u: Unit, to: Pt): number {
  if (unitHas(u, 'Flying')) return 0;
  const h = Math.max(...levels(s, u, to).map(([a, b]) => a - b));
  return h >= FALL_MIN ? h : 0;
}

/** Closest place at the bottom where a fallen unit fits. */
export function landing(s: GameState, u: Unit, near: Pt): Pt | null {
  for (let r = 0; r <= 10; r += 0.5) for (let i = 0; i < (r ? 24 : 1); i++) {
    const p = { x: near.x + Math.cos((i * Math.PI) / 12) * r, y: near.y + Math.sin((i * Math.PI) / 12) * r };
    if (canStand(s, u, p) && levels(s, u, p).every(([, b]) => b === 0)) return p;
  }
  return null;
}

export function shift(u: Unit, to: Pt) {
  const dx = to.x - u.models[0].x, dy = to.y - u.models[0].y;
  for (const m of u.models) { m.x += dx; m.y += dy; }
}

/** After a melee, step the charger straight back until there is 1" between the units. */
export function separate(s: GameState, u: Unit, from: Unit) {
  if (unitHas(u, 'Immobile') || gap(u, from) >= 1) return;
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

export function canDeploy(s: GameState, u: Unit, to: Pt): boolean {
  const r = baseRadius(u.def);
  const models = formation(to, u.def.models, r).map(m => ({ ...m, w: 0 }));
  const ghost: Unit = { ...u, models };
  const legal = models.every(m =>
    inBoard(m, r) && s.terrain.every(t => t.kind !== 'block' || segTerrain(m, m, t) >= r));
  if (!legal) return false;
  const near = (o: Unit) => gap(ghost, o);
  if (onBoard(s).some(o => near(o) < 1)) return false;
  const foes = onBoard(s).filter(o => o.owner !== u.owner);
  const limit = s.phase === 'deploy' ? ZONE : s.phase === 'scout' ? ZONE + 9 : BOARD;
  if (models.some(m => depth(u.owner, m.y) + r > limit + EPS)) return false;
  if (s.phase === 'ambush')
    return foes.every(o => near(o) > (unitHas(o, 'Repel Ambushers') ? 12 : unitHas(u, 'Infiltrate') ? 3 : 9));
  if (s.phase === 'scout') return foes.every(o => unitHas(o, 'Scout') || near(o) > 9);
  return true;
}

export function canPlaceObjective(s: GameState, to: Pt): boolean {
  return to.x >= 1 && to.x <= BOARD - 1 && to.y > ZONE && to.y < BOARD - ZONE
    && s.objectives.every(o => dist(o, to) > 9)
    && s.terrain.every(t => t.kind !== 'block' || !ptInside(to, { ...t, hw: t.hw + 0.8, hh: t.hh + 0.8 }));
}

export const inMines = (s: GameState, u: Unit) =>
  !unitHas(u, 'Flying') && s.terrain.some(t => t.kind === 'mines' && u.models.some(m => ptInside(m, t)));

export const foesOf = (s: GameState, u: Unit) => onBoard(s).filter(o => o.owner === other(u.owner));
