import {
  CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, SRGBColorSpace, Scene,
  Vector2, Vector3, WebGLRenderer, BoxGeometry, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Player } from '../../engine/types';
import { esc, num } from '../dom';
import { Dice, FACES, GENTLE, JOLT, SHAKE, TRAY, UP, earlier, mishap, normalOf, rail, shaking, simulate, wells, type Knock, type Mishap, type TrailPoint, type Throw } from './throw';
import { broken, part, strikes } from '../rolls';
import { Duel, pairUp } from './duel';
import type { Table } from './table';
import { SIDES } from '../colors';
import { speaker, type Sound } from '../sound';
import type { Attack } from '../sound/cues';
import { STEP, calm, weak } from './device';

export interface Roll { dice: number[]; need?: number; p?: Player; who: string; /** What it is for, without giving away the result. */ why: string; /** The result in words. */ text: string; /** Part of a melee, so the dice use blades. */ melee?: boolean;
  /** What the dice of a duel sound like. */ attack?: Attack | null; /** Called when the result is told. `fought` means that the dice have fought it out. */ told?: (fought: boolean) => void }

interface Spot { p: Vector3; q: Quaternion; s: number }
const NOBODY = '#5b6270', MOST = 40;
const bodyOf = (p: number) => (p === 0 || p === 1 ? SIDES[p].fill : NOBODY);
/** Shown for this long once sorted, in seconds. */
const READ = 1.6;
/** How long the outcome of a duel can be read, in seconds. */
const OUTCOME = 1.3;
/** The same before the dice fight it out. */
const BRACE = 0.4;
/** Dice thrown for you go faster, because there are a lot of them in a game. */
const HURRY = 1.7, BY_HAND = 1.1;
/** A throw is as fast as the hand moved in this last moment, in milliseconds. */
const WINDOW = 70;
const HINT = 'Grab the dice, swing, and let go. Or carry them out over the battlefield';
/** Dice that didn't count stay where they are for this long, then come back to the hand in this long, in seconds. */
const LOOK = 0.75, BACK = 0.45;
/** After this many tries, tilted dice are let off. */
const TRIES = 4;
/** Throws over the battlefield are slower than the pointer, because the pointer crosses it so quickly. */
const REACH = 0.6;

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

/** What a few knocks at once sound like. Only the loudest are heard. `hard` is the speed of a full-blooded one. */
export function clatter(list: Omit<Knock, 'frame'>[], hard: number, on: (k: Omit<Knock, 'frame'>) => { sound: Sound; pan: number }) {
  for (const k of [...list].sort((a, b) => b.speed - a.speed).slice(0, 3)) {
    const { sound, pan } = on(k);
    speaker.play(k.die ? 'die.die' : sound, { gain: Math.min(1, k.speed / hard) ** 1.3 * (k.die ? 0.6 : 0.9), pan });
  }
}
const inTray = (k: Omit<Knock, 'frame'>) => ({ sound: 'die.felt' as const, pan: (k.x / TRAY.w) * 0.8 });

/** One roll of the fight on show, so that a defender can see the hits they are up against. */
interface Row { text: string; p?: Player; dice: number[]; need?: number }

const BLOCKS = / blocks( \(cover\))?: \d+ wounds? through$/;

/** Which of nine places, row by row, have a pip. */
const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
/** A flat die for the rolls above the tray. */
export function face(d: number, extra = ''): string {
  return `<svg class="die ${extra}" viewBox="0 0 24 24" role="img" aria-label="${num(d)}"><rect x="1" y="1" width="22" height="22" rx="5"/>${
    (PIPS[d] ?? []).map(i => `<circle cx="${6 + (i % 3) * 6}" cy="${6 + Math.floor(i / 3) * 6}" r="${d === 1 ? 3.2 : 2.3}"/>`).join('')}${extra.includes('cut') ? '<path d="M-1 19L25 5"/>' : ''}</svg>`;
}

