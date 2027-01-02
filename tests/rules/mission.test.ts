import { MAPS } from '../../src/engine/maps';
import { wallsOf } from '../../src/engine/terrain';
import type { Terrain } from '../../src/engine/types';
import { describe, expect } from 'vitest';
import { newGame, placeable, reduce, actor } from '../../src/engine/game';
import { canDeploy, canPlaceObjective } from '../../src/engine/movement';
import { teamWarnings } from '../../src/data/storage';
import { BUILTIN } from '../../src/data/teams';
import { official } from '../../src/ai/official';
import { BOARD, ZONE, type GameState, type Team, type UnitDef } from '../../src/engine/types';
import { V, hold, rig, rule, scene, weapon } from '../helpers';

const fresh = (seed: number) => newGame([BUILTIN[0], BUILTIN[2]], ['A', 'B'], seed);
const idle = { w: [] };
/** Both sides idle, so the round ends. */
const endRound = (s: GameState) => hold(hold(s), 'u1', 1);
const rivals = (gapA: number, gapB: number, owner: 0 | 1 | null = null) => {
  const s = scene({ p: 0, at: { x: 20 - 0.5 - gapA, y: 20 }, ...idle }, { p: 1, at: { x: 20 + 0.5 + gapB, y: 20 }, ...idle });
  s.objectives = [{ x: 20, y: 20, owner }];
  return s;
};

describe('setting up', () => {
  rule('setup.board', 'size, terrain count and distance between zones', v => {
    expect(BOARD).toBe(v.size);
    expect(BOARD - 2 * ZONE).toBeGreaterThanOrEqual(v.minGap);
    for (let i = 0; i < 40; i++) expect(fresh(i).terrain.length).toBeGreaterThanOrEqual(v.terrain);
    for (const m of MAPS) expect(m.build({ rng: 1 }).length, m.name).toBeGreaterThanOrEqual(v.terrain);
  });
  rule('house.mirrored-board', 'every map is symmetric, walls included, or lies either way round', () => {
    for (const m of MAPS) {
      if (m.id.startsWith('city')) {
        const ways = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(m.build({ rng: i * 7919 }).map(t => [t.x, t.y]))));
        expect(ways.size, m.name).toBe(2);
        const [a, b] = [...ways].map(w => JSON.parse(w) as [number, number][]);
        a.forEach(([x, y], i) => { expect(x + b[i][0]).toBeCloseTo(BOARD, 9); expect(y + b[i][1]).toBeCloseTo(BOARD, 9); });
        continue;
      }
      const all = m.build({ rng: 9 }), near = (a: number, b: number) => Math.abs(a + b - BOARD) < 1e-9;
      const twins = (list: Terrain[]) => { for (const t of list) expect(list.some(o => o.kind === t.kind && o.h === t.h && near(o.x, t.x) && near(o.y, t.y) && Math.abs(o.hw - t.hw) + Math.abs(o.hh - t.hh) < 1e-9), `${m.name} ${JSON.stringify(t)}`).toBe(true); };
      twins(all);
      twins(all.flatMap(wallsOf));
    }
  });
  rule('mission.objectives', 'count, zone and spacing', v => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => fresh(i).objectivesTotal));
    expect([...seen].sort()).toEqual(Array.from({ length: v.dieSize }, (_, i) => i + 1 + v.plus));
    const s = scene();
    expect(canPlaceObjective(s, { x: 24, y: ZONE - 1 })).toBe(false);
    expect(canPlaceObjective(s, { x: 24, y: BOARD - ZONE + 1 })).toBe(false);
    s.objectives = [{ x: 24, y: 24, owner: null }];
    expect(canPlaceObjective(s, { x: 24 + v.apart, y: 24 })).toBe(false);
    expect(canPlaceObjective(s, { x: 24 + v.apart + 0.1, y: 24 })).toBe(true);
  });
  rule('setup.deployment', 'inside your own zone, alternating', v => {
    const s = scene({ p: 0, at: { x: 1, y: 1 } }, { p: 1, at: { x: 1, y: 1 } });
    s.phase = 'deploy';
    s.units.forEach(u => { u.status = 'waiting'; u.models = []; });
    const [a, b] = s.units;
    expect(canDeploy(s, a, { x: 24, y: BOARD - v.depth + 0.5 })).toBe(true);
    expect(canDeploy(s, a, { x: 24, y: BOARD - v.depth + 0.4 })).toBe(false);
    expect(canDeploy(s, b, { x: 24, y: v.depth - 0.5 })).toBe(true);
    expect(canDeploy(s, b, { x: 24, y: BOARD - 2 })).toBe(false);
    let g = fresh(3), last = -1;
    while (g.phase === 'objectives') g = reduce(g, official.choose(g), actor(g));
    expect(g.turn).toBe(g.first);
    while (g.phase === 'deploy') {
      const p = actor(g), act = official.choose(g);
      if (act.t === 'deploy') {
        const other = p ? 0 : 1;
        if (last === p) expect(placeable(g, other)).toEqual([]);
        last = p;
      }
      g = reduce(g, act, p);
    }
  });
  rule('setup.force-org', 'builder warnings match the limits', v => {
    const unit = (i: number, x: Partial<UnitDef> = {}): UnitDef => ({ ...BUILTIN[0].units[1], id: `${i}`, name: `U${i}`, models: 1, tough: 1, points: 80, rules: [], ...x });
    const team = (units: UnitDef[]): Team => ({ id: 't', name: 't', blurb: '', units });
    const size = v.heroPer, full = size / v.unitPer;
    const five = Array.from({ length: full }, (_, i) => unit(i));
    expect(teamWarnings(team(five))).toEqual([]);
    expect(teamWarnings(team([...five.slice(1).map(u => ({ ...u, points: 60 })), unit(7, { points: 60 }), unit(8, { points: 60 })])).join()).toMatch(/units; the limit is 5/);
    const hero = { rules: [{ n: 'Hero' }] };
    expect(teamWarnings(team([unit(0, hero), ...five.slice(1)]))).toEqual([]);
    expect(teamWarnings(team([unit(0, hero), unit(1, hero), ...five.slice(2)])).join()).toMatch(/Heroes; the limit is 1/);
    const copies = v.baseCopies + size / v.copyPer;
    const same = (n: number) => team(five.map((u, i) => (i < n ? { ...u, name: 'Same' } : u)));
    expect(teamWarnings(same(copies))).toEqual([]);
    expect(teamWarnings(same(copies + 1)).join()).toMatch(/copies of Same/);
    const share = size * v.maxShare;
    expect(teamWarnings(team([unit(0, { points: share }), unit(1, { points: 100 })]))).toEqual([]);
    expect(teamWarnings(team([unit(0, { points: share + 5 }), unit(1, { points: 100 })])).join()).toMatch(/35%/);
    const tough = (size / v.toughPer) * v.toughEach;
    expect(teamWarnings(team([unit(0, { tough: 12 }), unit(1, { tough: 12 }), unit(2, { tough: tough - 24 })]))).toEqual([]);
    expect(teamWarnings(team([unit(0, { tough: 12 }), unit(1, { tough: 12 }), unit(2, { tough: tough - 23 })])).join()).toMatch(/total Tough/);
  });
});

