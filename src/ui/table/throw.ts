import { Body, Box, type ContactEquation, ContactMaterial, GSSolver, Material, NaiveBroadphase, Plane, Quaternion as Q, Vec3, World } from 'cannon-es';
import { Quaternion, Vector3 } from 'three';
import { BOARD } from '../../engine/types';

/**
 * Dice follow the hand with live physics. Once they are let go, the rest of the throw is worked out before it is shown:
 * the game has already rolled, so when the physics says which way up each die ends, the die gets a little extra turn as
 * it leaves the hand, so that the right number is on that side. Where the dice go and how they bounce is never faked.
 *
 * A die that ends tilted, or off the table, doesn't count. It shows a number of its own and is thrown again; the number
 * the game rolled is the one it shows when it finally lies flat.
 */

/** Tray size in die widths. */
export const TRAY = { w: 15, d: 6.6 };
const TICK = 1 / 60, LONGEST = 300, LONGEST_BOARD = 320;
/** Frames over which a thrown die gets its extra turn. */
const TWIST = 14;
/** Frames after which dice start to tire, so that a big heap doesn't keep slumping. */
const TIRED = 80, TIRED_BOARD = 190;
/** A die whose top leans more than this, as a cosine, is not flush: about 6 degrees. */
const FLUSH = 0.9945;
/** The number on each face, in three.js box order: +x, -x, +y, -y, +z, -z. Opposite faces add up to 7. */
export const FACES = [3, 4, 1, 6, 2, 5];
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(v => new Vector3(...v));
export const UP = new Vector3(0, 1, 0);
export const normalOf = (value: number) => NORMALS[FACES.indexOf(value)];

export type Mishap = 'tilted' | 'gone';
/** An upright box that dice bounce off, by its middle and half-sizes. Used for throws over the battlefield. */
export interface Solid { x: number; y: number; z: number; hx: number; hy: number; hz: number; /** The table itself, which held dice can't pass through. */ floor?: boolean }

export interface Throw {
  /** Dice that have to be thrown again, by index. */
  bad: Map<number, Mishap>;
  frames: number;
  /** x, y, z then a quaternion, for each die in each frame. */
  data: Float32Array;
  size: number;
  /** Every time a die hits something, in order. */
  knocks: Knock[];
}
/** `speed` is in die widths a second. `die` means that it hit another die, and x and z are where. */
export interface Knock { frame: number; speed: number; die: boolean; x: number; z: number }

/** Where each die waits before it is thrown: a loose pile at the left of the tray. */
export function pile(n: number, size: number): Vector3[] {
  const cols = Math.min(5, Math.ceil(Math.cbrt(n * 1.6))), rows = Math.min(4, Math.ceil(n / cols / 2) || 1);
  return Array.from({ length: n }, (_, i) => new Vector3(
    -TRAY.w / 2 + 1.3 + (i % cols) * size * 1.12, 1 + Math.floor(i / (cols * rows)) * size * 1.12, (Math.floor(i / cols) % rows - (rows - 1) / 2) * size * 1.12));
}

/** Height of the floor of the room, below the table. */
export const ROOM = -1.6;

export interface TrailPoint { x: number; y: number; t: number }
/** The longest a hand can take from one point of its trail to the next, in milliseconds. */
const SWING = 100;
/**
 * Where the hand was `ms` before the last point of its trail. Between two points it is taken to have moved evenly, so a
 * swing still counts on a slow device, where points are far apart. A hand at rest leaves no points at all, so after a long
 * gap it is taken to have waited first, and only then moved.
 */
export function earlier(trail: TrailPoint[], ms: number): TrailPoint {
  const end = trail[trail.length - 1], t = end.t - ms, i = trail.findIndex(p => p.t > t);
  if (i < 1) return trail[0];
  const a = trail[i - 1], b = trail[i], since = Math.max(a.t, b.t - SWING), k = Math.max(0, (t - since) / (b.t - since));
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, t };
}

/** Slower than this, in die widths a second, letting go only puts the dice back down. */
export const GENTLE = 6;
/** Knocks slower than this can't be heard, in die widths a second. */
export const SOFT = 1.6;
const FASTEST = 40, GRAVITY = 48;
/** How fast dice whirl when they are shaken and thrown for the player, in radians a second: about three times as fast as a hand makes them roll. */
const WHIRL = 50;
/** Collision groups. Dice in the hand, or on their way into the tray, pass over its walls. */
const DIE = 1, FLOOR = 2, WALL = 4;

