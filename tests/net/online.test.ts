import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { net } from './fake-peer';
import { Guest, Host, cleanCode, type GuestEvents, type HostEvents, type Msg } from '../../src/net/online';
import { guestIdentity, judgeGuest } from '../../src/net/protocol';
import { actor, newGame } from '../../src/engine/game';
import { reduce } from '../../src/engine/game';
import { official } from '../../src/ai/official';
import { BUILTIN } from '../../src/data/teams';
import { STATE_VERSION, type Action, type GameState } from '../../src/engine/types';

vi.mock('peerjs', () => import('./fake-peer'));
beforeEach(() => { vi.useFakeTimers(); net.reset(); });
afterEach(() => { vi.useRealTimers(); });
const wait = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

/** A host that runs games the way the app does. */
function table() {
  const log: string[] = [];
  const t = { log, code: '', state: null as GameState | null, host: null as unknown as Host };
  const ev: HostEvents = {
    code: c => { t.code = c; },
    joined: (n, team) => {
      const g = guestIdentity(n, team, 'Hal');
      log.push(`joined ${g?.name}`);
      if (g) { t.state = newGame([BUILTIN[0], g.team], ['Hal', g.name], 11); t.host.sendState(t.state); }
    },
    rejoined: () => { log.push('rejoined'); t.host.sendState(t.state!); },
    action: (a, seq) => {
      const r = judgeGuest(t.state!, a, seq);
      if ('why' in r) { log.push(`refused ${r.why}`); t.host.send({ t: 'reject', why: r.why }); return; }
      t.state = r.state;
      t.host.sendState(r.state);
    },
    live: m => log.push(`live ${m.k}`), lost: () => log.push('lost'), left: () => log.push('left'), error: w => log.push(`error ${w}`),
  };
  t.host = new Host(ev);
  return t;
}
function seat(code: string, name = 'Gia') {
  const log: string[] = [];
  const g = { log, state: null as GameState | null, guest: null as unknown as Guest };
  const ev: GuestEvents = {
    state: s => { g.state = s; log.push('state'); }, reject: w => log.push(`reject ${w}`),
    live: m => log.push(`live ${m.k}`), lost: () => log.push('lost'), ended: w => log.push(`ended ${w}`),
  };
  g.guest = new Guest(code, name, BUILTIN[1], () => ({ k: 'look', color: 'green', mm: 50, units: 'in' }), ev);
  return g;
}
async function connected() {
  const t = table(); await wait();
  const g = seat(t.code); await wait();
  return { t, g };
}

describe('joining', () => {
  test('codes are 6 clear characters, and typing is forgiven', async () => {
    const t = table(); await wait();
    expect(t.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(cleanCode(` ${t.code.toLowerCase().slice(0, 3)}-${t.code.slice(3)} `)).toBe(t.code);
  });
  test('guest gets the game, without the dice seed', async () => {
    const { t, g } = await connected();
    expect(t.log).toEqual(['joined Gia']);
    expect(g.state!.names).toEqual(['Hal', 'Gia']);
    expect(g.state!.teams).toEqual([BUILTIN[0].name, BUILTIN[1].name]);
    expect(t.state!.rng).not.toBe(0);
    expect(g.state!.rng).toBe(0);
  });
  test('a wrong code explains itself', async () => {
    const g = seat('ZZZZZZ'); await wait();
    expect(g.log).toEqual([expect.stringContaining('ended No game found')]);
  });
  test('a code already in use is swapped for another', async () => {
    net.taken = 2;
    const t = table(); await wait();
    expect(t.code).toHaveLength(6);
    expect(t.log).toEqual([]);
  });
  test('a third player is turned away and the game goes on', async () => {
    const { t, g } = await connected();
    const x = seat(t.code, 'Tex'); await wait(1500);
    expect(x.log).toEqual([expect.stringContaining('already has two players')]);
    expect(t.log).toEqual(['joined Gia']);
    expect(g.log).toEqual(['state']);
  });
  test('different versions cannot play together', async () => {
    const t = table(); await wait();
    const { Peer } = await import('./fake-peer');
    const p = new Peer(); await wait();
    const c = p.connect([...net.peers.keys()].find(k => k.endsWith(t.code))!), got: Msg[] = [];
    c.on('data', (m: Msg) => got.push(m)); await wait();
    c.send({ t: 'hello', v: STATE_VERSION + 1, name: 'Old', team: BUILTIN[0], token: 'x' }); await wait();
    expect(got.find(m => m.t === 'refuse')).toBeTruthy();
    expect(t.log).toEqual([]);
  });
});

describe('playing', () => {
  test('a whole game stays in step', async () => {
    const { t, g } = await connected();
    for (let i = 0; i < 400 && t.state!.phase !== 'over'; i++) {
      const s = t.state!;
      if (actor(s) === 0) { t.state = reduce(s, official.choose(s), 0); t.host.sendState(t.state); }
      else g.guest.send(official.choose(g.state!), g.state!.seq);
      await wait(5);
      expect({ ...g.state, rng: 0 }).toEqual({ ...t.state, rng: 0 });
    }
    expect(t.state!.phase).toBe('over');
    expect(t.log).toEqual(['joined Gia']);
  });
  test('long messages arrive whole, and broken or endless ones do no harm', async () => {
    const { t, g } = await connected();
    t.state = { ...t.state!, log: Array.from({ length: 250 }, () => ({ k: 'info' as const, text: '骰子 "🎲" \\ '.repeat(8) })) };
    t.host.sendState(t.state); await wait();
    expect(g.state!.log).toEqual(t.state.log);
    const c = net.conns[0];
    c.send({ t: 'part', d: '{oops', end: true }); await wait();
    expect(t.log).toEqual(['joined Gia']);
    for (let i = 0; i < 80; i++) c.send({ t: 'part', d: 'x'.repeat(15_000), end: false });
    await wait();
    expect(t.log).toEqual(['joined Gia', 'lost']);
  });
  test('the host refuses illegal and garbage actions', async () => {
    const { t, g } = await connected();
    t.state = { ...t.state!, turn: 0 };
    const before = JSON.stringify(t.state);
    const bad = [{ t: 'end' }, { t: 'objective', to: { x: 24, y: 24 } }, { t: 'nonsense' }, null, 7, { t: 'activate' }];
    for (const a of bad) g.guest.send(a as unknown as Action, t.state!.seq);
    await wait();
    expect(g.log.filter(l => l.startsWith('reject'))).toHaveLength(bad.length);
    t.state = { ...t.state!, turn: 1 };
    for (const to of [null, {}, { x: NaN, y: 24 }, { x: '24', y: null }]) g.guest.send({ t: 'objective', to } as unknown as Action, t.state!.seq);
    await wait();
    expect(JSON.stringify({ ...t.state, turn: 0 })).toBe(before);
  });
  test('an out-of-date action is ignored and the guest is brought up to date', () => {
    const s = newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 3);
    s.turn = 1; s.seq = 9;
    expect(judgeGuest(s, { t: 'objective', to: { x: 24, y: 24 } }, 8)).toEqual({ state: s });
  });
});

