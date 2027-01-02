import {
  ACESFilmicToneMapping, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Euler,
  Fog, Group, HemisphereLight, LatheGeometry, MOUSE, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  Quaternion, Raycaster, RingGeometry, SRGBColorSpace, Scene, Spherical, TOUCH, Vector2, Vector3, WebGLRenderer,
ShapeUtils,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BOARD, type GameState, type Player, type Pt, type Terrain, type Unit } from '../../engine/types';
import { fronts, zonesOf } from '../../engine/layouts';
import { baseRadius, unitHas } from '../../engine/rules';
import { dist, formation } from '../../engine/geometry';
import { FLAG, flagFits } from '../../engine/movement';
import { heightOf, isContainer } from '../../engine/terrain';
import { esc, num, render } from '../dom';
import { PAINTED, SPENT, loadModels } from './assets';
import { SIDES, between } from '../colors';
import { look } from './figure';
import { modelsFor } from './needs';
import { STEP, calm, weak } from './device';
import { BoardDice } from './boarddice';
import { Peeps, whole, type Box, type Thing } from './peep';
import type { Movable } from './terrain';
import { Outlines } from './outline';
import { Sparks, type Spot } from './magic';
import { clatter, onPage } from './dice';
import { speaker } from '../sound';
import { labelParts, orbs, pennant } from '../label';
import type { Sign } from '../feats';
import { HOPS, hold } from './flee';
import { PUCK, layersOf, makeRoom, type Lie, type Rest, type Stander } from './lay';
import { RUNG_TIME, STEEP, legs, steps, type Leg } from './march';
import { surfaceAt } from '../sound/cues';
import { FLOOR, Scenery } from './terrain';
import { arrived, fresh, standing, type Step } from '../../engine/movement';
import { LEVEL, type Door } from '../../engine/buildings';
import { crypt, pave } from '../streets';
import { lookOf } from '../looks';
import { roadsOn } from '../../engine/maps';

/** How fast a unit runs off the table, in inches a second, and how far past the edge it gets before the hand takes it away. */
const DASH = 15, AWAY = 6;
/** What `drag` and `canDrag` call the objective that is about to be placed. */
export const OBJECTIVE = '@objective';

export type Ring = 'sel' | 'can' | 'hit' | 'look';
/** `taut` is pulled straight through the air. Otherwise it lies along the ground, and on the floor of the building it leads into or out of. */
export interface Tape { pts: Step[]; text: string; bad?: boolean; taut?: boolean }
/** A button beside the unit that is being moved. `id` says where it leads, and `why` what keeps the unit from going there. */
export interface Climb { kind: 'up' | 'down' | 'ladder'; id: string; why: string }

const CLIMBS = {
  up: ['Go up the stairs', '<path d="M3 20h6v-5h6v-5h6V5"/><path class="way" d="M3 13L12 4M7 4h5v5"/>'],
  down: ['Go down the stairs', '<path d="M3 5v5h6v5h6v5h6"/><path class="way" d="M12 4l9 9M21 8v5h-5"/>'],
  ladder: ['Climb the ladder to the roof', '<path d="M8 3v18M16 3v18M8 7h8M8 12h8M8 17h8"/>'],
} as const;
/** One of them can't be used right now, but still says why. */
const climbButton = (c: Climb) => `<button data-act="storey" data-id="${esc(c.id)}" class="${c.kind}" aria-label="${CLIMBS[c.kind][0]}${c.why ? `. ${esc(c.why)}` : ''}" data-tip="${esc(c.why || CLIMBS[c.kind][0])}" ${c.why ? 'aria-disabled="true"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${CLIMBS[c.kind][1]}</svg></button>`;

export interface Fight { from: string; to: string; melee: boolean }

/** Everything drawn on the table besides the game state itself. */
export interface Marks {
  rings: Map<string, Ring>;
  /** Models shown somewhere other than where the rules have them: a move being planned. `held` means in the player's hand. */
  pose: { unit: string; to: Pt; route: Pt[] | null; bad: boolean; held: boolean; /** Someone else's move being played out, so it leaves a trail. */ walk?: boolean; /** The building it goes into, and each model's own way if it goes through a door. */ into?: number; floor?: number; lanes?: Step[][]; /** In the other player's hand. News of it comes in steps, so it glides from one to the next. */ far?: boolean } | null;
  reach: { at: Pt[]; color: string; /** The floor of a building that they are on. */ floor?: number }[];
  climbs: Climb[];
  /** The unit that they belong to. */
  climber: string | null;
  /** Doors that the chosen unit could go in through. */
  doors: Door[];
  circles: { at: Pt; r: number; color: string }[];
  tape: Tape | null;
  zones: boolean;
  /** An objective about to be placed. */
  objective: Pt | null;
  /** Whose hand holds that objective, if any: this player's, or the other one's. */
  carried: 'here' | 'there' | null;
  /** The player may take the next objective from beside the board. */
  offer: boolean;
  /** Spots where something may be placed, half an inch apart. They are only looked at again when `key` changes. */
  glow: { key: string; at: () => Pt[]; pulse: boolean } | null;
  /** Enemies that the chosen unit could reach, from where it stands or where its planned move ends. */
  threats: Map<string, { melee: boolean; ranged: boolean }>;
  /** Who is attacking whom right now. */
  fight: Fight | null;
  /** The caster of a spell and its targets, or the units that a special rule is about, by id. */
  signs: Map<string, Sign> | null;
  /** A unit whose player is thinking of a spell, or that has cast one that may still be resisted, and the color of it. */
  magic: { unit: string; tint: string } | null;
  /** Units that have just run away, by id. They leave the table on foot instead of falling over. */
  fled: Set<string> | null;
  /** Units that stand where they may not, and the spot. */
  astray: Map<string, Pt>;
  /** A unit and what it should look at. */
  aim: { unit: string; at: Pt } | null;
}

export interface TableEvents {
  /** Whose units get a window when they move out of sight, or null for nobody's. */
  foe: Player | null;
  /** What lies on top of the table, on the page: what hides it, and everything else that a window must not cover. */
  covers(): { hide: Box[]; /** The same, and the bar at the top, which only hides something as small as a die. */ over: Box[]; block: Box[] };
  tap(p: Pt, unit: string | null): void;
  hover(p: Pt | null, unit: string | null, x: number, y: number): void;
  canDrag(unit: string): boolean;
  /** The floor of a building that counts at this point right now, or null for whatever is on top. */
  storey(p: Pt): number | null;
  /** The player changed their mind in the middle of a drag. */
  undrag(): void;
  /** `over` is another unit under the pointer. */
  drag(unit: string, p: Pt, over: string | null, done: boolean): void;
  measure(a: Pt, b: Pt, from: string | null, to: string | null): void;
}

interface Mini {
  group: Group; unit: string; index: number; r: number; tall: number;
  goal: Vector3; turn: number;
  /** How it lies once it stands there. */
  lie: Rest;
  /** The building it is in. */
  inside: number | null;
  floor: number;
  move: { path: Vector3[]; legs: Leg[]; t: number; /** In seconds, all legs together. */ dur: number; lift: number; /** Goes on foot instead of being lifted. */ foot: boolean; /** When its next step sounds, and the time between two. */ next: number; stride: number } | null;
  dying: number;
  /** Runs off the table that way, in inches a second. `n` counts its hops, below zero while it waits for its turn. */
  flight: { x: number; z: number; turn: number; n: number } | null;
  /** Follows the other player's hand. */
  chase: boolean;
  /** How it stood before dice knocked it over. */
  stood: { p: Vector3; q: Quaternion; /** Its turn is only ever read from these angles, which can't be worked out again from `q`. */ r: Euler } | null;
}

/** An objective's marker. It stands beside the board until it is placed. */
interface Flag {
  group: Group; goal: Vector3; /** What it looks like: its number and whose it is. */ look: string;
  /** Where the rules have it. Its `goal` can be a little to the side, to make room for a miniature. */ home: Pt;
  /** How far it is turned to keep its flag out of the way, and how it lies. */ turn: number; lie: Rest;
  move: { from: Vector3; t: number; dur: number; lift: number } | null;
  /** Follows the other player's hand. */ chase: boolean;
  /** It has just been placed, which is heard once it is there. */ placed: boolean;
}
/** By figure and radius: teams can give the same figure to units of any size. */
const sizes = new WeakMap<BufferGeometry, Map<number, Pick<Stander, 'tall' | 'wide' | 'layers'>>>();
/** How high a miniature really reaches, and how far from the middle of its base, whichever way it faces. */
function sizeOf(u: Unit, index: number): Pick<Stander, 'tall' | 'wide' | 'layers'> {
  const { geo, size } = look(u.def, u.owner, index), r = baseRadius(u.def);
  if (!geo) return { tall: 1.25 * size + 0.13, wide: 0, layers: [r, r] };
  const all = sizes.get(geo) ?? new Map<number, Pick<Stander, 'tall' | 'wide' | 'layers'>>();
  sizes.set(geo, all);
  let s = all.get(r);
  if (!s) {
    const layers = layersOf(geo, size, size, 0.13), p = geo.getAttribute('position');
    let top = 0;
    for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    s = { tall: top * size + 0.13, wide: Math.max(...layers), layers: [Math.max(r, layers[0] ?? 0), ...layers.slice(1)] };
    all.set(r, s);
  }
  return s;
}
/** Where a unit's models are drawn, and why there. */
interface Place { at: Pt[]; pose: Marks['pose']; stray: Pt | null; away: boolean; inside: number | null; floor: number }
const FLAT: Rest = { h: 0, ax: 0, ay: 0 };
/** Leans a thing so that it lies like this, whichever way it faces. Its turn is left alone. Returns false once there is nothing left to do. */
function leanTo(g: Group, { ax, ay }: Rest, k = 1): boolean {
  // Turned first and leaned after that, so the angles are those of the table.
  if (g.rotation.order !== 'ZXY') g.rotation.order = 'ZXY';
  const x = -Math.asin(ay / Math.sqrt(1 + ax * ax + ay * ay)) - g.rotation.x, z = Math.atan(ax) - g.rotation.z, done = Math.abs(x) + Math.abs(z) < 0.003;
  if (!x && !z) return false;
  g.rotation.x += done ? x : x * k;
  g.rotation.z += done ? z : z * k;
  return true;
}
/** Objectives beside the board: how far apart they stand, in inches, and the most there can be. */
const APART = 3.4, FLAGS = 9;