/** Places for dice held in one hand, closest to the middle first. */
function handful(n: number, size: number): Vec3[] {
  const all: Vec3[] = [];
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) all.push(new Vec3(x + (y & 1) * 0.3, y, z + (y & 1) * 0.2));
  return all.sort((a, b) => a.lengthSquared() - b.lengthSquared()).slice(0, n).map(v => v.scale(size * 1.16));
}

/** Loose dice with real physics: lying in the tray, held in a moving hand, or thrown. */
export class Dice {
  readonly bodies: Body[];
  /** Where the hand is, while it holds the dice. */
  private hand: Vec3 | null = null;
  private slots: Vec3[];
  /** How each die tumbles in a hand that shakes them. */
  private whirls: Vec3[] | null = null;
  private inside = new Set<Body>();
  private world = new World({ gravity: new Vec3(0, -GRAVITY, 0) });
  private spare = 0;
  private was: { p: Vec3; q: Q }[];
  /** Called when a die that is waiting or held hits something. */
  onKnock: ((k: Omit<Knock, 'frame'>) => void) | null = null;

  /** With `arena`, dice are thrown over the battlefield, in inches, and can fall off it. Otherwise they stay in the tray. */
  constructor(n: number, readonly size = n > 8 ? 0.78 : 1, private rnd: () => number = Math.random, private arena: Solid[] | null = null) {
    const { world } = this;
    world.broadphase = new NaiveBroadphase();
    // Large handfuls don't need as much precision, and are worked out in one go when thrown.
    if (n > 16) (world.solver as GSSolver).iterations = 6;
    const bone = new Material(), felt = new Material(), polish = new Material();
    world.addContactMaterial(new ContactMaterial(bone, felt, { friction: 0.28, restitution: 0.38 }));
    world.addContactMaterial(new ContactMaterial(bone, bone, { friction: 0.02, restitution: 0.35 }));
    // Upright sides are slippery, so dice that lean on them mostly slide down flat.
    world.addContactMaterial(new ContactMaterial(bone, polish, { friction: 0, restitution: 0.38 }));
    const wall = (x: number, y: number, z: number, rx: number, ry: number, group = WALL) => {
      const b = new Body({ type: Body.STATIC, shape: new Plane(), material: group === WALL ? polish : felt, collisionFilterGroup: group });
      b.position.set(x, y, z);
      b.quaternion.setFromEuler(rx, ry, 0);
      world.addBody(b);
    };
    wall(0, arena ? ROOM : 0, 0, -Math.PI / 2, 0, FLOOR);
    if (arena) for (const a of arena) {
      const b = new Body({ type: Body.STATIC, shape: new Box(new Vec3(a.hx, a.hy, a.hz)), material: felt, collisionFilterGroup: a.floor ? FLOOR : WALL });
      b.position.set(a.x, a.y, a.z);
      world.addBody(b);
    } else {
      wall(-TRAY.w / 2, 0, 0, 0, Math.PI / 2); wall(TRAY.w / 2, 0, 0, 0, -Math.PI / 2);
      wall(0, 0, -TRAY.d / 2, 0, 0); wall(0, 0, TRAY.d / 2, 0, Math.PI);
    }
    const h = size / 2, box = new Box(new Vec3(h, h, h));
    this.slots = handful(n, size);
    this.bodies = pile(n, size).map(p => {
      const b = new Body({ mass: 1, shape: box, material: bone, angularDamping: 0.12, linearDamping: 0.08, collisionFilterGroup: DIE, collisionFilterMask: DIE | FLOOR | WALL });
      b.position.set(p.x, p.y, p.z);
      b.quaternion.setFromEuler(rnd() * 6, rnd() * 6, rnd() * 6);
      world.addBody(b);
      b.addEventListener('collide', (e: { body: Body; contact: ContactEquation }) => {
        const die = e.body.type === Body.DYNAMIC;
        // Both dice report the same knock.
        if (this.onKnock && !(die && e.body.id < b.id)) this.onKnock({ speed: Math.abs(e.contact.getImpactVelocityAlongNormal()), die, x: b.position.x, z: b.position.z });
      });
      this.inside.add(b);
      return b;
    });
    this.was = this.bodies.map(b => ({ p: b.position.clone(), q: b.quaternion.clone() }));
  }

  get held() { return !!this.hand; }
  /** How high the hand carries the dice. */
  get lift() { return 1.5 + this.slots[this.slots.length - 1].length() + this.size / 2; }

