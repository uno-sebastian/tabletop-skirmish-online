import { describe, expect, test } from 'vitest';
import { newGame, reduce } from '../../src/engine/game';
import { baseRadius, moveLimit } from '../../src/engine/rules';
import { canSlide, canStand, chargePath, pathTo, reach, shift, type Path } from '../../src/engine/movement';
import { dist, formation, ptInside, visiblePoints } from '../../src/engine/geometry';
import { LANDMARKS, RUINS, STEP, landmark, solids, wallsOf } from '../../src/engine/terrain';
import { BUILTIN } from '../../src/data/teams';
import { canShoot, targetsFrom } from '../../src/engine/combat';
import { V, diceLeft, rig, rule, scene, slab, weapon, wounds, type Spec } from '../helpers';
import type { GameState, Pt, Terrain, Unit } from '../../src/engine/types';

const HERE = { x: 10, y: 10 };
const one = (terrain: Terrain[] = [], a: Partial<Spec> = {}) => {
  const s = scene({ p: 0, at: HERE, ...a }, { p: 1, at: { x: 40, y: 40 } });
  s.terrain = terrain;
  return s;
};
const can = (s: GameState, to: Pt, max: number) => pathTo(s, s.units[0], to, max);

/**
 * Checks a route without using the engine's own geometry: walks it in small steps and looks at
 * every model at every step. Returns what is wrong, or null.
 */