/** The signs above enemies that can be charged or shot. */
export const MARK = {
  melee: '<span class="mark melee" data-hint="Could be charged instead" data-more="Your unit can reach it with a charge from where it started" role="img" aria-label="Could be charged instead"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3l11 12M20 3L9 15M12 18l6-6M12 18l-6-6M17 16l4 4M7 16l-4 4"/></svg></span>',
  ranged: '<span class="mark" data-hint="Could be shot from there" data-more="Your unit has a weapon that can hit it from where it stands, or would stand after this move" role="img" aria-label="Could be shot from there"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 1v7M12 16v7M1 12h7M16 12h7"/></svg></span>',
};
export const TICK = '<svg class="tick" data-hint="Turn done" data-more="Has acted this round" viewBox="0 0 24 24" role="img" aria-label="Has acted this round"><path d="M4 13l5 5L20 6"/></svg>';
const RING: Record<Ring, string> = { sel: '#ffcf5c', can: '#fff4cf', hit: '#ff5a3c', look: '#9fd8ee' };
const FRAME = 1.6, SIDE = 4.4;
/** Inches between two footsteps. */
const STRIDE = 1.2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Colours of the ground on each map: the base, light and dark patches, and the 6" grid. */
interface Ground { base: string; light: string; dark: string; grid: string; extra?: (g: CanvasRenderingContext2D, k: number, r: () => number, terrain: Terrain[]) => void }
const DUSTY: Ground = { base: '#8d806a', light: '188,172,140', dark: '70,60,48', grid: 'rgba(30,24,18,.28)' };
const GROUNDS: Record<string, Ground> = {
  tomb: { base: '#2b302f', light: '96,120,110', dark: '12,16,16', grid: 'rgba(150,190,170,.16)', extra: crypt },
  yard: {
    base: '#7d7f7f', light: '176,178,176', dark: '52,54,58', grid: 'rgba(24,26,30,.5)',
    // A worn painted bay around each container.
    extra: (g, k, r, terrain) => {
      g.strokeStyle = 'rgba(226,184,62,.62)'; g.lineWidth = 0.16 * k;
      for (const t of terrain) if (isContainer(t)) {
        g.setLineDash([(1.5 + r()) * k, (0.1 + r() * 0.25) * k]);
        g.strokeRect((num(t.x) - num(t.hw) - 0.6) * k, (num(t.y) - num(t.hh) - 0.6) * k, (2 * num(t.hw) + 1.2) * k, (2 * num(t.hh) + 1.2) * k);
      }
      g.setLineDash([]);
    },
  },
  terraces: {
    base: '#7a6a5e', light: '178,156,136', dark: '58,46,42', grid: 'rgba(28,22,18,.3)',
    // A pavement around each house.
    extra: (g, k, r, terrain) => {
      for (const t of terrain) if (t.kind === 'high') {
        const x0 = Math.round(num(t.x) - num(t.hw)) - 1, x1 = Math.round(num(t.x) + num(t.hw)) + 1, y0 = Math.round(num(t.y) - num(t.hh)) - 1, y1 = Math.round(num(t.y) + num(t.hh)) + 1;
        for (let x = Math.max(0, x0); x < Math.min(BOARD, x1); x++) for (let y = Math.max(0, y0); y < Math.min(BOARD, y1); y++) {
          const v = Math.round(138 + r() * 26);
          g.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
          g.fillRect((x + 0.03) * k, (y + 0.03) * k, 0.94 * k, 0.94 * k);
        }
      }
    },
  },
  ridge: { base: '#6a6f55', light: '148,152,108', dark: '44,50,34', grid: 'rgba(24,28,16,.22)' },
  wreck: {
    base: '#8f755c', light: '196,166,130', dark: '58,44,36', grid: 'rgba(34,24,16,.28)',
    // The saucer burned the ground where it slid to a stop.
    extra: (g, k) => {
      const at = BOARD / 2 * k;
      g.save(); g.translate(at, at); g.rotate(-0.6); g.scale(2.6, 1);
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 5.5 * k);
      f.addColorStop(0, 'rgba(24,18,16,.75)'); f.addColorStop(0.5, 'rgba(34,24,20,.45)'); f.addColorStop(1, 'rgba(34,24,20,0)');
      g.fillStyle = f; g.fillRect(-6 * k, -6 * k, 12 * k, 12 * k);
      g.restore();
    },
  },
  quarter: {
    base: '#666b4e', light: '142,150,98', dark: '40,50,34', grid: 'rgba(24,28,16,.2)',
    // What is left of the paving.
    extra: (g, k, r) => {
      for (let i = 0; i < 46; i++) {
        const x = Math.floor(r() * 24) * 2, y = Math.floor(r() * 24) * 2;
        for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) {
          if (r() < 0.35) continue;
          const v = Math.round(118 + r() * 34);
          g.fillStyle = `rgba(${v},${v - 4},${v - 22},.55)`;
          g.fillRect((x + a + 0.05) * k, (y + b + 0.05) * k, 0.9 * k, 0.9 * k);
        }
      }
    },
  },
};

