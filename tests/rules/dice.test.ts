import { expect, test } from 'vitest';
import { d6 } from '../../src/engine/rng';

/** How far counts are from all being equal. Large means that some come up too often. */
const chi = (seen: number[]) => { const e = seen.reduce((a, b) => a + b, 0) / seen.length; return seen.reduce((a, x) => a + (x - e) ** 2 / e, 0); };

// The limits are passed by fair dice 999 times in 1000. The seeds are fixed, so this never fails by bad luck.
test('dice are fair, and a roll says nothing about the next two', () => {
  const s = { rng: 123456789 }, one = Array(6).fill(0), two = Array(36).fill(0), three = Array(216).fill(0);
  for (let i = 0, a = 0, b = 0; i < 600_000; i++) { const d = d6(s) - 1; one[d]++; two[a * 6 + d]++; three[b * 36 + a * 6 + d]++; b = a; a = d; }
  expect(chi(one)).toBeLessThan(20.5);
  expect(chi(two)).toBeLessThan(66.6);
  expect(chi(three)).toBeLessThan(283);
});
test('the first rolls of a match are fair, even with seeds that lie side by side', () => {
  const at = Array.from({ length: 6 }, () => Array(6).fill(0));
  for (let k = 0; k < 120_000; k++) { const s = { rng: k }; for (const seen of at) seen[d6(s) - 1]++; }
  for (const seen of at) expect(chi(seen)).toBeLessThan(20.5);
});