function walk(s: GameState, u: Unit, path: Path, max: number): string | null {
  if (!path.lanes) return walkOne(s, u, path, max);
  // One by one: every model has to get there by its own way, to its own place, and the longest way counts.
  const a = u.models[0], end = path.lanes[0].at(-1)!;
  let longest = 0;
  for (const [i, pts] of path.lanes.entries()) {
    const m = u.models[i], from = pts[0], to = pts.at(-1)!, len = pts.slice(1).reduce((n, q, k) => n + Math.hypot(q.x - pts[k].x, q.y - pts[k].y), 0);
    if (Math.hypot(from.x - m.x, from.y - m.y) > 0.001) return `model ${i} starts elsewhere`;
    if (Math.hypot(to.x - end.x - m.x + a.x, to.y - end.y - m.y + a.y) > 0.001) return `model ${i} ends out of formation`;
    longest = Math.max(longest, len);
    // What the others claim is only an upper limit for this one.
    const bad = walkOne(s, { ...u, models: [m] }, { ...path, pts, lanes: undefined }, max, true);
    if (bad) return `model ${i} ${bad}`;
  }
  return path.len < longest - 0.01 ? `claims ${path.len} but is ${longest}` : null;
}
function walkOne(s: GameState, u: Unit, path: Path, max: number, oneOfMany = false): string | null {
  const r = baseRadius(u.def), a = u.models[0], offs = u.models.map(m => ({ x: m.x - a.x, y: m.y - a.y }));
  const flying = u.def.rules.some(x => x.n === 'Flying'), strider = u.def.rules.some(x => x.n === 'Strider');
  // Height is paid model by model, but not for touching the very corner of something, and the slowest model sets the cost of each straight step.
  const level = (m: Pt) => Math.max(0, ...s.terrain.filter(t => t.kind === 'high' && Math.abs(m.x - t.x) <= t.hw && Math.abs(m.y - t.y) <= t.hh && Math.abs(m.x - t.x) - t.hw + Math.abs(m.y - t.y) - t.hh < -1e-6).map(t => t.h!));
  const free = V('special-move.jump').freeDrop;
  let len = 0, difficult = false, dangerous = false, climb = 0;
  for (let i = 1; i < path.pts.length; i++) {
    const p = path.pts[i - 1], q = path.pts[i], d = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(d / 0.05));
    len += d;
    if (!flying) climb += Math.max(...offs.map(o => {
      let sum = 0, h = level({ x: p.x + o.x, y: p.y + o.y }), ground = 0;
      const N = Math.max(1, Math.ceil(d / 0.01));
      for (let k = 1; k <= N; k++) {
        const now = level({ x: p.x + ((q.x - p.x) * k) / N + o.x, y: p.y + ((q.y - p.y) * k) / N + o.y });
        if (now > h) sum += now - h; else if (h - now > free) sum += h - now;
        h = now; ground++;
      }
      return ground ? sum : 0;
    }));
    for (let k = 0; k <= n; k++) for (const o of offs) {
      const m = { x: p.x + ((q.x - p.x) * k) / n + o.x, y: p.y + ((q.y - p.y) * k) / n + o.y };
      if (m.x < r - 0.01 || m.y < r - 0.01 || m.x > 48 - r + 0.01 || m.y > 48 - r + 0.01) return 'left the table';
      const last = i === path.pts.length - 1 && k === n;
      for (const t of [...s.terrain, ...s.terrain.flatMap(wallsOf)]) {
        const inside = t.round ? Math.hypot(m.x - t.x, m.y - t.y) < t.hw - 0.01 : Math.abs(m.x - t.x) < t.hw - 0.01 && Math.abs(m.y - t.y) < t.hh - 0.01;
        if (t.kind === 'block' && (!flying || last)) {
          const dx = Math.max(0, Math.abs(m.x - t.x) - t.hw), dy = Math.max(0, Math.abs(m.y - t.y) - t.hh);
          if ((t.round ? Math.hypot(m.x - t.x, m.y - t.y) - t.hw : Math.hypot(dx, dy)) < r - 0.01 - (oneOfMany && !last ? V('house.formation').brush : 0)) return 'went through a wall';
        }
        if (inside && (t.kind === 'woods' || t.kind === 'rubble')) difficult = true;
        if (inside && t.kind === 'mines') dangerous = true;
      }
      if (!flying || last) for (const e of s.units) if (e.id !== u.id && e.status === 'board') for (const f of e.models)
        if (Math.hypot(m.x - f.x, m.y - f.y) - r - baseRadius(e.def) < V('move.spacing').gap - 0.01) return `too close to ${e.id}`;
    }
  }
  if (path.jumps.length) return null; // Checked by the jump tests.
  // Grazing a corner can be missed when sampling, so only being too cheap is an error there.
  if (path.len < len + climb - 0.01 || (!oneOfMany && path.len > len + climb + 8)) return `claims ${path.len} but is ${len} plus ${climb} climbing`;
  // All of them are slowed down together.
  len = path.len;
  if (len > max + 0.01) return 'too long';
  if (!flying && !strider && difficult && len > V('terrain.difficult').max + 0.01) return 'too far through difficult ground';
  if (!flying && dangerous && !path.dangerous) return 'hides dangerous ground';
  return null;
}

