import { Mesh, Quaternion, Vector3, type BufferGeometry, type Material, type Scene } from 'three';
import { Dice, type Knock, type Mishap, type Solid, type Throw } from './throw';

/** What dice need to know about the table they are thrown on. */
export interface Ground {
  scene: Scene;
  /** Everything dice bounce off, as it stands now. */
  solids(): Solid[];
  /** How high the hand must be lifted to clear what is below. */
  over(x: number, z: number): number;
  /** Something moved, so draw again. */
  touch(): void;
  /** Dice hit the table, or each other. */
  knock(list: Omit<Knock, 'frame'>[]): void;
}

/** Bigger than real dice, so that they can be read from the player's seat. */
const SIZE = 1.25, SIZE_MANY = 1;
/** How long landed dice lie on the table before they are swept up, in seconds. */
const LIE = 1.1;

/** Dice carried over the battlefield and thrown there. They bounce off scenery and miniatures, and can fall off the table. */
export class BoardDice {
  private dice: Mesh[] = [];
  private live: Dice | null = null;
  private flying: { thrown: Throw; t: number; done: (bad: Map<number, Mishap>) => void } | null = null;
  private p = new Vector3();
  private q = new Quaternion();
  private flag: Material[] = [];

  constructor(private g: Ground) {}

  get busy() { return this.dice.length > 0; }
  get holding() { return !!this.live && !this.flying; }
  /** How high the hand is over the open table. */
  get lift() { return this.live?.lift ?? 3; }

  /** Brings the dice over the table, in a hand at this spot. `flag` marks dice that have to be thrown again. */
  pick(n: number, geo: BufferGeometry, skin: Material[], flag: Material[], x: number, z: number) {
    this.clear();
    this.flag = flag;
    this.live = new Dice(n, n > 16 ? SIZE_MANY : SIZE, Math.random, this.g.solids());
    this.live.gather(x, z, this.g.over(x, z));
    this.dice = this.live.bodies.map((_, i) => {
      const m = new Mesh(geo, skin);
      m.scale.setScalar(this.live!.size);
      this.live!.pose(i, m.position, m.quaternion);
      m.castShadow = m.receiveShadow = true;
      this.g.scene.add(m);
      return m;
    });
    this.live.onKnock = k => this.g.knock([k]);
    this.g.touch();
  }
  carry(x: number, z: number) { this.live?.carry(x, z, this.g.over(x, z)); }
  /** The dice's own speed, for when the hand has just stopped. */
  drift() { return this.live?.drift() ?? { x: 0, z: 0 }; }

  /** Lets go. Resolves with the dice that have to be thrown again, once everything has come to rest and been seen. */
  fling(values: number[], to: { x: number; z: number }, last: boolean): Promise<Map<number, Mishap>> {
    const thrown = this.live!.fling(values, to, last);
    return new Promise(done => { this.flying = { thrown, t: 0, done }; });
  }

  clear() {
    for (const d of this.dice) this.g.scene.remove(d);
    if (this.dice.length) this.g.touch();
    this.dice = [];
    this.live = this.flying = null;
  }

  tick(dt: number) {
    if (!this.dice.length) return;
    const f = this.flying;
    if (!f) {
      this.live!.step(dt);
      this.dice.forEach((d, i) => this.live!.pose(i, d.position, d.quaternion));
    } else {
      const { data, frames, bad } = f.thrown, w = this.dice.length, was = f.t;
      f.t += dt;
      const at = Math.min(frames - 1, f.t * 60), a = Math.floor(at), b = Math.min(frames - 1, a + 1);
      this.dice.forEach((d, i) => {
        d.position.fromArray(data, (a * w + i) * 7).lerp(this.p.fromArray(data, (b * w + i) * 7), at - a);
        d.quaternion.fromArray(data, (a * w + i) * 7 + 3).slerp(this.q.fromArray(data, (b * w + i) * 7 + 3), at - a);
      });
      this.g.knock(f.thrown.knocks.filter(k => k.frame >= was * 60 && k.frame < f.t * 60));
      const end = frames / 60;
      if (was < end && f.t >= end) for (const i of bad.keys()) this.dice[i].material = this.flag;
      if (f.t > end + LIE) { this.clear(); f.done(bad); return; }
    }
    this.g.touch();
  }
}