describe('objectives', () => {
  rule('mission.seize', 'within range at the end of the round', v => {
    expect(endRound(rivals(v.range - 0.1, 8)).objectives[0].owner).toBe(0);
    expect(endRound(rivals(v.range + 0.1, 8)).objectives[0].owner).toBe(null);
  });
  rule('mission.keep', 'stays owned with nobody near', () => expect(endRound(rivals(8, 8, 1)).objectives[0].owner).toBe(1));
  rule('mission.contest', 'both near means neutral', () => expect(endRound(rivals(1, 1, 0)).objectives[0].owner).toBe(null));
  rule('morale.shaken', 'cannot seize or contest', () => {
    // Shaken after acting, so it is still Shaken when the round ends.
    const s = hold(rivals(1, 1, 0));
    s.units[0].shaken = true;
    expect(hold(s, 'u1', 1).objectives[0].owner).toBe(1);
  });
  rule('special.Ambush', 'cannot hold ground on the round it arrives', () => {
    const s = rivals(1, 1, 0);
    s.round = 2; s.units[1].ambushRound = 2;
    expect(endRound(s).objectives[0].owner).toBe(0);
  });
  rule('mission.end', 'most markers after the last round', v => {
    const s = rivals(1, 8);
    s.round = v.rounds - 1;
    let r = endRound(s);
    expect(r.phase).not.toBe('over');
    expect(r.round).toBe(v.rounds);
    r = hold(r, r.turn ? 'u1' : 'u0', r.turn);
    r = hold(r, r.turn ? 'u1' : 'u0', r.turn);
    expect(r).toMatchObject({ phase: 'over', winner: 0 });
  });
  rule('house.wipeout', 'nothing is left to decide once the last enemy is dead', () => {
    const fight = (rules = '') => {
      const s = scene({ p: 0, at: { x: 10, y: 10 }, tough: 6, rules, w: [weapon(0, 1)] }, { p: 1, at: { x: 10, y: 17 } });
      rig(4, 1);
      return reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    };
    // Neither a consolidation move nor Hit & Run.
    for (const s of [fight(), fight('Hit & Run')]) {
      expect(s).toMatchObject({ phase: 'over', winner: 0, pending: [], active: null });
      expect(s.log.filter(l => l.text.includes('wiped out'))).toHaveLength(1);
    }
    // The winner doesn't test its own morale any more, which could have cost it its last unit.
    const hurt = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'No Retreat' }, { p: 1, at: { x: 10, y: 18 } });
    hurt.units[0].hurt = 1;
    const h = hold(hurt);
    rig(4, 1);
    expect(reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0)).toMatchObject({ phase: 'over', winner: 0 });
  });
  rule('house.wipeout', 'reserves keep a side alive', () => {
    const go = (reserve: boolean) => {
      const s = scene({ p: 0, at: { x: 10, y: 10 }, ...idle }, { p: 1, at: { x: 30, y: 30 }, ...idle });
      s.units[1].status = reserve ? 'reserve' : 'dead'; s.units[1].models = [];
      return hold(s).phase;
    };
    expect(go(false)).toBe('over');
    expect(go(true)).not.toBe('over');
  });
});

