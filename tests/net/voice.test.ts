import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Peer, net } from './fake-peer';
import { Guest, Host } from '../../src/net/online';
import { newGame } from '../../src/engine/game';
import { BUILTIN } from '../../src/data/teams';
import type { Team } from '../../src/engine/types';

vi.mock('peerjs', () => import('./fake-peer'));
const wait = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

/** A microphone that knows whether it is on. */
class Track extends EventTarget { live = true; stop() { this.live = false; } }
const mics: Track[] = [];
/** What the browser does when it is asked for the microphone. */
let ask: () => Promise<unknown>;
const grant = async () => { const t = new Track(); mics.push(t); return { getTracks: () => [t] }; };
const listening = () => mics.filter(t => t.live).length;

beforeEach(() => {
  vi.useFakeTimers();
  net.reset();
  mics.length = 0;
  ask = grant;
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => ask() } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** What one player hears, and is told. */
function ears(v: Host['voice']) {
  const e = { stream: null as unknown, why: [] as string[] };
  v.heard = s => { e.stream = s; };
  v.failed = w => e.why.push(w);
  return e;
}
async function match() {
  let code = '', lost = 0;
  const host: Host = new Host({
    code: c => { code = c; }, joined: (_, team) => host.sendState(newGame([BUILTIN[0], team as Team], ['Hal', 'Gia'], 11)),
    rejoined: () => host.sendState(newGame([BUILTIN[0], BUILTIN[1]], ['Hal', 'Gia'], 11)),
    action() {}, live() {}, lost: () => { lost++; }, left() {}, error() {},
  });
  await wait();
  const guest = new Guest(code, 'Gia', BUILTIN[1], () => ({ k: 'look', color: 'green', mm: 16, units: 'in' }), { state() {}, reject() {}, live() {}, lost() {}, ended() {} });
  await wait();
  return { code, host: host.voice, guest: guest.voice, hal: ears(host.voice), gia: ears(guest.voice), leave: () => guest.close(), lost: () => lost, quit: () => host.close() };
}

describe('voice chat', () => {
  test('no microphone is used, and nobody is called, until a player wants to talk', async () => {
    const m = await match();
    await wait(60_000);
    expect([mics.length, net.calls.length, m.host.mic, m.guest.mic]).toEqual([0, 0, 'off', 'off']);
  });
  test.each(['host', 'guest'] as const)('the %s talks while the other one only listens', async who => {
    const m = await match(), [me, you] = who === 'host' ? [m.host, m.guest] : [m.guest, m.host], [mine, yours] = who === 'host' ? [m.hal, m.gia] : [m.gia, m.hal];
    void me.start();
    expect(me.mic).toBe('asking');
    await wait();
    expect([me.mic, you.mic, me.theirs, you.theirs]).toEqual(['on', 'off', false, true]);
    expect(yours.stream).toBeTruthy();
    expect(mine.stream).toBeNull();
    expect(listening()).toBe(1);
    me.stop();
    await wait();
    expect([me.mic, you.theirs, yours.stream, listening()]).toEqual(['off', false, null, 0]);
  });
  test('both talk at once, and one can stop without the other', async () => {
    const m = await match();
    void m.host.start(); void m.guest.start(); await wait();
    expect([m.host.mic, m.guest.mic, m.host.theirs, m.guest.theirs]).toEqual(['on', 'on', true, true]);
    expect(m.hal.stream && m.gia.stream).toBeTruthy();
    m.host.stop(); await wait();
    expect([m.host.mic, m.guest.mic]).toEqual(['off', 'on']);
    expect([!!m.hal.stream, m.gia.stream]).toEqual([true, null]);
  });
  test('a stranger who knows the code can neither listen nor be heard', async () => {
    const m = await match();
    const x = new Peer(); await wait();
    const c = x.call([...net.peers.keys()].find(k => k.endsWith(m.code))!, {})!;
    await wait();
    expect([c.open, m.hal.stream]).toEqual([false, null]);
    void m.host.start(); await wait();
    expect(net.calls.at(-1)!.peer).not.toBe(x.id);
  });
  test('a microphone that is refused or missing is explained, and can be tried again', async () => {
    const m = await match();
    for (const [name, why] of [['NotAllowedError', 'did not allow'], ['NotFoundError', 'No microphone'], ['Odd', 'could not turn on']]) {
      ask = async () => { throw Object.assign(new Error(), { name }); };
      await m.host.start();
      expect(m.host.mic).toBe('off');
      expect(m.hal.why.at(-1)).toContain(why);
    }
    expect(m.guest.theirs).toBe(false);
    ask = grant;
    void m.host.start(); await wait();
    expect(m.host.mic).toBe('on');
  });
  test('a browser without microphones says so', async () => {
    const m = await match();
    vi.stubGlobal('navigator', {});
    await m.host.start();
    expect([m.host.mic, m.hal.why.length]).toEqual(['off', 1]);
  });
  test('thinking better of it while the browser still asks leaves the microphone off', async () => {
    const m = await match();
    let yes = () => {};
    ask = () => new Promise(ok => { yes = () => void grant().then(ok); });
    void m.host.start();
    m.host.stop();
    yes(); await wait();
    expect([m.host.mic, mics.length, listening(), net.calls.length]).toEqual(['off', 1, 0, 0]);
  });
  test('a microphone that the device takes away is off, and the player is told', async () => {
    const m = await match();
    void m.guest.start(); await wait();
    mics[0].dispatchEvent(new Event('ended')); await wait();
    expect([m.guest.mic, m.host.theirs, m.hal.stream]).toEqual(['off', false, null]);
    expect(m.gia.why).toEqual([expect.stringContaining('turned off')]);
  });
  test('talking goes on after the connection was lost for a while', async () => {
    const m = await match();
    void m.host.start(); void m.guest.start(); await wait();
    net.conns.at(-1)!.close();
    await wait(20);
    expect(m.lost()).toBe(1);
    expect([m.host.mic, m.guest.mic, m.host.theirs, m.hal.stream, m.gia.stream]).toEqual(['waiting', 'waiting', false, null, null]);
    await wait(5000);
    expect([m.host.mic, m.guest.mic, m.host.theirs, m.guest.theirs, listening()]).toEqual(['on', 'on', true, true, 2]);
    expect(m.hal.stream && m.gia.stream).toBeTruthy();
  });
  test('a call that breaks off or never gets through is made again', async () => {
    const m = await match();
    void m.host.start(); await wait();
    net.calls[0].close(); await wait(20);
    expect([m.host.mic, m.gia.stream]).toEqual(['waiting', null]);
    await wait(3100);
    expect([m.host.mic, !!m.gia.stream]).toEqual(['on', true]);
    m.host.stop();
    // The matchmaking server is out of reach for a while.
    const host = [...net.peers.values()].find(p => p.id.endsWith(m.code))!;
    host.disconnected = true;
    void m.host.start(); await wait(10_000);
    expect(m.host.mic).toBe('waiting');
    host.disconnected = false;
    await wait(3100);
    expect(m.host.mic).toBe('on');
  });
  test('a microphone is not left on when nobody comes back', async () => {
    const m = await match();
    void m.host.start(); await wait();
    for (const p of net.peers.values()) if (!p.id.endsWith(m.code)) p.connect = () => undefined as never;
    net.conns.at(-1)!.close();
    await wait(100_000);
    expect([m.host.mic, listening()]).toEqual(['waiting', 1]);
    await wait(30_000);
    expect([m.host.mic, listening()]).toEqual(['off', 0]);
    expect(m.hal.why).toEqual([expect.stringContaining('nobody was there')]);
  });
  test.each(['leave', 'quit'] as const)('every microphone is off after the game (%s)', async how => {
    const m = await match();
    void m.host.start(); void m.guest.start(); await wait();
    m[how](); await wait(1000);
    expect([m.host.mic, m.guest.mic, listening(), m.hal.stream, m.gia.stream]).toEqual(['off', 'off', 0, null, null]);
  });
  test('nonsense about the microphone does no harm', async () => {
    const m = await match();
    for (const on of ['yes', 1, {}, null]) { m.host.told(on); expect(m.host.theirs).toBe(false); }
  });
});
