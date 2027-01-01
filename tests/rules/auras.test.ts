import { describe, expect, test } from 'vitest';
import { AURAS, RULES, armed, moveOf, unitHas } from '../../src/engine/rules';
import { expected } from '../../src/engine/combat';
import { newGame, placeable, reduce } from '../../src/engine/game';
import { cleanTeam, LIMITS } from '../../src/data/storage';
import { priceIn } from '../../src/data/points';
import { BUILTIN } from '../../src/data/teams';
import type { Team } from '../../src/engine/types';
import { hold, rig, rule, scene, shoot, weapon, wounds } from '../helpers';

const at = (x: number, y: number) => ({ x, y });
const aura = (n: string, ...to: string[]) => [{ n, to }];
/** The first built-in team, whose first unit has this aura for these units of its own. */
const team = (n: string, ...friends: number[]): Team => {
  const t = structuredClone(BUILTIN[0]);
  for (const u of t.units) u.rules = [];
  t.units[0].auras = aura(n, ...friends.map(i => t.units[i].id));
  return t;
};

describe('auras', () => {
  rule('aura.gives', 'to its own unit and the friends that were picked, nobody else', v => {
    const s = newGame([team('Stealth', 2, 3), team('Fast', 1)], ['A', 'B'], 1);
    expect(s.units.filter(u => unitHas(u, 'Stealth')).map(u => u.id)).toEqual(['0-0', '0-2', '0-3']);
    expect(s.units.filter(u => unitHas(u, 'Fast')).map(u => u.id)).toEqual(['1-0', '1-1']);
    const greedy = team('Stealth', 1, 2, 3);
    expect(newGame([greedy, greedy], ['A', 'B'], 1).units.filter(u => u.owner === 0 && unitHas(u, 'Stealth'))).toHaveLength(1 + v.friends);
    expect(cleanTeam(greedy)!.units[0].auras![0].to).toHaveLength(v.friends);
  });
  rule('aura.gives', 'works like the rule itself', () => {
    const s = scene({ p: 0, at: at(10, 10), auras: aura('Fast', 'u1') }, { p: 0, at: at(20, 10) }, { p: 0, at: at(30, 10) }, { p: 1, at: at(10, 40) });
    expect(s.units.slice(0, 3).map(u => moveOf(u, 'rush'))).toEqual([16, 16, 12]);
    // Its target stands over 9" away, so a 4 misses.
    const far = { at: at(10, 24), tough: 6 };
    expect(wounds(shoot({}, { ...far, auras: aura('Stealth') }, [4]), 1)).toBe(0);
    expect(wounds(shoot({}, far, [4, 1]), 1)).toBe(1);
    const held = newGame([team('Scout', 1), team('Ambush', 1)], ['A', 'B'], 1);
    held.phase = 'scout';
    for (const u of held.units) u.status = 'reserve';
    expect(placeable(held, 0).map(u => u.id)).toEqual(['0-0', '0-1']);
    held.phase = 'ambush';
    expect(placeable(held, 1).map(u => u.id)).toEqual(['1-0', '1-1']);
  });
  rule('aura.gives', 'a weapon rule only in melee, or only when shooting', () => {
    const s = scene({ p: 0, at: at(10, 10), auras: aura('Bane in Melee', 'u1'), w: [weapon(24, 1), weapon(0, 1)] }, { p: 0, at: at(12, 10), w: [weapon(12, 1, 'Assault, Bane')] }, { p: 1, at: at(10, 18), rules: 'Regeneration', tough: 6 });
    const [u, , t] = s.units, [gun, blade] = u.def.weapons, o = { charging: false, hold: false };
    expect(armed(u, gun, false).rules).toEqual([]);
    expect(armed(u, blade, true).rules).toEqual([{ n: 'Bane' }]);
    expect(armed(s.units[1], s.units[1].def.weapons[0], true).rules).toHaveLength(2);
    const plain = { ...u, auras: [] };
    expect(expected(s, u, blade, 1, t, { ...o, melee: true })).toBeGreaterThan(1.4 * expected(s, plain, blade, 1, t, { ...o, melee: true }));
    expect(expected(s, u, gun, 1, t, { ...o, melee: false })).toBe(expected(s, plain, gun, 1, t, { ...o, melee: false }));
    // With Shred, a 1 to block costs two wounds.
    expect(wounds(shoot({ auras: aura('Shred when Shooting') }, {}, [4, 1]), 1)).toBe(2);
    expect(wounds(shoot({ auras: aura('Shred in Melee') }, {}, [4, 1]), 1)).toBe(1);
    // A solid wall in between: only Indirect reaches over it.
    const wall = (auras?: { n: string; to: string[] }[]) => () => shoot({ auras }, {}, [1], x => { x.terrain = [{ kind: 'block', x: 10, y: 14, hw: 4, hh: 0.5 }]; });
    expect(wall(aura('Indirect when Shooting'))).not.toThrow();
    expect(wall()).toThrow();
  });
  rule('aura.gives', 'Counter and Ravage in a melee', () => {
    const fight = (mine: string, theirs: string, dice: number[]) => {
      const s = scene({ p: 0, at: at(10, 10), tough: 6, ...(mine ? { auras: aura(mine) } : {}) }, { p: 1, at: at(10, 18), tough: 6, ...(theirs ? { auras: aura(theirs) } : {}) }, { p: 1, at: at(40, 40) });
      rig(...dice);
      return reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    };
    expect(fight('', 'Counter in Melee', [1, 1]).log.some(l => l.text === 'U1 counters')).toBe(true);
    expect(fight('', '', [1]).log.some(l => l.text === 'U1 counters')).toBe(false);
    expect(wounds(fight('Ravage', '', [6, 1]), 1)).toBe(1);
  });
  rule('aura.lost', 'by those on the board, when its owner is destroyed', () => {
    const s = scene({ p: 0, at: at(10, 10) }, { p: 1, at: at(10, 18), auras: aura('Fearless', 'u2', 'u3') }, { p: 1, at: at(40, 40) }, { p: 1, at: at(40, 30) }, { p: 1, at: at(30, 40), auras: aura('Fearless', 'u2') });
    s.units[3].status = 'reserve';
    const h = hold(s);
    rig(4, 1);
    const r = reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0);
    expect(r.units[1].status).toBe('dead');
    expect(r.log.some(l => l.text === 'U2 loses Fearless')).toBe(true);
    // In reserve it is kept, and so is the same rule from another aura.
    expect(r.units[3].auras).toHaveLength(1);
    expect(r.units[2].auras.map(a => a.from)).toEqual(['u4']);
    s.units[4].auras = []; s.units[2].auras.pop();
    const g = hold(s);
    rig(4, 1);
    expect(unitHas(reduce(g, { t: 'shoot', weapon: 0, target: 'u1' }, 0).units[2], 'Fearless')).toBe(false);
  });
});

