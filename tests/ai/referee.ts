import { expect } from 'vitest';
import type { Action, GameState, Player, Unit } from '../../src/engine/types';
import { wallsOf } from '../../src/engine/terrain';
import { V } from '../helpers';

/**
 * Watches a game from outside. It re-checks each step with its own arithmetic and the numbers in
 * rules/, never the engine's helpers, so an engine bug can't hide itself.
 */
const radius = (u: Unit) => (u.def.tough >= 6 ? 0.98 : u.def.tough >= 3 ? 0.63 : 0.5);
const gap = (a: Unit, b: Unit) => Math.min(...a.models.flatMap(m => b.models.map(n => Math.hypot(m.x - n.x, m.y - n.y)))) - radius(a) - radius(b);
const has = (u: Unit, n: string) => [...u.def.rules, ...u.auras.filter(a => !a.on)].some(r => r.n === n);
const E = 0.02;

export function referee(before: GameState, a: Action, after: GameState) {
  const where = `round ${before.round} seq ${before.seq} ${JSON.stringify(a)}`;
  const ok = (c: boolean, why: string) => { if (!c) expect.fail(`${why} (${where})`); };
  const by: Player = before.pending[0]?.player ?? before.turn;
  const live = after.units.filter(u => u.status === 'board');

  for (const u of live) {
    const old = before.units.find(x => x.id === u.id)!, r = radius(u);
    ok(u.tokens >= 0 && u.tokens <= V('special.Caster').maxTokens, `${u.id} has ${u.tokens} tokens`);
    ok(u.models.length > 0, `${u.id} has no models`);
    if (u.inside !== undefined) {
      const b = after.terrain[u.inside];
      const floor = u.floor ?? 0;
      ok(Number.isInteger(floor) && floor >= 0 && floor < b.h! / V('house.stairs').storey, `${u.id} is on floor ${floor}`);
      ok(u.models.every(m => Math.abs(m.x - b.x) < b.hw - r && Math.abs(m.y - b.y) < b.hh - r), `${u.id} sticks out of its building`);
    }
    ok(u.inside !== undefined || u.floor === undefined, `${u.id} is on a floor of nothing`);
    if (old.inside !== u.inside || old.floor !== u.floor) ok((a.t === 'activate' && a.unit === u.id && a.action !== 'hold') || (a.t === 'deploy' && a.unit === u.id && before.phase !== 'ambush'), `${u.id} went through a door without moving`);
    ok(old.status !== 'board' || u.models.length <= old.models.length, `${u.id} gained models`);
    ok(u.models.filter(m => m.w > 0).length <= 1, `${u.id} has several wounded models`);
    for (const m of u.models) {
      ok(m.w >= 0 && m.w < u.def.tough, `${u.id} has impossible wounds`);
      ok(m.x > r - E && m.y > r - E && m.x < 48 - r + E && m.y < 48 - r + E, `${u.id} left the table`);
      for (const t of [...after.terrain, ...after.terrain.flatMap(wallsOf)]) if (t.kind === 'block')
        ok((t.round ? Math.hypot(m.x - t.x, m.y - t.y) - t.hw : Math.hypot(Math.max(0, Math.abs(m.x - t.x) - t.hw), Math.max(0, Math.abs(m.y - t.y) - t.hh))) > r - E, `${u.id} is inside a wall`);
      const others = u.models.filter(n => n !== m).map(n => Math.hypot(m.x - n.x, m.y - n.y) - 2 * r);
      if (others.length) ok(Math.min(...others) <= V('move.coherency').link + E && Math.max(...others) <= V('move.coherency').spread + E, `${u.id} is out of coherency`);
    }
    for (const v of live) if (u.id < v.id && u.inside === v.inside && u.floor === v.floor) ok(gap(u, v) > 0, `${u.id} overlaps ${v.id}`);

    // Who may move, and how far. Routes are longer than straight lines, so this is a floor on honesty.
    if (old.status === 'board') {
      const d = Math.hypot(u.models[0].x - old.models[0].x, u.models[0].y - old.models[0].y);
      if (d > E) {
        ok(!has(u, 'Immobile'), `${u.id} is Immobile but moved`);
        const p = before.pending[0];
        let max = 0;
        if (a.t === 'activate' && a.unit === u.id && a.action !== 'hold') {
          const k = a.action === 'advance' ? 'advance' : 'rush';
          const slowed = old.boons.some(b => b.n === 'Slow') && !has(u, 'Slow');
          max = V(`action.${a.action}`).move + (has(u, 'Fast') || old.boons.some(b => b.n === 'Fast') ? V('special.Fast')[k] : 0) - (has(u, 'Slow') ? V('special.Slow')[k] : 0);
          max += (has(u, 'Agile') || old.boons.some(b => b.n === 'Agile') ? V('army.Agile')[k] : 0) - (slowed ? V('special.Slow')[k] : 0);
          max += (has(u, 'Rapid Advance') && a.action === 'advance' ? V('army.Rapid Advance').advance : 0) + (has(u, 'Rapid Rush') && a.action === 'rush' ? V('army.Rapid Rush').rush : 0);
          ok(!old.shaken, `${u.id} moved while Shaken`);
          const jumped = after.log.slice(-12).some(l => l.text === `${u.def.name} jumps`);
          ok(a.action === 'charge' || jumped || max >= d - E, `${u.id} moved ${d}`);
        }
        if (a.t === 'move' && p.unit === u.id) {
          const bound = (has(u, 'Bounding') ? V('army.Bounding').dieSize + V('army.Bounding').plus : 0) + (has(u, 'Nimble') ? V('army.Nimble').dieSize : 0);
          max = p.t === 'blink' ? V('army.Teleport').rush : p.t === 'bound' ? Math.min(bound, p.max) : V(p.t === 'push' ? 'special-move.push' : 'melee.consolidate').move;
          if (p.t === 'bound' || p.t === 'blink') ok(!old.activated && !old.shaken && !before.active, `${u.id} made a free move at the wrong time`);
        }
        // Falling back after melee.
        if (before.active?.action === 'charge' || (a.t === 'activate' && a.action === 'charge')) max += 2.5;
        // A failed jump or a push off a ledge also moves the unit to clear ground below.
        if (after.log.slice(-12).some(l => l.text.startsWith(`${u.def.name} falls `))) max += 10;
        // The gap itself costs no movement, however many are jumped.
        if (after.log.slice(-12).some(l => l.text === `${u.def.name} jumps`)) max += V('special-move.jump').maxJump;
        ok(d <= max + E, `${u.id} moved ${d.toFixed(2)}", allowed ${max}`);
      }
    }
  }

  if (a.t === 'activate' && (a.action === 'advance' || a.action === 'rush')) {
    const u = after.units.find(x => x.id === a.unit)!, old = before.units.find(x => x.id === a.unit)!;
    if (u.status === 'board') for (const v of live) if (v.id !== u.id && u.inside === v.inside && u.floor === v.floor)
      ok(gap(u, v) >= Math.min(V('move.spacing').gap, old.inside === u.inside && old.floor === u.floor ? gap(old, before.units.find(x => x.id === v.id)!) : 9) - E, `${u.id} stopped too close to ${v.id}`);
  }
  if (a.t === 'activate') {
    const old = before.units.find(x => x.id === a.unit)!;
    ok(old.owner === by && !old.activated, `${a.unit} may not activate`);
    ok(!before.active, 'two units active at once');
    ok(!before.start || before.start.unit === a.unit, 'another unit had already begun');
    ok(!before.start?.blink || a.action === 'rush' || (before.start.blink === 'move' && a.action !== 'hold'), `${a.action} after a teleport`);
  }
  if (a.t === 'deploy' && before.phase === 'ambush') {
    const u = after.units.find(x => x.id === a.unit)!;
    for (const f of before.units) if (f.owner !== by && f.status === 'board') ok(gap(u, f) > V(has(f, 'Repel Ambushers') ? 'army.Repel Ambushers' : has(u, 'Infiltrate') ? 'army.Infiltrate' : 'special.Ambush').gap, 'ambushed too close');
  }

  for (const e of after.log) for (const d of e.dice ?? []) ok(Number.isInteger(d) && d >= 1 && d <= 6, `rolled a ${d}`);
  ok(after.round <= V('mission.end').rounds, 'too many rounds');

  // Alternation: the same side only goes again if the other has nothing left this round, or its D3 activations aren't used up.
  if (before.phase === 'play' && after.phase === 'play' && before.round === after.round && before.active && !after.active && after.turn === before.turn
    && !(before.challenge?.activations && before.challenge.side === before.turn && before.challenge.left > 0))
    ok(!after.units.some(u => u.owner !== before.turn && u.status === 'board' && !u.activated), 'the other side was skipped');

  // Objectives only change hands between rounds, and only as the rules say.
  const ended = after.round > before.round && before.round > 0 || (after.phase === 'over' && !after.log.some(l => l.text.includes('wiped out')));
  after.objectives.forEach((o, i) => {
    const was = before.objectives[i];
    if (!was) return;
    if (!ended) return ok(o.owner === was.owner, `objective ${i} changed mid-round`);
    // Whoever is Steadfast may recover as the next round begins, but was still Shaken when this one ended.
    const shaken = (u: Unit) => u.shaken || after.log.slice(after.log.map(l => l.k).lastIndexOf('head')).some(l => l.p === u.owner && l.text === `${u.def.name} is Steadfast and recovers`);
    const near = ([0, 1] as Player[]).map(p => live.some(u => u.owner === p && !shaken(u) && u.ambushRound !== before.round
      && Math.min(...u.models.map(m => Math.hypot(m.x - o.x, m.y - o.y))) - radius(u) <= V('mission.seize').range));
    ok(o.owner === (near[0] && near[1] ? null : near[0] ? 0 : near[1] ? 1 : was.owner), `objective ${i} went to ${o.owner}`);
  });
}
