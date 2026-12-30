import { Vector3 } from 'three';

/** A difference in height, in inches, that takes climbing. Rubble and mines are a small step. */
export const STEEP = 0.9;
/** Drops up to here are hopped down, so they are quick and silent. Matches what is free in the rules. */
const HOP = 2.05;
/** Seconds of climbing for each inch, and the inches between two rungs. */
const CLIMB = 0.28, RUNG = 0.55;

/** One stretch of a walk: how long it takes in seconds, and for a climb the spot at its top. */
export interface Leg { time: number; climb: Vector3 | null }
/** Seconds between two rungs. */
export const RUNG_TIME = CLIMB * RUNG;

/** Splits a route wherever the ground rises or drops steeply, so that a miniature goes straight up a wall instead of through it. */
export function steps(path: Vector3[], height: (x: number, z: number) => number): Vector3[] {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2));
    let was = a.clone();
    for (let k = 1; k <= n; k++) {
      const q = a.clone().lerp(b, k / n);
      q.y = k === n ? b.y : height(q.x, q.z);
      const up = q.y - was.y;
      // Up on this side of the edge, down on the far side.
      if (Math.abs(up) > STEEP) out.push(up > 0 ? was : new Vector3(q.x, was.y, q.z), up > 0 ? new Vector3(was.x, q.y, was.z) : q.clone());
      was = q;
    }
    out.push(b);
  }
  return out;
}

/** How long each stretch takes. `pace` is seconds for an inch on the flat. */
export const legs = (path: Vector3[], pace: number): Leg[] => path.slice(1).map((b, i) => {
  const a = path[i], h = Math.abs(b.y - a.y), sheer = h > STEEP && Math.hypot(b.x - a.x, b.z - a.z) < 0.01;
  if (!sheer) return { time: a.distanceTo(b) * pace, climb: null };
  return b.y > a.y || h > HOP ? { time: h * CLIMB, climb: b.y > a.y ? b : a } : { time: 0.16, climb: null };
});
