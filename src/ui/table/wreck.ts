import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Material } from 'three';
import { UP } from './throw';

/** How a miniature is destroyed on a slide: cut in two in a melee, or shot to pieces. */
export type How = 'cut' | 'break';

/** Corners of a new geometry: x, y, z, then red, green, blue. */
type Corner = number[];
function build(corners: Corner[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(corners.flatMap(c => c.slice(0, 3))), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(corners.flatMap(c => c.slice(3))), 3));
  g.computeVertexNormals();
  return g;
}
function* triangles(g: BufferGeometry): Generator<[Corner, Corner, Corner]> {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), ix = g.index, n = ix?.count ?? p.count;
  const at = (k: number): Corner => { const i = ix ? ix.getX(k) : k; return [p.getX(i), p.getY(i), p.getZ(i), c?.getX(i) ?? 1, c?.getY(i) ?? 1, c?.getZ(i) ?? 1]; };
  for (let i = 0; i < n; i += 3) yield [at(i), at(i + 1), at(i + 2)];
}

/** Cuts a model along a plane. The first half is the one that `normal` points to. Triangles on the plane are cut as well, so the edge is clean. */
export function cut(g: BufferGeometry, normal: Vector3, through: Vector3): [BufferGeometry, BufferGeometry] {
  const halves: [Corner[], Corner[]] = [[], []], d = normal.dot(through);
  for (const t of triangles(g)) {
    const side = t.map(([x, y, z]) => normal.x * x + normal.y * y + normal.z * z - d);
    halves.forEach((out, h) => {
      const s = h ? -1 : 1, poly: Corner[] = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3, a = side[i] * s, b = side[j] * s;
        if (a >= 0) poly.push(t[i]);
        if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const k = a / (a - b); poly.push(t[i].map((v, n) => v + (t[j][n] - v) * k)); }
      }
      for (let i = 2; i < poly.length; i++) out.push(poly[0], poly[i - 1], poly[i]);
    });
  }
  return [build(halves[0]), build(halves[1])];
}

/** Breaks a model into about `n` lumps, each with its middle. */
export function shards(g: BufferGeometry, n: number, rnd: () => number = Math.random): { geo: BufferGeometry; at: Vector3 }[] {
  const all = [...triangles(g)];
  if (!all.length) return [];
  // Around spots on the model itself, so that no lump is empty.
  const seeds = Array.from({ length: n }, () => all[Math.floor(rnd() * all.length)][0]), lumps = seeds.map((): Corner[] => []);
  for (const t of all) {
    const [x, y, z] = [0, 1, 2].map(k => (t[0][k] + t[1][k] + t[2][k]) / 3);
    let best = 0, near = Infinity;
    seeds.forEach((s, i) => { const d = (s[0] - x) ** 2 + (s[1] - y) ** 2 + (s[2] - z) ** 2; if (d < near) { near = d; best = i; } });
    lumps[best].push(...t);
  }
  return lumps.filter(l => l.length).map(l => ({ geo: build(l), at: l.reduce((s, c) => s.add(new Vector3(c[0], c[1], c[2])), new Vector3()).divideScalar(l.length) }));
}

/** How long miniatures are on show before the first is struck, the time from one to the next, and what the last one needs, in seconds. */
const HOLD = 2, TAIL = 1.9;
const gap = (n: number) => Math.min(0.4, 1.6 / n);
/** The blow is on its way for this long before it lands. */
const LEAD = 0.14;
/** How long a slide with this many miniatures has to stay, in milliseconds. */
export const wreckTime = (n: number) => (HOLD + gap(n) * (n - 1) + TAIL) * 1000;
const SLOPE = 0.5;

interface Piece { pivot: Group; v: Vector3; axis: Vector3; spin: number; from: number }
const BOX = new BoxGeometry(1, 1, 1), SLASH = new PlaneGeometry(1, 1);

/**
 * The end of one miniature on a slide. `g` is the miniature, which turns until it is struck, and `body` the model in it.
 * It only moves what it is given: the stage says what time it is.
 */
export class Wreck {
  private fx = new Group();
  private pieces: Piece[] = [];
  private bits: { mesh: Mesh; v: Vector3 }[] = [];
  private bolt: Mesh | null = null;
  private slash: Mesh | null = null;
  private stage: 'whole' | 'coming' | 'struck' = 'whole';
  private own: { dispose(): void }[] = [];
  private hot = this.keep(new MeshBasicMaterial({ color: '#ffb35c', side: BackSide, toneMapped: false }));
  private light = this.keep(new MeshBasicMaterial({ color: '#ffe9b8', transparent: true, depthTest: false, toneMapped: false }));
  private spark = this.keep(new MeshBasicMaterial({ color: '#ffcf6a', toneMapped: false }));
  private when: number;
  private tall: number;

  constructor(private how: How, private g: Group, private body: Mesh, place: number, of: number, private noise: (how: How) => void) {
    this.when = HOLD + place * gap(of);
    this.tall = g.userData.tall as number;
    g.parent!.add(this.fx);
  }
  private keep<T extends { dispose(): void }>(x: T): T { this.own.push(x); return x; }
  /** The miniature stops turning once the blow is on its way. */
  get turning() { return this.stage === 'whole'; }