  /** Puts all the dice in a hand here at once. */
  gather(x: number, z: number, over = 0) {
    this.carry(x, z, over);
    this.bodies.forEach((b, i) => { this.hand!.vadd(this.slots[i], b.position); b.velocity.setZero(); this.was[i].p.copy(b.position); });
  }

  /** Takes hold of all the dice, or moves the hand that has them. `over` is the height of whatever is below. */
  carry(x: number, z: number, over = 0) {
    if (!this.hand) {
      this.inside.clear();
      for (const b of this.bodies) b.collisionFilterMask = DIE | FLOOR;
    }
    this.hand = new Vec3(x, this.lift + over, z);
  }

  /** One jolt of a shaking hand: from now on every die tumbles its own way, until the next jolt. */
  jolt() { this.whirls = this.bodies.map(() => this.whirl(WHIRL * 0.6)); }
  /** A turn of about this speed around any axis, all of them equally likely. */
  private whirl(speed: number): Vec3 {
    const { rnd } = this, y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y), k = speed * (0.75 + rnd() * 0.5);
    return new Vec3(Math.cos(a) * r * k, y * k, Math.sin(a) * r * k);
  }

  /** Lets go. The dice keep whatever speed they had, and fall back into the tray. */
  drop() { this.hand = this.whirls = null; }

  private tick() {
    const { hand, rnd } = this, v = new Vec3();
    this.bodies.forEach((b, i) => {
      if (hand) {
        // A springy grip: dice trail behind the hand, swing past when it stops, and knock against each other.
        hand.vadd(this.slots[i], v);
        v.vsub(b.position, v);
        const pull = 260, drag = 17;
        b.velocity.x += (v.x * pull - b.velocity.x * drag) * TICK;
        b.velocity.y += (v.y * pull - b.velocity.y * drag + GRAVITY) * TICK;
        b.velocity.z += (v.z * pull - b.velocity.z * drag) * TICK;
        // Being pulled along also makes them roll in the palm.
        const roll = 5 * TICK;
        b.angularVelocity.x = b.angularVelocity.x * 0.96 + (v.z * 6 + rnd() - 0.5) * roll;
        b.angularVelocity.z = b.angularVelocity.z * 0.96 + (-v.x * 6 + rnd() - 0.5) * roll;
        b.angularVelocity.y *= 0.96;
        if (this.whirls) b.angularVelocity.lerp(this.whirls[i], 0.3, b.angularVelocity);
      } else if (this.arena) {
        if (!this.inside.has(b)) { this.inside.add(b); b.collisionFilterMask = DIE | FLOOR | WALL; }
      } else if (!this.inside.has(b)) {
        // Let go outside the tray: curve back over the wall, then stay in.
        const x = TRAY.w / 2 - this.size * 0.9, z = TRAY.d / 2 - this.size * 0.9, p = b.position, u = b.velocity;
        const dx = Math.abs(p.x) > x ? -Math.sign(p.x) : 0, dz = Math.abs(p.z) > z ? -Math.sign(p.z) : 0;
        if (!dx && !dz) { this.inside.add(b); b.collisionFilterMask = DIE | FLOOR | WALL; return; }
        if (dx) u.x = (u.x * dx < 0 ? u.x * 0.86 : u.x) + dx * 150 * TICK;
        if (dz) u.z = (u.z * dz < 0 ? u.z * 0.86 : u.z) + dz * 150 * TICK;
        u.y += GRAVITY * 0.8 * TICK;
        if (p.y < 1.7) u.y = Math.max(u.y, 4);
      }
    });
    this.world.step(TICK);
  }

  /** Moves on by `dt` seconds. */
  step(dt: number) {
    for (this.spare += dt; this.spare >= TICK; this.spare -= TICK) {
      this.bodies.forEach((b, i) => { this.was[i].p.copy(b.position); this.was[i].q.copy(b.quaternion); });
      this.tick();
    }
  }
  /** Where die `i` is right now, between two physics steps. */
  pose(i: number, p: Vector3, q: Quaternion) {
    const a = this.was[i], b = this.bodies[i], k = this.spare / TICK;
    p.set(a.p.x, a.p.y, a.p.z).lerp(new Vector3(b.position.x, b.position.y, b.position.z), k);
    q.set(a.q.x, a.q.y, a.q.z, a.q.w).slerp(new Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w), k);
  }

  /** Remembers how the dice move now. Calling the result puts them back to that, for another go. */
  mark(): () => void {
    const was = this.bodies.map(b => ({ b, p: b.position.clone(), q: b.quaternion.clone(), v: b.velocity.clone(), w: b.angularVelocity.clone(), mask: b.collisionFilterMask, inside: this.inside.has(b), line: b.linearDamping, turn: b.angularDamping }));
    return () => was.forEach(o => {
      o.b.position.copy(o.p); o.b.quaternion.copy(o.q); o.b.velocity.copy(o.v); o.b.angularVelocity.copy(o.w);
      Object.assign(o.b, { collisionFilterMask: o.mask, linearDamping: o.line, angularDamping: o.turn, aabbNeedsUpdate: true });
      if (o.inside) this.inside.add(o.b); else this.inside.delete(o.b);
    });
  }

  /** The dice's own average speed over the table. */
  drift() {
    const s = { x: 0, z: 0 }, n = this.bodies.length;
    for (const b of this.bodies) { s.x += b.velocity.x / n; s.z += b.velocity.z / n; }
    return s;
  }

  /**
   * Lets go at this speed, in die widths a second, and works out the rest so that the dice show `values`.
   * With `last`, tilted dice are let off, so that nobody throws for ever. With `wild`, they fly higher and whirl much faster.
   */
  fling(values: number[], to: { x: number; z: number }, last = false, wild = false): Throw {
    const { rnd } = this, speed = Math.hypot(to.x, to.z), k = Math.min(1, FASTEST / (speed || 1)), x = to.x * k, z = to.z * k, v = speed * k, own = this.drift();
    // A big heap is high enough as it is, and would take too long to settle.
    const lob = Math.min(7, 60 / this.bodies.length);
    for (const b of this.bodies) {
      // Dice leave the hand together, but each a little differently.
      const f = 0.82 + rnd() * 0.36;
      b.velocity.set(x * f + (b.velocity.x - own.x) * 0.5 + (rnd() - 0.5) * (3 + v * 0.16), 2 + rnd() * 4, z * f + (b.velocity.z - own.z) * 0.5 + (rnd() - 0.5) * (3 + v * 0.16));
      const spin = 0.6 + rnd() * 0.7, loose = 8 + v * 0.5;
      b.angularVelocity.set(z * spin + (rnd() - 0.5) * loose, (rnd() - 0.5) * loose, -x * spin + (rnd() - 0.5) * loose);
      if (wild) { b.velocity.y += lob; b.angularVelocity.vadd(this.whirl(WHIRL), b.angularVelocity); }
    }
    this.hand = this.whirls = null;
    return this.record(values, last);
  }

  private record(values: number[], last: boolean): Throw {
    const { bodies } = this, n = bodies.length, longest = this.arena ? LONGEST_BOARD : LONGEST, tired = this.arena ? TIRED_BOARD : TIRED, data = new Float32Array(longest * n * 7);
    // At rest when nothing has visibly moved for a moment. Speeds never quite reach zero in a heap.
    // A tilted die is usually still tipping over, so it has to lean unmoved for much longer before that counts.
    const turned = new Quaternion(), lean = new Vector3();
    const flat = (b: Body) => { lean.set(0, 1, 0).applyQuaternion(turned.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).invert()); return Math.max(Math.abs(lean.x), Math.abs(lean.y), Math.abs(lean.z)) >= FLUSH; };
    const rest = (f: number) => f > 8 && bodies.every((b, i) => {
      const look = flat(b) ? 8 : 40;
      if (f <= look) return false;
      const o = ((f - look) * n + i) * 7, p = b.position, q = b.quaternion;
      return this.inside.has(b) && Math.abs(p.x - data[o]) + Math.abs(p.y - data[o + 1]) + Math.abs(p.z - data[o + 2]) < 0.06
        && Math.abs(q.x * data[o + 3] + q.y * data[o + 4] + q.z * data[o + 5] + q.w * data[o + 6]) > 0.9995;
    });
    let f = 0;
    const knocks: Knock[] = [];
    this.onKnock = k => { if (k.speed > SOFT) knocks.push({ ...k, frame: f }); };
    for (let done = false; f < longest && !done; f++) {
      bodies.forEach((b, i) => data.set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], (f * n + i) * 7));
      done = rest(f);
      if (f > tired) for (const b of bodies) b.linearDamping = b.angularDamping = Math.min(flat(b) ? 0.97 : 0.4, 0.12 + (f - tired) * 0.012);
      this.tick();
    }
    this.onKnock = null;
    const q = new Quaternion(), none = new Quaternion(), fix = new Quaternion(), part = new Quaternion(), up = new Vector3(), bad = new Map<number, Mishap>();
    for (let i = 0; i < n; i++) {
      // The side that ended on top, as the die itself sees it.
      up.set(0, 1, 0).applyQuaternion(q.fromArray(data, ((f - 1) * n + i) * 7 + 3).invert());
      const top = NORMALS.reduce((a, c) => (c.dot(up) > a.dot(up) ? c : a), NORMALS[0]);
      const o = ((f - 1) * n + i) * 7, x = data[o], z = data[o + 2];
      if (this.arena && (x < 0 || z < 0 || x > BOARD || z > BOARD || data[o + 1] < 0)) bad.set(i, 'gone');
      else if (!last && top.dot(up) < FLUSH) bad.set(i, 'tilted');
      fix.setFromUnitVectors(normalOf(bad.has(i) ? 1 + Math.floor(this.rnd() * 6) : values[i]), top);
      // Turned over the first moments of the tumble, so no die visibly changes its face as it leaves the hand.
      for (let k = 0; k < f; k++) q.fromArray(data, (k * n + i) * 7 + 3).multiply(part.slerpQuaternions(none, fix, Math.min(1, k / TWIST))).toArray(data, (k * n + i) * 7 + 3);
    }
    return { frames: f, data, size: this.size, bad, knocks };
  }
}

