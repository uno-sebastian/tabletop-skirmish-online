import { Mesh, Quaternion, Vector3, type BufferGeometry, type Material, type Scene } from 'three';
import { DICE_MM } from '../../net/live';
import { Dice, SLAM, boardDie, type Knock, type Throw } from './throw';
import type { Movable } from './terrain';

/** What dice need to know about the table they are thrown on. */
export interface Ground {
  scene: Scene;
  /** Everything dice bounce off and knock over, as it stands now. */
  props(): Movable[];
  /** How high the hand must be lifted to clear what is below. */
  over(x: number, z: number): number;
  /** Something moved, so draw again. */
  touch(): void;
  /** Dice hit the table, or each other. */
  knock(list: Omit<Knock, 'frame'>[]): void;
  /** Something fell over here. */
  toppled(x: number, z: number): void;
}
/** A die on its way from the tray or back: where it is, how it lies, and how large it looks there. */
export interface Guest { p: Vector3; q: Quaternion; s: number }

/** How long landed dice lie on the table before they are swept up, and how long it takes to put back what they knocked over, in seconds. */
const LIE = 1.1, TIDY = 0.5;
/** How long dice take to grow to their size on the table, in seconds. */
const GROW = 0.18;
/** Leaning further than this, about 60 degrees, something has fallen over. */
const FALLEN = 0.5;

/** Dice carried over the battlefield and thrown there. They bounce off its edges, and knock over scenery and miniatures, which are put back afterwards. */
export class BoardDice {
  private dice: Mesh[] = [];
  private live: Dice | null = null;
  private flying: { thrown: Throw; t: number; done: (bad: Set<number>) => void } | null = null;
  private props = new Map<string, Movable>();
  /** What has been moved from its place, and what has been heard to fall. */
  private strewn = new Set<Movable>();
  private down = new Set<Movable>();
  private from: number[] = [];
  private age = 0;
  private p = new Vector3();
  private q = new Quaternion();
  private flag: Material[] = [];
  /** How large the dice are that are picked up next, in millimetres. */
  mm = DICE_MM.normal;

  constructor(private g: Ground) {}

  get busy() { return this.dice.length > 0 || this.strewn.size > 0; }
  get holding() { return !!this.live && !this.flying; }
  /** How high the hand is over the open table. */
  get lift() { return this.live?.lift ?? 3; }
  get size() { return this.live?.size ?? boardDie(1, this.mm); }

  /**
   * Brings the dice over the table, in a hand at this spot. `flag` marks dice that have to be thrown again. `guests` says where
   * each one comes from, and `v` how fast they go already.
   */
  pick(n: number, geo: BufferGeometry, skin: Material[], flag: Material[], x: number, z: number, guests?: (lift: number) => Guest[], v = { x: 0, z: 0 }) {
    this.clear();
    this.flag = flag;
    const things = this.g.props(), live = this.live = new Dice(n, boardDie(n, this.mm), Math.random, things);
    this.props = new Map(things.map(o => [o.key, o]));
    live.gather(x, z, this.g.over(x, z));
    const list = guests?.(live.lift);
    list?.forEach((o, i) => live.put(i, o.p, o.q, v));
    this.from = live.bodies.map((_, i) => list?.[i].s ?? live.size);
    this.age = 0;
    this.dice = live.bodies.map((_, i) => {
      const m = new Mesh(geo, skin);
      m.scale.setScalar(this.from[i]);
      live.pose(i, m.position, m.quaternion);
      m.castShadow = m.receiveShadow = true;
      this.g.scene.add(m);
      return m;
    });
    live.onKnock = k => this.g.knock([k]);
    this.g.touch();
  }
  carry(x: number, z: number) { this.live?.carry(x, z, this.g.over(x, z)); }
  /** The dice that are flying or lie where they fell. Empty while they are in a hand. */
  get thrown(): readonly Mesh[] { return this.flying ? this.dice : []; }
  /** The dice's own speed, for when the hand has just stopped. */
  drift() { return this.live?.drift() ?? { x: 0, z: 0 }; }
  /** Where the dice are, for taking them back to the tray. */
  poses(): Guest[] { return this.dice.map(d => ({ p: d.position.clone(), q: d.quaternion.clone(), s: d.scale.x })); }

  /** Lets go, and works out where the dice go. `play` then shows it. */
  fling(values: number[], to: { x: number; z: number }, last: boolean): Throw { return this.live!.toss(values, to, last); }
  /** Shows a throw of the dice in the hand. Resolves with the dice that have to be thrown again, once everything has come to rest, been seen and been put back. */
  play(thrown: Throw): Promise<Set<number>> {
    return new Promise(done => { this.flying = { thrown, t: 0, done }; });
  }

  private sweep() {
    for (const d of this.dice) this.g.scene.remove(d);
    this.dice = [];
  }
  /** Takes the dice away and puts everything back, at once. */
  clear() {
    if (this.busy) this.g.touch();
    this.sweep();
    for (const o of this.strewn) o.show(null, this.q);
    this.strewn.clear();
    this.down.clear();
    this.live = this.flying = null;
  }

  tick(dt: number) {
    const f = this.flying;
    if (!f) {
      if (!this.live) return;
      this.live.step(dt);
      this.dice.forEach((d, i) => this.live!.pose(i, d.position, d.quaternion));
    } else {
      const { data, frames, bad } = f.thrown, w = this.dice.length, was = f.t;
      f.t += dt * SLAM.pace;
      const at = Math.min(frames - 1, f.t * 60), a = Math.floor(at), b = Math.min(frames - 1, a + 1), end = frames / 60, tidy = (f.t - end - LIE) / TIDY;
      const place = (from: Float32Array, i: number, n: number, p: Vector3, q: Quaternion) => {
        p.fromArray(from, (a * n + i) * 7).lerp(this.p.fromArray(from, (b * n + i) * 7), at - a);
        q.fromArray(from, (a * n + i) * 7 + 3).slerp(this.q.fromArray(from, (b * n + i) * 7 + 3), at - a);
      };
      if (tidy < 0) {
        this.dice.forEach((d, i) => place(data, i, w, d.position, d.quaternion));
        this.g.knock(f.thrown.knocks.filter(k => k.frame >= was * 60 && k.frame < f.t * 60));
        if (was < end && f.t >= end) for (const i of bad) this.dice[i].material = this.flag;
      } else if (this.dice.length) this.sweep();
      const p = new Vector3(), q = new Quaternion(), k = Math.max(0, Math.min(1, tidy)), e = k * k * (3 - 2 * k);
      for (const [key, track] of f.thrown.props) {
        const o = this.props.get(key);
        if (!o) continue;
        place(track, 0, 1, p, q);
        // The upright of the thing itself, against the table's.
        if (!this.down.has(o) && 1 - 2 * (q.x * q.x + q.z * q.z) < FALLEN) { this.down.add(o); this.g.toppled(p.x, p.z); }
        if (k) { p.lerp(this.p.set(o.x, o.y, o.z), e); p.y += Math.sin(Math.PI * e) * 0.8; q.slerp(this.q.identity(), e); }
        this.strewn.add(o);
        o.show(p, q);
      }
      if (tidy >= (this.strewn.size ? 1 : 0)) { this.clear(); f.done(bad); return; }
    }
    this.age += dt;
    const k = Math.min(1, this.age / GROW);
    this.dice.forEach((d, i) => d.scale.setScalar(this.from[i] + (this.size - this.from[i]) * k));
    this.g.touch();
  }
}
