import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, RingGeometry, Vector3, type BufferGeometry, type Material, type Scene } from 'three';
import { TRAY, UP, normalOf } from './throw';
import { weak } from './device';

/** What can be heard of a duel: a shot or a swing, and what comes of it. */
export type Blow = 'strike' | 'broken' | 'blocked';

/** One hit against one block die. `hit` is the attacker's face, or 0 for a hit that needed no roll. */
export interface Strike { hit: number; block: number; through: boolean }

/** Pairs hits with the dice that try to block them. Blast makes several hits out of one die, so faces may repeat. */
export function pairUp(hits: number[], skip: number, blocks: number[], through: boolean[]): Strike[] {
  return blocks.map((block, i) => ({ hit: hits.length ? hits[(skip + i) % hits.length] : 0, block, through: through[i] }));
}

/** Two sides facing each other across the tray, as large as fits. */
export function lines(n: number): { size: number; at: { x: number; z: number }[] } {
  let size = 0, rows = 1;
  // The middle stays free.
  const from = 0.16 * TRAY.w, wide = TRAY.w / 2 - from - 0.4;
  for (let r = 1; r <= Math.min(n, Math.floor(TRAY.d * 1.25)); r++) {
    const s = Math.min(1.2, (TRAY.d - 0.5) / r / 1.2, wide / Math.ceil(n / r) / 1.2);
    // Side by side rather than one behind the other, so each die faces its opponent.
    if (s > size - 1e-6) { size = s; rows = r; }
  }
  const step = size * 1.2;
  return { size, at: Array.from({ length: n }, (_, i) => ({ x: from + (Math.floor(i / rows) + 0.5) * step, z: ((i % rows) - (rows - 1) / 2) * step })) };
}

/** When the first blow falls, how long one takes, and how long the outcome is on show, in seconds. */
const READY = 0.6, BLOW = 0.75, OVER = 0.8;
export const beat = (n: number) => Math.min(0.34, 1.7 / n);
export const duelTime = (n: number) => READY + beat(n) * (n - 1) + BLOW + OVER;

const ease = (k: number) => { const c = Math.max(0, Math.min(1, k)); return c * c * (3 - 2 * c); };
/** Half a die, cut across `axis`, with the picture on each side cut as well instead of squeezed. */
function half(axis: 0 | 2, side: 1 | -1): BufferGeometry {
  const g = new BoxGeometry(0.98, 0.98, 0.98), p = g.attributes.position, uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    const v = [0, 1, 2, 3].map(i => f * 4 + i), at = v.map(i => p.getComponent(i, axis));
    const flat = at.every(a => a === at[0]), byU = v.some((a, i) => v.some((b, j) => at[i] !== at[j] && uv.getX(a) !== uv.getX(b) && uv.getY(a) === uv.getY(b)));
    v.forEach((i, k) => {
      if (Math.sign(at[k]) === side) return;
      p.setComponent(i, axis, 0);
      // The fresh cut is plain.
      if (flat) uv.setXY(i, 0.03, 0.03); else if (byU) uv.setX(i, 0.5); else uv.setY(i, 0.5);
    });
  }
  return g;
}

interface Bit { mesh: Mesh; v: Vector3; spin: Vector3; life: number; size: number; heavy: boolean }
interface Pair { s: Strike; a: Mesh; b: Mesh; home: Vector3; post: Vector3; stage: 0 | 1 | 2 }

/**
 * The hits and the block dice fight it out: bolts fly or blades swing, a block sends them away, and a die that fails
 * is shot to pieces or cut in two. The outcome is already known; this only shows it.
 */
export class Duel {
  private group = new Group();
  private pairs: Pair[];
  private bits: Bit[] = [];
  private bolts: { mesh: Mesh; i: number }[] = [];
  private cuts: { mesh: Mesh; t: number }[] = [];
  private from: { p: Vector3; q: Quaternion; s: number }[];
  private size: number;
  private t = 0;
  private own: { dispose(): void }[] = [];
  private cube = this.keep(new BoxGeometry(1, 1, 1));
  private spark = this.keep(new MeshBasicMaterial({ color: '#ffe09a' }));
  private glow: MeshBasicMaterial;
  private rubble: MeshStandardMaterial;
  private blade = this.keep(new RingGeometry(0.72, 1, 24, 1, -0.9, 1.8));
  private halves: Record<0 | 2, [BufferGeometry, BufferGeometry]>;

