import { BOARD, ROUNDS, type Action, type GameState, type Player, type Pt, type Spell, type Unit } from '../engine/types';
import { betweenZones, outOfZone } from '../engine/layouts';
import { BOONS, ambusher, has, isRanged, moveOf, rangeOn, totalWounds, unitHas, woundsLeft } from '../engine/rules';
import { dist, gap, gapTo, ptInside } from '../engine/geometry';
import { enterable, floorsOf, roomOf } from '../engine/buildings';
import { canDeploy, canPlaceObjective, chargePath, access, berths, depth, foesOf, inMines, reach, settleIn, type Node, type Path } from '../engine/movement';
import { canShoot, carriers, expected, shooters, spellWounds } from '../engine/combat';
import { actor, counting, mayDo, placeable, ready, unitOf } from '../engine/game';
import { canCast, mendable, spare, spellTargets } from '../engine/spells';
import { at, meleeOut, noise, nudge, withFreeMoves, within, type AI } from './shared';

/**
 * Scores every sensible action for every ready unit on objective control, expected damage
 * and safety, and plays the best. It looks one action ahead and no further.
 * The difficulty levels in `levels.ts` are this with other weights, or with mistakes.
 */

/** Tuning knobs, found with `npm run tune`. `npm run sim` shows whether a change helps. */
export const WEIGHTS = {
  /** Value of standing on an objective that is: already covered by a friend / held by an enemy unit / ours / free. */
  covered: 2, contested: 33, ours: 9, free: 42,
  /** Multiplier per round, and in the last round. */
  perRound: 0.22, lastRound: 3.5,
  /** Pull towards an objective out of reach. */
  pull: 0.9,
  cover: 2.4, mines: -13,
  /** How much a shooter fears being charged. */
  fear: 0.22,
  chargeDealt: 0.9, chargeTaken: 0.77,
};
export type Weights = typeof WEIGHTS;

/** Points' worth of removing `w` wounds from a unit. */
const worth = (t: Unit, w: number) => {
  const left = woundsLeft(t), f = Math.min(1, w / left);
  return (t.def.points || 40) * (left / totalWounds(t.def)) * f * (f > 0.8 ? 1.25 : 1);
};

function shotValue(s: GameState, u: Unit, hold: boolean): number {
  let v = 0;
  u.def.weapons.forEach((w, i) => {
    if (!isRanged(w) || u.spent.includes(i)) return;
    let best = 0;
    for (const t of foesOf(s, u)) {
      const n = shooters(s, u, w, t, hold);
      if (n) best = Math.max(best, worth(t, expected(s, u, w, n, t, { melee: false, charging: false, hold })));
    }
    v += best;
  });
  return v;
}

const reachOf = (u: Unit) => Math.max(0, ...u.def.weapons.map(w => w.range));
const shooty = (s: GameState, u: Unit) => {
  const foe = foesOf(s, u)[0];
  // Units still off the board have no positions to measure from.
  if (!foe || !u.models.length) return reachOf(u) >= 18;
  const o = { melee: false, charging: false, hold: false };
  const r = u.def.weapons.reduce((a, w) => a + (w.range >= 12 ? expected(s, u, w, carriers(u, w), foe, o) : 0), 0);
  return r > meleeOut(s, u, foe, true) * 0.6;
};

/** How good it is for `u` to end its activation standing where it is now. */
function standValue(s: GameState, u: Unit, gun: boolean, k: Weights): number {
  let v = 0;
  const late = s.round >= ROUNDS ? k.lastRound : 1 + s.round * k.perRound;
  let pull = 0;
  s.objectives.forEach(o => {
    const d = gapTo(u, o);
    const friends = s.units.some(x => x.status === 'board' && x.owner === u.owner && x.id !== u.id && !x.shaken && gapTo(x, o) <= 3);
    const foes = foesOf(s, u).some(x => !x.shaken && gapTo(x, o) <= 3);
    const mine = o.owner === u.owner;
    // What this unit adds by being there: taking it, contesting it, or guarding it.
    let w = friends ? k.covered : foes ? k.contested : mine ? k.ours : k.free;
    if (u.ambushRound === s.round) w *= 0.3;
    if (d <= 3) v += w * late;
    else pull = Math.max(pull, w * late * k.pull * Math.max(0, 1 - (d - 3) / 34));
  });
  v += pull;
  const p = u.models[0];
  if (u.inside !== undefined || s.terrain.some(t => (t.kind === 'ruin' || t.kind === 'woods') && ptInside(p, t))) v += k.cover;
  if (inMines(s, u)) v += k.mines;
  for (const f of foesOf(s, u)) {
    const g = gap(u, f);
    if (!gun) v += Math.max(0, 6 - g / 5);
    else if (g < rangeOn(moveOf(f, 'charge'), u, true) && !f.shaken) v -= Math.min(8, worth(u, meleeOut(s, f, u, true)) * k.fear);
  }
  return v;
}

