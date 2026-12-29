/** An in-memory stand-in for PeerJS: same events, no network. Messages are copied like real ones. */
type Fn = (...a: any[]) => void;
class Emitter {
  private fns: Record<string, Fn[]> = {};
  on(e: string, f: Fn) { (this.fns[e] ??= []).push(f); return this; }
  emit(e: string, ...a: any[]) { for (const f of this.fns[e] ?? []) f(...a); }
}
const later = (f: () => void) => setTimeout(f, 1);

export const net = { peers: new Map<string, Peer>(), taken: 0, conns: [] as Conn[], reset() { this.peers.clear(); this.taken = 0; this.conns = []; } };

export class Conn extends Emitter {
  open = false;
  other!: Conn;
  /** Simulates a dead link that neither side has noticed. */
  silent = false;
  send(m: unknown) {
    // PeerJS closes the door on JSON messages this long, see `post` in online.ts.
    if (new TextEncoder().encode(JSON.stringify(m)).length >= 16300) { later(() => this.emit('error', { type: 'message-too-big' })); return; }
    const copy = JSON.parse(JSON.stringify(m));
    later(() => { if (this.open && !this.silent && !this.other.silent) this.other.emit('data', copy); });
  }
  close() { for (const c of [this, this.other]) if (c.open) { c.open = false; if (!this.silent || c === this) later(() => c.emit('close')); } }
}

export class Peer extends Emitter {
  id: string;
  destroyed = false;
  disconnected = false;
  constructor(a?: string | object, public options?: object) {
    super();
    this.id = typeof a === 'string' ? a : `anon-${Math.random()}`;
    later(() => {
      if (net.taken > 0 && typeof a === 'string') { net.taken--; this.emit('error', { type: 'unavailable-id' }); return; }
      net.peers.set(this.id, this);
      this.emit('open', this.id);
    });
  }
  connect(id: string) {
    const mine = new Conn(), theirs = new Conn();
    mine.other = theirs; theirs.other = mine;
    net.conns.push(mine);
    later(() => {
      const p = net.peers.get(id);
      if (!p || p.destroyed) { this.emit('error', { type: 'peer-unavailable' }); return; }
      mine.open = theirs.open = true;
      p.emit('connection', theirs);
      later(() => { mine.emit('open'); theirs.emit('open'); });
    });
    return mine;
  }
  reconnect() { this.disconnected = false; }
  destroy() { this.destroyed = true; net.peers.delete(this.id); }
}
