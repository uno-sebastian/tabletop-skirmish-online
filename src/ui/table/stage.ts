import { CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { UnitDef } from '../../engine/types';
import { baseRadius } from '../../engine/rules';
import { PAINTED } from './assets';
import { SIDES } from '../colors';
import { look } from './figure';
import { Flight } from './flee';
import { Wreck, type How } from './wreck';
import { STEP, calm, weak } from './device';

export interface Cast { def: UnitDef; owner: number; count: number; /** Place of the first one in its unit, which decides the poses. */ from?: number;
  /** How many of its unit are still standing, for a slide about a loss. They stand behind the `count` that fall. */ left?: number;
  /** They run away instead of being destroyed. */ ran?: boolean }
/** What is heard on a slide: a blow, or the feet of someone running away. */
export type Noise = How | 'step';
/** Bright and proud, or pale and fading like a ghost. */
export type Mood = 'proud' | 'ghost';
/** More than this are not drawn, so that they stay large enough to recognise. */
export const MOST = 12;
const TILT = 0.2;
/** How much higher and further back the survivors stand, as a part of their height and in inches. */
const RAISE = 0.42, BEHIND = 1.8;

/** Where `lost` miniatures stand in front of the `left` survivors of their unit, in places from the middle. Survivors look out between those in front. */
export function ranks(lost: number, left: number): { x: number; back: boolean }[] {
  const shift = (lost - left) % 2 ? 0 : 0.25, row = (n: number, by: number, back: boolean) => Array.from({ length: n }, (_, i) => ({ x: i - (n - 1) / 2 + by, back }));
  return [...row(lost, shift, false), ...row(left, -shift, true)];
}

/** Radians per second, how long they go on at least, and how long each takes to slow down, in seconds. */
const TURN = 0.9, SHOW = 12, SLOW = 3;
/** From here on every miniature stands still. */
const REST = SHOW + 2 * Math.PI / TURN + SLOW;
/** How miniature number `i` turns after `t` seconds, and how much it still sways. In the end each one stops while it faces the player. */
export function turning(i: number, t: number): { angle: number; sway: number } {
  const round = 2 * Math.PI, from = i * 0.8, ahead = (0.4 - from - TURN * (SHOW + SLOW / 2)) % round;
  const brake = SHOW + (ahead + round) % round / TURN, d = Math.max(0, Math.min(SLOW, t - brake));
  return { angle: from + TURN * (Math.min(t, brake) + d - d * d / 2 / SLOW), sway: 1 - d / SLOW };
}

/** Miniatures that float and slowly turn, in front of a slide or a dialog. */
export class Stage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(24, 1, 1, 200);
  private group = new Group();
  private frame = 0;
  private last = 0;
  private t = 0;
  private mood: Mood = 'proud';
  private items: { g: Group; x: number; y: number; end?: Wreck | Flight; safe: boolean; ran: boolean }[] = [];
  /** Half the width of what the camera sees, in inches. */
  private half = 0;
  private base = new CylinderGeometry(0.93, 1, 0.13, 36).translate(0, 0.065, 0);
  private rims = SIDES.map(c => new MeshStandardMaterial({ color: c.rim, roughness: 0.5 }));
  private pale = new MeshStandardMaterial({ color: '#7f8da0', roughness: 0.6 });
  private faded = PAINTED.clone();
  private watch: ResizeObserver;

  /** Throws if the browser has no WebGL to spare. */
  constructor() {
    this.renderer = new WebGLRenderer({ antialias: !weak(), alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.faded.color.set('#aebfd6');
    const sun = new DirectionalLight('#fff0d8', 3), rim = new DirectionalLight('#9fd0ff', 1.6);
    sun.position.set(-4, 6, 8);
    rim.position.set(5, 4, -6);
    this.scene.add(new HemisphereLight('#ffffff', '#6a6257', 1.5), sun, rim, this.group);
    this.watch = new ResizeObserver(() => this.fit());
  }

  /**
   * Puts these miniatures in `box` until `hide`. They turn for a while and then stand still. Returns false if there is nothing to show. With `end`, they are first shown
   * whole for a while. Then those that `ran` run off to the side, and the others are destroyed one by one if it says `how`.
   * The rest of their unit stays standing behind them.
   */
  show(box: Element, cast: Cast[], mood: Mood, end?: { how: How | null; noise: (n: Noise) => void }): boolean {
    this.hide();
    this.mood = mood;
    let room = MOST;
    const context = cast.some(c => c.left), moves = !!end && !calm();
    const place = (c: Cast, from: number, count: number, safe: boolean) => {
      // Without a blow to see, only a pale colour tells the lost from the rest.
      const r = baseRadius(c.def), runs = moves && !!c.ran, faded = !safe && !runs && (mood === 'ghost' || (context && !(moves && end.how)));
      for (let i = 0; i < count && room > 0; i++) {
        const { geo, size } = look(c.def, c.owner, from + i);
        if (!geo) continue;
        room--;
        const g = new Group(), body = new Mesh(geo, faded ? this.faded : PAINTED), rim = new Mesh(this.base, faded ? this.pale : this.rims[c.owner ? 1 : 0]);
        rim.scale.set(r, 1, r);
        body.scale.setScalar(size);
        body.position.y = 0.13;
        g.add(rim, body);
        g.userData = { r, tall: (geo.boundingBox?.max.y ?? 1.35) * size + 0.13 };
        this.group.add(g);
        this.items.push({ g, x: 0, y: 0, safe, ran: !safe && runs });
      }
    };
    for (const c of cast) place(c, c.from ?? 0, c.count, false);
    const lost = this.items.length;
    for (const c of cast) place(c, 0, c.left ?? 0, true);
    const gone = this.items.slice(0, lost), ran = gone.filter(i => i.ran), hit = gone.filter(i => !i.ran);
    if (moves) {
      ran.forEach((it, i) => { it.end = new Flight(it.g, i, () => this.half, () => end.noise('step')); });
      if (end.how) hit.forEach((it, i) => { it.end = new Wreck(end.how!, it.g, it.g.children[1] as Mesh, i, hit.length, end.noise); });
    }
    Object.assign(this.renderer.domElement.dataset, { lost, left: this.items.length - lost, ran: ran.length });
    if (!this.items.length) return false;
    // Fades the finished picture. With see-through materials the bases would show through the legs.
    this.renderer.domElement.style.opacity = mood === 'ghost' && !context && !ran.length ? '0.75' : '';
    box.append(this.renderer.domElement);
    this.watch.observe(box);
    this.t = 0;
    this.fit();
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
    return true;
  }
  hide() {
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    this.items.forEach(i => i.end?.dispose());
    this.group.clear();
    this.items = [];
    this.renderer.domElement.remove();
  }
  destroy() {
    this.hide();
    this.base.dispose();
    for (const m of [...this.rims, this.pale, this.faded]) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Lines them up in as many rows as show them largest, and moves the camera until all of them fit. */
  private fit() {
    const box = this.renderer.domElement.parentElement, w = box?.clientWidth ?? 0, h = box?.clientHeight ?? 0, n = this.items.length;
    if (!w || !h || !n) return;
    const wide = Math.max(...this.items.map(i => i.g.userData.r as number)) * 2 + 0.75, tall = Math.max(...this.items.map(i => i.g.userData.tall as number)) + 0.7;
    const left = this.items.filter(i => i.safe).length;
    if (left) {
      const at = ranks(n - left, left), raise = (tall - 0.7) * RAISE, xs = at.map(p => p.x);
      this.items.forEach((it, i) => {
        it.y = (at[i].back ? raise / 2 : -raise / 2) - (tall - 0.7) / 2;
        it.x = (at[i].x - (Math.max(...xs) + Math.min(...xs)) / 2) * wide;
        it.g.position.set(it.x, it.y, at[i].back ? -BEHIND : 0);
      });
      this.view(w, h, (Math.max(...xs) - Math.min(...xs) + 1) * wide, tall + raise + BEHIND * Math.sin(TILT));
      return;
    }
    let rows = 1, best = 0;
    for (let k = 1; k <= 3; k++) { const s = Math.min(w / (Math.ceil(n / k) * wide), h / (k * tall)); if (s > best * 1.05) { best = s; rows = k; } }
    const cols = Math.ceil(n / rows);
    this.items.forEach((it, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
      it.y = ((rows - 1) / 2 - r) * tall - (tall - 0.7) / 2;
      it.x = ((i % cols) - (inRow - 1) / 2) * wide;
      it.g.position.set(it.x, it.y, 0);
    });
    this.view(w, h, cols * wide, rows * tall);
  }
  /** Moves the camera until this much of the scene fits, in inches. */
  private view(w: number, h: number, wide: number, tall: number) {
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const half = Math.tan((this.camera.fov / 2) * Math.PI / 180), back = Math.max(tall / 2 / half, wide / 2 / (half * this.camera.aspect)) + 1.2;
    this.half = back * half * this.camera.aspect + 1;
    this.camera.position.copy(new Vector3(0, Math.sin(TILT), Math.cos(TILT)).multiplyScalar(back));
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.pose();
  }
  private pose() {
    const still = calm(), ghost = this.mood === 'ghost';
    this.items.forEach(({ g, x, y, end }, i) => {
      // One after the other, each rises into place.
      const k = still ? 1 : Math.max(0, Math.min(1, (this.t - 0.15 - i * 0.07) / 0.5)), e = 1 - (1 - k) ** 3, { angle, sway } = turning(i, this.t);
      g.scale.setScalar(Math.max(0.001, e));
      if (end?.turning !== false) {
        g.rotation.y = still ? 0.4 : angle;
        g.rotation.z = still ? 0 : Math.sin(this.t * 1.1 + i) * (ghost ? 0.05 : 0.1) * sway;
      }
      g.position.y = y + (still ? 0 : Math.sin(this.t * 1.7 + i * 0.9) * 0.1 * sway) - (1 - e) * 0.8;
      if (end instanceof Flight) g.position.x = x;
      end?.tick(this.t);
    });
    this.renderer.render(this.scene, this.camera);
  }
  private tick = (now: number) => {
    // An end screen can stay open for hours, so once nothing moves any more, nothing is drawn either. `fit` has drawn the first picture.
    if (calm() || (this.t > REST && !this.items.some(i => i.end))) return;
    this.frame = requestAnimationFrame(this.tick);
    this.t += Math.min(STEP, (now - this.last) / 1000);
    this.last = now;
    this.pose();
  };
}