interface Option { score: number; action: Action }

/**
 * `floor` is the best score found so far for other units. Charges that can't beat it aren't worth a route search.
 * `all` collects the best of each kind of action, the chosen one included.
 */
function bestActivation(s: GameState, u: Unit, k: Weights, floor: number, all: Option[] = []): Option {
  if (u.shaken) { all.push({ score: 6, action: { t: 'activate', unit: u.id, action: 'hold' } }); return all[all.length - 1]; }
  const gun = shooty(s, u), hasGun = reachOf(u) > 0;
  const here = standValue(s, u, gun, k);
  let best: Option = { score: mayDo(s, u, 'hold') ? shotValue(s, u, true) : -Infinity, action: { t: 'activate', unit: u.id, action: 'hold' } };
  const kinds = new Map<string, Option>([['hold', best]]);
  const consider = (score: number, action: Action & { t: 'activate' }) => {
    if (!mayDo(s, u, action.action)) return;
    const o = { score, action }, was = kinds.get(action.action);
    if (!was || score > was.score) kinds.set(action.action, o);
    if (score > best.score) best = o;
  };
  const done = () => { all.push(...kinds.values()); return best; };
  if (unitHas(u, 'Immobile')) return done();

  const mines = inMines(s, u) ? 8 : 0;
  const rank = (ns: Node[]) => ns
    .map(n => ({ n, v: at(u, n, () => standValue(s, u, gun, k)) - here + mines }))
    .sort((a, b) => b.v - a.v);
  const adv = rank(reach(s, u, moveOf(u, 'advance'), 'noMines', 1));
  // Shooting is costly to evaluate, so only try the best standing spots plus an even spread.
  const spread = (ns: typeof adv) => ns.filter((_, i) => i < 14 || i % Math.ceil(ns.length / 14) === 0);
  const pick = hasGun ? spread(adv) : adv.slice(0, 1);
  for (const { n, v } of pick)
    consider(v + (hasGun ? at(u, n, () => shotValue(s, u, false)) : 0), { t: 'activate', unit: u.id, action: 'advance', to: { x: n.x, y: n.y } });
  const far = rank(reach(s, u, moveOf(u, 'rush'), 'noMines', 1)), quick = hasGun && unitHas(u, 'Quick Shot');
  for (const rush of quick ? spread(far) : far.slice(0, 1))
    consider(rush.v + (quick ? at(u, rush.n, () => shotValue(s, u, false)) : 0), { t: 'activate', unit: u.id, action: 'rush', to: { x: rush.n.x, y: rush.n.y } });

  // Into a building or to another floor, at a walk if that is enough.
  s.terrain.forEach((t, i) => {
    if (!enterable(t) || dist(t, u.models[0]) > moveOf(u, 'rush') + t.hw + t.hh) return;
    const mid = roomOf(t), far = (b: Pt[]) => b.reduce((n, p) => n + dist(p, mid), 0), top = floorsOf(t);
    /** Every way to stand on a floor, those in the middle first, and what the first of them is worth after each action. */
    const floors = Array.from({ length: top }, (_, floor) => ({ floor, spots: berths(s, u, i, floor).sort((a, b) => far(a) - far(b)), done: false })).filter(f => f.spots.length);
    const value = (path: Path, shoots: boolean) => within(u, path, () => standValue(s, u, gun, k) + (shoots ? shotValue(s, u, false) : 0)) - here + mines;
    for (const action of ['advance', 'rush'] as const) {
      const shoots = hasGun && (action === 'advance' || unitHas(u, 'Quick Shot'));
      // Finding the way in is slow, so only for floors that would be better than what there is.
      const good = floors.filter(({ floor, spots: [b], done }) => !done && value({ pts: b, len: 0, difficult: false, dangerous: false, jumps: [], lanes: b.map(p => [p]), into: i, ...(floor ? { floor } : {}) }, shoots) > best.score);
      const way = good.length ? access(s, u, i, moveOf(u, action)) : null;
      if (way) for (const f of good) {
        let path: Path | null = null;
        for (const b of f.spots) if ((path = settleIn(s, way, b, f.floor))) break;
        if (!path) continue;
        f.done = true;
        if (path.dangerous) continue;
        const last = path.pts[path.pts.length - 1];
        consider(value(path, shoots), { t: 'activate', unit: u.id, action, to: { x: last.x, y: last.y }, into: i, ...(f.floor ? { floor: f.floor } : {}) });
      }
    }
  });

  const max = moveOf(u, 'charge');
  const charges: { t: Unit; score: number }[] = [];
  for (const t of foesOf(s, u)) {
    if (gap(u, t) > rangeOn(max, t, true)) continue;
    const out = meleeOut(s, u, t, true);
    if (out <= 0) continue;
    const left = Math.max(0, 1 - out / woundsLeft(t));
    const back = meleeOut(s, t, u, false) * left;
    const score = worth(t, out) * k.chargeDealt - worth(u, back) * k.chargeTaken + (out > back ? 8 : -6)
      + s.objectives.reduce((a, o) => a + (gapTo(t, o) <= 3 ? 12 : 0), 0);
    if (score > Math.max(best.score, floor)) charges.push({ t, score });
  }
  // Finding a route is the slowest part, so start with the best charge and stop at the first that works.
  for (const { t, score } of charges.sort((a, b) => b.score - a.score)) {
    const path = chargePath(s, u, t, max, false);
    if (!path || path.dangerous) continue;
    consider(score, { t: 'activate', unit: u.id, action: 'charge', target: t.id });
    break;
  }
  return done();
}

