import {
  CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, SRGBColorSpace, Scene,
  Vector2, Vector3, WebGLRenderer, BoxGeometry, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Player } from '../../engine/types';
import { esc, num } from '../dom';
import { Dice, FACES, GENTLE, JOLT, PACE, SHAKE, TRAY, UP, earlier, mishap, mould, normalOf, rail, shaking, simulate, sortedSize, trayDie, wells, type Knock, type Throw } from './throw';
import { Grip } from './grip';
import { broken, part, strikes } from '../rolls';
import { Duel, pairUp, type Strike } from './duel';
import type { Table } from './table';
import { SIDES } from '../colors';
import { speaker, type Sound } from '../sound';
import type { Attack } from '../sound/cues';
import { STEP, calm, weak } from './device';
import type { Guest } from './boarddice';
import { DICE_MM } from '../../net/live';
import { PLACE, packThrow, unpackThrow } from './replay';
import type { Cast, DiceNews, Hand, RollKey } from '../../net/live';

export interface Roll { dice: number[]; need?: number; p?: Player; who: string; /** What it is for, without giving away the result. */ why: string; /** The result in words. */ text: string; /** Part of a melee, so the dice use blades. */ melee?: boolean;
  /** What the dice of a duel sound like. */ attack?: Attack | null; /** Called when the result is told. `fought` means that the dice have fought it out. */ told?: (fought: boolean) => void;
  /** Which roll it is, when the other player can watch or throws it. */ key?: RollKey; /** The other player throws these on their own screen, and it is shown here as it happens. */ remote?: boolean }

interface Spot { p: Vector3; q: Quaternion; s: number }
const NOBODY = '#5b6270', MOST = 40;
/** The tray's own colours. The enemy's is all grey, so that nobody mistakes it for their own turn to roll. Only the dice keep their colour. */
const OWN = { felt: '#27352f', wall: '#241a12', lid: '#3b4a44', good: '#8f7a2e', bad: '#1b2320' }, FOE = { felt: '#43464b', wall: '#2b2d31', lid: '#55585e', good: '#7c8088', bad: '#2a2c30' };
const bodyOf = (p: number) => (p === 0 || p === 1 ? SIDES[p].fill : NOBODY);
/** Shown for this long once sorted, in seconds. */
const READ = 1.6;
/** How long the outcome of a duel can be read, in seconds. */
const OUTCOME = 1.3;
/** How long the dice lie there as they were rolled before they fight it out, or before misses are crossed off, in seconds. */
const BRACE = 1, SCORE = 0.6;
/** Dice thrown for you go faster, because there are a lot of them in a game. */
const HURRY = 1.7;
/** A throw is as fast as the hand moved in this last moment, in milliseconds. */
const WINDOW = 70;
const HINT = 'Grab the dice, swing, and let go. Or carry them out over the battlefield';
/** Dice that didn't count stay where they are for this long, then come back to the hand in this long, in seconds. */
const LOOK = 0.75, BACK = 0.45;
/** After this many tries, tilted dice are let off. */
const TRIES = 4;
/** Throws over the battlefield are slower than the pointer, because the pointer crosses it so quickly. */
const REACH = 0.6;
/** Dice are never taken from the tray to the table faster than this, in die widths a second. */
const MOST_SWING = 90;
/** How often the other player is told where the hand with the dice is, in milliseconds, and how much news of theirs can wait. */
const TELL = 60, WAITING = 60;
/** Is roll `a` before `b`? */
const before = (a: RollKey, b: RollKey) => a[0] < b[0] || (a[0] === b[0] && a[1] > b[1]);

function pips(n: number, body: string, ink = '#fbf3df'): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = body; g.fillRect(0, 0, 128, 128);
  g.fillStyle = ink;
  const at = [[], [[1, 1]], [[0, 0], [2, 2]], [[0, 0], [1, 1], [2, 2]], [[0, 0], [2, 0], [0, 2], [2, 2]], [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]]][n];
  for (const [x, y] of at) { g.beginPath(); g.arc(32 + x * 32, 32 + y * 32, n === 1 ? 17 : 12, 0, 7); g.fill(); }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Where a spot of a scene is on the page, and how many pixels one unit measures there. */
export function onPage(p: Vector3, camera: PerspectiveCamera, canvas: HTMLElement) {
  camera.updateMatrixWorld();
  const b = canvas.getBoundingClientRect(), v = p.clone().applyMatrix4(camera.matrixWorldInverse), far = Math.max(0.1, -v.z);
  v.applyMatrix4(camera.projectionMatrix);
  return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height, k: (b.height / 2) * camera.projectionMatrix.elements[5] / far };
}

/** What a few knocks at once sound like. Only the loudest are heard. `hard` is the speed of a full-blooded one. */
export function clatter(list: Omit<Knock, 'frame'>[], hard: number, on: (k: Omit<Knock, 'frame'>) => { sound: Sound; pan: number }) {
  for (const k of [...list].sort((a, b) => b.speed - a.speed).slice(0, 3)) {
    const { sound, pan } = on(k);
    speaker.play(k.die ? 'die.die' : sound, { gain: Math.min(1, k.speed / hard) ** 1.3 * (k.die ? 0.6 : 0.9), pan });
  }
}
const inTray = (k: Omit<Knock, 'frame'>) => ({ sound: 'die.felt' as const, pan: (k.x / TRAY.w) * 0.8 });

/** Trays differ in shape from one screen to the next, so the other player's dice are spread over this one. Older versions don't say how large theirs is. */
const stretch = (t?: [number, number]): [number, number] => (t ? [TRAY.w / t[0], TRAY.d / t[1]] : [1, 1]);

/** What has become of a die: nothing yet, it counts, it missed, it failed to block, or it was blocked. */
type Fate = '' | 'ok' | 'no' | 'no cut' | 'no stopped';
/** One roll of the fight on show, first as it was rolled, then with what became of each die. */
interface Row { text: string; p?: Player; dice: number[]; need?: number; fate: Fate[]; /** Dice with a hit that got through. */ through: Set<number> }
/** The hits that a block roll answers. `stops` says which blocks are the end of which of the attacker's dice. */
interface Answer { row?: Row; strikes: Strike[]; stops: Map<number, number> }