describe('actions', () => {
  rule('action.hold', 'stays put', v => {
    const s = one();
    const after = reduce(s, { t: 'activate', unit: 'u0', action: 'hold' }, 0);
    expect(dist(after.units[0].models[0], HERE)).toBe(v.move);
  });
  for (const a of ['advance', 'rush'] as const) test(`${a} covers its exact distance`, () => {
    const v = V(`action.${a}`);
    const go = (d: number) => () => reduce(one(), { t: 'activate', unit: 'u0', action: a, to: { x: 10, y: 10 + d } }, 0);
    expect(go(v.move)).not.toThrow();
    expect(go(v.move + 0.05)).toThrow();
  });
  rule('action.advance', 'can shoot afterwards', () => {
    const s = scene({ p: 0, at: HERE }, { p: 1, at: { x: 10, y: 30 } });
    expect(reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10, y: 14 } }, 0).active?.stage).toBe('shoot');
  });
  rule('action.rush', 'cannot shoot afterwards', () => {
    const s = scene({ p: 0, at: HERE }, { p: 1, at: { x: 10, y: 30 } });
    expect(reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 10, y: 14 } }, 0).active).toBeNull();
  });
  rule('action.charge', 'measured base to base', v => {
    const at = (gap: number) => scene({ p: 0, at: HERE }, { p: 1, at: { x: 10, y: 11 + gap } });
    const s = at(v.move), t = at(v.move + 0.1);
    expect(chargePath(s, s.units[0], s.units[1], v.move)!.len).toBeCloseTo(v.move, 1);
    expect(chargePath(t, t.units[0], t.units[1], v.move)).toBeNull();
  });
  rule('special.Fast', 'longer moves', v => {
    const d = one([], { rules: 'Fast' }).units[0].def;
    expect([moveLimit(d, 'advance'), moveLimit(d, 'rush'), moveLimit(d, 'charge')])
      .toEqual([V('action.advance').move + v.advance, V('action.rush').move + v.rush, V('action.charge').move + v.rush]);
  });
  rule('special.Slow', 'shorter moves', v => {
    const d = one([], { rules: 'Slow' }).units[0].def;
    expect([moveLimit(d, 'advance'), moveLimit(d, 'rush'), moveLimit(d, 'charge')])
      .toEqual([V('action.advance').move - v.advance, V('action.rush').move - v.rush, V('action.charge').move - v.rush]);
  });
  rule('special.Immobile', 'only holds', () => {
    const s = scene({ p: 0, at: HERE, rules: 'Immobile' }, { p: 1, at: { x: 10, y: 14 } });
    for (const a of ['advance', 'rush'] as const) expect(() => reduce(s, { t: 'activate', unit: 'u0', action: a, to: HERE }, 0)).toThrow();
    expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0)).toThrow();
    expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'hold' }, 0)).not.toThrow();
  });
});

