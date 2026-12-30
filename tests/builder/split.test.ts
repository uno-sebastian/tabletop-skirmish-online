import { expect, test } from 'vitest';
import { average, split } from '../../scripts/split';

test('browser tests are dealt into equally long parts, each test once, new ones too', () => {
  const times = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`t${i}`, i < 3 ? 90 : 1 + (i % 9)]));
  const tests = [...Object.keys(times), 'new', 'renamed'], parts = split(tests, { ...times, gone: 500 }, 4);
  expect(parts.flatMap(p => p.tests).sort()).toEqual([...tests].sort());
  const all = parts.map(p => p.time);
  expect(Math.max(...all) - Math.min(...all)).toBeLessThan(10);
  // Each machine works it out for itself, so the order in which tests are found must not matter.
  expect(split([...tests].reverse(), { ...times, gone: 500 }, 4)).toEqual(parts);
  expect(split(['a'], {}, 2).map(p => p.tests)).toEqual([['a'], []]);
});

test('the time of a test is the average of the runs it passed in', () => {
  expect(average([[['b', 1000], ['a', 2000]], [['b', 2500]], []])).toEqual({ a: 2, b: 1.8 });
});
