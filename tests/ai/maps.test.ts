import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { MAPS } from '../../src/engine/maps';
import { referee } from './referee';

describe.each(MAPS.filter(m => m.id !== 'random').map(m => [m.name, m] as const))('%s', (_, m) => {
  test.each([[0, 1], [1, 0]])('refereed game, AI %i against %i', (a, b) => {
    const r = playMatch([AIS[a], AIS[b]], [BUILTIN[a + 1], BUILTIN[b]], 41 + a, referee, m.id);
    expect(r.score[0] + r.score[1]).toBeLessThanOrEqual(5);
  });
});