describe('connection trouble', () => {
  test('a dropped guest reconnects by itself to the same game', async () => {
    const { t, g } = await connected();
    net.conns[0].close(); await wait(10);
    expect([t.log.at(-1), g.log.at(-1)]).toEqual(['lost', 'lost']);
    await wait(4000);
    expect(t.log.at(-1)).toBe('rejoined');
    expect(g.log.at(-1)).toBe('state');
  });
  test('a silent dead link is noticed by heartbeat', async () => {
    const { t, g } = await connected();
    net.conns[0].silent = net.conns[0].other.silent = true;
    await wait(10_000);
    expect(t.log).not.toContain('lost');
    await wait(15_000);
    expect(t.log).toContain('lost');
    expect(g.log).toContain('lost');
  });
  test('heartbeats keep a quiet game alive', async () => {
    const { t, g } = await connected();
    await wait(10 * 60_000);
    expect(t.log).toEqual(['joined Gia']);
    expect(g.log).toEqual(['state']);
  });
  test('the guest gives up when the host is gone for good', async () => {
    const { t, g } = await connected();
    for (const p of net.peers.values()) if (p.id.endsWith(t.code)) p.destroy();
    net.conns[0].close();
    await wait(120_000);
    expect(g.log.at(-1)).toBe('ended Lost the connection to the host.');
  });
  test('leaving tells the other side at once', async () => {
    const a = await connected();
    a.t.host.close(); await wait(500);
    expect(a.g.log.at(-1)).toBe('ended The host left the game.');
    net.reset();
    const b = await connected();
    b.g.guest.close(); await wait(500);
    expect(b.t.log).toEqual(['joined Gia', 'left']);
  });
});

test('guests are never trusted', () => {
  expect(guestIdentity('Gia', { units: [] }, 'Hal')).toBeNull();
  expect(guestIdentity('Gia', 'junk', 'Hal')).toBeNull();
  expect(guestIdentity({ evil: 1 }, BUILTIN[0], 'Hal')!.name).toBe('Guest');
  expect(guestIdentity('Hal', BUILTIN[0], 'Hal')!.name).toBe('Hal 2');
  expect(guestIdentity('x'.repeat(500), BUILTIN[0], 'Hal')!.name).toHaveLength(20);
});

test('both players can watch each other, and nonsense is dropped', async () => {
  const { t, g } = await connected();
  t.host.send({ t: 'live', m: { k: 'done', seq: 1 } });
  g.guest.live({ k: 'hand', key: [1, 1], how: 'board', x: 3, z: 4 });
  // Longer than one message may be.
  g.guest.live({ k: 'throw', key: [1, 1], board: true, n: 10, frames: 301, data: Array(101 * 70).fill(1234), knocks: [], bad: [], props: [] });
  g.guest.live({ k: 'plan' } as never);
  await wait();
  expect(g.log.at(-1)).toBe('live done');
  expect(t.log.slice(1)).toEqual(['live hand', 'live throw']);
});