  /** `dice` are the block dice, already in the tray. */
  constructor(private scene: Scene, strikes: Strike[], private dice: Mesh[], geo: BufferGeometry, skins: { a: Material[]; b: Material[] }, colors: { a: string; b: string }, private melee: boolean, private jolt: () => void, private noise: (what: Blow, side: number, i: number) => void) {
    const { size, at } = lines(strikes.length), blank = this.keep(new MeshStandardMaterial({ color: colors.a, roughness: 0.32 }));
    this.size = size;
    this.glow = this.keep(new MeshBasicMaterial({ color: new Color(colors.a).lerp(new Color('#ffd36a'), 0.7), toneMapped: false }));
    this.rubble = this.keep(new MeshStandardMaterial({ color: colors.b, roughness: 0.6 }));
    this.halves = { 0: [this.keep(half(0, 1)), this.keep(half(0, -1))], 2: [this.keep(half(2, 1)), this.keep(half(2, -1))] };
    this.from = dice.map(d => ({ p: d.position.clone(), q: d.quaternion.clone(), s: d.scale.x }));
    this.pairs = strikes.map((s, i) => {
      const a = new Mesh(geo, s.hit ? skins.a : blank);
      a.quaternion.setFromUnitVectors(normalOf(s.hit || 1), UP);
      a.scale.setScalar(size);
      a.castShadow = a.receiveShadow = true;
      this.group.add(a);
      return { s, a, b: dice[i], home: new Vector3(-at[i].x, size / 2, at[i].z), post: new Vector3(at[i].x, size / 2, at[i].z), stage: 0 as const };
    });
    scene.add(this.group);
    this.tick(0);
  }

  private keep<T extends { dispose(): void }>(x: T): T { this.own.push(x); return x; }

  /** Moves on by `dt` seconds. True once it is over. */
  tick(dt: number): boolean {
    this.t += dt;
    const { t, size } = this, n = this.pairs.length;
    this.pairs.forEach((p, i) => {
      const u = t - READY - i * beat(n), k = ease(t / 0.45), f = this.from[i];
      // Both sides take their places.
      p.a.position.copy(p.home);
      p.a.position.x -= (1 - k) * 10;
      if (p.stage < 2 || !p.s.through) {
        p.b.position.lerpVectors(f.p, p.post, k);
        p.b.position.y += Math.sin(Math.PI * k) * 0.8;
        p.b.scale.setScalar(f.s + (size - f.s) * k);
      }
      p.a.rotation.z = 0;
      p.a.quaternion.setFromUnitVectors(normalOf(p.s.hit || 1), UP);
      if (u < 0) return;
      const land = this.melee ? 0.3 : 0.2;
      if (this.melee) this.lunge(p, u, land); else this.shoot(p, i, u, land);
      if (u >= land && p.stage < 2) { p.stage = 2; this.meet(p); }
      if (u >= land && !p.s.through) {
        // Knocked back, but still standing.
        const r = Math.min(1, (u - land) / 0.35);
        p.b.position.x += Math.sin(r * Math.PI) * size * 0.35;
        p.b.position.y += Math.sin(r * Math.PI) * size * 0.15;
      }
    });
    this.fall(dt);
    return t >= duelTime(n);
  }

