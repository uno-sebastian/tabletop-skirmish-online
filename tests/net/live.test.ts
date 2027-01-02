import { expect, test } from 'vitest';
import { MOST_WORDS, cleanLive, cleanLook, type Cast } from '../../src/net/live';
import { packThrow, unpackThrow } from '../../src/ui/table/replay';
import { Dice, simulate } from '../../src/ui/table/throw';

test.each([1, 6, 40])('a throw of %i dice looks the same on the other side', n => {
  const values = Array.from({ length: n }, (_, i) => (i % 6) + 1), dice = new Dice(n), t = simulate(values, { x: 0.8, z: 0.1 }, dice);
  const sent = cleanLive(JSON.parse(JSON.stringify(packThrow(t, [7, 2], true)))) as Cast;
  expect(sent).toMatchObject({ k: 'throw', key: [7, 2], board: true, n });
  // Far below what one message may hold, see MAX_MESSAGE in online.ts.
  expect(JSON.stringify(sent).length).toBeLessThan(300_000);
  const back = unpackThrow(sent, t.size), end = (t.frames - 1) * n * 7;
  expect(back.frames).toBe(t.frames);
  expect(back.bad).toEqual(t.bad);
  expect(back.knocks.length).toBe(Math.min(600, t.knocks.length));
  expect(back.props.size).toBe(0);
  for (let i = 0; i < n; i++) {
    const a = end + i * 7, dot = [3, 4, 5, 6].reduce((s, j) => s + t.data[a + j] * back.data[a + j], 0);
    for (let j = 0; j < 3; j++) expect(back.data[a + j]).toBeCloseTo(t.data[a + j], 1);
    // The same side is up.
    expect(Math.abs(dot)).toBeGreaterThan(0.999);
  }
});

test('what the dice knock over is sent too', () => {
  const dice = new Dice(4, 1.25, Math.random, [{ key: '0-1/2', x: 24, y: 2, z: 18, mass: 1, parts: [{ x: 0, y: 0, z: 0, hx: 5, hy: 2, hz: 0.5 }] }]);
  dice.gather(24, 24);
  const t = dice.fling([1, 2, 3, 4], { x: 0, z: -30 }), sent = cleanLive(JSON.parse(JSON.stringify(packThrow(t, [7, 2], true)))) as Cast, back = unpackThrow(sent, t.size);
  expect([...back.props.keys()]).toEqual(['0-1/2']);
  const a = t.props.get('0-1/2')!, b = back.props.get('0-1/2')!;
  expect(b).toHaveLength(a.length);
  for (const k of [0, 1, 2]) expect(b[b.length - 7 + k]).toBeCloseTo(a[a.length - 7 + k], 1);
});

test('messages are cut to size and lose what can\'t be seen', () => {
  const say = (text: unknown) => cleanLive({ k: 'say', text, more: 1 });
  expect(say('  Good game! \u{1F3B2} ')).toEqual({ k: 'say', text: 'Good game! \u{1F3B2}' });
  expect(say('one\n\ntwo\u202eeerht\u0007')).toEqual({ k: 'say', text: 'one two eerht' });
  // Shown as text, see `esc`. Nothing is taken out for looking like HTML.
  expect(say('<b>x</b>')).toEqual({ k: 'say', text: '<b>x</b>' });
  expect((say('x'.repeat(MOST_WORDS + 50)) as { text: string }).text).toHaveLength(MOST_WORDS);
  for (const x of ['', ' \n ', 5, null, {}, ['a'], 'x'.repeat(1e6)]) expect(say(x)).toBeNull();
});

test('news from the other player is checked before it is shown', () => {
  const plan = { k: 'plan', seq: 3, unit: '1-0', to: { x: 4, y: 5, z: 'no' }, held: 1, bad: false, act: 'fly', at: ['0-1', 7], more: '<b>' };
  expect(cleanLive(plan)).toEqual({ k: 'plan', seq: 3, unit: '1-0', to: { x: 4, y: 5 }, held: false, bad: false, act: null, at: ['0-1'] });
  expect(cleanLive({ ...plan, spell: 2 })).toMatchObject({ spell: 2 });
  for (const spell of [-1, 0.5, '2', 1e9, null]) expect(cleanLive({ ...plan, spell })).not.toHaveProperty('spell');
  expect(cleanLive({ ...plan, into: 4 })).toMatchObject({ into: 4 });
  for (const into of [-1, 0.5, '4', 1e9]) expect(cleanLive({ ...plan, into })).not.toHaveProperty('into');
  expect(cleanLive({ ...plan, to: { x: 1e9, y: NaN } })).toMatchObject({ to: null });
  const good = { k: 'throw', key: [1, 1], board: false, n: 1, frames: 4, data: Array(14).fill(0), knocks: [], bad: [0, 0], props: [['0-1/2', Array(14).fill(1)]] };
  expect(cleanLive(good)).toEqual(good);
  // Older versions send no props.
  expect(cleanLive({ ...good, props: undefined })).toEqual({ ...good, props: [] });
  for (const props of [5, [5], [[7, good.data]], [['a', [1]]], [['a', Array(14).fill('1')]], Array(41).fill(['a', good.data])]) expect(cleanLive({ ...good, props })).toBeNull();
  for (const x of [null, 5, {}, { k: 'done', seq: 'x' }, { k: 'hand', key: [1, 1], how: 'eat', x: 0, z: 0 }, { k: 'hand', key: 1, how: 'tray', x: 0, z: 0 },
    { ...good, data: [1] }, { ...good, data: Array(14).fill('1') }, { ...good, n: 1e6 }, { ...good, frames: 1e9 }, { ...good, bad: [3, 0] }, { ...good, knocks: [1] }]) expect(cleanLive(x)).toBeNull();
});

test('the color and the size of the dice are sent along, and nonsense is not', () => {
  const look = { k: 'look', color: 'green', mm: 50, units: 'cm' };
  expect(cleanLive({ ...look, more: 1 })).toEqual(look);
  expect(cleanLive({ ...look, units: 'miles' })).toEqual({ ...look, units: 'in' });
  for (const bad of [{ mm: 11 }, { mm: 51 }, { mm: 16.5 }, { mm: '16' }, { color: 7 }, { color: 'x'.repeat(41) }]) expect(cleanLive({ ...look, ...bad })).toBeNull();
  for (const bad of [undefined, null, 'look', { k: 'plan' }]) expect(cleanLook(bad)).toBeNull();
});

test('a planned floor is sent along, and nonsense is left out', () => {
  const plan = { k: 'plan', seq: 3, unit: '0-1', act: 'rush', to: { x: 20, y: 20 }, into: 2, floor: 1 };
  expect(cleanLive(plan)).toMatchObject({ into: 2, floor: 1 });
  expect(cleanLive({ ...plan, floor: 'x' })).not.toHaveProperty('floor');
  expect(cleanLive({ ...plan, into: undefined })).not.toHaveProperty('floor');
});