/** More dice than this take too long to work out more than once. */
const FEW = 16;
/**
 * A throw nobody made by hand: wild, and one where the dice lie flat if one of a few goes has that. The physics never looks at
 * `values`, so picking a tidy throw can't favour any number. `aim` is its direction and strength, about 0 to 1.5 each way.
 */
export function simulate(values: number[], aim: { x: number; z: number }, dice = new Dice(values.length), last = false): Throw {
  const back = dice.mark(), go = () => dice.fling(values, { x: 17 * (0.55 + aim.x * 0.6), z: aim.z * 12 }, last, true);
  let best = go();
  for (let i = 0; i < 2 && best.bad.size && values.length <= FEW; i++) { back(); const t = go(); if (t.bad.size < best.bad.size) best = t; }
  return best;
}

/** How long dice are shaken before they are thrown for the player, and the time from one jolt to the next, in seconds. */
export const SHAKE = 0.65, JOLT = 0.11;
/** Where a hand that shakes dice is after `t` seconds: to and fro, starting from above the pile. `way` makes every shake different. */
export function shaking(t: number, way: number): { x: number; z: number; over: number } {
  const k = Math.min(1, t / 0.15), a = t * Math.PI * 2;
  return { x: -TRAY.w / 2 + 2.6 + k * (0.8 + Math.sin(a * 4.1 + way) * 1.5), z: k * Math.sin(a * 3.3 + way * 2) * 1.1, over: k * Math.sin(a * 5 + way * 3) * 0.5 };
}