/** Cheap repeatable noise so the AI varies between games without using the game's dice. */
const jitter = (s: GameState, i: number) => {
  const x = Math.sin((s.seq + 1) * 12.9898 + i * 78.233 + s.terrain[0].x * 3.1 + s.salt * 7.77) * 43758.5453;
  return x - Math.floor(x);
};

/** The dice for a mistake, or null if there is none this time. `what` keeps one kind of mistake apart from another. */
function slip(s: GameState, what: string, slips: number): (() => number) | null {
  if (!slips) return null;
  const roll = noise(s, what);
  return roll() < slips ? roll : null;
}
const any = <T>(list: T[], roll: () => number) => list[Math.floor(roll() * list.length)];

function placeObjective(s: GameState, me: Player): Action {
  let best: Pt | null = null, top = -Infinity, i = 0;
  for (let x = 3; x <= BOARD - 3; x += 1.5) for (let y = 1; y < BOARD; y += 1.5) {
    const p = { x, y };
    if (betweenZones(s, p) < 1) continue;
    if (!canPlaceObjective(s, p)) continue;
    const v = jitter(s, i++) * 14 - depth(me, y) * 0.5;
    if (v > top) { top = v; best = p; }
  }
  return { t: 'objective', to: best ?? { x: BOARD / 2, y: BOARD / 2 } };
}

/** No spot on the grid these AIs look at. While deploying the unit then waits, if there really is no room, or takes the first spot there is. */
function stuck(s: GameState, u: Unit): Action {
  if (s.phase !== 'deploy') return { t: 'pass' };
  for (let x = 0.5; x < BOARD; x += 0.5) for (let y = 0.5; y < BOARD; y += 0.5) if (canDeploy(s, u, { x, y })) return { t: 'deploy', unit: u.id, to: { x, y } };
  return { t: 'reserve', unit: u.id };
}

