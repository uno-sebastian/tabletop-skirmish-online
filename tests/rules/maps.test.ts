import { describe, expect, test } from 'vitest';
import { BUILTIN } from '../../src/data/teams';
import { newGame } from '../../src/engine/game';
import { isHouse } from '../../src/engine/buildings';
import { MAPS, mapOf } from '../../src/engine/maps';
import { canPlaceObjective, canStand } from '../../src/engine/movement';
import { TOMB, isContainer, isLoft, wallsOf } from '../../src/engine/terrain';
import { BOARD, type Pt, type Terrain } from '../../src/engine/types';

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
  const all = m.build({ rng: 1 }), body = (t: Terrain) => (t.kind === 'ruin' ? wallsOf(t) : [t]), tight = m.id.startsWith('city') || m.id === 'tomb';
  test('pieces are on the board and keep their distance', () => {
    all.forEach((t, i) => {
      expect(Math.min(t.x - t.hw, t.y - t.hh, BOARD - t.x - t.hw, BOARD - t.y - t.hh), JSON.stringify(t)).toBeGreaterThanOrEqual(tight ? -1e-9 : 1);
      for (const o of all.slice(i + 1)) {
        const gap = Math.max(Math.abs(t.x - o.x) - t.hw - o.hw, Math.abs(t.y - o.y) - t.hh - o.hh);
        // Storeys of one building touch, but never overlap.
        if (isHouse(t) && isHouse(o) && Math.abs(gap) < 1e-9) continue;
        // The floors of a ruined building lie right between its walls.
        if (isLoft(o) && t.kind === 'ruin' && Math.abs(t.x - o.x) < t.hw && Math.abs(t.y - o.y) < t.hh) { expect(Math.min(...wallsOf(t).map(w => Math.max(Math.abs(w.x - o.x) - w.hw - o.hw, Math.abs(w.y - o.y) - w.hh - o.hh)))).toBeGreaterThan(-1e-6); continue; }
        // The layouts we copied stand closer, also in the open side of a ruin, and the walls of the tomb meet.
        if (tight) { if (t.art !== TOMB || o.art !== TOMB) expect(Math.min(...body(t).flatMap(a => body(o).map(b => Math.max(Math.abs(a.x - b.x) - a.hw - b.hw, Math.abs(a.y - b.y) - a.hh - b.hh)))), `${JSON.stringify(t)} and ${JSON.stringify(o)}`).toBeGreaterThanOrEqual(0); continue; }
        expect(gap, `${JSON.stringify(t)} and ${JSON.stringify(o)}`).toBeGreaterThanOrEqual(isContainer(t) || isContainer(o) ? 2 : 1);
      }
    });
  });
  test('every storey can be reached from the one below it', () => {
    for (const t of all) if (t.kind === 'high' && t.h && t.h > 4 && !isLoft(t)) expect(all.some(o => o.kind === 'high' && t.h! - o.h! === 2 && o.h! >= 2
      && Math.abs(Math.max(Math.abs(t.x - o.x) - t.hw - o.hw, Math.abs(t.y - o.y) - t.hh - o.hh)) < 1e-9), JSON.stringify(t)).toBe(true);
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
});
