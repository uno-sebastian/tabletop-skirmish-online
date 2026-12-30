import { earlier, type TrailPoint } from './throw';

/** In the tray, the hand goes this much further than the pointer, so that a flick of the wrist is enough. */
export const GAIN = 1.8;
/** How far past the tray's edge the dice must be pulled before they come out, in pixels: slowly, and in a fast swing. */
const OUT = { slow: 120, fast: 8 };
/** Dice that are out only go back in when the hand rests over the tray: this long, in milliseconds, without getting further than this, in pixels. */
export const DWELL = 300, STILL = 40;
/** This is a fast swing, in pixels a second. */
const FAST = 1500;
/** While the edge holds the dice back, they give way by this share of the pull. */
const GIVE = 0.45;
/** Outside the tray, the dice are back under the pointer after about this much travel, in pixels. */
const CATCH = 150;
/** The hand can't get further out of the window than this, or it would take as long to come back. */
const LEASH = 120;
const PACE = 60, KEEP = 160;

export interface Rect { left: number; right: number; top: number; bottom: number }
/** How far a point is outside a box, or, if it is inside, minus the way to the nearest edge. */
const outside = (p: { x: number; y: number }, r: Rect) => {
  const x = Math.max(r.left - p.x, p.x - r.right), y = Math.max(r.top - p.y, p.y - r.bottom);
  return x > 0 || y > 0 ? Math.hypot(Math.max(0, x), Math.max(0, y)) : Math.max(x, y);
};
const need = (n: { slow: number; fast: number }, speed: number) => n.slow + (n.fast - n.slow) * Math.min(1, speed / FAST);

/**
 * A hand that holds dice, on the page. It isn't quite where the pointer is: it moves further in the tray, and the tray's edge
 * pulls on it. A fast swing goes straight through, a slow hand has to pull the dice free. Once they are out, a swing may pass
 * over the tray as it likes: only a hand that comes to rest there wants them back in.
 */
export class Grip {
  /** Is the hand over the battlefield? Otherwise it is in the tray. */
  board = false;
  /** Where the hand would be without the pull of the edge, and has just been. */
  readonly trail: TrailPoint[];
  /** Where the pointer is. */
  last: { x: number; y: number };
  /** Where and since when the pointer has been at rest. */
  private still: TrailPoint;

  constructor(p: TrailPoint) { this.trail = [p]; this.last = this.still = p; }

  get at() { return this.trail[this.trail.length - 1]; }
  /** In pixels a second. */
  get speed() {
    const b = this.at, a = earlier(this.trail, PACE);
    return Math.hypot(b.x - a.x, b.y - a.y) / Math.max(PACE / 2, b.t - a.t) * 1000;
  }

  /** The pointer moved here. `free` says whether dice can come out at a spot, and `page` is the window. */
  move(p: TrailPoint, tray: Rect, page: { w: number; h: number }, free: (x: number, y: number) => boolean) {
    const dx = p.x - this.last.x, dy = p.y - this.last.y, k = this.board ? 1 : GAIN, back = this.board ? 1 - Math.exp(-Math.hypot(dx, dy) / CATCH) : 0;
    const go = (at: number, d: number, to: number, most: number) => Math.max(-LEASH, Math.min(most + LEASH, at + d * k + (to - at - d * k) * back));
    this.trail.push({ x: go(this.at.x, dx, p.x, page.w), y: go(this.at.y, dy, p.y, page.h), t: p.t });
    this.last = p;
    // Always keep one point older than what is measured.
    while (this.trail.length > 2 && p.t - this.trail[1].t > KEEP) this.trail.shift();
    if (outside(this.at, tray) >= 0 || Math.hypot(p.x - this.still.x, p.y - this.still.y) > STILL) this.still = p;
    if (this.board) this.rest(p.t, tray);
    else if (outside(this.at, tray) > need(OUT, this.speed) && free(this.at.x, this.at.y)) { this.board = true; this.still = p; }
  }
  /** Time passes, also while the pointer doesn't move. Dice held still over the tray go back into it. Returns true when they do. */
  rest(t: number, tray: Rect): boolean {
    if (!this.board || outside(this.at, tray) >= 0 || t - this.still.t < DWELL) return false;
    this.board = false;
    return true;
  }

  /** Where the hand is seen: the edge of the tray holds it back, until the dice are out. */
  seen(tray: Rect): { x: number; y: number } {
    const { x, y } = this.at, held = 1 - GIVE;
    if (this.board || outside(this.at, tray) <= 0) return { x, y };
    return { x: x + (Math.max(tray.left, Math.min(tray.right, x)) - x) * held, y: y + (Math.max(tray.top, Math.min(tray.bottom, y)) - y) * held };
  }
}
