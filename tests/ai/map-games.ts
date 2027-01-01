import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { MAPS } from '../../src/engine/maps';
import { LAYOUTS } from '../../src/engine/layouts';
import { referee } from './referee';

export const PARTS = 4;
/** Whole games on a share of the maps: one with the standard start and one with another. Each share has a file of its own, so that they run side by side. */
export const mapGames = (part: number) => describe.each(MAPS.filter(m => m.id !== 'random').map((m, i) => [m.name, m, i] as const).filter(([, , i]) => i % PARTS === part))('%s', (_, m, i) => {
  test.each([[0, 1, LAYOUTS[0]], [1, 0, LAYOUTS[1 + i % (LAYOUTS.length - 1)]]] as const)('refereed game, AI %i against %i, $2.name', (a, b, layout) => {
    const r = playMatch([AIS[a], AIS[b]], [BUILTIN[a + 1], BUILTIN[b]], 41 + a, referee, m.id, null, layout.id);
    expect(r.score[0] + r.score[1]).toBeLessThanOrEqual(5);
  });
});
