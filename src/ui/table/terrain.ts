import {
  BoxGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DodecahedronGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LatheGeometry, Mesh,
  Matrix4, MeshStandardMaterial, Object3D, Plane, Quaternion, RepeatWrapping, RingGeometry, SRGBColorSpace, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry, type Material,
} from 'three';
import type { Pt, Terrain } from '../../engine/types';
import { CITY, DECK, LANDMARKS, PINES, RUINS, SHRUBS, TOMB, TOWERS, heightOf, isContainer, isLoft } from '../../engine/terrain';
import { SITES } from '../../engine/sites';
import { LEVEL, MAX_CLIMB, WALL, WINDING, doorsOf, enterable, floorsOf, isHouse, ladderOf, openingsOf, panes, stairsOf } from '../../engine/buildings';
import { levelAt, ptInside } from '../../engine/geometry';
import { num } from '../dom';
import type { Look } from '../looks';
import type { Prop, Solid } from './throw';
import { layersOf, restOn, type Rest, type Stander } from './lay';
import { tops } from './tops';
import { MINES, PAINTED, PLANTS, ROCKS, boxOf, containerOf, heightMap, sceneryGeometry } from './assets';

/** Thickness of the clear plastic that mines stand on, and of the base of a wood. */
const PLATE = 0.12, MOSS = 0.03;
/** Height of the floor in a building, of its doors, and of what is left of its walls when somebody is inside. */
export const FLOOR = 0.12;
const DOOR = 1.5, CUT = 1.3;
/** What lies below the cut, and what lies above it. */
const cuts = (height: number) => { const y = CUT + height; return { low: [new Plane(new Vector3(0, -1, 0), y)], high: [new Plane(new Vector3(0, 1, 0), -y)] }; };
/** Height of a container, the same as the rules use. */
const CARGO = 2;
const has = (list: string[] | object, k: unknown): k is string => typeof k === 'string' && (Array.isArray(list) ? list.includes(k) : Object.hasOwn(list, k));

/** The same numbers for the same piece every time, so both players see the same scenery. */
function dice(t: Terrain) {
  let a = Math.round(t.x * 977 + t.y * 7919) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const mat = (color: string, extra: object = {}) => new MeshStandardMaterial({ color, roughness: 0.9, ...extra });

function bricks(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5d564a'; g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) for (let i = -1; i < 4; i++) {
    const v = 135 + ((r * 37 + ((i + 4) % 4) * 53) % 40);
    g.fillStyle = `rgb(${v},${v - 9},${v - 24})`;
    g.fillRect(i * 64 + (r % 2) * 32 + 3, r * 64 + 3, 58, 58);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
/** Walls textured at a constant scale, whatever their size. */
function wallBox(w: number, h: number, d: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d), uv = g.getAttribute('uv');
  // Faces come in the order +x, -x, +y, -y, +z, -z with 4 corners each.
  const size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < 24; i++) uv.setXY(i, uv.getX(i) * size[i >> 2][0] / 2, uv.getY(i) * size[i >> 2][1] / 2);
  return g;
}

interface Item { at: [number, number, number]; size: [number, number, number]; turn?: [number, number, number]; color?: Color }
function many(geo: BufferGeometry, m: Material, items: Item[]): InstancedMesh {
  const o = new InstancedMesh(geo, m, items.length), k = new Object3D();
  items.forEach((it, i) => {
    k.position.set(...it.at); k.scale.set(...it.size); k.rotation.set(...(it.turn ?? [0, 0, 0]));
    k.updateMatrix();
    o.setMatrixAt(i, k.matrix);
    if (it.color) o.setColorAt(i, it.color);
  });
  return o;
}

/** One plant of a wood: where it grows on the board, everything it is made of, and how far it is lifted off, from 0 to 1. */
interface Plant { x: number; z: number; parts: { mesh: InstancedMesh; i: number; rest: Matrix4 }[]; away: number; goal: number; girth: number[]; soft: number }
/** How much of a leafy plant gives way to a miniature. Branches may brush against it, but mushrooms are solid. */
const SOFT = 0.6;
/** How much room a plant takes up in each layer of height, see `layersOf`. */
function girthOf(p: Plant): number[] {
  const at = new Vector3(), q = new Quaternion(), size = new Vector3(), out: number[] = [];
  for (const { mesh, rest } of p.parts) {
    rest.decompose(at, q, size);
    const off = Math.hypot(at.x + num(mesh.parent?.position.x) - p.x, at.z + num(mesh.parent?.position.z) - p.z);
    layersOf(mesh.geometry, size.x, size.y, at.y).forEach((r, k) => { if (r) out[k] = Math.max(out[k] ?? 0, off + r); });
  }
  return out;
}
/** Would a miniature touch this plant? Each layer of height counts by itself, so an arm can be above a bush and a crown above a head. */
const touches = (m: Stander, p: Plant) => { const d = Math.hypot(m.x - p.x, m.y - p.z); return m.layers.some((r, k) => p.girth[k] && r + p.girth[k] * p.soft > d); };

/** What is printed on the disk of a wood wherever one of its plants stands, about an inch high. */
const symbols = {
  tree: (s: Shape) => s.moveTo(-0.08, -0.5).lineTo(0.08, -0.5).lineTo(0.08, -0.3).lineTo(0.38, -0.3).lineTo(0.16, 0.02).lineTo(0.28, 0.02).lineTo(0, 0.5).lineTo(-0.28, 0.02).lineTo(-0.16, 0.02).lineTo(-0.38, -0.3).lineTo(-0.08, -0.3),
  mushroom: (s: Shape) => s.moveTo(-0.13, -0.45).lineTo(0.13, -0.45).lineTo(0.09, 0).lineTo(0.42, 0).quadraticCurveTo(0.36, 0.45, 0, 0.45).quadraticCurveTo(-0.36, 0.45, -0.42, 0).lineTo(-0.09, 0),
  shrub: (s: Shape) => s.moveTo(-0.3, -0.35).lineTo(0.3, -0.35).quadraticCurveTo(0.55, -0.1, 0.3, 0.05).quadraticCurveTo(0.3, 0.38, 0, 0.36).quadraticCurveTo(-0.3, 0.38, -0.3, 0.05).quadraticCurveTo(-0.55, -0.1, -0.3, -0.35),
};
const print = (draw: (s: Shape) => unknown) => { const s = new Shape(); draw(s); return new ShapeGeometry(s, 6).rotateX(-Math.PI / 2); };

/** A prop that can be drawn somewhere else for a while. Without a place it goes back to where it belongs. */
export interface Movable extends Prop { /** It isn't on the board right now. */ gone?(): boolean; show(p: Vector3 | null, q: Quaternion): void }
/** Dice are heavy next to hollow scenery, so even a building can be shoved, but only a small piece goes flying. */
const weight = (volume: number) => Math.max(0.8, Math.min(9, 0.7 + volume * 0.025));

const shade = (hex: string, by: number) => new Color(hex).offsetHSL(0, 0, by);
const shadeOf = (c: Color, by: number) => c.clone().offsetHSL(0, 0, by);