describe('spacing', () => {
  rule('move.spacing', 'cannot stop or pass within the gap, except to charge', v => {
    const s = scene({ p: 0, at: HERE }, { p: 1, at: { x: 10, y: 16 } }, { p: 0, at: { x: 16, y: 10 } });
    expect(can(s, { x: 10, y: 16 - 1 - v.gap }, 12)).not.toBeNull();
    expect(can(s, { x: 10, y: 16 - 1 - v.gap + 0.1 }, 12)).toBeNull();
    expect(can(s, { x: 16 - 1 - v.gap + 0.1, y: 10 }, 12)).toBeNull();
    const past = can(s, { x: 10, y: 19 }, 12)!;
    expect(past.len).toBeGreaterThan(9.05);
    expect(walk(s, s.units[0], past, 12)).toBeNull();
    expect(chargePath(s, s.units[0], s.units[1], 12)).not.toBeNull();
  });
  rule('move.coherency', 'every formation, whole or after losses', v => {
    for (const r of [0.5, 0.63, 0.98]) for (let n = 2; n <= 5; n++) {
      const m = formation(HERE, n, r);
      m.forEach((p, i) => {
        const gaps = m.filter((_, j) => j !== i).map(q => dist(p, q) - 2 * r);
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
        expect(Math.min(...gaps)).toBeLessThanOrEqual(v.link);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(v.spread);
      });
    }
  });
  describe('narrow gaps', () => {
    /** Two walls across the whole table with a gap between them, so that there is no way round. */
    const wall = (gap: number, x = 10.17): Terrain[] => {
      const a = x - gap / 2, b = 48 - x - gap / 2;
      return [slab('block', a / 2, 14, a / 2, 0.3), slab('block', 48 - b / 2, 14, b / 2, 0.3)];
    };
    const across = (s: GameState, max = 12) => reach(s, s.units[0], max).filter(p => p.y > 15);
    const sizes = [1, 3, 6].flatMap(tough => (tough === 6 ? [1] : [1, 2, 3, 4, 5]).map(n => ({ tough, n })));

    rule('house.formation', 'a unit of any size goes through a gap that one of its bases fits', v => {
      for (const { tough, n } of sizes) for (const x of [10.17, 10.25, 10.4]) {
        const r = baseRadius({ tough } as Unit['def']), what = `${n} with Tough(${tough}) at ${x}`;
        const s = one(wall(2 * r + 0.02, x), { n, tough }), u = s.units[0], there = across(s);
        expect(there.length, what).toBeGreaterThan(0);
        for (const to of there) {
          const p = can(s, to, 12);
          expect(p, what).not.toBeNull();
          expect(walk(s, u, p!, 12), `${what} to (${to.x}, ${to.y})`).toBeNull();
        }
        // Much less than a base is never enough.
        expect(across(one(wall(2 * (r - v.brush) - 0.02, x), { n, tough })), what).toEqual([]);
      }
    });
    rule('house.formation', 'the unit lines up again behind the gap, and the longest way counts', () => {
      const s = one(wall(1.4), { n: 5 }), u = s.units[0], to = { x: 10, y: 17.5 }, p = can(s, to, 12)!;
      expect(p.lanes).toHaveLength(5);
      const after = reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to }, 0).units[0];
      after.models.forEach((m, i) => expect(dist(m, { x: u.models[i].x, y: u.models[i].y + 7.5 })).toBeLessThan(1e-6));
      expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to }, 0)).toThrow();
      expect(can(s, to, p.len + 0.01)).not.toBeNull();
      // Straight ahead it is 7.5", but those at the sides have to come to the gap and go back.
      expect(p.len).toBeGreaterThan(7.7);
      expect(can(s, to, 7.7)).toBeNull();
    });
    rule('house.formation', 'a unit that has room stays in formation', () => {
      const s = one(wall(8), { n: 5 });
      expect(can(s, { x: 10, y: 17.5 }, 12)!.lanes).toBeUndefined();
    });
    rule('house.formation', 'it also charges through a gap', v => {
      for (const { tough, n } of sizes) {
        const s = scene({ p: 0, at: HERE, n, tough }, { p: 1, at: { x: 10, y: 18 } }), r = baseRadius({ tough } as Unit['def']);
        s.terrain = wall(2 * r + 0.02);
        const p = chargePath(s, s.units[0], s.units[1], 12);
        expect(p, `${n} with Tough(${tough})`).not.toBeNull();
        const ends = p!.lanes?.map(l => l.at(-1)!) ?? [p!.pts.at(-1)!];
        expect(Math.min(...ends.map(e => dist(e, { x: 10, y: 18 }))) - r - 0.5).toBeLessThan(0.1);
        s.terrain = wall(2 * (r - v.brush) - 0.02);
        expect(chargePath(s, s.units[0], s.units[1], 12)).toBeNull();
      }
    });
    rule('house.formation', 'between woods and a wall without touching the woods', () => {
      const s = one([wall(1.4)[0], { kind: 'woods', x: 14, y: 14, hw: 3, hh: 3, round: true }], { n: 5 }), p = can(s, { x: 10, y: 19 }, 12)!;
      expect(p.difficult).toBe(false);
      expect(p.len).toBeGreaterThan(V('terrain.difficult').max);
      expect(walk(s, s.units[0], p, 12)).toBeNull();
    });
    rule('move.spacing', 'still holds for every model that goes one by one', v => {
      const pair = (gap: number) => scene({ p: 0, at: HERE, n: 5 }, { p: 1, at: { x: 10 - 0.5 - gap / 2, y: 14 } }, { p: 1, at: { x: 10 + 0.5 + gap / 2, y: 14 } });
      const s = pair(2 * v.gap + 1.1), t = pair(2 * v.gap + 0.9);
      for (const x of [s, t]) x.terrain = [slab('block', 3, 14, 3, 0.3), slab('block', 31, 14, 17, 0.3)];
      expect(walk(s, s.units[0], can(s, { x: 10, y: 18 }, 12)!, 12)).toBeNull();
      expect(can(t, { x: 10, y: 18 }, 12)).toBeNull();
    });
  });
});