/** A felt tray at the foot of the screen. Dice are thrown across it, then sorted into boxes 1 to 6. */
export class DiceTray {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(20, 1, 1, 120);
  private geo = new RoundedBoxGeometry(1, 1, 1, 3, 0.13);
  private skins: Material[][];
  private wall = new MeshStandardMaterial({ color: '#241a12', roughness: 0.8 });
  private felt = new MeshStandardMaterial({ color: '#27352f', roughness: 1 });
  private lids: Mesh<PlaneGeometry, MeshStandardMaterial>[] = [];
  private fences: Mesh[] = [];
  private dice: Mesh[] = [];
  private frame = 0;
  private now: {
    roll: Roll; values: number[]; stage: 'hand' | 'shake' | 'fly' | 'away' | 'redo' | 'sort' | 'read' | 'duel' | 'told'; t: number; thrown: Throw | null; from: Spot[]; goal: Spot[]; done: () => void; pace: number;
    manual: boolean; /** Dice still to be thrown, by index. The others have landed. */ left: number[]; tries: number; /** The result has been told. */ told: boolean; fought: boolean; /** How far into the flight knocks have been heard, in frames. */ heard: number;
  } | null = null;
  private last = 0;
  private p = new Vector3();
  private q = new Quaternion();
  /** The dice while they wait or are held. */
  private loose: Dice | null = null;
  /** The pointer that is down, and where it has just been, in die widths. */
  private press: { id: number; grip: boolean; board: boolean; trail: TrailPoint[] } | null = null;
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

