/**
 * Builds the pieces of the ruined city and the tomb in `src/models/terrain` from measurements, so they are our own drawings: `npm run city`.
 * The buildings follow `src/engine/sites.ts`: walls of iron plates between ribs, with round vents, open windows and a broken top, and floors of grating.
 * Units are inches, x to the right, y up and z to the front. The fourth number of each point says what it is made of
 * (`STONE` and so on) with its lightness behind the point, and `assets.ts` paints it. After a change, run `npm run walls` too.
 */
import { writeFileSync } from 'node:fs';
import { LOFTS, LOW, PANES, SITES, type Pane, type Site, type Wall } from '../../src/engine/sites';

type V3 = [number, number, number];
const STONE = 0, TRIM = 1, CORE = 2, BRONZE = 4, METAL = 5, LIGHT = 6, DOOR = 7, GRATE = 8;

class Model {
  v: string[] = []; f: string[] = []; lo: V3 = [9, 9, 9]; hi: V3 = [-9, -9, -9];
  private a: number;
  /** `limits` are the half-sizes that nothing may stick out of. */
  constructor(seed: number, private limits?: [number, number]) { this.a = seed; }
  r = (from = 0, to = 1) => { this.a = (this.a * 48271) % 2147483647; return from + (this.a / 2147483647) * (to - from); };
  private point([px, py, pz]: V3, kind: number, light: number) {
    // Tilted stones stop at the table.
    const [X, Z] = this.limits ?? [99, 99], p: V3 = [Math.max(-X, Math.min(X, px)), Math.max(0, py), Math.max(-Z, Math.min(Z, pz))];
    p.forEach((x, i) => { this.lo[i] = Math.min(this.lo[i], x); this.hi[i] = Math.max(this.hi[i], x); });
    this.v.push(`v ${p.map(x => +(x * 25.4).toFixed(2)).join(' ')} ${(kind + Math.max(0.01, Math.min(0.99, light))).toFixed(2)}`);
  }
  /** A closed body between a bottom ring and a top ring, both counter-clockwise from above. */
  body(low: V3[], high: V3[], kind: number, light = this.r(0.35, 0.65)) {
    const n = low.length, o = this.v.length + 1;
    for (const p of [...low, ...high]) this.point(p, kind, light);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.f.push(`f ${o + i} ${o + j} ${o + n + j}`, `f ${o + i} ${o + n + j} ${o + n + i}`); }
    for (let i = 1; i < n - 1; i++) this.f.push(`f ${o} ${o + i + 1} ${o + i}`, `f ${o + n} ${o + n + i} ${o + n + i + 1}`);
  }
  /** A box by its middle and full size. `shrink` narrows its top; the turns are about the upright axis and then z. */
  box([x, y, z]: V3, [w, h, d]: V3, kind: number, { light, spin = 0, lean = 0, shrink = [1, 1] }: { light?: number; spin?: number; lean?: number; shrink?: [number, number] } = {}) {
    const ring = (k: number, [sx, sz]: [number, number]) => ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([a, b]): V3 => {
      const px = a * w / 2 * sx, py = k * h / 2, pz = b * d / 2 * sz, qx = px * Math.cos(lean) - py * Math.sin(lean), qy = px * Math.sin(lean) + py * Math.cos(lean);
      return [x + qx * Math.cos(spin) + pz * Math.sin(spin), y + qy, z - qx * Math.sin(spin) + pz * Math.cos(spin)];
    });
    this.body(ring(-1, [1, 1]), ring(1, shrink), kind, light);
  }
  /** A round tier with flat sides. */
  tier(y0: number, y1: number, r0: number, r1: number, sides: number, kind: number, light?: number, [cx, cz]: [number, number] = [0, 0]) {
    const ring = (y: number, r: number) => Array.from({ length: sides }, (_, i): V3 => { const a = -(i + 0.5) / sides * 2 * Math.PI; return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]; });
    this.body(ring(y0, r0), ring(y1, r1), kind, light);
  }

  /** A flat disc that faces along x or z. */
  disc([x, y, z]: V3, r: number, thick: number, face: 'x' | 'z', kind: number, light?: number) {
    const N = 10, ring = (k: number) => Array.from({ length: N }, (_, i): V3 => { const a = (i + 0.5) / N * 2 * Math.PI, u = Math.cos(a) * r, v = Math.sin(a) * r; return face === 'z' ? [x + u, y + v, z + k] : [x + k, y + v, z - u]; });
    this.body(ring(-thick / 2), ring(thick / 2), kind, light);
  }

  /**
   * One stretch of wall, as the rules have it. Everything stays within its outline, 0.175" from its middle. Each layer ends at a depth of its own there,
   * at least 0.005" from the next, because surfaces in the same plane flicker: plates 0.1, bands 0.13, windows 0.14, ribs 0.155, doors 0.165 and more.
   */
  wall(s: Site, [cx, cy, hw, hh, h]: Wall, panes: Pane[]) {
    const X = hw >= hh, L = 2 * Math.max(hw, hh), low = h <= LOW, tall = h > 3;
    const put = (u: number, v: number, n: number, du: number, dv: number, dn: number, kind: number, light?: number, shrink?: [number, number]) =>
      this.box(X ? [cx + u, v, cy + n] : [cx + n, v, cy + u], X ? [du, dv, dn] : [dn, dv, du], kind, { light, shrink: shrink && (X ? shrink : [shrink[1], shrink[0]]) });
    const round = (u: number, v: number, n: number, r: number, thick: number, kind: number, light?: number) => this.disc(X ? [cx + u, v, cy + n] : [cx + n, v, cy + u], r, thick, X ? 'z' : 'x', kind, light);
    /** Where the broken top is. */
    const crest = (u: number) => {
      const d = Math.abs((X ? cx + u : cx) - s.peak[0]) + Math.abs((X ? cy : cy + u) - s.peak[1]);
      return low ? 1.6 : Math.max(h + (tall ? 0.75 : 0), s.peak[2] - d * (tall ? 0.42 : 0.12));
    };
    const n = Math.max(1, Math.round(L / 1.5)), w = (L - 0.07) / n, from = -L / 2 + 0.035, holes: [number, number, number][] = [];
    // Too short for plates: a single pillar.
    if (L < 0.6) {
      const y = crest(0) - 0.1;
      put(0, y / 2, 0, L - 0.02, y, 0.31, STONE, 0.72); put(0, 0.14, 0, L, 0.28, 0.35, TRIM, 0.25, [1, 0.9]); put(0, y + 0.07, 0, L, 0.16, 0.34, TRIM, 0.6, [0.6, 0.5]);
      for (const v of tall ? [3.1, ...(h > 5 ? [6.2] : [])] : []) put(0, v, 0, L - 0.008, 0.3, 0.342, BRONZE);
      return;
    }
    let edge = 0.35;
    const levels = tall ? [0, 3.5] : low ? [] : [0];
    for (let i = 0; i < n; i++) {
      const u = from + (i + 0.5) * w, half = Math.max(0.04, Math.min(0.5, w / 2 - 0.3)), top = crest(u), opened = new Set<number>();
      for (const y of levels) {
        const [sill, lid] = [y + 1.1, y + (tall ? 2.48 : 2.05)];
        if (half < 0.25 || top < lid + 0.15) continue;
        // `PANES` says which bays have a window. This number isn't needed, but without drawing it everything after it would look different.
        if (!y && tall) this.r();
        if (!panes.some(p => p[3] === y && Math.abs(p[2] - half) < 0.01 && Math.hypot(p[0] - (X ? cx + u : cx), p[1] - (X ? cy : cy + u)) < 0.01)) continue;
        holes.push([u, sill, lid]); opened.add(y);
        for (const k of [-1, 1]) put(u + k * (half + 0.03), (sill + lid) / 2, 0, 0.09, lid - sill + 0.16, 0.28, BRONZE);
        put(u, sill - 0.04, 0, 2 * half + 0.2, 0.1, 0.335, BRONZE); put(u, lid + 0.04, 0, 2 * half + 0.2, 0.1, 0.295, BRONZE);
      }
      // The plates, around the windows of this bay.
      const end = top - 0.35;
      for (const [a, b, mid] of [[-w / 2, -half, false], [-half, half, true], [half, w / 2, false]] as const) {
        let y = 0;
        for (const [, sill, lid] of mid ? holes.filter(k => k[0] === u) : []) { put(u, (y + sill) / 2, 0, b - a, sill - y, 0.2, STONE); y = lid; }
        if (end > y) put(u + (a + b) / 2, (y + end) / 2, 0, b - a + 0.002, end - y, 0.2, STONE, this.r(0.4, 0.6));
      }
      // Torn upwards into teeth.
      for (let k = 0, N = Math.max(2, Math.round(w / 0.3)); k < N; k++) {
        const x = u - w / 2 + (k + 0.5) * w / N;
        // Each one starts near the height of the last, so that the edge runs up and down in steps.
        edge = Math.max(0.06, Math.min(low ? 0.5 : tall ? 1.1 : 0.42, edge + this.r(-0.34, 0.34)));
        put(x, end + edge / 2 - 0.01, 0, w / N + 0.002, edge, 0.2, STONE, this.r(0.45, 0.55), [this.r(0.7, 1), 0.9]);
      }
      // What stands out on both sides: vents, or ribs with rivets.
      for (const k of [-1, 1]) {
        if (!opened.has(0)) {
          const r = Math.min(0.44, w / 2 - 0.2), y = low ? 0.82 : 1.25;
          if (r > 0.2 && (i + (low ? 1 : 0)) % 2) { round(u, y, k * 0.085, r, 0.08, TRIM, 0.35); round(u, y, k * 0.096, r * 0.74, 0.08, BRONZE, 0.55); round(u, y, k * 0.107, r * 0.5, 0.08, METAL, 0.2); }
          else for (const x of [-0.25, 0, 0.25]) if (Math.abs(x) < w / 2 - 0.2) put(u + x, (low ? 1.15 : 2.4) / 2 + 0.2, k * 0.085, 0.09, (low ? 1.15 : 2.4) - 0.5, 0.07, TRIM, 0.45);
        }
        for (const y of [0.46, ...(tall ? [2.75, 3.45] : low ? [1.18] : []), ...(h > 5 ? [5.95, 6.5] : [])]) if (y < end) {
          put(u, y, k * 0.095, w - 0.02, 0.11, 0.07, BRONZE, this.r(0.35, 0.65));
          for (let x = -w / 2 + 0.15; x < w / 2 - 0.05; x += 0.3) put(u + x, y, k * 0.121, 0.05, 0.05, 0.05, TRIM, 0.8);
        }
      }
    }
    put(0, 0.14, 0, L, 0.28, 0.35, TRIM, 0.25, [1, 0.75]);
    // Ribs between the bays, with a foot and a cap.
    for (let i = 0; i <= n; i++) {
      const u = Math.max(-L / 2 + 0.12, Math.min(L / 2 - 0.12, from + i * w)), y = crest(u) - (low ? 0.05 : 0.15) + this.r(-0.2, 0.12);
      put(u, y / 2, 0, 0.2, y, 0.31, STONE, 0.72); put(u, 0.44, 0, 0.212, 0.3, 0.32, STONE, 0.6);
      put(u, y + 0.07, 0, 0.22, 0.16, 0.34, TRIM, 0.6, [0.6, 0.5]);
      for (const v of tall ? [3.1, ...(h > 5 ? [6.2] : [])] : []) put(u, v, 0, 0.226, 0.3, 0.342, BRONZE);
    }
  }
  /** The wall over a doorway, its frame, and its doors, which stand open flat against the wall. */
  doorway(s: Site, [x, y, nx, ny]: [number, number, number, number]) {
    const X = ny !== 0, px = x - nx * 0.175, py = y - ny * 0.175, top = 3.5 + 0.55;
    // They open towards the side with more wall.
    const leaf = 1.25 * ((X ? x + 1.7 > s.hw : y + 1.7 > s.hh) ? -1 : 1);
    const put = (u: number, v: number, n: number, du: number, dv: number, dn: number, kind: number, light?: number) => this.box(X ? [px + u, v, py + n] : [px + n, v, py + u], X ? [du, dv, dn] : [dn, dv, du], kind, { light });
    put(0, (2.44 + top) / 2, 0, 1.7, top - 2.44, 0.2, STONE);
    for (let k = 0; k < 7; k++) { const up = this.r(0.1, 0.7); put(-0.85 + (k + 0.5) * 1.7 / 7, top + up / 2, 0, 1.7 / 7, up, 0.2, STONE, this.r(0.35, 0.65)); }
    for (const k of [-1, 1]) { put(k * 0.82, 1.22, 0, 0.1, 2.44, 0.327, BRONZE); put(0, 3.45, k * 0.095, 1.7, 0.11, 0.07, BRONZE); }
    put(0, 2.47, 0, 1.73, 0.16, 0.346, BRONZE, 0.7);
    for (const f of [-1, 1]) {
      put(leaf, 1.32, f * 0.14, 0.74, 2, 0.05, DOOR, 0.5); put(leaf, 2.39, f * 0.14, 0.5, 0.14, 0.05, DOOR, 0.5);
      for (const v of [0.5, 1.2, 1.9]) put(leaf, v, f * 0.155, 0.66, 0.08, 0.03, DOOR, 0.9);
      this.disc(X ? [px + leaf, 1.55, py + f * 0.159] : [px + f * 0.159, 1.55, py + leaf], 0.16, 0.03, X ? 'z' : 'x', BRONZE, 0.8);
    }
  }
  /** A floor of grating with its top at `top`, broken along the sides that `open` names. */
  grating(hw: number, hh: number, top: number, open: [number, number][]) {
    const nx = Math.round(hw * 2 / 0.5), nz = Math.round(hh * 2 / 0.5), sx = 2 * hw / nx, sz = 2 * hh / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      let [x0, x1, z0, z1] = [-hw + i * sx, -hw + (i + 1) * sx, -hh + j * sz, -hh + (j + 1) * sz];
      const torn = () => (this.r() < 0.45 ? 0 : this.r(0.05, 0.26));
      for (const [dx, dz] of open) { if (dx > 0 && i === nx - 1) x1 -= torn(); if (dx < 0 && !i) x0 += torn(); if (dz > 0 && j === nz - 1) z1 -= torn(); if (dz < 0 && !j) z0 += torn(); }
      const light = this.r(0.35, 0.65), w = (x1 - x0) / 3;
      this.box([(x0 + x1) / 2, top - 0.1, (z0 + z1) / 2], [x1 - x0, 0.06, z1 - z0], METAL, { light: 0.1 });
      for (let k = 0; k < 3; k++) this.box([x0 + (k + 0.5) * w, top - 0.04, (z0 + z1) / 2], [w - 0.05, 0.08, z1 - z0 - 0.04], GRATE, { light });
    }
    for (let x = -hw + 0.3; x < hw; x += (2 * hw - 0.6) / Math.max(1, Math.round(hw * 1.2))) this.box([x, top - 0.22, 0], [0.12, 0.18, 2 * hh - 0.5], METAL, { light: 0.35 });
    for (const [dx, dz] of open) this.box([dx * (hw - 0.3), top - 0.24, dz * (hh - 0.3)], dx ? [0.14, 0.2, 2 * hh - 0.6] : [2 * hw - 0.6, 0.2, 0.14], BRONZE);
  }
  /** Moves it so that the middle of its outline is the origin, and writes it. */
  save(file: string) {
    const [cx, cz] = [0, 2].map(i => (this.lo[i] + this.hi[i]) / 2 * 25.4);
    const v = this.v.map(l => { const p = l.split(' '); p[1] = (+p[1] - cx).toFixed(2); p[3] = (+p[3] - cz).toFixed(2); return p.join(' '); });
    writeFileSync(`src/models/terrain/${file}.obj`, `${v.join('\n')}\n${this.f.join('\n')}\n`);
    const half = [0, 2].map(i => ((this.hi[i] - this.lo[i]) / 2).toFixed(2));
    console.log(`${file}: half ${half.join(' x ')}, height ${this.hi[1].toFixed(2)}, ${this.f.length} triangles`);
  }
}

