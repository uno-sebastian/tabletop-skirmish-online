import { BufferAttribute, BufferGeometry, Color, MeshStandardMaterial } from 'three';
import { MINIS, PAINTS, type Paint } from '../../data/minis';
import { CITY, DECK, PINES, STEP, TOWERS } from '../../engine/terrain';

/**
 * Loads the OBJ files in `src/models` and paints them. They have no materials, UVs or normals, so colour is worked
 * out per vertex: dark in the creases and pale on the edges, like a wash and a drybrush on a real miniature.
 * Files that are missing are simply left out, and plain stand-ins are drawn instead.
 */

const MM = 1 / 25.4;
const urls = import.meta.glob<string>(['../../models/*.obj', '../../models/terrain/*.obj'], { query: '?url', import: 'default', eager: true });
const urlOf = (file: string) => Object.entries(urls).find(([k]) => k.endsWith(`/${file}.obj`))?.[1];

export function parseObj(text: string): BufferGeometry {
  const pos: number[] = [], index: number[] = [], shade: number[] = [];
  for (const line of text.split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') { pos.push(+p[1] * MM, +p[2] * MM, +p[3] * MM); if (p.length === 5) shade.push(+p[4]); }
    else if (p[0] === 'f') for (let i = 2; i < p.length - 1; i++) index.push(parseInt(p[1]) - 1, parseInt(p[i]) - 1, parseInt(p[i + 1]) - 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  // Only the models we make ourselves have this: how light each part is, and in the city also what it is made of.
  if (shade.length * 3 === pos.length) g.setAttribute('shade', new BufferAttribute(new Float32Array(shade), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

/** How much each vertex sticks out (above 0) or sits in a crease (below 0), about -1 to 1. */
function relief(g: BufferGeometry): Float32Array {
  const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, ix = g.index!.array;
  const sum = new Float32Array(p.length / 3), count = new Uint16Array(p.length / 3);
  const edge = (a: number, b: number) => {
    const x = p[a * 3] - p[b * 3], y = p[a * 3 + 1] - p[b * 3 + 1], z = p[a * 3 + 2] - p[b * 3 + 2], l = Math.hypot(x, y, z) || 1;
    sum[a] += (n[a * 3] * x + n[a * 3 + 1] * y + n[a * 3 + 2] * z) / l;
    count[a]++;
  };
  for (let i = 0; i < ix.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { edge(ix[i + a], ix[i + b]); edge(ix[i + b], ix[i + a]); }
  return sum.map((s, i) => Math.max(-1, Math.min(1, (s / (count[i] || 1)) * 2)));
}

const DARK = new Color('#120e14'), LIGHT = new Color('#fff4dc');
function coloured(g: BufferGeometry, pick: (x: number, y: number, z: number, up: number) => Color, wash: number): BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), rel = relief(g);
  const out = new Float32Array(p.count * 3), c = new Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(pick(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)));
    if (rel[i] < 0) c.lerp(DARK, -rel[i] * wash); else c.lerp(LIGHT, rel[i] * 0.2);
    c.toArray(out, i * 3);
  }
  const o = new BufferGeometry();
  o.setIndex(g.index);
  o.setAttribute('position', p);
  o.setAttribute('normal', n);
  o.setAttribute('color', new BufferAttribute(out, 3));
  return o;
}

function paintMini(g: BufferGeometry, paint: Paint, head = Infinity): BufferGeometry {
  const [main, legs, trim, gear] = [paint.main, paint.legs, paint.trim, paint.gear].map(c => new Color(c));
  const top = Math.min(head, g.boundingBox!.max.y);
  return coloured(g, (x, y, z) => {
    const h = y / top, away = Math.hypot(x, z);
    if (h > 1.02 || (away > 0.42 && h > 0.3 && h < 0.8)) return gear;
    if (h > 0.8) return trim;
    return h < 0.1 ? gear : h < 0.42 ? legs : main;
  }, 0.85);
}

const STONE = new Color('#a59c8c'), GRIME = new Color('#6d675c'), FLOOR = new Color('#b9ad96');
const paintStone = (g: BufferGeometry) => coloured(g, (x, y, z, up) => {
  const speckle = Math.sin(x * 7.1 + z * 3.7) * Math.sin(y * 9.3 - x * 2.1) * 0.12;
  return new Color().copy(up > 0.8 ? FLOOR : STONE).lerp(GRIME, Math.max(0, Math.min(1, 0.75 - y * 0.35 + speckle)) * (up > 0.8 ? 0.35 : 1));
}, 0.7);

const PANEL = new Color('#a9b0ad'), ROOF = new Color('#6d7678'), DUST = new Color('#5f574c');
const paintHab = (g: BufferGeometry) => coloured(g, (x, y, z, up) => {
  if (up > 0.8 || y > 3.85) return ROOF;
  // Dusty near the ground.
  return new Color().copy(PANEL).lerp(DUST, Math.max(0, 0.55 - y * 0.5));
}, 0.7);
/** Pale stalks and bases, with the upper part in white for the colour of each plant. */
const STALK = new Color('#9c9a78'), TIP = new Color('#ffffff');
const paintPlant = (g: BufferGeometry) => { const top = g.boundingBox!.max.y; return coloured(g, (_x, y) => new Color().copy(STALK).lerp(TIP, Math.max(0, Math.min(1, (y / top - 0.35) * 2.5))), 0.8); };
const paintRock = (g: BufferGeometry) => coloured(g, () => TIP, 0.7);

/** Brown trunks on mossy ground, with the needles in white for the colour of each tree. */
const BARK = new Color('#5f4632'), MOSS = new Color('#566241');
const paintPine = (g: BufferGeometry) => coloured(g, (_x, y) => (y < 0.2 ? MOSS : y < 0.74 ? BARK : TIP), 0.8);

const STEEL = new Color('#7b868a'), RUST = new Color('#8a5a3c');
const paintDeck = (g: BufferGeometry) => coloured(g, (x, y, z, up) => new Color().copy(STEEL).lerp(RUST, Math.max(0, Math.sin(x * 5.3 + z * 4.1) * Math.sin(y * 6.7 + x) * (up > 0.8 ? 0.35 : 0.7))), 0.7);

/** The colour of each landmark, and how high the ground it lies in reaches. The walls are stone like the ruins. */
const LAND: Record<string, { color: string; ground: number; worn?: string }> = {
  'rock-a': { color: '#857b8c', ground: 0 }, 'rock-b': { color: '#857b8c', ground: 0 }, crag: { color: '#8c8072', ground: 0.28 },
  monolith: { color: '#39404e', ground: 0.42 }, robot: { color: '#b0673c', ground: 0.72, worn: '#6f8580' },
  saucer: { color: '#4f8478', ground: 0.4, worn: '#a07a3e' }, tanks: { color: '#c7ad54', ground: 0.12, worn: '#8a5a3c' },
};
const SOIL = new Color('#8b7b66');
const paintLand = (file: string) => (g: BufferGeometry) => {
  const { color, ground, worn } = LAND[file], main = new Color(color), old = new Color(worn ?? color);
  return coloured(g, (x, y, z, up) => {
    if (y < ground) return SOIL;
    const c = new Color().copy(main).lerp(old, Math.max(0, Math.sin(x * 3.1 + y * 2.3) * Math.sin(z * 3.7 - y * 1.9)) * 0.8);
    // Dusty at the foot, and paler where the light and the dust fall.
    return c.lerp(SOIL, Math.max(0, 0.45 - (y - ground) * 0.6)).lerp(LIGHT, up > 0.8 ? 0.16 : 0);
  }, 0.8);
};

/** White for the colour of each container, with a darker frame, bare rods on the doors and dirt near the ground. */
const DIRT = new Color('#8a7a66');
const paintContainer = (g: BufferGeometry) => {
  const shades = g.getAttribute('shade');
  let i = 0;
  // `coloured` goes through the corners in order.
  return coloured(g, (_x, y) => new Color().copy(TIP).lerp(DIRT, y < 0.1 ? 0.6 : 0).multiplyScalar(shades?.getX(i++) ?? 1), 0.55);
};
/** Cold stone with pale mouldings, dark mortar, flagstones and old bronze: the same order as in `scripts/models/city.ts`. */
const MASONRY = ['#a2a5a8', '#b9b2a1', '#3a393c', '#8d8a82', '#a9824f', '#66727b', '#8ff2ff', '#2f6b52', '#6d8796'].map(c => new Color(c)), SOOT = new Color('#37353a'), DAMP = new Color('#5b5f52');
const paintCity = (g: BufferGeometry) => {
  const shades = g.getAttribute('shade');
  let i = 0;
  return coloured(g, (x, y, z, up) => {
    const s = shades?.getX(i++) ?? 0.5, kind = Math.floor(s), c = new Color().copy(MASONRY[kind] ?? MASONRY[0]).multiplyScalar(0.72 + (s - kind) * 0.56);
    if (kind === 6) return c;
    // Damp at the foot, soot in streaks above, and dust on whatever faces up.
    const soot = Math.max(0, Math.sin(x * 1.9 + z * 2.3) * 0.5 + Math.sin(x * 0.7 - z * 0.9 + y) * 0.4);
    return c.lerp(DAMP, Math.max(0, 0.42 - y * 0.5) * (up > 0.8 ? 0.3 : 1)).lerp(SOOT, soot * 0.45).lerp(LIGHT, up > 0.8 && y > 0.3 ? 0.16 : 0);
  }, 0.6);
};
const paintMine = (g: BufferGeometry) => coloured(g, () => TIP, 0.9);

export const MINES = ['mine-1', 'mine-2', 'mine-3'];
/** The container this long and wide, in inches. `scripts/models/container.py` makes them. */
export const containerOf = (long: number, wide: number) => `container-${long}x${wide}`;
export const CONTAINERS = Object.keys(urls).flatMap(k => k.match(/(container-[\d.x]+)\.obj$/)?.[1] ?? []);
export const PLANTS = ['flora-1', 'flora-2', 'flora-3', 'flora-4', 'flora-5'], ROCKS = ['rubble-1', 'rubble-2', 'rubble-3', 'rubble-4'];
export const PAINTED = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0.05 });
/** The same for units that have had their turn this round. */
export const SPENT = PAINTED.clone();
SPENT.color.set('#6d7178');