/** Everything standing on the board. Pieces come from the game state, which another player may have sent. */
export class Scenery {
  readonly group = new Group();
  private mats = {
    brick: new MeshStandardMaterial({ map: bricks(), roughness: 0.95 }), plank: mat('#ffffff'), metal: mat('#ffffff', { roughness: 0.6, metalness: 0.25 }),
    stone: mat('#ffffff', { flatShading: true }), stem: mat('#d8cfae'), cap: mat('#ffffff', { roughness: 0.65 }),
    glow: mat('#ffffff', { emissive: '#3fd08a', emissiveIntensity: 0.7 }), core: mat('#8ff2ff', { emissive: '#3fd8ff', emissiveIntensity: 1.1 }), masonry: PAINTED.clone(), boulder: PAINTED.clone(), leaf: mat('#ffffff', { flatShading: true }), moss: mat('#4f6040'), soil: mat('#7d6e5a'), needles: mat('#6b5c40'), ink: mat('#ffffff', { transparent: true, opacity: 0.5, depthWrite: false }), button: mat('#c5301c', { roughness: 0.45 }),
    // Clear orange plastic. The bevel catches the light, as cut acrylic does.
    acrylic: new MeshStandardMaterial({ color: '#ff6a1f', emissive: '#ff5a10', emissiveIntensity: 0.12, roughness: 0.12, transparent: true, opacity: 0.36, depthWrite: false }),
    bevel: new MeshStandardMaterial({ color: '#ff8a3c', emissive: '#ff6a1c', emissiveIntensity: 0.45, roughness: 0.15, transparent: true, opacity: 0.72, depthWrite: false }),
  };
  private geos = {
    box: new BoxGeometry(1, 1, 1), bush: new IcosahedronGeometry(0.5, 1), rock: new DodecahedronGeometry(0.5), disc: new CircleGeometry(1, 40).rotateX(-Math.PI / 2),
    stem: new CylinderGeometry(0.3, 0.5, 1, 9).translate(0, 0.5, 0), mine: new CylinderGeometry(0.5, 0.6, 1, 14).translate(0, 0.5, 0),
    bevel: new LatheGeometry([[0.955, 1], [1, 0.62], [1, 0]].map(([x, y]) => new Vector2(x, y)).reverse(), 56),
    tree: print(symbols.tree), mushroom: print(symbols.mushroom), shrub: print(symbols.shrub), border: new RingGeometry(0.95, 0.985, 56).rotateX(-Math.PI / 2),
    cap: new LatheGeometry([[0, 0.42], [0.35, 0.36], [0.72, 0.2], [0.98, -0.05], [1, -0.16], [0.7, -0.1], [0.2, -0.02], [0, 0]].map(([x, y]) => new Vector2(x, y)).reverse(), 16),
  };

  private things: Movable[] | null = null;
  /** The plants of each wood, by its place in `pieces`. */
  private flora = new Map<number, Plant[]>();
  /** The stones and mines of each piece, to stand on. */
  private loose = new Map<Terrain, (Item & { file: string; reach: number })[]>();
  /** The buildings that are open, and the ghost of the part that was lifted off. */
  private lids = new Map<number, { lid: Group; height: number }>();
  private sliced = new Map<Material, Map<number, { low: Material; high: Material }>>();

  constructor(private pieces: Terrain[], private look: Look = { stone: '#ffffff' }) {
    this.mats.masonry.color.set(look.stone);
    this.mats.brick.color.set(look.stone);
    this.mats.boulder.color.set(look.rock ?? '#ffffff');
    for (const m of [this.mats.needles, this.mats.moss, this.mats.soil]) { this.topped(m.color); if (look.rock) m.color.multiply(new Color(look.rock)); }
    this.build();
  }
  /** A colour of stone as it is on this map, and the same with what lies on top of it. */
  private stone = (hex: string) => new Color(hex).multiply(new Color(this.look.stone));
  private topped = (c: Color) => (this.look.coat ? c.lerp(new Color(this.look.coat[0]), this.look.coat[1]) : c);

