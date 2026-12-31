import { describe, expect } from 'vitest';
import { decide, deploySections, official, pickUnit, shotTarget } from '../../src/ai/official';
import { tactical } from '../../src/ai/tactical';
import { actor, newGame, placeable, reduce } from '../../src/engine/game';
import { gap, gapTo, ptInside } from '../../src/engine/geometry';
import { chargePath, pathTo, shift } from '../../src/engine/movement';
import { BUILTIN } from '../../src/data/teams';
import { BOARD, ZONE, type Action, type GameState, type Objective, type Spell, type Unit } from '../../src/engine/types';
import { V, rule, scene, slab, weapon, type Spec } from '../helpers';

const obj = (x: number, y: number, owner: 0 | 1 | null = null): Objective => ({ x, y, owner });
const sword = [weapon(0, 2)], rifle = [weapon(24, 1)], both = [weapon(24, 1), weapon(0, 1)];
const setup = (objectives: Objective[], ...specs: Spec[]) => { const s = scene(...specs); s.objectives = objectives; return s; };
/** The unit's distance to a point after its chosen move. */
const after = (s: GameState, u: Unit, to: Objective) => {
  const a = decide(s, u).action;
  if (a.t !== 'activate' || a.action === 'hold') return gapTo(u, to);
  const end = a.action === 'charge' ? chargePath(s, u, s.units.find(x => x.id === a.target)!, 12)!.pts.at(-1)! : a.to;
  const c = structuredClone(u);
  shift(c, end);
  return gapTo(c, to);
};

describe('decision tree', () => {
  rule('solo.tree.1', 'standing on an objective it does not control', v => {
    const s = (gapTo: number, owner: 0 | null) => setup([obj(20.5 + gapTo, 20, owner), obj(40, 40)], { p: 0, at: { x: 20, y: 20 }, w: both }, { p: 1, at: { x: 5, y: 46 } });
    expect(decide(s(v.range - 0.1, null), s(1, null).units[0]).step).toBe(2);
    const a = s(v.range + 0.1, null), b = s(1, 0);
    expect(decide(a, a.units[0]).step).toBe(4);
    expect(decide(b, b.units[0]).step).toBe(4);
  });
  rule('solo.tree.2', 'fights without leaving, otherwise holds', v => {
    const o = obj(20, 20);
    const shootable = setup([o], { p: 0, at: { x: 20, y: 20 }, w: rifle }, { p: 1, at: { x: 20, y: 40 } });
    expect(decide(shootable, shootable.units[0]).action).toMatchObject({ action: 'advance' });
    expect(after(shootable, shootable.units[0], o)).toBeLessThanOrEqual(v.range);
    // Enemy only shootable by walking further than allowed.
    const far = setup([o], { p: 0, at: { x: 20, y: 20 }, w: [weapon(12, 1)] }, { p: 1, at: { x: 20, y: 38 } });
    expect(decide(far, far.units[0])).toMatchObject({ step: 2, action: { action: 'hold' } });
    // A charge that would end off the objective is refused, a near one is taken.
    const away = setup([o], { p: 0, at: { x: 20, y: 20 }, w: sword }, { p: 1, at: { x: 20, y: 28 } });
    expect(decide(away, away.units[0]).action).toMatchObject({ action: 'hold' });
    const near = setup([o], { p: 0, at: { x: 20, y: 20 }, w: sword }, { p: 1, at: { x: 20, y: 23.5 } });
    expect(decide(near, near.units[0]).action).toMatchObject({ action: 'charge', target: 'u1' });
  });
  rule('solo.tree.3', 'skips objectives already covered by an unshaken friend', v => {
    const s = setup([obj(20, 10)], { p: 0, at: { x: 10, y: 10 }, w: rifle }, { p: 0, at: { x: 20 + 0.5 + v.range - 0.1, y: 10 } }, { p: 1, at: { x: 5, y: 46 } });
    expect(decide(s, s.units[0]).step).toBe(5);
    s.units[1].shaken = true;
    expect(decide(s, s.units[0]).step).toBe(4);
  });
  rule('solo.tree.4', 'advance and shoot, charge if stronger, else rush', () => {
    const o = obj(20, 30);
    const go = (w: Spec['w'], foe: { x: number; y: number }, q = 4) => {
      const s = setup([o], { p: 0, at: { x: 20, y: 10 }, w, q }, { p: 1, at: foe, tough: 6 });
      return { a: decide(s, s.units[0]).action, d: after(s, s.units[0], o), start: gapTo(s.units[0], o) };
    };
    const shot = go(rifle, { x: 20, y: 36 });
    expect(shot.a).toMatchObject({ action: 'advance' });
    expect(shot.d).toBeLessThan(shot.start);
    const none = go(rifle, { x: 46, y: 46 });
    expect(none.a).toMatchObject({ action: 'rush' });
    expect(none.d).toBeLessThan(none.start - 8);
    expect(go([weapon(24, 1), weapon(0, 5)], { x: 20, y: 18 }).a).toMatchObject({ action: 'charge' });
    expect(go([weapon(24, 5), weapon(0, 1)], { x: 20, y: 18 }).a).toMatchObject({ action: 'advance' });
    // Charging away from the objective does not count.
    expect(go(sword, { x: 20, y: 3 }).a).toMatchObject({ action: 'rush' });
  });
  rule('solo.tree.5', 'with nothing to capture, fights or closes in', () => {
    const o = obj(20, 30, 0);
    const s = setup([o], { p: 0, at: { x: 20, y: 10 }, w: rifle }, { p: 1, at: { x: 20, y: 36 } });
    expect(decide(s, s.units[0])).toMatchObject({ step: 5, action: { action: 'advance' } });
    const c = setup([o], { p: 0, at: { x: 20, y: 10 }, w: sword }, { p: 1, at: { x: 20, y: 3 } });
    expect(decide(c, c.units[0]).action).toMatchObject({ action: 'charge' });
    const r = setup([o], { p: 0, at: { x: 20, y: 10 }, w: sword }, { p: 1, at: { x: 46, y: 46 } });
    expect(decide(r, r.units[0]).action).toMatchObject({ action: 'rush' });
    expect(after(r, r.units[0], o)).toBeLessThan(10);
  });
});