const raw = new Map<string, BufferGeometry>();
const done = new Map<string, BufferGeometry>();
export function miniGeometry(mini: string, paint: string, pose: number): BufferGeometry | null {
  const { files, head } = MINIS[mini], file = files[pose % files.length], g = raw.get(file);
  if (!g) return null;
  const k = `${file}/${paint}`;
  if (!done.has(k)) done.set(k, paintMini(g, PAINTS[paint], head));
  return done.get(k)!;
}
/** What lies on everything that faces up: snow, moss or soot, and how much. */
export type Coat = [color: string, much: number];
/** The needles of trees with something on them. Without it they get their colour where they stand. */
const NEEDLES = new Color('#4f7d4a');
function covered(g: BufferGeometry, [color, much]: Coat, under?: Color): BufferGeometry {
  const o = g.clone(), c = o.getAttribute('color'), n = o.getAttribute('normal'), on = new Color(color), v = new Color();
  for (let i = 0; i < c.count; i++) {
    const up = Math.max(0, Math.min(1, (n.getY(i) - 0.25) * 2));
    v.fromBufferAttribute(c, i);
    if (under) v.multiply(under);
    v.lerp(on, up * much);
    c.setXYZ(i, v.r, v.g, v.b);
  }
  return o;
}
/** A piece of scenery from `src/models/terrain`. */
export function sceneryGeometry(file: string, coat?: Coat): BufferGeometry | null {
  if (coat) {
    const k = `${file}+${coat.join()}`, plain = sceneryGeometry(file);
    if (plain && !done.has(k)) done.set(k, covered(plain, coat, file === PINES ? NEEDLES : undefined));
    return plain && done.get(k)!;
  }
  const g = raw.get(file);
  if (!g) return null;
  if (!done.has(file)) done.set(file, (CITY.includes(file) ? paintCity : TOWERS.includes(file) || file === 'shell' ? paintHab : Object.hasOwn(LAND, file) ? paintLand(file) : file === PINES ? paintPine : file === DECK ? paintDeck : CONTAINERS.includes(file) ? paintContainer : MINES.includes(file) ? paintMine : PLANTS.includes(file) ? paintPlant : ROCKS.includes(file) ? paintRock : paintStone)(g));
  return done.get(file)!;
}
export const boxOf = (file: string) => raw.get(file)?.boundingBox ?? null;

