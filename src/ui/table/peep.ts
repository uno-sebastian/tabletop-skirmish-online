import { OrthographicCamera, type Scene, type WebGLRenderer } from 'three';

/** A rectangle on the page. */
export interface Box { left: number; top: number; right: number; bottom: number }
/** Something round, such as a window: its middle and its width. */
export interface Round { x: number; y: number; size: number }
/** Something worth watching: where it is on the page, whether it can be seen there, and the spot on the table to look down on. */
export interface Thing { key: string; die: boolean; /** How wide a die is on the page, in pixels. */ wide?: number; seen: boolean; at: { x: number; y: number }; look: { x: number; z: number; /** The top of it: whatever is higher is cut away. */ top: number; /** How far around it can be seen, in inches. */ r: number }; color: string }

/** How wide a window is, in pixels: the most there is, and what is tried for one of several dice. */
const FULL = 160, SMALL = [100, 76, 56];
/** Room for the arrow around a window, and between two of them. */
const RIM = 18, STEP = 10;
/** How long a window stays once its unit stands still, and once there is nothing left to see in it, in seconds. */
const STAY = 0.9, SHUT = 0.2;

const gap = (b: Box, x: number, y: number) => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
/** How far a die has to stay from the edge of the page and from what covers it, in pixels, to count as seen. */
const CLEAR = 16;
/** Can all of a die be seen: `wide` pixels from side to side, with its middle at `at`? Its number may be on any side, so a part is not enough. */
export const whole = (at: { x: number; y: number }, wide: number, area: Box, hide: Box[]) => {
  // From the middle to a corner, however it is turned.
  const r = wide * Math.sqrt(3) / 2 + CLEAR;
  return at.x - r >= area.left && at.x + r <= area.right && at.y - r >= area.top && at.y + r <= area.bottom && hide.every(b => gap(b, at.x, at.y) >= r);
};
/** Does a window here touch neither the edge, nor anything else on the page, nor another window? */
export const fits = (w: Round, area: Box, blocks: Box[], taken: Round[]) => {
  const r = w.size / 2 + RIM;
  return w.x - r >= area.left && w.x + r <= area.right && w.y - r >= area.top && w.y + r <= area.bottom
    && blocks.every(b => gap(b, w.x, w.y) >= r) && taken.every(o => Math.hypot(o.x - w.x, o.y - w.y) >= r + o.size / 2);
};
/** The free place at the edge of the page that is nearest to where `to` is. If the edge is full, further in. */
export function place(to: { x: number; y: number }, size: number, area: Box, blocks: Box[], taken: Round[]): Round | null {
  const cx = (area.left + area.right) / 2, cy = (area.top + area.bottom) / 2, dx = to.x - cx, dy = to.y - cy;
  for (let inset = size / 2 + RIM; ; inset += size + RIM) {
    const w = (area.right - area.left) / 2 - inset, h = (area.bottom - area.top) / 2 - inset;
    if (w < 0 || h < 0) return null;
    const k = Math.min(w / Math.abs(dx || 1e-6), h / Math.abs(dy || 1e-6)), x = cx + dx * k, y = cy + dy * k;
    let best: Round | null = null, far = Infinity;
    const go = (a: number, b: number) => {
      const d = Math.hypot(a - x, b - y), o = { x: a, y: b, size };
      if (d < far && fits(o, area, blocks, taken)) { best = o; far = d; }
    };
    go(x, y);
    for (let i = -w; i <= w; i += STEP) { go(cx + i, cy - h); go(cx + i, cy + h); }
    for (let i = -h; i <= h; i += STEP) { go(cx - w, cy + i); go(cx + w, cy + i); }
    if (best) return best;
  }
}

interface Open extends Round { el: HTMLElement; arrow: HTMLElement; pic: CanvasRenderingContext2D; thing: Thing; /** There was no room for it but over a die. */ tight: boolean; /** For how long it hasn't been needed, in seconds. */ idle: number; shut: boolean }

/**
 * Small round windows at the edge of the page. Each looks straight down on something that moves where the player can't see it,
 * and points to where that is. They keep their place while they are open, and never cover each other or the choices.
 */