/** Worn ground, drawn once. */
function mat(map: string, terrain: Terrain[]): CanvasTexture {
  const { ground, coat } = lookOf(map);
  const look: Ground = ground ? { base: ground.soil, light: '255,255,255', dark: '20,20,24', grid: 'rgba(16,16,20,.24)', extra: pave(ground, roadsOn(map, terrain), coat?.[0]) }
    : Object.hasOwn(GROUNDS, map) ? GROUNDS[map] : DUSTY;
  const N = 2048, k = N / BOARD, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = look.base; g.fillRect(0, 0, N, N);
  let a = 7;
  const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    const x = r() * N, y = r() * N, s = 20 + r() * 150, light = r() < 0.5, f = g.createRadialGradient(x, y, 0, x, y, s);
    f.addColorStop(0, `rgba(${light ? look.light : look.dark},.17)`); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.fillRect(x - s, y - s, 2 * s, 2 * s);
  }
  look.extra?.(g, k, r, terrain);
  for (let i = 0; i < 16000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(50,42,33,.35)' : 'rgba(214,200,170,.3)';
    const s = 1 + r() * 3; g.fillRect(r() * N, r() * N, s, s);
  }
  g.strokeStyle = 'rgba(48,40,32,.4)'; g.lineWidth = 1.6;
  for (let i = 0; i < 90; i++) {
    let x = r() * N, y = r() * N, h = r() * 6.3;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 7; j++) { h += (r() - 0.5) * 1.3; x += Math.cos(h) * 18; y += Math.sin(h) * 18; g.lineTo(x, y); }
    g.stroke();
  }
  g.strokeStyle = look.grid; g.lineWidth = 2;
  for (let i = 6; i < BOARD; i += 6) { g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, N); g.moveTo(0, i * k); g.lineTo(N, i * k); g.stroke(); }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function numberDisc(n: number, color: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1a1e25'; g.font = '700 88px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (n) g.fillText(String(n), 64, 70);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The 3D battlefield. It draws what it is told and reports what the player points at; it knows no rules. */
export class Table {
  measuring = false;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(38, 1, 1.5, 600);
  private orbit: OrbitControls;
  private scenery: Scenery;
  private minis = new Map<string, Mini>();
  private marks = new Group();
  private tokens = new Group();
  private trails: { mesh: Mesh; life: number }[] = [];
  private tags = new Map<string, HTMLElement>();
  private tagBox = document.createElement('div');
  private tapeTag = document.createElement('output');
  private holdTag = document.createElement('p');
  /** The buttons for stairs and ladders, beside the unit that is being moved. */
  private climbTag = document.createElement('div');
  private climbHtml = '';
  private badges = new Map<string, HTMLElement>();
  private glow: Mesh | null = null;
  private glowKey = '';
  private pulse = false;
  /** Dice thrown over the battlefield. */
  readonly dice: BoardDice;
  private ray = new Raycaster();
  private abort = new AbortController();
  private watch: ResizeObserver;
  private frame = 0;
  private last = 0;
  private dirty = true;
  /** Windows for what moves out of sight. */
  private peeps: Peeps;
  private waiting: (() => void)[] = [];
  private view: { state: GameState; marks: Marks } | null = null;
  private flags: Flag[] = [];
  /** Where everybody is drawn, by unit. */
  private places = new Map<string, Place>();
  /** How each objective lies, and what that was worked out from. */
  private lies: { key: string; at: Pt; lie: Lie; rest: Rest }[] = [];
  /** How bases lie that have been looked at since an objective last moved. */
  private rests = new Map<string, Rest>();
  /** An objective still makes room for somebody who is leaving. */
  private leaving = false;
  private ledge: Mesh;
  private ringKey = '';
  /** The unit in the player's hand. */
  private lifted: string | null = null;
  private keys = new Set<string>();
  /** `auto` flights follow the fighting, and can't be interrupted. */
  private fly: { from: Spherical; to: Spherical; a: Vector3; b: Vector3; t: number; dur: number; auto?: () => void } | null = null;
  /** Where the player had the camera before it moved to a fight. */
  private back: { at: Vector3; to: Spherical } | null = null;
  /** How far past its usual limits the camera may look, in inches. */
  private slack = 0;
  private outlines = new Outlines(SIDES.map(c => new Color(c.glow)));
  readonly sparks = new Sparks(() => calm() || weak());
  /** Arrowheads that run from a shooter to its target. */
  private stream: { heads: Mesh[]; a: Vector3; b: Vector3; lift: number } | null = null;
  private streamKey = '';
  private right = 0;
  private bottom = 0;
  private framed = false;
  private sun = new DirectionalLight('#ffe7c2', 3);
  /** Slow frames in a row, and how far the quality has been turned down for them. */
  private slow = 0;
  private cut = 0;
  private grab: { id: string | null; x: number; y: number; dx: number; dy: number; moved: boolean; pointer: number; from: Pt | null; over: string | null; touch: boolean } | null = null;
  private point: PointerEvent | null = null;
  private shared = {
    base: new CylinderGeometry(0.93, 1, 0.13, 36).translate(0, 0.065, 0), top: new CircleGeometry(0.9, 36).rotateX(-Math.PI / 2).translate(0, 0.134, 0),
    hit: new CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0),
    pawn: new LatheGeometry([[0, 1.25], [0.2, 1.2], [0.24, 1], [0.12, 0.85], [0.2, 0.7], [0.38, 0.1], [0.4, 0]].map(([x, y]) => new Vector2(x, y)).reverse(), 14),
    pole: new CylinderGeometry(0.045, 0.045, 2.6, 8).translate(0, 1.3, 0), flag: new PlaneGeometry(1.1, 0.7, 6, 1),
    puck: new CylinderGeometry(FLAG - 0.05, FLAG, PUCK, 32).translate(0, PUCK / 2, 0), disc: new CircleGeometry(0.72, 32).rotateX(-Math.PI / 2).translate(0, PUCK + 0.005, 0),
  };
  private rim = SIDES.map(c => new MeshStandardMaterial({ color: c.rim, roughness: 0.5 }));
  private earth = new MeshStandardMaterial({ color: '#3d362c', roughness: 1 });
  private tired = new MeshStandardMaterial({ color: '#75705f', roughness: 1 });

  /** Throws if the browser has no WebGL. `side` is who sits at the near edge. */
  constructor(private box: HTMLElement, state: GameState, private side: Player, private ev: TableEvents) {
    this.renderer = new WebGLRenderer({ antialias: !weak(), stencil: true, powerPreference: 'high-performance' });
    const { renderer, scene } = this, el = renderer.domElement;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Battlefield, 48 by 48 inches');
    this.tagBox.className = 'tags';
    this.tapeTag.className = 'tape-tag';
    this.holdTag.className = 'hold-tag';
    this.climbTag.className = 'climbs';
    this.tagBox.append(this.tapeTag, this.holdTag, this.climbTag);
    box.append(el, this.tagBox);
    this.peeps = new Peeps(box);

    scene.background = new Color('#191a1f');
    scene.fog = new Fog('#191a1f', 150, 330);
    scene.add(new HemisphereLight('#dfe8f5', '#6e5f4b', 1.25));
    const { sun } = this;
    // The light comes from the players' left, whichever edge they sit at.
    sun.position.set(side ? 56 : -8, 46, side ? 36 : 12);
    sun.target.position.set(BOARD / 2, 0, BOARD / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -37, right: 37, top: 37, bottom: -37, near: 5, far: 120 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    if (weak()) { this.cut = 1; this.easeOff(); }

    const ground = new Mesh(new PlaneGeometry(BOARD, BOARD).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: mat(state.map, state.terrain), roughness: 1 }));
    ground.position.set(BOARD / 2, 0, BOARD / 2);
    const wood = new MeshStandardMaterial({ color: '#4a3423', roughness: 0.75 });
    const room = new Mesh(new CircleGeometry(340, 48).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#2b2622', roughness: 1 }));
    room.position.set(BOARD / 2, -1.6, BOARD / 2);
    scene.add(ground, room);
    ground.receiveShadow = room.receiveShadow = true;
    for (const [x, z, w, d] of [
      [BOARD / 2, -FRAME / 2, BOARD + 2 * FRAME, FRAME], [BOARD / 2, BOARD + FRAME / 2, BOARD + 2 * FRAME, FRAME], [-FRAME / 2, BOARD / 2, FRAME, BOARD], [BOARD + FRAME / 2, BOARD / 2, FRAME, BOARD]]) {
      const f = new Mesh(new BoxGeometry(w, 1.9, d), wood);
      f.position.set(x, -0.65, z);
      f.castShadow = f.receiveShadow = true;
      scene.add(f);
    }
    // Shelves where each side's undeployed units stand.
    for (const z of [-FRAME - SIDE / 2, BOARD + FRAME + SIDE / 2]) {
      const f = new Mesh(new BoxGeometry(BOARD, 1.5, SIDE), new MeshStandardMaterial({ color: '#33363d', roughness: 0.9 }));
      f.position.set(BOARD / 2, -0.85, z);
      f.castShadow = f.receiveShadow = true;
      scene.add(f);
    }
    // Another one beside the board, for the objectives.
    this.ledge = new Mesh(new BoxGeometry(SIDE, 1.5, 6 * APART), new MeshStandardMaterial({ color: '#33363d', roughness: 0.9 }));
    this.ledge.position.set(this.beside(0).x, -0.85, BOARD / 2);
    this.ledge.castShadow = this.ledge.receiveShadow = true;
    this.ledge.visible = false;
    scene.add(this.ledge);
    this.scenery = new Scenery(state.terrain, lookOf(state.map));
    scene.add(this.scenery.group, this.tokens, this.marks, this.sparks.mesh);
    this.dice = new BoardDice({
      scene, props: () => this.props(), touch: () => this.touch(),
      knock: list => clatter(list, 30, k => ({ sound: `die.${this.surface({ x: k.x, y: k.z })}`, pan: this.pan({ x: k.x, y: k.z }) })),
      toppled: (x, z) => speaker.play(`topple.${this.surface({ x, y: z })}`, { gain: 0.6, pan: this.pan({ x, y: z }) }),
      over: (x, z) => Math.max(1, ...[[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].map(([a, b]) => this.scenery.clearance({ x: x + a, y: z + b }))),
    });

    // Same handling as most 3D tools: drag turns, right-drag slides, the wheel zooms to the pointer.
    // Our own listeners come first, so picking up a model can stop the camera from turning.
    const o = { signal: this.abort.signal };
    el.addEventListener('pointerdown', e => this.down(e), { ...o, capture: true });
    el.addEventListener('pointermove', e => { this.point = e; }, o);
    el.addEventListener('pointerleave', () => { this.point = null; this.ev.hover(null, null, 0, 0); }, o);
    window.addEventListener('pointerup', e => this.up(e), o);
    window.addEventListener('pointercancel', e => this.up(e, true), o);
    // A second button pressed during a drag is not a new pointerdown, only a mousedown.
    window.addEventListener('mousedown', e => { if (e.button === 2 && this.grab?.moved) { e.preventDefault(); this.undrag(); } }, { ...o, capture: true });
    el.addEventListener('contextmenu', e => e.preventDefault(), o);
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input, select, textarea')) return;
      if (/^(Key[WASDQE]|Arrow(Up|Down|Left|Right))$/.test(e.code)) { this.keys.add(e.code); if (e.code[0] === 'A') e.preventDefault(); }
    }, o);
    window.addEventListener('keyup', e => this.keys.delete(e.code), o);
    window.addEventListener('blur', () => this.keys.clear(), o);
    this.orbit = new OrbitControls(this.camera, el);
    Object.assign(this.orbit, {
      enableDamping: true, dampingFactor: 0.12, screenSpacePanning: false, zoomToCursor: true, minDistance: 7, maxDistance: 200, maxPolarAngle: Math.PI * 0.47,
      mouseButtons: { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.PAN }, touches: { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN },
    });
    const seen = new Vector3();
    this.orbit.addEventListener('start', () => { seen.copy(this.camera.position); if (!this.fly?.auto) this.fly = null; });
    // Once the player has moved the camera themselves, it stays where they put it.
    this.orbit.addEventListener('end', () => { if (!this.fly && seen.distanceTo(this.camera.position) > 0.05) this.back = null; });
    this.orbit.addEventListener('change', () => { this.dirty = true; });
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(box);
    this.resize();
    loadModels(modelsFor(state)).then(() => {
      if (this.abort.signal.aborted) return;
      this.scenery.build();
      this.lies = [];
      this.rests.clear();
      for (const m of this.minis.values()) this.scene.remove(m.group);
      this.minis.clear();
      this.box.dataset.ready = '';
      if (this.view) this.sync(this.view.state, this.view.marks);
      this.touch();
    });
    this.frame = requestAnimationFrame(this.tick);
  }

  destroy() {
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    this.orbit.dispose();
    this.scenery.dispose();
    this.clearMarks();
    this.dice.clear();
    this.fly?.auto?.();
    this.outlines.dispose();
    this.sparks.dispose();
    this.drawStream(null);
    if (this.glow) this.free(new Group().add(this.glow));
    // Painted models are shared between games, so they stay.
    for (const x of [...Object.values(this.shared), ...this.rim, this.earth, this.tired]) x.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.waiting.splice(0).forEach(f => f());
  }

  // ---- Camera ----

  private resize() {
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the middle of the table in the middle of what the side panel leaves free.
    this.camera.setViewOffset(w, h, this.right / 2, 0, w, h);
    this.camera.updateProjectionMatrix();
    if (!this.framed) { this.framed = true; this.home(false); }
    this.dirty = true;
  }
  /** Tells the table how many pixels on the right are covered, and how many at the bottom to keep the shelf clear of. */
  cover(right: number, bottom = 0) {
    const lift = bottom > 0 && bottom !== this.bottom;
    this.bottom = bottom;
    if (right !== this.right) { this.right = right; this.resize(); }
    if (lift) this.home('ready' in this.box.dataset);
  }

  /** Moves the camera so the whole table is in view, from a player's seat or from straight above. */
  home(smooth = true, above = false) {
    const at = new Vector3(BOARD / 2, 0, BOARD / 2), near = this.side ? -1 : 1, tall = this.box.clientHeight > this.box.clientWidth;
    const packed = !this.view || this.view.state.units.some(u => u.owner === this.side && (u.status === 'waiting' || u.status === 'reserve'));
    const to = new Spherical(20, above ? 0.001 : tall ? 0.42 : 0.8, this.side ? Math.PI : 0);
    const cam = this.camera.clone(), k = 1 - this.right / Math.max(1, this.box.clientWidth), foot = this.bottom / Math.max(1, this.box.clientHeight), p = new Vector3();
    cam.clearViewOffset();
    for (; to.radius < 200; to.radius += 1) {
      cam.position.setFromSpherical(to).add(at);
      cam.lookAt(at);
      cam.updateMatrixWorld();
      // The near edge includes the shelf while there are units on it. The top bar covers a little of the far edge.
      const ends = [-1, 1].map(e => BOARD / 2 + near * e * (BOARD / 2 + (e > 0 && packed ? FRAME + SIDE : FRAME)));
      const wide = this.view?.state.phase === 'objectives' ? FRAME + SIDE : 1;
      const seen = ends.flatMap(z => [-wide, BOARD + wide].map(x => p.set(x, 0, z).project(cam).clone())), ys = seen.map(v => v.y);
      const top = Math.max(...ys), low = Math.min(...ys);
      if (seen.every(v => Math.abs(v.x) < k * 0.98) && top - low < 1.84 - 2 * foot) {
        // Slide the table to the middle of the space it has.
        const shift = (0.04 - foot + (top + low) / 2) * Math.tan((cam.fov * Math.PI) / 360) * to.radius;
        at.z -= near * shift / (above ? 1 : Math.cos(to.phi));
        break;
      }
    }
    this.back = null;
    this.fly?.auto?.();
    if (smooth && !calm()) this.glideTo(at, to, 0.55);
    else {
      this.fly = null;
      this.orbit.target.copy(at);
      this.camera.position.setFromSpherical(to).add(at);
      this.orbit.update();
    }
    this.dirty = true;
  }

  private pose() { return new Spherical().setFromVector3(this.camera.position.clone().sub(this.orbit.target)); }
  private glideTo(b: Vector3, to: Spherical, dur: number, auto?: () => void) {
    const from = this.pose();
    this.fly = { from, to: new Spherical(to.radius, to.phi, from.theta + wrap(to.theta - from.theta)), a: this.orbit.target.clone(), b, t: calm() ? 1 : 0, dur, auto };
    this.dirty = true;
  }

  /**
   * Turns the camera to a fight, with both units inside `free`: the part of the table's box, in pixels, that nothing else
   * covers. Resolves when it is there.
   */
  lookAt(ids: string[], free: { left: number; top: number; right: number; bottom: number }): Promise<void> {
    const list = [...this.minis.values()].filter(m => ids.includes(m.unit) && !m.dying), w = this.box.clientWidth, h = this.box.clientHeight;
    if (!list.length || !w || !h) return Promise.resolve();
    // Room for the names and signs above their heads as well.
    const pts = list.flatMap(m => [-1, 1].flatMap(e => [new Vector3(m.goal.x + e * m.r, m.goal.y, m.goal.z), new Vector3(m.goal.x, m.goal.y, m.goal.z + e * m.r), new Vector3(m.goal.x, m.goal.y + (e > 0 ? m.tall + 1.2 : 0), m.goal.z)]));
    const cam = this.camera.clone(), v = new Vector3(), ray = new Raycaster();
    const bounds = () => {
      cam.updateMatrixWorld();
      const p = pts.map(q => { v.copy(q).project(cam); return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }; }), x = p.map(q => q.x), y = p.map(q => q.y);
      return { l: Math.min(...x), r: Math.max(...x), t: Math.min(...y), b: Math.max(...y) };
    };
    const fits = (k: ReturnType<typeof bounds>) => k.l >= free.left - 1 && k.r <= free.right + 1 && k.t >= free.top - 1 && k.b <= free.bottom + 1;
    const mid = pts.reduce((a, p) => a.add(p), new Vector3()).divideScalar(pts.length), high = mid.y;
    const ground = (x: number, y: number) => {
      ray.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), cam);
      const { origin: o, direction: d } = ray.ray, t = (high - o.y) / Math.min(-0.05, d.y);
      return new Vector3(o.x + d.x * t, 0, o.z + d.z * t);
    };
    const hidden = (s: Spherical) => {
      const d = new Vector3().setFromSpherical(s).normalize();
      return list.filter(m => {
        for (let t = 0.8, y = m.goal.y + m.tall * 0.7; t < 14; t += 0.4) if (y + d.y * t < this.scenery.clearance({ x: m.goal.x + d.x * t, y: m.goal.z + d.z * t })) return true;
        return false;
      }).length / list.length;
    };
    const now = this.pose();
    // A second volley at the same target needs no new view.
    if (this.back && fits(bounds()) && now.radius < 60 && hidden(now) < 0.5) return Promise.resolve();
    let best: { at: Vector3; to: Spherical; cost: number } | null = null;
    for (let i = 0; i < 16; i++) {
      const turn = wrap((i / 16) * 2 * Math.PI);
      for (const phi of [0.75, 0.95]) for (let radius = 24; radius < 170; radius *= 1.07) {
        const to = new Spherical(radius, phi, now.theta + turn), at = mid.clone().setY(0);
        let b = null;
        // Slide the pair to the middle of the free space. Perspective means it takes a few goes.
        for (let k = 0; k < 4; k++) {
          cam.position.setFromSpherical(to).add(at);
          cam.lookAt(at);
          b = bounds();
          if (k < 3) at.add(ground((b.l + b.r) / 2, (b.t + b.b) / 2)).sub(ground((free.left + free.right) / 2, (free.top + free.bottom) / 2));
        }
        if (!fits(b!)) continue;
        const cost = radius * (1 + 0.12 * Math.abs(turn) + 0.7 * hidden(to));
        if (!best || cost < best.cost) best = { at, to, cost };
        break;
      }
    }
    if (!best) return Promise.resolve();
    this.back ??= { at: this.orbit.target.clone(), to: now };
    this.slack = 40;
    return this.travel(best.at, best.to);
  }
  /** Returns to where the player had the camera before the fight, unless they have moved it since. */
  release(): Promise<void> {
    const b = this.back;
    this.back = null;
    return b ? this.travel(b.at, b.to) : Promise.resolve();
  }
  private travel(at: Vector3, to: Spherical): Promise<void> {
    this.fly?.auto?.();
    return new Promise(done => this.glideTo(at, to, 0.95, done));
  }

  private steer(dt: number) {
    if (this.fly) {
      const f = this.fly, k = (f.t = Math.min(1, f.t + dt / f.dur)), e = k * k * (3 - 2 * k), mix = (a: number, b: number) => a + (b - a) * e;
      this.orbit.target.lerpVectors(f.a, f.b, e);
      this.camera.position.setFromSpherical(new Spherical(mix(f.from.radius, f.to.radius), mix(f.from.phi, f.to.phi), mix(f.from.theta, f.to.theta))).add(this.orbit.target);
      if (k === 1) { this.fly = null; f.auto?.(); }
      this.dirty = true;
    }
    if (this.keys.size && !this.fly?.auto) {
      const on = (...k: string[]) => +k.some(x => this.keys.has(x));
      const f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), s = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), turn = on('KeyE') - on('KeyQ');
      const rel = this.camera.position.clone().sub(this.orbit.target), a = this.orbit.getAzimuthalAngle(), v = rel.length() * 0.7 * dt;
      rel.applyAxisAngle(new Vector3(0, 1, 0), turn * dt * 1.8);
      this.orbit.target.x += (-Math.sin(a) * f + Math.cos(a) * s) * v;
      this.orbit.target.z += (-Math.cos(a) * f - Math.sin(a) * s) * v;
      this.camera.position.copy(this.orbit.target).add(rel);
      this.fly = this.back = null;
    }
    // Never lose sight of the table. Looking at a fight above the dice tray may take the camera further out than usual.
    if (!this.back && !this.fly) this.slack = Math.max(0, this.slack - dt * 40);
    const e = this.slack, t = this.orbit.target, x = Math.max(-2 - e, Math.min(BOARD + 2 + e, t.x)) - t.x, y = -t.y, z = Math.max(-4 - e, Math.min(BOARD + 4 + e, t.z)) - t.z;
    if (x || y || z) for (const p of [t, this.camera.position]) { p.x += x; p.y += y; p.z += z; }
    this.orbit.update();
  }

  // ---- Pointer ----

  private aimAt(e: { clientX: number; clientY: number }) {
    const b = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(new Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera);
  }
  private unitAt(skip = ''): Mini | null {
    let best: Mini | null = null, d = Infinity;
    for (const m of this.minis.values()) {
      if (m.unit === skip || m.dying) continue;
      // Positions are otherwise only worked out when a frame is drawn, which may not have happened yet.
      m.group.updateWorldMatrix(true, true);
      const h = this.ray.intersectObject(m.group.userData.hit, false)[0];
      if (h && h.distance < d) { d = h.distance; best = m; }
    }
    return best;
  }
  /** Height of what the player points at. */
  private under(p: Pt) { const f = this.ev.storey(p); return f === null ? this.scenery.surface(p) : this.scenery.storey(p, f); }
  /** Where the pointer touches the table, following roofs and floors. */
  private groundAt(): Pt | null {
    const { origin: o, direction: d } = this.ray.ray;
    if (d.y > -0.02) return null;
    let was: Pt | null = null, low = 0;
    for (let t = Math.max(0, (4.6 - o.y) / d.y), end = -o.y / d.y; t < end; t += 0.08) {
      const p = { x: o.x + d.x * t, y: o.z + d.z * t }, y = o.y + d.y * t, h = this.under(p);
      // Pointing at the side of something means the ground in front of it, not its top.
      if (y <= h) return h - y > 0.35 && was && low < h - 0.35 ? was : p;
      was = p; low = h;
    }
    return { x: o.x - (d.x * o.y) / d.y, y: o.z - (d.z * o.y) / d.y };
  }

  private down(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary) { if (this.grab?.moved) this.undrag(); else this.drop(); return; }
    this.aimAt(e);
    const m = this.unitAt(), p = this.groundAt(), o = this.measuring ? null : this.onObjective(true);
    this.grab = { id: null, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false, pointer: e.pointerId, from: null, over: m?.unit ?? null, touch: e.pointerType === 'touch' };
    if (this.measuring) this.grab.from = p;
    else if (o) { this.grab.id = OBJECTIVE; this.grab.dx = o.x - (p?.x ?? o.x); this.grab.dy = o.y - (p?.y ?? o.y); }
    else if (m && this.ev.canDrag(m.unit)) {
      const a = this.minis.get(`${m.unit}/0`) ?? m;
      this.grab.id = m.unit;
      // Hold the unit by the spot that was grabbed.
      this.grab.dx = a.goal.x - (p?.x ?? m.goal.x); this.grab.dy = a.goal.z - (p?.y ?? m.goal.z);
      if (Math.hypot(this.grab.dx, this.grab.dy) > 4) { this.grab.dx = a.goal.x - m.goal.x; this.grab.dy = a.goal.z - m.goal.z; }
    }
    if (this.grab.id || this.measuring) {
      this.orbit.enabled = false;
      this.renderer.domElement.setPointerCapture(e.pointerId);
    }
  }
  private drop() { this.grab = null; this.orbit.enabled = true; }
  /** Is something being carried right now? */
  get dragging() { return !!this.grab?.moved && !!this.grab.id; }
  /** Lets go of whatever is being dragged, without putting it down. */
  undrag() {
    const g = this.grab;
    this.drop();
    if (g?.id) this.ev.undrag();
  }
  /**
   * The objective about to be placed, or one beside the board, if the pointer is on its base or flag. With `take` one from beside
   * the board becomes the next to be placed. They all look the same there, so it only changes places with the one that was.
   */
  private onObjective(take = false): Pt | null {
    const s = this.view?.state;
    if (!s || !this.ev.canDrag(OBJECTIVE)) return null;
    const next = s.objectives.length, touches = ({ x, y, z }: Vector3) => {
      const pole = z + (this.side ? 0.6 : -0.6);
      return this.ray.ray.distanceToPoint(new Vector3(x, y, z)) < 1.1 || this.ray.ray.distanceSqToSegment(new Vector3(x, y, pole), new Vector3(x + 0.4, y + 2.4, pole)) < 0.5;
    };
    const i = this.flags.findIndex((f, k) => k >= next && touches(f.goal));
    if (i < 0) return null;
    const at = { x: this.flags[i].goal.x, y: this.flags[i].goal.z };
    if (take && i > next) [this.flags[next], this.flags[i]] = [this.flags[i], this.flags[next]];
    return at;
  }
  /** Where the pointer is at height `y`, in inches. Kept near the table unless `free`. */
  reach(clientX: number, clientY: number, y: number, free = false) {
    this.aimAt({ clientX, clientY });
    const { origin: o, direction: d } = this.ray.ray, t = d.y < -0.01 ? Math.min(400, (y - o.y) / d.y) : 400, keep = (v: number) => (free ? v : Math.max(-5, Math.min(BOARD + 5, v)));
    return { x: keep(o.x + d.x * t), z: keep(o.z + d.z * t) };
  }
  /** Where a spot is on the page, and how many pixels an inch measures there. */
  seen(p: Vector3) { return onPage(p, this.camera, this.renderer.domElement); }
  /** Which way the camera is turned around the table. */
  get yaw() { return this.orbit.getAzimuthalAngle(); }
  /** Everything dice can knock over: scenery, and the miniatures on the table. */
  private props(): Movable[] {
    const out = [...this.scenery.props()];
    for (const [key, m] of this.minis) {
      const { r, tall, group: g } = m, { x, y, z } = m.goal, c = tall * 0.3;
      // Those inside a building are safe from dice.
      if (m.dying || m.inside !== null || x < 0 || z < 0 || x > BOARD || z > BOARD) continue;
      out.push({
        key, x, y: y + c, z, mass: Math.max(0.35, Math.min(4, r * r * tall)),
        // A wide base and a slim figure, so one that has fallen lies on the edge of its base.
        parts: [{ x: 0, y: 0.065 - c, z: 0, hx: r * 0.85, hy: 0.065, hz: r * 0.85 }, { x: 0, y: tall / 2 - c, z: 0, hx: r * 0.5, hy: tall / 2, hz: r * 0.5 }],
        show: (p, q) => {
          if (!p) { if (m.stood) { g.position.copy(m.stood.p); g.rotation.copy(m.stood.r); m.stood = null; } return; }
          m.stood ??= { p: g.position.clone(), q: g.quaternion.clone(), r: g.rotation.clone() };
          g.quaternion.multiplyQuaternions(q, m.stood.q);
          g.position.set(0, -c, 0).applyQuaternion(q).add(p);
        },
      });
    }
    return out;
  }

  private carry(e: PointerEvent, done: boolean) {
    const g = this.grab!;
    this.aimAt(e);
    const p = this.groundAt();
    if (!p) return;
    if (g.from) this.ev.measure(g.from, p, g.over, this.unitAt()?.unit ?? null);
    else if (g.id) this.ev.drag(g.id, { x: p.x + g.dx, y: p.y + g.dy }, this.unitAt(g.id)?.unit ?? null, done);
  }

  private up(e: PointerEvent, cancelled = false) {
    const g = this.grab;
    if (!g || g.pointer !== e.pointerId) return;
    const far = g.moved || Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6;
    if (cancelled && far && g.id) { this.undrag(); return; }
    if (far && (g.id || g.from)) this.carry(e, true);
    else if (!far && !cancelled && !this.measuring) {
      this.aimAt(e);
      const p = this.groundAt();
      if (p) this.ev.tap(p, this.unitAt()?.unit ?? null);
    }
    this.drop();
  }

  private pointer() {
    const e = this.point;
    if (!e) return;
    this.point = null;
    const g = this.grab;
    if (g) {
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.moved = true;
      if (g.moved && (g.id || g.from)) this.carry(e, false);
      return;
    }
    if (e.buttons || e.pointerType === 'touch') return;
    this.aimAt(e);
    const m = this.unitAt();
    this.renderer.domElement.style.cursor = this.measuring ? 'crosshair' : this.onObjective() ? 'grab' : m ? (this.ev.canDrag(m.unit) ? 'grab' : 'pointer') : '';
    this.ev.hover(this.groundAt(), m?.unit ?? null, e.clientX, e.clientY);
  }

  /** The part of a unit's label, or of the signs above it, at this point of the page that can be explained. Labels let the pointer through to the table, so they have to be looked up. */
  partAt(x: number, y: number): HTMLElement | null {
    const over = (e: Element) => { const r = e.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
    for (const el of [...this.badges.values(), ...this.tags.values()]) if (el.style.visibility !== 'hidden' && over(el)) {
      const part = [...el.querySelectorAll<HTMLElement>('[data-hint]')].find(over);
      if (part) return part;
    }
    return null;
  }

  /** Page position of a point on the table. */
  screen(p: Pt): Pt {
    this.camera.updateMatrixWorld();
    const b = this.renderer.domElement.getBoundingClientRect(), v = new Vector3(p.x, this.under(p), p.y).project(this.camera);
    return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height };
  }

  // ---- Sound ----

  private surface(p: Pt) { const s = this.view?.state; return surfaceAt(s?.terrain ?? [], s?.map ?? '', p, BOARD); }
  /** How far to the left or right of the picture this is, so that it is heard from there. */
  private pan(p: Pt) { return Math.max(-0.7, Math.min(0.7, new Vector3(p.x, 0, p.y).project(this.camera).x * 0.6)); }
  /** The sound of a miniature or an objective being set down here. */
  setDown(p: Pt, gain = 0.8, delay = 0) { speaker.play(`thonk.${this.surface(p)}`, { gain, delay, pan: this.pan(p) }); }

  // ---- Drawing ----

  private touch() { this.dirty = true; this.renderer.shadowMap.needsUpdate = true; }

  /** Resolves once nothing is moving. */
  settled(): Promise<void> {
    return this.busy() ? new Promise(ok => this.waiting.push(ok)) : Promise.resolve();
  }
  private busy() { return [...this.minis.values()].some(m => m.move || m.dying) || this.flags.some(f => f.move); }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(STEP, (now - this.last) / 1000);
    this.last = now;
    this.pointer();
    this.steer(dt);
    this.animate(dt);
    this.dice.tick(dt);
    this.throb(now);
    this.run(now);
    this.brew(dt);
    this.watchOut(dt);
    if (!this.dirty) { this.slow = 0; return; }
    this.dirty = false;
    this.slow = dt > 0.045 ? this.slow + 1 : 0;
    if (this.slow > 8 && this.cut < 2) this.easeOff();
    this.peeps.draw(this.renderer, this.scene, this.yaw);
    this.renderer.render(this.scene, this.camera);
    this.placeTags();
  };

  /** Opens a window for each die that flies out of sight, and for enemy units that move there. */
  private watchOut(dt: number) {
    const pose = this.view?.marks.pose, units = new Map<string, Mini[]>(), thrown = this.dice.thrown;
    if (this.ev.foe !== null && !calm()) for (const m of this.minis.values()) {
      if (m.dying || m.stood) continue;
      if (!units.has(m.unit)) units.set(m.unit, []);
      units.get(m.unit)!.push(m);
    }
    const foes = [...units].filter(([id, l]) => (l.some(m => m.move || m.chase) || (pose?.unit === id && pose.held && pose.far)) && this.view?.state.units.find(u => u.id === id)?.owner === this.ev.foe);
    // Asking the page where everything is takes time, so not while nothing moves.
    if (!foes.length && !thrown.length && !this.peeps.busy) return;
    const { hide, over, block } = this.ev.covers(), page = this.renderer.domElement.getBoundingClientRect(), v = new Vector3();
    const inside = (b: Box, p: Pt, by = 0) => p.x > b.left + by && p.x < b.right - by && p.y > b.top + by && p.y < b.bottom - by;
    const where = (p: Vector3): Pt => {
      v.copy(p).applyMatrix4(this.camera.matrixWorldInverse);
      // Behind the player there is no place on the page, only a direction.
      if (v.z > -1) return { x: page.left + page.width / 2 + v.x * 1e4, y: page.top + page.height / 2 - v.y * 1e4 };
      const { x, y } = this.seen(p);
      return { x, y };
    };
    const seen = (p: Pt) => inside(page, p, 12) && !hide.some(b => inside(b, p));
    this.camera.updateMatrixWorld();
    const things: Thing[] = thrown.map((d, i) => {
      const p = d.position, at = where(p), size = d.scale.x, wide = size * this.seen(p).k;
      return { key: `die ${i}`, die: true, wide, seen: whole(at, wide, page, over), at, look: { x: p.x, z: p.z, top: p.y + size, r: size * (thrown.length > 1 ? 1.35 : 2.2) }, color: '#f0ede4' };
    });
    for (const [id, list] of foes) {
      const mid = list.reduce((a, m) => a.add(m.group.position), new Vector3()).divideScalar(list.length), top = Math.max(...list.map(m => m.group.position.y + m.tall));
      const spread = Math.max(...list.map(m => Math.hypot(m.group.position.x - mid.x, m.group.position.z - mid.z) + m.r));
      const shown = list.filter(m => seen(where(m.group.position))).length;
      things.push({ key: id, die: false, seen: shown * 2 >= list.length, at: where(mid), look: { x: mid.x, z: mid.z, top: top + 0.4, r: Math.min(8, Math.max(3, spread + 1)) }, color: SIDES[this.ev.foe!].rim });
    }
    const h = page.height, area = { left: page.left, top: page.top, right: page.right, bottom: page.top + h };
    if (this.peeps.update(dt, things, area, block)) this.touch();
  }

  /** On a slow device: first coarser shadows and pixels, then no shadows. */
  private easeOff() {
    this.slow = 0;
    this.cut++;
    this.renderer.setPixelRatio(Math.min(1, devicePixelRatio));
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    if (this.cut > 1) this.sun.castShadow = false;
    this.touch();
  }

  /** The slow pulse of the area where something may be placed. */
  private throb(now: number) {
    if (!this.glow) return;
    const m = this.glow.material as MeshBasicMaterial, a = this.pulse ? 0.25 + 0.12 * Math.sin(now / 480) : 0.2;
    if (Math.abs(m.opacity - a) < 0.004) return;
    m.opacity = a;
    this.dirty = true;
  }

  /** Draws the arrowheads from a shooter to its target. They fly in an arc, so buildings don't hide them. */
  private drawStream(f: Fight | null) {
    const mid = (id: string) => {
      const l = [...this.minis.values()].filter(m => m.unit === id && !m.dying), v = new Vector3();
      l.forEach(m => v.add(m.goal).add(new Vector3(0, m.tall * 0.6, 0)));
      return l.length ? v.divideScalar(l.length) : null;
    };
    const a = f && !f.melee ? mid(f.from) : null, b = f && !f.melee ? mid(f.to) : null, key = a && b ? JSON.stringify([f, a, b]) : '';
    if (key === this.streamKey) return;
    this.streamKey = key;
    if (this.stream) { const [h] = this.stream.heads; this.scene.remove(...this.stream.heads); h.geometry.dispose(); (h.material as MeshBasicMaterial).dispose(); this.stream = null; this.dirty = true; }
    if (!a || !b) return;
    const far = a.distanceTo(b), geo = new ConeGeometry(0.34, 0.95, 4).rotateX(Math.PI / 2);
    const paint = new MeshBasicMaterial({ color: '#ffcf5c', transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
    const heads = Array.from({ length: Math.max(2, Math.min(12, Math.round(far / 1.7))) }, () => { const m = new Mesh(geo, paint); m.renderOrder = 9; return m; });
    this.scene.add(...heads);
    this.stream = { heads, a, b, lift: 0.8 + far * 0.14 };
  }
  private run(now: number) {
    const s = this.stream;
    if (!s) return;
    const n = s.heads.length, on = calm() || weak() ? 0.5 : (now / 260) % 1;
    const at = (k: number) => { const v = new Vector3().lerpVectors(s.a, s.b, k); v.y += s.lift * 4 * k * (1 - k); return v; };
    s.heads.forEach((m, i) => {
      const k = (i + on) / n;
      m.position.copy(at(k));
      m.lookAt(at(k + 0.02));
      // They grow out of the shooter and into the target, so none pops in or out.
      m.scale.setScalar(Math.min(1, k * 7, (1 - k) * 7) * (0.75 + 0.45 * k));
    });
    this.dirty = true;
  }

  // ---- Spells ----

  private spots(id: string): Spot[] {
    return [...this.minis.values()].filter(m => m.unit === id && !m.dying && !m.flight).map(m => { const { x, y, z } = m.group.position; return { x, y, z, r: m.r, tall: m.tall }; });
  }
  /** Sparks rise from a unit for as long as its player is thinking of a spell. */
  private brew(dt: number) {
    const m = this.view?.marks.magic;
    if (this.sparks.tick(dt, m ? this.spots(m.unit) : [], m?.tint ?? '')) this.dirty = true;
  }
  /** Sparks burst out of a unit that casts a spell of this color. */
  cast(id: string, tint: string) { this.sparks.burst(this.spots(id), tint); this.dirty = true; }

  private animate(dt: number) {
    let moving = false;
    for (const [k, m] of this.minis) {
      const g = m.group;
      if (m.flight) { moving = true; if (this.runOff(m, dt)) { this.scene.remove(g); this.minis.delete(k); } continue; }
      if (m.dying) {
        // Tips over, lies there for a moment, then sinks away.
        m.dying += dt / (calm() ? 0.01 : 1);
        const a = Math.min(1, m.dying / 0.35), at = { x: m.goal.x, y: m.goal.z };
        if (a === 1 && g.rotation.z < 1.5) speaker.play(`topple.${this.surface(at)}`, { gain: 0.7, pan: this.pan(at) });
        g.rotation.z = a * a * 1.5;
        g.position.y = m.goal.y + 0.25 * a - Math.max(0, m.dying - 0.7) * 6;
        moving = true;
        if (m.dying > 1.1) { this.scene.remove(g); this.minis.delete(k); }
        continue;
      }
      // Lies where the dice left it, until it is put back.
      if (m.stood) continue;
      if (m.move) {
        const v = m.move;
        v.t = Math.min(1, v.t + dt / v.dur);
        // Below zero it waits for its turn at a door.
        const k = Math.max(0, v.t), e = k * k * (3 - 2 * k);
        let left = e * v.dur, i = 1;
        for (; i < v.path.length - 1 && left > v.legs[i - 1].time; i++) left -= v.legs[i - 1].time;
        const leg = v.legs[i - 1];
        g.position.lerpVectors(v.path[i - 1], v.path[i], Math.min(1, left / (leg.time || 1)));
        g.position.y += v.lift * Math.sin(Math.PI * Math.min(1, e));
        // The first two make enough noise for a whole squad.
        if (v.foot && m.index < 2 && v.t < 1 && e * v.dur > v.next) {
          const top = leg.climb, at = top ? { x: top.x, y: top.z } : { x: g.position.x, y: g.position.z }, on = this.surface(at);
          v.next = e * v.dur + (top ? RUNG_TIME : v.stride);
          // Containers have steel rungs, everything else wooden ones.
          speaker.play(top ? `climb.${on === 'metal' ? 'metal' : 'wood'}` : `step.${on}`, { gain: m.index ? 0.45 : 0.8, pan: this.pan(at) });
        }
        if (v.t === 1) { m.move = null; g.position.copy(m.goal); this.setDown({ x: m.goal.x, y: m.goal.z }, m.index ? 0.3 : 0.8, m.index * 0.035); }
        moving = true;
      }
      if (m.chase) {
        g.position.lerp(m.goal, 1 - Math.exp(-dt * 14));
        if (g.position.distanceTo(m.goal) < 0.01) { g.position.copy(m.goal); m.chase = false; }
        moving = true;
      }
      // Somebody else has pushed the objective that it stands on.
      else if (g.position.y !== m.goal.y) { const d = m.goal.y - g.position.y; g.position.y = Math.abs(d) < 0.003 || calm() ? m.goal.y : g.position.y + d * Math.min(1, dt * 9); moving = true; }
      // Upright on its way, and in the end it settles on what is below it.
      if (leanTo(g, m.move && m.move.t < 0.9 ? FLAT : m.lie, calm() ? 1 : Math.min(1, dt * 12))) moving = true;
      const d = wrap(m.turn - g.rotation.y);
      if (Math.abs(d) > 0.004) { g.rotation.y += d * Math.min(1, dt * 9); moving = true; }
    }
    // Once they are gone, the objectives go back to their places.
    if (this.leaving && this.view && ![...this.minis.values()].some(m => m.move)) this.sync(this.view.state, this.view.marks);
    if (this.animateFlags(dt)) moving = true;
    if (this.scenery.grow(dt)) moving = true;
    for (const t of [...this.trails]) {
      t.life -= dt;
      (t.mesh.material as MeshBasicMaterial).opacity = Math.max(0, Math.min(0.75, t.life / 1.5));
      this.dirty = true;
      if (t.life <= 0) this.endTrail(t);
    }
    if (moving) this.touch();
    if (this.waiting.length && !this.busy()) this.waiting.splice(0).forEach(f => f());
  }
  /** One moment of a miniature being walked off the table. Returns true once it is out of the picture. */
  private runOff(m: Mini, dt: number): boolean {
    const f = m.flight!, g = m.group, was = Math.floor(f.n), at = m.goal;
    f.n += dt * HOPS;
    if (f.n < 0) return false;
    at.x += f.x * dt;
    at.z += f.z * dt;
    const p = { x: at.x, y: at.z }, past = Math.max(-at.x, at.x - BOARD, -at.z, at.z - BOARD), ground = past < 0 ? this.scenery.stand(p, m.r, m.inside, m.floor) : 0;
    // Up and down whatever is in the way, without a jolt. At the end the hand takes it away.
    at.y += (ground - at.y) * (1 - Math.exp(-dt * 14));
    const off = Math.max(0, past - AWAY);
    g.position.set(at.x, at.y + off * 1.5, at.z);
    g.scale.setScalar(Math.max(0.001, 1 - off / 4));
    hold(g, f.n, f.turn, Math.min(0.5, m.tall * 0.3));
    if (Math.floor(f.n) > was && m.index < 2) speaker.play(`step.${this.surface(p)}`, { gain: m.index ? 0.45 : 0.8, pan: this.pan(p) });
    const v = g.position.clone().project(this.camera);
    return off >= 4 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.2;
  }
  /** Which way a unit runs: over its own edge or a side, whichever is nearest. */
  private flight(m: Mini, owner: Player) {
    const { x, z } = m.goal, home = owner ? z : BOARD - z, side = Math.min(x, BOARD - x), way = home <= side ? { x: 0, z: owner ? -1 : 1 } : { x: x < BOARD / 2 ? -1 : 1, z: 0 };
    return { x: way.x * DASH, z: way.z * DASH, turn: Math.atan2(way.x, way.z) };
  }
  private endTrail(t: { mesh: Mesh }) {
    this.scene.remove(t.mesh);
    t.mesh.geometry.dispose();
    (t.mesh.material as MeshBasicMaterial).dispose();
    this.trails = this.trails.filter(x => x !== t);
  }

  private makeMini(u: Unit, index: number): Mini {
    const s = this.shared, r = baseRadius(u.def), group = new Group();
    const { geo, size } = look(u.def, u.owner, index);
    const rim = new Mesh(s.base, this.rim[u.owner ? 1 : 0]), top = new Mesh(s.top, this.earth);
    rim.scale.set(r, 1, r); top.scale.set(r, 1, r);
    const body = geo ? new Mesh(geo, PAINTED) : new Mesh(s.pawn, this.rim[u.owner ? 1 : 0]);
    body.scale.setScalar(size);
    body.position.y = 0.13;
    // A little variety, so a squad doesn't look stamped out.
    body.rotation.y = index ? ((index * 37) % 11) / 11 - 0.5 : 0;
    const tall = (geo ? geo.boundingBox?.max.y ?? 1.35 : 1.25) * size + 0.13;
    const hit = new Mesh(s.hit);
    hit.scale.set(r * 1.05, tall, r * 1.05);
    hit.visible = false;
    rim.castShadow = body.castShadow = rim.receiveShadow = top.receiveShadow = body.receiveShadow = true;
    group.add(rim, top, body, hit);
    group.userData = { hit, top, body: geo ? body : null };
    group.rotation.y = u.owner ? 0 : Math.PI;
    this.scene.add(group);
    return { group, unit: u.id, index, r, tall, goal: new Vector3(), turn: group.rotation.y, lie: FLAT, inside: null, floor: 0, move: null, dying: 0, flight: null, chase: false, stood: null };
  }

  /** Units not on the board yet stand on the shelf at their own side. */
  private shelf(s: GameState): Map<string, Pt[]> {
    const out = new Map<string, Pt[]>();
    for (const p of [0, 1] as Player[]) {
      const list = s.units.filter(u => u.owner === p && (u.status === 'waiting' || u.status === 'reserve'));
      const wide = list.map(u => { const f = formation({ x: 0, y: 0 }, u.def.models, baseRadius(u.def)); const x = f.map(k => k.x), r = baseRadius(u.def); return { u, f, lo: Math.min(...x) - r, hi: Math.max(...x) + r }; });
      const total = wide.reduce((a, w) => a + w.hi - w.lo, 0), room = 32, gap = Math.max(0.3, Math.min(4.5, (room - total) / Math.max(1, wide.length - 1)));
      let x = (BOARD - total - gap * (wide.length - 1)) / 2;
      const z = p ? -FRAME - SIDE / 2 : BOARD + FRAME + SIDE / 2;
      for (const w of wide) {
        const mid = w.f.reduce((a, k) => a + k.y, 0) / w.f.length;
        out.set(w.u.id, w.f.map(k => ({ x: x - w.lo + k.x, y: z + k.y - mid })));
        x += w.hi - w.lo + gap;
      }
    }
    return out;
  }

  private placeOf(state: GameState, marks: Marks, u: Unit, shelf: Map<string, Pt[]>): Place {
    const pose = marks.pose?.unit === u.id ? marks.pose : null, away = u.status !== 'board', stray = pose ? null : marks.astray.get(u.id) ?? null;
    const placing = !!pose && (away || state.phase === 'deploy'), end = pose?.lanes?.[0]?.at(-1), there = !pose ? u : end && end.x === pose.to.x && end.y === pose.to.y && pose.lanes!.length === u.models.length ? arrived(u, pose) : standing(state, placing ? fresh(u, pose.to) : u, pose.to, pose.into, pose.floor);
    const at: Pt[] = stray ? formation(stray, u.def.models, baseRadius(u.def)) : pose ? there.models : away ? shelf.get(u.id) ?? [] : u.models;
    return { at, pose, stray, away, inside: away && !pose ? null : there.inside ?? null, floor: there.floor ?? 0 };
  }

  /**
   * Works out how the objectives lie, and which plants have to go. Whoever is in a player's hand passes over them as if they weren't there, and everybody else stands
   * on them, so they make room. They also wait for those on their way out.
   */
  private makeWay(s: GameState, k: Marks, first: boolean) {
    const list: Pt[] = k.objective ? [...s.objectives, k.objective] : s.objectives, near: Stander[] = [], start: Stander[] = [];
    const busy = (p: Pt) => list.some(o => dist(o, p) < 4) || s.terrain.some(t => t.kind === 'woods' && dist(t, p) < num(t.hw) + 3);
    this.leaving = false;
    for (const u of s.units) {
      const { at, pose, stray, away, inside } = this.places.get(u.id)!, r = baseRadius(u.def);
      // Until it has really moved, its old place among the plants stays free as well.
      if (pose && !away && u.inside === undefined) u.models.forEach((p, i) => start.push({ x: num(p.x), y: num(p.y), r, ...sizeOf(u, i) }));
      if (pose?.held || (away && !pose && !stray)) continue;
      at.forEach((p, i) => {
        const size = sizeOf(u, i), m = this.minis.get(`${u.id}/${i}`), now = m && !m.dying && !m.stood && { x: m.group.position.x, y: m.group.position.z };
        if (inside === null) near.push({ x: num(p.x), y: num(p.y), r, ...size });
        if (first || calm() || !now || dist(now, p) < 0.3 || !busy(now)) return;
        near.push({ ...now, r, ...size });
        this.leaving = true;
      });
    }
    this.scenery.part([...near, ...start], first || calm());
    const lies = list.map((o, i): Table['lies'][number] => {
      const at = { x: num(o.x), y: num(o.y) }, high = this.scenery.surface(at), own = near.filter(m => dist(m, at) < 4 && Math.abs(this.scenery.surface(m) - high) < 1.2), key = JSON.stringify([at, own.map(m => [m.x, m.y, m.r, m.tall, m.wide])]);
      if (this.lies[i]?.key === key) return this.lies[i];
      const lie = makeRoom(at, this.side ? 1 : -1, own, p => flagFits(s, p) && Math.abs(this.scenery.surface(p) - high) < 0.4), spot = { x: at.x + lie.dx, y: at.y + lie.dy };
      return { key, at: spot, lie, rest: this.scenery.rest(spot, FLAG, null, 0, undefined, 0.1) };
    });
    if (lies.length !== this.lies.length || lies.some((l, i) => l !== this.lies[i])) this.rests.clear();
    this.lies = lies;
  }
  /** How a base lies at this spot, on the scenery and on objectives. */
  private restAt(p: Pt, r: number, inside: number | null, floor: number): Rest {
    const key = [p.x, p.y, r, inside, floor].join();
    let out = this.rests.get(key);
    if (!out) {
      const near = this.lies.filter(l => dist(l.at, p) < r + FLAG);
      out = this.scenery.rest({ x: num(p.x), y: num(p.y) }, r, inside, floor, q => near.reduce((h, l) => (dist(l.at, q) < FLAG - 0.02 ? Math.max(h, l.rest.h + PUCK + l.rest.ax * (q.x - l.at.x) + l.rest.ay * (q.y - l.at.y)) : h), 0));
      if (this.rests.size > 500) this.rests.clear();
      this.rests.set(key, out);
    }
    return out;
  }

  /** Brings the table in line with the game. Models walk or are lifted to their new places. */
  sync(state: GameState, marks: Marks) {
    const before = this.view?.state, first = !before || !this.minis.size;
    this.view = { state, marks };
    const shelf = this.shelf(state), live = new Set<string>(), quick = calm(), holding = marks.pose?.held ? marks.pose.unit : null, dropped = this.lifted;
    if (holding && holding !== this.lifted) speaker.play('slup', { pan: this.pan(marks.pose!.to) });
    this.lifted = holding;
    this.trails.forEach(t => { if (before !== state) t.life = Math.min(t.life, 1); });
    this.places = new Map(state.units.map(u => [u.id, this.placeOf(state, marks, u, shelf)]));
    this.makeWay(state, marks, first);
    for (const u of state.units) {
      const { at, pose, stray, away, inside, floor } = this.places.get(u.id)!;
      const home = u.status === 'board' ? u.models : shelf.get(u.id) ?? [];
      const a = home[0];
      const face = marks.aim?.unit === u.id ? marks.aim.at : null;
      const lead = this.minis.get(`${u.id}/0`), was = lead && { x: lead.goal.x, y: lead.goal.z };
      const step = was && at[0] ? Math.max(dist(was, at[0]), inside === null || lead.inside !== inside || lead.floor === floor ? 0 : LEVEL) : 0;
      const walks = !!lead && state.phase !== 'deploy' && u.status === 'board' && step > 1 && !!(pose ? pose.walk : before !== state && before?.units.find(k => k.id === u.id)?.status === 'board');
      if (walks) this.trail(pose?.route && pose.route.length > 1 ? pose.route : [was!, at[0]], u.owner);
      at.forEach((p, i) => {
        const key = `${u.id}/${i}`;
        live.add(key);
        let m = this.minis.get(key);
        const fresh = !m;
        if (m?.dying) { this.scene.remove(m.group); m = undefined; }
        if (!m) this.minis.set(key, m = this.makeMini(u, i));
        m.group.userData.top.material = u.activated && u.status === 'board' ? this.tired : this.earth;
        // Units that have had their turn go dull, so the ones left stand out.
        if (m.group.userData.body) m.group.userData.body.material = u.activated && u.status === 'board' ? SPENT : PAINTED;
        const off = away && !pose && !stray, held = !!pose?.held && inside === null;
        // In a hand it passes over everything low as if it weren't there.
        m.lie = off || held ? FLAT : this.restAt(p, m.r, inside, floor);
        const goal = new Vector3(num(p.x), off ? -0.1 : held ? this.scenery.stand(p, m.r, inside, floor) + 0.7 : m.lie.h, num(p.y));
        m.inside = inside;
        m.floor = floor;
        if (face && dist(face, p) > 0.3) m.turn = Math.atan2(face.x - p.x, face.y - p.y);
        else if (state.phase === 'deploy') m.turn = u.owner ? 0 : Math.PI;
        else if (!off && was && step > 0.4 && !pose?.held) m.turn = Math.atan2(at[0].x - was.x, at[0].y - was.y);
        else if (off) m.turn = u.owner ? 0 : Math.PI;
        if (goal.distanceTo(m.goal) < 0.01 && !fresh) return;
        // The objective under it has moved, not the unit.
        if (!fresh && !first && !held && dropped !== u.id && Math.hypot(goal.x - m.goal.x, goal.z - m.goal.z) < 0.01 && Math.abs(goal.y - m.goal.y) < 0.5) { m.goal.copy(goal); m.move?.path.at(-1)!.copy(goal); return; }
        // The stairs and the ladder, while the player is still deciding where to go.
        const hop = !!pose && !pose.walk && Math.abs(goal.y - m.goal.y) > 1 && Math.hypot(goal.x - m.goal.x, goal.z - m.goal.z) < 1.5;
        m.goal.copy(goal);
        m.chase = !!pose?.held && !!pose.far && !first && !fresh && !quick;
        if (m.chase) { m.move = null; return; }
        if (first || fresh || quick || hop || pose?.held) {
          m.move = null;
          m.group.position.copy(goal);
          leanTo(m.group, m.lie);
          if (first) m.group.rotation.y = m.turn;
          else if (quick && !fresh && !pose?.held && !i) this.setDown(p);
          return;
        }
        // Follow the measured route when there is one. Otherwise lift the model over whatever is in the way.
        const now = m.group.position.clone(), route = pose?.route, lane = pose?.lanes?.[i];
        let path = [now, goal], lift = 0.35;
        // Let go of by hand, it only has to be set down.
        if (lane) { path = this.lane(lane, now, goal, m, !!pose!.walk && !unitHas(u, 'Flying')); lift = 0.1; }
        else if (route && route.length > 2 && a && Math.hypot(now.x - goal.x, now.z - goal.z) > 1.5) path = [now, ...route.slice(1, -1).map(q => { const k = { x: q.x + home[i].x - a.x, y: q.y + home[i].y - a.y }; return new Vector3(k.x, this.scenery.stand(k, m!.r), k.y); }), goal];
        else for (let k = 0; k <= 12; k++) {
          const q = now.clone().lerp(goal, k / 12);
          lift = Math.max(lift, this.scenery.clearance({ x: q.x, y: q.z }) + 0.4 - q.y);
        }
        // On foot along a known route, it climbs what is in the way. Without a route it leaps a gap.
        const leap = !!pose?.walk && !route, len = path.slice(1).reduce((s, q, k) => s + q.distanceTo(path[k]), 0), pace = (len < 1 ? 0.25 : Math.min(1.7, 0.35 + len * 0.085)) / (len || 1);
        if (pose?.walk && route && !lane && !unitHas(u, 'Flying')) { path = steps(path, (x, z) => this.scenery.stand({ x, y: z }, m!.r)); lift = 0.2; }
        if (leap) lift = Math.max(lift, 1);
        const parts = legs(path, pace), stride = STRIDE * pace;
        // At a door they queue.
        m.move = { path, legs: parts, t: lane ? -0.16 * i : 0, dur: parts.reduce((s, l) => s + l.time, 0) || 0.01, lift: len < 1 ? 0.1 : lift, foot: walks && !leap, next: stride * (0.3 + 0.35 * i), stride };
        // Moved without its route being shown, it still has to get up there.
        if (walks && !pose && i < 2 && goal.y - now.y > STEEP) for (let k = 0; k < 4; k++) speaker.play(`climb.${this.surface(p) === 'metal' ? 'metal' : 'wood'}`, { gain: i ? 0.45 : 0.8, pan: this.pan(p), delay: 0.15 + k * RUNG_TIME + i * 0.07 });
      });
    }
    const gone = [...this.minis].filter(([k, m]) => !live.has(k) && !m.dying).map(([, m]) => m), ways = new Map<string, ReturnType<Table['flight']>>();
    for (const m of gone) {
      m.dying = 0.001;
      m.move = null;
      // It falls over its own side.
      m.group.rotation.set(0, m.group.rotation.y, 0, 'XYZ');
      if (quick || !marks.fled?.has(m.unit)) continue;
      // The whole unit goes the same way.
      if (!ways.has(m.unit)) ways.set(m.unit, this.flight(m, state.units.find(u => u.id === m.unit)?.owner ?? 0));
      m.flight = { ...ways.get(m.unit)!, n: -m.index * 0.6 };
    }
    const f = marks.fight;
    for (const m of this.minis.values()) this.outlines.set(m.group, (f && (m.unit === f.from || m.unit === f.to)) || marks.signs?.has(m.unit) ? (state.units.find(u => u.id === m.unit)?.owner ? 1 : 0) : null);
    // The highest floor with somebody on it is the one to look at, unless a unit is on its way to another.
    const open = new Map<number, number>();
    for (const u of state.units) if (u.status === 'board' && u.inside !== undefined) open.set(u.inside, Math.max(open.get(u.inside) ?? 0, num(u.floor)));
    if (marks.pose?.into !== undefined) open.set(marks.pose.into, num(marks.pose.floor));
    this.scenery.open(open);
    this.drawStream(f);
    this.drawObjectives(state, marks, first);
    this.drawMarks(state, marks);
    this.touch();
  }

  /** One model's way through a building. Outside it climbs what is in the way, and inside it walks on the floors and stairs. */
  private lane(l: Step[], now: Vector3, goal: Vector3, m: Mini, climbs: boolean): Vector3[] {
    const high = (x: number, z: number) => this.scenery.stand({ x, y: z }, m.r), last = l.length - 1, out = [now];
    for (let i = 1; i <= last; i++) {
      const p = l[i], to = i === last ? goal : new Vector3(num(p.x), p.h === undefined ? high(p.x, p.y) : FLOOR + num(p.h), num(p.y));
      if (climbs && p.h === undefined && l[i - 1].h === undefined) out.push(...steps([out[out.length - 1], to], high).slice(1)); else out.push(to);
    }
    return out;
  }

  /** The next state is an earlier one, so everything goes to its place at once instead of walking there. */
  rewind() { this.view = null; }

  /** Puts a unit back where it started, at once, so that its move can be played out from there. */
  putBack(id: string, at: Pt[], inside?: number, floor = 0) {
    at.forEach((p, i) => {
      const m = this.minis.get(`${id}/${i}`);
      if (!m) return;
      m.move = null;
      m.chase = false;
      m.inside = inside ?? null;
      m.floor = floor;
      m.lie = this.restAt(p, m.r, inside ?? null, floor);
      m.goal.set(num(p.x), m.lie.h, num(p.y));
      m.group.position.copy(m.goal);
      leanTo(m.group, m.lie);
    });
    this.touch();
  }

  /** Shows where a unit came from after someone else moved it. */
  private trail(line: Step[], owner: Player) {
    if (calm()) return;
    const mesh = this.ribbon(line, 0.16, SIDES[owner ? 1 : 0].rim, { dash: 0.5, opacity: 0.75, xray: true });
    this.scene.add(mesh);
    this.trails.push({ mesh, life: 3.5 });
  }

  /** Where an objective stands before it is placed: beside the board, to the left of whoever looks at it. */
  private beside(i: number): Pt {
    const x = -FRAME - SIDE / 2, y = BOARD / 2 + (i - (FLAGS - 1) / 2) * APART;
    return this.side ? { x: BOARD - x, y: BOARD - y } : { x, y };
  }
  /** Brings the objectives in line with the game. Whoever moves one, it is seen to go there. Only this player's own hand is followed at once. */
  private drawObjectives(s: GameState, k: Marks, first: boolean) {
    const setup = s.phase === 'objectives', done = s.objectives.length, all = setup ? Math.max(done, Math.min(FLAGS, num(s.objectivesTotal))) : done;
    this.ledge.visible = setup;
    for (const f of this.flags.splice(all)) this.discard(f);
    for (let i = 0; i < all; i++) {
      const o = s.objectives[i], next = i === done ? k.objective : null, at = o ?? next, owner = o?.owner ?? null;
      const home = at ?? this.beside(i + Math.floor((FLAGS - all) / 2)), held = next ? k.carried : null, on = at ? this.lies[i] : null, spot = on?.at ?? home;
      const goal = new Vector3(num(spot.x), !on ? -0.1 : held ? this.scenery.stand(spot, FLAG) : on.rest.h, num(spot.y)), lie = on && !held ? on.rest : FLAT, turn = on?.lie.turn ?? 0;
      // Beside the board they are all alike. Each gets its number as it is taken.
      const look = `${at ? i + 1 : 0} ${owner}`, offer = k.offer && !at;
      let f = this.flags[i];
      const fresh = !f;
      if (!f) this.flags[i] = f = { group: new Group(), goal: goal.clone(), look: '', home, turn, lie, move: null, chase: false, placed: false };
      if (f.look !== look) { this.dress(f, at ? i + 1 : 0, owner); f.look = look; }
      f.group.userData.halo.visible = offer;
      // Pushed aside, it slides. Only one that is given another place is picked up.
      const pushed = f.home.x === home.x && f.home.y === home.y && goal.distanceTo(f.goal) < 2.5;
      Object.assign(f, { home: { x: home.x, y: home.y }, turn, lie });
      if (fresh || first) { leanTo(f.group, lie); f.group.rotation.y = turn; f.goal.copy(goal); f.group.position.copy(goal); f.move = null; f.chase = f.placed = false; f.group.userData.down = !!o; continue; }
      if (o && !f.group.userData.down) f.placed = true;
      f.group.userData.down = !!o;
      if (pushed) f.goal.copy(goal);
      else if (goal.distanceTo(f.goal) > 0.01) {
        f.goal.copy(goal);
        const now = f.group.position, len = now.distanceTo(goal);
        f.move = null;
        f.chase = held === 'there' && !calm();
        if (held === 'here' || calm() || len < 0.05) now.copy(goal);
        else if (!f.chase) {
          let lift = 0.6;
          for (let n = 0; n <= 12; n++) { const q = now.clone().lerp(goal, n / 12); lift = Math.max(lift, this.scenery.clearance({ x: q.x, y: q.z }) + 0.4 - q.y); }
          f.move = { from: now.clone(), t: 0, dur: Math.min(1.5, 0.3 + len * 0.04), lift };
        }
      }
      if (f.placed && !f.move && !f.chase) this.land(f);
    }
    this.drawRings();
  }
  private land(f: Flag) {
    this.setDown({ x: f.goal.x, y: f.goal.z }, f.placed ? 0.8 : 0.5);
    f.placed = false;
  }
  private animateFlags(dt: number): boolean {
    const k = calm() ? 1 : 1 - Math.exp(-dt * 9);
    let moving = false, landed = false;
    for (const f of this.flags) {
      const at = f.group.position;
      if (f.move) {
        const v = f.move, t = v.t = Math.min(1, v.t + dt / v.dur), e = t * t * (3 - 2 * t);
        at.lerpVectors(v.from, f.goal, e);
        at.y += v.lift * Math.sin(Math.PI * e);
        if (t === 1) { f.move = null; at.copy(f.goal); this.land(f); landed = true; }
        moving = true;
      } else if (f.chase) {
        at.lerp(f.goal, 1 - Math.exp(-dt * 14));
        if (at.distanceTo(f.goal) < 0.02) { at.copy(f.goal); f.chase = false; landed = true; if (f.placed) this.land(f); }
        moving = true;
      } else if (at.distanceTo(f.goal) > 0) {
        if (calm() || at.distanceTo(f.goal) < 0.004) at.copy(f.goal); else at.lerp(f.goal, k);
        moving = true;
      }
      const d = wrap(f.turn - f.group.rotation.y);
      if (Math.abs(d) > 0.003) { f.group.rotation.y += d * k; moving = true; }
      if (leanTo(f.group, f.lie, k)) moving = true;
    }
    if (landed) this.drawRings();
    return moving;
  }
  /** The 3" around each objective, once it stands still. It is measured from where the rules have it, even if the marker was pushed aside. */
  private drawRings() {
    const s = this.view!.state, list = this.flags.flatMap((f, i) => {
      const o = s.objectives[i];
      return f.move || f.chase || !f.look || f.look.startsWith('0') ? [] : [{ at: f.home, color: !o || o.owner === null ? '#efe6cd' : SIDES[o.owner ? 1 : 0].rim }];
    }), key = JSON.stringify(list);
    if (key === this.ringKey) return;
    this.ringKey = key;
    this.free(this.tokens);
    for (const r of list) this.tokens.add(this.ribbon(this.circle(r.at, 3), 0.12, r.color, { dash: 0.6, opacity: 0.8 }));
  }
  private discard(f: Flag) { this.free(f.group); this.scene.remove(f.group); }
  /** Builds a flag with this number, or a blank one for 0, in its owner's colour. */
  private dress(f: Flag, n: number, owner: Player | null) {
    const s = this.shared, g = f.group, color = owner === null ? '#efe6cd' : SIDES[owner ? 1 : 0].rim;
    this.free(g);
    const metal = new MeshStandardMaterial({ color: '#c9b27a', roughness: 0.45, metalness: 0.4 });
    const pole = new Mesh(s.pole, metal), puck = new Mesh(s.puck, metal);
    const cloth = new Mesh(s.flag, new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, side: DoubleSide, roughness: 0.9 }));
    const disc = new Mesh(s.disc, new MeshStandardMaterial({ map: numberDisc(n, owner === null ? '#efe6cd' : owner ? '#8fd0e8' : '#f0a08c'), roughness: 0.8 }));
    cloth.position.set(0.58, 2.2, 0);
    pole.position.z = cloth.position.z = this.side ? 0.6 : -0.6;
    if (this.side) disc.rotation.y = Math.PI;
    pole.castShadow = cloth.castShadow = puck.castShadow = true;
    const halo = new Mesh(new RingGeometry(FLAG + 0.12, FLAG + 0.3, 40).rotateX(-Math.PI / 2).translate(0, 0.08, 0), new MeshBasicMaterial({ color: RING.can, toneMapped: false }));
    g.add(puck, disc, pole, cloth, halo);
    g.userData.halo = halo;
    this.scene.add(g);
  }

  private circle(at: Pt, r: number): Pt[] {
    const n = Math.max(28, Math.round(r * 9));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: at.x + Math.cos((i / n) * 2 * Math.PI) * r, y: at.y + Math.sin((i / n) * 2 * Math.PI) * r }));
  }

  /** A flat strip along a line that lies on whatever is below it. Parts off the board are left out. */
  private ribbon(line: Step[], width: number, color: string, o: { dash?: number; opacity?: number; xray?: boolean; taut?: boolean; over?: boolean } = {}): Mesh {
    const pts: Step[] = [];
    line.forEach((p, i) => {
      if (!i) { pts.push(p); return; }
      const a = line[i - 1], n = Math.max(1, Math.ceil(dist(a, p) / 0.2));
      // Through a window it goes straight from the ground to the floor, not over the roof in between.
      const known = a.h !== undefined || p.h !== undefined, level = (q: Step) => (known ? q.h ?? this.scenery.surface(q) - FLOOR : undefined), from = level(a), to = level(p);
      for (let k = 1; k <= n; k++) pts.push({ x: a.x + ((p.x - a.x) * k) / n, y: a.y + ((p.y - a.y) * k) / n, ...(from === undefined ? {} : { h: from + ((to! - from) * k) / n }) });
    });
    const pos: number[] = [], index: number[] = [];
    let run = 0;
    const ends = [line[0], line[line.length - 1]], all = dist(ends[0], ends[1]) || 1;
    const high = o.taut ? (p: Pt) => { const k = dist(ends[0], p) / all; return this.scenery.surface(ends[0]) * (1 - k) + this.scenery.surface(ends[1]) * k + 0.4; } : (p: Step) => (p.h === undefined ? this.scenery.surface(p) : FLOOR + num(p.h)) + 0.07;
    const inside = (p: Pt) => p.x >= -0.01 && p.y >= -0.01 && p.x <= BOARD + 0.01 && p.y <= BOARD + 0.01;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], l = dist(a, b);
      run += l;
      if (!l || !inside(a) || !inside(b) || (o.dash && Math.floor(run / o.dash) % 2)) continue;
      const nx = (-(b.y - a.y) / l) * width / 2, nz = ((b.x - a.x) / l) * width / 2, k = pos.length / 3;
      for (const [p, sgn] of [[a, 1], [a, -1], [b, 1], [b, -1]] as [Pt, number][]) pos.push(p.x + nx * sgn, high(p), p.y + nz * sgn);
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const m = this.flat(pos, index, color, o.opacity ?? 0.95, !!o.xray);
    if (o.over) m.renderOrder = 6;
    return m;
  }
  private flat(pos: number[], index: number[], color: string, opacity: number, xray: boolean): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(index);
    const m = new Mesh(g, new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false, depthTest: !xray, toneMapped: false }));
    m.renderOrder = xray ? 5 : 2;
    m.frustumCulled = false;
    return m;
  }

  private free(g: Group) {
    const keep = new Set<unknown>(Object.values(this.shared));
    g.traverse(o => {
      if (!(o instanceof Mesh)) return;
      if (!keep.has(o.geometry)) o.geometry.dispose();
      const m = o.material as MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
    });
    g.clear();
  }
  private clearMarks() { this.free(this.marks); this.free(this.tokens); this.flags.splice(0).forEach(f => this.discard(f)); this.trails.slice().forEach(t => this.endTrail(t)); }

  private drawMarks(s: GameState, k: Marks) {
    this.free(this.marks);
    this.drawGlow(k.glow);
    const add = (...m: Mesh[]) => this.marks.add(...m);
    if (k.zones) zonesOf(s).forEach((list, p) => list.forEach(z => {
      // Between the bases of woods (0.03) and the lines on the ground (0.07): in one plane they would flicker.
      add(this.flat(z.flatMap(q => [q.x, 0.05, q.y]), ShapeUtils.triangulateShape(z.map(q => new Vector2(q.x, q.y)), []).flat(), SIDES[p].rim, 0.2, false));
      for (const line of fronts(z)) add(this.ribbon(line, 0.14, SIDES[p].rim, { opacity: 0.8 }));
    }));
    for (const r of k.reach) add(this.cells(r.at, r.color, 0.3, r.floor));
    for (const d of k.doors) {
      // A mat in front of the door, with an arrow on it that points in.
      const at = (out: number, side: number) => { const p = { x: d.x + d.nx * out - d.ny * side, y: d.y + d.ny * out + d.nx * side }; return [p.x, this.scenery.surface(p) + 0.06, p.y]; };
      add(this.flat([...at(0.15, -0.6), ...at(0.15, 0.6), ...at(1.45, 0.6), ...at(1.45, -0.6)], [0, 1, 2, 0, 2, 3], '#ffc53d', 0.55, false));
      add(this.flat([...at(0.3, 0), ...at(0.95, 0.42), ...at(0.95, -0.42)].map((v, i) => (i % 3 === 1 ? v + 0.02 : v)), [0, 1, 2], '#2a2118', 0.9, false));
    }
    for (const c of k.circles) add(this.ribbon(this.circle(c.at, c.r), 0.14, c.color, { dash: 0.7, opacity: 0.9 }));
    for (const u of s.units) {
      const pose = k.pose?.unit === u.id ? k.pose : null, ring = k.rings.get(u.id), r = baseRadius(u.def);
      // The spot a unit is leaving stays marked while its models are somewhere else.
      if (pose && u.status === 'board') for (const m of u.models) add(this.ribbon(this.circle(m, r).map(p => (u.inside === undefined ? p : { ...p, h: heightOf(s.terrain[u.inside], num(u.floor)) })), 0.1, SIDES[u.owner ? 1 : 0].rim, { opacity: 0.9 }));
      const bad = pose ? pose.bad : k.astray.has(u.id);
      if (!ring && !bad) continue;
      for (const m of this.minis.values()) {
        if (m.unit !== u.id || m.dying) continue;
        const color = bad ? '#ff3b2f' : RING[ring ?? 'sel'], wide = ring === 'can' ? 0.1 : 0.2;
        // Drawn twice: solid where visible, faint through walls, so nobody gets lost behind a building.
        add(this.halo(m, r + 0.12 + wide / 2, wide, color, 1, false), this.halo(m, r + 0.12 + wide / 2, wide, color, 0.3, true));
      }
    }
    const t = k.tape;
    if (t) {
      const color = t.bad ? '#ff5a3c' : '#ffd84a';
      add(this.ribbon(t.pts, 0.34, '#1a1e25', { xray: true, opacity: 0.6, taut: t.taut }), this.ribbon(t.pts, 0.2, color, { xray: true, over: true, taut: t.taut }));
      // A tick every inch, longer every sixth.
      let run = 0;
      if (!t.taut) for (let i = 1; i < t.pts.length; i++) {
        const a = t.pts[i - 1], b = t.pts[i], l = dist(a, b);
        for (let d = Math.ceil(run + 1e-6); d <= run + l; d++) {
          const f = (d - run) / l, h = a.h !== undefined && b.h !== undefined ? { h: a.h + (b.h - a.h) * f } : {}, p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, w = (d % 6 ? 0.22 : 0.45) / l;
          add(this.ribbon([{ x: p.x - (b.y - a.y) * w, y: p.y + (b.x - a.x) * w, ...h }, { x: p.x + (b.y - a.y) * w, y: p.y - (b.x - a.x) * w, ...h }], 0.07, color, { xray: true }));
        }
        run += l;
      }
    }
    this.drawTags(s, k);
  }
  private drawGlow(k: Marks['glow']) {
    // Drawing without pause is too much for a slow device, and unwelcome to people who asked for less motion.
    this.pulse = !!k?.pulse && !calm() && !weak();
    const color = between(), key = k ? `${color} ${k.key}` : '';
    if (key === this.glowKey) return;
    this.glowKey = key;
    if (this.glow) { this.scene.remove(this.glow); this.free(new Group().add(this.glow)); this.glow = null; }
    if (!k) return;
    this.glow = this.cells(k.at(), color, 0.2);
    this.scene.add(this.glow);
  }
  /** Half-inch squares lying on whatever is below them. */
  private cells(at: Pt[], color: string, opacity: number, floor?: number): Mesh {
    const wide = floor === undefined ? 0.25 : 0.125;
    const pos: number[] = [], index: number[] = [];
    for (const n of at) {
      const y = (floor === undefined ? this.scenery.surface(n) : this.scenery.storey(n, floor)) + 0.05, i = pos.length / 3;
      pos.push(n.x - wide, y, n.y - wide, n.x + wide, y, n.y - wide, n.x - wide, y, n.y + wide, n.x + wide, y, n.y + wide);
      index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    }
    return this.flat(pos, index, color, opacity, false);
  }
  /** A ring around a base, level with it. */
  private halo(m: Mini, r: number, w: number, color: string, opacity: number, xray: boolean): Mesh {
    const pos: number[] = [], index: number[] = [], n = 40, at = (x: number, z: number) => pos.push(m.goal.x + x, m.goal.y + 0.08 + m.lie.ax * x + m.lie.ay * z, m.goal.z + z);
    for (let i = 0; i <= n; i++) {
      const c = Math.cos((i / n) * 2 * Math.PI), s = Math.sin((i / n) * 2 * Math.PI);
      at(c * (r - w / 2), s * (r - w / 2));
      at(c * (r + w / 2), s * (r + w / 2));
      if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
    }
    return this.flat(pos, index, color, opacity, xray);
  }

  // ---- Labels ----

  private drawTags(s: GameState, k: Marks) {
    for (const u of s.units) {
      let el = this.tags.get(u.id);
      if (u.status === 'dead') { el?.remove(); this.tags.delete(u.id); continue; }
      if (!el) {
        el = document.createElement('div');
        this.tagBox.append(el);
        this.tags.set(u.id, el);
      }
      el.className = ['tag', `p${u.owner ? 1 : 0}`, u.activated ? 'done' : '', k.rings.get(u.id) ?? '', u.shaken ? 'shaken' : '', (k.fight && (k.fight.from === u.id || k.fight.to === u.id)) || k.signs?.has(u.id) ? 'duel' : ''].join(' ');
      el.innerHTML = labelParts(u, `${u.status === 'reserve' ? ' (reserve)' : ''}${u.inside !== undefined && u.status === 'board' ? ' · Inside' : ''}${u.shaken ? ' · Shaken' : ''}`) + (s.phase === 'play' || s.phase === 'ambush' ? orbs(u) : '') + (u.status === 'board' || this.places.get(u.id)?.pose ? pennant(s, u, this.places.get(u.id)?.at ?? []) : '') + (u.activated && u.status === 'board' ? TICK : '');
    }
    const signs = new Map([...k.threats].map(([id, t]) => [id, { kind: `${t.melee ? 'melee ' : ''}${t.ranged ? 'ranged' : ''}`, html: (t.ranged ? MARK.ranged : '') + (t.melee ? MARK.melee : '') }]));
    if (k.fight) {
      signs.set(k.fight.from, { kind: 'from', html: `<span class="role">${k.fight.melee ? 'Striking' : 'Shooting'}</span>` });
      signs.set(k.fight.to, { kind: 'to', html: '<span class="role to">Target</span>' });
    }
    for (const [id, s] of k.signs ?? []) signs.set(id, { kind: `sign ${s.tone} ${s.text}`, html: `<span class="role sign ${s.tone}">${esc(s.text)}</span>` });
    // In words too, so that it doesn't depend on the red ring.
    for (const id of k.astray.keys()) if (k.pose?.unit !== id) signs.set(id, { kind: 'astray', html: '<span class="role sign bad">Not here</span>' });
    // Nothing is left to point at once a unit is gone.
    for (const u of s.units) if (u.status === 'dead') signs.delete(u.id);
    for (const [id, el] of this.badges) if (!signs.has(id)) { el.remove(); this.badges.delete(id); }
    for (const [id, { kind, html }] of signs) {
      let el = this.badges.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'badge';
        this.tagBox.append(el);
        this.badges.set(id, el);
      }
      if (el.dataset.kind !== kind) {
        el.dataset.kind = kind;
        el.innerHTML = html;
      }
    }
    this.holdTag.textContent = !this.dragging ? '' : this.grab!.touch ? 'Tap with another finger to return it to its place' : 'Right-click to return it to its place';
    const climbs = k.climbs.map(climbButton).join('');
    if (climbs !== this.climbHtml) render(this.climbTag, this.climbHtml = climbs);
    this.tapeTag.textContent = k.tape?.text ?? '';
    this.tapeTag.className = `tape-tag ${k.tape?.bad ? 'bad' : ''}`;
  }

  private placeTags() {
    const w = this.box.clientWidth, h = this.box.clientHeight, v = new Vector3(), far = this.camera.position.distanceTo(this.orbit.target);
    this.tagBox.classList.toggle('far', far > 82 || w < 700);
    this.tagBox.classList.toggle('dim', this.dice.busy);
    const put = (el: HTMLElement, shift = '-100%', aside = 0) => {
      v.project(this.camera);
      const hide = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
      el.style.visibility = hide ? 'hidden' : '';
      if (!hide) el.style.transform = `translate(-50%, ${shift}) translate(${(((v.x + 1) / 2) * w + aside).toFixed(1)}px, ${(((1 - v.y) / 2) * h).toFixed(1)}px)`;
    };
    const above = (id: string) => {
      let n = 0, top = 0;
      const sum = new Vector3();
      for (const m of this.minis.values()) if (m.unit === id && !m.dying) { sum.add(m.group.position); top = Math.max(top, m.group.position.y + m.tall); n++; }
      return n ? new Vector3(sum.x / n, top + 0.25, sum.z / n) : null;
    };
    // The labels of two units in a melee would cover each other, so they are moved apart.
    const f = this.view?.marks.fight, a = f && above(f.from)?.project(this.camera), b = f && above(f.to)?.project(this.camera), ROOMY = 150;
    const dx = a && b ? ((b.x - a.x) / 2) * w : 0, part = a && b && Math.abs(dx) < ROOMY && Math.abs(a.y - b.y) * h < 130 ? ((ROOMY - Math.abs(dx)) / 2) * (dx < 0 ? -1 : 1) : 0;
    for (const [id, el] of this.tags) {
      const at = above(id);
      if (!at) { el.style.visibility = 'hidden'; continue; }
      const badge = this.badges.get(id), aside = id === f?.from ? -part : id === f?.to ? part : this.climbHtml && id === this.view?.marks.climber ? el.offsetWidth / 2 - 14 : 0;
      v.copy(at);
      put(el, undefined, aside);
      if (badge) { v.copy(at); put(badge, 'calc(-100% - 1.5rem)', aside); }
    }
    const posed = this.view?.marks.climber;
    if (this.climbHtml && posed) {
      // To the left of all its models, wherever the camera is.
      let left = Infinity, y = 0, n = 0;
      for (const m of this.minis.values()) if (m.unit === posed && !m.dying) {
        v.copy(m.goal); v.y += m.tall / 2; v.project(this.camera);
        const edge = m.goal.clone().add(new Vector3(m.r, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), this.yaw)).project(this.camera), at = m.goal.clone().project(this.camera);
        left = Math.min(left, ((v.x - Math.abs(edge.x - at.x) + 1) / 2) * w); y += ((1 - v.y) / 2) * h; n++;
      }
      const box = this.climbTag;
      box.style.visibility = n ? '' : 'hidden';
      if (n) box.style.transform = `translate(${Math.max(4, left - box.offsetWidth - 10).toFixed(1)}px, ${Math.max(4, Math.min(h - box.offsetHeight - 4, y / n - box.offsetHeight / 2)).toFixed(1)}px)`;
    }
    const carried = this.view?.marks.pose?.held ? this.view.marks.pose.to : this.view?.marks.objective;
    if (this.holdTag.textContent && carried) {
      v.set(carried.x, this.scenery.surface(carried) + 0.1, carried.y);
      put(this.holdTag, this.view?.marks.tape ? '3.9rem' : '1.9rem');
    }
    const t = this.view?.marks.tape;
    if (t) {
      const e = t.pts[t.pts.length - 1];
      v.set(e.x, (e.h === undefined ? this.scenery.surface(e) : FLOOR + num(e.h)) + 0.1, e.y);
      put(this.tapeTag, '1.9rem');
    }
  }
}
