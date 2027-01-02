import type { MediaConnection, Peer } from 'peerjs';

/**
 * Voice chat. Each player's microphone is a call of its own that only carries sound one way, so one can talk while the
 * other only listens. Like everything else it goes directly between the two browsers, and the game never depends on it.
 */

/** `waiting` means that the microphone is on, but that nobody can hear it yet. */
export type Mic = 'off' | 'asking' | 'waiting' | 'on';

/** The other player, once connected. `tell` lets them know whether this microphone is on. */
export interface Partner { peer: Peer; id: string; tell(on: boolean): void }

/** How often a call is looked after, how long one may take to get through, and how long a microphone stays on with nobody there, in milliseconds. */
const TEND = 3000, PATIENCE = 15_000, ALONE = 120_000;

const explain = (e: unknown): string => ({
  NotAllowedError: 'The browser did not allow the microphone. You can change that in its settings for this page.',
  NotFoundError: 'No microphone was found.',
  NotReadableError: 'The microphone could not be used. Another program may have it.',
}[(e as Error | null)?.name ?? ''] ?? 'This browser could not turn on a microphone.');

export class Voice {
  /** Something that is shown has changed. */
  changed: () => void = () => {};
  /** The sound of the other player's microphone, or null once it is gone. */
  heard: (s: MediaStream | null) => void = () => {};
  /** Why the microphone is off although the player wants it on. */
  failed: (why: string) => void = () => {};
  /** The other player says that their microphone is on. */
  theirs = false;

  private wanted = false;
  private stream: MediaStream | null = null;
  private partner: Partner | null = null;
  private out: MediaConnection | null = null;
  private into: MediaConnection | null = null;
  /** The call to the other player has got through. */
  private live = false;
  /** When `out` was last made or lost, and when the other player was last there. */
  private since = 0;
  private met = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Counts how often the microphone was turned on or off, because the browser may take its time to answer. */
  private turn = 0;

  /** `knows` says whether a caller is the other player. Anyone who knows the code could call. */
  constructor(private knows: (id: string) => boolean) {}

  get mic(): Mic { return !this.wanted ? 'off' : !this.stream ? 'asking' : this.live ? 'on' : 'waiting'; }

  /** Turns the microphone on. The browser asks the player first. */
  async start() {
    if (this.wanted) return;
    this.wanted = true;
    const turn = ++this.turn;
    this.changed();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      if (turn === this.turn) { this.stop(); this.failed(explain(e)); }
      return;
    }
    // The player has thought better of it, or left.
    if (turn !== this.turn) { release(stream); return; }
    this.stream = stream;
    // Phones take it away when they are locked, for one. It is never turned back on without the player.
    for (const t of stream.getTracks()) t.addEventListener('ended', () => {
      if (this.stream === stream) { this.stop(); this.failed('Your microphone was turned off. Turn it on again to go on talking.'); }
    });
    this.met = Date.now();
    this.timer = setInterval(() => this.tend(), TEND);
    this.partner?.tell(true);
    this.dial();
    this.changed();
  }

  /** Really turns the microphone off, so that the browser no longer shows it in use. */
  stop() {
    this.turn++;
    clearInterval(this.timer);
    const was = this.stream;
    this.wanted = false;
    this.stream = null;
    this.hang();
    if (was) { release(was); this.partner?.tell(false); }
    this.changed();
  }

  /** The other player is connected, for the first time or again. */
  meet(p: Partner) {
    this.partner = p;
    if (this.stream) { p.tell(true); this.dial(); }
    this.changed();
  }
  /** The connection is gone. The microphone stays on for when it comes back. */
  part() {
    this.met = Date.now();
    this.partner = null;
    this.theirs = false;
    this.hang();
    this.quiet();
    this.changed();
  }
  /** The game is over for good. */
  end() { this.stop(); this.part(); }

  /** The other player has turned their microphone on or off. */
  told(on: unknown) { this.theirs = on === true; if (!this.theirs) this.quiet(); this.changed(); }

  /** Takes a call, but only from the other player. */
  answer(c: MediaConnection) {
    if (!this.knows(c.peer)) { c.close(); return; }
    this.quiet();
    this.into = c;
    const over = () => { if (this.into === c) this.quiet(); };
    c.on('stream', s => { if (this.into === c) this.heard(s); });
    c.on('close', over);
    c.on('error', over);
    c.answer();
  }

  private dial() {
    this.hang();
    if (!this.partner || !this.stream) return;
    this.since = Date.now();
    // Nothing comes back while the matchmaking server is out of reach. `tend` tries again.
    const c = this.partner.peer.call(this.partner.id, this.stream) as MediaConnection | undefined;
    if (!c) return;
    this.out = c;
    const over = () => { if (this.out === c) { this.hang(); this.changed(); } };
    c.on('iceStateChanged', s => {
      if (this.out !== c) return;
      const live = s === 'connected' || s === 'completed';
      if (live === this.live) return;
      this.live = live;
      this.since = Date.now();
      this.changed();
    });
    c.on('close', over);
    c.on('error', over);
  }
  private tend() {
    if (!this.partner) {
      if (Date.now() - this.met > ALONE) { this.stop(); this.failed('Your microphone was turned off, because nobody was there.'); }
    } else if (!this.out || (!this.live && Date.now() - this.since > PATIENCE)) this.dial();
  }
  private hang() { const c = this.out; this.out = null; this.live = false; c?.close(); }
  private quiet() { const c = this.into; this.into = null; if (c) { c.close(); this.heard(null); } }
}

const release = (s: MediaStream) => s.getTracks().forEach(t => t.stop());
