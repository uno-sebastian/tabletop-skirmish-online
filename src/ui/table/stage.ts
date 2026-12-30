import { CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { UnitDef } from '../../engine/types';
import { baseRadius } from '../../engine/rules';
import { PAINTED } from './assets';
import { SIDES } from '../colors';
import { look } from './figure';
import { Wreck, type How } from './wreck';
import { STEP, calm, weak } from './device';

export interface Cast { def: UnitDef; owner: number; count: number; /** Place of the first one in its unit, which decides the poses. */ from?: number }
/** Bright and proud, or pale and fading like a ghost. */
export type Mood = 'proud' | 'ghost';
/** More than this are not drawn, so that they stay large enough to recognise. */
export const MOST = 12;
const TILT = 0.2;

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
  private items: { g: Group; y: number; wreck?: Wreck }[] = [];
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
   * Puts these miniatures in `box` until `hide`. Returns false if there is nothing to show. With `end`, they are first shown
   * whole for a while and then destroyed one by one, each with a noise.
   */
  show(box: Element, cast: Cast[], mood: Mood, end?: { how: How; noise: (how: How) => void }): boolean {
    this.hide();
    this.mood = mood;
    let room = MOST;
    for (const c of cast) {
      const r = baseRadius(c.def);
      for (let i = 0; i < c.count && room > 0; i++) {
        const { geo, size } = look(c.def, c.owner, (c.from ?? 0) + i);
        if (!geo) continue;
        room--;
        const g = new Group(), body = new Mesh(geo, mood === 'ghost' ? this.faded : PAINTED), rim = new Mesh(this.base, mood === 'ghost' ? this.pale : this.rims[c.owner ? 1 : 0]);
        rim.scale.set(r, 1, r);
        body.scale.setScalar(size);
        body.position.y = 0.13;
        g.add(rim, body);
        g.userData = { r, tall: (geo.boundingBox?.max.y ?? 1.35) * size + 0.13 };
        this.group.add(g);
        this.items.push({ g, y: 0 });
      }
    }
    if (end && !calm()) this.items.forEach((it, i) => { it.wreck = new Wreck(end.how, it.g, it.g.children[1] as Mesh, i, this.items.length, end.noise); });
    if (!this.items.length) return false;
    // Fades the finished picture. With see-through materials the bases would show through the legs.
    this.renderer.domElement.style.opacity = mood === 'ghost' ? '0.75' : '';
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
    this.items.forEach(i => i.wreck?.dispose());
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
    let rows = 1, best = 0;
    for (let k = 1; k <= 3; k++) { const s = Math.min(w / (Math.ceil(n / k) * wide), h / (k * tall)); if (s > best * 1.05) { best = s; rows = k; } }
    const cols = Math.ceil(n / rows);
    this.items.forEach((it, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
      it.y = ((rows - 1) / 2 - r) * tall - (tall - 0.7) / 2;
      it.g.position.set(((i % cols) - (inRow - 1) / 2) * wide, it.y, 0);
    });
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const half = Math.tan((this.camera.fov / 2) * Math.PI / 180), back = Math.max((rows * tall) / 2 / half, (cols * wide) / 2 / (half * this.camera.aspect)) + 1.2;
    this.camera.position.copy(new Vector3(0, Math.sin(TILT), Math.cos(TILT)).multiplyScalar(back));
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.pose();
  }
  private pose() {
    const still = calm(), ghost = this.mood === 'ghost';
    this.items.forEach(({ g, y, wreck }, i) => {
      // One after the other, each rises into place.
      const k = still ? 1 : Math.max(0, Math.min(1, (this.t - 0.15 - i * 0.07) / 0.5)), e = 1 - (1 - k) ** 3;
      g.scale.setScalar(Math.max(0.001, e));
      if (wreck?.turning !== false) {
        g.rotation.y = still ? 0.4 : this.t * 0.9 + i * 0.8;
        g.rotation.z = still ? 0 : Math.sin(this.t * 1.1 + i) * (ghost ? 0.05 : 0.1);
      }
      g.position.y = y + (still ? 0 : Math.sin(this.t * 1.7 + i * 0.9) * 0.1) - (1 - e) * 0.8;
      wreck?.tick(this.t);
    });
    this.renderer.render(this.scene, this.camera);
  }
  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    this.t += Math.min(STEP, (now - this.last) / 1000);
    this.last = now;
    if (!calm()) this.pose();
  };
}