  /** Kicks back and lets off a bolt. */
  private shoot(p: Pair, i: number, u: number, land: number) {
    const kick = Math.max(0, 1 - u / 0.28), up = this.size * 0.15;
    p.a.position.x -= Math.sin(kick * Math.PI) * this.size * 0.4;
    p.a.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.sin(kick * Math.PI) * 0.35));
    if (!p.stage) {
      p.stage = 1;
      this.noise('strike', -1, i);
      const m = new Mesh(this.cube, this.glow);
      m.scale.set(this.size * 1.3, this.size * 0.16, this.size * 0.16);
      this.group.add(m);
      this.bolts.push({ mesh: m, i });
      this.burst(p.home.clone().add(new Vector3(this.size * 0.6, up, 0)), 1, 3, this.spark, 0.12);
    }
    const b = this.bolts.find(x => x.i === i);
    if (!b) return;
    const k = u / land;
    if (k <= 1) {
      // High enough to clear the dice in between.
      b.mesh.position.lerpVectors(p.home, p.post, k);
      b.mesh.position.y += up + Math.sin(k * Math.PI) * this.size * 0.9;
      b.mesh.rotation.z = Math.cos(k * Math.PI) * 0.2;
    } else if (!p.s.through && u < land + 0.3) {
      // It glances off.
      const r = (u - land) / 0.3, side = i % 2 ? 1 : -1;
      b.mesh.position.set(p.post.x - this.size * (0.5 + r * 1.5), p.post.y + this.size * (0.3 + r * 4), p.post.z + side * r * this.size * 2);
      b.mesh.rotation.z = -1.2;
      b.mesh.scale.x = this.size * 1.3 * (1 - r);
    } else { this.group.remove(b.mesh); this.bolts = this.bolts.filter(x => x !== b); }
  }

  /** Leaps across, swings, and goes back to its place. */
  private lunge(p: Pair, u: number, land: number) {
    if (!p.stage) { p.stage = 1; this.noise('strike', -1, this.pairs.indexOf(p)); }
    const near = p.post.x - this.size * 1.05, k = u < land ? Math.pow(u / land, 1.6) : 1 - ease((u - land - 0.08) / 0.34);
    p.a.position.x = p.home.x + (near - p.home.x) * k - (u < land ? Math.sin(Math.min(1, u / 0.12) * Math.PI) * this.size * 0.3 : 0);
    p.a.position.y += Math.sin(Math.PI * k) * this.size * 1.1;
    p.a.quaternion.premultiply(new Quaternion().setFromAxisAngle(UP, u < land ? k * 2 * Math.PI : 0));
  }

  private meet(p: Pair) {
    this.noise(p.s.through ? 'broken' : 'blocked', 1, this.pairs.indexOf(p));
    const at = p.post.clone().add(new Vector3(-this.size * 0.5, this.size * 0.3, 0)), few = weak() || this.pairs.length > 14;
    if (this.melee) {
      const m = new Mesh(this.blade, this.keep(new MeshBasicMaterial({ color: '#fff3d0', transparent: true, depthTest: false, side: 2, toneMapped: false })));
      m.position.copy(p.post).setY(this.size * 1.1);
      m.rotation.set(-Math.PI / 2, 0, 0);
      m.renderOrder = 4;
      this.group.add(m);
      this.cuts.push({ mesh: m, t: 0 });
    }
    this.burst(at, -1, few ? 3 : p.s.through ? 5 : 9, this.spark, 0.13);
    if (!p.s.through) return;
    this.jolt();
    p.b.visible = false;
    if (this.melee) this.split(p);
    else this.burst(p.post, 1, few ? 5 : 12, this.rubble, 0.3, true);
  }

  /** Two halves of the die, cut along the swing. */
  private split(p: Pair) {
    const across = (a: 0 | 2) => Math.abs(new Vector3(+(a === 0), 0, +(a === 2)).applyQuaternion(p.b.quaternion).y);
    const axis = across(0) <= across(2) ? 0 : 2;
    this.halves[axis].forEach((g, i) => {
      const m = new Mesh(g, p.b.material), out = new Vector3(+(axis === 0), 0, +(axis === 2)).multiplyScalar(i ? -1 : 1).applyQuaternion(p.b.quaternion);
      m.position.copy(p.post);
      m.quaternion.copy(p.b.quaternion);
      this.add({ mesh: m, v: out.clone().multiplyScalar(2.2).add(new Vector3(0.6, 2.6, 0)), spin: new Vector3(out.z, 0, -out.x).multiplyScalar(2.6), life: 99, size: this.size, heavy: true });
    });
  }

  private burst(at: Vector3, way: number, n: number, paint: Material, size: number, heavy = false) {
    for (let i = 0; i < n; i++) {
      const m = new Mesh(this.cube, paint), r = () => Math.random() - 0.5;
      m.position.copy(at).add(new Vector3(r(), r(), r()).multiplyScalar(this.size * (heavy ? 0.6 : 0.2)));
      m.castShadow = heavy;
      const force = heavy ? 4 : 7;
      this.add({ mesh: m, v: new Vector3(way * Math.random() * force + r() * 2, 1.5 + Math.random() * force * 0.8, r() * force * 1.3), spin: new Vector3(r(), r(), r()).multiplyScalar(18), life: heavy ? 99 : 0.35 + Math.random() * 0.2, size: this.size * size * (0.6 + Math.random() * 0.7), heavy });
    }
  }
  private add(b: Bit) { b.mesh.scale.setScalar(b.size); this.group.add(b.mesh); this.bits.push(b); }

  private fall(dt: number) {
    const spin = new Quaternion(), way = new Vector3();
    for (const b of [...this.bits]) {
      const m = b.mesh, w = b.v.length() + b.spin.length();
      b.life -= dt;
      if (b.life <= 0) { this.group.remove(m); this.bits.splice(this.bits.indexOf(b), 1); continue; }
      if (!b.heavy) m.scale.setScalar(b.size * Math.min(1, b.life / 0.25));
      if (w < 0.05) continue;
      b.v.y -= 20 * dt;
      m.position.addScaledVector(b.v, dt);
      const turn = b.spin.length() * dt;
      if (turn) m.quaternion.premultiply(spin.setFromAxisAngle(way.copy(b.spin).normalize(), turn));
      const floor = b.size * (m.geometry === this.cube ? 0.5 : 0.35);
      if (b.heavy && m.position.y < floor) {
        // One small bounce, then it lies still.
        m.position.y = floor;
        b.v.set(b.v.x * 0.35, Math.abs(b.v.y) > 2.5 ? -b.v.y * 0.3 : 0, b.v.z * 0.35);
        b.spin.multiplyScalar(0.35);
        if (!b.v.y && b.v.length() < 0.6) { b.v.set(0, 0, 0); b.spin.set(0, 0, 0); }
      }
      if (b.heavy) { m.position.x = Math.max(-TRAY.w / 2 + 0.3, Math.min(TRAY.w / 2 - 0.3, m.position.x)); m.position.z = Math.max(-TRAY.d / 2 + 0.3, Math.min(TRAY.d / 2 - 0.3, m.position.z)); }
    }
    for (const c of [...this.cuts]) {
      c.t += dt;
      const k = c.t / 0.24;
      c.mesh.rotation.z = 1.9 - ease(k) * 3.8;
      c.mesh.scale.setScalar(this.size * (1.1 + 0.4 * k));
      (c.mesh.material as MeshBasicMaterial).opacity = Math.max(0, 1 - k * k);
      if (k >= 1) { this.group.remove(c.mesh); this.cuts.splice(this.cuts.indexOf(c), 1); }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.dice.forEach(d => { d.visible = true; });
    this.own.forEach(x => x.dispose());
  }
}
