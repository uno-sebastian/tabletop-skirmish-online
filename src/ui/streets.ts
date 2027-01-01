import { BOARD, type Terrain } from '../engine/types';
import { DECK, isContainer } from '../engine/terrain';
import { num } from './dom';
import type { Ground } from './looks';

type Paint = (g: CanvasRenderingContext2D, k: number, r: () => number, terrain: Terrain[]) => void;

const mix = (hex: string, by: number, a = 1) => `rgba(${[1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 + by))))).join(',')},${a})`;
/** Goes along a line by its corners, calling `put` every `step` inches with the place, and the way across. */
function along(line: [number, number][], step: number, put: (x: number, y: number, nx: number, ny: number, i: number) => void) {
  let n = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1], [c, d] = line[i], l = Math.hypot(c - a, d - b) || 1;
    for (let s = step / 2; s < l; s += step) put(a + (c - a) * s / l, b + (d - b) * s / l, -(d - b) / l, (c - a) / l, n++);
  }
}
type Road = NonNullable<Ground['road']>;
const ROADS: Record<Road['kind'], { bed: string; edge: string }> = {
  cobbles: { bed: '#5f5748', edge: '#b3a88e' }, dirt: { bed: '#6e5a40', edge: '#5b5136' }, ice: { bed: '#8b98a6', edge: '#eef3f8' }, asphalt: { bed: '#303236', edge: '#8d8f90' }, gravel: { bed: '#b5a684', edge: '#8a7d5e' },
};
function road(g: CanvasRenderingContext2D, k: number, r: () => number, lines: [number, number][][], { kind, wide }: Road) {
  const { bed, edge } = ROADS[kind], stroke = (w: number, color: string, dash: number[] = []) => {
    g.strokeStyle = color; g.lineWidth = w * k; g.setLineDash(dash.map(d => d * k));
    for (const l of lines) { g.beginPath(); l.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.stroke(); }
    g.setLineDash([]);
  };
  g.lineJoin = 'round';
  // All the borders first, so that crossings stay open.
  stroke(wide + 0.5, mix(edge, 0, kind === 'dirt' || kind === 'ice' ? 0.55 : 1)); stroke(wide, bed);
  const spots = (step: number, n: number, draw: (x: number, y: number) => void) => lines.forEach(l => along(l, step, (x, y, nx, ny) => { for (let i = 0; i < n; i++) { const o = (r() - 0.5) * (wide - 0.3); draw(x + nx * o, y + ny * o); } }));
  if (kind === 'cobbles') for (const l of lines) along(l, 0.4, (x, y, nx, ny, i) => {
    // Rows of setts across the road, each a bit longer or shorter than the next.
    for (let o = -wide / 2 + (i % 2) * 0.2; o < wide / 2 - 0.15;) {
      const s = Math.min(wide / 2 - o, 0.45 + r() * 0.3), m = o + s / 2;
      g.fillStyle = mix('#8b806a', (r() - 0.5) * 0.3);
      g.save(); g.translate((x + nx * m) * k, (y + ny * m) * k); g.rotate(Math.atan2(ny, nx)); g.beginPath(); g.roundRect((-s / 2 + 0.02) * k, -0.18 * k, (s - 0.04) * k, 0.36 * k, 0.07 * k); g.fill(); g.restore();
      o += s;
    }
  });
  if (kind === 'gravel' || kind === 'dirt') spots(0.25, 7, (x, y) => { g.fillStyle = mix(bed, (r() - 0.5) * 0.6, 0.8); const s = (0.04 + r() * 0.1) * k; g.fillRect(x * k, y * k, s, s); });
  if (kind === 'dirt' || kind === 'ice') for (const o of [-0.7, 0.7]) for (const l of lines) along(l, 0.2, (x, y, nx, ny) => { g.fillStyle = kind === 'ice' ? 'rgba(70,84,100,.3)' : 'rgba(50,38,24,.35)'; const q = o + (r() - 0.5) * 0.14; g.beginPath(); g.arc((x + nx * q) * k, (y + ny * q) * k, 0.2 * k, 0, 7); g.fill(); });
  if (kind === 'ice') spots(0.5, 2, (x, y) => { g.fillStyle = `rgba(240,246,252,${0.15 + r() * 0.3})`; g.beginPath(); g.ellipse(x * k, y * k, (0.2 + r() * 0.5) * k, (0.15 + r() * 0.3) * k, r() * 3, 0, 7); g.fill(); });
  if (kind === 'asphalt') {
    spots(0.5, 3, (x, y) => { g.fillStyle = `rgba(${r() < 0.5 ? '20,20,22' : '120,120,124'},.16)`; g.beginPath(); g.arc(x * k, y * k, (0.2 + r() * 0.5) * k, 0, 7); g.fill(); });
    stroke(0.16, 'rgba(226,184,62,.8)', [1.5, 1]);
    // A box of slanting lines where two roads cross.
    if (lines.length > 1) { const [[p], [q]] = lines, [x, y] = p[1] === lines[0][1][1] ? [q[0], p[1]] : [p[0], q[1]], h = wide / 2; g.save(); g.beginPath(); g.rect((x - h) * k, (y - h) * k, wide * k, wide * k); g.clip(); g.fillStyle = bed; g.fill(); g.strokeStyle = 'rgba(226,184,62,.6)'; g.lineWidth = 0.14 * k; for (let i = -wide; i <= wide; i += 0.95) { g.beginPath(); g.moveTo((x - h + i) * k, (y - h) * k); g.lineTo((x + h + i) * k, (y + h) * k); g.stroke(); } g.strokeRect((x - h + 0.1) * k, (y - h + 0.1) * k, (wide - 0.2) * k, (wide - 0.2) * k); g.restore(); }
  }
}