describe('targets', () => {
  const foes = (...f: Partial<Spec>[]) => scene({ p: 0, at: { x: 20, y: 10 } }, ...f.map(x => ({ p: 1 as const, at: { x: 20, y: 20 }, ...x })));
  const target = (s: GameState, rules = '') => shotTarget(s, s.units[0], weapon(36, 1, rules), false, s.units.slice(1))!.id;
  rule('solo.shoot.closest', 'closest, unactivated first', () => {
    const s = foes({ at: { x: 20, y: 26 } }, { at: { x: 20, y: 20 } });
    expect(target(s)).toBe('u2');
    s.units[2].activated = true;
    expect(target(s)).toBe('u1');
  });
  rule('solo.shoot.open', 'open targets beat covered ones', () => {
    const s = foes({ at: { x: 20, y: 26 } }, { at: { x: 20, y: 18 } });
    s.terrain = [slab('ruin', 20, 18, 2, 2)];
    expect(target(s)).toBe('u1');
  });
  rule('solo.special.Blast', 'groups first', () => expect(target(foes({ at: { x: 20, y: 26 }, n: 3 }, {}), 'Blast(3)')).toBe('u1'));
  rule('solo.special.Deadly', 'single models first', () => expect(target(foes({ at: { x: 20, y: 26 } }, { n: 3 }), 'Deadly(3)')).toBe('u1'));
  rule('solo.charge.closest', 'closest, unactivated first', () => {
    const s = setup([obj(40, 44, 0)], { p: 0, at: { x: 20, y: 10 }, w: sword }, { p: 1, at: { x: 20, y: 20 } }, { p: 1, at: { x: 26, y: 10 } });
    expect(decide(s, s.units[0]).action).toMatchObject({ action: 'charge', target: 'u2' });
    s.units[2].activated = true;
    expect(decide(s, s.units[0]).action).toMatchObject({ action: 'charge', target: 'u1' });
  });
  rule('solo.strike-back', 'always', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 } }, { p: 1, at: { x: 10, y: 12 } });
    s.pending = [{ t: 'strikeBack', player: 1, unit: 'u1', target: 'u0' }];
    expect(official.choose(s)).toEqual({ t: 'strikeBack', yes: true });
  });
  rule('solo.random', 'equal targets are split at random, repeatably', () => {
    const s = foes({ at: { x: 16, y: 20 } }, { at: { x: 24, y: 20 } });
    s.terrain = [slab('rubble', 40, 40, 1, 1)];
    const picks = Array.from({ length: 30 }, (_, i) => { s.seq = i; const a = target(s); expect(target(s)).toBe(a); return a; });
    expect(new Set(picks)).toEqual(new Set(['u1', 'u2']));
  });
});