  /** `t` is the time since the miniatures appeared. */
  tick(t: number) {
    const u = t - this.when, { fx, g, tall } = this;
    if (u < -LEAD) return;
    if (this.stage === 'whole') { this.stage = 'coming'; this.noise(this.how); }
    fx.position.copy(g.position);
    if (this.how === 'break') this.shoot(u); else this.swing(u);
    if (u < 0) return;
    if (this.stage !== 'struck') { this.stage = 'struck'; this.strike(); }
    this.hot.color.set('#ffb35c').lerp(new Color('#3a1a12'), Math.min(1, u / 1.2));
    for (const p of this.pieces) {
      const k = Math.max(0, u - p.from);
      // The top half first slides off along the cut. Everything else flies at once.
      const slide = this.how === 'cut' ? Math.min(k, 0.5) : 0, free = this.how === 'cut' ? Math.max(0, k - 0.5) : k;
      const home = p.pivot.userData.home as Vector3;
      p.pivot.position.copy(home).addScaledVector(p.v, slide ? slide * slide * 1.6 + free * 1.6 : free);
      p.pivot.position.y -= 3.6 * free * free;
      p.pivot.quaternion.setFromAxisAngle(p.axis, p.spin * free);
      p.pivot.scale.setScalar(Math.max(0.001, 1 - Math.max(0, free - 0.55) / 0.6));
    }
    for (const b of this.bits) {
      b.mesh.position.copy(b.v).multiplyScalar(u).y += tall * 0.55 - 4 * u * u;
      b.mesh.scale.setScalar(Math.max(0.001, 0.07 * (1 - u / 0.6)));
    }
  }

  private shoot(u: number) {
    if (!this.bolt) { this.bolt = new Mesh(BOX, this.light); this.bolt.scale.set(1.1, 0.09, 0.09); this.bolt.renderOrder = 5; this.fx.add(this.bolt); }
    this.bolt.position.set(6 * Math.min(0, u / LEAD), this.tall * 0.55, 0.3);
    this.bolt.visible = u < 0.03;
  }
  private swing(u: number) {
    if (!this.slash) { this.slash = new Mesh(SLASH, this.light); this.slash.renderOrder = 5; this.slash.rotation.z = -SLOPE; this.slash.position.set(0, this.tall * 0.55, 1); this.fx.add(this.slash); }
    // A thin streak that shoots across, then fades.
    const k = Math.min(1, (u + LEAD) / LEAD);
    this.slash.scale.set(Math.max(0.001, k * this.tall * 2.1), 0.09 * Math.max(0.001, 1 - Math.max(0, u) / 0.22), 1);
    this.slash.visible = u < 0.22;
  }

  private strike() {
    const { body, g } = this, geo = body.geometry, turn = -g.rotation.y, mid = new Vector3(0, (geo.boundingBox?.max.y ?? 1.3) * 0.5, 0);
    // Directions as the viewer sees them, turned into those of the miniature.
    const seen = (x: number, y: number, z: number) => new Vector3(x, y, z).applyAxisAngle(UP, turn);
    body.visible = false;
    const add = (part: BufferGeometry, at: Vector3) => {
      const pivot = new Group(), home = at.clone().multiplyScalar(body.scale.x).add(body.position);
      for (const m of [body.material as Material, this.hot]) { const o = new Mesh(this.keep(part), m); o.scale.copy(body.scale); o.position.copy(at).multiplyScalar(-body.scale.x); pivot.add(o); }
      pivot.position.copy(home);
      pivot.userData.home = home;
      g.add(pivot);
      return pivot;
    };
    if (this.how === 'cut') {
      const [top, foot] = cut(geo, seen(Math.sin(SLOPE), Math.cos(SLOPE), 0), mid);
      add(foot, mid);
      this.pieces.push({ pivot: add(top, mid), v: seen(Math.cos(SLOPE), -Math.sin(SLOPE), 0), axis: seen(0, 0, 1), spin: -2.6, from: 0.18 });
    } else for (const s of shards(geo, 14)) {
      const pivot = add(s.geo, s.at), out = s.at.clone().sub(mid);
      // The feet stay on the base.
      if (s.at.y < mid.y * 0.36) continue;
      const r = () => Math.random() - 0.5;
      this.pieces.push({ pivot, v: out.multiplyScalar(1.7).add(seen(1.3 + r(), 1 + Math.random() * 1.2, r() * 1.5)), axis: new Vector3(r(), r(), r()).normalize(), spin: 4 + Math.random() * 6, from: 0 });
    }
    for (let i = 0; i < 16; i++) {
      const mesh = new Mesh(BOX, this.spark), a = Math.random() * 6.3, v = 1.2 + Math.random() * 2.6;
      this.fx.add(mesh);
      this.bits.push({ mesh, v: new Vector3(Math.cos(a) * v + 0.8, Math.sin(a) * v + 0.8, 0.8) });
    }
  }

  dispose() { this.fx.removeFromParent(); this.own.forEach(x => x.dispose()); }
}
