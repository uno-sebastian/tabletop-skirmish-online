import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { crumb, foreign, forget, report, reports, watchGame } from '../../src/ui/crash';

let box: Map<string, string>, room = Infinity;
beforeEach(() => {
  box = new Map();
  room = Infinity;
  vi.useFakeTimers({ toFake: ['performance', 'Date'] });
  for (const [k, v] of Object.entries({ location: { pathname: '/' }, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1 })) vi.stubGlobal(k, v);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => box.get(k) ?? null, removeItem: (k: string) => box.delete(k),
    setItem: (k: string, v: string) => { if (v.length > room) throw new Error('Quota'); box.set(k, v); },
  });
});
afterEach(() => { watchGame(null); vi.unstubAllGlobals(); vi.useRealTimers(); });
const later = () => vi.advanceTimersByTime(2000);

test('a report holds the error, what came before it and the game', () => {
  watchGame(() => ({ mode: 'ai', me: 0, notice: '', state: { seq: 12 } as any }));
  crumb('Player', { t: 'end' });
  report(new TypeError('x is not a function'));
  const [r] = reports();
  expect(r).toMatchObject({ error: 'TypeError: x is not a function', times: 1, game: { mode: 'ai', state: { seq: 12 } } });
  expect(r.stack).toContain('crash.test.ts');
  expect(r.trail.at(-1)).toContain('Player {"t":"end"}');
});
test('the same error again is only counted, and the oldest reports make room', () => {
  const e = new Error('again');
  for (let i = 0; i < 3; i++) { report(e); later(); }
  // Every frame, at once: that would only slow things down.
  report(e); report(e);
  expect(reports()).toHaveLength(1);
  expect(reports()[0].times).toBe(4);
  for (let i = 0; i < 9; i++) report(new Error(`number ${i}`));
  expect(reports().map(r => r.error)).toEqual([8, 7, 6, 5, 4].map(i => `Error: number ${i}`));
  forget();
  expect(reports()).toEqual([]);
});
test('the player is told once on each visit, even about an error from an earlier one', async () => {
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('window', {});
  vi.stubGlobal('console', { ...console });
  const e = new Error('stuck'), dealt = new Error('dealt with');
  const visit = async () => {
    vi.resetModules();
    const page = await import('../../src/ui/crash'), told: string[] = [];
    page.watchErrors(r => told.push(r.error));
    return { page, told };
  };
  for (let i = 1; i <= 2; i++) {
    const { page, told } = await visit();
    for (let k = 0; k < 3; k++) { page.report(e); later(); }
    expect(told).toEqual(['Error: stuck']);
    expect(page.reports()[0].times).toBe(3 * i);
  }
  // One that was first dealt with quietly is still news when it isn't.
  const { page, told } = await visit();
  page.report(dealt, true); later();
  expect(told).toEqual([]);
  page.report(dealt); later();
  expect(told).toEqual(['Error: dealt with']);
});
test('reporting never breaks anything itself', () => {
  watchGame(() => { throw new Error('no game'); });
  report('just words');
  expect(reports()[0]).toMatchObject({ error: 'just words', game: null });
  // Little room: the report stays, without the game.
  room = 3000;
  watchGame(() => ({ mode: 'ai', me: 0, notice: '', state: { log: 'x'.repeat(5000) } as any }));
  report(new Error('big'));
  expect(reports()[0]).toMatchObject({ error: 'Error: big', game: null });
  room = 0;
  expect(() => report(new Error('full'))).not.toThrow();
  for (const odd of ['{', '5', '[null, 3, {"error": 5}]']) { box.set('wargame.crashes.v1', odd); expect(reports()).toEqual([]); }
});
test('errors that aren\'t ours are left out', () => {
  expect(foreign('ResizeObserver loop completed with undelivered notifications.', '')).toBe(true);
  expect(foreign('Boom', 'chrome-extension://abc/x.js')).toBe(true);
  expect(foreign('Boom', 'https://example.com/assets/index.js')).toBe(false);
});
