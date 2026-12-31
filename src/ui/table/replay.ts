import { EVERY, MOST_PROPS, samples, type Cast, type RollKey } from '../../net/live';
import { TRAY, type Knock, type Throw } from './throw';

/** Hundredths of an inch for places, thousandths for turns. */
export const PLACE = 100;
const TURN = 1000, KNOCKS = 600;

/** Every few frames of `n` things, in whole numbers. */
function pack(from: Float32Array, frames: number, n: number): number[] {
  const count = samples(frames), data = new Array<number>(count * n * 7);
  for (let s = 0; s < count; s++) {
    const f = Math.min(frames - 1, s * EVERY);
    for (let k = 0; k < n * 7; k++) data[s * n * 7 + k] = Math.round(from[f * n * 7 + k] * (k % 7 < 3 ? PLACE : TURN));
  }
  return data;
}
/** Fills in the frames that weren't sent. */
function unpack(from: number[], frames: number, n: number): Float32Array {
  const w = n * 7, data = new Float32Array(frames * w), last = samples(frames) - 1;
  for (let f = 0; f < frames; f++) {
    const s = Math.min(last, Math.floor(f / EVERY)), e = Math.min(last, s + 1), a0 = s * EVERY, b0 = Math.min(frames - 1, e * EVERY), k = b0 > a0 ? (f - a0) / (b0 - a0) : 0;
    for (let i = 0; i < n; i++) {
      const a = s * w + i * 7, b = e * w + i * 7, o = f * w + i * 7;
      for (let j = 0; j < 3; j++) data[o + j] = (from[a + j] + (from[b + j] - from[a + j]) * k) / PLACE;
      // The same turn can be written two ways. Take the short way round.
      let dot = 0, len = 0;
      for (let j = 3; j < 7; j++) dot += from[a + j] * from[b + j];
      for (let j = 3; j < 7; j++) { const v = from[a + j] * (1 - k) + from[b + j] * k * (dot < 0 ? -1 : 1); data[o + j] = v; len += v * v; }
      len = Math.sqrt(len);
      if (len) for (let j = 3; j < 7; j++) data[o + j] /= len; else data[o + 6] = 1;
    }
  }
  return data;
}
/** How far something ended from where it was. */
const strayed = (t: Float32Array) => { const e = t.length - 7; return Math.hypot(t[e] - t[0], t[e + 1] - t[1], t[e + 2] - t[2]) + Math.hypot(t[e + 3], t[e + 4], t[e + 5]); };

/** A throw made small enough to send. */
export function packThrow(t: Throw, key: RollKey, board: boolean): Cast {
  const loud = t.knocks.length > KNOCKS ? [...t.knocks].sort((a, b) => b.speed - a.speed).slice(0, KNOCKS).sort((a, b) => a.frame - b.frame) : t.knocks;
  return {
    k: 'throw', key, board, ...(board ? {} : { tray: [+TRAY.w.toFixed(2), +TRAY.d.toFixed(2)] as [number, number] }), n: t.dice, frames: t.frames, data: pack(t.data, t.frames, t.dice),
    knocks: loud.flatMap(k => [k.frame, +k.speed.toFixed(1), k.die ? 1 : 0, +k.x.toFixed(1), +k.z.toFixed(1)]),
    bad: [...t.bad].flatMap(i => [i, 0]),
    // If the dice wrecked the whole place, only the worst of it.
    props: [...t.props].sort((a, b) => strayed(b[1]) - strayed(a[1])).slice(0, MOST_PROPS).map(([id, d]) => [id, pack(d, t.frames, 1)]),
  };
}

/** The other player's throw, ready to be shown. `sx` and `sz` stretch it to fit a tray of another shape. */
export function unpackThrow(c: Cast, size: number, [sx, sz]: [number, number] = [1, 1]): Throw {
  const knocks: Knock[] = [], bad = new Set<number>();
  for (let i = 0; i < c.knocks.length; i += 5) knocks.push({ frame: c.knocks[i], speed: c.knocks[i + 1], die: !!c.knocks[i + 2], x: c.knocks[i + 3] * sx, z: c.knocks[i + 4] * sz });
  for (let i = 0; i < c.bad.length; i += 2) bad.add(c.bad[i]);
  const data = unpack(c.data, c.frames, c.n);
  for (let i = 0; i < data.length; i += 7) { data[i] *= sx; data[i + 2] *= sz; }
  return { dice: c.n, frames: c.frames, data, size, knocks, bad, props: new Map(c.props.map(([id, d]) => [id, unpack(d, c.frames, 1)])) };
}