describe('turn order', () => {
  const trio = () => scene({ p: 0, at: { x: 10, y: 10 }, ...idle }, { p: 1, at: { x: 30, y: 30 }, ...idle }, { p: 1, at: { x: 40, y: 40 }, ...idle });
  rule('turn.alternate', 'one each, then the side with units left carries on', () => {
    let s = hold(trio());
    expect(s.turn).toBe(1);
    s = hold(s, 'u1', 1);
    expect(s.turn).toBe(1);
    expect(() => hold(s, 'u1', 1)).toThrow();
    expect(hold(s, 'u2', 1).round).toBe(2);
  });
  rule('turn.first', 'whoever finished first starts the next round', () => {
    const r = hold(hold(hold(trio()), 'u1', 1), 'u2', 1);
    expect(r).toMatchObject({ round: 2, first: 0, turn: 0 });
    const s = trio();
    s.units[2].owner = 0; s.turn = 1; s.first = 1;
    expect(hold(hold(hold(s, 'u1', 1)), 'u2')).toMatchObject({ round: 2, first: 1, turn: 1 });
  });
});

describe('reserves', () => {
  const setup = (rules: string) => {
    const s = scene({ p: 0, at: { x: 1, y: 1 }, rules }, { p: 1, at: { x: 24, y: 20 } });
    s.units[0].status = 'reserve'; s.units[0].models = [];
    return s;
  };
  rule('special.Ambush', 'distance from enemies, from the second round', v => {
    const s = setup('Ambush');
    s.phase = 'ambush';
    expect(canDeploy(s, s.units[0], { x: 24, y: 21 + v.gap + 0.1 })).toBe(true);
    expect(canDeploy(s, s.units[0], { x: 24, y: 21 + v.gap - 0.1 })).toBe(false);
    const g = setup('Ambush');
    g.units[1].def.weapons = [];
    g.turn = 1;
    expect(g.round).toBe(1);
    const r = hold(g, 'u1', 1);
    expect(r).toMatchObject({ phase: 'ambush', round: v.fromRound, turn: 0 });
    const down = reduce(r, { t: 'deploy', unit: 'u0', to: { x: 24, y: 40 } }, 0);
    expect(down.units[0]).toMatchObject({ status: 'board', ambushRound: v.fromRound });
    const pass = reduce(r, { t: 'pass' }, 0);
    expect(pass.units[0].status).toBe('reserve');
    expect(pass.phase).toBe('play');
  });
  rule('special.Scout', 'beyond the zone, away from non-Scouts', v => {
    const s = setup('Scout');
    s.phase = 'scout';
    const line = BOARD - V('setup.deployment').depth - v.beyond + 0.5;
    expect(canDeploy(s, s.units[0], { x: 5, y: line })).toBe(true);
    expect(canDeploy(s, s.units[0], { x: 5, y: line - 0.1 })).toBe(false);
    expect(canDeploy(s, s.units[0], { x: 24, y: line + 0.1 })).toBe(false); // 9" from the enemy at y=20 fails
    s.units[1].def.rules = [{ n: 'Scout' }];
    expect(canDeploy(s, s.units[0], { x: 24, y: line + 0.1 })).toBe(true);
  });
});