  constructor(private el: HTMLElement, private table: Table) {
    el.innerHTML = `<div class="clash"></div><header><p></p><button data-tray="throw" class="quiet">Throw for me</button><button data-tray="skip" class="quiet">Skip</button></header>
      <div class="felt"><p class="hint"></p></div><ol class="wells">${[1, 2, 3, 4, 5, 6].map(n => `<li><b>${n}</b><span></span></li>`).join('')}</ol>`;
    this.renderer = new WebGLRenderer({ antialias: !weak(), alpha: true });
    this.renderer.setPixelRatio(weak() ? 1 : Math.min(2, devicePixelRatio));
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
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 40 });
    scene.add(sun);
    const floor = new Mesh(new PlaneGeometry(TRAY.w, TRAY.d).rotateX(-Math.PI / 2), this.felt);
    floor.receiveShadow = true;
    scene.add(floor);
    const rail = (w: number, h: number, d: number, x: number, z: number) => {
      const m = new Mesh(new BoxGeometry(w, h, d), this.wall);
      m.position.set(x, h / 2, z);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    rail(TRAY.w + 0.6, 0.9, 0.3, 0, -TRAY.d / 2 - 0.15); rail(TRAY.w + 0.6, 0.35, 0.3, 0, TRAY.d / 2 + 0.15);
    for (const x of [-1, 1]) rail(0.3, 0.9, TRAY.d, x * (TRAY.w / 2 + 0.15), 0);
    for (let i = 0; i < 6; i++) {
      const lid = new Mesh(new PlaneGeometry(TRAY.w / 6 - 0.14, TRAY.d - 0.14).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#33463e', transparent: true, opacity: 0, roughness: 1 }));
      lid.position.set(-TRAY.w / 2 + (i + 0.5) * (TRAY.w / 6), 0.01, 0);
      lid.receiveShadow = true;
      scene.add(lid);
      this.lids.push(lid);
      if (i) this.fences.push(rail(0.1, 0.45, TRAY.d, -TRAY.w / 2 + i * (TRAY.w / 6), 0));
    }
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
  begin(text: string, p?: Player) { this.rows = [{ text, p, dice: [] }]; this.spent = 0; this.drawRows(); }
  /** Puts away the dice of the last fight. */
  clear() {
    this.rows = [];
    this.drawRows();
    if (!this.now) this.el.hidden = true;
  }
  private drawRows(fresh = false) {
    const box = this.el.querySelector('.clash')!;
    box.innerHTML = this.rows.map((r, k) => {
      const block = BLOCKS.test(r.text), bad = block ? broken(r.dice, r.need, r.text) : r.dice.map(d => r.need !== undefined && d < r.need);
      const list = r.dice.slice(0, MOST).map((d, i) => ({ d, bad: bad[i] })).sort((a, b) => +a.bad - +b.bad || b.d - a.d);
      return `<div class="exchange p${r.p ?? 2} ${fresh && k === this.rows.length - 1 ? 'fresh' : ''}"><p>${esc(r.text)}</p>${list.length ? `<div>${list.map(x => face(x.d, !x.bad ? 'ok' : block ? 'no cut' : 'no')).join('')}</div>` : ''}</div>`;
    }).join('') + (this.rows.length ? '<button data-tray="clear" class="quiet" title="Put these dice away" aria-label="Put these dice away">×</button>' : '');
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
    this.size();
    for (const d of this.dice) this.scene.remove(d);
    const loose = this.loose = new Dice(values.length), skin = this.skins[roll.p ?? 2];
    // Already lying still when the tray opens.
    loose.step(1);
    loose.onKnock = k => clatter([k], 24, inTray);
    this.press = null;
    this.dice = loose.bodies.map((_, i) => {
      const m = new Mesh(this.geo, skin);
      m.scale.setScalar(loose.size);
      loose.pose(i, m.position, m.quaternion);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
    this.el.className = `tray p${roll.p ?? 2} ${manual ? 'hand' : ''}`;
    const n = roll.dice.length;
    this.el.querySelector('header p')!.innerHTML = `<b>${esc(roll.why)}</b> <span>${esc(roll.who)} ${n} ${n === 1 ? 'die' : 'dice'}${roll.need ? `, ${num(roll.need)}+ to succeed` : ''}</span>`;
    this.el.querySelectorAll('.wells li').forEach((li, i) => { li.className = roll.need && i + 1 >= roll.need ? 'good' : ''; li.querySelector('span')!.textContent = ''; });
    this.hint(HINT);
    this.open(0, roll);
    return new Promise(done => {
      this.now = { roll, values, stage: 'hand', t: 0, thrown: null, from: [], goal: [], done, pace: manual ? BY_HAND : HURRY, manual, left: values.map((_, i) => i), tries: 0, told: false, fought: false, heard: 0 };
      if (!manual) this.toss();
      cancelAnimationFrame(this.frame);
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    });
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
  /** Is the pointer on the dice, or close enough for a finger? */
  private onDice(e: PointerEvent) {
    this.spot(e, 0, true);
    const near = e.pointerType === 'touch' ? 1.7 : 1.05;
    return this.dice.some((d, i) => this.now?.left.includes(i) && this.ray.ray.distanceToPoint(d.position) < near);
  }

  /** Where on the page a die is, for the tests. */
  where(i = 0) {
    const b = this.canvas.getBoundingClientRect(), v = this.dice[i].position.clone().project(this.camera);
    return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height };
  }

  private down(e: PointerEvent) {
    if (e.button !== 0 || this.press || !this.now) return;
    const waiting = this.now.stage === 'hand';
    if (waiting && !this.onDice(e)) { this.hint(HINT); return; }
    e.preventDefault();
    this.press = { id: e.pointerId, grip: false, board: false, trail: [] };
    this.box.setPointerCapture(e.pointerId);
    if (!waiting) return;
    this.press.grip = true;
    this.follow(e);
    this.el.classList.add('held');
  }

  private move(e: PointerEvent) {
    if (this.press?.grip && e.pointerId === this.press.id) this.follow(e);
    else if (!this.press) this.box.classList.toggle('over', this.now?.stage === 'hand' && this.onDice(e));
  }
  private follow(e: PointerEvent) {
    const p = this.press!, now = e.timeStamp, board = this.table.dice, over = this.overBoard(e);
    if (over !== p.board) {
      p.board = over;
      p.trail = [];
      this.el.classList.toggle('away', over);
      const n = this.now!;
      if (over) {
        const at = this.table.reach(e.clientX, e.clientY, 3), c = n.roll.p ?? 2;
        board.pick(n.left.length, this.geo, this.skins[c] as Material[], this.flag(c), at.x, at.z);
      } else board.clear();
      n.left.forEach(i => { this.dice[i].visible = !over; });
    }
    if (over) { const at = this.table.reach(e.clientX, e.clientY, board.lift); board.carry(at.x, at.z); }
    else { const at = this.spot(e, this.loose!.lift); this.loose!.carry(at.x, at.z); }
    // A slow device hands over several moves as one, with the points in between inside it.
    const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) p.trail.push({ x: q.clientX, y: q.clientY, t: q.timeStamp });
    // Always keep one point older than the window to measure from.
    while (p.trail.length > 2 && now - p.trail[1].t > WINDOW) p.trail.shift();
  }

  /** Has the hand left the tray for the battlefield? A little past the edge is still a swing in the tray. */
  private overBoard(e: PointerEvent) {
    const b = this.el.getBoundingClientRect(), m = this.press?.board ? 12 : 44;
    if (e.clientX > b.left - m && e.clientX < b.right + m && e.clientY > b.top - m) return false;
    // Once out, a swing may pass over buttons and panels. Only the tray takes the dice back.
    return !!this.press?.board || !!document.elementFromPoint(e.clientX, e.clientY)?.closest('.table');
  }

  private up(e: PointerEvent) {
    const p = this.press, n = this.now;
    if (!p || e.pointerId !== p.id) return;
    // A click after the throw skips to the result.
    if (!p.grip) { this.press = null; if (n && n.stage !== 'hand') this.skip(); return; }
    this.follow(e);
    const b = p.trail[p.trail.length - 1], a = earlier(p.trail, WINDOW), dt = Math.max(WINDOW / 2, b.t - a.t) / 1000;
    const at = (q: { x: number; y: number }) => (p.board ? this.table.reach(q.x, q.y, this.table.dice.lift, true) : this.spot({ clientX: q.x, clientY: q.y }, this.loose!.lift, true));
    const from = at(a), end = at(b), k = (p.board ? REACH : 1) / dt, hand = { x: (end.x - from.x) * k, z: (end.z - from.z) * k }, own = (p.board ? this.table.dice : this.loose!).drift();
    // The dice have weight: if the hand has just stopped, they still fly on.
    const to = Math.hypot(hand.x, hand.z) > Math.hypot(own.x, own.z) ? hand : own;
    const hard = Math.hypot(to.x, to.z) >= GENTLE;
    if (hard && p.board) { this.press = null; this.away(to); return; }
    this.letGo();
    if (hard) this.launch(to);
    else this.hint('Let go while you are still moving');
  }
  private letGo() {
    this.press = null;
    this.loose?.drop();
    if (this.table.dice.holding) this.table.dice.clear();
    this.dice.forEach(d => { d.visible = true; });
    this.el.classList.remove('held', 'away');
  }
  private hint(text: string) { this.el.querySelector('.hint')!.textContent = text; }

  /** Throws the dice at this speed, from wherever they are. */
  private launch(to: { x: number; z: number }) { this.fly((v, last) => this.loose!.fling(v, to, last)); }
  /** Throws the dice for the player, never twice the same way. */
  private toss() { const aim = { x: 0.6 + Math.random() * 0.4, z: Math.random() - 0.5 }; this.fly((v, last) => simulate(v, aim, this.loose!, last)); }
  /** The player asked for a throw: the dice are picked up and given a good shake first. */
  private shake() {
    const n = this.now;
    if (!n || n.stage !== 'hand') return;
    this.letGo();
    if (calm()) { this.toss(); return; }
    n.stage = 'shake';
    n.t = 0;
    this.shook = { way: Math.random() * Math.PI * 2, jolts: 0 };
    this.el.classList.remove('hand');
    this.box.classList.remove('over');
  }
  /** Which shake this is, and how many jolts the dice have had. */
  private shook = { way: 0, jolts: 0 };
  /** Throws the dice held over the battlefield. The tray waits for them to come back. */
  private away(to: { x: number; z: number }) {
    const n = this.now!;
    n.stage = 'away';
    n.tries++;
    this.el.classList.remove('hand', 'held');
    this.table.dice.fling(n.left.map(i => n.values[i]), to, n.tries >= TRIES).then(bad => {
      if (this.now !== n || n.stage !== 'away') return;
      this.el.classList.remove('away');
      // Swept up from the table, they drop into the tray from above.
      n.left.forEach((i, k) => { const d = this.dice[i]; d.visible = true; d.position.set((k - (n.left.length - 1) / 2) * 0.5, 5, -TRAY.d / 2); });
      this.last = performance.now();
      this.land(n, bad, true);
    });
  }
  /** The dice in the air have come to rest. Those that don't count go back to the hand. `bad` counts within `n.left`. */
  private land(n: NonNullable<typeof this.now>, bad: Map<number, Mishap>, seen = false) {
    const again = n.left.filter((_, k) => bad.has(k));
    n.from = this.dice.map(d => ({ p: d.position.clone(), q: d.quaternion.clone(), s: d.scale.x }));
    n.t = 0;
    if (!again.length) {
      n.goal = wells(n.values, this.loose!.size).map((p, i) => ({ p, q: new Quaternion().setFromUnitVectors(normalOf(n.values[i]), UP), s: this.loose!.size }));
      n.stage = 'sort';
      return;
    }
    const c = n.roll.p ?? 2, kept = n.values.map((_, i) => i).filter(i => !again.includes(i)), row = rail(kept.length), mine = n.manual;
    this.loose = new Dice(again.length, this.loose!.size);
    this.loose.step(1);
    this.loose.onKnock = k => clatter([k], 24, inTray);
    n.goal = this.dice.map(() => ({ p: new Vector3(), q: new Quaternion(), s: this.loose!.size }));
    kept.forEach((i, k) => { n.goal[i] = { p: row.at[k], q: new Quaternion().setFromUnitVectors(normalOf(n.values[i]), UP), s: row.size }; });
    again.forEach((i, k) => { this.loose!.pose(k, n.goal[i].p, n.goal[i].q); this.dice[i].material = this.flag(c); });
    n.left = again;
    n.stage = 'redo';
    // Thrown over the battlefield, they have been looked at already.
    if (seen) n.t = LOOK;
    this.el.querySelector('header p')!.innerHTML = `<b>${esc(mishap(bad.values()))}</b> <span>${mine ? `Throw ${again.length === 1 ? 'it' : 'them'} again` : 'Rolling again'}${n.roll.need ? `, ${num(n.roll.need)}+ to succeed` : ''}</span>`;
  }

  private fly(how: (values: number[], last: boolean) => Throw) {
    const n = this.now;
    if (!n || (n.stage !== 'hand' && n.stage !== 'shake')) return;
    this.letGo();
    n.tries++;
    n.thrown = how(n.left.map(i => n.values[i]), n.tries >= TRIES);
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
    this.table.dice.clear();
    this.el.classList.remove('hand', 'away');
    this.place(n);
    this.finish();
  }

  /** Raises the walls between the boxes. `k` runs from 0 to 1. */
  private open(k: number, r: Roll) {
    for (const f of this.fences) { f.visible = k > 0; f.scale.y = Math.max(0.01, k); f.position.y = 0.225 * k; }
    this.lids.forEach((l, i) => {
      l.material.opacity = k * 0.9;
      l.material.color.set(!r.need ? '#3b4a44' : i + 1 >= r.need ? '#8f7a2e' : '#1b2320');
    });
  }

  /** Room for the tray once it is open: the page height of its top edge, with a fight's rolls above it. */
  top() {
    const was = this.el.hidden, rest = this.el.classList.contains('rest');
    this.el.hidden = false;
    this.el.classList.remove('rest');
    const b = this.el.getBoundingClientRect(), strip = this.el.querySelector('.clash')!.getBoundingClientRect().height;
    this.el.hidden = was;
    this.el.classList.toggle('rest', rest);
    return b.bottom - (b.height - strip) - Math.min(130, innerHeight * 0.14);
  }

  /** Can these dice fight it out? Only blocks answer something that struck. */
  private fights(r: Roll) { return !calm() && BLOCKS.test(r.text) && this.rows.length > 0; }
  private startDuel(n: NonNullable<typeof this.now>) {
    const row = [...this.rows].reverse().find(r => part(r.text) === 'start'), b = n.roll.p ?? 2, a = n.roll.p === undefined ? 2 : 1 - n.roll.p;
    const hits = row && strikes(row.text) ? row.dice.filter(d => !row.need || d >= row.need) : [];
    const list = pairUp(hits, this.spent, n.values, broken(n.values, n.roll.need, n.roll.text));
    this.spent += n.values.length;
    n.stage = 'duel';
    n.fought = true;
    n.t = 0;
    this.el.classList.add('duel');
    this.open(0, n.roll);
    this.duel = new Duel(this.scene, list, this.dice, this.geo, { a: this.skins[a], b: this.skins[b] }, { a: bodyOf(a), b: bodyOf(b) }, !!n.roll.melee, () => {
      this.canvas.animate([{ transform: 'none' }, { transform: 'translate(5px, 2px)' }, { transform: 'translate(-4px, -1px)' }, { transform: 'none' }], 130);
    }, (what, side) => {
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
    const to = wells(n.values, this.loose!.size);
    this.dice.forEach((d, i) => {
      d.visible = true;
      d.material = this.skins[n.roll.p ?? 2];
      d.scale.setScalar(this.loose!.size);
      d.position.copy(to[i]);
      d.quaternion.setFromUnitVectors(normalOf(n.values[i]), UP);
    });
    this.open(1, n.roll);
    this.result(n, tell);
    this.renderer.render(this.scene, this.camera);
  }
  private result(n: NonNullable<typeof this.now>, tell = true) {
    const good = n.roll.need ? n.roll.dice.filter(d => d >= n.roll.need!).length : 0;
    this.el.querySelector('header p')!.innerHTML = `<b>${esc(tell ? n.roll.text : n.roll.why)}</b>${n.roll.need ? ` <span>${good} of ${n.roll.dice.length} at ${num(n.roll.need)}+</span>` : ''}`;
    this.el.querySelectorAll('.wells span').forEach((s, i) => { const c = n.roll.dice.filter(d => d === i + 1).length; s.textContent = c ? `×${c}` : ''; });
    if (!tell || n.told) return;
    n.told = true;
    n.roll.told?.(n.fought);
    // The result stays on show above the tray for the rolls that answer it.
    if (part(n.roll.text) !== 'other') this.rows = [...this.rows, { text: n.roll.text, p: n.roll.p, dice: n.values, need: n.roll.need }].slice(-5);
    this.pending = true;
  }
  private pending = false;
  private finish() {
    const n = this.now;
    this.now = null;
    if (this.pending) { this.pending = false; this.drawRows(true); }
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
  /** The page height of its top edge as it is now, or of the foot of the page. */
  edge() { return this.el.hidden ? innerHeight : this.el.getBoundingClientRect().top; }

  private tick = (time: number) => {
    const n = this.now;
    if (!n) return;
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.max(0, Math.min(STEP, (time - this.last) / 1000));
    n.t += dt * (n.stage === 'fly' ? n.pace : 1);
    this.last = time;
    if (n.stage === 'hand' || n.stage === 'shake') {
      if (n.stage === 'shake') {
        const at = shaking(n.t, this.shook.way);
        this.loose!.carry(at.x, at.z, at.over);
        if (n.t >= this.shook.jolts * JOLT) { this.shook.jolts++; this.loose!.jolt(); }
      }
      this.loose!.step(dt);
      n.left.forEach((i, k) => this.loose!.pose(k, this.dice[i].position, this.dice[i].quaternion));
      if (n.stage === 'shake' && n.t >= SHAKE) this.toss();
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
        if (n.manual) { this.hint(HINT); this.el.classList.add('hand'); } else this.toss();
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