for (const [i, [name, s]] of Object.entries(SITES).entries()) {
  const m = new Model(11 + i * 18, [s.hw, s.hh]);
  for (const w of s.walls) if (Math.min(w[2], w[3]) < 0.3) m.wall(s, w, PANES[name] ?? []);
  for (const d of s.doors) m.doorway(s, d);
  // Stones at the foot of the walls, where nobody stumbles over them.
  for (const [x, y, hw, hh] of s.walls) if (Math.min(hw, hh) < 0.3) for (let k = 0; k < 4; k++) {
    const q = m.r(0.1, 0.22), a = m.r(-1, 1), side = m.r() < 0.5 ? -1 : 1;
    m.box(hw > hh ? [x + a * hw, q * 0.25, y + side * 0.24] : [x + side * 0.24, q * 0.25, y + a * hh], [q * 1.3, q * 0.6, q], STONE, { spin: m.r(0, 3) });
  }
  if (name === 'works') {
    m.box([2.75, 0.2, 0], [2, 0.4, 4.8], STONE, { light: 0.4 }); m.box([2.75, 0.44, 0], [1.9, 0.1, 4.7], BRONZE);
    for (const z of [-1.57, 0, 1.57]) {
      const at: [number, number] = [2.8, z];
      m.tier(0.45, 3.2, 0.68, 0.68, 14, METAL, 0.08, at); m.tier(3.2, 3.55, 0.68, 0.4, 14, METAL, 0.14, at); m.tier(3.55, 3.74, 0.22, 0.2, 10, BRONZE, 0.5, at);
      for (const y of [0.9, 1.9, 2.9]) m.tier(y, y + 0.12, 0.72, 0.72, 14, METAL, 0.3, at);
      m.disc([3.5, 1.45, z], 0.2, 0.1, 'x', BRONZE, 0.7); m.disc([3.53, 1.45, z], 0.12, 0.1, 'x', LIGHT, 0.8);
    }
    for (const z of [-0.78, 0.78]) { m.box([2.8, 2.5, z], [0.16, 0.16, 0.5], BRONZE); m.box([2.8, 1.2, z], [0.22, 0.22, 0.5], METAL); }
  }
  m.save(name);
}
for (const [i, [name, l]] of Object.entries(LOFTS).entries()) {
  const m = new Model(301 + i * 22, [l.hw, l.hh]);
  const open = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).filter(([x, z]) => !SITES[l.site].walls.some(w => Math.abs(l.x + x * (l.hw + 0.1) - w[0]) < w[2] + (x ? 0 : l.hw / 2) && Math.abs(l.y + z * (l.hh + 0.1) - w[1]) < w[3] + (z ? 0 : l.hh / 2)));
  // Those below the top lie as high as the floorboards of other buildings.
  for (const y of [...l.floors.slice(1).map(y => y + 0.1), l.h]) m.grating(l.hw, l.hh, y, open);
  m.save(name);
}
{
  // A barricade: two plates of iron propped up between fallen ribs.
  const m = new Model(131, [1.46, 0.43]);
  m.box([-0.72, 0.8, 0], [1.3, 1.45, 0.12], GRATE, { lean: 0.06 }); m.box([0.7, 0.75, 0.05], [1.3, 1.3, 0.12], GRATE, { lean: -0.1, light: 0.3 });
  for (const [x, lean, h] of [[-1.3, 0.12, 1.55], [0, -0.08, 1.73], [1.25, -0.15, 1.5]]) { m.box([x, h / 2, 0], [0.26, h, 0.34], STONE, { lean, light: 0.7 }); for (const y of [0.4, 0.8, 1.2]) m.box([x, y, 0], [0.3, 0.12, 0.38], BRONZE, { lean }); }
  m.box([0.35, 1.05, 0.14], [1.5, 0.12, 0.12], BRONZE, { lean: 0.55 });
  m.box([0, 1.66, 0], [0.2, 0.14, 0.2], TRIM);
  for (let i = 0; i < 26; i++) { const s = m.r(0.2, 0.42); m.box([m.r(-1.4, 1.4), 0.1 + m.r(0, 0.12), (i % 2 ? 1 : -1) * m.r(0.12, 0.36)], [s * 1.2, s * 0.6, s * 0.7], i % 5 ? STONE : TRIM, { spin: m.r(-0.5, 0.5), lean: m.r(-0.3, 0.3), shrink: [0.88, 0.85] }); }
  m.save('barricade');
}
{
  // The sarcophagus of a giant, for the tomb: steps, a tapering coffin and a lid with bronze bands.
  const m = new Model(97), slab = (y: number, h: number, w: number, d: number, kind: number, light: number, k = 0.97) => m.box([0, y + h / 2, 0], [w, h, d], kind, { light, shrink: [k, k] });
  slab(0, 0.3, 5, 3.5, TRIM, 0.2, 0.98); slab(0.3, 0.3, 4.5, 3, TRIM, 0.35);
  slab(0.6, 1, 4, 2.4, CORE, 0.8, 0.9); slab(1.6, 0.22, 3.9, 2.35, TRIM, 0.4); slab(1.82, 0.38, 3.6, 2.05, STONE, 0.3, 0.72);
  for (const x of [-1.3, -0.45, 0.45, 1.3]) { m.box([x, 1.1, 0], [0.16, 1, 2.44], BRONZE, { light: 0.8 }); m.box([x, 1.73, 0], [0.2, 0.26, 2.42], BRONZE, { light: 0.6 }); }
  m.box([0, 2.12, 0], [2.3, 0.22, 0.5], BRONZE, { light: 0.9, shrink: [0.9, 0.7] });
  m.save('sarcophagus');
}
{
  // A reactor for the foundry: a ring of ribs around a core that glows.
  const m = new Model(173);
  m.tier(0, 0.3, 1.34, 1.28, 12, METAL, 0.2); m.tier(0.3, 0.55, 1.1, 1.02, 12, METAL, 0.5);
  m.tier(0.55, 2.1, 0.62, 0.62, 12, LIGHT, 0.8);
  m.tier(2.1, 2.4, 1.02, 0.95, 12, METAL, 0.5); m.tier(2.4, 2.75, 0.8, 0.45, 12, METAL, 0.75); m.tier(2.75, 2.9, 0.25, 0.2, 12, LIGHT, 0.9);
  for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * Math.PI; m.box([Math.cos(a) * 0.86, 1.3, Math.sin(a) * 0.86], [0.24, 1.7, 0.2], METAL, { light: 0.35, spin: -a }); }
  for (const y of [1, 1.55]) m.tier(y, y + 0.08, 0.72, 0.72, 12, METAL, 0.6);
  m.save('reactor');
}
