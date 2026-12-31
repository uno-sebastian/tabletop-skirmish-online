import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { actor, newGame, reduce } from '../../src/engine/game';
import { MAPS, mapOf } from '../../src/engine/maps';
import { canPlaceObjective, canStand } from '../../src/engine/movement';
import { isContainer } from '../../src/engine/terrain';
import { BOARD, type Pt } from '../../src/engine/types';
import { referee } from '../ai/referee';

test('a game remembers its map, and an unknown one becomes random', () => {
  const start = (map?: string) => newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 5, null, map);
  for (const m of MAPS) expect(start(m.id).map).toBe(m.id);
  expect(start().map).toBe('random');
  expect(start('toString').map).toBe('random');
  expect(mapOf({})).toBe(MAPS[0]);
  // Games must not share pieces, or one could change another.
  expect(start('yard').terrain[0]).not.toBe(start('yard').terrain[0]);
  expect(start('yard').terrain).toEqual(newGame([BUILTIN[1], BUILTIN[2]], ['A', 'B'], 77, null, 'yard').terrain);
});

describe.each(MAPS.filter(m => m.id !== 'random').map(m => [m.name, m] as const))('%s', (_, m) => {
  const all = m.build({ rng: 1 });
  test('pieces are on the board and keep their distance', () => {
    all.forEach((t, i) => {
      expect(Math.min(t.x - t.hw, t.y - t.hh, BOARD - t.x - t.hw, BOARD - t.y - t.hh), JSON.stringify(t)).toBeGreaterThanOrEqual(1);
      for (const o of all.slice(i + 1)) {
        const gap = Math.max(Math.abs(t.x - o.x) - t.hw - o.hw, Math.abs(t.y - o.y) - t.hh - o.hh);
        // Storeys of one building touch, but never overlap.
        if (t.art === 'storey' && o.art === 'storey' && Math.abs(gap) < 1e-9) continue;
        expect(gap, `${JSON.stringify(t)} and ${JSON.stringify(o)}`).toBeGreaterThanOrEqual(isContainer(t) || isContainer(o) ? 2 : 1);
      }
    });
  });
  test('every storey can be reached from the one below it', () => {
    for (const t of all) if (t.h && t.h > 4) expect(all.some(o => o.kind === 'high' && t.h! - o.h! === 2 && o.h! >= 2
      && Math.abs(Math.max(Math.abs(t.x - o.x) - t.hw - o.hw, Math.abs(t.y - o.y) - t.hh - o.hh)) < 1e-9), JSON.stringify(t)).toBe(true);
  });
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
  test('there is always room for every objective', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], seed, null, m.id);
      for (let n = 0; n < 5; n++) {
        const free: Pt[] = [];
        for (let x = 1; x < BOARD; x++) for (let y = 12; y <= 36; y++) if (canPlaceObjective(s, { x, y })) free.push({ x, y });
        expect(free.length, `objective ${n + 1}`).toBeGreaterThan(0);
        s.objectives.push({ ...free[(seed * 7919 + n * 104729) % free.length], owner: null });
      }
    }
  });
  test('the largest base can walk from edge to edge', () => {
    const s = newGame([BUILTIN[1], BUILTIN[1]], ['A', 'B'], 1, null, m.id), u = s.units.reduce((a, b) => (b.def.tough > a.def.tough ? b : a));
    u.status = 'board'; u.models = [{ x: 24, y: 46, w: 0 }];
    const key = (p: Pt) => `${p.x} ${p.y}`, open: Pt[] = [], seen = new Set<string>();
    for (let x = 1.5; x < 47; x += 0.5) if (canStand(s, u, { x, y: 46 })) { open.push({ x, y: 46 }); seen.add(key({ x, y: 46 })); }
    // On the ground only, so nothing depends on climbing.
    const flat = (p: Pt) => !s.terrain.some(t => t.kind === 'high' && Math.abs(p.x - t.x) < t.hw + 1 && Math.abs(p.y - t.y) < t.hh + 1);
    for (const p of open) for (const [dx, dy] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
      const q = { x: p.x + dx, y: p.y + dy };
      if (!seen.has(key(q)) && canStand(s, u, q) && flat(q)) { seen.add(key(q)); open.push(q); }
    }
    expect(open.some(p => p.y <= 2.5)).toBe(true);
  });
  test.each([[0, 1], [1, 0]])('refereed game, AI %i against %i', (a, b) => {
    const r = playMatch([AIS[a], AIS[b]], [BUILTIN[a + 1], BUILTIN[b]], 41 + a, referee, m.id);
    expect(r.score[0] + r.score[1]).toBeLessThanOrEqual(5);
  });
});
