import {
  BOARD, ROUNDS, other,
  type Action, type ActionKind, type GameState, type LogEntry, type Player, type Pt, type Spell, type Unit,
} from '../engine/types';
import { untouched, zoneText } from '../engine/layouts';
import { ambusher, baseRadius, has, isMelee, isRanged, unitHas, val } from '../engine/rules';
import { dist, gap, gapTo, inBoard, levelAt, ptInside, segTerrain, visiblePoints } from '../engine/geometry';
import { heightOf, infoOf, nameOf } from '../engine/terrain';
import { access, arrived, bays, berths, canDeploy, canPlaceObjective, hasRoom, chargePath, depth, dropTo, enterPath, foesOf, inMines, mayEnter, pathTo, reach, settleIn, standing, type Access, type Path } from '../engine/movement';
import { edge } from '../engine/challenge';
import { doorsOf, enterable, floorAtHeight, floorsOf, openingsOf, type Door } from '../engine/buildings';
import { canShoot, inCover, targetsFrom } from '../engine/combat';
import { BLINK, MARKERS, RuleError, actor, arranging, canNudge, counting, freeMoves, fresh, hasShot, moveLeft, nudgeMax, mayCast, mayDo, placeable, score, whyNot } from '../engine/game';
import { MOST_WORDS, cleanWords, type Live, type Look, type Plan } from '../net/live';
import { crumb, report, watchGame } from './crash';
import { esc, keep, num, recall, render } from './dom';
import { speaker, type Sound } from './sound';
import { loadClip } from './sound/clip';
import { wear } from './colors';
import { measures } from './measures';
import { diceSize } from './prefs';
import { openSettings } from './settings';
import { onTop, openDialog, settle } from './top';
import { PENNANT_SIGN, purse, unitLabel } from './label';
import { cryHtml, ponderHtml, type Cry, type Ponder } from './ponder';
import { fleeTime } from './table/flee';
import { wreckTime, type How } from './table/wreck';
import { attackOf, castSound, cuesOf, museSound, sceneOf, type Attack } from './sound/cues';
import { peekCard, spellCard, spellText, unitCard } from './cards';
import { clash, duel, fallen, fate, journey, moved, newLines, part, screams, why, type Clash, type Fall } from './rolls';
import { ROWS, deal, featsOf, readingTime, viewOf, type Feat, type Sign, type View } from './feats';
import { clashHtml, clashTime, ending, fallHtml, fallTime, featHtml, finaleHtml, introHtml, roundHtml, roundTime } from './pomp';
import { explaining, openAt } from './glossary';
import { tintOf } from './table/magic';
import { MOST, Stage, type Cast, type Mood } from './table/stage';
import { MARK, OBJECTIVE, TICK, Table, type Climb, type Fight, type Marks, type Ring, type Tape } from './table/table';
import { DiceTray } from './table/dice';
import type { Mic, Voice } from '../net/voice';
import { canCast, castNeed, mendable, spare, spellTargets, tried } from '../engine/spells';

export interface Session {
  mode: 'hotseat' | 'ai' | 'host' | 'guest';
  /** The side this browser controls, or null when it controls both. */
  me: Player | null;
  state: GameState;
  /** Shown instead of the prompt, e.g. while reconnecting. Blocks input. */
  notice: string;
  /** The connection is gone for good, so `notice` is final. */
  ended?: boolean;
  send(a: Action): void;
  /** Lets the other player watch what this one is doing. Only online. */
  live?(m: Live): void;
  /** Talking to the other player. Only online. */
  voice?: Voice;
  /** What host and guest look like. Only online. */
  looks?: [Look, Look];
  /** Takes back the player's last decision, and all that the computer did since. Only against the AI. */
  undo?: { left(): number; go(): void };
  quit(): void;
  rematch: (() => void) | null;
}

/** Players always throw their own dice. Only the browser tests can have them thrown (`auto`) or left out (`off`), to save time. */
type DiceMode = 'throw' | 'auto' | 'off';
const diceMode = (): DiceMode => {
  const d = import.meta.env.DEV ? recall('test.dice') : null;
  return d === 'auto' || d === 'off' ? d : 'throw';
};
/** Does this loss come with the scream? Tests turn it on or off. */
const loud = (next: GameState, f: Fall) => { const t = import.meta.env.DEV ? recall('test.scream') : null; return t === 'on' || (t !== 'off' && screams(next, f)); };
/** How long a cry of the computer stays on screen, in milliseconds. */
const CRY_TIME = 1500;

/** A move that has been planned but not confirmed. */
interface Ghost { to: Pt; path: Path | null; action: Action; note: string; /** Where the player clicked, if that isn't quite where it goes. */ asked?: Pt }
/** The storey of a building that the player chose for a unit. The roof counts as one more. It is forgotten some time after the unit leaves the building. */
interface Storey { unit: string; b: number; f: number; until: number }
/** How long that is, in milliseconds. */
const REMEMBER = 4000;
/** How close to a building a unit must be to be offered its ladder, and how far it is moved aside to fit on another floor, in inches. */
const BESIDE = 1, ASIDE = 1;
/** How long a gray button says why it is gray, in milliseconds. */
const EXCUSE = 2500;
/** A button that can't be used now if there is a `why`. It can still be pressed, and then says so. */
const grayed = (why: string) => (why ? `aria-disabled="true" data-why="${esc(why)}"` : '');
/** Inches for a button, rounded down so that it never promises too much. */
const inches = (n: number) => `${Math.floor(n * 10 + 1e-6) / 10}"`;
/** Two clicks this close together, in milliseconds, are a double click. */
const DOUBLE = 450;
/** With dice off, the time between the sounds of two log lines, in seconds, and how many are heard. */
const BEAT = 0.28, LINES = 9;
/** Room for the names and signs above the units, below a call-out, in pixels. */
const SIGNS = 48;
/** How long a spell is announced before its dice, in milliseconds, unless this player cast it. And with dice off, the seconds between its words and what they do. */
const HERALD = 1300, SPOKEN = 0.8;
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="box" d="M3 9v6h4l5 4V5L7 9z"/>', LOUD = `${SPEAKER}<path d="M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/></svg>`, HUSH = `${SPEAKER}<path d="M16 9.500l5 5M21 9.500l-5 5"/></svg>`;
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="box" x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>', TALKING = `${MIC}</svg>`, SILENT = `${MIC}<path d="M4 4l16 16"/></svg>`;
/** What the microphone button says, and what it explains. */
const MICS: Record<Mic, [text: string, title: string]> = {
  off: ['Mic: Off', 'Talk to the other player. The browser may ask for your microphone first'],
  asking: ['Mic: Asking', 'The browser is asking whether the game may use your microphone'],
  waiting: ['Mic: Connecting', 'Your microphone is on, but the other player can\'t hear you yet. Click to turn it off'],
  on: ['Mic: On', 'The other player can hear you. Click to turn your microphone off'],
};
/** A unit, and the button or the spot on the page that its card belongs to. */
interface Peek { id: string | null; from: HTMLElement | null; x: number; y: number }
interface Waiting extends Peek { timer: number; go: () => void }
/** Buttons whose `data-id` is a unit, and those that also have a card. Those for spells have the spell's number. */
const UNIT_BUTTONS = ['aim', 'fire', 'pick', 'mend', 'look', 'keep'].map(a => `[data-act=${a}]`).join(), CARD_BUTTONS = `${UNIT_BUTTONS},[data-act=spell]`;
const SPELL = '@spell ';
/** How long the pointer rests on a unit before its card opens, so that cards don't flash by on the way to something else. */
const PEEK_AFTER = 220;
/** How long an open card stays once the pointer has left its unit. */
const PEEK_STAYS = 400;
/** The narrowest a card may be beside the choices, in pixels. With less room it goes above them, where it covers part of the table. */
const CARD = 280;
/** Time to see what a fight did before the camera leaves, in milliseconds. */
const AFTER = 800;
/** How long a player can do nothing before they are told that it is their turn, and how often that is looked at, in milliseconds. */
const IDLE = 10_000, LOOK = 500;
/** How long "Your turn" stays on screen, in milliseconds. */
const CALL = 2200;
/** How long a message from the other player stays, in milliseconds: at least, and for each character. And how many are on show at once. */
const NOTE = 6000, NOTE_CHAR = 60, NOTES = 3;
/** How many messages stay in the battle log. */
const TALK = 100;
/** Height at the foot of the page that is kept for the choices when the whole table is shown, in pixels. */
const DOCK = 170;
/** A player who looks through the spells is heard only this often, in milliseconds. */
const MUSE = 700;
/** How often the other player is told where the unit in this player's hand is, in milliseconds. */
const TELL = 66;

/** A unit, or the objective about to be placed, in the player's hand. */
interface Held { unit: string; to: Pt; bad: string; /** The floor of a building where it would be deployed. */ into?: number; floor?: number }
/** Where a unit would be deployed: outside or on a roof, or with `into` on a floor of a building. */
type Berth = Pick<Extract<Action, { t: 'deploy' }>, 'to' | 'into' | 'floor'>;

const TITLE = document.title;
const NOT_THERE = 'Objectives go in the glowing area: outside both deployment zones, over 9" apart, and only where a miniature could stand: not in a wall or half against something high. Woods are out too.';

export class GameView {
  private sel: string | null = null;
  private look: string | null = null;
  private mode: Exclude<ActionKind, 'hold'> | null = null;
  private ghost: Ghost | null = null;
  private weapon = -1;
  private spell = -1;
  private picks: string[] = [];
  private boost = 0;
  private error = '';
  private tab: 'log' | 'units' = 'log';
  private abort = new AbortController();
  private lastSeq = -1;
  /** The state on show. It trails `ses.state` while dice are rolling, so results aren't given away. */
  private shown: GameState;
  private queue: GameState[] = [];
  private playing = false;
  /** Something is being played out on the table: a unit walking, or dice. Blocks input. */
  private rolling: 'walk' | 'dice' | false = false;
  /** Whose dice are on show, if they aren't this player's. */
  private thrower: string | null = null;
  /** What to go back to if the drag is called off. */
  private before: { ghost: Ghost | null; mode: Exclude<ActionKind, 'hold'> | null; loose: boolean; sel: string | null; storey: Storey | null } | null = null;
  /** What the table shows while a step is played out, when that isn't simply the state on show. */
  private staged: { state: GameState; pose: Marks['pose'] } | null = null;
  /** The fight on show: outlined on the table, with an arrow from a shooter to its target. */
  private fight: Fight | null = null;
  /** Units that ran away in the step on show. */
  private fled: Set<string> | null = null;
  private lastClick: { p: Pt; t: number } | null = null;
  private intro: HTMLDialogElement | null = null;
  private finale: HTMLDialogElement | null = null;
  /** Floating miniatures. Made when first needed, and null if the browser can't. */
  private stage: Stage | null | undefined;
  /** Resolves once the slides for the latest losses are over, while dice are off and nothing else waits for them. */
  private mourning: Promise<void> = Promise.resolve();
  /** The spell or special rules being called out. `timed` once all is told, and it only waits to be read. */
  private card: { views: View[]; timed: boolean } | null = null;
  private cardTimer = 0;
  private readers: (() => void)[] = [];
  /** Call-outs that go on while the player may already act, with dice off. The other side waits for them. */
  private telling: Promise<void> | null = null;
  private idle: (() => void)[] = [];
  private table: Table | null = null;
  private tray: DiceTray | null = null;
  private held: Held | null = null;
  /** The mode was chosen by dragging, so another drag may change it. */
  private loose = false;
  private tape: Tape | null = null;
  /** Units dropped where they can't stand while an army is arranged. Only this screen knows: in the game they still wait to be placed. */
  private astray = new Map<string, Pt>();
  /** The same before each step, by `seq`, for taking steps back. */
  private layouts = new Map<number, Map<string, Pt>>();
  private reaches = new Map<string, Pt[]>();
  private ways = new Map<string, number[]>();
  private doorways = new Map<string, Access | null>();
  private spots = new Map<string, Pt[][]>();
  private storey: Storey | null = null;
  /** The unit that was put down last while an army is arranged. It has the buttons for other floors. */
  private placed: string | null = null;
  private readonly dice = diceMode();
  /** The player wants to be able to take moves back. */
  private practice = recall('undo') === 'on';
  /** The scream has been heard, or would have been with the sound on, so that two screens stay in step. Once a match is enough. */
  private screamed = false;
  private open: boolean;

