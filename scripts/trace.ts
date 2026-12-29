import { STEP } from '../src/engine/terrain';

const CELL = 0.1;
/**
 * Cuts through a model one inch above its floor and covers what is solid there with rectangles. So windows and doorways
 * stay open, and rubble or broken walls lower than that don't count.
 */
export function trace(obj: string): [number, number, number, number][] {
  const v: number[][] = [], tris: number[][] = [];
  for (const l of obj.split('\n')) {
    const p = l.trim().split(/\s+/);
    if (p[0] === 'v') v.push([+p[1] / 25.4, +p[2] / 25.4, +p[3] / 25.4]);
    else if (p[0] === 'f') for (let i = 2; i < p.length - 1; i++) tris.push([parseInt(p[1]) - 1, parseInt(p[i]) - 1, parseInt(p[i + 1]) - 1]);
  }
  const y = STEP + 0.013, lo = [0, 2].map(i => Math.min(...v.map(p => p[i]))), hi = [0, 2].map(i => Math.max(...v.map(p => p[i])));
  // Where the cut passes through each triangle, and which side of it is outside.
  const cuts: { a: number[]; b: number[]; out: number }[] = [];
  for (const t of tris) {
    const p = t.map(i => v[i]), at: number[][] = [];
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      if ((a[1] > y) === (b[1] > y)) continue;
      const k = (y - a[1]) / (b[1] - a[1]);
      at.push([a[0] + k * (b[0] - a[0]), a[2] + k * (b[2] - a[2])]);
    }
    if (at.length === 2) cuts.push({ a: at[0], b: at[1], out: Math.sign((p[1][1] - p[0][1]) * (p[2][2] - p[0][2]) - (p[1][2] - p[0][2]) * (p[2][1] - p[0][1])) });
  }
  const w = Math.ceil((hi[0] - lo[0]) / CELL), d = Math.ceil((hi[1] - lo[1]) / CELL), solid: boolean[][] = [];
  for (let r = 0; r < d; r++) {
    const z = lo[1] + (r + 0.5) * CELL + 1e-5;
    const hits = cuts.filter(c => (c.a[1] > z) !== (c.b[1] > z)).map(c => ({ x: c.a[0] + ((z - c.a[1]) / (c.b[1] - c.a[1])) * (c.b[0] - c.a[0]), out: c.out }));
    solid.push(Array.from({ length: w }, (_, i) => hits.reduce((n, h) => (h.x < lo[0] + (i + 0.5) * CELL ? n - h.out : n), 0) > 0));
  }
  // Always take the largest rectangle that is left.
  const out: [number, number, number, number][] = [], mid = [w * CELL / 2, d * CELL / 2], left = solid.map(r => [...r]);
  for (;;) {
    let best = [0, 0, 0, 0], size = 0;
    for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) if (left[r][c]) {
      let wide = w;
      for (let e = r; e < d && left[e][c]; e++) {
        let n = c;
        // It may overlap others, but has to cover something new.
        while (n < w && n - c < wide && solid[e][n]) n++;
        wide = Math.min(wide, n - c);
        let gain = 0;
        for (let i = r; i <= e; i++) for (let j = c; j < c + wide; j++) gain += +left[i][j];
        if (gain > size) { size = gain; best = [r, c, e - r + 1, wide]; }
      }
    }
    // Crumbs are not worth a rectangle.
    if (size < 4) break;
    const [r, c, h, n] = best;
    for (let i = r; i < r + h; i++) left[i].fill(false, c, c + n);
    out.push([(c + n / 2) * CELL - mid[0], (r + h / 2) * CELL - mid[1], (n / 2) * CELL, (h / 2) * CELL].map(x => +x.toFixed(2)) as [number, number, number, number]);
  }
  return out;
}