describe('special rules and terrain', () => {
  const o = [obj(20, 30)];
  rule('solo.special.Indirect', 'holds and shoots', () => {
    const s = setup(o, { p: 0, at: { x: 20, y: 10 }, w: [weapon(24, 1, 'Indirect')] }, { p: 1, at: { x: 20, y: 30 } });
    s.terrain = [slab('block', 20, 20, 5, 0.75)];
    expect(decide(s, s.units[0]).action).toMatchObject({ action: 'hold' });
    s.units[1].models[0].y = 44;
    expect(decide(s, s.units[0]).action).not.toMatchObject({ action: 'hold' });
  });
  rule('solo.special.Relentless', 'holds and shoots', () => {
    const s = setup(o, { p: 0, at: { x: 20, y: 10 }, w: rifle, rules: 'Relentless' }, { p: 1, at: { x: 20, y: 30 } });
    expect(decide(s, s.units[0]).action).toMatchObject({ action: 'hold' });
  });
  rule('solo.terrain.cover', 'ends in cover when it costs little', () => {
    const s = setup([obj(20, 40)], { p: 0, at: { x: 20, y: 10 }, w: sword }, { p: 1, at: { x: 40, y: 40 } });
    s.terrain = [slab('ruin', 23, 20, 1.5, 1.5)];
    const a = decide(s, s.units[0]).action;
    if (a.t !== 'activate' || a.action !== 'rush') throw new Error('expected a rush');
    expect(ptInside(a.to, s.terrain[0])).toBe(true);
  });
  rule('solo.terrain.avoid', 'goes round unless the prize is inside', () => {
    const s = setup([obj(20, 24)], { p: 0, at: { x: 20, y: 10 }, w: sword }, { p: 1, at: { x: 44, y: 44 } });
    s.terrain = [slab('rubble', 20, 15, 3, 2)];
    const route = (x: GameState) => {
      const a = decide(x, x.units[0]).action;
      if (a.t !== 'activate' || a.action !== 'rush') throw new Error('expected a rush');
      return pathTo(x, x.units[0], a.to, 12)!;
    };
    expect(route(s).difficult).toBe(false);
    // Deep enough inside that it cannot be seized from the edge.
    s.terrain = [slab('rubble', 20, 20, 6, 6)]; s.objectives = [obj(20, 20)];
    expect(route(s).difficult).toBe(true);
    s.terrain = [slab('rubble', 20, 15, 3, 2)]; s.objectives = [obj(20, 24)]; s.units[0].def.rules = [{ n: 'Strider' }];
    expect(route(s).len).toBeGreaterThan(9);
  });
});

describe('spells', () => {
  const spell = (name: string, x: Partial<Spell> = {}): Spell => ({ name, cost: 1, kind: 'hits', range: 18, targets: 1, hits: 1, rules: [], gives: '', ...x });
  const table = (list: Spell[], level = 2, tokens = 6) => {
    const s = scene({ p: 0, at: { x: 20, y: 10 }, rules: `Caster(${level})` }, { p: 1, at: { x: 20, y: 24 } }, { p: 1, at: { x: 20, y: 18 } });
    s.spells = [list, []]; s.units[0].tokens = tokens; s.terrain = [slab('rubble', 40, 40, 1, 1)];
    return reduce(s, { t: 'activate', unit: 'u0', action: 'hold' }, 0);
  };
  const picks = (s: GameState) => new Set(Array.from({ length: 40 }, (_, i) => { s.seq = i; const a = official.choose(s); return a.t === 'cast' ? a.spell : a.t; }));
  const six = ['1', '2', '3', '4', '5', '6'];
  rule('solo.special.Caster', 'D3+X picks the spell', v => {
    // Level 2 rolls 3, 4 or 5, which are spells 2, 3 and 4 counting from 0.
    expect(picks(table(six.map(n => spell(n))))).toEqual(new Set(Array.from({ length: v.dieSize }, (_, i) => i + 2)));
  });
  rule('solo.special.Caster', 'moves down the list to one it can cast', () => {
    expect(picks(table(six.map((n, i) => spell(n, i === 0 ? {} : { cost: 3 })), 2, 2))).toEqual(new Set([0]));
    expect(picks(table(six.map((n, i) => spell(n, i === 1 ? {} : { range: 1 }))))).toEqual(new Set([1]));
  });
  rule('solo.special.Caster', 'closest target, and never spends extra tokens', () => {
    const s = table(six.map(n => spell(n)));
    expect(official.choose(s)).toMatchObject({ t: 'cast', targets: ['u2'], boost: 0 });
    s.pending = [{ t: 'dispel', player: 0, unit: 'u1', spell: 0, targets: ['u0'], boost: 0 }];
    expect(official.choose(s)).toEqual({ t: 'dispel', n: 0 });
  });
});