  constructor(private root: HTMLElement, private ses: Session) {
    this.shown = ses.state;
    this.lines = ses.state.log.length;
    this.seen = ses.state.seq;
    wear(ses.me, ses.looks && [ses.looks[0].color, ses.looks[1].color]);
    this.open = (recall('panel') ?? (innerWidth > 1500 ? 'open' : 'shut')) === 'open';
    root.innerHTML = `<div class="game">
      <div class="table"></div>
      <header class="bar"></header>
      <nav class="tools" aria-label="Table tools"></nav>
      <div class="dock">
        <div class="ponder" aria-hidden="true" hidden></div>
        <div class="feat" role="status" hidden></div>
        <p class="nudge" role="status" hidden></p>
        <div class="tray" role="group" aria-label="Dice tray" hidden></div><section class="prompt" aria-live="polite"></section>
      </div>
      <button class="show-panel" data-act="panel" title="Show the battle log and unit details (P)">Show battle log</button>
      <aside class="panel"><nav class="tabs"></nav><section class="detail"></section><section class="feed"></section>
        <form class="say" autocomplete="off" hidden><input maxlength="${MOST_WORDS}" enterkeyhint="send"><button>Send</button><small role="status"></small></form></aside>
      <div class="notes" role="log" aria-label="Messages" data-plain></div>
      <div class="banner" aria-hidden="true" hidden></div>
      <p class="turn" role="status" hidden></p>
      <div class="tip" hidden></div>
      <div class="excuse" role="status" data-plain hidden></div>
      <aside class="peek" aria-label="Unit details" hidden></aside>
    </div>`;
    const o = { signal: this.abort.signal };
    // Messages that lie on top of everything stay clear of the choices, see `--dock` in the styles.
    this.dockSize.observe(this.q('.dock'));
    root.addEventListener('click', e => this.onButton(e), o);
    root.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') this.excuse((e.target as Element).closest<HTMLElement>('[data-why]')); }, o);
    root.querySelector('.say')!.addEventListener('submit', e => { e.preventDefault(); this.say(); }, o);
    root.querySelector('.feat')!.addEventListener('click', () => { if (this.card?.timed) this.untell(); }, o);
    // Buttons that stand for a unit show its card too, by mouse or by keyboard.
    const ask = (e: Event) => {
      const b = (e.target as Element).closest<HTMLElement>(CARD_BUTTONS), id = b?.dataset.act === 'spell' ? SPELL + b.dataset.id : b?.dataset.id;
      if (b && id) this.peekAt(id, b); else if (this.peek?.from || this.wait?.from) this.peekAt(null);
    };
    root.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      ask(e);
      const part = (e.target as Element).closest<HTMLElement>('[data-hint]');
      if (part || this.hinting) this.hint(part, e.clientX, e.clientY);
    }, o);
    root.addEventListener('focusin', e => { if ((e.target as Element).matches(':focus-visible')) ask(e); }, o);
    root.addEventListener('focusout', () => { if (this.peek?.from || this.wait?.from) this.peekAt(null); }, o);
    root.addEventListener('pointermove', e => this.approach(e.clientX, e.clientY), o);
    root.addEventListener('pointerdown', () => { if (this.hinting) this.hint(null); }, { ...o, capture: true });
    root.addEventListener('pointerdown', e => { if (!(e.target as Element).closest('.peek')) this.closePeek(); }, { ...o, capture: true });
    window.addEventListener('keydown', e => this.onKey(e), o);
    window.addEventListener('resize', () => this.fit(), o);
    for (const e of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(e, () => this.stir(), { ...o, capture: true, passive: true });
    window.addEventListener('pointermove', e => { if (e.buttons) this.stir(); }, { ...o, capture: true });
    document.addEventListener('visibilitychange', () => this.nameTab(), o);
    this.watch = window.setInterval(() => this.nudge(), LOOK);
    try {
      this.table = new Table(root.querySelector('.table')!, ses.state, ses.me ?? 0, {
        foe: ses.me === null ? null : other(ses.me),
        covers: () => this.covers(),
        tap: (p, id) => this.onBoard(p, this.unit(id)),
        hover: (p, id, x, y) => this.onHover(p, this.unit(id), x, y),
        canDrag: id => this.canDrag(id),
        storey: p => this.storeyAt(p),
        drag: (id, p, over, done) => this.onDrag(id, p, over, done),
        undrag: () => this.undrag(),
        measure: (a, b, from, to) => this.onMeasure(a, b, this.unit(from), this.unit(to)),
      });
      this.tray = new DiceTray(root.querySelector('.tray')!, this.table, ses.me);
      this.tray.share = ses.live ?? null;
      // Without another screen there is only one player to ask.
      this.tray.mm = p => (ses.looks && ses.me !== null && p === other(ses.me) ? ses.looks[p].mm : diceSize());
    } catch (e) {
      console.error(e);
      report(e, true);
      root.querySelector('.table')!.innerHTML = '<p class="no-3d">This browser could not start 3D graphics, which the table needs. Try turning on hardware acceleration in its settings, or use another browser.</p>';
    }
    // Lets you poke at a running game from the console during development.
    if (import.meta.env.DEV) Object.assign(window, { game: ses, table: this.table, tray: this.tray, speaker });
    if (ses.voice) {
      const tools = root.querySelector('.tools')!, hears = (e: Event) => (e.target as Element).matches('[data-act=hear]');
      tools.addEventListener('pointerdown', e => { this.tuning = hears(e); }, o);
      // The keys belong to the table again once the slider has been let go.
      for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, () => { if (this.tuning) window.setTimeout(() => { this.tuning = false; tools.querySelector<HTMLElement>('[data-act=hear]')?.blur(); this.drawTools(); }); }, o);
      tools.addEventListener('input', e => {
        if (!hears(e)) return;
        const at = e.target as HTMLInputElement;
        speaker.ignoring = false;
        speaker.setLevel('voice', +at.value / 100);
        at.nextElementSibling!.textContent = `${at.value}%`;
        tools.querySelector('[data-act=ignore]')?.setAttribute('aria-pressed', 'false');
      }, o);
      ses.voice.changed = () => this.hearOut();
      ses.voice.failed = why => this.pop('Voice chat', why, '');
      this.talked = ses.voice.theirs;
    }
    speaker.playMusic(true);
    void loadClip();
    watchGame(() => ({ mode: ses.mode, me: ses.me, notice: ses.notice, state: ses.state }));
    crumb('Game on screen', ses.mode, ses.state.map, `seq ${ses.state.seq}`);
    this.adopt(ses.state);
    this.fit();
    if (untouched(ses.state)) this.welcome();
    else this.hadTurn = this.mine;
  }

  /** Tells the page how much of its foot is taken up. */
  private dockSize = new ResizeObserver(() => document.documentElement.style.setProperty('--dock', `${Math.round(innerHeight - this.q('.dock').getBoundingClientRect().top)}px`));

  destroy() {
    this.abort.abort();
    this.dockSize.disconnect();
    document.documentElement.style.removeProperty('--dock');
    settle(this.root);
    watchGame(null);
    if (this.ses.voice) this.ses.voice.changed = this.ses.voice.failed = () => {};
    this.notes.forEach(clearTimeout);
    clearTimeout(this.crying);
    clearInterval(this.watch);
    clearTimeout(this.calling);
    document.title = TITLE;
    clearTimeout(this.telltale);
    speaker.playMusic(false);
    this.idle = [];
    this.queue = [];
    this.unveil();
    this.hush();
    this.stage?.destroy();
    this.tray?.destroy();
    this.table?.destroy();
  }

  private get s() { return this.shown; }
  private get mine() {
    return this.s.phase !== 'over' && !this.ses.notice && !this.rolling && !this.queue.length && (this.ses.me === null || actor(this.s) === this.ses.me);
  }
  private unit(id: string | null) { return this.s.units.find(u => u.id === id) ?? null; }

  /** Shows the computer thinking, on top of the words that say so, or puts that away. */
  ponder(step: Ponder | null) {
    const el = this.q('.ponder') as HTMLElement, cried = el.classList.contains('cry');
    clearTimeout(this.crying);
    el.classList.remove('cry', 'move', 'attack');
    if (step && (el.hidden || cried)) el.innerHTML = ponderHtml();
    el.hidden = !step;
    el.classList.toggle('face', step === 'face' || step === 'hum');
    el.classList.toggle('hum', step === 'hum');
  }
  /** The timer that puts a cry away. */
  private crying = 0;
  /** The computer calls something out as it acts. It stays up for a moment while the action begins. */
  cry(c: Cry) {
    this.ponder(null);
    const el = this.q('.ponder') as HTMLElement;
    el.innerHTML = cryHtml(c);
    el.classList.add('cry', c.mood);
    el.hidden = false;
    this.crying = window.setTimeout(() => this.ponder(null), CRY_TIME);
  }

  // ---- Watching each other ----

  /** The other player's browser tells what they do. Older versions of the game don't. */
  private heard = false;
  /** What the other player is thinking of doing. */
  private rival: Plan | null = null;
  /** The last state that this player has seen played out. */
  private seen = -1;
  /** The other player's browser says what is going on there. */
  overhear(m: Live) {
    if (m.k === 'say') return this.note(m.text);
    if (m.k === 'look') {
      // The host may have changed the measurements while the settings are open here.
      const unit = this.ses.mode === 'guest' && this.root.querySelector<HTMLInputElement>(`.settings-box [name=measures][value=${m.units}]`);
      if (unit) unit.checked = true;
      return this.tray?.resize();
    }
    this.heard = true;
    if (m.k === 'done') { if (this.tray) this.tray.over = Math.max(this.tray.over, m.seq); }
    else if (m.k !== 'plan') this.tray?.deliver(m);
    else { this.rival = m; if (this.watching()) this.drawTable(); }
  }
  /** Lets the other player know if this one has changed the size of the dice or the measurements. */
  private tellLook() {
    const { me, looks } = this.ses;
    if (!looks || me === null) return;
    const now: Look = { ...looks[me], mm: diceSize(), units: measures() };
    if (now.mm === looks[me].mm && now.units === looks[me].units) return;
    looks[me] = now;
    this.ses.live?.(now);
  }
  /** The other player's plan, if it is about what is on show. */
  private watching(): Plan | null {
    const r = this.rival, me = this.ses.me;
    return r && me !== null && !this.mine && !this.rolling && !this.queue.length && r.seq === this.s.seq && actor(this.s) !== me ? r : null;
  }
  /** The route of the other player's plan, worked out here, so that it always follows the rules. */
  private routeOf(r: Plan): Path | null {
    const key = JSON.stringify([r.seq, r.unit, r.to, r.act, r.at, r.into, r.floor]);
    if (this.traced.key === key) return this.traced.path;
    const s = this.s, u = this.unit(r.unit), foe = this.unit(r.at[0] ?? null);
    let path: Path | null = null;
    if (u && r.act && r.to && s.phase === 'play' && !s.active && !s.pending.length && u.status === 'board' && u.owner === actor(s))
      path = r.act !== 'charge' ? r.into === undefined ? pathTo(s, u, r.to, moveLeft(s, u, r.act)) : enterPath(s, u, r.into, moveLeft(s, u, r.act), r.floor, r.to) : foe?.status === 'board' && foe.owner !== u.owner ? chargePath(s, u, foe, moveLeft(s, u, 'charge')) : null;
    this.traced = { key, path };
    return path;
  }
  private traced: { key: string; path: Path | null } = { key: '', path: null };
  /** Adds the other player's plan to what is on the table. */
  private showPlan(out: Marks, r: Plan) {
    const u = this.unit(r.unit);
    for (const id of r.at) out.rings.set(id, 'look');
    if (this.s.phase === 'objectives') { if (counting(this.s)) return; out.objective = r.to; out.carried = r.to && r.held ? 'there' : null; return; }
    if (!u || u.status === 'dead') return;
    out.rings.set(u.id, 'sel');
    if (!r.to) return;
    const path = r.bad ? null : this.routeOf(r), foe = r.act === 'charge' ? this.unit(r.at[0] ?? null) : null;
    // A unit that is being deployed has no route, only a floor.
    const room = this.s.phase !== 'play' && r.into !== undefined && mayEnter(this.s, u, r.into) && (r.floor ?? 0) < floorsOf(this.s.terrain[r.into]) ? r : path;
    out.pose = { unit: u.id, to: r.to, route: path?.pts ?? null, bad: r.bad, held: r.held, far: true, lanes: path?.lanes, into: room?.into, floor: room?.floor };
    if (path && !out.tape) out.tape = { pts: path.pts, text: `${r.act![0].toUpperCase()}${r.act!.slice(1)} ${path.len.toFixed(1)}"` };
    if (foe?.models.length) out.aim = { unit: u.id, at: foe.models[0] };
  }

  private told = '';
  private toldAt = 0;
  private telltale = 0;
  /** Tells the other player what this one is planning, if that has changed. Not too often, unless it has to be `now`. */
  private share(now = false) {
    if (!this.ses.live || !this.mine) return;
    const s = this.s, g = this.move, h = this.held, a = g?.action, flag = s.phase === 'objectives';
    const plan: Plan = {
      k: 'plan', seq: s.seq, unit: flag ? null : h?.unit ?? s.pending[0]?.unit ?? this.sel, to: h?.to ?? g?.to ?? null, held: !!h, bad: !!h?.bad,
      act: a?.t === 'activate' && a.action !== 'hold' ? a.action : null, at: a?.t === 'activate' && a.action === 'charge' ? [a.target] : this.picks,
      ...((a?.t === 'activate' || a?.t === 'deploy') && 'into' in a && a.into !== undefined ? { into: a.into, ...(a.floor ? { floor: a.floor } : {}) } : {}),
      ...(this.spell >= 0 && this.caster() ? { spell: this.spell } : {}),
    };
    const text = JSON.stringify(plan), wait = this.toldAt + TELL - performance.now();
    if (text === this.told) return;
    if (!now && wait > 0) { this.telltale ||= window.setTimeout(() => { this.telltale = 0; this.share(); }, wait); return; }
    this.told = text;
    this.toldAt = performance.now();
    this.ses.live(plan);
  }

  // ---- Messages ----

  /** What the players have said, and how many lines the battle log had then. It is never part of the game, and gone after a reload. */
  private talk: { p: Player; text: string; at: number }[] = [];
  /** How many lines the battle log has had, with those that have since been dropped from its start. */
  private lines: number;
  private keepWords(p: Player, text: string) {
    this.talk.push({ p, text, at: this.lines });
    if (this.talk.length > TALK) this.talk.shift();
    this.drawText();
  }
  /** Sends what has been typed to the other player. */
  private say() {
    const box = this.q('.say input') as HTMLInputElement, text = cleanWords(box.value);
    if (!text || !this.ses.live || this.ses.notice) return;
    this.ses.live({ k: 'say', text });
    box.value = '';
    this.keepWords(this.ses.me ?? 0, text);
    speaker.play('select');
    const sent = this.q('.say small');
    sent.textContent = 'Sent';
    window.setTimeout(() => { sent.textContent = ''; }, 1500);
  }
  /** Timers that put messages away. */
  private notes = new Set<number>();
  /** The other player has something to say. It pops up over everything else for a while. */
  private note(text: string) {
    const from = other(this.ses.me ?? 0);
    this.pop(this.s.names[from], text, '<button data-act="reply">Reply</button>');
    this.keepWords(from, text);
  }
  /** Shows a message on top of everything for a while. `acts` is the HTML of its buttons, without the one that closes it. */
  private pop(title: string, text: string, acts: string) {
    const all = this.q('.notes') as HTMLElement, el = document.createElement('div');
    el.className = `note p${other(this.ses.me ?? 0)}`;
    el.innerHTML = `<b>${esc(title)}</b><p>${esc(text)}</p><div class="acts">${acts}<button class="quiet" data-act="heard">Close</button></div>`;
    all.append(el);
    while (all.children.length > NOTES) all.firstElementChild!.remove();
    onTop(all, this.q('.game'));
    speaker.play('note');
    this.unread = document.hidden;
    this.nameTab();
    // Nobody reads it while the page is in the background.
    let left = NOTE + NOTE_CHAR * text.length;
    const timer = window.setInterval(() => {
      if (el.isConnected && (document.hidden || el.matches(':hover, :focus-within') || (left -= LOOK) > 0)) return;
      clearInterval(timer);
      this.notes.delete(timer);
      this.unnote(el);
    }, LOOK);
    this.notes.add(timer);
  }
  private unnote(el: Element | null) {
    const all = this.q('.notes') as HTMLElement;
    el?.remove();
    if (!all.children.length) all.hidePopover?.();
  }
  /** A message came while the page was in the background. */
  private unread = false;
  /** Opens the battle log, where the answer is typed. */
  private reply() {
    // It can't be typed into while a dialog is open.
    this.begin();
    for (const d of this.root.querySelectorAll('dialog')) d.close();
    this.tab = 'log';
    if (!this.open) { this.open = true; keep('panel', 'open'); this.fit(); }
    this.draw();
    (this.q('.say input') as HTMLElement).focus();
  }

  // ---- Voice chat ----

  /** The player is moving the slider for the other one's voice. */
  private tuning = false;
  /** This player knows by now that the other one can be heard. */
  private talked = false;
  /** Somebody's microphone was turned on or off, or got through. */
  private hearOut() {
    const v = this.ses.voice!, to = this.s.names[other(this.ses.me ?? 0)];
    this.drawBar();
    this.drawTools();
    if (!v.theirs || this.talked) return;
    this.talked = true;
    if (v.mic === 'off') this.pop(to, 'has turned on their microphone. You can hear them now.', '<button data-act="mic">Talk back</button>');
  }
  /** Who has a microphone on. */
  private talks(p: Player) {
    const v = this.ses.voice;
    return !!v && (p === this.ses.me ? v.mic === 'on' || v.mic === 'waiting' : v.theirs);
  }

  // ---- A nudge for whoever is to act ----

  /** This player was already the one to act. */
  private hadTurn = false;
  private calling = 0;
  /** Tells the player that it is their turn again, once what the other side did has been shown. */
  private callTurn() {
    if (this.ses.me === null || this.playing || this.intro) return;
    const now = this.mine, el = this.q('.turn') as HTMLElement;
    if (now && !this.hadTurn) {
      speaker.play('turn');
      el.textContent = this.s.pending.length ? 'Your decision' : 'Your turn';
      el.hidden = false;
      clearTimeout(this.calling);
      this.calling = window.setTimeout(() => { el.hidden = true; }, CALL);
    } else if (!now) el.hidden = true;
    this.hadTurn = now;
  }
  /** While the page is in the background nothing is played out or heard, so the tab's name says whose turn it is. */
  private nameTab() {
    const s = this.ses.state, wait = document.hidden && this.ses.me !== null && !this.ses.notice && s.phase !== 'over' && actor(s) === this.ses.me;
    if (!document.hidden) this.unread = false;
    document.title = this.unread ? `New message! ${TITLE}` : wait ? `Your turn! ${TITLE}` : TITLE;
  }

  private watch = 0;
  private stirred = performance.now();
  private waitsFor = '';
  /** The player does something, so they know. */
  private stir() { this.stirred = performance.now(); (this.q('.nudge') as HTMLElement).hidden = true; }
  /** Reminds a player who has done nothing for a while that the game waits for them. */
  private nudge() {
    const dice = !!this.tray?.waiting, turn = this.mine && !this.playing && !this.card;
    const on = this.root.querySelector('dialog[open]') ? '' : dice ? 'dice' : turn ? `turn ${this.s.seq}` : '';
    if (on !== this.waitsFor) { this.waitsFor = on; this.stir(); }
    const el = this.q('.nudge') as HTMLElement;
    if (!on || !el.hidden || performance.now() - this.stirred < IDLE) return;
    el.textContent = dice ? 'Your dice are waiting' : this.ses.me === null ? `${this.s.names[actor(this.s)]}, it's your turn` : 'It\'s your turn';
    el.hidden = false;
  }

  /** Call after the session's state or notice changes. */
  update() {
    this.nameTab();
    if (this.tray) {
      // Whoever has moved on has thrown all their dice.
      this.tray.over = Math.max(this.tray.over, this.ses.state.seq - 1);
      const back = this.tray.alone && !this.ses.notice;
      this.tray.alone = !!this.ses.notice;
      // What was said while the connection was down is lost.
      if (back) { this.told = ''; this.ses.live?.({ k: 'done', seq: this.seen }); }
    }
    if (!this.q('.ponder').classList.contains('cry')) this.ponder(null);
    if (this.ses.ended) this.begin();
    // The other player may have left, which takes away the rematch.
    if (this.finale) this.finale.querySelector('.acts')!.innerHTML = this.endActs(true);
    const next = this.ses.state, last = this.queue[this.queue.length - 1] ?? this.shown;
    // Arranging an army has nothing to play out, and the next unit may be picked up at once.
    if (next.seq !== last.seq) crumb(`seq ${next.seq}`, next.phase, `round ${next.round}`, next.log.at(-1)?.text ?? '');
    if (this.ses.notice) crumb('Notice', this.ses.notice);
    if (next.seq !== last.seq && !this.queue.length && arranging(this.shown) && arranging(next)) this.adopt(next);
    else if (next.seq !== last.seq) {
      this.queue.push(next);
      // The camera may still be on its way back. What was just decided can't be decided twice.
      if (this.playing) this.drawText();
      this.play();
    } else this.draw();
  }

  /** Runs `f` once everything that has happened so far has been shown. The AI waits for this. */
  whenIdle(f: () => void) { if (this.playing || this.intro || this.telling) this.idle.push(f); else f(); }

  /** Shows waiting states one at a time: first the move, then the dice, then what they did. */
  private async play() {
    if (this.playing) return;
    this.playing = true;
    const gone = this.abort.signal;
    while (this.queue.length && !gone.aborted) {
      // The player's own steps put call-outs away, see `send`. The other side's wait until they have been read.
      if (this.telling) { await this.telling; if (gone.aborted) return; }
      // Never fall far behind the real game.
      if (this.queue.length > 2) this.queue.splice(0, this.queue.length - 1);
      const next = this.queue.shift()!, show = this.dice !== 'off' && !!this.table;
      const was = this.shown, feats = featsOf(was, next), theirs = (f: Feat) => this.ses.me !== null && f.p !== this.ses.me;
      // What players have just chosen to do is no news to them. Units still off the table are told of once they stand on it.
      const news = feats.filter(f => f.by.status === 'board' && (!f.chosen || theirs(f))), late = feats.filter(f => f.by.status !== 'board' && theirs(f));
      // It may have to walk to where it casts first.
      const walks = show && (next.start?.used ?? 0) > (was.start?.used ?? 0);
      if (!walks) this.plead(next, show);
      if (show) await this.perform(next, gone, news, late);
      if (gone.aborted) return;
      if (walks) this.plead(next, show);
      const falls = fallen(this.shown, next), ends = falls.map(f => ({ ...f, how: fate(this.shown, next, f) })), plan = this.planned() ?? this.foreseen(next);
      let quiet: Promise<void> | null = null;
      if (!show) {
        const banner = this.brief(next, gone, falls.length > 0, feats.filter(f => news.includes(f) || late.includes(f)));
        // Without dice, the player's own move is played out here, like everyone else's.
        if (plan) this.table?.putBack(plan.unit, this.unit(plan.unit)!.models);
        this.rival = null;
        if (news.some(theirs)) {
          // Units move, but losses wait until it has been read why.
          this.rolling = 'walk';
          this.ghost = this.held = this.tape = null;
          this.staged = { state: moved(was, next), pose: null };
          this.drawTable();
          this.drawText();
          // Whatever is on show may be read to the end, but no more comes once the real game has moved on.
          await this.recount(news, was, gone, banner, () => this.queue.length > 1);
        } else if (news.length) quiet = banner ?? Promise.resolve();
      }
      if (gone.aborted) return;
      this.seen = next.seq;
      this.ses.live?.({ k: 'done', seq: next.seq });
      this.rolling = false;
      // The other side's losses first, so that a shared fate ends on your own.
      ends.sort((a, b) => +(a.owner === this.ses.me) - +(b.owner === this.ses.me));
      this.fled = new Set(falls.flatMap(f => f.losses.filter(l => l.ran).map(l => l.unit.id)));
      this.adopt(next);
      if (actor(next) !== this.ses.me) this.hadTurn = false;
      if (quiet) this.aside(news, was, gone, quiet);
      if (!show && falls.length) this.mourning = (this.telling ?? Promise.resolve()).then(() => this.mourn(ends, next, gone));
      else if (this.telling) this.mourning = this.telling;
      if (late.length) { if (show) await this.table!.settled(); await this.recount(late, was, gone); if (gone.aborted) return; }
      if (show) { await this.table!.settled(); await this.mourn(ends, next, gone); if (gone.aborted) return; await this.aftermath(next, gone); }
      // Last of all, when everything that happened in the round has been seen. The end of the match has its own slide.
      if (was.round && next.round > was.round && next.phase !== 'over') {
        const over = () => (gone.aborted || this.shown.round !== next.round ? Promise.resolve() : this.slide(roundHtml(next, this.ses.me), roundTime, 'whoosh.start', show));
        if (show) await over(); else this.mourning = this.mourning.then(over);
      }
    }
    this.playing = false;
    if (gone.aborted) return;
    this.rest();
    this.callTurn();
    this.drawTools();
    if (this.shown.phase === 'over' && !this.finale) void this.mourning.then(() => { if (!gone.aborted) this.finish(); });
  }

  /** A decision can be taken back while the player is to act, and once the game is over. Never while something plays out. */
  private get canUndo() { return this.practice && !!this.ses.undo?.left() && !this.playing && (this.mine || this.shown.phase === 'over'); }
  /** Shows the session's state as it is after a step back. Nothing is played out. */
  rewind() {
    this.ponder(null);
    this.finale?.close();
    this.unveil();
    this.closePeek();
    this.hush();
    // The computer may have been waiting for a call-out to be read. It thinks again.
    this.idle = [];
    this.tray?.clear();
    this.fight = null;
    this.table?.rewind();
    this.astray = new Map(this.layouts.get(this.ses.state.seq));
    this.adopt(this.ses.state);
    // A unit that was put right by the step taken back goes back along with it.
    if (this.righted() && this.ses.undo?.left()) return this.ses.undo.go();
    this.fit();
    speaker.play('slup');
    void this.table?.release();
  }
  /** With dice off nothing waits, so the fight is only pointed out while play goes on. */
  private brief(next: GameState, gone: AbortSignal, losses: boolean, feats: Feat[]): Promise<void> | null {
    let attack: Attack | null = null, beat = 0;
    // Whatever has a call-out is heard along with that.
    const lines = newLines(this.shown, next), aloud = lines.filter(l => !feats.some(f => f.lines.some(k => k === l))).slice(-LINES);
    for (const l of lines) {
      attack = attackOf(l, this.shown) ?? attack;
      if (!aloud.includes(l)) continue;
      const list = cuesOf(l, this.shown, attack);
      if (list.length) speaker.cue(list, beat++ * BEAT);
      if (/ jumps( and falls)?$/.test(l.text)) speaker.play('jump', { delay: beat++ * BEAT });
    }
    const war = duel(this.shown, next), fight = clash(this.shown, next);
    // The slide for the losses would cover it at once.
    const banner = fight && !losses ? this.banner(fight) : null;
    if (!war) return banner;
    const f = this.fight = { from: war.a.id, to: war.b.id, melee: war.kind === 'melee' };
    window.setTimeout(() => { if (this.fight !== f || gone.aborted) return; this.fight = null; this.drawTable(); }, 3200);
    return banner;
  }

  // ---- Calling out spells and special rules ----

  /** Puts a call-out on show and marks its units. With `done` it goes away once it has been read. */
  private tell(views: View[], done: boolean) {
    clearTimeout(this.cardTimer);
    // They share the space above the choices.
    this.ponder(null);
    const el = this.q('.feat') as HTMLElement;
    el.innerHTML = featHtml(views, done);
    el.classList.toggle('done', done);
    el.hidden = false;
    this.card = { views, timed: done };
    if (done) this.linger();
    this.drawTable();
  }
  /** Gives the player the full time to read what is on show, from now. */
  private linger() {
    clearTimeout(this.cardTimer);
    if (this.card?.timed) this.cardTimer = window.setTimeout(() => this.untell(), readingTime(this.card.views));
  }
  private untell() {
    clearTimeout(this.cardTimer);
    if (this.card) {
      this.card = null;
      (this.q('.feat') as HTMLElement).hidden = true;
      if (!this.abort.signal.aborted) this.drawTable();
    }
    this.readers.splice(0).forEach(f => f());
  }
  /** Resolves once the call-out on show has been read or clicked away. */
  private read(): Promise<void> { return this.card?.timed ? new Promise(ok => this.readers.push(ok)) : Promise.resolve(); }
  /** Puts away what is being told, along with anything still to come. */
  private hush() { this.telling = null; this.untell(); }
  /** Tells everything about these at once, for when no dice are shown. `first` is waited for. */
  private async recount(feats: Feat[], was: GameState, gone: AbortSignal, first: Promise<void> | null = null, stale = () => false) {
    if (first) await first;
    for (const views of deal(feats)) {
      if (gone.aborted || stale()) return;
      this.tell(views, true);
      const [{ feat }] = views;
      let attack: Attack | null = null, at = 0;
      if (feat.kind === 'spell') { if (was.pending[0]?.t !== 'dispel') this.incant(feat.by, feat.spell); else speaker.play(castSound(feat.spell)); at = SPOKEN; }
      for (const l of views.flatMap(v => v.feat.lines)) {
        attack = attackOf(l, was) ?? attack;
        const list = cuesOf(l, was, attack);
        if (list.length) { speaker.cue(list, at); at += BEAT; }
      }
      await this.read();
    }
  }
  /** The same without holding anything up but the other side. The player's next step puts it away. */
  private aside(feats: Feat[], was: GameState, gone: AbortSignal, first: Promise<void>) {
    const mine: Promise<void> = this.telling = this.recount(feats, was, gone, first, () => this.telling !== mine).then(() => {
      if (this.telling !== mine || gone.aborted) return;
      this.telling = null;
      this.rest();
    });
  }
  /**
   * A spell is cast, for all to see and hear, whether or not it will work. `there` is the camera on its way to the Caster. The other
   * side's burst waits for it, because it may begin out of view. The player's own answers the click at once.
   */
  private incant(by: Unit, x: Spell | undefined, there: Promise<void> | null = null) {
    speaker.play(castSound(x));
    const burst = () => { if (x && !this.abort.signal.aborted) this.table?.cast(by.id, tintOf(x)); };
    if (there && this.ses.me !== null && by.owner !== this.ses.me) void there.then(burst); else burst();
  }
  /** A spell waits for someone to resist it. The table shows whom it is for, see `marks`. */
  private plead(next: GameState, show: boolean) {
    const p = next.pending[0];
    if (p?.t !== 'dispel' || this.shown.pending[0]?.t === 'dispel') return;
    const u = this.unit(p.unit);
    const there = show ? this.table!.lookAt([p.unit, ...p.targets], this.clearing()) : null;
    if (u) this.incant(u, next.spells[u.owner][p.spell], there);
  }
  /** Leaves the losses in view for a moment, then gives the player their camera back once the fight is over. */
  private async aftermath(next: GameState, gone: AbortSignal) {
    if (this.fight) {
      await new Promise(ok => window.setTimeout(ok, AFTER));
      if (gone.aborted) return;
      this.fight = null;
      this.drawTable();
    }
    const theirs = this.ses.me !== null && actor(next) !== this.ses.me;
    // Stay for striking back or resisting a spell, and while the opponent may shoot again.
    if (['strikeBack', 'dispel'].includes(next.pending[0]?.t ?? '') || (next.active && theirs) || this.queue.length) return;
    await this.table!.release();
  }
  /** The part of the table that stays clear once the dice tray is up, or with the tray as it is now. */
  private clearing(rolls = true) {
    const b = this.q('.table').getBoundingClientRect(), bar = this.q('.bar').getBoundingClientRect(), tools = this.q('.tools').getBoundingClientRect(), slim = innerWidth <= 960;
    const right = this.open && !slim ? this.q('.panel').getBoundingClientRect().left - b.left : b.width, edge = slim ? 14 : 60;
    const log = this.q('.show-panel').getBoundingClientRect(), card = this.q('.feat').getBoundingClientRect().height, top = (slim ? Math.max(tools.bottom, log.bottom) : bar.bottom) + (card ? SIGNS : 0) - b.top + 12;
    // A call-out lies on top of the tray.
    return { left: edge, right: right - edge, top, bottom: Math.max(top + 150, (rolls ? this.tray!.top() - card : this.tray!.edge()) - b.top - 12) };
  }
  /** What lies on top of the table. Buttons and names are too small to hide much, and a tray that dice were carried out of can be seen through. */
  private covers() {
    const boxes = (sel: string) => [...this.root.querySelectorAll<HTMLElement>(sel)].map(e => e.getBoundingClientRect()).filter(b => b.width && b.height);
    const hide = boxes('.dock > :not(.away, .ponder), .panel');
    const over = [...hide, ...boxes('.bar > *')];
    return { hide, over, block: [...over, ...boxes('.dock > :is(.away, .ponder), .tools > *, .show-panel, .notes > *, .peek')] };
  }
  private rest() { if (!this.playing && !this.intro && !this.telling) this.idle.splice(0).forEach(f => f()); }

  /** The player has chosen to hold, but not confirmed it yet. */
  private get holding() { const a = this.ghost?.action; return a?.t === 'activate' && a.action === 'hold'; }
  /** What is planned on the table. Holding, or going no further, changes nothing there. */
  private get move() { const g = this.ghost; return g?.action.t === 'activate' && !g.path ? null : g; }
  /** The way that is planned for an Advance or a Rush. A spell can be cast at the end of it, and then the unit may go on from there. */
  private get trip(): { path: Path; as: 'advance' | 'rush'; to: Pt; into?: number; floor?: number } | null {
    const g = this.ghost, a = g?.action;
    return g?.path && a?.t === 'activate' && (a.action === 'advance' || a.action === 'rush') ? { path: g.path, as: a.action, to: a.to, ...(a.into === undefined ? {} : { into: a.into, ...(a.floor ? { floor: a.floor } : {}) }) } : null;
  }
  /** The move that the player has just confirmed, if it is one along a path. */
  private planned() { const g = this.ghost; return g?.path && g.action.t === 'activate' ? { unit: g.action.unit, path: g.path } : null; }

  /** The route that the other player was seen planning, if that is what they then did. */
  private foreseen(next: GameState) {
    const r = this.rival, u = this.unit(r?.unit ?? null), act = next.active?.unit === u?.id ? next.active?.action : null;
    if (!r || !u || r.seq !== this.s.seq || !r.to || r.held || (act && act !== r.act)) return null;
    const path = this.routeOf(r), end = next.units.find(k => k.id === u.id)?.models[0], fell = newLines(this.s, next).some(l => l.text === `${u.def.name} jumps and falls`);
    return path && (r.act === 'charge' || fell || (end && dist(end, r.to) < 0.1)) ? { unit: u.id, path } : null;
  }

  /**
   * Plays out one step: the unit walks, a banner opens the fight, and each roll is thrown. A unit that has to jump
   * stops at the edge until the dice say whether it makes it. Spells and special rules are called out as their dice land.
   */
  private async perform(next: GameState, gone: AbortSignal, feats: Feat[], late: Feat[]) {
    const was = this.shown, lines = newLines(was, next), table = this.table!, tray = this.tray!;
    const plan = this.planned() ?? this.foreseen(next), posed = this.rival?.seq === was.seq && !!this.rival.to;
    // A new activation puts the last fight's dice away.
    if (!was.active && !was.pending.length) tray.clear();
    const trip = journey(was, next, plan), fight = clash(was, next), pts = trip?.path.pts ?? [], jumps = trip?.path.jumps ?? [];
    let walking = !!trip, now = was, at = 0, jump = 0;
    let attack: Attack | null = null;
    const hear = (l: LogEntry, fought = false) => { if (!late.some(f => f.lines.some(k => k === l))) speaker.cue(cuesOf(l, was, attack, fought)); };
    if (!walking && !lines.some(l => l.dice?.length) && !feats.length) { lines.forEach(l => hear(l)); return; }
    // The last objective is followed by a roll. It stands where it was placed meanwhile.
    if (next.objectives.length > was.objectives.length) { now = { ...was, objectives: next.objectives }; this.staged = { state: now, pose: null }; }
    const featOf = (l: LogEntry) => feats.find(f => f.lines.includes(l)), told = new Map<Feat, number>();
    /** A line of the log is out: its dice have landed, or it had none. Not a moment before. */
    const reveal = (l: LogEntry, fought = false) => {
      hear(l, fought);
      const f = featOf(l);
      if (!f) return;
      const n = (told.get(f) ?? 0) + 1, view = viewOf(f, n);
      told.set(f, n);
      // Rules that follow each other share one call-out.
      const others = f.kind === 'rule' && this.card?.views[0].feat.kind === 'rule' ? this.card.views.filter(v => v.feat !== f) : [];
      this.tell([...others, view].slice(-ROWS), f.kind === 'rule' || n === f.lines.length);
    };
    const herald = async (f: Feat) => {
      await arrive();
      if (gone.aborted) return;
      if (f.kind === 'spell') {
        this.tell([viewOf(f, 0)], false);
      }
      const there = table.lookAt([f.by.id, ...f.on.map(u => u.id)], this.clearing());
      if (f.kind === 'spell' && was.pending[0]?.t !== 'dispel') this.incant(f.by, f.spell, there);
      await there;
      if (!gone.aborted && f.kind === 'spell' && f.p !== this.ses.me) await new Promise(ok => window.setTimeout(ok, HERALD));
    };
    const war = duel(was, next);
    /** The dice have been seen. What matters now is who is marked, and by now the call-out has grown. So the tray makes room, and only then does the time to read begin. */
    const present = async (ids = [...(this.card?.views ?? []).flatMap(v => [...v.signs.keys()])]) => {
      tray.rest();
      this.rolling = 'walk';
      this.drawText();
      await table.lookAt(ids, this.clearing(false));
      if (!gone.aborted) this.linger();
    };
    /** Waits until the call-out on show has been read, before something else takes its place. */
    const finishReading = async () => {
      if (!this.card?.timed) return;
      await present();
      if (!gone.aborted) await this.read();
    };
    this.rolling = 'walk';
    this.ghost = this.held = this.tape = this.rival = null;
    // Whoever moves it has already put the unit there by hand. It goes back, and then makes the move for real.
    if (trip && (plan || posed)) table.putBack(trip.unit.id, trip.unit.models, trip.unit.inside, trip.unit.floor);
    const walk = async (to: Pt, route: Pt[] | null) => {
      this.staged = { state: now, pose: { unit: trip!.unit.id, to, route, bad: false, held: false, walk: true, lanes: trip!.path.lanes, into: trip!.path.into, floor: trip!.path.floor } };
      this.drawTable();
      await table.settled();
    };
    const settle = async (put?: Parameters<typeof moved>[2]) => {
      walking = false;
      // Units step apart after a melee, so not until its dice have been seen.
      now = was.pending[0]?.t === 'strikeBack' ? was : moved(was, next, put);
      this.staged = { state: now, pose: null };
      this.drawTable();
      await table.settled();
    };
    const arrive = async () => {
      if (now !== was || was.pending[0]?.t === 'strikeBack') return;
      if (walking) await walk(pts[pts.length - 1], pts.slice(at));
      await settle(trip ? { unit: trip.unit.id, to: pts[pts.length - 1], into: trip.path.into, floor: trip.path.floor, lanes: trip.path.lanes } : undefined);
    };
    this.drawText();
    for (const l of lines) {
      if (gone.aborted || this.queue.length > 1) break;
      const p = l.p === 0 || l.p === 1 ? l.p : undefined, strike = attackOf(l, was), f = featOf(l), up = this.card?.views[0].feat;
      // Nothing takes the place of a call-out before it has been read, except another rule, which joins it.
      if (f && up && up !== f && !(f.kind === 'rule' && up.kind === 'rule')) await finishReading();
      if (gone.aborted) return;
      if (f && !told.has(f) && (f.kind !== 'rule' || !war)) await herald(f);
      if (gone.aborted) return;
      attack = strike ?? attack;
      // The other side may answer within the same step.
      if (this.fight && war && p !== undefined && part(l.text) === 'start') {
        const [a, b] = war.a.owner === p ? [war.a, war.b] : [war.b, war.a];
        if (this.fight.from !== a.id) { this.fight = { ...this.fight, from: a.id, to: b.id }; this.drawTable(); }
      }
      if (!l.dice?.length) {
        if (part(l.text) === 'start') { await arrive(); if (!gone.aborted) tray.begin(l.text, p); }
        if (gone.aborted) return;
        reveal(l);
        continue;
      }
      const leap = / jumps( and falls)?$/.test(l.text), j = walking && leap ? jumps[jump++] : undefined;
      if (j) await walk(pts[j.i], pts.slice(at, j.i + 1));
      // An opponent's failed jump has no known route, so the unit at least stays put until its dice have landed.
      else if (!leap) await arrive();
      if (gone.aborted) return;
      if (war && l === war.line) {
        // First find the two on the table, then announce them, then point them out. The banner would cover a call-out.
        if (fight) await finishReading();
        if (gone.aborted) return;
        await table.lookAt([war.a.id, war.b.id], this.clearing());
        if (gone.aborted) return;
        speaker.setScene(war.kind);
        if (fight) await this.banner(fight);
        if (gone.aborted) return;
        // Some defenders strike before the unit that charged them.
        const [a, b] = l.p === war.b.owner ? [war.b, war.a] : [war.a, war.b];
        this.fight = { from: a.id, to: b.id, melee: war.kind === 'melee' };
        this.drawTable();
      }
      const me = p !== undefined && (this.ses.me === null || this.ses.me === p), remote = !me && p !== undefined && !!this.ses.live && this.heard, name = p === undefined ? '' : next.names[p];
      this.rolling = 'dice';
      this.thrower = me ? null : name;
      this.drawText();
      await tray.roll({ key: [next.seq, lines.length - lines.indexOf(l)], remote, dice: l.dice, need: l.need, p, why: why(l.text), text: l.text, melee: war?.kind === 'melee', attack, told: fought => reveal(l, fought), who: name === 'You' ? 'You roll' : name ? `${name} rolls` : 'Rolling' }, me && this.dice === 'throw');
      if (gone.aborted) return;
      this.rolling = 'walk';
      // It leaps either way. Whether it makes it is another matter.
      if (leap) speaker.play('jump');
      if (!j) continue;
      if (l.text.endsWith(' falls')) {
        // A unit that dies of the fall has no place in the next state, so it drops half way across.
        const a = pts[j.i], b = pts[j.i + 1], down = next.units.find(u => u.id === trip!.unit.id)?.models[0];
        await settle({ unit: trip!.unit.id, to: down ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } });
      } else { await walk(pts[j.i + 1], null); at = j.i + 1; }
    }
    if (gone.aborted) return;
    if (this.queue.length <= 1) await arrive();
    // Cut short because the real game has moved on. Then a spell still says how it went.
    else if (this.card && !this.card.timed) this.tell(this.card.views.map(v => viewOf(v.feat)), true);
    if (this.card) {
      await present(war ? [war.a.id, war.b.id] : undefined);
      if (gone.aborted) return;
    }
    await this.read();
    this.rolling = false;
  }

  /** Announces a fight over the whole screen. */
  private banner(c: Clash) { return this.slide(clashHtml(c), clashTime(c), `whoosh.${c.kind}`, this.dice !== 'off'); }
  /** Marks the loss of miniatures, in triumph or in sorrow, with the miniatures themselves. */
  private async mourn(falls: (Fall & { how: How | null })[], next: GameState, gone: AbortSignal) {
    let due = this.screamed ? undefined : falls.find(f => loud(next, f));
    if (due) this.screamed = true;
    const scream = () => { if (due) speaker.play('scream'); due = undefined; };
    for (const f of falls) {
      if (gone.aborted) return;
      // Not while the real game has moved on. The other player hears the scream all the same, so this one does too.
      if (this.queue.length > 1 || this.shown.seq < next.seq) return scream();
      speaker.play(f.owner === this.ses.me ? 'loss' : 'triumph', { whole: f.losses.some(l => !l.left), gain: 0.8, delay: 0.35 });
      const count = (ran: boolean) => Math.min(MOST, f.losses.reduce((a, l) => a + (l.ran === ran ? l.models : 0), 0)), ran = count(true), sad = f.owner === this.ses.me;
      await this.slide(fallHtml(f, next.names, this.ses.me), Math.max(fallTime(f), f.how ? wreckTime(count(false)) : 0, ran ? fleeTime(ran) : 0), sad ? 'whoosh.lost' : 'whoosh.won', this.dice !== 'off', {
        cast: f.losses.map(l => ({ def: l.unit.def, owner: f.owner, count: l.models, from: l.left, left: l.left, ran: l.ran })), mood: sad ? 'ghost' : 'proud', how: f.how, breaks: () => { if (f === due) scream(); },
      });
      // The slide was closed before anything broke.
      if (f === due && !gone.aborted) scream();
    }
  }
  /** Shows something over the whole screen. If it `holds` the game, a click or a key ends it early. */
  private slide(html: string, time: number, sound: Sound, holds = false, show?: { cast: Cast[]; mood: Mood; how: How | null; /** The first one breaks or runs. */ breaks: () => void }): Promise<void> {
    this.unveil();
    this.closePeek();
    speaker.play(sound);
    const el = this.q('.banner') as HTMLElement;
    el.innerHTML = html;
    el.classList.toggle('holds', holds);
    el.style.setProperty('--time', `${time}ms`);
    el.hidden = false;
    if (show) this.float(el, show.cast, show.mood, { how: show.how, breaks: show.breaks });
    return new Promise(done => {
      const end = () => { clearTimeout(timer); el.removeEventListener('click', end); window.removeEventListener('keydown', key, true); el.hidden = true; if (show && !this.finale) this.stage?.hide(); this.unveil = () => {}; done(); };
      const key = (e: KeyboardEvent) => { if (['Enter', 'Escape', ' '].includes(e.key) && !(e.target as Element).closest?.('input, textarea')) { e.preventDefault(); e.stopPropagation(); end(); } };
      const timer = window.setTimeout(end, time);
      if (holds) { el.addEventListener('click', end); window.addEventListener('keydown', key, true); }
      this.unveil = end;
    });
  }
  /** Lets miniatures float in the `.float` box of a slide. Without 3D the box is dropped, and the slide has only its words. */
  private float(el: Element, cast: Cast[], mood: Mood, end?: { how: How | null; breaks: () => void }) {
    const box = el.querySelector('.float');
    if (this.stage === undefined) try { this.stage = this.table ? new Stage() : null; } catch (e) { console.warn('No 3D for the slides', e); this.stage = null; }
    const noise = (n: 'step' | How) => {
      if (n === 'step') speaker.play('step.wood', { gain: 0.6 }); else speaker.play(`wreck.${n}`);
      // As the first one breaks or runs, not before: until then the slide has given nothing away.
      end?.breaks();
    };
    if (box && !this.stage?.show(box, cast, mood, end && { how: end.how, noise })) box.remove();
  }
  /** Ends the slide on show. */
  private unveil = () => {};

  // ---- Dialogs ----

  /** A little ceremony before the first objective. The AI waits for it. */
  private welcome() {
    const d = this.intro = document.createElement('dialog');
    d.className = 'intro';
    d.setAttribute('aria-label', 'The match is about to begin');
    d.innerHTML = introHtml(this.ses.state);
    speaker.play('whoosh.start');
    this.q('.game').append(d);
    openDialog(d, () => this.begin());
  }
  private begin() {
    const d = this.intro;
    if (!d) return;
    this.intro = null;
    settle(d);
    d.remove();
    this.rest();
    this.callTurn();
  }

  /** The curtain call: who won, and by how much. */
  private finish() {
    const s = this.shown, me = this.ses.me, end = ending(s, me);
    if (s.phase !== 'over' || this.finale) return;
    this.unveil();
    speaker.play(end === 'loss' ? 'loss' : 'triumph', { whole: true, gain: 0.8, delay: 0.4 });
    speaker.play('whoosh.start');
    const d = this.finale = document.createElement('dialog');
    d.className = 'intro finale';
    d.setAttribute('aria-label', 'The match is over');
    d.innerHTML = finaleHtml(s, me, score(s), this.endActs(true));
    this.q('.game').append(d);
    openDialog(d, () => { this.finale = null; this.stage?.hide(); d.remove(); this.draw(); });
    // The winners take a bow, or your own team is remembered.
    const cast = (list: Unit[]) => list.map(u => ({ def: u.def, owner: u.owner, count: u.status === 'dead' ? u.def.models : u.models.length || u.def.models }));
    if (end === 'loss') this.float(d, cast(s.units.filter(u => u.owner === me && u.status === 'dead')), 'ghost');
    else this.float(d, cast(s.units.filter(u => u.status !== 'dead' && (end === 'draw' || u.owner === s.winner))), 'proud');
    this.draw();
  }
  /** What can be done once a match is over. */
  private endActs(dialog: boolean) {
    return `${this.ses.rematch ? '<button class="main" data-act="rematch" autofocus>Play again</button>' : this.ses.mode === 'guest' && !this.ses.ended ? '<p>The host can start another game.</p>' : ''}
      ${dialog ? '<button data-act="stay-here">Look at the table</button>' : ''}${this.practice && this.ses.undo?.left() ? '<button data-act="undo">Take back last move</button>' : ''}<button data-act="quit">Back to menu</button>`;
  }

  private askToLeave() {
    if (this.s.phase === 'over' || this.ses.ended) return this.ses.quit();
    if (this.root.querySelector('.sure')) return;
    const d = document.createElement('dialog'), local = this.ses.mode === 'hotseat' || this.ses.mode === 'ai';
    d.className = 'sure';
    d.setAttribute('aria-labelledby', 'sure');
    d.innerHTML = `<h2 id="sure">Are you sure you want to leave?</h2><p>${local ? 'Your game is saved. You can pick it up again from the menu.' : this.ses.mode === 'host' ? 'The game will end for both players. It is saved, and you can resume it with your friend from the menu.' : 'The game will end for both players. The host can resume it later.'}</p>
      <div class="acts"><button class="main" data-act="stay-here" autofocus>Keep playing</button><button data-act="leave">Leave the match</button></div>`;
    this.q('.game').append(d);
    openDialog(d, () => d.remove());
  }

  private adopt(s: GameState) {
    if (s !== this.shown) this.lines += newLines(this.shown, s).length;
    this.shown = s;
    for (const id of [...this.astray.keys()]) if (!arranging(s) || this.unit(id)?.status !== 'waiting') this.astray.delete(id);
    this.staged = null;
    if (s.seq !== this.lastSeq) {
      this.lastSeq = s.seq;
      this.ghost = null; this.held = null; this.mode = null; this.loose = false; this.error = ''; this.weapon = -1; this.look = null; this.tape = null;
      this.spell = -1; this.picks = []; this.boost = 0; this.before = null; this.lastClick = null;
      this.reaches.clear(); this.ways.clear(); this.doorways.clear(); this.spots.clear(); this.storey = null;
      const u = this.unit(this.sel);
      if (s.active) this.sel = s.active.unit;
      else if (s.start) this.sel = s.start.unit;
      else if (!u || u.owner !== actor(s) || u.activated || u.status === 'dead' || s.phase !== 'play') this.sel = null;
      // Against the AI, players choose every unit themselves.
      if (this.mine && this.ses.mode !== 'ai') {
        const list = placeable(s, actor(s));
        if (list.length) this.sel = list[0].id;
      }
      this.pickWeapon();
    }
    this.draw();
  }

  /** Show why an action was refused. */
  fail(why: string) { this.error = why; this.ghost = null; this.draw(); }

  private pickWeapon() {
    const a = this.s.active, u = this.unit(a?.unit ?? null);
    if (!u || a!.stage !== 'shoot') return;
    this.weapon = u.def.weapons.findIndex((_, i) => foesOf(this.s, u).some(t => canShoot(this.s, u, i, t)));
  }

  private send(a: Action) {
    this.error = '';
    // Playing on means it has been read.
    this.hush();
    // The other player sees the unit where it ended up before they see it go.
    this.share(true);
    crumb('Player', a);
    this.layouts.set(this.ses.state.seq, new Map(this.astray));
    try { this.ses.send(a); } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      crumb('Refused', e.message);
      return this.fail(e.message);
    }
    // Moving one unit can make room for another.
    const u = this.righted();
    if (u) this.send({ t: 'deploy', unit: u.id, to: this.astray.get(u.id)! });
  }
  /** A misplaced unit that may now stand where it is. */
  private righted(): Unit | null {
    if (!arranging(this.s)) return null;
    for (const [id, to] of this.astray) { const u = this.unit(id); if (u && canDeploy(this.s, u, to)) return u; }
    return null;
  }

  private cancel() {
    if (this.table?.dragging) return this.table.undrag();
    if (!this.table?.measuring) this.storey = null;
    if (this.table?.measuring) { this.table.measuring = false; this.tape = null; }
    else if (this.spell >= 0) this.dropSpell();
    else if (this.ghost && this.loose) { this.ghost = null; this.mode = null; this.loose = false; }
    else if (this.ghost) this.ghost = null;
    else if (this.mode) this.mode = null;
    else if (!this.s.active) this.sel = this.s.phase === 'play' ? null : this.sel;
    this.look = null;
    this.draw();
  }

  // ---- Input ----

  private onKey(e: KeyboardEvent) {
    if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && this.ses.undo && this.practice && !(e.target as Element).closest?.('input:not([type=range]), select, textarea') && !this.root.querySelector('dialog[open]')) {
      e.preventDefault();
      if (this.canUndo) this.ses.undo.go();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input, select, textarea')) return;
    // Open dialogs handle their own keys.
    if (this.root.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') this.cancel();
    if (e.code === 'Space' && this.card?.timed && this.rolling !== 'dice' && !(e.target as Element).closest?.('button')) { e.preventDefault(); return this.untell(); }
    const act = { KeyM: 'measure', KeyT: 'above', KeyR: 'home', KeyP: 'panel' }[e.code];
    if (act) this.root.querySelector<HTMLElement>(`[data-act=${act}]`)?.click();
  }

  /** May the player to act put this unit down now? While arranging an army, that includes units already on the board. */
  private canPlace(u: Unit): boolean {
    const by = actor(this.s);
    return arranging(this.s) ? u.owner === by : placeable(this.s, by).includes(u);
  }

  private canDrag(id: string): boolean {
    if (id === OBJECTIVE) return this.mine && this.s.phase === 'objectives' && !counting(this.s);
    const s = this.s, u = this.unit(id);
    if (!u || !this.mine) return false;
    const pend = s.pending[0];
    if (pend) return pend.unit === id && pend.t !== 'strikeBack' && pend.t !== 'dispel';
    if (s.phase !== 'play') return this.canPlace(u);
    return !s.active && u.owner === actor(s) && fresh(s, u) && !u.shaken && !unitHas(u, 'Immobile');
  }

  /** A unit is being carried over the table. Nothing is final until Confirm. */
  private onDrag(id: string, p: Pt, over: string | null, done: boolean) {
    if (!this.canDrag(id)) return;
    this.before ??= { ghost: this.ghost, mode: this.mode, loose: this.loose, sel: this.sel, storey: this.storey };
    if (id === OBJECTIVE) return this.dragObjective(p, done);
    const s = this.s, u = this.unit(id);
    if (!u) return;
    if (this.sel !== id && !s.pending.length) { this.sel = id; this.mode = null; }
    this.look = null; this.error = ''; this.tape = null;
    this.tip(null);
    if (arranging(s)) return this.arrange(u, p, done);
    this.dropSpell();
    if (s.pending.length || s.phase !== 'play') {
      this.ghost = null;
      this.tryBoard(p, null);
    } else this.planMove(u, p, this.unit(over));
    const g = this.ghost as Ghost | null;
    this.held = done ? null : { unit: id, to: g?.to ?? p, bad: g ? '' : this.error, ...(g?.action.t === 'deploy' ? { into: g.action.into, floor: g.action.floor } : {}) };
    if (done) { this.before = null; this.draw(); } else this.drawTable();
  }
  /** Carries a unit while its army is being arranged. It stays where it is dropped, on the board or back on the shelf, even if it can't be there. */
  private arrange(u: Unit, p: Pt, done: boolean) {
    const shelf = depth(u.owner, p.y) < 0;
    this.ghost = null;
    const at = shelf ? null : this.settle(u, p);
    this.error = shelf || at ? '' : this.whyNotDeploy();
    if (!done) { this.held = { unit: u.id, bad: this.error, ...(at ?? { to: p }) }; return this.drawTable(); }
    this.before = this.held = this.sel = null;
    this.placed = u.id;
    if (at) return this.send({ t: 'deploy', unit: u.id, ...at });
    // Dropped beside the board, it goes back to where it was.
    const stray = !shelf && inBoard(p, 0), why = this.error;
    // The game no longer counts it as placed, so it keeps nobody from its old place.
    if ((shelf || stray) && u.status === 'board') this.send({ t: 'recall', unit: u.id });
    if (stray) this.astray.set(u.id, p); else if (shelf) this.astray.delete(u.id);
    this.error = why;
    if (stray) this.table?.setDown(p, 0.5);
    this.draw();
  }
  private dragObjective(p: Pt, done: boolean) {
    if (!this.held && !done) speaker.play('slup');
    if (done) this.table?.setDown(p, 0.5);
    this.error = canPlaceObjective(this.s, p) ? '' : NOT_THERE;
    // Dropped where it can't go, it returns to where it was.
    if (done) {
      this.ghost = this.error ? this.before!.ghost : this.objectiveAt(p);
      this.before = this.held = null;
      this.draw();
    } else { this.held = { unit: OBJECTIVE, to: p, bad: this.error }; this.tip(null); this.drawTable(); }
  }
  private objectiveAt(to: Pt): Ghost { return { to, path: null, action: { t: 'objective', to }, note: 'Objective here' }; }

  /** The drag was called off: everything goes back to how it was. */
  private undrag() {
    if (this.before) Object.assign(this, this.before);
    this.before = this.held = this.tape = null;
    this.look = null;
    this.error = '';
    this.draw();
  }

  /** Works out from where a unit is held whether that is an advance, a rush or a charge. */
  private planMove(u: Unit, p: Pt, over: Unit | null) {
    this.ghost = null;
    const free = !this.mode || this.loose;
    if (over && over.owner !== u.owner && (free || this.mode === 'charge')) {
      if (!u.def.weapons.some(isMelee) && !val(u.def, 'Impact')) { this.error = 'This unit has no melee attacks.'; return; }
      const no = whyNot(this.s, u, 'charge');
      if (no) { this.error = `${no}.`; return; }
      this.mode = 'charge'; this.loose ||= free;
      this.aimCharge(u, over);
      return;
    }
    if (this.mode === 'charge' && !free) { this.error = 'Drop it on an enemy to charge.'; return; }
    for (const m of free ? (['advance', 'rush'] as const).filter(m => mayDo(this.s, u, m)) : [this.mode as 'advance' | 'rush']) {
      this.mode = m; this.loose ||= free;
      if (this.aimAt(u, p, m)) return;
    }
    this.error = 'Out of reach, or too close to something.';
  }

  private onMeasure(a: Pt, b: Pt, from: Unit | null, to: Unit | null) {
    const on = (u: Unit | null) => (u?.status === 'board' ? u : null);
    const x = on(from), y = on(to);
    // Between units, measure from the nearest base edge to the nearest base edge, like the rules do.
    const near = (u: Unit, p: Pt) => u.models.reduce((m, k) => (dist(k, p) < dist(m, p) ? k : m));
    const edge = (u: Unit, p: Pt): Pt => { const m = near(u, p), d = dist(m, p), k = Math.min(1, baseRadius(u.def) / (d || 1)); return { x: m.x + (p.x - m.x) * k, y: m.y + (p.y - m.y) * k }; };
    if (x && y && x !== y) {
      let pair: [Pt, Pt] = [x.models[0], y.models[0]];
      for (const m of x.models) for (const n of y.models) if (dist(m, n) < dist(...pair)) pair = [m, n];
      this.tape = { pts: [edge(x, pair[1]), edge(y, pair[0])], text: `${gap(x, y).toFixed(1)}", ${this.sees(x, y) ? 'in sight' : 'no line of sight'}`, taut: true };
    } else {
      const s = x && x !== y ? edge(x, b) : a, e = y && x !== y ? edge(y, a) : b;
      const d = x && x !== y ? gapTo(x, b) : y && x !== y ? gapTo(y, a) : dist(a, b);
      this.tape = { pts: [s, e], text: `${d.toFixed(1)}"`, taut: true };
    }
    this.drawTable();
  }
  private sees(a: Unit, b: Unit) {
    return a.models.some(m => b.models.some(n => visiblePoints(m, n, baseRadius(b.def), this.s.terrain, a, b) > 0));
  }

  private onHover(p: Pt | null, u: Unit | null, x: number, y: number) {
    if (!p || this.held) { if (this.held) this.closePeek(); else this.peekAt(null); return this.tip(null); }
    const part = this.table!.partAt(x, y);
    if (part || this.hinting) this.hint(part, x, y);
    if (part) return this.peekAt(null);
    if (u) {
      this.peekAt(u.id, { x, y });
      // First the name, and the whole card for those who stay a moment.
      return this.tip(this.peek ? null : unitLabel(u), x, y);
    }
    this.peekAt(null);
    const t = this.s.terrain.find(k => ptInside(p, k)), info = t && infoOf(t);
    this.tip(info && !this.peek ? `<b>${nameOf(t!)}${t!.kind === 'high' || t!.kind === 'block' ? ` ${num(t!.h)}" high` : ''}</b> <span>${info.text}</span>` : null, x, y);
  }
  /** How far a unit is from the one that is selected. */
  private farOf(u: Unit): string {
    const me = this.unit(this.s.active?.unit ?? this.sel);
    if (!me || me === u || me.status !== 'board' || u.status !== 'board') return '';
    return `${gap(me, u).toFixed(1)}" from ${esc(me.def.name)}${me.owner !== u.owner ? `, ${this.sees(me, u) ? 'in sight' : 'no line of sight'}` : ''}`;
  }

  /** The unit whose card is open. */
  private peek: Peek | null = null;
  /** What opens next, or with no unit, that the card closes. An open card stays a while, so that the pointer can move onto it. */
  private wait: Waiting | null = null;
  /** The pointer's distance from the open card. */
  private near = Infinity;
  /** The pointer is on this unit, on the page or on its button, or on none. */
  private peekAt(id: string | null, at?: HTMLElement | Pt) {
    const from = at instanceof HTMLElement ? at : null, spot = at && !from ? at as Pt : { x: 0, y: 0 };
    const same = (k: Peek | null) => !!k && k.id === id && k.from === from;
    if (same(this.wait)) { Object.assign(this.wait!, { x: spot.x, y: spot.y }); return; }
    if (this.wait) clearTimeout(this.wait.timer);
    this.wait = null;
    if (id ? same(this.peek) : !this.peek) return;
    const next: Waiting = this.wait = { id, from, x: spot.x, y: spot.y, timer: 0, go: () => {
      if (this.abort.signal.aborted) return;
      if (this.peek && this.reading()) { next.timer = window.setTimeout(next.go, PEEK_AFTER); return; }
      this.closePeek();
      if (!next.id) return;
      this.peek = next;
      if (!this.hinting) this.tip(null);
      this.drawPeek();
    } };
    next.timer = window.setTimeout(next.go, this.peek ? PEEK_STAYS : PEEK_AFTER);
  }
  /** The pointer or the keyboard is in the card, or in a box that explains one of its words. */
  private reading() { const el = this.q('.peek'); return el.matches(':hover') || !!el.querySelector(':focus-visible') || explaining(el); }
  /** A card doesn't close or change while the pointer is on its way there. */
  private approach(x: number, y: number) {
    if (!this.peek) return;
    const r = this.q('.peek').getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (this.wait && d < this.near) { clearTimeout(this.wait.timer); this.wait.timer = window.setTimeout(this.wait.go, PEEK_STAYS); }
    this.near = d;
  }
  private closePeek() {
    if (this.wait) clearTimeout(this.wait.timer);
    this.peek = this.wait = null;
    this.near = Infinity;
    const el = this.q('.peek') as HTMLElement;
    el.hidden = true;
    this.peekHtml = el.innerHTML = '';
  }
  private peekHtml = '';
  /** Fills the open card, which may have changed since, and puts it beside what it belongs to. */
  private drawPeek() {
    const k = this.peek;
    if (!k) return;
    const u = this.unit(k.id), spell = k.id?.startsWith(SPELL) ? this.s.spells[this.unit(this.s.active?.unit ?? this.sel)?.owner ?? 0][+k.id.slice(SPELL.length)] : null;
    if (this.abort.signal.aborted || !(u || spell) || this.held || (k.from ? !k.from.isConnected : u?.status !== 'board')) return this.closePeek();
    const el = this.q('.peek') as HTMLElement;
    const html = spell ? spellCard(spell) : peekCard(u!, this.s.spells[u!.owner], this.farOf(u!));
    // Left alone if nothing changed, because the pointer may be on one of its words.
    if (html === this.peekHtml) return;
    this.peekHtml = html;
    render(el, html);
    el.hidden = false;
    // A unit with a lot to tell, such as a caster, gets two columns if the page isn't high enough for one.
    el.classList.remove('wide');
    el.classList.toggle('wide', el.scrollHeight > el.clientHeight);
    const dock = k.from?.closest('.dock')?.getBoundingClientRect(), room = dock ? innerWidth - dock.right - 16 : 0, beside = room >= CARD;
    el.style.maxHeight = dock && !beside ? `${dock.top - 16}px` : '';
    el.style.width = beside ? `min(24rem, ${room}px)` : '';
    if (beside) el.classList.remove('wide');
    if (dock && !beside) {
      // Above all the choices, so that the other buttons stay in view.
      el.classList.toggle('wide', el.scrollHeight > el.clientHeight);
      el.style.left = `${Math.max(8, Math.min(k.from!.getBoundingClientRect().left, innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${Math.max(8, dock.top - 8 - el.offsetHeight)}px`;
      return;
    }
    // Beside the whole panel, so that the other buttons in it stay in view.
    const r = (k.from?.closest('.dock, .panel') ?? k.from)?.getBoundingClientRect() ?? { left: k.x - 26, right: k.x + 26 }, top = k.from?.getBoundingClientRect().top ?? k.y - 40, w = el.offsetWidth, h = el.offsetHeight;
    const x = r.right + 8 + w <= innerWidth ? r.right + 8 : r.left - 12 - w;
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    // Never over the choices. A card that is too high for the space above them scrolls.
    const at = this.q('.dock').getBoundingClientRect(), left = parseFloat(el.style.left), over = !k.from && left < at.right && left + w > at.left && at.top >= CARD;
    if (over) el.style.maxHeight = `${at.top - 16}px`;
    el.style.top = `${Math.max(8, Math.min(top, over ? at.top - 8 - Math.min(h, at.top - 16) : innerHeight - h - 8))}px`;
  }

  /** What a part of a unit's label means is on show. */
  private hinting = false;
  private hint(part: HTMLElement | null, x = 0, y = 0) {
    this.hinting = !!part;
    this.tip(part && `<b>${esc(part.dataset.hint!)}</b> <span>${esc(part.dataset.more ?? '')}</span>`, x, y);
  }
  private excused = 0;
  /** Says above a gray button why it can't be used right now, like the buttons for stairs do. */
  private excuse(b: HTMLElement | null) {
    const el = this.q('.excuse') as HTMLElement, why = b?.dataset.why;
    clearTimeout(this.excused);
    el.hidden = !why;
    if (!b || !why) return;
    el.textContent = why;
    const r = b.getBoundingClientRect();
    el.style.left = `${Math.max(6, Math.min(r.left + (r.width - el.offsetWidth) / 2, innerWidth - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.max(6, r.top - el.offsetHeight - 5)}px`;
    this.excused = window.setTimeout(() => this.excuse(null), EXCUSE);
  }
  private tip(html: string | null, x = 0, y = 0) {
    const el = this.q('.tip') as HTMLElement;
    el.hidden = !html;
    if (!html) return;
    el.innerHTML = html;
    el.style.left = `${Math.min(x + 14, innerWidth - el.offsetWidth - 8)}px`;
    el.style.top = `${Math.min(y + 18, innerHeight - el.offsetHeight - 8)}px`;
  }

  private onBoard(p: Pt, hit: Unit | null) { this.noticing(() => this.choose(p, hit)); }
  /** Makes a soft sound if `f` selects a unit, or looks at one, that wasn't before. */
  private noticing(f: () => void) {
    const { sel, look } = this, seq = this.ses.state.seq;
    f();
    // What the game selects by itself is not the player's doing.
    if (this.ses.state.seq === seq && ((this.look && this.look !== look) || (this.sel && this.sel !== sel))) speaker.play('select');
  }
  private choose(p: Pt, hit: Unit | null) {
    if (hit && (hit.status !== 'board' || (this.mine && arranging(this.s)))) {
      if (this.mine && this.canPlace(hit)) { this.sel = hit.id; this.look = null; this.ghost = null; } else this.look = hit.id;
      return this.draw();
    }
    this.error = '';
    if (this.mine && this.tryBoard(p, hit)) { this.draw(); return; }
    if (hit) {
      if (this.mine && this.s.phase === 'play' && !this.s.active && !this.s.pending.length && hit.owner === actor(this.s) && fresh(this.s, hit)) {
        this.sel = hit.id; this.look = null; this.mode = null; this.ghost = null; this.dropSpell();
      } else this.look = hit.id;
    } else {
      this.look = null;
      const t = this.s.terrain.find(k => ptInside(p, k)), at = this.table?.screen(p);
      const info = t && infoOf(t);
      if (info && at) openAt(info.name, at.x, at.y);
    }
    this.draw();
  }

  /** Handles a click that means something in the current step. Returns false to fall back to inspecting. */
  private tryBoard(p: Pt, hit: Unit | null): boolean {
    const s = this.s, by = actor(s), g = this.move;
    if (counting(s)) return false;
    if (s.phase === 'objectives') {
      // Only a real double click places it, because clicking around to try spots out is common here.
      const t = performance.now(), c = this.lastClick, twice = !!c && t - c.t < DOUBLE && dist(c.p, p) < 1.5;
      this.lastClick = { p, t };
      if (twice && g) { this.send(g.action); return true; }
      if (canPlaceObjective(s, p)) this.ghost = this.objectiveAt(p); else this.error = NOT_THERE;
      return true;
    }
    // A second click on the same spot confirms, so a stray first click never commits.
    if (g && !('target' in g.action) && Math.min(dist(g.to, p), g.asked ? dist(g.asked, p) : Infinity) < 0.7) { this.send(g.action); return true; }
    const pend = s.pending[0];
    if (pend) {
      if (pend.t === 'strikeBack' || pend.t === 'dispel') return false;
      const u = this.unit(pend.unit)!;
      const max = nudgeMax(pend), push = pend.t === 'push';
      const from = u.models[0], d = dist(from, p);
      const to = d <= max ? p : { x: from.x + ((p.x - from.x) * max) / d, y: from.y + ((p.y - from.y) * max) / d };
      if (!canNudge(s, u, to, pend)) { this.error = `No room there. Units stay 1" apart${pend.t === 'blink' ? ' and off solid terrain' : ', off solid terrain, and pay to climb'}.`; return true; }
      const drop = push ? dropTo(s, u, to) : 0;
      this.ghost = { to, path: null, action: { t: 'move', to }, note: `${dist(from, to).toFixed(1)}"${drop ? `, falls ${drop}"` : ''}${pend.t === 'blink' && dist(from, to) > BLINK.move + 1e-6 ? ', then it must rush' : ''}` };
      return true;
    }
    const u = this.unit(this.sel);
    if (s.phase !== 'play') {
      if (hit) return false;
      if (!u || !this.canPlace(u)) return false;
      const at = this.settle(u, p);
      if (!at) { this.error = this.whyNotDeploy(); this.ghost = null; return true; }
      this.setAt(u, at, p);
      return true;
    }
    const mage = this.spell >= 0 ? this.caster() : null;
    // Before it acts, a click on a friend that it can't be cast on chooses that one instead.
    if (hit && mage && (s.active || hit.owner !== by || this.marksFor(mage).includes(hit.id))) { this.togglePick(hit.id); return true; }
    if (s.active) {
      if (hit && hit.owner !== by && this.weapon >= 0) {
        const a = this.unit(s.active.unit)!;
        if (canShoot(s, a, this.weapon, hit)) this.send({ t: 'shoot', weapon: this.weapon, target: hit.id });
        else { this.look = hit.id; this.error = `${a.def.weapons[this.weapon].name} cannot reach or see that unit.`; }
        return true;
      }
      return false;
    }
    if (!u || !this.mode) return false;
    if (this.mode === 'charge') {
      if (!hit || hit.owner === by) return false;
      this.aimCharge(u, hit);
      return true;
    }
    if (hit && hit.id !== u.id) return false;
    this.loose = false;
    if (!this.aimAt(u, p, this.mode)) { this.error = 'Out of reach, or too close to something.'; this.ghost = null; }
    // From there the spell may no longer reach them.
    if (mage) { const ok = this.marksFor(mage); this.picks = this.picks.filter(id => ok.includes(id)); }
    return true;
  }

  /** Plans to go no further than it has gone already to cast a spell. */
  private stopHere(u: Unit, mode: 'advance' | 'rush') {
    const to = { x: u.models[0].x, y: u.models[0].y }, shoots = this.guns(u).length > 0 && (mode === 'advance' || unitHas(u, 'Quick Shot'));
    this.ghost = { to, path: null, action: { t: 'activate', unit: u.id, action: mode, to, ...(u.inside === undefined ? {} : { into: u.inside, ...(u.floor ? { floor: u.floor } : {}) }) }, note: `Stop here${shoots ? ', then shoot' : ''}` };
  }
  /** Plans a move to `p`, or to the closest legal spot near it. */
  private aimMove(u: Unit, p: Pt, mode: 'advance' | 'rush'): boolean {
    const s = this.s, max = moveLeft(s, u, mode);
    let path = pathTo(s, u, p, max);
    if (!path) {
      // Forgive near misses: snap to the closest legal spot within an inch or so.
      // Never onto a roof that the player isn't pointing at, but anywhere on one that they are.
      const b = this.buildingAt(p);
      const near = this.reachOf(u, mode).filter(n => this.buildingAt(n) === b).map(n => ({ n, d: dist(n, p) })).sort((a, b) => a.d - b.d)[0];
      if (near && (b !== null || near.d <= 1.25)) {
        p = { x: near.n.x, y: near.n.y };
        path = pathTo(s, u, p, max);
      }
    }
    if (!path) return false;
    this.ghost = {
      to: p, path, action: { t: 'activate', unit: u.id, action: mode, to: p },
      note: `${mode === 'rush' ? 'Rush' : 'Advance'} ${path.len.toFixed(1)}"${path.difficult ? ', difficult ground' : ''}${path.dangerous || s.start?.mines || inMines(s, u) ? ', dangerous ground' : ''}${this.jumpNote(path, u)}`,
    };
    return true;
  }

  // ---- Storeys ----

  /** The building at a point, by its place in the terrain. */
  private buildingAt(p: Pt): number | null { const i = this.s.terrain.findIndex(t => enterable(t) && ptInside(p, t)); return i < 0 ? null : i; }
  private accessOf(u: Unit, b: number, mode: 'advance' | 'rush'): Access | null {
    const k = `${u.id}/${mode}/${b}`;
    if (!this.doorways.has(k)) this.doorways.set(k, unitHas(u, 'Immobile') || u.shaken ? null : access(this.s, u, b, moveLeft(this.s, u, mode)));
    return this.doorways.get(k)!;
  }
  /** `empty` is as if nobody else were there. */
  private spotsOf(u: Unit, b: number, f: number, empty = false): Pt[][] {
    const k = `${u.id}/${b}/${f}/${empty}`;
    if (!this.spots.has(k)) this.spots.set(k, berths(empty ? { ...this.s, units: [u] } : this.s, u, b, f));
    return this.spots.get(k)!;
  }
  /** Can the unit get to this storey with this action? The one after the last floor is the roof. */
  private canReach(u: Unit, b: number, f: number, mode: 'advance' | 'rush'): boolean {
    const k = `${u.id}/${mode}/${b}/${f}`;
    if (!this.reaches.has(k)) {
      const a = f < floorsOf(this.s.terrain[b]) ? this.accessOf(u, b, mode) : null;
      this.reaches.set(k, f >= floorsOf(this.s.terrain[b]) ? this.reachOf(u, mode).filter(n => this.buildingAt(n) === b).slice(0, 1) : a ? this.spotsOf(u, b, f).filter(at => settleIn(this.s, a, at, f)).map(at => at[0]) : []);
    }
    return this.reaches.get(k)!.length > 0;
  }
  /** The actions a move may still turn out to be. */
  private modes(): ('advance' | 'rush')[] {
    const u = this.unit(this.held?.unit ?? this.sel);
    return !this.mode || this.loose ? (['advance', 'rush'] as const).filter(m => !u || mayDo(this.s, u, m)) : this.mode === 'charge' ? [] : [this.mode];
  }
  /** The storey that a unit is on, or would be on, in or on a building. */
  private storeyOf(u: Unit, b: number): number | null {
    return u.inside === b ? u.floor ?? 0 : u.inside === undefined && ptInside(u.models[0], this.s.terrain[b]) ? floorsOf(this.s.terrain[b]) : null;
  }
  /**
   * Which storey of a building a unit goes to when it is moved there: the one the player chose, or else the one it is on already,
   * or else the lowest it can get to. So nobody is asked about places that are out of reach.
   */
  private storeyFor(u: Unit, b: number): number {
    const t = this.s.terrain[b], top = floorsOf(t), k = this.storey;
    if (k && k.unit === u.id && k.b === b && performance.now() < k.until) return k.f;
    if (!mayEnter(this.s, u, b)) return top;
    if (this.s.phase !== 'play') {
      const free = (f: number) => f < top ? this.baysOf(u, b, f).length > 0 : this.roofOf(u, b).length > 0, on = u.status === 'board' ? this.storeyOf(u, b) : null;
      if (on !== null && free(on)) return on;
      for (let f = 0; f < top; f++) if (free(f)) return f;
      return top;
    }
    const modes = this.modes(), can = (f: number) => modes.some(m => this.canReach(u, b, f, m)), here = this.storeyOf(u, b);
    if (here !== null && can(here)) return here;
    // From a roof or a floor next door it stays on the same level.
    const level = floorAtHeight(t, u.inside !== undefined ? heightOf(this.s.terrain[u.inside], u.floor ?? 0) : levelAt(u.models[0], this.s.terrain));
    if (level > 0 && level < top && openingsOf(t, this.s.terrain).some(o => o.floor === level) && can(level)) return level;
    for (let f = 0; f <= top; f++) if (can(f)) return f;
    return here ?? 0;
  }
  /** What the pointer touches at a point while a unit is being moved: a floor of a building, or null for whatever is on top there. */
  private storeyAt(p: Pt): number | null {
    const u = this.unit(this.held?.unit ?? this.sel), s = this.s;
    if (u && this.mine && !s.pending.length && ['deploy', 'scout'].includes(s.phase) && this.canPlace(u)) {
      const b = this.buildingAt(p), f = b === null ? 0 : this.storeyFor(u, b);
      return b !== null && f < floorsOf(s.terrain[b]) ? f : null;
    }
    if (!u || !this.mine || s.phase !== 'play' || s.active || s.pending.length || u.status !== 'board' || u.activated || !(this.mode || this.table?.dragging) || this.mode === 'charge' && !this.loose) return null;
    const b = this.buildingAt(p);
    if (b === null) return null;
    const f = this.storeyFor(u, b);
    return f < floorsOf(s.terrain[b]) ? f : null;
  }

  /** The time to remember a chosen storey starts when the unit leaves the building, and stops when it is back in time. */
  private recallStorey(b: number | null) {
    const k = this.storey, now = performance.now();
    if (k && k.b !== b && k.until === Infinity) k.until = now + REMEMBER;
    else if (k && k.b === b && now < k.until) k.until = Infinity;
  }

  // ---- Deploying in buildings ----

  private baysOf(u: Unit, b: number, f: number): Pt[][] {
    const k = `${u.id}/${b}/${f}/bay`;
    if (!this.spots.has(k)) this.spots.set(k, bays(this.s, u, b, f));
    return this.spots.get(k)!;
  }
  /** Where the unit could be deployed on top of a building. */
  private roofOf(u: Unit, b: number): Pt[][] {
    const k = `${u.id}/${b}/roof`;
    if (!this.spots.has(k)) {
      const t = this.s.terrain[b], out: Pt[][] = [];
      for (let x = t.x - t.hw; x <= t.x + t.hw; x += 0.25) for (let y = t.y - t.hh; y <= t.y + t.hh; y += 0.25) if (this.buildingAt({ x, y }) === b && canDeploy(this.s, u, { x, y })) out.push([{ x, y }]);
      this.spots.set(k, out);
    }
    return this.spots.get(k)!;
  }
  private nearest(all: Pt[][], p: Pt): Pt | null {
    const at = all.reduce<Pt | null>((n, a) => (!n || dist(a[0], p) < dist(n, p) ? a[0] : n), null);
    return at && { x: at.x, y: at.y };
  }
  /** Where a unit would be deployed when it is put down at a point. In a building it goes to the closest free spot on the floor. */
  private settle(u: Unit, p: Pt): Berth | null {
    const b = this.s.phase === 'ambush' ? null : this.buildingAt(p);
    this.recallStorey(b);
    const f = b === null ? 0 : this.storeyFor(u, b);
    if (b === null || f >= floorsOf(this.s.terrain[b])) return canDeploy(this.s, u, p) ? { to: p } : null;
    const to = this.nearest(this.baysOf(u, b, f), p);
    return to && { to, into: b, ...(f ? { floor: f } : {}) };
  }
  /** Deploys a unit at once while its army is arranged, because nothing is final yet. Otherwise it plans it, to be confirmed. */
  private setAt(u: Unit, at: Berth, asked?: Pt) {
    const action: Action = { t: 'deploy', unit: u.id, ...at };
    if (arranging(this.s)) { this.placed = u.id; return this.send(action); }
    this.ghost = { to: at.to, path: null, asked, action, note: at.into === undefined ? 'Deploy here' : `Deploy in the building, floor ${(at.floor ?? 0) + 1}` };
  }
  /** Puts a unit that is being deployed on another storey, as close to the same spot as it can. Tells what is in the way, or '' if it worked. */
  private restorey(u: Unit, b: number, f: number, test = false): string {
    const top = floorsOf(this.s.terrain[b]), from = this.ghost?.to ?? u.models[0], to = from && this.nearest(f < top ? this.baysOf(u, b, f) : this.roofOf(u, b), from);
    if (!to) return 'No room there';
    if (test) return '';
    this.storey = { unit: u.id, b, f, until: Infinity };
    this.setAt(u, { to, ...(f < top ? { into: b, ...(f ? { floor: f } : {}) } : {}) });
    return '';
  }
  /** The unit that can be put on another storey while units are deployed, and where it is or would be. */
  private lodger(): { u: Unit; b: number; f: number } | null {
    const s = this.s, g = this.ghost;
    if (!this.mine || this.held || (s.phase !== 'deploy' && s.phase !== 'scout')) return null;
    const u = this.unit(arranging(s) ? this.sel ?? this.placed : this.sel), at = g?.action.t === 'deploy' ? g.action : arranging(s) && u?.status === 'board' ? { to: u.models[0], into: u.inside, floor: u.floor } : null;
    if (!u || !at || !this.canPlace(u)) return null;
    const b = at.into ?? this.buildingAt(at.to);
    return b === null ? null : { u, b, f: at.into === undefined ? floorsOf(s.terrain[b]) : at.floor ?? 0 };
  }

  /** Plans a move to a point: on the storey of a building that the unit would go to, or else on the ground or whatever is there. */
  private aimAt(u: Unit, p: Pt, mode: 'advance' | 'rush'): boolean {
    const b = this.buildingAt(p);
    this.recallStorey(b);
    if (b === null) {
      // The shaded area is already worked out, so use it to rule places out quickly.
      return this.reachOf(u, mode).some(n => dist(n, p) < 1.3) && this.aimMove(u, p, mode);
    }
    const f = this.storeyFor(u, b);
    if (!this.canReach(u, b, f, mode)) return false;
    return f < floorsOf(this.s.terrain[b]) ? this.aimInto(u, b, f, mode, p) : this.aimMove(u, p, mode);
  }
  /** Plans a move to the free spot on a floor that is closest to `p`, no further away than `far`. */
  private aimInto(u: Unit, b: number, f: number, mode: 'advance' | 'rush', p: Pt, far = Infinity): boolean {
    const a = this.accessOf(u, b, mode);
    if (!a) return false;
    for (const { at } of this.spotsOf(u, b, f).map(at => ({ at, d: dist(at[0], p) })).filter(e => e.d <= far).sort((x, y) => x.d - y.d)) {
      const path = settleIn(this.s, a, at, f);
      if (!path) continue;
      const to = { x: at[0].x, y: at[0].y }, from = u.inside === b ? u.floor ?? 0 : null;
      this.ghost = {
        to, path, asked: p, action: { t: 'activate', unit: u.id, action: mode, to, into: b, ...(f ? { floor: f } : {}) },
        note: `${mode === 'rush' ? 'Rush' : 'Advance'} ${path.len.toFixed(1)}"${from === f ? '' : from === null ? ` into the building${f ? `, floor ${f + 1}` : ''}` : f > from ? ' up the stairs' : ' down the stairs'}${path.difficult ? ', difficult ground' : ''}${path.dangerous || inMines(this.s, u) ? ', dangerous ground' : ''}`,
      };
      return true;
    }
    return false;
  }
  /** Moves the planned spot to another storey right above or below, or up a ladder. Tells what is in the way, or '' if it worked. With `test` nothing changes. */
  private changeStorey(u: Unit, b: number, f: number, test = false): string {
    const { ghost, mode, loose, storey } = this, p = ghost?.to ?? u.models[0], roof = f >= floorsOf(this.s.terrain[b]), modes = this.modes();
    let why = 'Not enough movement', ok = false;
    // The same spot, or the closest one between the walls. Units there may push it aside a little.
    const same = roof ? p : this.spotsOf(u, b, f, true).reduce<Pt | null>((n, at) => (!n || dist(at[0], p) < dist(n, p) ? at[0] : n), null);
    this.storey = { unit: u.id, b, f, until: Infinity };
    for (const m of modes) {
      if (!roof) { if (!same || !this.spotsOf(u, b, f).some(at => dist(at[0], same) <= ASIDE)) { why = 'No room there'; break; } ok = this.aimInto(u, b, f, m, same, ASIDE); }
      else {
        // From beside the building it goes to the closest part of the roof.
        const near = this.reachOf(u, m).filter(n => this.buildingAt(n) === b).map(n => ({ n, d: dist(n, p) })).sort((x, y) => x.d - y.d)[0];
        ok = (this.buildingAt(p) === b && this.aimMove(u, p, m)) || (!!near && this.aimMove(u, { x: near.n.x, y: near.n.y }, m));
      }
      if (ok) { this.loose = loose || !mode; this.mode = m; break; }
    }
    if (test || !ok) Object.assign(this, { ghost, mode, loose, storey });
    return ok ? '' : why;
  }
  /** The buttons beside a unit that is being moved: up and down the stairs, and up the ladder. */
  private climbs(): Climb[] {
    const l = this.lodger();
    if (l) {
      const top = floorsOf(this.s.terrain[l.b]), out: Climb[] = [], add = (kind: Climb['kind'], f: number) => out.push({ kind, id: `${l.b}:${f}`, why: this.restorey(l.u, l.b, f, true) });
      if (!mayEnter(this.s, l.u, l.b)) return [];
      if (l.f < top) add('ladder', top);
      if (l.f + 1 < top) add('up', l.f + 1);
      if (l.f > 0) add('down', l.f - 1);
      return out;
    }
    const u = this.unit(this.held?.unit ?? this.sel), g = this.ghost, s = this.s;
    if (!u || !g || g.action.t !== 'activate' || g.action.action === 'hold' || g.action.action === 'charge') return [];
    const in1 = g.action.into, on = in1 ?? this.buildingAt(g.to), out: Climb[] = [];
    const add = (kind: Climb['kind'], b: number, f: number) => out.push({ kind, id: `${b}:${f}`, why: this.changeStorey(u, b, f, true) });
    if (on === null) {
      const r = baseRadius(u.def), near = s.terrain.map((t, i) => ({ i, d: enterable(t) ? segTerrain(g.to, g.to, t) - r : Infinity })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d <= BESIDE) add('ladder', near.i, floorsOf(s.terrain[near.i]));
      return out;
    }
    const top = floorsOf(s.terrain[on]), f = in1 === undefined ? top : g.action.floor ?? 0;
    if (f < top) add('ladder', on, top);
    if (f + 1 < top) add('up', on, f + 1);
    if (f > 0 && mayEnter(s, u, on)) add('down', on, f - 1);
    return out;
  }

  /** The buildings a unit can go into with this action. */
  private rooms(u: Unit, mode: 'advance' | 'rush'): number[] {
    const k = `${u.id}/${mode}/in`;
    if (!this.ways.has(k)) this.ways.set(k, this.s.terrain.flatMap((t, i) => {
      const a = enterable(t) && u.inside !== i ? this.accessOf(u, i, mode) : null;
      for (let f = 0; a && f < floorsOf(t); f++) if (this.spotsOf(u, i, f).some(at => settleIn(this.s, a, at, f))) return [i];
      return [];
    }));
    return this.ways.get(k)!;
  }
  /** Every building the unit could go into. */
  private allRooms(u: Unit): number[] {
    if (this.mode === 'charge') return [];
    const near = this.mode === 'rush' || !mayDo(this.s, u, 'advance') ? [] : this.rooms(u, 'advance');
    return this.mode === 'advance' ? near : [...new Set([...near, ...this.rooms(u, 'rush')])];
  }

  private aimCharge(u: Unit, t: Unit) {
    const path = chargePath(this.s, u, t, moveLeft(this.s, u, 'charge'));
    if (!path) { this.error = `${t.def.name} is out of charge reach.`; this.ghost = null; return; }
    this.look = t.id;
    this.ghost = {
      to: path.pts[path.pts.length - 1], path, action: { t: 'activate', unit: u.id, action: 'charge', target: t.id },
      note: `Charge ${t.def.name}, ${path.len.toFixed(1)}"${path.dangerous ? ', dangerous ground' : ''}${this.jumpNote(path, u)}`,
    };
  }

  private jumpNote(path: Path, u: Unit): string {
    if (!path.jumps.length) return '';
    const n = path.jumps.reduce((a, j) => a + (unitHas(u, 'Strider') ? Math.ceil(j.dice / 2) : j.dice), 0);
    return `. Needs a jump: ${n === 1 ? 'roll 2+' : `roll 2+ on all ${n} dice`}, or fall ${Math.max(...path.jumps.map(j => j.fall))}"`;
  }

  /** The unit that could cast a spell right now: the one that is chosen, or after moving the active one. */
  private caster(): Unit | null { const s = this.s, u = this.unit(s.active?.unit ?? this.sel); return u && unitHas(u, 'Caster') && mayCast(s, u) ? u : null; }
  /** The game as it will be when that unit casts: with the unit at the end of the way that is planned for it. */
  private casting(u: Unit): { s: GameState; u: Unit } {
    const g = this.ghost, t = this.trip, s = this.s;
    if (!g || !t || s.active || this.sel !== u.id) return { s, u };
    if (this.ahead?.g !== g || this.ahead.s !== s) {
      const then = t.path.lanes ? arrived(u, t.path) : standing(s, u, t.to);
      this.ahead = { g, s, then: { s: { ...s, units: s.units.map(k => (k === u ? then : k)) }, u: then } };
    }
    return this.ahead.then;
  }
  private ahead: { g: Ghost; s: GameState; then: { s: GameState; u: Unit } } | null = null;
  /** Everyone that the chosen spell can be cast on. */
  private marksFor(u: Unit): string[] { const at = this.casting(u), x = at.s.spells[u.owner][this.spell]; return x ? spellTargets(at.s, at.u, x).map(t => t.id) : []; }
  /** Thinks better of a spell. */
  private dropSpell() { this.spell = -1; this.picks = []; this.boost = 0; }
  /** The spell that somebody is thinking of: this player, or the other one as far as is known. */
  private brewing(): { unit: Unit; spell: Spell; id: string } | null {
    const s = this.s, r = this.watching(), u = this.mine ? this.caster() : r && this.unit(r.unit), i = this.mine ? this.spell : r?.spell ?? -1, x = u ? s.spells[u.owner][i] : undefined;
    return u && x && u.owner === actor(s) && mayCast(s, u) ? { unit: u, spell: x, id: `${s.seq} ${u.id} ${i}` } : null;
  }
  private brewed = '';
  private mused = -Infinity;
  /** Lets it be heard when somebody starts thinking of a spell, or of another one. */
  private muse() {
    const b = this.brewing(), id = b?.id ?? '', now = performance.now();
    if (id === this.brewed) return;
    this.brewed = id;
    if (!b || now - this.mused < MUSE) return;
    this.mused = now;
    speaker.play(museSound(b.spell));
  }

  private togglePick(id: string) {
    const s = this.s, a = this.caster();
    if (!a) return;
    const x = s.spells[a.owner][this.spell];
    if (this.picks.includes(id)) this.picks = this.picks.filter(k => k !== id);
    else if (!this.marksFor(a).includes(id)) this.error = `${x.name} cannot reach or affect that unit.`;
    else this.picks = [...this.picks, id].slice(-x.targets);
  }

  private whyNotDeploy() {
    return this.s.phase === 'deploy' ? `Deploy ${zoneText(this.s)}, 1" from other units and off solid terrain.`
      : this.s.phase === 'scout' ? 'Scouts deploy up to 9" beyond your zone and over 9" from enemies.'
        : 'Ambushers arrive over 9" from every enemy.';
  }

  private onButton(e: Event) { this.noticing(() => this.press(e)); }
  private press(e: Event) {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    this.excuse(b);
    if (!b || b.dataset.why) { if (b) speaker.play('select'); return; }
    const id = b.dataset.id ?? '', u = this.unit(this.sel);
    switch (b.dataset.act) {
      case 'quit': return this.askToLeave();
      case 'leave': return this.ses.quit();
      case 'stay-here': return (b.closest('dialog') as HTMLDialogElement).close();
      case 'begin': return this.begin();
      case 'markers': if (this.mine && counting(this.s)) this.send({ t: 'markers', n: id ? +id : null }); return;
      case 'rematch': return this.ses.rematch?.();
      case 'reply': this.unnote(b.closest('.note')); return this.reply();
      case 'heard': return this.unnote(b.closest('.note'));
      case 'mic': {
        const v = this.ses.voice, note = b.closest('.note');
        if (note) this.unnote(note);
        if (v && v.mic !== 'off') { if (!note) v.stop(); } else if (v && !this.ses.notice) void v.start();
        return;
      }
      case 'ignore': speaker.ignoring = !speaker.ignoring; break;
      case 'tab': this.tab = id as 'log' | 'units'; break;
      case 'measure': if (this.table) { this.table.measuring = !this.table.measuring; this.tape = null; } break;
      case 'above': return this.table?.home(true, true);
      case 'home': return this.table?.home();
      case 'practice': this.practice = !this.practice; keep('undo', this.practice ? 'on' : 'off'); break;
      case 'undo': if (this.canUndo) this.ses.undo!.go(); return;
      case 'settings': return openSettings(this.q('.game'), {
        game: true, guest: this.ses.mode === 'guest', changed: () => { this.tellLook(); this.drawTools(); },
        resized: () => { this.tray?.resize(); this.tellLook(); },
      });
      case 'sound': speaker.toggle(); break;
      case 'panel': this.open = !this.open; keep('panel', this.open ? 'open' : 'shut'); this.fit(); break;
      case 'look': {
        const t = this.unit(id);
        if (this.mine && t && this.canPlace(t)) { this.sel = id; this.look = null; this.ghost = null; }
        else if (this.mine && t && t.owner === actor(this.s) && this.s.phase === 'play' && !this.s.active && fresh(this.s, t)) {
          this.sel = id; this.look = null; this.mode = null; this.ghost = null; this.dropSpell();
        } else this.look = id;
        break;
      }
      default:
        if (!this.mine) return;
        // What came of the last spell lies where the unit may go next. Choosing that means it has been read.
        if (!this.playing && ['hold', 'mode', 'spell'].includes(b.dataset.act!)) this.hush();
        switch (b.dataset.act) {
          case 'hold':
            if (!u) break;
            this.dropSpell();
            this.mode = null; this.loose = false; this.error = ''; this.look = null;
            this.ghost = { to: u.models[0], path: null, action: { t: 'activate', unit: u.id, action: 'hold' }, note: `Hold here${this.guns(u).length ? ', then shoot' : ''}` };
            // A Shaken unit has nothing else to choose from.
            if (u.shaken) return this.send(this.ghost.action);
            break;
          case 'free': if (u) return this.send({ t: 'free', unit: u.id, rule: id as 'bound' | 'blink' }); break;
          case 'mode': {
            this.dropSpell();
            this.mode = id as typeof this.mode; this.loose = false; this.ghost = null; this.error = ''; this.look = null;
            // With only one enemy to charge there is nothing to choose. Cancel then goes back to all the options.
            const list = u && id === 'charge' ? foesOf(this.s, u).filter(t => this.chargeable(u, t)) : [];
            if (u && list.length === 1) { this.loose = true; this.aimCharge(u, list[0]); }
            // Having moved to cast, it may well have gone far enough.
            if (u && id !== 'charge' && this.s.start?.used) this.stopHere(u, id as 'advance' | 'rush');
            break;
          }
          case 'storey': { const [b, f] = id.split(':').map(Number), l = this.lodger(); if (l) { this.error = ''; if (!this.restorey(l.u, b, f)) speaker.play('select'); } else if (u && this.ghost && b in this.s.terrain) { this.error = ''; if (!this.changeStorey(u, b, f)) speaker.play('select'); } break; }
          case 'aim': { const t = this.unit(id); if (u && t) this.aimCharge(u, t); break; }
          case 'confirm': if (this.ghost) return this.send(this.ghost.action); break;
          case 'cancel': return this.cancel();
          case 'weapon': this.dropSpell(); this.weapon = +id; break;
          case 'spell': {
            const a = this.caster(), again = this.spell === +id;
            this.dropSpell();
            this.error = '';
            if (!a) break;
            this.look = null;
            if (again) break;
            this.spell = +id;
            const list = this.marksFor(a);
            if (list.length === 1) this.picks = list;
            break;
          }
          case 'pick': this.togglePick(id); break;
          case 'boost': this.boost = +id; break;
          case 'cast': { const a = this.caster(); const t = this.trip; if (a) return this.send({ t: 'cast', unit: a.id, spell: this.spell, targets: this.picks, boost: this.boost, ...(t && !this.s.active ? { move: { as: t.as, to: t.to, ...(t.into === undefined ? {} : { into: t.into, floor: t.floor ?? 0 }) } } : {}) }); break; }
          case 'dispel': return this.send({ t: 'dispel', n: +id });
          case 'mend': return this.send({ t: 'mend', unit: id });
          case 'fire': return this.send({ t: 'shoot', weapon: this.weapon, target: id });
          case 'end': return this.send({ t: 'end' });
          case 'pass': return this.send({ t: 'pass' });
          case 'reserve': if (u) return this.send({ t: 'reserve', unit: u.id }); break;
          case 'keep': return this.send({ t: this.unit(id)?.status === 'reserve' ? 'recall' : 'reserve', unit: id });
          case 'deployed': return this.send({ t: 'deployed' });
          case 'strike': return this.send({ t: 'strikeBack', yes: id === 'yes' });
          case 'stay': return this.send({ t: 'move', to: null });
        }
    }
    this.draw();
  }

  // ---- Drawing ----

  private draw() {
    this.drawTable();
    this.drawText();
  }
  /** Everything but the table. */
  private drawText() {
    this.drawBar();
    this.drawTools();
    render(this.q('.prompt'), this.promptHtml());
    // The dice and the choices share one place. As soon as there is something to choose, the dice make room.
    if (this.mine) this.tray?.rest();
    // Slimmer while an army is arranged, because the usual box covers part of the deployment zone.
    const game = this.q('.game'), slim = arranging(this.s);
    if (game.classList.contains('arranging') !== slim) { game.classList.toggle('arranging', slim); this.fit(); }
    const u = this.unit(this.look ?? this.sel);
    render(this.q('.detail'), u ? unitCard(u.def, u, this.s.spells[u.owner]) : this.legendHtml());
    render(this.q('.tabs'), (['log', 'units'] as const).map(t =>
      `<button data-act="tab" data-id="${t}" aria-pressed="${this.tab === t}">${t === 'log' ? 'Battle log' : 'Units'}</button>`).join('') + '<button class="quiet hide" data-act="panel" title="Hide the battle log and unit details (P)">Hide</button>');
    const feed = this.q('.feed');
    render(feed, this.tab === 'log' ? this.logHtml() : this.rosterHtml());
    if (this.tab === 'log') feed.scrollTop = 0;
    // Drawn once, so that nothing that is being typed gets lost.
    const say = this.q('.say') as HTMLFormElement, to = this.s.names[other(this.ses.me ?? 0)], off = !!this.ses.notice;
    say.hidden = this.tab !== 'log' || !this.ses.live;
    say.querySelector('input')!.placeholder = off ? 'Not connected' : `Message ${to}`;
    say.querySelector('input')!.setAttribute('aria-label', `Message ${to}`);
    say.querySelector('button')!.disabled = off;
    this.drawPeek();
  }

  private q(sel: string) { return this.root.querySelector(sel)!; }

  private drawBar() {
    const s = this.s, [a, b] = score(s), who = actor(s);
    const side = (p: Player, n: number) => `<div class="side p${p} ${who === p && s.phase !== 'over' ? 'now' : ''}">
      <b>${num(n)}</b><span>${esc(s.names[p])}${this.talks(p) ? `<i class="icon live" role="img" aria-label="Microphone on" title="Microphone on">${TALKING}</i>` : ''}<small>${esc(s.teams[p])}</small></span></div>`;
    render(this.q('.bar'), `${side(0, a)}<div class="round">${s.round ? `Round ${num(s.round)} of ${ROUNDS}` : 'Setting up'}</div>${side(1, b)}${this.edgeHtml()}
      <button class="quiet" data-act="quit">Leave</button>`);
  }

  /** The challenge bonus that a side has right now, and how many more units it activates in a row. */
  private edgeHtml(): string {
    const s = this.s, c = s.challenge;
    if (!c || s.phase !== 'play') return '';
    const e = edge(s, c.side), left = c.left && s.turn === c.side ? c.left + (s.active ? 0 : 1) : 0;
    const parts = [e.hit ? `+1 to hit${e.def ? ' and block' : ''}` : '', left ? `${num(left)} ${s.active ? 'more ' : ''}to activate` : ''].filter(Boolean);
    return parts.length ? `<div class="perk p${c.side ? 1 : 0}" title="Challenge bonus"><b>${esc(s.names[c.side])}</b> ${parts.join(', ')}</div>` : '';
  }

  private drawTools() {
    // Drawing it again would take the slider out of the player's hand.
    if (this.tuning) return;
    const b = (act: string, text: string, title: string, on?: boolean) =>
      `<button data-act="${act}" title="${title}" ${on === undefined ? '' : `aria-pressed="${on}"`}>${text}</button>`;
    render(this.q('.tools'), b('measure', 'Measure', 'Drag between two points or units (M)', !!this.table?.measuring)
      + b('above', 'From above', 'Look straight down (T)') + b('home', 'Reset view', 'Back to your seat (R)')
      + (this.ses.undo ? `<span class="pair">${b('practice', `Undo: ${this.practice ? 'On' : 'Off'}`, 'For learning and testing: lets you take your moves back')}${this.practice ? `<button data-act="undo" title="Take back your last move, and what the computer did after it (Ctrl+Z)" ${this.canUndo ? '' : 'disabled'}>Take back</button>` : ''}</span>` : '')
      + `<button data-act="sound" class="icon sound" title="${speaker.muted ? 'Turn the sound on' : 'Turn the sound off'}" aria-label="Mute sound" aria-pressed="${speaker.muted}">${speaker.muted ? HUSH : LOUD}</button>`
      + this.voiceHtml()
      + b('settings', 'Settings', 'Dice size, inches or centimeters, sound and more')
      + `<details class="keys"><summary>Controls</summary><dl><dt>Drag a unit</dt><dd>Move or deploy it</dd><dt>${MARK.ranged}</dt><dd>Could be shot from there</dd><dt>${MARK.melee}</dt><dd>Could be charged instead</dd><dt>${PENNANT_SIGN}</dt><dd>In range of an objective</dd><dt class="acted">${TICK}</dt><dd>Has acted this round</dd><dt>Drag the table</dt><dd>Turn</dd>
        <dt>Right-drag, WASD</dt><dd>Slide</dd><dt>Right-click while dragging</dt><dd>Put it back</dd><dt>Wheel, pinch</dt><dd>Zoom</dd><dt>Q and E</dt><dd>Turn</dd><dt>Space</dt><dd>Throw dice, or skip</dd></dl></details>`);
  }

  /** The buttons for voice chat. Only online. */
  private voiceHtml(): string {
    const v = this.ses.voice;
    if (!v) return '';
    const level = Math.round(speaker.level('voice') * 100), [text, title] = MICS[v.mic], to = esc(this.s.names[other(this.ses.me ?? 0)]);
    return `<span class="pair voice" data-plain><button data-act="mic" class="icon mic ${v.mic}" title="${esc(title)}" aria-pressed="${v.mic !== 'off'}" ${v.mic === 'off' && this.ses.notice ? 'disabled' : ''}>${v.mic === 'off' ? SILENT : TALKING}<span>${text}</span></button>${
      v.theirs ? `<button data-act="ignore" title="${speaker.ignoring ? 'Hear' : 'Stop hearing'} ${to}" aria-pressed="${speaker.ignoring}">Mute ${to}</button>` : ''}</span>${
      // Right here and not only in the settings, because it is wanted in the middle of a sentence.
      v.theirs ? `<label class="hear" data-plain title="How loud you hear ${to}">${LOUD}<input type="range" data-act="hear" aria-label="Volume of ${to}" min="0" max="100" step="5" value="${level}"><output>${level}%</output></label>` : ''}`;
  }

  /** Lays the page out for the side panel being open or shut. */
  private fit() {
    this.root.querySelector('.game')!.classList.toggle('wide', !this.open);
    const p = this.q('.panel') as HTMLElement;
    this.table?.cover(this.open && innerWidth > 960 ? p.offsetWidth : 0, arranging(this.s) && this.q('.prompt').innerHTML ? (this.q('.prompt') as HTMLElement).offsetHeight + 12 : Math.min(DOCK, innerHeight * 0.22));
  }

  private reachOf(u: Unit, mode: 'advance' | 'rush'): Pt[] {
    const k = `${u.id}/${mode}`;
    if (!this.reaches.has(k)) this.reaches.set(k, reach(this.s, u, moveLeft(this.s, u, mode)));
    return this.reaches.get(k)!;
  }

  private drawTable() {
    const at = this.staged, s = at?.state ?? this.s;
    this.table?.sync(s, at ? { ...this.marks(s), pose: at.pose } : this.marks(s));
    // The call-out is there from the words of a spell until everybody has read what came of it.
    speaker.setScene(sceneOf(s, this.fight, !!this.card?.views.some(v => v.feat.kind === 'spell')));
    this.muse();
    this.share();
  }

  /** The words above the units in a call-out, or above those in a spell that may still be resisted. */
  private signs(s: GameState): Map<string, Sign> | null {
    if (this.card) return new Map(this.card.views.flatMap(v => [...v.signs]));
    const p = s.pending[0];
    return p?.t === 'dispel' ? new Map([[p.unit, { text: 'Casting', tone: 'wait' }], ...p.targets.map((id): [string, Sign] => [id, { text: 'Target', tone: 'wait' }])]) : null;
  }

  /** Who has sparks around it: a unit whose player is thinking of a spell, or one that has cast it and waits for the answer. */
  private magic(s: GameState): Marks['magic'] {
    const p = s.pending[0], from = p?.t === 'dispel' ? s.units.find(u => u.id === p.unit) : null, b = from ? { unit: from, spell: s.spells[from.owner][(p as { spell: number }).spell] } : this.brewing();
    return b?.spell ? { unit: b.unit.id, tint: tintOf(b.spell) } : null;
  }

  /** Everything on the table that isn't part of the game state. */
  private marks(s: GameState): Marks {
    const by = actor(s), u = this.unit(this.sel), g = this.move, h = this.held, rings = new Map<string, Ring>();
    const act = s.active ? this.unit(s.active.unit) : null;
    const mage = this.mine && this.spell >= 0 ? this.caster() : null, canPick = mage ? this.marksFor(mage) : [];
    const charging = this.mine && u && this.mode === 'charge' && !g ? foesOf(s, u).filter(t => this.chargeable(u, t)).map(t => t.id) : [];
    // Outlines take the place of rings while two units fight.
    for (const k of this.fight ? [] : s.units) {
      if (k.id === this.look || this.picks.includes(k.id)) rings.set(k.id, 'look');
      else if (k.id === this.sel) rings.set(k.id, 'sel');
      else if (this.mine && (canPick.includes(k.id) || charging.includes(k.id) || (act && !mage && s.active!.stage === 'shoot' && this.weapon >= 0 && canShoot(s, act, this.weapon, k)))) rings.set(k.id, 'hit');
      else if (this.canDrag(k.id) || (this.mine && s.phase === 'play' && !s.active && !s.pending.length && k.owner === by && fresh(s, k))) rings.set(k.id, 'can');
    }
    const out: Marks = { rings, pose: null, reach: [], doors: [], circles: [], tape: this.tape, objective: null, carried: null, offer: this.mine && s.phase === 'objectives' && !counting(s), aim: null, zones: ['deploy', 'scout', 'objectives'].includes(s.phase), threats: new Map(), glow: null, fight: this.fight, fled: this.fled, signs: this.signs(s), magic: this.magic(s), astray: this.astray, climbs: [], climber: null };
    if (s.phase === 'objectives' && !counting(s)) out.glow = { key: `objectives ${JSON.stringify(s.objectives)}`, at: () => this.freeGround(s), pulse: this.mine };
    // While a spell is aimed, only its own targets count.
    if (this.mine && !mage && u && u.owner === by && u.status === 'board' && !u.activated && !u.shaken && !s.active && !s.pending.length && s.phase === 'play') {
      out.threats = this.threats(u, h, g);
      out.doors = this.allRooms(u).flatMap((i): Door[] => doorsOf(s.terrain[i], s.terrain));
      if (this.firing(u, h)) for (const r of new Set(this.guns(u).map(w => w.range)))
        out.circles.push({ at: g?.to ?? u.models[0], r: num(r + baseRadius(u.def)), color: '#ffcf5c' });
    }
    if (this.mine && u && !s.active && s.phase === 'play' && this.mode && this.mode !== 'charge') {
      const color = this.mode === 'rush' ? '#f0a860' : '#fff0b8', m = this.mode;
      // Roofs only while the unit would go there, and floors only where it is.
      out.reach.push({ at: this.reachOf(u, m).filter(n => { const b = this.buildingAt(n); return b === null || this.storeyFor(u, b) === floorsOf(s.terrain[b]); }), color });
      const b = g?.path ? g.path.into : u.inside, f = b === undefined ? 0 : g?.path ? g.path.floor ?? 0 : this.storeyFor(u, b);
      if (b !== undefined && f < floorsOf(s.terrain[b]) && this.canReach(u, b, f, m)) out.reach.push({ at: this.reaches.get(`${u.id}/${m}/${b}/${f}`)!, color, floor: f });
    }
    if (this.mine && act && !mage && s.active!.stage === 'shoot' && this.weapon >= 0)
      out.circles.push({ at: act.models[0], r: num(act.def.weapons[this.weapon].range + baseRadius(act.def)), color: '#ffcf5c' });
    if (act) {
      const foe = this.unit(s.active!.targets.at(-1) ?? s.active!.foe);
      if (foe?.models.length) out.aim = { unit: act.id, at: foe.models[0] };
    }
    const flag = h?.unit === OBJECTIVE ? h.to : g?.action.t === 'objective' ? g.to : null;
    if (flag) {
      out.objective = flag;
      out.carried = h ? 'here' : null;
      out.circles.push({ at: flag, r: 9, color: '#efe6cd' });
      if (h?.bad) out.tape = { pts: [g?.to ?? flag, flag], text: 'Not here', bad: true, taut: true };
    }
    const r = this.watching();
    if (r) this.showPlan(out, r);
    const id = (h?.unit === OBJECTIVE ? null : h?.unit) ?? (g && g.action.t !== 'objective' ? s.pending[0]?.unit ?? this.sel : null), mover = this.unit(id);
    if (mover) {
      const to = h?.to ?? g!.to, from = mover.models[0], put = h ?? (g?.action.t === 'deploy' ? g.action : null);
      out.pose = { unit: mover.id, to, route: g?.path?.pts ?? null, bad: !!h?.bad, held: !!h, lanes: g?.path?.lanes, into: g?.path?.into ?? put?.into, floor: g?.path?.floor ?? put?.floor };
      out.climbs = this.climbs();
      out.climber = mover.id;
      if (h?.bad) out.tape = { pts: [from ?? to, to], text: h.bad, bad: true, taut: true };
      else if (g && from) out.tape = { pts: g.path?.pts ?? [from, to], text: g.note };
      if (g && this.mode === 'charge' && this.look) { const t = this.unit(this.look); if (t?.models.length) out.aim = { unit: mover.id, at: t.models[0] }; }
    } else if (this.lodger()) { out.climbs = this.climbs(); out.climber = this.lodger()!.u.id; }
    return out;
  }
  /** Everywhere an objective could go. */
  private freeGround(s: GameState): Pt[] {
    const out: Pt[] = [];
    for (let x = 0.25; x < BOARD; x += 0.5) for (let y = 0.25; y < BOARD; y += 0.5) if (canPlaceObjective(s, { x, y })) out.push({ x, y });
    return out;
  }
  /**
   * Who the unit could charge, and who it could shoot from where it stands or is being moved to. This is only ever shown
   * above the enemies themselves: as on a real table, a target you aren't looking at is yours to miss.
   */
  private threats(u: Unit, h: Held | null, g: Ghost | null): Marks['threats'] {
    const out: Marks['threats'] = new Map(), fights = u.def.weapons.some(isMelee) || val(u.def, 'Impact') > 0;
    const as = this.firing(u, h), shots = as ? targetsFrom(this.s, u, g?.to ?? u.models[0], as, g ? g.path?.into : u.inside, g ? g.path?.floor : u.floor) : [];
    for (const t of foesOf(this.s, u)) {
      const melee = fights && !unitHas(u, 'Immobile') && this.chargeable(u, t), ranged = shots.includes(t.id);
      if (melee || ranged) out.set(t.id, { melee, ranged });
    }
    return out;
  }
  /** The action the unit would shoot with as things are planned, or null if it couldn't. Without a plan it would hold. */
  private firing(u: Unit, h: Held | null): 'hold' | 'advance' | 'rush' | null {
    if (h?.bad || this.mode === 'charge' || (this.mode === 'rush' && !unitHas(u, 'Quick Shot'))) return null;
    return this.mode ?? 'hold';
  }
  private guns(u: Unit) { return u.def.weapons.filter((w, i) => isRanged(w) && !u.spent.includes(i)); }
  private chargeable(u: Unit, t: Unit) {
    const k = `${u.id}>${t.id}`;
    if (!this.reaches.has(k)) this.reaches.set(k, chargePath(this.s, u, t, moveLeft(this.s, u, 'charge')) ? [t.models[0]] : []);
    return this.reaches.get(k)!.length > 0;
  }

  private promptHtml(): string {
    const s = this.s;
    const err = this.error ? `<p class="error" role="alert">${esc(this.error)}</p>` : '';
    if (s.phase === 'over') {
      const [a, b] = score(s);
      const w = s.winner;
      return `<h2>${w === 'draw' || w === null ? 'A draw' : `${esc(s.names[w])} wins`}</h2>
        <p>${this.ses.notice ? esc(this.ses.notice) : `${s.units.some(u => u.owner === 0 && u.status !== 'dead') && s.units.some(u => u.owner === 1 && u.status !== 'dead') ? '' : 'The enemy team was wiped out. '}Objectives held: ${a} to ${b}.`}</p>
        ${this.finale ? '' : `<div class="acts">${this.endActs(false)}</div>`}`;
    }
    if (this.ses.ended) return `<h2>Game ended</h2><p>${esc(this.ses.notice)}</p><div class="acts"><button class="main" data-act="quit">Back to menu</button></div>`;
    if (this.rolling === 'walk' || this.queue.length) return ''; // What happens on the table speaks for itself.
    if (this.rolling && this.thrower) return `<h2>${esc(this.thrower)} ${this.thrower === 'You' ? 'roll' : 'rolls'}</h2><p>Watch their dice, or click Skip to see the result right away.</p>`;
    if (this.rolling) return `<h2>Rolling dice</h2><p>${this.dice === 'throw' ? 'Pick your dice up in the tray, swing them and let go. You can also carry them out and throw them across the battlefield. ' : ''}Click the tray to skip ahead.</p>`;
    if (this.ses.notice) return `<h2>Please wait</h2><p>${esc(this.ses.notice)}</p>`;
    const by = actor(s), name = esc(s.names[by]);
    if (!this.mine) return `<h2>${name} is ${this.ses.mode === 'ai' ? 'thinking<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>' : 'deciding'}</h2><p>Click any unit to see its card.</p>`;
    const you = this.ses.me === null ? `${name}: ` : '';
    const g = this.ghost;
    const confirm = g ? `<p class="note">${esc(g.note)}</p><div class="acts"><button class="main" data-act="confirm">Confirm</button><button data-act="cancel">Cancel</button></div>` : '';
    const head = (t: string, p: string) => `<h2 class="p${by}">${you}${you ? t : t.startsWith('<') ? t : t[0].toUpperCase() + t.slice(1)}</h2>${p ? `<p>${p}</p>` : ''}`;

    const pend = s.pending[0];
    if (pend) {
      const u = this.unit(pend.unit)!;
      if (pend.t === 'strikeBack') return head('strike back?', `${esc(u.def.name)} was charged. Striking back leaves it Fatigued, hitting only on 6s in melee for the rest of the round.`)
        + `<div class="acts"><button class="main" data-act="strike" data-id="yes">Strike back</button><button data-act="strike" data-id="no" data-plain>Hold off</button></div>`;
      if (pend.t === 'dispel') {
        const x = s.spells[u.owner][pend.spell], all = spare(s, u, by), max = Math.min(6, all);
        const need = (n: number) => castNeed(u, pend.boost - n);
        // Once only a 6 will do, more tokens change nothing.
        let most = 0;
        while (most < max && need(most) < 6) most++;
        return head('resist the spell?', `${esc(u.def.name)} casts ${esc(x.name)} on ${pend.targets.map(id => esc(this.unit(id)?.def.name)).join(' and ')}. ${spellText(x)}. It takes a casting roll of ${need(0)}+${most ? ', and each token you spend makes that harder' : ', and tokens can\'t make that any harder'}.${most ? ` ${purse(s, u, by)}` : ''}`)
          + `<div class="pick">${Array.from({ length: most + 1 }, (_, n) => `<button data-act="dispel" data-id="${n}">${n ? `Spend ${n} token${n > 1 ? 's' : ''}` : 'Let it through'} <small>${n ? need(n) === need(n - 1) ? `still ${need(n)}+` : `they need ${need(n)}+` : `works on ${need(n)}+`}${n ? ` · ${all - n} left` : ''}</small></button>`).join('')}</div>`;
      }
      return head({ push: 'push the enemy', skirmish: 'hit and run', consolidate: 'consolidate', bound: 'move first', blink: 'teleport' }[pend.t], pend.t === 'push'
        ? `Drag it, or click where to push ${esc(u.def.name)}, up to 2" away.` : `Drag ${esc(u.def.name)}, or click where it should ${pend.t === 'blink' ? `appear, up to ${BLINK.rush}" away. Over ${BLINK.move}" away it can only rush afterwards` : `move, up to ${num(nudgeMax(pend))}"`}.`)
        + err + confirm + (g ? '' : '<div class="acts"><button data-act="stay">Leave it there</button></div>');
    }
    const u = this.unit(this.sel);
    if (counting(s)) return head('how many objectives?', 'Roll D3+2, or pick the number yourself.') + err
      + `<div class="acts"><button class="main" data-act="markers">Roll for it</button></div>
        <div class="pick count">${Array.from({ length: MARKERS.most - MARKERS.least + 1 }, (_, i) => `<button data-act="markers" data-id="${MARKERS.least + i}" aria-label="Play with ${MARKERS.least + i} objectives">${MARKERS.least + i}</button>`).join('')}</div>`;
    if (s.phase === 'objectives') return head('place an objective', `${g ? 'Drag it to adjust' : 'Drag a flag from beside the board, or click the glowing area to try a spot'}. ${s.objectives.length} of ${num(s.objectivesTotal)} placed.`) + err
      + (g ? `<div class="acts"><button class="main" data-act="confirm">Place it here</button><button data-act="cancel">Cancel</button></div>` : '')
      + '<p class="aside">(double-click the board to place it right away)</p>';
    if (arranging(s)) return this.arrangeHtml(head, err);
    if (s.phase !== 'play') {
      const list = placeable(s, by);
      const t = { deploy: 'deploy a unit', scout: 'deploy a Scout', ambush: 'bring in an Ambush unit', over: '' }[s.phase as 'deploy'];
      return head(t, `Drag a unit onto the board, or pick one and click where it goes. ${this.whyNotDeploy()}`) + err
        + `<div class="pick">${list.map(k => `<button data-act="look" data-id="${esc(k.id)}" aria-pressed="${k.id === this.sel}">${unitLabel(k)}</button>`).join('')}</div>`
        + (confirm || `<div class="acts">${s.phase === 'deploy' && u && this.mayWait(u) ? '<button data-act="reserve">Hold in reserve</button>' : ''}
          ${s.phase === 'deploy' ? '' : '<button data-act="pass">Not now</button>'}</div>`);
    }
    if (s.active?.stage === 'cast') return this.castHtml(head, err);
    if (s.active) return this.shootHtml(head, err);
    if (!u) return head('choose a unit', 'Drag one of your ringed units to move it, or click it for all its options.') + err;
    if (u.shaken) return head('recover', `${esc(u.def.name)} is Shaken. It must spend this activation idle.`)
      + '<div class="acts"><button class="main" data-act="hold">Recover</button><button data-act="cancel">Pick another</button></div>';

    // A charge is made at one enemy. Once that is picked, all that is left is to confirm it.
    if (g && this.mode === 'charge') return head(unitLabel(u), '') + this.earlyHtml(u, 'Cancel the charge first', true) + err + confirm;

    const stuck = unitHas(u, 'Immobile'), used = s.start?.used ?? 0, no = (a: ActionKind) => (stuck && a !== 'hold' ? 'It can\'t move' : whyNot(s, u, a));
    const fights = u.def.weapons.some(isMelee) || val(u.def, 'Impact') > 0;
    const shoots = this.guns(u).length > 0;
    const mode = (m: 'advance' | 'rush' | 'charge', sub: string, why = no(m)) =>
      `<button data-act="mode" data-id="${m}" aria-pressed="${this.mode === m}" ${grayed(why)}>${m[0].toUpperCase() + m.slice(1)} <small>${sub}</small></button>`;
    const menu = `<div class="modes"><button data-act="hold" aria-pressed="${this.holding}" ${grayed(no('hold'))}>Hold <small>${shoots ? 'stay and shoot' : 'stay put'}</small></button>
      ${mode('advance', `${inches(moveLeft(s, u, 'advance'))}${used ? ' left' : ''}${shoots ? ', then shoot' : ''}`)}
      ${mode('rush', `${inches(moveLeft(s, u, 'rush'))}${used ? ' left' : ''}, no shooting`)}
      ${mode('charge', `${inches(moveLeft(s, u, 'charge'))}${used ? ' left' : ''}, then fight`, fights ? no('charge') : 'It has no melee attacks')}</div>`
      + (g || this.mode ? '' : this.freeHtml(u));
    let hint = `${stuck ? 'Choose an action.' : 'Drag it to move or charge, or choose an action.'}${shoots ? ' Dashed rings show how far its weapons reach.' : ''}`;
    let targets = '';
    if (this.mode === 'charge') {
      const list = foesOf(s, u).filter(t => chargePath(s, u, t, moveLeft(s, u, 'charge')));
      hint = list.length ? 'Choose who to charge.' : 'Nobody is within charge reach.';
      targets = `<div class="pick">${list.map(t => {
        return `<button data-act="aim" data-id="${esc(t.id)}">${unitLabel(t)}</button>`;
      }).join('')}</div>`;
    } else if (this.mode) hint = used ? 'Confirm to stop here, or click a shaded spot to go on.' : 'Click a shaded spot, or drag the unit there.';
    // While it may still be on the move, its spells can be cast from wherever that leads. Any other choice has to be taken back first.
    const acting = !!g || !!this.mode, early = this.earlyHtml(u, this.holding ? 'Cancel Hold first' : this.mode === 'charge' ? 'Cancel the charge first' : '', acting), trip = this.trip, back = early && acting && !g ? '<div class="acts"><button data-act="cancel">Cancel</button></div>' : '', left = `${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'} left`;
    // A spell that has been chosen is all there is to decide on. Cancel leads back.
    if (early && this.spell >= 0) return head(`cast with ${unitLabel(u)}`, `It has ${left}. ${trip ? `Casting moves it ${trip.path.len.toFixed(1)}" first, and then it can go on with what is left.` : 'It can still act afterwards.'}`) + early;
    if (early && trip) hint = 'Cast a spell from there and go on afterwards, or confirm to end its move there.';
    return head(unitLabel(u), early && !acting ? `Cast a spell, drag it or choose an action. It has ${left}.` : hint) + early + menu + err + targets + confirm + back;
  }

  /** What the unit can do before it acts. */
  private freeHtml(u: Unit): string {
    const list = freeMoves(this.s, u), roll = [unitHas(u, 'Bounding') ? 'D3+1"' : '', unitHas(u, 'Nimble') ? 'D3"' : ''].filter(Boolean).join(' and ');
    return list.length ? `<div class="pick">${list.map(r => `<button data-act="free" data-id="${r}">${r === 'blink' ? `Teleport first <small>up to ${BLINK.rush}"` : `Move first <small>${roll}`}</small></button>`).join('')}</div>` : '';
  }

  /** Could this unit be held back: because of its rules, or because there is no room for it? Looking for room is slow, so the answer is kept until something changes. */
  private mayWait(u: Unit): boolean {
    if (u.late || ambusher(u) || unitHas(u, 'Scout')) return true;
    if (u.status !== 'waiting') return false;
    if (this.room.seq !== this.s.seq) this.room = { seq: this.s.seq, full: new Map() };
    let full = this.room.full.get(u.id);
    if (full === undefined) this.room.full.set(u.id, full = !hasRoom(this.s, u));
    return full;
  }
  private room = { seq: -1, full: new Map<string, boolean>() };

  private arrangeHtml(head: (t: string, p: string) => string, err: string): string {
    const s = this.s, mine = s.units.filter(u => u.owner === actor(s)), wrong = mine.filter(u => this.astray.has(u.id)).length, left = mine.filter(u => u.status === 'waiting').length - wrong;
    const todo = [left ? `${left} unit${left > 1 ? 's' : ''} left to place` : '', wrong ? `${wrong} unit${wrong > 1 ? 's in improper places' : ' in improper place'}` : ''].filter(Boolean).join(', ');
    const later = mine.filter(u => this.mayWait(u));
    return head('deploy all your units', `Drag them ${zoneText(s)} and rearrange them freely. ${esc(s.names[other(actor(s))])} deploys after you confirm.`) + err
      + (later.length ? `<div class="pick">${later.map(u => `<button data-act="keep" data-id="${esc(u.id)}" aria-pressed="${u.status === 'reserve'}">${unitLabel(u)} Hold in reserve
        <small>${unitHas(u, 'Scout') ? 'Scout, deploys last' : ambusher(u) ? 'arrives from round 2' : 'no room, deploys last'}</small></button>`).join('')}</div>` : '')
      + `<p class="note">${todo || 'Everyone is in place'}</p>
      <div class="acts"><button class="main" data-act="deployed" ${todo ? 'disabled' : ''}>Confirm</button></div>`;
  }

  /** The spells to choose from, and for the chosen one what it does, whom it is for and how many tokens go into it. With `off` they are only there to be seen, and that is why. */
  private spellsHtml(unit: Unit, off = ''): string {
    const { s, u } = this.casting(unit), list = s.spells[u.owner], x = off ? undefined : list[this.spell];
    const why = (k: Spell, i: number) => tried(s, u).includes(i) ? 'Already tried this time' : k.cost > u.tokens ? 'Not enough spell tokens' : off || (canCast(s, u, i) ? '' : 'No target in range and in sight');
    // Before the unit acts or shoots there is more to choose from, so then the list makes room for the chosen one.
    const alone = !!x && s.active?.stage !== 'cast', spells = alone ? '' : list.map((k, i) => `<button data-act="spell" data-plain data-id="${i}" aria-pressed="${!off && i === this.spell}" ${grayed(why(k, i))}>${esc(k.name)}
      <small>${tried(s, u).includes(i) ? 'already tried' : k.cost > u.tokens ? `needs ${num(k.cost)} tokens` : canCast(s, u, i) ? `${num(k.cost)} token${k.cost > 1 ? 's' : ''}` : 'no target'}</small></button>`).join('');
    let aim = '';
    if (x) {
      const more = spare(s, u, u.owner) - x.cost, extra = Math.min(3, more);
      aim = `<p class="note">${alone ? `<span data-plain>${esc(x.name)}</span>, ${num(x.cost)} token${x.cost > 1 ? 's' : ''}. ` : ''}${spellText(x)}</p><div class="pick">${spellTargets(s, u, x).map(t =>
        `<button data-act="pick" data-id="${esc(t.id)}" aria-pressed="${this.picks.includes(t.id)}">${unitLabel(t)}</button>`).join('')}</div>
        ${extra > 0 ? `<p>Extra tokens make the casting roll easier. ${purse(s, u, u.owner, x.cost)}</p><div class="pick extra">${Array.from({ length: extra + 1 }, (_, n) =>
        `<button data-act="boost" data-id="${n}" aria-pressed="${n === this.boost}">${n ? `${n} extra` : 'None'} <small>needs ${castNeed(u, n)}+${n ? ` · ${more - n} left` : ''}</small></button>`).join('')}</div>` : ''}
        <div class="acts"><button class="main" data-act="cast" ${this.picks.length ? '' : 'disabled'}>Cast, needs ${castNeed(u, this.boost)}+</button><button data-act="cancel">Cancel</button></div>`;
    }
    return `<div class="pick">${spells}</div>${this.error ? `<p class="error" role="alert">${esc(this.error)}</p>` : ''}${aim}`;
  }
  /** The spells of a unit that has more to choose from than those. It gets less room with `tight`, while the table matters more. */
  private earlyHtml(u: Unit, off = '', tight = false): string {
    const s = this.s;
    if (!unitHas(u, 'Caster') || !mayCast(s, u) || !s.spells[u.owner].length) return '';
    return `<section class="early${tight && this.spell < 0 ? ' tight' : ''}">${this.spellsHtml(u, off)}</section>`;
  }

  private castHtml(head: (t: string, p: string) => string, err: string): string {
    const s = this.s, u = this.unit(s.active!.unit)!, mend = mendable(s, u);
    const next = s.active!.foe ? 'Go on to melee' : hasShot(s, u) ? 'Go on to shooting' : 'End activation';
    const caster = unitHas(u, 'Caster');
    return head(caster ? `cast with ${unitLabel(u)}` : 'heal a friend', caster ? `It has ${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'} left. Unspent tokens carry over, up to 6.` : 'Restores up to 3 wounds.')
      + (caster ? this.spellsHtml(u) : err)
      + (mend.length ? `<div class="pick">${mend.map(t => `<button data-act="mend" data-id="${esc(t.id)}">Heal ${unitLabel(t)}</button>`).join('')}</div>` : '')
      + `<div class="acts"><button data-act="end">${next}</button></div>`;
  }

  private shootHtml(head: (t: string, p: string) => string, err: string): string {
    const s = this.s, a = s.active!, u = this.unit(a.unit)!, hold = a.action === 'hold';
    // Until the first shot it can still cast.
    const spells = this.earlyHtml(u);
    if (spells && this.spell >= 0) return head(`cast with ${unitLabel(u)}`, `It has ${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'} left, and can still shoot afterwards.`) + spells;
    const foes = foesOf(s, u);
    const guns = u.def.weapons.map((w, i) => ({ w, i })).filter(e => isRanged(e.w));
    const w = u.def.weapons[this.weapon];
    const targets = w ? foes.filter(t => canShoot(s, u, this.weapon, t)).map(t => {
      return `<button data-act="fire" data-id="${esc(t.id)}">${unitLabel(t)}${inCover(s, u, t, w, hold) ? ' <small>in cover</small>' : ''}</button>`;
    }).join('') : '';
    return head(`shoot with ${unitLabel(u)}`, `Pick a weapon, then a target. Up to two targets.${spells && s.spells[u.owner].some((_, i) => canCast(s, u, i)) ? ' Spells only before the first shot.' : ''}`)
      + spells + `<div class="pick guns">${guns.map(({ w: x, i }) => {
        const ok = foes.some(t => canShoot(s, u, i, t));
        return `<button data-act="weapon" data-id="${i}" aria-pressed="${i === this.weapon}" ${ok ? '' : 'disabled'}>${esc(x.name)}
          <small>${a.fired.includes(i) ? 'fired' : ok ? `${num(x.range)}"${has(x, 'Limited') ? ', once per game' : ''}` : 'no target'}</small></button>`;
      }).join('')}</div>${err}<div class="pick targets">${targets}</div>
      <div class="acts"><button data-act="end">End activation</button></div>`;
  }

  private legendHtml(): string {
    const kinds = [...new Set(this.s.terrain.map(infoOf))].filter(k => !!k);
    return `<ul class="legend">${kinds.map(k => `<li><b>${k.name}</b> ${k.text}</li>`).join('')}</ul>`;
  }

  private logHtml(): string {
    const line = (l: LogEntry) => {
      const p = l.p === 0 || l.p === 1 ? `p${l.p}` : '';
      if (l.k === 'head') return `<li class="round-head">${esc(l.text)}</li>`;
      const dice = (l.dice ?? []).slice(0, 40).map(d =>
        `<i class="${l.need !== undefined ? (d >= l.need ? 'ok' : 'no') : ''}">${num(d)}</i>`).join('');
      return `<li class="${p} ${l.k === 'bad' ? 'bad' : ''}">${esc(l.text)}${dice ? `<span class="dice">${dice}</span>` : ''}</li>`;
    };
    const said = (m: GameView['talk'][number]) => `<li class="said p${m.p}" data-plain><b>${esc(this.s.names[m.p])}</b> ${esc(m.text)}</li>`;
    // Messages stand between the lines that were there when they came and those that followed.
    const { log } = this.s, start = this.lines - log.length, out: string[] = [];
    let k = 0;
    const until = (n: number) => { for (; k < this.talk.length && this.talk[k].at <= n; k++) out.push(said(this.talk[k])); };
    log.forEach((l, i) => { until(start + i); out.push(line(l)); });
    until(Infinity);
    return `<ol class="log">${out.reverse().join('')}</ol>`;
  }

  private rosterHtml(): string {
    const list = (p: Player) => `<h3 class="p${p}">${esc(this.s.teams[p])}</h3><div class="roster">${this.s.units.filter(u => u.owner === p).map(u => {
      const st = u.status === 'dead' ? 'destroyed' : u.status === 'reserve' ? 'reserve' : u.status === 'waiting' ? 'not deployed'
        : [u.shaken ? 'shaken' : '', u.activated ? 'activated' : 'ready'].filter(Boolean).join(', '), done = u.status === 'board' && u.activated;
      return `<button data-act="look" data-plain data-id="${esc(u.id)}" class="${u.status === 'dead' ? 'dead' : ''}">${unitLabel(u)} <small>${st}</small>${done ? TICK : ''}</button>`;
    }).join('')}</div>`;
    const first = this.ses.me ?? 0;
    return list(first) + list(other(first));
  }
}