/** Where dice end up once sorted: one column per number, filled from the front. */
export function wells(values: number[], size: number): Vector3[] {
  const seen = [0, 0, 0, 0, 0, 0], col = TRAY.w / 6, gap = size * 1.1;
  const across = Math.max(1, Math.floor((col - 0.2) / gap)), deep = Math.max(1, Math.floor((TRAY.d - 0.2) / gap));
  return values.map(v => {
    const k = seen[v - 1]++, layer = Math.floor(k / (across * deep));
    return new Vector3(-TRAY.w / 2 + (v - 0.5) * col + ((k % across) - (across - 1) / 2) * gap, size / 2 + layer * size, TRAY.d / 2 - 0.15 - size / 2 - (Math.floor(k / across) % deep) * gap);
  });
}

/** Dice that have already landed wait in a row on the tray's back rail while the others are thrown again. */
export function rail(n: number): { at: Vector3[]; size: number } {
  const size = Math.min(0.62, (TRAY.w - 0.4) / Math.max(1, n) / 1.12);
  return { size, at: Array.from({ length: n }, (_, i) => new Vector3((i - (n - 1) / 2) * size * 1.12, 0.9 + size / 2, -TRAY.d / 2 - 0.15)) };
}

/** Why dice are being thrown again, in words. */
export function mishap(bad: Iterable<Mishap>): string {
  const all = [...bad], say = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? `die ${one}` : `dice ${many}`}` : '');
  const gone = all.filter(b => b === 'gone').length;
  return [say(all.length - gone, 'is not lying flat', 'are not lying flat'), say(gone, 'fell off the table', 'fell off the table')].filter(Boolean).join(', ');
}
