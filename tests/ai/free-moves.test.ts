import { expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import type { Team } from '../../src/engine/types';
import { referee } from './referee';

const given = (i: number, n: string): Team => ({ ...BUILTIN[i], armyRule: { n } });

test.each(AIS.map((a, i) => [a.id, a, i] as const))('%s makes its free moves, by the rules', (_, ai, i) => {
  const used = { bound: 0, blink: 0 };
  let moved = 0;
  playMatch([ai, ai], [given(i, 'Bounding'), given((i + 1) % BUILTIN.length, 'Teleport')], 40 + i, (a, action, b) => {
    referee(a, action, b);
    if (action.t === 'free') used[action.rule]++;
    if (action.t === 'move' && action.to && (a.pending[0].t === 'bound' || a.pending[0].t === 'blink')) moved++;
  });
  expect(used.bound).toBeGreaterThan(3);
  expect(used.blink).toBeGreaterThan(3);
  expect(moved).toBeGreaterThan(5);
});
