import { Peer, type DataConnection } from 'peerjs';
import { cleanLive, type Live, type Look } from './live';
import { Voice } from './voice';
import { STATE_VERSION, type Action, type GameState, type Team } from '../engine/types';

/**
 * Peer-to-peer play. PeerJS's public broker only introduces the two browsers; after that
 * everything goes directly between them. The host runs the rules and the dice. The guest
 * sends requested actions and receives the full state back, so the two can't drift apart.
 */

export type Msg =
  | { t: 'hello'; v: number; name: string; team: Team; token: string; look: Look }
  | { t: 'state'; state: GameState }
  | { t: 'action'; a: Action; seq: number }
  | { t: 'reject'; why: string }
  | { t: 'refuse'; why: string }
  | { t: 'ping' }
  | { t: 'live'; m: Live }
  /** Whether the sender's microphone is on. Older versions ignore it. */
  | { t: 'mic'; on: boolean }
  | { t: 'leave' }
  | { t: 'part'; d: string; end: boolean };

const PREFIX = 'gff-wargame-';
// No 0/O/1/I/L, which are easy to misread aloud.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Tests set VITE_PEER to a local broker, e.g. "localhost:9100". Normally PeerJS's public one is used. */
const broker = (import.meta.env.VITE_PEER as string | undefined)?.split(':');
const OPTIONS = broker ? { host: broker[0], port: +broker[1], path: '/', secure: false } : {};

const BEAT = 4000, DEAD = 14000;

const randomCode = (n: number) =>
  [...crypto.getRandomValues(new Uint32Array(n))].map(x => ALPHABET[x % ALPHABET.length]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

const explain = (type: string): string => ({
  'peer-unavailable': 'No game found with that code. Check it, and make sure the host still has the page open.',
  'network': 'Cannot reach the matchmaking server. Check your connection and try again.',
  'server-error': 'The matchmaking server is not responding. Try again in a minute.',
  'browser-incompatible': 'This browser does not support peer-to-peer connections.',
}[type] ?? `Connection problem (${type}).`);

/**
 * PeerJS drops the connection when a JSON message passes about 16 KB, and a game state is bigger than
 * that once the log fills up. Longer messages go as parts, which the channel delivers in order.
 * 5000 characters stay under the limit even in scripts that take 3 bytes each.
 */
const PART = 5000, MAX_MESSAGE = 1_000_000;
function post(c: DataConnection, m: Msg) {
  const text = JSON.stringify(m);
  if (text.length <= PART) { c.send(m); return; }
  for (let i = 0; i < text.length; i += PART)
    c.send({ t: 'part', d: text.slice(i, i + PART), end: i + PART >= text.length });
}

/** Watches a connection with heartbeats, because WebRTC can take a long time to notice a dead peer. */
function wire(c: DataConnection, onMsg: (m: Msg) => void, onGone: () => void): () => void {
  let last = Date.now(), over = false, parts = '';
  const gone = () => { if (!over) { over = true; clearInterval(timer); c.close(); onGone(); } };
  const timer = setInterval(() => {
    if (Date.now() - last > DEAD) gone();
    else if (c.open) c.send({ t: 'ping' });
  }, BEAT);
  c.on('data', d => {
    last = Date.now();
    let m = d as Msg;
    if (m && typeof m === 'object' && m.t === 'part') {
      parts += String(m.d);
      if (parts.length > MAX_MESSAGE) return gone();
      if (!m.end) return;
      const text = parts;
      parts = '';
      try { m = JSON.parse(text) as Msg; } catch { return; }
    }
    if (m && typeof m === 'object' && m.t !== 'ping') onMsg(m);
  });
  c.on('close', gone);
  c.on('error', gone);
  return () => { over = true; clearInterval(timer); c.close(); };
}

/** Keeps the broker link alive so the other player can find us again. */
function keepListed(p: Peer) {
  p.on('disconnected', () => setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect(); }, 2000));
}

export interface HostEvents {
  code(code: string): void;
  joined(name: unknown, team: unknown, look: unknown): void;
  rejoined(look: unknown): void;
  action(a: Action, seq: number): void;
  /** What the other player is doing right now. Only for show. */
  live(m: Live): void;
  lost(): void;
  left(): void;
  error(why: string): void;
}

export class Host {
  private peer!: Peer;
  private conn: DataConnection | null = null;
  private drop: (() => void) | null = null;
  private token: string | null = null;
  readonly voice = new Voice(id => !!this.conn?.open && id === this.conn.peer);

  constructor(private ev: HostEvents) { this.open(0); }

  private open(tries: number) {
    const code = randomCode(6);
    const p = (this.peer = new Peer(PREFIX + code, OPTIONS));
    p.on('open', () => this.ev.code(code));
    p.on('connection', c => this.accept(c));
    p.on('call', c => this.voice.answer(c));
    p.on('error', e => {
      const type = (e as { type: string }).type;
      if (type === 'unavailable-id' && tries < 3) { p.destroy(); this.open(tries + 1); return; }
      // Once a guest is connected the broker is no longer needed, so its errors don't matter.
      if (!this.conn?.open) this.ev.error(explain(type));
    });
    keepListed(p);
  }

