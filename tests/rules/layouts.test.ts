import { expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { BUILTIN } from '../../src/data/teams';
import { actor, newGame, reduce } from '../../src/engine/game';
import { dist } from '../../src/engine/geometry';
import { LAYOUTS, betweenZones, layoutOf, outOfZone, zonesOf } from '../../src/engine/layouts';
import { MAPS } from '../../src/engine/maps';
import { canDeploy } from '../../src/engine/movement';
import { baseRadius } from '../../src/engine/rules';
import { solids } from '../../src/engine/terrain';
import { BOARD, type GameState, type Player, type Pt } from '../../src/engine/types';
import { rule } from '../helpers';

const start = (layout: string, map = 'yard', seed = 5, a = 0, b = 2, ask = false) => newGame([BUILTIN[a], BUILTIN[b]], ['A', 'B'], seed, null, map, null, ask, layout);
const grid: Pt[] = [];
for (let x = 0.5; x < BOARD; x++) for (let y = 0.5; y < BOARD; y++) grid.push({ x, y });
const size = (s: GameState, p: Player) => grid.filter(q => outOfZone(s, p, q) < 0).length;

test('a game remembers its layout, and an unknown one becomes the standard one', () => {
  for (const l of LAYOUTS) expect(start(l.id).layout).toBe(l.id);
  for (const id of ['toString', '', 'x']) expect(start(id).layout).toBe('standard');
  expect(layoutOf({})).toBe(LAYOUTS[0]);
});

test('distances to a zone are right for every shape', () => {
  const at = (layout: string, p: Player, x: number, y: number) => outOfZone({ layout, swapped: false }, p, { x, y });
  expect(at('standard', 0, 1, 40)).toBeCloseTo(-4); expect(at('standard', 0, 47, 30)).toBeCloseTo(6); expect(at('standard', 1, 5, 10)).toBeCloseTo(-2);
  expect(at('spearhead', 0, 6, 40)).toBeCloseTo(2); expect(at('spearhead', 0, 24, 40)).toBeCloseTo(-4); expect(at('spearhead', 0, 6, 45)).toBeCloseTo(-3);
  expect(at('corners', 0, 24, 47)).toBeCloseTo(Math.SQRT1_2); expect(at('corners', 1, 2, 2)).toBeCloseTo(-20 * Math.SQRT1_2);
  // The circle in the middle belongs to nobody.
  expect(at('quarters', 0, 15, 33)).toBeCloseTo(12 - Math.hypot(9, 9), 1); expect(at('quarters', 0, 20, 28)).toBeCloseTo(12 - Math.hypot(4, 4), 1);
  expect(at('far', 0, 24, 41)).toBeCloseTo(1); expect(at('cornered', 1, 42, 30)).toBeCloseTo(-6);
});

rule('house.layouts', 'zones are equally large and never overlap, except where the dice give out an uneven pair', () => {
  for (const l of LAYOUTS) for (const swapped of [false, true]) {
    const s = { layout: l.id, swapped } as GameState;
    for (const q of grid) expect(outOfZone(s, 0, q) < 0 && outOfZone(s, 1, q) < 0, l.name).toBe(false);
    const [a, b] = [size(s, 0), size(s, 1)];
    if (l.uneven) expect(a > b).toBe(swapped); else expect(Math.abs(a - b), l.name).toBeLessThan(20);
    expect(zonesOf(s).flat().flat().every(p => p.x >= 0 && p.y >= 0 && p.x <= BOARD && p.y <= BOARD)).toBe(true);
  }
  const who = new Set(Array.from({ length: 30 }, (_, i) => start('cornered', 'yard', i * 7919).swapped));
  expect(who.size).toBe(2);
});

rule('house.layouts', 'fixed objectives lie close to their place, on free ground, and the rest are placed outside the zones', v => {
  for (const m of MAPS) for (const l of LAYOUTS) for (const seed of [1, 7919]) {
    let s = start(l.id, m.id, seed);
    expect(s.objectives.length).toBe(l.fixed.length);
    if (l.total) expect(s.objectivesTotal).toBe(l.total);
    s.objectives.forEach((o, i) => {
      expect(dist(o, l.fixed[i]), `${m.name}, ${l.name}`).toBeLessThan(6);
      for (const t of solids(s.terrain)) expect(Math.abs(o.x - t.x) < t.hw && Math.abs(o.y - t.y) < t.hh).toBe(false);
    });
    while (s.phase === 'objectives') {
      s = reduce(s, AIS[0].choose(s), actor(s));
      const last = s.objectives.at(-1)!;
      expect(betweenZones(s, last)).toBeGreaterThan(0);
      for (const o of s.objectives.slice(0, -1)) expect(dist(o, last)).toBeGreaterThan(v.apart);
    }
    expect(s.phase).toBe('deploy');
    expect(s.objectives.length).toBe(s.objectivesTotal);
  }
});

test('only the layouts without a number of their own ask how many objectives there are', () => {
  for (const l of LAYOUTS) {
    const s = start(l.id, 'yard', 5, 0, 2, true);
    expect(s.objectivesTotal).toBe(l.total ?? 0);
    expect(s.phase).toBe(l.total === l.fixed.length ? 'deploy' : 'objectives');
  }
});

rule('house.layouts', 'units deploy with their whole base in their zone, and Scouts up to 9" beyond it', v => {
  for (const l of LAYOUTS) {
    const s = start(l.id, 'yard', 3);
    s.terrain = [];
    const u = { ...s.units[0], def: { ...s.units[0].def, models: 1 } }, r = baseRadius(u.def);
    for (const [phase, beyond] of [['deploy', 0], ['scout', v.scout]] as const) {
      s.phase = phase;
      for (const q of grid) if (q.x > 1 && q.y > 1 && q.x < 47 && q.y < 47) expect(canDeploy(s, u, q), `${l.name} ${phase} ${q.x} ${q.y}`).toBe(outOfZone(s, 0, q) + r <= beyond + 1e-6);
    }
  }
});

/** Lets an AI deploy both teams. */
function deploy(s: GameState, ai: typeof AIS[number]): GameState {
  while (s.phase !== 'play' && s.phase !== 'over') {
    s = reduce(s, ai.choose(s), actor(s));
    if (s.phase === 'deploy') for (const u of s.units) for (const q of u.models) expect(outOfZone(s, u.owner, q), u.def.name).toBeLessThanOrEqual(-baseRadius(u.def) + 1e-6);
  }
  expect(s.round).toBe(1);
  return s;
}
test.each(LAYOUTS.map((l, n) => [l.name, l, n] as const))('teams deploy on every map: %s', (_, l, n) => {
  for (const [i, m] of MAPS.entries()) deploy(start(l.id, m.id, (i * 31 + n) * 7919 + 1, (i + n) % BUILTIN.length, (i * 2 + n + 1) % BUILTIN.length), AIS[(i + n) % AIS.length]);
});

rule('house.no-room', 'a unit that fits nowhere waits for the Scouts, and no other does', v => {
  let s = start('far', 'yard');
  const plain = (p: Player) => s.units.find(x => x.owner === p && !x.def.rules.some(r => ['Scout', 'Ambush', 'Infiltrate'].includes(r.n)))!;
  s.phase = 'deploy'; s.turn = s.first = 0;
  expect(() => reduce(s, { t: 'reserve', unit: plain(0).id }, 0)).toThrow('room');
  // Something solid fills all of player 1's zone.
  s.terrain = [{ kind: 'block', x: 24, y: 45, hw: 24, hh: 3, h: 3 }];
  for (const ai of AIS) {
    let g = s;
    while (g.phase === 'deploy') g = reduce(g, ai.choose(g), actor(g));
    expect(g.units.filter(u => u.owner === 0).every(u => u.status === 'reserve'), ai.name).toBe(true);
    expect(g.units.some(u => u.owner === 1 && u.late)).toBe(false);
    while (g.phase === 'scout') g = reduce(g, ai.choose(g), actor(g));
    const down = g.units.filter(u => u.owner === 0 && u.status === 'board');
    expect(down.length, ai.name).toBeGreaterThan(0);
    for (const u of down) { expect(u.late).toBeUndefined(); for (const q of u.models) expect(outOfZone(g, 0, q) + baseRadius(u.def)).toBeLessThanOrEqual(v.beyond + 1e-6); }
  }
});