describe('terrain', () => {
  rule('house.ruin-walls', 'walls stop movement and sight, and gaps in them do not', v => {
    expect(STEP - v.wallAboveFloor).toBeCloseTo(0.13, 5); // The floorboards.
    // A wall runs down the whole right side of this one, and the left side is open.
    const ruin = (turn: number): Terrain => ({ kind: 'ruin', x: 24, y: 24, hw: turn % 2 ? RUINS['ruin-d'][1] : RUINS['ruin-d'][0], hh: turn % 2 ? RUINS['ruin-d'][0] : RUINS['ruin-d'][1], art: 'ruin-d', turn });
    // Unturned, the wall stands between +x and the middle. Each quarter turn moves it on: +x, -y, -x, +y.
    const outside = [{ x: 29, y: 24 }, { x: 24, y: 19 }, { x: 19, y: 24 }, { x: 24, y: 29 }];
    for (let turn = 0; turn < 4; turn++) {
      const s = one([ruin(turn)], { at: { x: 24, y: 24 } }), out = outside[turn], open = outside[(turn + 2) % 4], from = s.units[0].models[0];
      expect(can(s, open, 6)!.len).toBeCloseTo(5, 1);
      expect(can(s, out, 16)!.len).toBeGreaterThan(6);
      expect(walk(s, s.units[0], can(s, out, 16)!, 16)).toBeNull();
      expect(visiblePoints(from, open, 0.5, s.terrain)).toBe(5);
      expect(visiblePoints(from, out, 0.5, s.terrain)).toBeLessThan(3);
      // Without its model a ruin is only an area of cover.
      s.terrain = [{ ...s.terrain[0], art: undefined }];
      expect(can(s, out, 6)!.len).toBeCloseTo(5, 1);
    }
    // Short moves can't hop over a wall either.
    const s = one([ruin(0)], { at: { x: 24, y: 24 } }), wall = wallsOf(s.terrain[0]).find(w => Math.abs(w.y - 24) <= w.hh)!;
    expect(canSlide(s, s.units[0], { x: wall.x + wall.hw + 0.6, y: 24 }, 3, false)).toBe(false);
    expect(canSlide(s, s.units[0], { x: 23, y: 24 }, 3, false)).toBe(true);
  });
  test('no ruin traps a unit', () => {
    for (const [art, [hw, hh]] of Object.entries(RUINS)) for (const [n, tough] of [[1, 1], [3, 1], [1, 6]]) {
      const s = one([{ kind: 'ruin', x: 24, y: 24, hw, hh, art, turn: 0 }], { at: { x: 15, y: 24 }, n, tough }), u = s.units[0];
      const free = new Set(reach(s, u, 32).map(p => `${p.x},${p.y}`));
      for (let x = 18; x <= 30; x += 0.5) for (let y = 18; y <= 30; y += 0.5) if (canStand(s, u, { x, y })) expect(free.has(`${x},${y}`), `${art} at ${x},${y}`).toBe(true);
    }
  });
  test('made-up ruins from another player have no walls', () => {
    for (const art of ['constructor', '__proto__', '', 'x']) expect(solids([{ kind: 'ruin', x: 9, y: 9, hw: 2, hh: 2, art }])).toEqual([]);
  });
  rule('house.solid', 'routes go around walls and pay for it', () => {
    const s = one([slab('block', 10, 14, 3, 0.75)]);
    const p = can(s, { x: 10, y: 17 }, 12)!;
    expect(p.len).toBeGreaterThan(8);
    expect(walk(s, s.units[0], p, 12)).toBeNull();
    expect(can(s, { x: 10, y: 14 }, 12)).toBeNull();
    expect(can(s, { x: 10, y: 17 }, 8)).toBeNull();
  });
  rule('house.solid', 'nobody enters a landmark, and the way around every one is open', () => {
    for (const art of Object.keys(LANDMARKS)) for (const turn of [0, 1]) {
      const t = landmark(art, 10, 14, turn), s = one([t]);
      for (const [x, y] of [[0, 0], [t.hw, 0], [0, -t.hh]]) { expect(can(s, { x: 10 + x, y: 14 + y }, 20), art).toBeNull(); expect(canStand(s, s.units[0], { x: 10 + x, y: 14 + y }), art).toBe(false); }
      const p = can(s, { x: 10, y: 19 }, 20)!;
      expect(p.len, art).toBeGreaterThan(9);
      for (const q of p.pts) expect(ptInside(q, t), art).toBe(false);
    }
  });
  for (const kind of ['rubble', 'woods'] as const) rule('terrain.difficult', `${kind} caps the whole move`, v => {
    const s = one([slab(kind, 10, 13, 40, 1)]);
    expect(can(s, { x: 10, y: 10 + v.max }, 12)!.difficult).toBe(true);
    expect(can(s, { x: 10, y: 10 + v.max + 0.1 }, 12)).toBeNull();
  });
  rule('terrain.difficult', 'also when starting in it, but not when walking round', v => {
    const inside = one([slab('rubble', 10, 10, 2, 2)]);
    expect(can(inside, { x: 10, y: 10 + v.max + 0.1 }, 12)).toBeNull();
    const beside = one([slab('rubble', 10, 14, 1.5, 1)]);
    const p = can(beside, { x: 10, y: 18 }, 12)!;
    expect(p.difficult).toBe(false);
    expect(p.len).toBeGreaterThan(8);
  });
  rule('terrain.difficult', 'charges are capped too', v => {
    const s = scene({ p: 0, at: HERE }, { p: 1, at: { x: 10, y: 11 + v.max + 1 } });
    s.terrain = [slab('rubble', 10, 13, 40, 1)];
    expect(chargePath(s, s.units[0], s.units[1], 12)).toBeNull();
  });
  rule('terrain.dangerous', 'one die per remaining wound', v => {
    const s = one([slab('mines', 10, 13, 40, 1)], { n: 2, tough: 3 });
    s.units[0].models[1].w = 1;
    rig(v.woundOn, 2, 3, 4, 5);
    const m = reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 10, y: 18 } }, 0);
    expect(diceLeft()).toBe(0);
    expect(wounds(m, 0)).toBe(2);
  });
  rule('terrain.dangerous', 'also when activating in it without moving', v => {
    const s = one([slab('mines', 10, 10, 2, 2)]);
    rig(v.woundOn);
    expect(reduce(s, { t: 'activate', unit: 'u0', action: 'hold' }, 0).units[0].status).toBe('dead');
  });
  rule('house.centre', 'clipping the edge with a base is free', () => {
    const s = one([slab('rubble', 13, 14, 2.6, 2)]);
    expect(can(s, { x: 10, y: 20 }, 12)!.difficult).toBe(false);
  });
  rule('special.Strider', 'ignores difficult but not dangerous ground', () => {
    const s = one([slab('rubble', 10, 14, 40, 1)], { rules: 'Strider' });
    expect(can(s, { x: 10, y: 22 }, 12)).toMatchObject({ difficult: false });
    const m = one([slab('mines', 10, 14, 40, 1)], { rules: 'Strider' });
    expect(can(m, { x: 10, y: 22 }, 12)!.dangerous).toBe(true);
  });
  rule('special.Flying', 'crosses everything but must land somewhere legal', () => {
    const s = one([slab('block', 10, 13, 8, 0.75), slab('rubble', 10, 15, 40, 0.5), slab('mines', 10, 17, 40, 0.5)], { rules: 'Flying' });
    expect(can(s, { x: 10, y: 22 }, 12)).toMatchObject({ difficult: false, dangerous: false });
    expect(can(s, { x: 10, y: 13 }, 12)).toBeNull();
    const over = scene({ p: 0, at: HERE, rules: 'Flying' }, { p: 1, at: { x: 10, y: 14 }, n: 3 });
    expect(can(over, { x: 10, y: 20 }, 12)!.len).toBeCloseTo(10);
  });
});