export class Peeps {
  private open = new Map<string, Open>();
  /** Where each die was on the page a moment ago. */
  private last = new Map<string, { x: number; y: number }>();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 60);
  private el = document.createElement('div');

  constructor(box: HTMLElement) {
    this.el.className = 'peeps';
    this.el.setAttribute('aria-hidden', 'true');
    box.append(this.el);
  }

  /** Opens and closes windows. Returns true if there is something new to draw. `area` and `blocks` are on the page, like `Thing.at`. */
  update(dt: number, things: Thing[], area: Box, blocks: Box[]): boolean {
    let fresh = false;
    const now = new Map(things.map(t => [t.key, t])), dice = things.filter(t => t.die).length;
    // What can be seen of a die must not be covered. An open window only makes way for one that lies still, or it would hop about.
    const lying = things.filter(t => t.wide && gap(area, t.at.x, t.at.y) < t.wide).map(t => ({ x: t.at.x, y: t.at.y, size: t.wide! * Math.sqrt(3), key: t.key }));
    const still = lying.filter(d => { const l = this.last.get(d.key); return l && Math.hypot(l.x - d.x, l.y - d.y) < 0.5; });
    this.last = new Map(lying.map(d => [d.key, d]));
    for (const [key, o] of this.open) {
      const t = now.get(key);
      if (t) o.thing = t;
      // Dice are swept up, or a unit has arrived. What was seen last stays for a moment.
      o.idle = t && !t.seen ? 0 : o.idle + dt;
      o.shut = o.idle > (o.thing.die || t?.seen ? 0 : STAY);
      o.el.classList.toggle('shut', o.shut);
      const others = [...this.open.values()].filter(k => k !== o);
      if (o.idle > (o.thing.die || t?.seen ? SHUT : STAY + SHUT) || !fits(o, area, blocks, o.tight ? others : [...others, ...still])) { o.el.remove(); this.open.delete(key); }
    }
    for (const t of things) {
      if (t.seen || this.open.has(t.key)) continue;
      const taken = [...this.open.values()], most = Math.min(FULL, (area.right - area.left) * 0.42);
      const sizes = (t.die && dice > 1 ? SMALL : [most, ...SMALL]).filter(s => s <= most);
      const first = (taken: Round[]) => { for (const s of sizes) { const at = place(t.at, s, area, blocks, taken); if (at) return at; } return null; };
      // On a full page, a window over a die is better than none.
      const free = first([...taken, ...lying]), at = free ?? first(taken);
      if (!at) continue;
      this.add(t, at, !free);
      fresh = true;
    }
    for (const o of this.open.values()) if (!o.shut) o.arrow.style.rotate = `${Math.atan2(o.thing.at.y - o.y, o.thing.at.x - o.x).toFixed(3)}rad`;
    return fresh;
  }
  private add(thing: Thing, at: Round, tight: boolean) {
    const el = document.createElement('div'), arrow = document.createElement('i'), c = document.createElement('canvas'), page = this.el.getBoundingClientRect();
    el.className = 'peep';
    el.style.cssText = `width:${at.size}px;height:${at.size}px;left:${at.x - at.size / 2 - page.left}px;top:${at.y - at.size / 2 - page.top}px;--rim:${thing.color}`;
    el.append(arrow, c);
    this.el.append(el);
    this.open.set(thing.key, { ...at, el, arrow, pic: c.getContext('2d')!, thing, tight, idle: 0, shut: false });
  }

  /**
   * Draws what the windows show. This must come right before the table itself is drawn: it uses the same canvas, which spares
   * the page another set of models, and copies the pictures from there. `yaw` is the way the player looks, so up is away from them.
   */
  draw(renderer: WebGLRenderer, scene: Scene, yaw: number) {
    const list = [...this.open.values()].filter(o => !o.shut), canvas = renderer.domElement, k = renderer.getPixelRatio();
    if (!list.length) return;
    const wide = canvas.width / k, high = canvas.height / k;
    let x = 0, y = 0, row = 0, group: [Open, number, number][] = [];
    const flush = () => {
      for (const [o, a, b] of group) {
        const px = Math.round(o.size * k), c = o.pic.canvas;
        if (c.width !== px) c.width = c.height = px;
        o.pic.drawImage(canvas, Math.round(a * k), canvas.height - Math.round(b * k) - px, px, px, 0, 0, px, px);
      }
      group = [];
      x = y = row = 0;
    };
    renderer.setScissorTest(true);
    for (const o of list) {
      if (x + o.size > wide) { x = 0; y += row; row = 0; }
      if (y + o.size > high) flush();
      const { look } = o.thing, cam = this.camera;
      cam.left = cam.bottom = -look.r; cam.right = cam.top = look.r;
      cam.position.set(look.x, look.top, look.z);
      cam.up.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      cam.lookAt(look.x, look.top - 1, look.z);
      cam.updateProjectionMatrix();
      renderer.setViewport(x, y, o.size, o.size);
      renderer.setScissor(x, y, o.size, o.size);
      renderer.render(scene, cam);
      group.push([o, x, y]);
      x += Math.ceil(o.size) + 1;
      row = Math.max(row, Math.ceil(o.size) + 1);
    }
    flush();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, wide, high);
  }

  get busy() { return this.open.size > 0; }
  /** The windows that are open, for the tests. */
  get list() { return [...this.open].filter(([, o]) => !o.shut).map(([key, { x, y, size }]) => ({ key, x, y, size })); }
}