test('every aura gives a rule that the game has', () => {
  for (const [n, g] of Object.entries(AURAS)) expect(RULES[g.n]?.on, n).toBe(g.on ? 'weapon' : 'unit');
});

test('auras from a file or another player are checked', () => {
  const t: any = team('Stealth', 1), id = t.units[0].id;
  t.units[0].auras = [{ n: 'Stealth', to: [id, t.units[1].id, t.units[1].id, 'nobody', 7, null] }, { n: 'Stealth', to: [] }, { n: 'constructor', to: [] }, null, { n: 'Fast' }, ...Object.keys(AURAS).slice(0, 9).map(n => ({ n, to: 'x' }))];
  const clean = cleanTeam(t)!.units[0].auras!;
  expect(clean.slice(0, 2)).toEqual([{ n: 'Stealth', to: [t.units[1].id] }, { n: 'Fast', to: [] }]);
  expect(clean).toHaveLength(LIMITS.auras);
  expect(cleanTeam(cleanTeam(t))).toEqual(cleanTeam(t));
  expect('auras' in cleanTeam(BUILTIN[0])!.units[0]).toBe(false);
});

test('everyone who gets a rule from an aura pays for it', () => {
  const t = team('Evasive', 1), none = team('Evasive', 1);
  delete none.units[0].auras;
  const more = t.units.map((u, i) => priceIn(t, u) - priceIn(none, none.units[i]));
  expect(more[0]).toBeGreaterThan(0);
  expect(more[1]).toBeGreaterThan(0);
  expect(more.slice(2).every(n => n === 0)).toBe(true);
  t.units[0].auras = aura('Shred in Melee');
  expect(priceIn(t, t.units[0])).toBeGreaterThanOrEqual(priceIn(none, none.units[0]));
});