function place(s: GameState, me: Player, slips: number): Action {
  const list = placeable(s, me);
  if (s.phase === 'deploy' && !list.length) return { t: 'deployed' };
  const u = list[0];
  if (s.phase === 'deploy' && (ambusher(u) || unitHas(u, 'Scout'))) return { t: 'reserve', unit: u.id };
  const roll = slip(s, 'place', slips);
  if (roll) {
    const spots: Pt[] = [];
    for (let x = 1.5; x <= BOARD - 1.5; x += 1.5) for (let y = 1.5; y <= BOARD - 1.5; y += 1.5) if (canDeploy(s, u, { x, y })) spots.push({ x, y });
    return spots.length ? { t: 'deploy', unit: u.id, to: any(spots, roll) } : stuck(s, u);
  }
  const gun = shooty(s, u) && reachOf(u) >= 18;
  let best: Pt | null = null, top = -Infinity, i = 0;
  for (let x = 1.5; x <= BOARD - 1.5; x += 1.5) for (let y = 1.5; y <= BOARD - 1.5; y += 1.5) {
    const p = { x, y }, d = depth(me, y);
    if (s.phase !== 'ambush' && outOfZone(s, me, p) > 9) continue;
    if (!canDeploy(s, u, p)) continue;
    const goal = Math.max(0, ...s.objectives.map(o => {
      const crowd = s.units.filter(f => f.status === 'board' && f.owner === me && dist(f.models[0], p) < 9).length;
      return (o.owner === me ? 20 : 40) - dist(o, p) - crowd * 7;
    }));
    let v = goal + (gun ? -d * 0.4 : d * 0.5) + jitter(s, i++) * 3;
    if (s.terrain.some(t => (t.kind === 'ruin' || t.kind === 'woods') && ptInside(p, t))) v += 5;
    if (s.terrain.some(t => t.kind === 'mines' && dist(t, p) < t.hw + 1.5)) v -= 30;
    if (v > top) { top = v; best = p; }
  }
  return best ? { t: 'deploy', unit: u.id, to: best } : stuck(s, u);
}

/** Any weapon at anything it can reach, however pointless. */
function wildShot(s: GameState, u: Unit, roll: () => number): Action {
  const all = u.def.weapons.flatMap((_, i) => foesOf(s, u).filter(t => canShoot(s, u, i, t)).map((t): Action => ({ t: 'shoot', weapon: i, target: t.id })));
  return all.length ? any(all, roll) : { t: 'end' };
}

function nextShot(s: GameState, u: Unit, slips: number): Action {
  const roll = slip(s, 'shot', slips);
  if (roll) return wildShot(s, u, roll);
  let best: Action = { t: 'end' }, top = 0;
  const hold = s.active!.action === 'hold';
  u.def.weapons.forEach((w, i) => {
    for (const t of foesOf(s, u)) {
      if (!canShoot(s, u, i, t)) continue;
      const v = worth(t, expected(s, u, w, shooters(s, u, w, t, hold), t, { melee: false, charging: false, hold }))
        * (s.active!.targets.includes(t.id) ? 1.15 : 1);
      if (has(w, 'Limited') && v < 10 && s.round < ROUNDS) continue;
      if (v > top) { top = v; best = { t: 'shoot', weapon: i, target: t.id }; }
    }
  });
  return best;
}

/** What a spell is worth against or for one unit, if it works. */
function spellValue(s: GameState, x: Spell, t: Unit): number {
  if (x.kind === 'hits') return worth(t, spellWounds(s, x, t));
  const near = Math.min(...foesOf(s, t).map(f => gap(f, t)));
  const share = woundsLeft(t) / totalWounds(t.def), pts = (t.def.points || 40) * share;
  switch (BOONS[x.gives]) {
    case 'attack': return t.activated || near > 24 ? 0 : pts * 0.12;
    case 'defend': return near > 24 ? 0 : pts * (foesOf(s, t).some(f => !f.activated) || x.kind === 'curse' ? 0.15 : 0.05);
    case 'move': return t.activated ? 0 : pts * 0.06;
    default: return pts * 0.04;
  }
}

/** One token shifts the roll by 1, so it is worth a sixth of the spell. */
const TOKEN = 4;

