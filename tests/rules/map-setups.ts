import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { BUILTIN } from '../../src/data/teams';
import { actor, newGame, reduce } from '../../src/engine/game';
import { MAPS } from '../../src/engine/maps';
import { BOARD } from '../../src/engine/types';

/** How the AIs set up on a share of the maps. Each share has a file of its own, so that they run side by side. */
export const mapSetups = (part: number) => describe.each(MAPS.filter(m => m.id !== 'random').map(m => [m.name, m] as const).filter((_, i) => i % 3 === part))('%s', (_, m) => {
  test.each(AIS.map(a => [a.name, a] as const))('%s sets up differently every game, and favours neither side', (_, ai) => {
    const seen = new Set<string>();
    let lean = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let s = newGame([BUILTIN[seed % BUILTIN.length], BUILTIN[1]], ['A', 'B'], seed * 7919, null, m.id);
      while (s.phase === 'objectives') s = reduce(s, ai.choose(s), actor(s));
      seen.add(JSON.stringify(s.objectives));
      lean += s.objectives.reduce((n, o) => n + o.y - BOARD / 2, 0) / s.objectives.length / 60;
    }
    expect(seen.size).toBeGreaterThan(30);
    expect(Math.abs(lean)).toBeLessThan(1.2);
  });
});