describe('activation order', () => {
  rule('solo.activate.section', 'covers all sections, then random units', v => {
    const xs = Array.from({ length: v.sections }, (_, i) => (i + 0.5) * (BOARD / v.sections));
    const s = scene(...xs.map(x => ({ p: 0 as const, at: { x, y: 40 } })));
    s.terrain = [slab('rubble', 40, 10, 1, 1)];
    const seen = new Set(Array.from({ length: 40 }, (_, i) => { s.seq = i; return pickUnit(s, 0).id; }));
    expect(seen.size).toBe(v.sections);
    s.units[0].activated = s.units[1].activated = true;
    expect(pickUnit(s, 0).id).toBe('u2');
  });
  rule('solo.activate.shaken', 'last', () => {
    const s = scene({ p: 0, at: { x: 5, y: 40 } }, { p: 0, at: { x: 40, y: 40 } });
    s.units[0].shaken = true;
    for (let i = 0; i < 20; i++) { s.seq = i; expect(pickUnit(s, 0).id).toBe('u1'); }
    s.units[1].activated = true;
    expect(pickUnit(s, 0).id).toBe('u0');
  });
});

describe('setting up', () => {
  const mire = BUILTIN[1], cinder = BUILTIN[2];
  const play = (s: GameState, until: (s: GameState) => boolean, see?: (s: GameState, u: Unit) => void) => {
    while (!until(s)) {
      const a = official.choose(s), n = reduce(s, a, actor(s));
      if (a.t === 'deploy') see?.(n, n.units.find(u => u.id === a.unit)!);
      s = n;
    }
    return s;
  };
  rule('solo.objectives', 'centre of one of the squares when free', v => {
    const s = newGame([mire, cinder], ['A', 'B'], 4);
    s.terrain = s.terrain.filter(t => t.kind !== 'block' && t.kind !== 'woods');
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      s.seq = i;
      const a = official.choose(s);
      if (a.t !== 'objective') throw new Error('expected an objective');
      seen.add(`${a.to.x},${a.to.y}`);
    }
    expect([...seen].sort()).toEqual([8, 24, 40].flatMap(x => [18, 30].map(y => `${x},${y}`)).sort());
    expect(seen.size).toBe(v.squares);
    for (let i = 0; i < 15; i++) play(newGame([mire, cinder], ['A', 'B'], i), x => x.phase !== 'objectives'); // Always legal.
  });
  rule('solo.deploy.last', 'the human finishes first', () => {
    for (const ai of [official, tactical()]) for (const seed of [2, 3]) {
      let s = play(newGame([cinder, cinder], ['A', 'B'], seed, 1), x => x.phase === 'deploy'), confirmed = false;
      expect(actor(s)).toBe(0);
      while (s.phase === 'deploy') {
        const a = ai.choose(s);
        if (actor(s) === 1) { expect(placeable(s, 0)).toEqual([]); expect(confirmed).toBe(true); }
        else expect(s.units.some(u => u.owner === 1 && u.status !== 'waiting')).toBe(false);
        confirmed ||= a.t === 'deployed';
        s = reduce(s, a, actor(s));
      }
    }
  });
  rule('solo.deploy.last', 'units can be rearranged until confirmed', () => {
    let s = play(newGame([mire, cinder], ['A', 'B'], 2, 1), x => x.phase === 'deploy');
    s.terrain = [];
    const go = (a: Action) => { s = reduce(s, a, 0); }, unit = (id: string) => s.units.find(u => u.id === id)!;
    const has = (n: string) => s.units.find(u => u.owner === 0 && u.def.rules.some(r => r.n === n))!.id;
    const lurker = has('Ambush'), plain = s.units.find(u => u.owner === 0 && !u.def.rules.some(r => r.n === 'Ambush' || r.n === 'Scout'))!.id;
    go({ t: 'deploy', unit: plain, to: { x: 24, y: 42 } });
    // Less than its own width away, so it must not get in its own way.
    go({ t: 'deploy', unit: plain, to: { x: 24.5, y: 42 } });
    expect(unit(plain).models[0].x).toBeCloseTo(24.5);
    expect(() => go({ t: 'deploy', unit: plain, to: { x: 24, y: 20 } })).toThrow('Cannot deploy there');
    expect(() => go({ t: 'deploy', unit: lurker, to: { x: 24.5, y: 42 } })).toThrow('Cannot deploy there');
    expect(() => go({ t: 'deploy', unit: '1-0', to: { x: 10, y: 42 } })).toThrow();
    expect(() => go({ t: 'reserve', unit: plain })).toThrow('cannot be held back');
    expect(() => go({ t: 'deployed' })).toThrow('still on the shelf');
    go({ t: 'recall', unit: plain });
    expect(unit(plain)).toMatchObject({ status: 'waiting', models: [] });
    // Into reserve, from there to the board, and back again.
    go({ t: 'reserve', unit: lurker });
    go({ t: 'deploy', unit: lurker, to: { x: 6, y: 42 } });
    expect(unit(lurker).status).toBe('board');
    go({ t: 'reserve', unit: lurker });
    expect(unit(lurker)).toMatchObject({ status: 'reserve', models: [] });
    expect(actor(s)).toBe(0);
    while (actor(s) === 0) go(official.choose(s));
    expect(s.log.filter(l => l.text === `${unit(plain).def.name} deploys` && l.p === 0)).toHaveLength(s.units.filter(u => u.owner === 0 && u.def.name === unit(plain).def.name).length);
    expect(() => reduce(s, { t: 'recall', unit: '1-0' }, 1)).toThrow();
  });
  rule('setup.deployment', 'nothing can be taken back when players alternate', () => {
    let s = play(newGame([cinder, cinder], ['A', 'B'], 2), x => x.phase === 'deploy');
    const p = actor(s), a: Action = { t: 'deploy', unit: `${p}-0`, to: { x: 24, y: p ? 4 : 44 } };
    s.terrain = [];
    expect(() => reduce(s, { t: 'deployed' }, p)).toThrow();
    s = reduce(s, a, p);
    expect(actor(s)).not.toBe(p);
    expect(() => reduce(s, { t: 'recall', unit: `${actor(s)}-0` }, actor(s))).toThrow();
  });
  rule('solo.deploy.groups', 'three even groups, never all in one section', v => {
    for (let i = 0; i < 30; i++) {
      const m = deploySections(newGame([cinder, cinder], ['A', 'B'], i), 1);
      expect(m.size).toBe(cinder.units.length);
      expect(new Set(m.values()).size).toBeGreaterThan(1);
      for (const x of m.values()) expect(x).toBeLessThan(v.sections);
    }
  });
  rule('solo.deploy.position', 'in its section, near an objective, on good ground', () => {
    for (let i = 0; i < 6; i++) {
      const s0 = newGame([mire, cinder], ['A', 'B'], i * 5 + 1);
      play(s0, s => s.phase !== 'objectives' && s.phase !== 'deploy', (s, u) => {
        const home = deploySections(s, u.owner).get(u.id)!;
        for (const m of u.models) {
          expect(Math.floor(m.x / 16)).toBe(home);
          if (!u.def.rules.some(r => r.n === 'Strider')) expect(s.terrain.some(t => ['woods', 'rubble', 'mines'].includes(t.kind) && ptInside(m, t))).toBe(false);
        }
      });
    }
  });
  rule('solo.special.Scout', 'after everything else', () => {
    const s = play(newGame([mire, cinder], ['A', 'B'], 8), x => x.phase !== 'objectives' && x.phase !== 'deploy');
    expect(s.phase).toBe('scout');
    expect(s.units.filter(u => u.def.rules.some(r => r.n === 'Scout')).map(u => u.status)).toEqual(['reserve']);
    expect(s.units.filter(u => u.status === 'waiting')).toEqual([]);
  });
  rule('solo.special.Ambush', 'arrives at the start of round 2', v => {
    const s = play(newGame([mire, cinder], ['A', 'B'], 8), x => x.phase === 'over' || (x.phase === 'play' && x.round === v.round));
    const a = s.units.find(u => u.def.name === 'Bog Lurker')!;
    expect(a.ambushRound).toBe(v.round);
    for (const f of s.units.filter(u => u.owner === 1 && u.status === 'board')) expect(gap(a, f)).toBeGreaterThan(V('special.Ambush').gap);
    expect(ZONE).toBe(12);
  });
});
