import { expect, test } from 'vitest';
import { BUILTIN } from '../../src/data/teams';
import { rulesOf } from '../../src/ui/cards';

test('the card of a unit explains each of its rules once', () => {
  for (const t of BUILTIN) for (const d of t.units) {
    const names = new Set([...d.rules, ...d.weapons.flatMap(w => w.rules)].map(r => r.n)), told = rulesOf(d);
    expect(told, d.name).toHaveLength(names.size);
    for (const r of told) expect(r.text.length).toBeGreaterThan(10);
  }
  const d = structuredClone(BUILTIN[0].units[0]);
  d.rules = [{ n: '<b>made up</b>' }];
  d.weapons = [1, 2].map(v => ({ ...d.weapons[0], rules: [{ n: 'AP', v }] }));
  expect(rulesOf(d).map(r => r.title)).toEqual(['AP(X)']);
});