/** The ground of a ruined city: slabs, as far as they are left, its roads, and broken stone around whatever stands there. Only painted: it means nothing to the rules. */
export const pave = ({ soil, slab, size: S, left, road: way, embers }: Ground, lines: [number, number][][], coat?: string): Paint => (g, k, r, terrain) => {
  for (let y = 0, row = 0; y < BOARD; y += S, row++) for (let x = -(row % 2) * S / 2; x < BOARD; x += S) {
    // What is left lies in patches, not evenly.
    const patch = 0.5 + 0.5 * Math.sin(x * 0.31 + y * 0.17) * Math.cos(y * 0.27 - x * 0.11);
    if (left < 1 && r() > left * 2 * patch) continue;
    g.fillStyle = mix(slab, (r() - 0.5) * 0.22, left < 0.5 ? 0.75 : 1);
    g.fillRect((x + 0.03) * k, (y + 0.03) * k, (S - 0.06) * k, (S - 0.06) * k);
    if (r() < 0.12) { g.fillStyle = mix(soil, -0.4, 0.5); g.beginPath(); const a = x + r() * S, b = y + r() * S; g.moveTo(a * k, b * k); for (let i = 0; i < 4; i++) g.lineTo((a + (r() - 0.5) * 1.1) * k, (b + (r() - 0.5) * 1.1) * k); g.fill(); }
  }
  // Tufts of grass or moss, drifts of snow.
  if (left < 0.5) for (let i = 0; i < 1500; i++) { g.fillStyle = mix(soil, (r() - 0.4) * 0.35, 0.5); g.beginPath(); g.ellipse(r() * BOARD * k, r() * BOARD * k, (0.1 + r() * 0.4) * k, (0.08 + r() * 0.25) * k, r() * 3, 0, 7); g.fill(); }
  if (embers) for (let i = 0; i < 42; i++) {
    const line: [number, number][] = [[r() * BOARD, r() * BOARD]];
    let h = r() * 6.3;
    for (let j = 0; j < 7; j++) { h += (r() - 0.5) * 1.6; const [x, y] = line[j]; line.push([x + Math.cos(h) * 0.8, y + Math.sin(h) * 0.8]); }
    for (const [w, c] of [[1.3, 'rgba(255,80,20,.07)'], [0.5, 'rgba(255,90,20,.22)'], [0.13, 'rgba(255,170,70,.95)']] as const) { g.strokeStyle = c; g.lineWidth = w * k; g.lineJoin = 'round'; g.beginPath(); line.forEach(([x, y], n) => (n ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.stroke(); }
  }
  if (way) road(g, k, r, lines, way);
  for (const t of terrain) {
    const [x, y, w, h] = [num(t.x), num(t.y), num(t.hw), num(t.hh)], built = t.kind === 'ruin' || t.kind === 'block' || (t.kind === 'high' && !isContainer(t) && t.art !== DECK);
    if (!built) continue;
    for (let i = 0; i < 7; i++) {
      const a = (x + (r() * 2 - 1) * w) * k, b = (y + (r() * 2 - 1) * h) * k, q = (1.2 + r() * 1.3) * k, f = g.createRadialGradient(a, b, 0, a, b, q);
      f.addColorStop(0, i % 2 ? mix(slab, 0.35, 0.32) : mix(soil, -0.65, 0.34)); f.addColorStop(1, mix(soil, 0, 0));
      g.fillStyle = f; g.fillRect(a - q, b - q, 2 * q, 2 * q);
    }
    for (let i = 0; i < (w + h) * 8; i++) {
      const s = 0.05 + r() * 0.14; g.fillStyle = mix(coat && r() < 0.5 ? coat : slab, (r() - 0.5) * 0.7, 0.8);
      g.fillRect((x + (r() * 2 - 1) * (w + 0.8)) * k, (y + (r() * 2 - 1) * (h + 0.8)) * k, s * k, s * k * (0.6 + r() * 0.6));
    }
  }
};

/** Where the two pads of light lie in the tomb. They are only decoration. */
const PADS = [[4, 25], [44, 23]];
/** Large dark slabs with green light in some of the joints. */
export const crypt: Paint = (g, k, r) => {
  const S = 3;
  for (let y = 0; y < BOARD; y += S) for (let x = 0; x < BOARD; x += S) {
    const v = 44 + r() * 12;
    g.fillStyle = `rgb(${Math.round(v * 0.92)},${Math.round(v * 1.02)},${Math.round(v)})`;
    g.fillRect((x + 0.04) * k, (y + 0.04) * k, (S - 0.08) * k, (S - 0.08) * k);
    if (r() < 0.4) { g.strokeStyle = 'rgba(120,140,130,.18)'; g.lineWidth = 0.06 * k; g.strokeRect((x + 0.5) * k, (y + 0.5) * k, (S - 1) * k, (S - 1) * k); }
  }
  const glow = (wide: number, color: string, draw: () => void) => { g.strokeStyle = color; g.lineWidth = wide * k; g.beginPath(); draw(); g.stroke(); };
  for (let i = 0; i < 34; i++) {
    const x = Math.floor(r() * 15 + 1) * S * k, y = Math.floor(r() * 15 + 1) * S * k, long = (1 + Math.floor(r() * 2)) * S * k, flat = r() < 0.5;
    for (const [w, c] of [[0.5, 'rgba(70,230,150,.1)'], [0.1, 'rgba(110,240,170,.55)']] as const) glow(w, c, () => { g.moveTo(x, y); g.lineTo(flat ? x + long : x, flat ? y : y + long); });
  }
  for (const [x, y] of PADS) {
    g.fillStyle = '#1d2724'; g.beginPath(); g.arc(x * k, y * k, 1.5 * k, 0, 7); g.fill();
    for (const q of [1.4, 1, 0.45]) for (const [w, c] of [[0.35, 'rgba(70,230,150,.18)'], [0.1, 'rgba(130,250,185,.85)']] as const) glow(w, c, () => g.arc(x * k, y * k, q * k, 0, 7));
  }
};