/** Any spell on anyone it can reach, or none at all. */
function wildCast(s: GameState, u: Unit, roll: () => number): Action {
  const all: Action[] = [{ t: 'end' }];
  s.spells[u.owner].forEach((x, i) => {
    if (!canCast(s, u, i)) return;
    const left = spellTargets(s, u, x).map(t => t.id), targets: string[] = [];
    while (left.length && targets.length < x.targets) targets.push(...left.splice(Math.floor(roll() * left.length), 1));
    if (targets.length) all.push({ t: 'cast', spell: i, targets, boost: 0 });
  });
  return any(all, roll);
}

function cast(s: GameState, u: Unit, slips: number): Action {
  const roll = slip(s, 'cast', slips);
  if (roll) return wildCast(s, u, roll);
  const hurt = mendable(s, u).sort((a, b) => b.def.points - a.def.points)[0];
  if (hurt) return { t: 'mend', unit: hurt.id };
  let best: Action = { t: 'end' }, top = 0.8;
  s.spells[u.owner].forEach((x, i) => {
    if (!canCast(s, u, i)) return;
    const list = spellTargets(s, u, x).map(t => ({ t, v: spellValue(s, x, t) })).filter(e => e.v > 0)
      .sort((a, b) => b.v - a.v).slice(0, x.targets);
    const v = list.reduce((a, e) => a + e.v, 0);
    if (!list.length || v / x.cost <= top) return;
    top = v / x.cost;
    const extra = v / 6 > TOKEN ? Math.min(2, spare(s, u, u.owner) - x.cost) : 0;
    best = { t: 'cast', spell: i, targets: list.map(e => e.t.id), boost: Math.max(0, extra) };
  });
  return best;
}

function dispel(s: GameState, p: { unit: string; spell: number; targets: string[] }, me: Player): Action {
  const x = s.spells[unitOf(s, p.unit).owner][p.spell];
  const v = p.targets.reduce((a, id) => a + spellValue(s, x, unitOf(s, id)), 0);
  return { t: 'dispel', n: v / 6 > TOKEN ? Math.min(2, spare(s, unitOf(s, p.unit), me)) : 0 };
}

/** Any unit, with any kind of move it could make, however poor. Taking only the second or third best still beats Official. */
function mistake(s: GameState, me: Player, k: Weights, roll: () => number): Action {
  const all: Option[] = [];
  for (const u of ready(s, me)) bestActivation(s, u, k, -Infinity, all);
  return any(all, roll).action;
}

const choose = (state: GameState, k: Weights, slips: number): Action => { const s = structuredClone(state); return withFreeMoves(s, () => plan(s, k, slips)); };

function plan(s: GameState, k: Weights, slips: number): Action {
  const me = actor(s), p = s.pending[0];
  if (p?.t === 'strikeBack') return { t: 'strikeBack', yes: true };
  if (p?.t === 'dispel') return dispel(s, p, me);
  if (p) return nudge(s);
  if (counting(s)) return { t: 'markers', n: null };
  if (s.phase === 'objectives') return placeObjective(s, me);
  if (s.phase !== 'play') return place(s, me, slips);
  if (s.active?.stage === 'cast') return cast(s, unitOf(s, s.active.unit), slips);
  if (s.active) return nextShot(s, unitOf(s, s.active.unit), slips);
  const roll = slip(s, 'slip', slips);
  if (roll) return mistake(s, me, k, roll);
  let best: Option | null = null;
  for (const u of ready(s, me)) {
    const o = bestActivation(s, u, k, best?.score ?? -Infinity);
    if (!best || o.score > best.score) best = o;
  }
  return best!.action;
}

export interface Style { weights?: Partial<Weights>; /** How often it makes a mistake when it deploys, picks a unit and a move, shoots or casts, from 0 to 1. */ slips?: number }

export const tactical = ({ weights = {}, slips = 0 }: Style = {}, about: Partial<Omit<AI, 'choose'>> = {}): AI => ({
  id: 'tactical', name: 'Tactical',
  blurb: 'Weighs up every move for objectives, damage and safety. A tougher fight.',
  ...about,
  choose: s => choose(s, { ...WEIGHTS, ...weights }, slips),
});