  private accept(c: DataConnection) {
    const stop = wire(c, m => {
      if (m.t === 'hello') {
        const back = this.token !== null && m.token === this.token;
        const refuse = m.v !== STATE_VERSION ? 'You and the host have different versions. Both refresh the page and try again.'
          : this.token !== null && !back ? 'That game already has two players.' : null;
        if (refuse) {
          c.send({ t: 'refuse', why: refuse });
          setTimeout(stop, 1000);
          return;
        }
        if (this.conn !== c) { this.drop?.(); this.voice.part(); }
        this.conn = c;
        this.drop = stop;
        if (back) this.ev.rejoined(m.look);
        else {
          this.token = String(m.token);
          this.ev.joined(m.name, m.team, m.look);
        }
        // Not if the game was called off just now.
        if (this.conn === c) this.voice.meet({ peer: this.peer, id: c.peer, tell: on => this.send({ t: 'mic', on }) });
      } else if (c === this.conn) {
        if (m.t === 'action') this.ev.action(m.a, m.seq);
        else if (m.t === 'live') { const x = cleanLive(m.m); if (x) this.ev.live(x); }
        else if (m.t === 'mic') this.voice.told(m.on);
        else if (m.t === 'leave') { this.conn = null; stop(); this.voice.end(); this.ev.left(); }
      }
    }, () => {
      if (c === this.conn) { this.conn = null; this.voice.part(); this.ev.lost(); }
    });
  }

  send(m: Msg) { if (this.conn?.open) post(this.conn, m); }
  /** The dice seed stays with the host so the guest's browser can't predict rolls. */
  sendState(s: GameState) { this.send({ t: 'state', state: { ...s, rng: 0 } }); }
  close() {
    this.voice.end();
    this.send({ t: 'leave' });
    const drop = this.drop, peer = this.peer;
    this.conn = null;
    setTimeout(() => { drop?.(); peer.destroy(); }, 300);
  }
}

export interface GuestEvents {
  state(s: GameState): void;
  reject(why: string): void;
  live(m: Live): void;
  lost(): void;
  ended(why: string): void;
}

export class Guest {
  private peer: Peer;
  private conn: DataConnection | null = null;
  private drop: (() => void) | null = null;
  private token = randomCode(16);
  private closed = false;
  private playing = false;
  private retryUntil = 0;
  readonly voice = new Voice(id => !!this.conn?.open && id === PREFIX + this.code);

  constructor(private code: string, private name: string, private team: Team, private look: () => Look, private ev: GuestEvents) {
    const p = (this.peer = new Peer(OPTIONS));
    p.on('open', () => { if (!this.conn) this.connect(); });
    p.on('call', c => this.voice.answer(c));
    p.on('error', e => {
      if (this.closed) return;
      if (this.playing) { if (!this.conn?.open) this.retry(); }
      else this.end(explain((e as { type: string }).type));
    });
    keepListed(p);
  }

  private connect() {
    if (this.closed) return;
    const c = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    if (!c) return this.retry();
    this.conn = c;
    let opened = false, met = false;
    // A direct route can be impossible on strict networks, and PeerJS may never say so.
    const timer = setTimeout(() => {
      if (opened || this.closed || this.conn !== c) return;
      if (this.playing) { c.close(); this.retry(); }
      else this.end('Found the game but could not connect directly. A strict firewall or mobile network may be in the way.');
    }, 15000);
    c.on('open', () => {
      opened = true;
      clearTimeout(timer);
      post(c, { t: 'hello', v: STATE_VERSION, name: this.name, team: this.team, token: this.token, look: this.look() });
    });
    this.drop = wire(c, m => {
      if (this.conn !== c) return;
      if (m.t === 'state') {
        this.playing = true;
        this.retryUntil = 0;
        this.ev.state(m.state);
        // Only now, because the host doesn't take calls before it knows who this is.
        if (!met && this.conn === c) { met = true; this.voice.meet({ peer: this.peer, id: c.peer, tell: on => { if (c.open) post(c, { t: 'mic', on }); } }); }
      }
      else if (m.t === 'mic') this.voice.told(m.on);
      else if (m.t === 'live') { const x = cleanLive(m.m); if (x) this.ev.live(x); }
      else if (m.t === 'reject') this.ev.reject(String(m.why));
      else if (m.t === 'refuse') this.end(String(m.why));
      else if (m.t === 'leave') this.end('The host left the game.');
    }, () => {
      if (this.conn !== c || this.closed) return;
      this.conn = null;
      this.voice.part();
      if (this.playing) this.retry();
      else this.end('The connection closed before the game started.');
    });
  }

  private retrying = false;
  private retry() {
    if (this.closed || this.retrying) return;
    if (!this.retryUntil) { this.retryUntil = Date.now() + 90_000; this.ev.lost(); }
    if (Date.now() > this.retryUntil) return this.end('Lost the connection to the host.');
    this.retrying = true;
    setTimeout(() => { this.retrying = false; this.connect(); }, 2500);
  }

  private end(why: string) {
    if (this.closed) return;
    this.closed = true;
    this.voice.end();
    this.drop?.();
    this.peer.destroy();
    this.ev.ended(why);
  }

  send(a: Action, seq: number) { if (this.conn?.open) this.conn.send({ t: 'action', a, seq }); }
  live(m: Live) { if (this.conn?.open) post(this.conn, { t: 'live', m }); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.voice.end();
    if (this.conn?.open) this.conn.send({ t: 'leave' });
    setTimeout(() => { this.drop?.(); this.peer.destroy(); }, 300);
  }
}
