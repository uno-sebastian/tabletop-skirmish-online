import { expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { AURAS } from '../../src/engine/rules';
import { BUILTIN } from '../../src/data/teams';
import { featsOf, viewOf } from '../../src/ui/feats';
import type { Team } from '../../src/engine/types';
import { referee } from './referee';

/** Every unit has one of these auras, for the next two in the team. */
const given = (i: number, names: string[]): Team => {
  const t = structuredClone(BUILTIN[i]), n = t.units.length;
  t.units.forEach((u, k) => { u.auras = [{ n: names[k % names.length], to: [1, 2].map(j => t.units[(k + j) % n].id) }]; });
  return t;
};
const all = Object.keys(AURAS), part = (i: number) => all.filter((_, k) => k % (2 * AIS.length) === i);

// Between them, the opponents play with every aura there is.
test.each(AIS.map((a, i) => [a.id, a, i] as const))('%s plays with auras, by the rules', (_, ai, i) => {
  let lost = 0;
  playMatch([ai, ai], [given(i, part(2 * i)), given((i + 1) % BUILTIN.length, part(2 * i + 1))], 60 + i, (a, action, b) => {
    referee(a, action, b);
    for (const f of featsOf(a, b)) viewOf(f);
    for (const u of b.units) {
      if (u.status === 'board') for (const g of u.auras) expect(b.units.find(x => x.id === g.from)!.status === 'dead' && a.units.find(x => x.id === u.id)!.status === 'board' && a.units.find(x => x.id === g.from)!.status !== 'dead').toBe(false);
      if (u.auras.length < a.units.find(x => x.id === u.id)!.auras.length) lost++;
    }
  });
  expect(lost).toBeGreaterThan(0);
});