const BLOCKS = / blocks( \(cover\))?: \d+ wounds? through$/;

/** Which of nine places, row by row, have a pip. */
const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
/** A flat die for the rolls above the tray. */
export function face(d: number, extra = ''): string {
  return `<svg class="die ${extra}" viewBox="0 0 24 24" role="img" aria-label="${num(d)}"><rect x="1" y="1" width="22" height="22" rx="5"/>${
    (PIPS[d] ?? []).map(i => `<circle cx="${6 + (i % 3) * 6}" cy="${6 + Math.floor(i / 3) * 6}" r="${d === 1 ? 3.2 : 2.3}"/>`).join('')}<path d="M-1 19L25 5"/></svg>`;
}

/** A felt tray at the foot of the screen. Dice are thrown across it, then sorted into boxes 1 to 6. */
export class DiceTray {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(20, 1, 1, 120);
  private geo = new RoundedBoxGeometry(1, 1, 1, 3, 0.13);
  private skins: Material[][];
  private wall = new MeshStandardMaterial({ color: OWN.wall, roughness: 0.8 });
  private felt = new MeshStandardMaterial({ color: OWN.felt, roughness: 1 });
  private lids: Mesh<PlaneGeometry, MeshStandardMaterial>[] = [];
  private fences: Mesh[] = [];
  /** Puts the floor and the walls where they belong for the size of the tray. */
  private lay: () => void;
  private dice: Mesh[] = [];
  private frame = 0;
  /** How large each side's dice are, in millimetres. */
  mm: (p?: Player) => number = () => DICE_MM.normal;
  private now: {
    roll: Roll; values: number[]; stage: 'hand' | 'shake' | 'fly' | 'away' | 'redo' | 'sort' | 'read' | 'duel' | 'told'; t: number; thrown: Throw | null; from: Spot[]; goal: Spot[]; done: () => void; pace: number;
    manual: boolean; /** Dice still to be thrown, by index. The others have landed. */ left: number[]; tries: number; /** The result has been told. */ told: boolean; fought: boolean; /** How far into the flight knocks have been heard, in frames. */ heard: number;
    /** This roll above the tray. `scored` once it shows what became of each die. */ row: Row | null; scored: boolean; answer: Answer | null;
  } | null = null;
  private last = 0;
  private p = new Vector3();
  private q = new Quaternion();
  /** The dice while they wait or are held. */
  private loose: Dice | null = null;
  /** The pointer that is down, and the hand if it holds the dice. */
  private press: { id: number; grip: Grip | null } | null = null;
  private rows: Row[] = [];
  /** Hits of this exchange that have been answered. */
  private spent = 0;
  private duel: Duel | null = null;
  private flags = new Map<number, Material[]>();
  private ray = new Raycaster();
  private box: HTMLElement;
  private abort = new AbortController();
  private hide = 0;
  private canvas: HTMLCanvasElement;
  /** Tells the other player what happens to this player's dice. */
  share: ((m: DiceNews) => void) | null = null;
  /** News of the other player's dice that hasn't been shown yet, oldest first. */
  private mail: DiceNews[] = [];
  /** The other player has finished everything up to this state, so throws for it won't come any more. */
  over = -1;
  /** The connection is down, so there is no point in waiting for the other player's throws. */
  alone = false;
  private toldAt = 0;