test('a spot offered on the coarse grid is never refused (found by simulation)', () => {
  const s = scene({ p: 0, at: { x: 14.5, y: 10 }, n: 3 }, { p: 0, at: { x: 11, y: 10 }, n: 3 });
  s.terrain = [slab('block', 19, 11.5, 3, 0.75)];
  const u = s.units[0], nodes = reach(s, u, 6, 'any', 1);
  expect(nodes.some(n => n.x === 16 && n.y === 15)).toBe(true);
  for (const n of nodes) expect(pathTo(s, u, n, 6), `(${n.x}, ${n.y})`).not.toBeNull();
});

test('a spot past two jumps in a row is not offered if it would be refused', () => {
  const s = scene({ p: 0, at: { x: 18, y: 14 } }, { p: 1, at: { x: 46, y: 46 } });
  s.terrain = newGame([BUILTIN[0], BUILTIN[0]], ['A', 'B'], 62).terrain;
  for (const n of reach(s, s.units[0], 12).filter(k => Math.hypot(k.x - 18, k.y - 14) > 15)) expect(pathTo(s, s.units[0], n, 12), `(${n.x}, ${n.y})`).not.toBeNull();
});

// Generated boards: every offered destination must survive the independent check above.
describe.each([['one small base', {}], ['group of five', { n: 5 }], ['large base', { tough: 6 }], ['Strider', { rules: 'Strider', n: 3 }], ['Flying', { rules: 'Flying' }]] as [string, Partial<Spec>][])('random boards: %s', (_, spec) => {
  test.each([1, 2, 3, 4])('board %i', seed => {
    const s = scene({ p: 0, at: HERE, ...spec }, { p: 1, at: { x: 24, y: 24 }, n: 3 }, { p: 0, at: { x: 30, y: 20 }, tough: 6 });
    s.terrain = newGame([BUILTIN[0], BUILTIN[0]], ['A', 'B'], seed * 31).terrain;
    const u = s.units[0];
    let checked = 0;
    for (let i = 0; i < 40 && checked < 3; i++) {
      const to = { x: 4 + ((i * 13 + seed * 7) % 40), y: 4 + ((i * 17 + seed * 5) % 40) };
      if (!canStand(s, u, to)) continue;
      shift(u, to);
      checked++;
      // Both grids: players see the fine one, AIs use the coarse one.
      for (const [max, step] of [[6, 0.5], [12, 0.5], [6, 1]]) {
        // Nodes at the very end of the move are where the two grids can disagree.
        const nodes = reach(s, u, max, 'any', step).sort((a, b) => b.g - a.g);
        for (let k = 0; k < nodes.length; k += step === 1 && k < 25 ? 1 : Math.ceil(nodes.length / 12)) {
          const p = pathTo(s, u, nodes[k], max);
          expect(p, `offered (${nodes[k].x}, ${nodes[k].y}) but no route`).not.toBeNull();
          expect(walk(s, u, p!, max), `${JSON.stringify(to)} to (${nodes[k].x}, ${nodes[k].y})`).toBeNull();
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('planning a move', () => {
  rule('action.advance', 'the targets shown for a spot are the ones there are after moving there', () => {
    const s = scene({ p: 0, at: { x: 24, y: 30 }, w: [weapon(12, 1)] }, { p: 1, at: { x: 24, y: 16 } }, { p: 1, at: { x: 40, y: 30 } });
    const u = s.units[0], here = { x: 24, y: 30 }, up = { x: 24, y: 26 };
    expect(targetsFrom(s, u, here, 'advance')).toEqual([]);
    expect(targetsFrom(s, u, up, 'advance')).toEqual([s.units[1].id]);
    expect(targetsFrom(s, u, up, 'rush')).toEqual([]);
    const after = reduce(s, { t: 'activate', unit: u.id, action: 'advance', to: up }, 0);
    expect(after.units.filter(t => canShoot(after, after.units[0], 0, t)).map(t => t.id)).toEqual([s.units[1].id]);
    expect(s.units[0].models[0]).toMatchObject(here);
  });
});