  /** Called again once the models have arrived. */
  build() {
    this.clear();
    this.lids.clear();
    this.loose.clear();
    this.flora.clear();
    this.things = null;
    for (const t of this.pieces) {
      const g = new Group();
      g.position.set(num(t.x), 0, num(t.y));
      if (isContainer(t)) this.cargo(g, t);
      else if (t.kind === 'high') this.high(g, t);
      else if (t.kind === 'woods') this.woods(g, t);
      else if (t.kind === 'ruin') this.ruin(g, t);
      else if (t.kind === 'rubble') this.rubble(g, t, 1);
      else if (t.kind === 'mines') this.mines(g, t);
      else if (t.kind === 'block') this.land(g, t);
      g.traverse(o => { if (o instanceof Mesh && !o.userData.flat) { o.castShadow = o.receiveShadow = true; } });
      this.group.add(g);
      if (t.kind === 'woods') this.printed(g, t);
    }
  }
  /** Finds the plants of a wood and prints a symbol on its disk below each. So everyone sees what grows there while some of it is lifted off. */
  private printed(g: Group, t: Terrain) {
    const sets = g.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh), plants = new Map<string, Plant>(), at = new Vector3();
    sets.forEach((mesh, s) => {
      const owners = mesh.userData.plants as number[] | undefined;
      for (let i = 0; i < mesh.count; i++) {
        const key = owners ? `${owners[i]}` : `${s}/${i}`, rest = new Matrix4();
        mesh.getMatrixAt(i, rest);
        at.setFromMatrixPosition(rest);
        let p = plants.get(key);
        // The first part of a plant is the one in its middle.
        if (!p) plants.set(key, p = { x: num(t.x) + at.x, z: num(t.y) + at.z, parts: [], away: 0, goal: 0, girth: [], soft: t.art === PINES || t.art === SHRUBS ? SOFT : 1 });
        p.parts.push({ mesh, i, rest });
      }
    });
    for (const p of plants.values()) p.girth = girthOf(p);
    this.flora.set(this.pieces.indexOf(t), [...plants.values()]);
    const print = many(this.geos[t.art === PINES ? 'tree' : t.art === SHRUBS ? 'shrub' : 'mushroom'], this.mats.ink, [...plants.values()].map((p): Item => {
      const s = Math.max(0.34, Math.min(0.75, Math.max(0, ...p.girth.slice(0, 6).map(Number).filter(Boolean)) * 1.1));
      return { at: [p.x - num(t.x), MOSS + 0.008, p.z - num(t.y)], size: [s, 1, s] };
    })), edge = new Mesh(this.geos.border, this.mats.ink);
    edge.scale.set(num(t.hw), 1, num(t.hw));
    edge.position.y = MOSS + 0.008;
    for (const o of [print, edge]) { o.userData.flat = true; o.receiveShadow = true; g.add(o); }
  }
  /** Lifts off just those plants that these miniatures would touch, and puts the others back. `now` does it at once. */
  part(standers: Stander[], now: boolean) {
    for (const [i, plants] of this.flora) {
      const t = this.pieces[i], near = standers.filter(m => Math.hypot(m.x - t.x, m.y - t.y) < num(t.hw) + 3);
      for (const p of plants) {
        p.goal = near.some(m => touches(m, p)) ? 1 : 0;
        if (now && p.away !== p.goal) { p.away = p.goal; this.put(p); }
      }
    }
  }
  /** One moment of plants being lifted off or put back. Returns false once they are all in place. */
  grow(dt: number): boolean {
    let moving = false;
    for (const plants of this.flora.values()) for (const p of plants) if (p.away !== p.goal) {
      p.away = p.goal ? Math.min(1, p.away + dt * 4) : Math.max(0, p.away - dt * 4);
      this.put(p);
      moving = true;
    }
    return moving;
  }
  /** Draws a plant as far up as it is lifted. It gets smaller on the way, and is gone at the top. */
  private put(p: Plant) {
    const e = p.away * p.away * (3 - 2 * p.away), k = Math.max(1e-4, 1 - e), m = new Matrix4();
    for (const { mesh, i, rest } of p.parts) {
      const x = p.x - num(mesh.parent?.position.x), z = p.z - num(mesh.parent?.position.z);
      mesh.setMatrixAt(i, p.away ? m.makeTranslation(x, e * 1.5, z).scale(new Vector3(k, k, k)).multiply(new Matrix4().makeTranslation(-x, 0, -z)).multiply(rest) : rest);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private slice(m: Material, height: number) {
    const all = this.sliced.get(m) ?? new Map<number, { low: Material; high: Material }>();
    this.sliced.set(m, all);
    let s = all.get(height);
    if (!s) {
      const low = m.clone(), high = m.clone(), cut = cuts(height);
      Object.assign(low, { clippingPlanes: cut.low, clipShadows: true, side: DoubleSide });
      Object.assign(high, { clippingPlanes: cut.high, transparent: true, opacity: 0.13, depthWrite: false });
      all.set(height, s = { low, high });
    }
    return s;
  }
  /** Lifts everything above one floor off these buildings, so that whoever is there can be seen. All others are whole. */
  open(floors: Map<number, number>) {
    const list = new Map<number, number>();
    for (const [i, floor] of floors) {
      const t = this.pieces[i];
      if (!enterable(t)) continue;
      const height = heightOf(t, floor);
      list.set(i, height);
      // The walls around the floors of a ruined building are in the way as well.
      const walls = isLoft(t) ? this.pieces.findIndex(o => o.kind === 'ruin' && has(SITES, o.art) && ptInside(t, o)) : -1;
      if (walls >= 0) list.set(walls, Math.min(height, list.get(walls) ?? Infinity));
    }
    for (const [i, { lid, height }] of this.lids) if (list.get(i) !== height) {
      lid.removeFromParent();
      lid.traverse(o => { if (o instanceof InstancedMesh) o.dispose(); });
      this.lids.delete(i);
      this.group.children[i]?.traverse(o => { if (o instanceof Mesh && o.userData.whole) { o.material = o.userData.whole; delete o.userData.whole; } });
    }
    for (const [i, height] of list) {
      const g = this.group.children[i];
      if (!g || this.lids.has(i)) continue;
      const lid = new Group().add(...g.children.map(c => c.clone()));
      lid.traverse(o => { if (o instanceof Mesh) { o.material = this.slice(o.material as Material, height).high; o.castShadow = o.receiveShadow = false; } });
      g.traverse(o => { if (o instanceof Mesh) { o.userData.whole = o.material; o.material = this.slice(o.material as Material, height).low; } });
      g.add(lid);
      this.lids.set(i, { lid, height });
    }
  }

  private building(g: Group, t: Terrain, file: string, whole: boolean): boolean {
    const geo = sceneryGeometry(file, this.look.coat), b = boxOf(file), stone = has(RUINS, file) || file === 'wall' || (CITY.includes(file) && file !== 'reactor');
    if (!geo || !b) return false;
    const m = new Mesh(geo, stone ? this.mats.masonry : /^(rock-|crag)/.test(file) ? this.mats.boulder : PAINTED), spin = new Group();
    // Ruins turn around the middle of their outline; towers around the middle of their walls, which is the origin.
    if (whole) m.position.set(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2);
    const mirror = new Group();
    mirror.scale.x = t.flip ? -1 : 1;
    mirror.add(m);
    spin.rotation.y = num(t.turn) * Math.PI / 2;
    spin.add(mirror);
    g.add(spin);
    return true;
  }

  private planks(g: Group, w: number, d: number, top: number, r: () => number) {
    const along = w >= d, n = Math.max(3, Math.round((along ? d : w) / 0.62)), step = (along ? d : w) / n;
    g.add(many(this.geos.box, this.mats.plank, Array.from({ length: n }, (_, i): Item => {
      const o = (i + 0.5) * step - (along ? d : w) / 2;
      return {
        at: along ? [0, top - 0.09, o] : [o, top - 0.09, 0],
        size: along ? [w + (r() - 0.5) * 0.12, 0.18, step - 0.05] : [step - 0.05, 0.18, d + (r() - 0.5) * 0.12],
        color: shade('#9a7449', (r() - 0.5) * 0.12),
      };
    })));
  }
  private ladder(g: Group, x: number, h: number, color = '#6b4d30') {
    const wood: Item[] = [-0.35, 0.35].map(z => ({ at: [x, h / 2 + 0.15, z], size: [0.12, h + 0.3, 0.1] }));
    for (let y = 0.4; y < h; y += 0.42) wood.push({ at: [x, y, 0], size: [0.08, 0.08, 0.7] });
    g.add(many(this.geos.box, this.mats.plank, wood.map(w => ({ ...w, color: new Color(color) }))));
  }

  /** One step of a terraced house. The steps touch, so whatever faces a neighbour is hidden inside it. */
  private house(g: Group, t: Terrain) {
    const hw = num(t.hw), hh = num(t.hh), h = num(t.h), r = dice(t), box = this.geos.box;
    const homes = this.look.houses ?? ['#8d9088', '#a9785c', '#b9a58c'];
    const wall = shade(homes[h > 4 ? 2 : h > 2 ? 1 : 0], (r() - 0.5) * 0.04), trim = new Color('#4b4a4c');
    // Hollow, with floors to stand on.
    const items: Item[] = [...Array.from({ length: floorsOf(t) }, (_, f): Item => ({ at: [0, f * LEVEL + FLOOR / 2, 0], size: [2 * hw - WALL, FLOOR, 2 * hh - WALL], color: shade('#7a5c40', f * 0.05) })), { at: [0, h - 0.16, 0], size: [2 * hw - 0.02, 0.12, 2 * hh - 0.02], color: trim }, { at: [0, h - 0.1, 0], size: [2 * hw + 0.12, 0.14, 2 * hh + 0.12], color: trim }];
    // Roof tiles, up to exactly the height the rules use.
    const nx = Math.round(2 * hw / 0.9), nz = Math.round(2 * hh / 0.9);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) items.push({
      at: [((i + 0.5) / nx * 2 - 1) * hw, h - 0.03, ((j + 0.5) / nz * 2 - 1) * hh], size: [2 * hw / nx - 0.05, 0.06, 2 * hh / nz - 0.05], color: this.topped(shadeOf(new Color('#a7a196'), (r() - 0.5) * 0.08)),
    });
    const doors = doorsOf(t, this.pieces), me = this.pieces.indexOf(t), next = this.pieces.flatMap(o => (o !== t && isHouse(o) && Math.abs(o.x - t.x) < num(o.hw) + hw + 0.2 && Math.abs(o.y - t.y) < num(o.hh) + hh + 0.2 ? openingsOf(o, this.pieces).filter(w => w.to === me) : []));
    this.winding(items, t);
    let street = false;
    // The four walls: direction outwards, half their length and how far out they are.
    for (const [dx, dz, half, out] of [[1, 0, hh, hw], [-1, 0, hh, hw], [0, 1, hw, hh], [0, -1, hw, hh]]) {
      const put = (along: number, y: number, long: number, tall: number, thick: number, color: Color) =>
        items.push({ at: dx ? [dx * out, y, along] : [along, y, dz * out], size: dx ? [thick, tall, long] : [long, tall, thick], color });
      const door = doors.some(d => d.nx === dx && d.ny === dz), tall = h - 0.1;
      const slab = (from: number, to: number, y0: number, y1: number) => { if (to - from > 0.01 && y1 - y0 > 0.01) items.push({ at: dx ? [dx * (out - WALL / 2), (y0 + y1) / 2, (from + to) / 2] : [(from + to) / 2, (y0 + y1) / 2, dz * (out - WALL / 2)], size: dx ? [WALL, y1 - y0, to - from] : [to - from, y1 - y0, WALL], color: wall }); };
      for (let f = 0; f < floorsOf(t); f++) {
        const y = f * LEVEL, end = f === floorsOf(t) - 1 ? tall : y + LEVEL;
        const holes = panes(half, f, door).map(x => ({ x, w: 0.33, lo: y + 0.55, hi: y + 1.5 }));
        // Windows that lead here from the house next door.
        for (const w of next) if (w.floor === f && w.nx === -dx && w.ny === -dz) { const x = dx ? w.y - t.y : w.x - t.x; if (Math.abs(x) < half - 0.4 && holes.every(k => Math.abs(k.x - x) > 0.7)) holes.push({ x, w: 0.33, lo: y + 0.55, hi: y + 1.5 }); }
        if (door && !f) holes.push({ x: 0, w: 0.6, lo: 0, hi: DOOR });
        holes.sort((a, b) => a.x - b.x);
        let at = -half;
        for (const k of holes) {
          slab(at, k.x - k.w, y, end); slab(k.x - k.w, k.x + k.w, y, k.lo); slab(k.x - k.w, k.x + k.w, k.hi, end);
          at = k.x + k.w;
          // The frame reaches into the hole a little. In the same plane as the edge of the wall it would flicker.
          const lip = 0.015;
          for (const s of [-1, 1]) put(k.x + s * (k.w + 0.05 - lip / 2), (k.lo + k.hi) / 2, 0.1 + lip, k.hi - k.lo, 0.1, trim);
          put(k.x, k.hi + 0.05 - lip / 2, 2 * k.w + 0.2, 0.1 + lip, 0.12, trim);
          put(k.x, k.lo ? k.lo - 0.05 + lip / 2 : (FLOOR + lip) / 2, 2 * k.w + 0.26, (k.lo ? 0.1 : FLOOR) + lip, 0.24, shade('#a7a196', 0.05));
        }
        slab(at, half, y, end);
        if (f) put(0, y, 2 * half + 0.1, 0.12, 0.1, trim); // Around the corner, to meet the next one.
      }
      // A ladder up from the next storey down, or from the street to the lowest one.
      const beside = this.pieces.find(o => o !== t && o.kind === 'high' && Math.abs((dx ? o.x - t.x : o.y - t.y) - (dx || dz) * (out + num(dx ? o.hw : o.hh))) < 0.1
        && Math.abs(dx ? o.y - t.y : o.x - t.x) < half + num(dx ? o.hh : o.hw) - 1);
      const foot = beside ? num(beside.h) : 0;
      if (foot >= h || (!beside && (h > 2 && street))) continue;
      if (!beside && h > 2) street = true;
      const side = new Group();
      // Between two windows, and in the part of the wall that the neighbour touches.
      const lo = beside ? Math.max(-half, num(dx ? beside.y - t.y : beside.x - t.x) - num(dx ? beside.hh : beside.hw)) : -half;
      const hi = beside ? Math.min(half, num(dx ? beside.y - t.y : beside.x - t.x) + num(dx ? beside.hh : beside.hw)) : half, mid = door ? half - 0.45 : (lo + hi) / 2;
      side.position.set(dx ? dx * (out + 0.16) : mid, foot, dx ? mid : dz * (out + 0.16));
      side.rotation.y = dx ? 0 : Math.PI / 2;
      this.ladder(side, 0, h - foot);
      g.add(side);
    }
    g.add(many(box, this.mats.metal, items));
  }

  /** Winding stairs from floor to floor, and a ladder with a hatch from the last one to the roof. */
  private winding(items: Item[], t: Terrain) {
    const top = floorsOf(t) - 1, wood = new Color('#8a6a48'), dark = new Color('#4b4a4c');
    for (const s of stairsOf(t)) {
      const x = s.x - num(t.x), z = s.y - num(t.y), n = 9;
      items.push({ at: [x, (top * LEVEL + 0.9) / 2, z], size: [0.12, top * LEVEL + 0.9, 0.12], color: dark });
      for (let k = 1; k <= top * n; k++) { const a = (k / n) * 1.6 * Math.PI, d = WINDING / 2; items.push({ at: [x + Math.cos(a) * d, (k / n) * LEVEL + FLOOR - 0.05, z + Math.sin(a) * d], size: [WINDING * 0.95, 0.07, WINDING * 0.95], color: wood }); }
      const low = top * LEVEL + FLOOR, high = num(t.h);
      for (const i of [-1, 1]) items.push({ at: [x + i * 0.25, (low + high) / 2, z], size: [0.07, high - low, 0.07], color: wood });
      for (let y = low + 0.3; y < high; y += 0.35) items.push({ at: [x, y, z], size: [0.5, 0.06, 0.06], color: wood });
      items.push({ at: [x, high + 0.02, z], size: [0.8, 0.06, 0.8], color: dark });
    }
  }

  /** A steel platform: as many pieces as fit best, slightly stretched. Its inside is closed, because the rules let nobody walk or see through. */
  private steel(g: Group, w: number, d: number, h: number, r: () => number): boolean {
    const b = boxOf(DECK);
    if (!b) return false;
    const [long, wide] = [b.max.x - b.min.x, b.max.z - b.min.z];
    const fit = (a: number, c: number) => { const nx = Math.max(1, Math.min(9, Math.round(a / long))), nz = Math.max(1, Math.min(9, Math.round(c / wide))), sx = a / nx / long, sz = c / nz / wide; return { nx, nz, sx, sz, off: Math.abs(Math.log(sx)) + Math.abs(Math.log(sz)) }; };
    const straight = fit(w, d), turned = fit(d, w), side = turned.off < straight.off, { nx, nz, sx, sz } = side ? turned : straight, spin = new Group();
    spin.rotation.y = side ? Math.PI / 2 : 0;
    const items = Array.from({ length: nx * nz }, (_, i) => ({
      kind: 0, at: [((i % nx) + 0.5 - nx / 2) * long * sx, 0, (Math.floor(i / nx) + 0.5 - nz / 2) * wide * sz], size: [sx, h / b.max.y, sz], color: shade('#ffffff', -r() * 0.12),
    }) satisfies Item & { kind: number });
    if (!this.scatter(spin, [DECK], items)) return false;
    const dark = new Color('#4b5357'), core: Item[] = [{ at: [0, h / 2 - 0.12, 0], size: [w - 0.7, h - 0.24, d - 0.7], color: dark }];
    for (const [len, out, x] of [[w - 0.7, d / 2 - 0.35, true], [d - 0.7, w / 2 - 0.35, false]] as const) for (const s of [-1, 1])
      for (let i = 0, n = Math.max(1, Math.min(40, Math.round(len / 0.4))); i < n; i++) { const o = ((i + 0.5) / n - 0.5) * len; core.push({ at: x ? [o, h / 2 - 0.12, s * out] : [s * out, h / 2 - 0.12, o], size: x ? [0.16, h - 0.3, 0.08] : [0.08, h - 0.3, 0.16], color: shade('#4b5357', 0.07) }); }
    g.add(spin, many(this.geos.box, this.mats.metal, core));
    if (h <= MAX_CLIMB) this.ladder(g, -w / 2 - 0.06, h, '#8b969a');
    return true;
  }

  /** Something solid. The patch of earth around a round one shows where the rules say it ends. */
  private land(g: Group, t: Terrain) {
    if (t.round) this.pad(g, this.mats.soil, num(t.hw));
    if (has(LANDMARKS, t.art) && this.building(g, t, t.art, true)) { if (t.art === 'reactor') this.hum(g); return; }
    if (t.art === TOMB) return this.tomb(g, t);
    const h = num(t.h) || 2, m = new Mesh(wallBox(num(t.hw) * (t.round ? 1.4 : 2), h, num(t.hh) * (t.round ? 1.4 : 2)), this.mats.brick);
    m.position.y = h / 2;
    g.add(m);
  }

  /** The light of a reactor, between its ribs. */
  private hum(g: Group) { g.add(many(this.geos.stem, this.mats.core, [{ at: [0, 0.56, 0], size: [1.3, 1.5, 1.3] }, { at: [0, 2.72, 0], size: [0.55, 0.2, 0.55] }])); }
  /** A floor of a ruined building, with a ladder on an open side. */
  private loft(g: Group, t: Terrain): boolean {
    if (!t.art || !this.building(g, t, t.art, true)) return false;
    const side = new Group(), l = ladderOf(t);
    side.position.set(l.x - num(t.x), 0, l.y - num(t.y));
    side.rotation.y = Math.atan2(-l.ny, l.nx);
    this.ladder(side, 0.08, num(t.h), '#4d5052');
    g.add(side);
    return true;
  }

  /** A wall of the tomb: dark slabs between ribs, with green light in the joints and a thick pillar at each end. */
  private tomb(g: Group, t: Terrain) {
    const w = 2 * num(t.hw), d = 2 * num(t.hh), flat = w >= d, long = flat ? w : d, T = flat ? d : w, H = 2.5, r = dice(t), items: Item[] = [], lights: Item[] = [];
    const put = (to: Item[], along: number, y: number, l: number, h: number, thick: number, color: string) => to.push({ at: flat ? [along, y, 0] : [0, y, along], size: flat ? [l, h, thick] : [thick, h, l], color: new Color(color) });
    put(items, 0, H / 2, long - 0.06, H - 0.2, T * 0.62, '#3c4745');
    put(items, 0, 0.16, long - 0.04, 0.32, T * 0.98, '#56625f'); put(items, 0, H - 0.1, long - 0.04, 0.2, T * 0.94, '#62706c');
    put(lights, 0, H - 0.34, long - 0.5, 0.06, T * 0.7, '#6cf0aa');
    const n = Math.max(1, Math.round(long / 1.5));
    for (let i = 0; i <= n; i++) {
      const end = i === 0 || i === n, l = end ? 0.44 : 0.22, at = Math.max(-long / 2 + l / 2, Math.min(long / 2 - l / 2, (i / n - 0.5) * long));
      put(items, at, (end ? H + 0.12 : H) / 2, l, end ? H + 0.12 : H - 0.02, end ? T : T * 0.96, end ? '#6d7a76' : '#4f5b58');
      if (end) put(lights, at, 1.25, 0.08, 1.2, T * 1.02, '#6cf0aa');
      else if (r() < 0.5) put(lights, at + long / n / 2, 1.1, 0.3, 0.3, T * 0.66, '#3fae7c');
    }
    g.add(many(this.geos.box, this.mats.stone, items), many(this.geos.box, this.mats.glow, lights));
  }

  private high(g: Group, t: Terrain) {
    const w = 2 * num(t.hw), d = 2 * num(t.hh), h = num(t.h), r = dice(t);
    if (has(TOWERS, t.art) && this.building(g, t, t.art, false)) {
      const side = new Group(), grey = new Color('#59615f');
      side.rotation.y = num(t.turn) * Math.PI / 2;
      side.scale.x = t.flip ? -1 : 1;
      // The roof has a stairwell and lacks a corner. A hatch and a landing on a post close them, because the rules count the whole rectangle.
      side.add(many(this.geos.box, this.mats.metal, [
        { at: [-1.62, h - 0.04, -1.04], size: [0.95, 0.1, 1.8], color: shade('#59615f', 0.08) },
        { at: [1.3, h - 0.08, -2.26], size: [1.9, 0.14, 2.04], color: grey },
        { at: [2.12, h / 2 - 0.05, -3.15], size: [0.16, h - 0.1, 0.16], color: grey },
      ]));
      // The ladder goes on the wall opposite the door.
      this.ladder(side, -((num(t.turn) % 2 ? d : w) / 2 + 0.2), h);
      g.add(side);
    } else if (isLoft(t) && this.loft(g, t)) { /* A model. */ }
    else if (isHouse(t)) this.house(g, t);
    else if (t.art !== DECK || !this.steel(g, w, d, h, r)) {
      const base = new Mesh(wallBox(w - 0.2, h - 0.1, d - 0.2), this.mats.brick);
      base.position.y = (h - 0.1) / 2;
      g.add(base);
      if (h <= MAX_CLIMB) this.ladder(g, -w / 2 - 0.02, h);
      this.planks(g, w, d, h, r);
    }
  }

  private ruin(g: Group, t: Terrain) {
    if (has(RUINS, t.art) && this.building(g, t, t.art, true)) return;
    // Stand-in: two broken walls at opposite corners.
    const w = num(t.hw), d = num(t.hh), walls: [number, number, number, number, number][] = [
      [-w * 0.3, -d + 0.15, w * 1.4, 0.3, 2.2], [-w + 0.15, -d * 0.35, 0.3, d * 1.3, 1.5], [w * 0.35, d - 0.15, w * 1.3, 0.3, 1.2], [w - 0.15, d * 0.4, 0.3, d * 1.2, 1.8]];
    for (const [x, z, a, b, h] of walls) {
      const m = new Mesh(wallBox(a, h, b), this.mats.brick);
      m.position.set(x, h / 2, z);
      g.add(m);
    }
  }

  private cargo(g: Group, t: Terrain) {
    const w = 2 * num(t.hw), d = 2 * num(t.hh), r = dice(t), color = ['#7d4a34', '#3f6468', '#8a7340', '#5a6470'][Math.floor(r() * 4)];
    const along = w >= d, len = along ? w : d, wide = along ? d : w, spin = new Group();
    // The doors are at one end, either way round.
    spin.rotation.y = (along ? 0 : Math.PI / 2) + (r() < 0.5 ? Math.PI : 0);
    if (this.scatter(spin, [containerOf(len, wide)], [{ kind: 0, at: [0, 0, 0], size: [1, 1, 1], color: shade(color, 0.12) }])) { g.add(spin); return; }
    // Stand-in: a box with ribs.
    const box: Item[] = [{ at: [0, CARGO / 2, 0], size: [len - 0.16, CARGO - 0.16, wide - 0.16], color: new Color(color) }];
    const dark = shade(color, -0.1);
    for (const x of [-1, 1]) for (const z of [-1, 1]) box.push({ at: [x * (len / 2 - 0.1), CARGO / 2, z * (wide / 2 - 0.1)], size: [0.2, CARGO, 0.2], color: dark });
    for (const y of [0.1, CARGO - 0.1]) for (const z of [-1, 1]) box.push({ at: [0, y, z * (wide / 2 - 0.08)], size: [len, 0.18, 0.16], color: dark });
    for (const y of [0.1, CARGO - 0.1]) for (const x of [-1, 1]) box.push({ at: [x * (len / 2 - 0.08), y, 0], size: [0.16, 0.18, wide], color: dark });
    for (let x = -len / 2 + 0.38; x < len / 2 - 0.3; x += 0.3) for (const z of [-1, 1])
      box.push({ at: [x, CARGO / 2, z * (wide / 2 - 0.07)], size: [0.13, CARGO - 0.4, 0.09], color: shade(color, 0.03) });
    for (let x = -len / 2 + 0.38; x < len / 2 - 0.3; x += 0.3) box.push({ at: [x, CARGO - 0.06, 0], size: [0.13, 0.08, wide - 0.3], color: shade(color, 0.03) });
    // Doors at one end.
    for (const z of [-0.22, 0.22]) box.push({ at: [len / 2 - 0.05, CARGO / 2, z * wide], size: [0.08, CARGO - 0.4, 0.06], color: new Color('#b9b4a4') });
    spin.add(many(this.geos.box, this.mats.metal, box));
    g.add(spin);
  }

  private pad(g: Group, m: Material, r: number, y = MOSS) {
    const o = new Mesh(this.geos.disc, m);
    o.scale.set(r, 1, r);
    o.position.y = y;
    o.receiveShadow = true;
    o.userData.flat = true;
    g.add(o);
  }

  /** Scatters models, one instanced mesh for each kind. Returns false if any of them is missing. */
  private scatter(g: Group, files: string[], items: (Item & { kind: number })[]): boolean {
    const geos = files.map(f => sceneryGeometry(f, this.look.coat));
    if (geos.some(x => !x)) return false;
    geos.forEach((geo, i) => {
      const own = items.filter(x => x.kind === i);
      if (own.length) g.add(many(geo!, PAINTED, own));
    });
    return true;
  }

  /** Remembers where these lie, so that miniatures can stand on them. */
  private strew(t: Terrain, files: string[], items: (Item & { kind: number })[]) {
    this.loose.set(t, items.flatMap(i => { const b = boxOf(files[i.kind]); return b ? [{ ...i, file: files[i.kind], reach: Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.z, b.max.z)) * i.size[0] }] : []; }));
  }

  private pines(g: Group, w: number, r: () => number): boolean {
    const n = Math.min(40, Math.round(w * w * 0.95) + 1);
    return this.scatter(g, [PINES], Array.from({ length: n }, (_, i) => {
      const s = 0.72 + r() * 0.42, a = i * 2.4 + r() * 0.4, q = Math.sqrt((i + 0.4) / n) * Math.max(0.2, w - 0.8 * s);
      return { kind: 0, at: [Math.cos(a) * q, 0, Math.sin(a) * q], size: [s, s * (0.9 + r() * 0.25), s], turn: [0, r() * 6.28, 0], color: this.look.coat ? shade('#ffffff', -r() * 0.12) : shade(['#4f7d4a', '#3f6f4c', '#5d8048'][Math.floor(r() * 3)], (r() - 0.5) * 0.08) } satisfies Item & { kind: number };
    }));
  }

  /** Hedges gone wild: bushes of a few round tufts each, with flowers on top. */
  private shrubs(g: Group, w: number, r: () => number) {
    const n = Math.round(w * w * 1.7) + 2, tufts: Item[] = [], flowers: Item[] = [], of: number[] = [], bloom = this.look.bloom ?? '#d8d2c0';
    for (let i = 0; i < n; i++) {
      const s = 0.85 + r() * 0.5, a = i * 2.4 + r() * 0.5, q = Math.sqrt((i + 0.5) / n) * Math.max(0.2, w - 0.6), x = Math.cos(a) * q, z = Math.sin(a) * q, green = shade(['#4f6b35', '#5f7a3c', '#47623a'][Math.floor(r() * 3)], (r() - 0.5) * 0.06);
      for (let k = 0; k < 4; k++) {
        const b = k * 1.57 + r(), d = k ? 0.3 * s : 0, size = s * (k ? 0.72 + r() * 0.2 : 1), y = (k ? 0.36 : 0.78) * s;
        tufts.push({ at: [x + Math.cos(b) * d, y, z + Math.sin(b) * d], size: [size, size * 1.05, size], turn: [r() * 3, r() * 6, r() * 3], color: shadeOf(green, k ? -0.05 : 0.04) });
      }
      for (let k = 0; k < 4; k++) if (r() < 0.55) { const b = r() * 6.28; of.push(i); flowers.push({ at: [x + Math.cos(b) * 0.3 * s, (1.1 + r() * 0.15) * s, z + Math.sin(b) * 0.3 * s], size: [0.15, 0.13, 0.15], color: shade(bloom, (r() - 0.5) * 0.15) }); }
    }
    const leaves = many(this.geos.bush, this.mats.leaf, tufts), petals = many(this.geos.bush, this.mats.leaf, flowers);
    // What belongs to which bush.
    leaves.userData.plants = tufts.map((_, i) => i >> 2);
    petals.userData.plants = of;
    g.add(leaves, petals);
  }

  private woods(g: Group, t: Terrain) {
    const w = num(t.hw), r = dice(t), stems: Item[] = [], caps: Item[] = [], pine = t.art === PINES;
    this.pad(g, pine ? this.mats.needles : this.mats.moss, w);
    if (t.art === SHRUBS) return this.shrubs(g, w, r);
    if (pine && this.pines(g, w, r)) return;
    const plants = Array.from({ length: Math.round(w * 4) }, (_, i) => {
      // The same sunflower pattern as the drawn ones below. Two in five are tall.
      const n = Math.round(w * 4), big = i % 5 < 2, kind = big ? [0, 2, 3, 4][Math.floor(r() * 4)] : [1, 1, 2][Math.floor(r() * 3)];
      const s = big ? [0.75, 0, 1.25, 1.1, 0.95][kind] * (0.9 + r() * 0.3) : 0.4 + r() * 0.35, wide = [1.1, 0.8, 0.45, 0.75, 0.85][kind] * s;
      const a = i * 2.4 + r() * 0.5, q = Math.sqrt((i + 0.6) / n) * Math.max(0.2, w - wide), x = Math.cos(a) * q, z = Math.sin(a) * q;
      return { kind, at: [x, 0, z], size: [s, s, s], turn: [0, r() * 6.28, 0], color: shade(['#a8563f', '#8a5f9a', '#b58a3c', '#8f9a4e'][Math.floor(r() * 4)], (r() - 0.5) * 0.12) } satisfies Item & { kind: number };
    });
    if (this.scatter(g, PLANTS, plants)) return;
    const n = Math.round(w * 4.5);
    for (let i = 0; i < n; i++) {
      // A sunflower pattern spreads them evenly without looking like a grid.
      const a = i * 2.4 + r() * 0.5, q = Math.sqrt((i + 0.6) / n) * (w - 0.55), x = Math.cos(a) * q, z = Math.sin(a) * q;
      const big = r() < 0.4, h = big ? 2.3 + r() * 1.2 : 0.6 + r() * 1, s = big ? 0.62 + r() * 0.3 : 0.26 + r() * 0.2;
      stems.push({ at: [x, 0, z], size: [s * 0.5, h, s * 0.5], turn: [(r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12] });
      caps.push({ at: [x, h - 0.05, z], size: [s, s * 1.15, s], turn: [(r() - 0.5) * 0.25, r() * 6, (r() - 0.5) * 0.25], color: shade(r() < 0.7 ? '#a8563f' : '#8f9a4e', (r() - 0.5) * 0.12) });
    }
    const all = [many(this.geos.stem, this.mats.stem, stems), many(this.geos.cap, this.mats.cap, caps)];
    for (const o of all) o.userData.plants = stems.map((_, i) => i);
    g.add(...all);
  }

  private rubble(g: Group, t: Terrain, k: number) {
    const w = num(t.hw), d = num(t.hh), r = dice(t);
    const rocks = Array.from({ length: Math.min(60, Math.max(4, Math.round(w * d * 3.2 * k))) }, () => {
      const kind = Math.floor(r() * 4), s = 0.45 + r() * 0.55;
      return { kind, at: [(r() * 2 - 1) * Math.max(0, w - 0.78 * s), 0, (r() * 2 - 1) * Math.max(0, d - 0.78 * s)], size: [s, s * 0.8, s], turn: [0, r() * 6.28, 0], color: shadeOf(this.stone('#968c7b'), (r() - 0.5) * 0.16) } satisfies Item & { kind: number };
    });
    if (this.scatter(g, ROCKS, rocks)) { this.strew(t, ROCKS, rocks); return; }
    g.add(many(this.geos.rock, this.mats.stone, Array.from({ length: Math.min(160, Math.round(w * d * 7 * k)) }, (): Item => {
      const s = 0.2 + r() ** 3 * 0.75;
      return {
        at: [(r() * 2 - 1) * (w - s / 2), s * 0.12, (r() * 2 - 1) * (d - s / 2)], size: [s, s * 0.6, s * 0.8], turn: [r(), r() * 6, r()],
        color: shadeOf(this.stone('#968c7b'), (r() - 0.5) * 0.16),
      };
    })));
  }

  /** Two or three mines on a round base of clear plastic, like the area markers of a real tabletop game. */
  private mines(g: Group, t: Terrain) {
    const w = num(t.hw), r = dice(t), n = 2 + Math.floor(r() * 2), turn = r() * 6.28;
    const mines = Array.from({ length: n }, (_, i) => {
      const a = turn + i * 6.28 / n + (r() - 0.5) * 0.5, q = w * (0.44 + r() * 0.1), s = 1.25;
      return {
        kind: (i + Math.floor(turn)) % MINES.length, at: [Math.cos(a) * q, PLATE, Math.sin(a) * q], size: [s, s, s], turn: [0, r() * 6.28, 0],
        color: shade(['#6b7053', '#7a7058', '#5e6a66'][i], (r() - 0.5) * 0.08),
      } satisfies Item & { kind: number };
    });
    this.pad(g, this.mats.acrylic, w * 0.955, PLATE);
    const edge = new Mesh(this.geos.bevel, this.mats.bevel);
    edge.scale.set(w, PLATE, w);
    edge.userData.flat = true;
    g.add(edge);
    const real = this.scatter(g, MINES, mines);
    if (real) this.strew(t, MINES, mines);
    if (!real) g.add(many(this.geos.mine, this.mats.metal, mines.map(m => ({ ...m, size: [0.6, 0.16, 0.6] }))));
    g.add(many(this.geos.mine, this.mats.button, mines.map(m => ({ at: [m.at[0], PLATE - 0.02 + (real ? boxOf(MINES[m.kind])!.max.y * 1.25 : 0.16), m.at[2]], size: [0.16, 0.06, 0.16] }))));
  }

  /** Height of the floor inside a ruin at a point, or 0. */
  private floor(p: Pt, t: Terrain): number {
    if (t.kind !== 'ruin' || !has(RUINS, t.art) || !ptInside(p, t)) return 0;
    const m = heightMap(t.art), b = boxOf(t.art);
    if (!m || !b) return 0;
    const a = num(t.turn) * Math.PI / 2, dx = p.x - t.x, dz = p.y - t.y;
    let x = dx * Math.cos(a) - dz * Math.sin(a);
    const z = dx * Math.sin(a) + dz * Math.cos(a) + (b.min.z + b.max.z) / 2;
    x = (t.flip ? -x : x) + (b.min.x + b.max.x) / 2;
    const c = Math.round((x - m.x0) / 0.1), r = Math.round((z - m.z0) / 0.1);
    return c < 0 || r < 0 || c >= m.w || r >= m.d ? 0 : m.h[r * m.w + c];
  }

  /** Height of a floor of whatever building is at a point. */
  storey(p: Pt, floor: number): number { const t = this.pieces.find(o => enterable(o) && ptInside(p, o)); return FLOOR + (t ? num(heightOf(t, floor)) : 0); }
  /** Is this point in that building? */
  within(p: Pt, inside?: number | null) { const t = inside == null ? null : this.pieces[inside]; return !!t && ptInside(p, t); }
  /** Height of whatever is under a point: ground, floor, roof or the top of a container. For somebody `inside` a building that is its floor. */
  surface(p: Pt, inside?: number | null, floor = 0): number {
    if (this.within(p, inside)) return FLOOR + heightOf(this.pieces[inside!], floor);
    let h = levelAt(p, this.pieces);
    for (const t of this.pieces) if (t.kind === 'ruin') h = Math.max(h, this.floor(p, t));
      else if (t.kind === 'mines' && ptInside(p, t)) h = Math.max(h, PLATE);
    return num(h);
  }
  /** Height a base rests at. Its highest support counts, as on a real table. */
  stand(p: Pt, r: number, inside?: number | null, floor = 0): number {
    if (this.within(p, inside)) return FLOOR + heightOf(this.pieces[inside!], floor);
    let h = levelAt(p, this.pieces);
    if (h > 0) return num(h);
    for (const t of this.pieces) if (t.kind === 'mines' && Math.hypot(p.x - t.x, p.y - t.y) < num(t.hw) + r * 0.9) h = Math.max(h, PLATE);
    for (const t of this.pieces) if (t.kind === 'ruin') for (let i = 0; i < 9; i++)
      h = Math.max(h, this.floor(i ? { x: p.x + Math.cos(i * 0.785) * r * 0.8, y: p.y + Math.sin(i * 0.785) * r * 0.8 } : p, t));
    return num(h);
  }
  /** Height of whatever low thing lies at a point: a stone, a mine, its plate, the base of a wood or the floor of a ruin. */
  private low(p: Pt): number {
    let h = 0;
    for (const t of this.pieces) {
      if (t.kind === 'ruin') h = Math.max(h, this.floor(p, t));
      else if (t.kind === 'woods') { if (ptInside(p, t)) h = Math.max(h, MOSS); }
      else if (t.kind === 'mines' || t.kind === 'rubble') {
        if (t.kind === 'mines' && ptInside(p, t)) h = Math.max(h, PLATE);
        for (const i of this.loose.get(t) ?? []) {
          const dx = p.x - t.x - i.at[0], dz = p.y - t.y - i.at[2];
          if (dx * dx + dz * dz > i.reach * i.reach) continue;
          const m = heightMap(i.file);
          if (!m) continue;
          // Back to the coordinates of the model, which was turned after it was scaled.
          const a = i.turn?.[1] ?? 0, c = Math.round(((dx * Math.cos(a) - dz * Math.sin(a)) / i.size[0] - m.x0) / 0.1), r = Math.round(((dx * Math.sin(a) + dz * Math.cos(a)) / i.size[2] - m.z0) / 0.1);
          if (c >= 0 && r >= 0 && c < m.w && r < m.d) h = Math.max(h, i.at[1] + m.h[r * m.w + c] * i.size[1]);
        }
      }
    }
    return num(h);
  }
  /**
   * How a base lies once it has been put down, as on a real table: on the stones and plates below it, tilted a little if it is only half
   * on them. Until then everything passes over them as if they weren't there, see `stand`. `also` is the height of anything else that lies there.
   */
  rest(p: Pt, r: number, inside?: number | null, floor = 0, also: (p: Pt) => number = () => 0, lean?: number): Rest {
    if (this.within(p, inside)) return { h: FLOOR + heightOf(this.pieces[inside!], floor), ax: 0, ay: 0 };
    const level = num(levelAt(p, this.pieces));
    return restOn(p, r, level > 0 ? q => Math.max(level, also(q)) : q => Math.max(this.low(q), also(q)), lean);
  }
  /** How high something must be lifted to pass over a point without hitting anything. */
  clearance(p: Pt): number {
    let h = 0;
    for (const t of this.pieces) if (ptInside(p, t)) h = Math.max(h, { high: num(t.h), block: num(t.h), woods: 3, ruin: has(SITES, t.art) ? SITES[t.art].peak[2] + 0.4 : 4, rubble: 0.4, mines: 0.5 }[t.kind] ?? 0);
    return h;
  }

  /** Everything that dice can knock over. Small stones and mines are left out: dice roll over them. */
  props(): Movable[] {
    // Plants that were lifted off aren't there to be hit.
    if (this.things) return this.things.filter(t => !t.gone?.());
    const out: Movable[] = [];
    this.pieces.forEach((t, i) => {
      const x = num(t.x), z = num(t.y), hx = num(t.hw), hz = num(t.hh), h = num(t.h), g = this.group.children[i], key = `t${i}`;
      if (!g) return;
      const whole = (y: number) => (p: Vector3 | null, q: Quaternion) => {
        if (!p) { g.position.set(x, 0, z); g.quaternion.identity(); return; }
        g.quaternion.copy(q);
        g.position.set(0, -y, 0).applyQuaternion(q).add(p);
      };
      if (t.kind === 'high') out.push({ key, x, y: h * 0.4, z, mass: weight(4 * hx * hz * h), parts: [{ x: 0, y: h * 0.1, z: 0, hx, hy: h / 2, hz }], show: whole(h * 0.4) });
      else if (t.kind === 'woods') this.plants(g, key, x, z, out, this.flora.get(i) ?? []);
      else if (t.kind === 'ruin' || t.kind === 'block') {
        const walls: Solid[] = [];
        this.walls(g, x, z, hx, hz, walls);
        if (!walls.length) return;
        const y = 0.7;
        out.push({ key, x, y, z, mass: weight(walls.reduce((s, w) => s + 8 * w.hx * w.hy * w.hz, 0)), foot: { hx, hz }, parts: walls.map(w => ({ ...w, x: w.x - x, y: w.y - y, z: w.z - z })), show: whole(y) });
      }
    });
    this.things = out;
    return this.props();
  }
  /** Every tall plant of a wood falls on its own. */
  private plants(g: Object3D, key: string, x: number, z: number, out: Movable[], all: Plant[]) {
    const k = new Object3D(), size = new Vector3(), sets = g.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh && !o.userData.flat);
    sets.forEach((stems, s) => {
      if (stems.geometry === this.geos.cap) return;
      stems.geometry.computeBoundingBox();
      stems.geometry.boundingBox!.getSize(size);
      // A drawn plant is a stem and the cap on it.
      const parts = stems.geometry === this.geos.stem ? [stems, ...sets.filter(o => o.geometry === this.geos.cap)] : [stems];
      for (let j = 0; j < stems.count; j++) {
        const plant = all.find(p => p.parts.some(o => o.mesh === stems && o.i === j));
        if (!plant) continue;
        k.matrix.copy(plant.parts.find(o => o.mesh === stems && o.i === j)!.rest);
        k.matrix.decompose(k.position, k.quaternion, k.scale);
        const h = k.scale.y * size.y, thick = k.scale.x * size.x * 0.3;
        if (h <= 1.5) continue;
        const rest = parts.map(o => plant.parts.find(q => q.mesh === o && q.i === j)!.rest), px = k.position.x, pz = k.position.z, y = h * 0.4, go = new Matrix4(), one = new Vector3(1, 1, 1);
        out.push({
          key: `${key}.${s}.${j}`, x: x + px, y, z: z + pz, mass: 0.7, parts: [{ x: 0, y: h * 0.1, z: 0, hx: thick, hy: h / 2, hz: thick }],
          gone: () => plant.goal > 0,
          show: (p, q) => !p ? this.put(plant) : parts.forEach((o, i) => {
            // Turned around its middle, in the coordinates of the wood.
            const m = rest[i].clone();
            m.premultiply(go.makeTranslation(-px, -y, -pz)).premultiply(go.compose(new Vector3(p.x - x, p.y, p.z - z), q, one));
            o.setMatrixAt(j, m);
            o.instanceMatrix.needsUpdate = true;
            // It may have flown out of the space that this wood is known to fill.
            o.frustumCulled = false;
          }),
        });
      }
    });
  }
  /** Feels out a ruin from above every half inch, and joins neighbours of the same height into longer boxes. */
  private walls(piece: Object3D | undefined, x: number, z: number, hx: number, hz: number, out: Solid[]) {
    if (!piece) return;
    const CELL = 0.5, count = (half: number) => Math.max(0, Math.ceil((half * 2 - CELL / 2) / CELL)), nx = count(hx), nz = count(hz);
    const tall = tops(piece, x - hx + CELL / 2, z - hz + CELL / 2, nx, nz, CELL);
    for (let r = 0; r < nz; r++) {
      const a = -hz + (r + 0.5) * CELL;
      let run = { start: 0, h: 0 };
      const end = (at: number) => { if (run.h > 0.1) out.push({ x: x + (run.start + at) / 2, y: run.h / 2, z: z + a, hx: (at - run.start) / 2, hy: run.h / 2, hz: CELL / 2 }); };
      for (let c = 0; c < nx; c++) {
        const h = tall[r * nx + c];
        if (Math.abs(h - run.h) > 0.08) { end(-hx + c * CELL); run = { start: -hx + c * CELL, h }; }
      }
      end(-hx + nx * CELL);
    }
  }

  private clear() {
    this.group.traverse(o => { if (o instanceof InstancedMesh) o.dispose(); });
    this.group.clear();
  }
  dispose() {
    this.clear();
    this.mats.brick.map?.dispose();
    for (const x of [...Object.values(this.mats), ...Object.values(this.geos), ...[...this.sliced.values()].flatMap(all => [...all.values()].flatMap(s => [s.low, s.high]))]) x.dispose();
  }
}