  /** `me` is whose screen this is, or null when both players share it. */
  constructor(private el: HTMLElement, private table: Table, private me: Player | null) {
    el.innerHTML = `<div class="clash"></div><header><p></p><button data-tray="throw" class="quiet">Throw for me</button><button data-tray="skip" class="quiet">Skip</button></header>
      <div class="felt"><p class="hint"></p></div><ol class="wells">${[1, 2, 3, 4, 5, 6].map(n => `<li><b>${n}</b><span></span></li>`).join('')}</ol>`;
    this.renderer = new WebGLRenderer({ antialias: !weak(), alpha: true });
    this.renderer.setPixelRatio(Math.min(weak() ? 1 : 2, devicePixelRatio));
    this.renderer.shadowMap.enabled = !weak();
    this.canvas = this.renderer.domElement;
    this.box = el.querySelector('.felt')!;
    this.box.append(this.canvas);
    this.skins = [...SIDES, { fill: NOBODY, ink: undefined }].map(c => FACES.map(n => new MeshStandardMaterial({ map: pips(n, c.fill, c.ink), roughness: 0.32 })));
    const { scene } = this;
    scene.add(new HemisphereLight('#ffffff', '#6a6257', 1.6));
    const sun = new DirectionalLight('#fff0d8', 2.6);
    sun.position.set(-7, 16, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, near: 1, far: 40 });
    scene.add(sun);
    const floor = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.felt);
    floor.receiveShadow = true;
    scene.add(floor);
    const rail = () => {
      const m = new Mesh(new BoxGeometry(1, 1, 1), this.wall);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    const back = rail(), front = rail(), left = rail(), right = rail();
    for (let i = 0; i < 6; i++) {
      const lid = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#33463e', transparent: true, opacity: 0, roughness: 1 }));
      lid.receiveShadow = true;
      scene.add(lid);
      this.lids.push(lid);
      if (i) this.fences.push(rail());
    }
    this.lay = () => {
      const { w, d } = TRAY, put = (m: Mesh, sw: number, h: number, sd: number, x: number, z: number) => { m.scale.set(sw, h, sd); m.position.set(x, h / 2, z); };
      floor.scale.set(w, 1, d);
      put(back, w + 0.6, 0.9, 0.3, 0, -d / 2 - 0.15); put(front, w + 0.6, 0.35, 0.3, 0, d / 2 + 0.15);
      put(left, 0.3, 0.9, d, -w / 2 - 0.15, 0); put(right, 0.3, 0.9, d, w / 2 + 0.15, 0);
      this.lids.forEach((l, i) => { l.scale.set(w / 6 - 0.14, 1, d - 0.14); l.position.set(-w / 2 + (i + 0.5) * (w / 6), 0.01, 0); });
      // How high these stand is up to `open`.
      this.fences.forEach((f, i) => { f.scale.set(0.1, f.scale.y, d); f.position.set(-w / 2 + (i + 1) * (w / 6), f.position.y, 0); });
    };
    this.lay();
    const o = { signal: this.abort.signal };
    this.box.addEventListener('pointerdown', e => this.down(e), o);
    this.box.addEventListener('pointermove', e => this.move(e), o);
    this.box.addEventListener('pointerup', e => this.up(e), o);
    this.box.addEventListener('pointercancel', e => { if (e.pointerId === this.press?.id) this.letGo(); }, o);
    el.addEventListener('click', e => {
      const b = (e.target as Element).closest<HTMLElement>('[data-tray]');
      if (b?.dataset.tray === 'throw') this.shake();
      else if (b?.dataset.tray === 'skip') this.skip();
      else if (b?.dataset.tray === 'clear') this.clear();
    }, o);
    window.addEventListener('keydown', e => {
      if (e.code !== 'Space' || !this.now || (e.target as Element).closest?.('button, input, select')) return;
      e.preventDefault();
      if (this.now.stage === 'hand') this.shake(); else this.skip();
    }, o);
  }

  destroy() {
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.hide);
    document.documentElement.classList.remove('gripping');
    this.skip();
    this.table.dice.clear();
    this.scene.traverse(o => { if (o instanceof Mesh) o.geometry.dispose(); });
    for (const m of [...this.skins.flat(), ...[...this.flags.values()].flat(), this.wall, this.felt, ...this.lids.map(l => l.material)]) { (m as MeshStandardMaterial).map?.dispose(); m.dispose(); }
    this.geo.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private size() {
    const w = this.box.clientWidth || 300, h = this.box.clientHeight || 130;
    mould(w / h);
    this.lay();
    this.camera.clearViewOffset();
    this.camera.aspect = w / h;
    // Come as close as the tray's four corners allow, then line the numbers up with the front edge.
    const v = new Vector3(), x = TRAY.w / 2 + 0.3, z = TRAY.d / 2 + 0.3, tilt = 1.16;
    for (let back = 20; back < 110; back += 0.5) {
      this.camera.position.set(0, Math.sin(tilt) * back, Math.cos(tilt) * back + 0.1);
      this.camera.lookAt(0, 0, 0.1);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      const fits = [[z, 0.35], [-z, 0.9]].every(([d, y]) => { v.set(x, y, d).project(this.camera); return v.x < 0.995 && Math.abs(v.y) < 0.98; });
      if (fits) break;
    }
    const front = v.set(TRAY.w / 2, 0, TRAY.d / 2).project(this.camera).x;
    (this.el.querySelector('.wells') as HTMLElement).style.padding = `0 ${((1 - front) * 50).toFixed(2)}%`;
    // The picture is larger than the tray, so that dice can be swung over its edges.
    const at = this.box.getBoundingClientRect(), room = (space: number, most: number) => Math.round(Math.max(0, Math.min(space, most)));
    const left = room(at.left, w * 0.3), right = room(innerWidth - at.right, w * 0.3), top = room(at.top, h * 1.2), foot = room(innerHeight - at.bottom, h * 0.3);
    this.renderer.setSize(w + left + right, h + top + foot);
    this.camera.setViewOffset(w, h, -left, -top, w + left + right, h + top + foot);
    Object.assign(this.canvas.style, { left: `${-left}px`, top: `${-top}px` });
  }

  /** Dice of this colour that have to be thrown again. */
  private flag(p: number): Material[] {
    let f = this.flags.get(p);
    if (!f) this.flags.set(p, f = this.skins[p].map(m => { const c = m.clone() as MeshStandardMaterial; c.emissive.set('#ff6a2a'); c.emissiveIntensity = 0.75; return c; }));
    return f;
  }

  // ---- The fight so far ----

  /** Something that isn't a roll but starts a new exchange, such as hits that need no dice. */
  begin(text: string, p?: Player) { this.rows = [{ text, p, dice: [], fate: [], through: new Set() }]; this.spent = 0; this.drawRows(); }
  /** Puts away the dice of the last fight. */
  clear() {
    this.rows = [];
    this.drawRows();
    if (!this.now) this.el.hidden = true;
  }
  private drawRows(fresh = false) {
    const box = this.el.querySelector('.clash')!;
    box.innerHTML = this.rows.map((r, k) => {
      // The order never changes, so that a player can follow each die.
      const list = r.dice.map((d, i) => ({ d, i })).sort((a, b) => b.d - a.d || a.i - b.i);
      return `<div class="exchange p${r.p ?? 2} ${fresh && k === this.rows.length - 1 ? 'fresh' : ''}"><p>${esc(r.text)}</p>${list.length ? `<div>${list.map(x => face(x.d, r.fate[x.i])).join('')}</div>` : ''}</div>`;
    }).join('') + (this.rows.length ? '<button data-tray="clear" class="quiet" title="Put these dice away" aria-label="Put these dice away">×</button>' : '');
  }

  /** Decides what became of one die above the tray, in plain sight. */
  private mark(row: Row, i: number, fate: Fate) {
    if (row.fate[i] === fate) return;
    row.fate[i] = fate;
    const at = row.dice.map((d, k) => ({ d, k })).sort((a, b) => b.d - a.d || a.k - b.k).findIndex(x => x.k === i);
    this.el.querySelectorAll('.clash .exchange')[this.rows.indexOf(row)]?.querySelectorAll('.die')[at]?.setAttribute('class', `die ${fate} now`);
  }
  /** Lays this roll above the tray just as it fell. */
  private show(n: NonNullable<typeof this.now>) {
    const r = n.roll;
    if (n.row || part(r.text) === 'other') return;
    n.row = { text: r.why, p: r.p, dice: n.values, need: r.need, fate: n.values.map(() => ''), through: new Set() };
    this.rows = [...this.rows, n.row].slice(-5);
    this.drawRows(true);
  }
  /** Shows what came of the roll above the tray: misses, failed blocks, and hits that were blocked. */
  private score(n: NonNullable<typeof this.now>) {
    this.show(n);
    const { row, roll } = n;
    if (!row || n.scored) return;
    n.scored = true;
    if (BLOCKS.test(roll.text)) {
      const a = this.answer(n);
      a.strikes.forEach((_, i) => this.settle(n, a, i));
    } else row.dice.forEach((d, i) => this.mark(row, i, roll.need !== undefined && d < roll.need ? 'no' : 'ok'));
    row.text = roll.text;
    const p = this.el.querySelectorAll('.clash .exchange')[this.rows.indexOf(row)]?.querySelector('p');
    if (p) p.textContent = roll.text;
  }
  /** Which hit each block die is up against. */
  private answer(n: NonNullable<typeof this.now>): Answer {
    if (n.answer) return n.answer;
    const row = [...this.rows].reverse().find(r => r !== n.row && part(r.text) === 'start');
    const hits = row && strikes(row.text) ? row.dice.flatMap((d, i) => (!row.need || d >= row.need ? [i] : [])) : [], of = (i: number) => hits[(this.spent + i) % hits.length];
    const list = pairUp(hits.map(i => row!.dice[i]), this.spent, n.values, broken(n.values, n.roll.need, n.roll.text)), stops = new Map<number, number>();
    if (hits.length) {
      // A die with several hits is only stopped by the last block, and only if none got through.
      const last = new Map<number, number>();
      list.forEach((s, i) => { last.set(of(i), i); if (s.through) row!.through.add(of(i)); });
      for (const [hit, i] of last) if (!row!.through.has(hit)) stops.set(i, hit);
    }
    this.spent += n.values.length;
    return (n.answer = { row, strikes: list, stops });
  }
  /** Block die `i` has met its hit. */
  private settle(n: NonNullable<typeof this.now>, a: Answer, i: number) {
    if (n.row) this.mark(n.row, i, a.strikes[i].through ? 'no cut' : 'ok');
    const hit = a.stops.get(i);
    if (hit !== undefined) this.mark(a.row!, hit, 'no stopped');
  }

  // ---- The other player's dice ----

  /** News of the other player's dice. It waits here until their roll is on show. */
  deliver(m: DiceNews) {
    const last = this.mail[this.mail.length - 1];
    // Only the latest place of the hand matters.
    if (last?.k === 'hand' && m.k === 'hand' && last.key.join() === m.key.join()) this.mail.pop();
    this.mail.push(m);
    if (this.mail.length > WAITING) this.mail.shift();
  }
  /** Tells the other player about this player's dice. */
  private tell(m: (key: RollKey) => DiceNews) {
    const r = this.now?.roll;
    if (this.share && r?.key && !r.remote) this.share(m(r.key));
  }
  /** Shows what the other player has done with the dice since the last frame. If nothing can come any more, they are thrown here. */
  private watch(n: NonNullable<typeof this.now>) {
    const key = n.roll.key!, waits = () => n.stage === 'hand' || n.stage === 'shake';
    while (this.mail.length && before(this.mail[0].key, key)) this.mail.shift();
    while (this.now === n && waits() && this.mail[0]?.key.join() === key.join()) {
      const m = this.mail.shift()!;
      if (m.k === 'hand') this.mimic(n, m);
      else if (m.k === 'throw' && m.n === n.left.length) this.replay(n, m);
      else this.toss();
    }
    if (this.now === n && waits() && (this.mail.length || this.alone || this.over >= key[0])) this.toss();
    this.el.classList.toggle('theirs', this.now === n && waits());
  }
  private mimic(n: NonNullable<typeof this.now>, m: Hand) {
    const board = this.table.dice, over = m.how === 'board';
    if (m.how === 'none' || (!over && board.holding)) this.letGo();
    n.stage = m.how === 'shake' ? 'shake' : 'hand';
    if (m.how === 'shake') { n.t = 0; this.shook = { way: Math.random() * Math.PI * 2, jolts: 0 }; }
    else if (over) { this.takeOut(n, m.x, m.z); board.carry(m.x, m.z); }
    else if (m.how === 'tray') { const [x, z] = stretch(m.tray); this.loose!.carry(m.x * x, m.z * z); }
  }
  /** Moves the dice from the tray to a hand over the battlefield, unless they are there already. They go on from where they are seen, just as fast. */
  private takeOut(n: NonNullable<typeof this.now>, x: number, z: number, v = { x: 0, z: 0 }) {
    const { table } = this;
    if (table.dice.holding) return;
    const c = n.roll.p ?? 2, turn = new Quaternion().setFromAxisAngle(UP, table.yaw), high = this.loose!.lift;
    const guests = (lift: number) => n.left.map((i): Guest => {
      const d = this.dice[i], at = onPage(d.position, this.camera, this.canvas), y = Math.max(0.7, lift + d.position.y - high), r = table.reach(at.x, at.y, y), p = new Vector3(r.x, y, r.z);
      return { p, q: turn.clone().multiply(d.quaternion), s: Math.min(9, d.scale.x * at.k / table.seen(p).k) };
    });
    table.dice.mm = this.mm(n.roll.p);
    table.dice.pick(n.left.length, this.geo, this.skins[c] as Material[], this.flag(c), x, z, guests, v);
    n.left.forEach(i => { this.dice[i].visible = false; });
    this.el.classList.add('away');
  }
  /** The other way round. */
  private bringBack(n: NonNullable<typeof this.now>, v = { x: 0, z: 0 }) {
    const { table } = this, loose = this.loose!, lift = table.dice.lift, turn = new Quaternion().setFromAxisAngle(UP, -table.yaw), keep = (a: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, a));
    loose.carry(0, 0);
    table.dice.poses().forEach((o, k) => {
      const at = table.seen(o.p), y = Math.max(0.7, loose.lift + o.p.y - lift), r = this.spot({ clientX: at.x, clientY: at.y }, y, true);
      const p = new Vector3(keep(r.x, -TRAY.w / 2 - 3.5, TRAY.w / 2 + 3.5), y, keep(r.z, -TRAY.d / 2 - 4, TRAY.d / 2 + 1.5)), q = turn.clone().multiply(o.q), d = this.dice[n.left[k]];
      loose.put(k, p, q, v);
      d.position.copy(p); d.quaternion.copy(q);
      d.scale.setScalar(keep(o.s * at.k / onPage(p, this.camera, this.canvas).k, 0.3, 4));
    });
    table.dice.clear();
    n.left.forEach(i => { this.dice[i].visible = true; });
    this.el.classList.remove('away');
  }
  private replay(n: NonNullable<typeof this.now>, m: Cast) {
    n.pace = PACE;
    n.tries++;
    if (m.board) {
      this.takeOut(n, m.data[0] / PLACE, m.data[2] / PLACE);
      this.flyOut(n, unpackThrow(m, this.table.dice.size));
      return;
    }
    this.letGo();
    n.thrown = unpackThrow(m, this.loose!.size, stretch(m.tray));
    n.stage = 'fly';
    n.t = n.heard = 0;
  }

  /** Plays one roll. `manual` waits for the player to throw. Resolves when the result has been shown. */
  roll(roll: Roll, manual: boolean): Promise<void> {
    this.skip();
    clearTimeout(this.hide);
    const values = roll.dice.map(num).filter(d => d >= 1 && d <= 6).slice(0, MOST);
    if (!values.length) return Promise.resolve();
    if (part(roll.text) === 'start') { this.rows = []; this.spent = 0; }
    this.endDuel();
    this.drawRows();
    this.table.dice.clear();
    this.el.classList.remove('rest');
    this.el.hidden = false;
    // Before it is measured, because the enemy's tray is smaller.
    const foe = this.foe(roll);
    this.el.className = `tray p${roll.p ?? 2} ${manual ? 'hand' : ''} ${foe ? 'foe' : ''}`;
    this.felt.color.set(foe ? FOE.felt : OWN.felt);
    this.wall.color.set(foe ? FOE.wall : OWN.wall);
    this.size();
    for (const d of this.dice) this.scene.remove(d);
    const loose = this.loose = new Dice(values.length, trayDie(values.length, this.mm(roll.p))), skin = this.skins[roll.p ?? 2];
    // Already lying still when the tray opens.
    loose.step(1);
    loose.onKnock = this.rattle;
    this.press = null;
    this.dice = loose.bodies.map((_, i) => {
      const m = new Mesh(this.geo, skin);
      m.scale.setScalar(loose.size);
      loose.pose(i, m.position, m.quaternion);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
    const n = roll.dice.length;
    this.el.querySelector('header p')!.innerHTML = `${this.whose(roll)}<b>${esc(roll.why)}</b> <span>${esc(roll.who)} ${n} ${n === 1 ? 'die' : 'dice'}${roll.need ? `, ${num(roll.need)}+ to succeed` : ''}</span>`;
    this.el.querySelectorAll('.wells li').forEach((li, i) => { li.className = roll.need && i + 1 >= roll.need ? 'good' : ''; li.querySelector('span')!.textContent = ''; });
    this.hint(roll.remote ? 'Waiting for them to throw' : HINT);
    this.open(0, roll);
    // Not again for dice that ended tilted: they are still in the player's mind.
    if (manual) speaker.play('ready');
    return new Promise(done => {
      this.now = { roll, values, stage: 'hand', t: 0, thrown: null, from: [], goal: [], done, pace: manual ? PACE : HURRY, manual, left: values.map((_, i) => i), tries: 0, told: false, fought: false, heard: 0, row: null, scored: false, answer: null };
      if (!manual && !roll.remote) this.toss();
      cancelAnimationFrame(this.frame);
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    });
  }

  /** A player has picked another size. Dice that still wait in the tray change at once, any others from the next roll. */
  resize() {
    const n = this.now;
    if (!n || n.stage !== 'hand' || this.press || this.table.dice.holding) return;
    const size = trayDie(n.values.length, this.mm(n.roll.p));
    if (size === this.loose!.size) return;
    this.loose = new Dice(n.left.length, size);
    this.loose.step(1);
    this.loose.onKnock = this.rattle;
  }

  // ---- The hand ----

  /** The spot under the pointer at height `y`, in die widths. Kept within the picture unless `free`. */
  private spot(e: { clientX: number; clientY: number }, y: number, free = false) {
    const b = this.canvas.getBoundingClientRect(), edge = free ? -1e5 : 24, keep = (v: number, a: number, z: number) => Math.max(a + edge, Math.min(z - edge, v));
    const x = keep(e.clientX, b.left, b.right), at = keep(e.clientY, b.top, b.bottom);
    this.ray.setFromCamera(new Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((at - b.top) / b.height) * 2), this.camera);
    const { origin: o, direction: d } = this.ray.ray, t = (y - o.y) / d.y;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }
  /** Dice that are out over the battlefield can't be heard in the tray. */
  private rattle = (k: Omit<Knock, 'frame'>) => { if (!this.table.dice.holding) clatter([k], 24, inTray); };
  /** Is the pointer on the dice, or close enough for a finger? */
  private onDice(e: PointerEvent) {
    this.spot(e, 0, true);
    const near = e.pointerType === 'touch' ? 1.7 : 1.05, wide = Math.max(1, this.loose?.size ?? 1);
    return this.dice.some((d, i) => this.now?.left.includes(i) && this.ray.ray.distanceToPoint(d.position) < near * wide);
  }

  /** Where on the page a die is, for the tests. */
  where(i = 0) { const { x, y } = onPage(this.dice[i].position, this.camera, this.canvas); return { x, y }; }

  private down(e: PointerEvent) {
    if (e.button !== 0 || this.press || !this.now) return;
    const waiting = this.now.stage === 'hand';
    if (waiting && this.now.roll.remote) return;
    if (waiting && !this.onDice(e)) { this.hint(HINT); return; }
    e.preventDefault();
    this.press = { id: e.pointerId, grip: waiting ? new Grip({ x: e.clientX, y: e.clientY, t: e.timeStamp }) : null };
    this.box.setPointerCapture(e.pointerId);
    if (!waiting) return;
    this.follow(e);
    this.el.classList.add('held');
    // The hand goes further than the pointer, so only the dice are shown.
    document.documentElement.classList.add('gripping');
  }

  private move(e: PointerEvent) {
    if (this.press?.grip && e.pointerId === this.press.id) this.follow(e);
    else if (!this.press) this.box.classList.toggle('over', this.now?.stage === 'hand' && !this.now.roll.remote && this.onDice(e));
  }
  private follow(e: PointerEvent) {
    const g = this.press!.grip!, n = this.now!, tray = this.el.getBoundingClientRect(), page = { w: innerWidth, h: innerHeight };
    const free = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest('.table');
    // A slow device hands over several moves as one, with the points in between inside it.
    const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) g.move({ x: q.clientX, y: q.clientY, t: q.timeStamp }, tray, page, free);
    this.hold(g, n, tray);
  }
  /** Puts the dice where the hand is, on whichever side of the tray's edge. */
  private hold(g: Grip, n: NonNullable<typeof this.now>, tray: DOMRect) {
    const board = this.table.dice, s = g.seen(tray), at = g.board ? this.table.reach(s.x, s.y, board.lift) : this.spot({ clientX: s.x, clientY: s.y }, this.loose!.lift);
    if (g.board && !board.holding) this.takeOut(n, at.x, at.z, this.swing(g, 1));
    else if (!g.board && board.holding) this.bringBack(n, this.swing(g, 1));
    (g.board ? board : this.loose!).carry(at.x, at.z);
    const t = performance.now();
    if (t - this.toldAt > TELL) { this.toldAt = t; this.tell(key => ({ k: 'hand', key, how: g.board ? 'board' : 'tray', x: +at.x.toFixed(2), z: +at.z.toFixed(2), tray: [+TRAY.w.toFixed(2), +TRAY.d.toFixed(2)] })); }
  }
  /** How fast the hand moves now, in die widths or inches a second, wherever it is. */
  private swing(g: Grip, reach = REACH) {
    const b = g.at, a = earlier(g.trail, WINDOW), dt = Math.max(WINDOW / 2, b.t - a.t) / 1000;
    const at = (q: { x: number; y: number }) => (g.board ? this.table.reach(q.x, q.y, this.table.dice.lift, true) : this.spot({ clientX: q.x, clientY: q.y }, this.loose!.lift, true));
    const from = at(a), end = at(b), x = end.x - from.x, z = end.z - from.z, k = (g.board ? reach : 1) / dt, most = Math.min(k, MOST_SWING / (Math.hypot(x, z) || 1));
    return { x: x * most, z: z * most };
  }

  private up(e: PointerEvent) {
    const p = this.press, n = this.now;
    if (!p || e.pointerId !== p.id) return;
    // A click after the throw skips to the result.
    if (!p.grip) { this.press = null; if (n && n.stage !== 'hand') this.skip(); return; }
    this.follow(e);
    const { board } = p.grip, hand = this.swing(p.grip), own = (board ? this.table.dice : this.loose!).drift();
    // The dice have weight: if the hand has just stopped, they still fly on.
    const to = Math.hypot(hand.x, hand.z) > Math.hypot(own.x, own.z) ? hand : own;
    const hard = Math.hypot(to.x, to.z) >= GENTLE;
    if (hard && board) { this.press = null; this.away(to); return; }
    this.letGo();
    if (hard) this.launch(to);
    else this.hint('Let go while you are still moving');
  }
  private letGo() {
    if (this.press?.grip) this.tell(key => ({ k: 'hand', key, how: 'none', x: 0, z: 0 }));
    this.press = null;
    if (this.table.dice.holding && this.now) this.bringBack(this.now);
    this.loose?.drop();
    this.dice.forEach(d => { d.visible = true; });
    this.el.classList.remove('held', 'away');
    document.documentElement.classList.remove('gripping');
  }
  private hint(text: string) { this.el.querySelector('.hint')!.textContent = text; }

  /** Throws the dice at this speed, from wherever they are. */
  private launch(to: { x: number; z: number }) { this.fly((v, last) => this.loose!.toss(v, to, last)); }
  /** Throws the dice for the player, never twice the same way. */
  private toss() { const aim = { x: 0.6 + Math.random() * 0.4, z: Math.random() - 0.5 }; this.fly((v, last) => simulate(v, aim, this.loose!, last)); }
  /** The player asked for a throw: the dice are picked up and given a good shake first. */
  private shake() {
    const n = this.now;
    if (!n || n.stage !== 'hand' || n.roll.remote) return;
    this.letGo();
    if (calm()) { this.toss(); return; }
    n.stage = 'shake';
    n.t = 0;
    this.tell(key => ({ k: 'hand', key, how: 'shake', x: 0, z: 0 }));
    this.shook = { way: Math.random() * Math.PI * 2, jolts: 0 };
    this.el.classList.remove('hand');
    this.box.classList.remove('over');
  }
  /** Which shake this is, and how many jolts the dice have had. */
  private shook = { way: 0, jolts: 0 };
  /** Throws the dice held over the battlefield. The tray waits for them to come back. */
  private away(to: { x: number; z: number }) {
    const n = this.now!;
    n.tries++;
    const thrown = this.table.dice.fling(n.left.map(i => n.values[i]), to, n.tries >= TRIES);
    this.tell(key => packThrow(thrown, key, true));
    this.flyOut(n, thrown);
  }
  private flyOut(n: NonNullable<typeof this.now>, thrown: Throw) {
    n.stage = 'away';
    this.el.classList.remove('hand', 'held');
    document.documentElement.classList.remove('gripping');
    this.table.dice.play(thrown).then(bad => {
      if (this.now !== n || n.stage !== 'away') return;
      this.el.classList.remove('away');
      // Swept up from the table, they drop into the tray from above.
      n.left.forEach((i, k) => { const d = this.dice[i]; d.visible = true; d.position.set((k - (n.left.length - 1) / 2) * 0.5, 5, -TRAY.d / 2); });
      this.last = performance.now();
      this.land(n, bad, true);
    });
  }
  /** The dice in the air have come to rest. Those that don't count go back to the hand. `bad` counts within `n.left`. */
  private land(n: NonNullable<typeof this.now>, bad: Set<number>, seen = false) {
    const again = n.left.filter((_, k) => bad.has(k));
    n.from = this.dice.map(d => ({ p: d.position.clone(), q: d.quaternion.clone(), s: d.scale.x }));
    n.t = 0;
    if (!again.length) {
      const s = sortedSize(n.values, this.loose!.size);
      n.goal = wells(n.values, s).map((p, i) => ({ p, q: new Quaternion().setFromUnitVectors(normalOf(n.values[i]), UP), s }));
      n.stage = 'sort';
      return;
    }
    const c = n.roll.p ?? 2, kept = n.values.map((_, i) => i).filter(i => !again.includes(i)), row = rail(kept.length), mine = n.manual;
    this.loose = new Dice(again.length, this.loose!.size);
    this.loose.step(1);
    this.loose.onKnock = this.rattle;
    n.goal = this.dice.map(() => ({ p: new Vector3(), q: new Quaternion(), s: this.loose!.size }));
    kept.forEach((i, k) => { n.goal[i] = { p: row.at[k], q: new Quaternion().setFromUnitVectors(normalOf(n.values[i]), UP), s: row.size }; });
    again.forEach((i, k) => { this.loose!.pose(k, n.goal[i].p, n.goal[i].q); this.dice[i].material = this.flag(c); });
    n.left = again;
    n.stage = 'redo';
    // Thrown over the battlefield, they have been looked at already.
    if (seen) n.t = LOOK;
    this.el.querySelector('header p')!.innerHTML = `<b>${esc(mishap(bad.size))}</b> <span>${mine ? `Throw ${again.length === 1 ? 'it' : 'them'} again` : n.roll.remote ? 'To be thrown again' : 'Rolling again'}${n.roll.need ? `, ${num(n.roll.need)}+ to succeed` : ''}</span>`;
  }

  private fly(how: (values: number[], last: boolean) => Throw) {
    const n = this.now;
    if (!n || (n.stage !== 'hand' && n.stage !== 'shake')) return;
    this.letGo();
    n.tries++;
    n.thrown = how(n.left.map(i => n.values[i]), n.tries >= TRIES);
    const thrown = n.thrown;
    this.tell(key => packThrow(thrown, key, false));
    n.stage = 'fly';
    n.t = n.heard = 0;
    // Working out the throw takes a moment, which is not part of the flight.
    this.last = performance.now();
    this.el.classList.remove('hand');
    this.box.classList.remove('over');
  }

  /** Jumps to the result, then finishes at once. */
  skip() {
    const n = this.now;
    if (!n) return;
    this.letGo();
    this.tell(key => ({ k: 'skip', key }));
    this.table.dice.clear();
    this.el.classList.remove('hand', 'away');
    this.place(n);
    this.finish();
  }

  /** Does the enemy roll? With two players on one device nobody is. */
  private foe(r: Roll) { return this.me !== null && r.p !== undefined && r.p !== this.me; }
  /** The line on top of the enemy's tray. The player's own has none: the user wants it left as it is. */
  private whose(r: Roll) { return this.foe(r) ? '<strong data-plain>The enemy is rolling</strong>' : ''; }

  /** Raises the walls between the boxes. `k` runs from 0 to 1. */
  private open(k: number, r: Roll) {
    const c = this.foe(r) ? FOE : OWN;
    for (const f of this.fences) { f.visible = k > 0; f.scale.y = Math.max(0.01, 0.45 * k); f.position.y = 0.225 * k; }
    this.lids.forEach((l, i) => {
      l.material.opacity = k * 0.9;
      l.material.color.set(!r.need ? c.lid : i + 1 >= r.need ? c.good : c.bad);
    });
  }

  /** Room for the tray once it is open: the page height of its top edge, with a fight's rolls above it. The player's own is the tallest. */
  top() {
    const was = this.el.hidden, { className } = this.el;
    this.el.hidden = false;
    this.el.classList.remove('rest', 'foe');
    const b = this.el.getBoundingClientRect(), strip = this.el.querySelector('.clash')!.getBoundingClientRect().height;
    this.el.hidden = was;
    this.el.className = className;
    return b.bottom - (b.height - strip) - Math.min(130, innerHeight * 0.14);
  }

  /** Can these dice fight it out? Only blocks answer something that struck. */
  private fights(r: Roll) { return !calm() && BLOCKS.test(r.text) && this.rows.length > 0; }
  private startDuel(n: NonNullable<typeof this.now>) {
    const b = n.roll.p ?? 2, a = n.roll.p === undefined ? 2 : 1 - n.roll.p, answer = this.answer(n), list = answer.strikes;
    n.stage = 'duel';
    n.fought = true;
    n.t = 0;
    this.el.classList.add('duel');
    this.open(0, n.roll);
    this.duel = new Duel(this.scene, list, this.dice, this.geo, { a: this.skins[a], b: this.skins[b] }, { a: bodyOf(a), b: bodyOf(b) }, !!n.roll.melee, () => {
      this.canvas.animate([{ transform: 'none' }, { transform: 'translate(5px, 2px)' }, { transform: 'translate(-4px, -1px)' }, { transform: 'none' }], 130);
    }, (what, side, i) => {
      // The same happens to the dice above, one by one.
      if (what !== 'strike') this.settle(n, answer, i);
      const melee = !!n.roll.melee, strike = n.roll.attack?.sound ?? (melee ? 'swing.blade' : 'gun.rifle');
      const sound = what === 'strike' ? strike : what === 'broken' ? (melee ? 'slice' : 'shatter') : melee ? 'parry' : 'ricochet';
      // A long exchange is as loud as a short one.
      speaker.play(sound, { gain: (what !== 'strike' ? 0.8 : sound.startsWith('spell') ? 0.35 : 0.6) / Math.sqrt(Math.max(1, list.length / 4)), pan: side * 0.4 });
    });
  }
  private endDuel() {
    this.duel?.dispose();
    this.duel = null;
    this.el.classList.remove('duel');
  }

  /** Puts every die in its box. `tell` gives away what came of it. */
  private place(n: NonNullable<typeof this.now>, tell = true) {
    this.endDuel();
    const size = sortedSize(n.values, this.loose!.size), to = wells(n.values, size);
    this.dice.forEach((d, i) => {
      d.visible = true;
      d.material = this.skins[n.roll.p ?? 2];
      d.scale.setScalar(size);
      d.position.copy(to[i]);
      d.quaternion.setFromUnitVectors(normalOf(n.values[i]), UP);
    });
    this.open(1, n.roll);
    this.show(n);
    this.result(n, tell);
    this.renderer.render(this.scene, this.camera);
  }
  private result(n: NonNullable<typeof this.now>, tell = true) {
    const good = n.roll.need ? n.roll.dice.filter(d => d >= n.roll.need!).length : 0;
    this.el.querySelector('header p')!.innerHTML = `${this.whose(n.roll)}<b>${esc(tell ? n.roll.text : n.roll.why)}</b>${n.roll.need ? ` <span>${good} of ${n.roll.dice.length} at ${num(n.roll.need)}+</span>` : ''}`;
    this.el.querySelectorAll('.wells span').forEach((s, i) => { const c = n.roll.dice.filter(d => d === i + 1).length; s.textContent = c ? `×${c}` : ''; });
    if (!tell || n.told) return;
    n.told = true;
    n.roll.told?.(n.fought);
    if (n.fought) this.score(n);
  }
  private finish() {
    const n = this.now;
    // The result stays on show above the tray for the rolls that answer it.
    if (n) this.score(n);
    this.now = null;
    n?.done();
    clearTimeout(this.hide);
    // The dice of a fight stay until the next unit acts. Any others are put away.
    this.hide = window.setTimeout(() => this.rest(), 2600);
  }
  /** Makes room on the table: only the rolls so far stay, or nothing. */
  rest() {
    if (this.now) return;
    clearTimeout(this.hide);
    if (this.rows.length) this.el.classList.add('rest'); else this.el.hidden = true;
  }
  /** This player's dice lie in the tray, waiting to be thrown. */
  get waiting() { return this.now?.stage === 'hand' && this.now.manual && !this.press; }
  /** The page height of the top edge of the dock, with whatever is in it now. */
  edge() { return this.el.parentElement!.getBoundingClientRect().top; }

  private tick = (time: number) => {
    const n = this.now;
    if (!n) return;
    this.frame = requestAnimationFrame(this.tick);
    if (n.roll.remote) this.watch(n);
    const dt = Math.max(0, Math.min(STEP, (time - this.last) / 1000));
    n.t += dt * (n.stage === 'fly' ? n.pace : 1);
    this.last = time;
    if (n.stage === 'hand' || n.stage === 'shake') {
      // A hand that rests sends no news, so time has to be watched here.
      const g = this.press?.grip;
      if (g?.board) { const tray = this.el.getBoundingClientRect(); if (g.rest(time, tray)) this.hold(g, n, tray); }
      if (n.stage === 'shake') {
        const at = shaking(n.t, this.shook.way);
        this.loose!.carry(at.x, at.z, at.over);
        if (n.t >= this.shook.jolts * JOLT) { this.shook.jolts++; this.loose!.jolt(); }
      }
      this.loose!.step(dt);
      n.left.forEach((i, k) => {
        const d = this.dice[i], s = d.scale.x;
        // Dice in the other player's hand, or back from the battlefield, aren't seen here meanwhile.
        if (this.table.dice.holding) return;
        this.loose!.pose(k, d.position, d.quaternion);
        d.scale.setScalar(s + (this.loose!.size - s) * Math.min(1, dt * 14));
      });
      if (n.stage === 'shake' && n.t >= SHAKE && !n.roll.remote) this.toss();
    } else if (n.stage === 'fly') {
      const { data, frames } = n.thrown!, at = Math.min(frames - 1, n.t * 60), f = Math.floor(at), g = Math.min(frames - 1, f + 1), w = n.left.length;
      n.left.forEach((i, k) => {
        const d = this.dice[i], a = (f * w + k) * 7, b = (g * w + k) * 7;
        d.position.fromArray(data, a).lerp(this.p.fromArray(data, b), at - f);
        d.quaternion.fromArray(data, a + 3).slerp(this.q.fromArray(data, b + 3), at - f);
      });
      clatter(n.thrown!.knocks.filter(k => k.frame >= n.heard && k.frame < n.t * 60), 24, inTray);
      n.heard = n.t * 60;
      if (n.t * 60 > n.thrown!.frames + 4) {
        this.land(n, n.thrown!.bad);
      }
    } else if (n.stage === 'redo') {
      const k = Math.max(0, Math.min(1, (n.t - LOOK) / BACK)), e = k * k * (3 - 2 * k);
      this.dice.forEach((d, i) => this.glide(d, n, i, e));
      if (k === 1) {
        n.left.forEach(i => { this.dice[i].material = this.skins[n.roll.p ?? 2]; });
        n.stage = 'hand';
        if (n.manual) { this.hint(HINT); this.el.classList.add('hand'); } else if (!n.roll.remote) this.toss();
      }
    } else if (n.stage === 'sort') {
      this.open(Math.min(1, Math.max(0, n.t - 0.3) / 0.25), n.roll);
      let left = false;
      this.dice.forEach((d, i) => {
        const k = Math.max(0, Math.min(1, (n.t - i * 0.018) / 0.42)), e = k * k * (3 - 2 * k);
        if (k < 1) left = true;
        this.glide(d, n, i, e);
      });
      if (!left && n.t > 0.55) { this.place(n, !this.fights(n.roll)); n.stage = 'read'; n.t = 0; }
    } else if (n.stage === 'read') {
      if (n.told && n.t > SCORE) this.score(n);
      if (this.fights(n.roll) && !n.told) { if (n.t > BRACE) this.startDuel(n); }
      else if (n.t > READ) { this.finish(); return; }
      else if (n.roll.need && !calm()) this.dice.forEach((d, i) => {
        // Dice that made it give a little hop.
        if (n.values[i] >= n.roll.need!) d.position.y = n.goal[i].p.y + Math.sin(Math.PI * Math.max(0, Math.min(1, (n.t - (i % 6) * 0.03) / 0.3))) * 0.45;
      });
    } else if (n.stage === 'duel' && this.duel!.tick(dt * (n.manual ? 1 : 1.25))) {
      this.result(n);
      n.stage = 'told';
      n.t = 0;
    } else if (n.stage === 'told' && n.t > OUTCOME) {
      this.finish();
      return;
    }
    this.renderer.render(this.scene, this.camera);
  };
  private glide(d: Mesh, n: NonNullable<typeof this.now>, i: number, e: number) {
    const a = n.from[i], b = n.goal[i];
    d.position.lerpVectors(a.p, b.p, e);
    d.position.y += Math.sin(Math.PI * e) * 0.9;
    d.quaternion.slerpQuaternions(a.q, b.q, e);
    d.scale.setScalar(a.s + (b.s - a.s) * e);
  }
}