const CELL = 0.1;
export interface HeightMap { x0: number; z0: number; w: number; d: number; h: Float32Array }
const maps = new Map<string, HeightMap>();
/** The highest surface over a building's outline that a miniature can step on, from its triangles that face up. Anything above is a wall. */
export function heightMap(file: string): HeightMap | null {
  const g = raw.get(file);
  if (!g) return null;
  const old = maps.get(file);
  if (old) return old;
  const b = g.boundingBox!, p = g.getAttribute('position'), ix = g.index!.array;
  const w = Math.ceil((b.max.x - b.min.x) / CELL) + 1, d = Math.ceil((b.max.z - b.min.z) / CELL) + 1;
  const m: HeightMap = { x0: b.min.x, z0: b.min.z, w, d, h: new Float32Array(w * d) };
  for (let i = 0; i < ix.length; i += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [ix[i], ix[i + 1], ix[i + 2]].flatMap(v => [p.getX(v), p.getY(v), p.getZ(v)]);
    if (Math.min(ay, by, cy) > STEP) continue;
    // Twice the area seen from above. Only faces pointing up can be stood on.
    const area = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (area < 1e-6) continue;
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v - o) / CELL)), hi = (v: number, o: number, n: number) => Math.min(n - 1, Math.ceil((v - o) / CELL));
    for (let r = lo(Math.min(az, bz, cz), m.z0); r <= hi(Math.max(az, bz, cz), m.z0, d); r++)
      for (let c = lo(Math.min(ax, bx, cx), m.x0); c <= hi(Math.max(ax, bx, cx), m.x0, w); c++) {
        const x = m.x0 + c * CELL, z = m.z0 + r * CELL;
        const u = ((bz - z) * (cx - x) - (bx - x) * (cz - z)) / area, v = ((cz - z) * (ax - x) - (cx - x) * (az - z)) / area, t = 1 - u - v;
        if (u < -0.01 || v < -0.01 || t < -0.01) continue;
        const y = u * ay + v * by + t * cy;
        if (y <= STEP && y > m.h[r * w + c]) m.h[r * w + c] = y;
      }
  }
  maps.set(file, m);
  return m;
}

/** The text of a model. The published ones are gzipped, see `vite.config.ts`, unless the server or the browser has unpacked them already. */
export async function unpack(r: Response): Promise<string> {
  const b = await r.arrayBuffer(), [x, y] = new Uint8Array(b);
  if (x !== 0x1f || y !== 0x8b) return new TextDecoder().decode(b);
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

async function load(file: string) {
  const url = urlOf(file);
  if (!url) return;
  try {
    const r = await fetch(url);
    if (r.ok) { raw.set(file, parseObj(await unpack(r))); return; }
  } catch (e) { console.warn(`Could not load ${file}`, e); }
  // The next match may have better luck.
  loading.delete(file);
}
const loading = new Map<string, Promise<void>>();
/** Fetches these models, each only once however many matches need it. Never rejects: a file that fails is left out. */
export async function loadModels(files: string[]): Promise<void> {
  await Promise.all(files.map(f => {
    if (!loading.has(f)) loading.set(f, load(f));
    return loading.get(f);
  }));
}
