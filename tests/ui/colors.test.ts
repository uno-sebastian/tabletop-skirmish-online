import { expect, test } from 'vitest';
import { COLORS, apart, between, unlike, type ColorId } from '../../src/ui/colors';

const vivid = (hex: string) => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c); };

test('different colors stay as they were picked', () => expect(apart('green', 'blue')).toEqual([COLORS.green, COLORS.blue]));
test('of two armies in the same color, the host has the duller one', () => {
  for (const id of (Object.keys(COLORS) as ColorId[]).filter(k => k !== 'black' && k !== 'white')) {
    const [host, guest] = apart(id, id);
    expect(guest).toBe(COLORS[id]);
    for (const k of ['fill', 'lit', 'rim', 'glow'] as const) { expect(host[k]).toMatch(/^#[0-9a-f]{6}$/); expect(vivid(host[k])).toBeLessThan(vivid(guest[k]) * 0.4); }
  }
});
test('of two black or two white armies, the guest has the gray one', () => {
  for (const id of ['black', 'white'] as const) { const [host, guest] = apart(id, id); expect(host).toBe(COLORS[id]); expect(guest.fill).not.toBe(host.fill); expect(vivid(guest.fill)).toBeLessThan(20); }
});
test('colors that do not exist are replaced', () => expect(apart('toString', { a: 1 })).toEqual([COLORS.blue, COLORS.red]));
test('the ground between the two sides never looks like either of them', () => {
  const ids = Object.keys(COLORS) as ColorId[];
  for (const a of ids) for (const b of ids) {
    const sides = apart(a, b), c = between(sides);
    for (const s of sides) expect(unlike(c, s.rim), `${c} between ${a} and ${b}`).toBeGreaterThan(0.16);
  }
  // Yellow is the usual color, but not when somebody plays yellow.
  expect(between(apart('blue', 'red'))).toBe('#ffc53d');
  for (const id of ids) expect(between(apart(id, 'yellow'))).not.toBe('#ffc53d');
});
