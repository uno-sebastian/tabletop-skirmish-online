import type { Group } from 'three';

/**
 * Miniatures that run away. They aren't destroyed: they leave the way a child plays with toys, tipped from side to side by an
 * unseen hand and hopping along on the edge of their bases until they are out of the picture.
 */

/** Hops a second. */
export const HOPS = 5;
/** How far a miniature tips over on each hop, how far it swings around, and how far it leans into its run, in radians. */
const TIP = 0.3, SWING = 0.22, LEAN = 0.16;
/** How a toy is held after `n` hops. It touches down at every whole number, and tips to the other side on the next. */
export function toddle(n: number): { up: number; tip: number; swing: number } {
  const s = Math.sin(Math.PI * n);
  return { up: Math.abs(s), tip: s * TIP, swing: s * SWING };
}
/** Holds a miniature that way, facing `turn`, with hops of this height. The caller has put it on the ground. */
export function hold(g: Group, n: number, turn: number, height: number) {
  const { up, tip, swing } = toddle(n);
  // Turned first, so that it always tips over its own feet.
  g.rotation.order = 'YXZ';
  g.rotation.set(LEAN, turn + swing, tip);
  g.position.y += up * height;
}

/** How long miniatures are on show before the first runs, the time from one to the next, how long a run takes and what is left empty after it, in seconds. */
const LOOK = 1.3, NEXT = 0.12, RUN = 2.1, REST = 0.3;
/** They jump up in fright and turn around for this long before they run. */
const FRIGHT = 0.4;
/** How long a slide with this many runaways has to stay, in milliseconds. */
export const fleeTime = (n: number) => (LOOK + FRIGHT + NEXT * (n - 1) + RUN + REST) * 1000;

/** The flight of one miniature across a slide, to the right. `far` says how far the slide goes, and `step` is called when it touches down. */
export class Flight {
  private from: number | null = null;
  private steps = 0;
  private when: number;

  constructor(private g: Group, place: number, private far: () => number, private step: () => void) { this.when = LOOK + place * NEXT; }

  /** It turns slowly on show until it takes fright. */
  get turning() { return this.from === null; }

  /** `t` is the time since the miniatures appeared. The stage has just put it in its place. */
  tick(t: number) {
    const u = t - this.when, { g } = this, tall = g.userData.tall as number;
    if (u < 0) return;
    // The shortest way round to where it runs.
    this.from ??= Math.atan2(Math.sin(g.rotation.y - Math.PI / 2), Math.cos(g.rotation.y - Math.PI / 2));
    if (u < FRIGHT) {
      const k = u / FRIGHT;
      g.rotation.set(0, Math.PI / 2 + this.from * (1 - k) ** 2, 0);
      g.position.y += Math.sin(Math.PI * k) * tall * 0.35;
      return;
    }
    const run = u - FRIGHT, n = run * HOPS, k = Math.min(1, run / RUN);
    // Everyone covers the whole width in the same time, so nobody runs into the one in front.
    g.position.x += this.far() * 2 * k * (0.6 + 0.4 * k);
    g.visible = k < 1;
    hold(g, n, Math.PI / 2, tall * 0.2);
    if (Math.floor(n) > this.steps && g.visible) { this.steps = Math.floor(n); this.step(); }
  }
  dispose() { /* It has nothing of its own. */ }
}
