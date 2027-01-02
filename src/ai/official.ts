import { BOARD, ZONE, type Action, type GameState, type Objective, type Player, type Pt, type Unit, type Weapon } from '../engine/types';
import { outOfZone } from '../engine/layouts';
import { ambusher, armed, baseRadius, has, isMelee, isRanged, moveOf, unitHas, val } from '../engine/rules';
import { dist, formation, gap, gapTo, ptInside, segTerrain, visiblePoints, wallBetween } from '../engine/geometry';
import {
  canDeploy, canPlaceObjective, chargePath, foesOf, isDifficult, reach, type Ground, type Path,
} from '../engine/movement';
import { canShoot, deadlyFirst, expected, inCover, inCoverTerrain, shooters } from '../engine/combat';
import { actor, counting, mayDo, placeable, ready, unitOf } from '../engine/game';
import { canCast, casterLevel, mendable, spellTargets } from '../engine/spells';
import { at, meleeOut, noise, nudge, withFreeMoves, type AI } from './shared';

/**
 * OPR's own AI, from the Solo & Co-Op Rules. Each part names the rule it follows;
 * the rules themselves are in rules/solo.json.
 */

const SECTION = BOARD / 3;
const sectionOf = (x: number) => Math.max(0, Math.min(2, Math.floor(x / SECTION)));
const pick = <T>(list: T[], r: () => number): T => list[Math.floor(r() * list.length)];
const d3 = (r: () => number) => Math.floor(r() * 3);

function shuffle<T>(list: T[], r: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---- Setting up ----

/** solo.objectives */
function placeObjective(s: GameState): Action {
  const r = noise(s, 'objective');
  const h = (BOARD - 2 * ZONE) / 2;
  const order = shuffle([0, 1, 2, 3, 4, 5], r)
    .map(i => ({ x: SECTION * ((i % 3) + 0.5), y: ZONE + h * (Math.floor(i / 3) + 0.5) }));
  const [first, ...rest] = order;
  if (canPlaceObjective(s, first)) return { t: 'objective', to: first };
  for (const to of rest) {
    const d = dist(first, to);
    for (let k = 0.25; k <= d; k += 0.25) {
      const p = { x: first.x + ((to.x - first.x) * k) / d, y: first.y + ((to.y - first.y) * k) / d };
      if (canPlaceObjective(s, p)) return { t: 'objective', to: p };
    }
  }
  // A crowded board can block every line between squares, so take any legal spot.
  for (let x = 1; x < BOARD; x++) for (let y = 0.5; y < BOARD; y++)
    if (canPlaceObjective(s, { x, y })) return { t: 'objective', to: { x, y } };
  return { t: 'objective', to: first };
}

/** solo.deploy.groups: fixed for the whole game, so it is derived from the board instead of stored. */
export function deploySections(s: GameState, me: Player): Map<string, number> {
  const r = noise(s, `groups${me}`, false);
  const units = shuffle(s.units.filter(u => u.owner === me), r);
  let sections: number[];
  do sections = [d3(r), d3(r), d3(r)]; while (sections[0] === sections[1] && sections[1] === sections[2]);
  return new Map(units.map((u, i) => [u.id, sections[i % 3]]));
}

const badGround = (s: GameState, u: Unit) => s.terrain.filter(t =>
  (isDifficult(t) && !unitHas(u, 'Strider') && !unitHas(u, 'Flying')) || (t.kind === 'mines' && !unitHas(u, 'Flying')));

/** solo.deploy.position, solo.special.Scout, solo.special.Ambush */
function place(s: GameState, me: Player): Action {
  const r = noise(s, 'place');
  const list = placeable(s, me);
  if (s.phase === 'deploy') {
    if (!list.length) return { t: 'deployed' };
    const held = list.find(u => ambusher(u) || unitHas(u, 'Scout'));
    if (held) return { t: 'reserve', unit: held.id };
  }
  const u = pick(list, r), home = deploySections(s, me).get(u.id)!;
  const bad = badGround(s, u), rad = baseRadius(u.def);
  const spots: { p: Pt; d: number; off: boolean; wrong: boolean }[] = [];
  for (let x = 0.5; x < BOARD; x += 0.5) for (let y = 0.5; y < BOARD; y += 0.5) {
    const p = { x, y };
    if (s.phase !== 'ambush' && outOfZone(s, me, p) > 9) continue;
    if (!canDeploy(s, u, p)) continue;
    const models = formation(p, u.def.models, rad);
    spots.push({
      p, d: Math.min(...s.objectives.map(o => Math.min(...models.map(m => dist(m, o))))),
      off: models.some(m => sectionOf(m.x) !== home),
      wrong: models.some(m => bad.some(t => segTerrain(m, m, t) < rad)),
    });
  }
  if (!spots.length) return s.phase === 'deploy' ? { t: 'reserve', unit: u.id } : { t: 'pass' };
  // Its own section on good ground first; relax only when that is impossible.
  spots.sort((a, b) => +a.off - +b.off || +a.wrong - +b.wrong || a.d - b.d);
  return { t: 'deploy', unit: u.id, to: spots[0].p };
}

// ---- Choosing a unit ----

/** solo.activate.section, solo.activate.shaken */
export function pickUnit(s: GameState, me: Player): Unit {
  const r = noise(s, 'activate');
  const all = ready(s, me), fresh = all.filter(u => !u.shaken);
  const list = fresh.length ? fresh : all;
  const start = d3(r);
  for (let i = 0; i < 3; i++) {
    const here = list.filter(u => sectionOf(u.models[0].x) === (start + i) % 3);
    if (here.length) return pick(here, r);
  }
  return list[0];
}

// ---- Targets ----

/** solo.shoot.closest, solo.shoot.open, solo.special.Blast, solo.special.Deadly */
export function shotTarget(s: GameState, u: Unit, w: Weapon, hold: boolean, valid: Unit[]): Unit | null {
  if (!valid.length) return null;
  const r = noise(s, `shot${u.id}`);
  const key = (t: Unit) => {
    const many = t.def.models > 1;
    const special = has(w, 'Blast') ? +!many : has(w, 'Deadly') ? +many : 0;
    return [special, +inCover(s, u, t, w, hold), +t.activated, gap(u, t)];
  };
  return shuffle(valid, r).map(t => ({ t, k: key(t) })).sort((a, b) => {
    for (let i = 0; i < 4; i++) if (Math.abs(a.k[i] - b.k[i]) > 1e-6) return a.k[i] - b.k[i];
    return 0;
  })[0].t;
}

/** Wounds expected from shooting everything from where `u` stands, or -1 if nothing is in range. */
function volley(s: GameState, u: Unit, hold: boolean): number {
  let sum = -1;
  const used = new Set<string>();
  u.def.weapons.forEach((w, i) => {
    if (!isRanged(w) || u.spent.includes(i)) return;
    const valid = foesOf(s, u).filter(t => (used.size < 2 || used.has(t.id)) && shooters(s, u, w, t, hold) > 0);
    const t = shotTarget(s, u, w, hold, valid);
    if (!t) return;
    used.add(t.id);
    sum = Math.max(sum, 0) + expected(s, u, w, shooters(s, u, w, t, hold), t, { melee: false, charging: false, hold });
  });
  return sum;
}

interface Charge { target: Unit; path: Path; dmg: number }

/** solo.charge.closest, solo.terrain.avoid. `ok` can demand where the charger ends up. */
function bestCharge(s: GameState, u: Unit, ok: (end: Pt) => boolean): Charge | null {
  if ((!u.def.weapons.some(isMelee) && !val(u.def, 'Impact')) || !mayDo(s, u, 'charge')) return null;
  const max = moveOf(u, 'charge');
  const foes = shuffle(foesOf(s, u), noise(s, `charge${u.id}`)).filter(t => gap(u, t) <= max)
    .sort((a, b) => +a.activated - +b.activated || gap(u, a) - gap(u, b));
  const inside = (x: Unit, f: (k: GameState['terrain'][0]) => boolean) =>
    x.models.some(m => s.terrain.some(t => f(t) && ptInside(m, t)));
  for (const target of foes) {
    const path = chargePath(s, u, target, max, false);
    if (!path || !ok(path.pts[path.pts.length - 1])) continue;
    const mines = (t: GameState['terrain'][0]) => t.kind === 'mines';
    if (path.difficult && !inside(target, isDifficult) && !inside(u, isDifficult)) continue;
    if (path.dangerous && !inside(target, mines) && !inside(u, mines)) continue;
    return { target, path, dmg: meleeOut(s, u, target, true) };
  }
  return null;
}

// ---- Moving ----

/** In cover terrain, or behind a wall or mostly hidden from the closest enemy. */
function sheltered(s: GameState, u: Unit): boolean {
  const foe = foesOf(s, u).sort((a, b) => gap(u, a) - gap(u, b))[0];
  const n = u.models.filter(m =>
    inCoverTerrain(s, u, m)
    || (foe && (wallBetween(foe.models[0], m, s.terrain, foe, u) || visiblePoints(foe.models[0], m, baseRadius(u.def), s.terrain, foe, u) <= 2))).length;
  return n * 2 > u.models.length;
}

/** How much progress the AI gives up to end in cover. The rules only say "if possible". */
const DETOUR = 3;

interface Spot extends Pt { g: number }

function spots(s: GameState, u: Unit, max: number, goal: Objective | null): Spot[] {
  const here = u.models[0];
  // solo.terrain.avoid: bad ground only when standing in it already or when the objective is inside it.
  const bad = badGround(s, u);
  const forced = bad.some(t => (goal && ptInside(goal, t)) || u.models.some(m => ptInside(m, t)));
  const ground: Ground = forced ? 'any' : 'clear';
  return [{ x: here.x, y: here.y, g: 0 }, ...reach(s, u, max, ground, 1)];
}

/** Closest to the objective, taking cover on the way (solo.terrain.cover). */
function towards(s: GameState, u: Unit, list: Spot[], goal: Objective): Spot | null {
  if (!list.length) return null;
  // Anywhere inside the seizing range is equally good.
  const scored = list.map(p => ({ p, d: Math.max(2.8, at(u, p, () => gapTo(u, goal))) })).sort((a, b) => a.d - b.d || a.p.g - b.p.g);
  const best = scored[0].d;
  const near = scored.filter(x => x.d <= (best <= 3 ? 3 : best + DETOUR));
  return (near.find(x => at(u, x.p, () => sheltered(s, u))) ?? scored[0]).p;
}

// ---- The decision tree ----

export interface Decision { step: 1 | 2 | 3 | 4 | 5 | 'hold'; action: Action }

/** solo.tree.1 to solo.tree.5. Exported with its step so tests can check the route taken. */
export function decide(s: GameState, u: Unit): Decision {
  const me = u.owner, id = u.id;
  const hold: Action = { t: 'activate', unit: id, action: 'hold' };
  if (u.shaken || unitHas(u, 'Immobile')) return { step: 'hold', action: hold };

  // solo.special.Indirect, solo.special.Relentless
  const inRange = (w: Weapon, i: number) => isRanged(w) && !u.spent.includes(i) && foesOf(s, u).some(t => shooters(s, u, w, t, true) > 0);
  if (u.def.weapons.some((w, i) => (has(armed(u, w, false), 'Indirect') || unitHas(u, 'Relentless')) && inRange(w, i))) return { step: 'hold', action: hold };

  // To stay in a building is to Hold, because an Advance to a spot always leads out of it.
  const advance = (p: Pt): Action => (u.inside !== undefined && p.x === u.models[0].x && p.y === u.models[0].y ? hold
    : { t: 'activate', unit: id, action: 'advance', to: { x: p.x, y: p.y } });
  const rush = (p: Pt): Action => ({ t: 'activate', unit: id, action: 'rush', to: { x: p.x, y: p.y } });
  const charge = (c: Charge): Action => ({ t: 'activate', unit: id, action: 'charge', target: c.target.id });
  const gun = u.def.weapons.some((w, i) => isRanged(w) && !u.spent.includes(i));
  const walk = moveOf(u, 'advance');
  const firing = (list: Spot[]) => (gun && mayDo(s, u, 'advance') ? list.map(p => ({ ...p, dmg: at(u, p, () => volley(s, u, false)) })).filter(p => p.dmg >= 0) : []);
  /** Cover first, then the shortest walk. */
  const settle = <T extends Spot>(list: T[]): T | undefined => {
    const a = [...list].sort((x, y) => x.g - y.g);
    return a.find(p => at(u, p, () => sheltered(s, u))) ?? a[0];
  };
  /** Shoot or charge, whichever does more damage. */
  const attack = (shot: (Spot & { dmg: number }) | undefined, c: Charge | null): Action | null =>
    c && (!shot || c.dmg > shot.dmg) ? charge(c) : shot ? advance(shot) : null;

  const contested = s.objectives.filter(o => o.owner !== me);
  const byDistance = (a: Objective, b: Objective) => gapTo(u, a) - gapTo(u, b);

  const on = contested.filter(o => gapTo(u, o) <= 3).sort(byDistance)[0];
  if (on) {
    const stay = (p: Pt) => at(u, p, () => gapTo(u, on) <= 3);
    const act = attack(settle(firing(spots(s, u, walk, on).filter(stay))), bestCharge(s, u, stay));
    return { step: 2, action: act ?? hold };
  }

  const open = contested.filter(o => !s.units.some(x => x.owner === me && x.status === 'board' && !x.shaken && gapTo(x, o) <= 3));
  const goal = open.sort(byDistance)[0];
  if (goal) {
    const now = gapTo(u, goal);
    const closer = (p: Pt) => at(u, p, () => gapTo(u, goal) < now - 0.05);
    const shots = firing(spots(s, u, walk, goal).filter(closer));
    const best = towards(s, u, shots, goal);
    const act = attack(shots.find(p => p.x === best?.x && p.y === best?.y), bestCharge(s, u, closer));
    if (act) return { step: 4, action: act };
    const to = towards(s, u, spots(s, u, moveOf(u, 'rush'), goal), goal);
    return { step: 4, action: to && to.g > 0 ? rush(to) : hold };
  }

  const act = attack(settle(firing(spots(s, u, walk, null))), bestCharge(s, u, () => true));
  if (act) return { step: 5, action: act };
  const near = [...s.objectives].sort(byDistance)[0];
  const to = near && towards(s, u, spots(s, u, moveOf(u, 'rush'), near), near);
  return { step: 5, action: to && to.g > 0 ? rush(to) : hold };
}

function shoot(s: GameState, u: Unit): Action {
  const hold = s.active!.action === 'hold';
  const order = u.def.weapons.map((w, i) => ({ i, rules: w.rules })).sort(deadlyFirst);
  for (const { i } of order) {
    const t = shotTarget(s, u, u.def.weapons[i], hold, foesOf(s, u).filter(f => canShoot(s, u, i, f)));
    if (t) return { t: 'shoot', weapon: i, target: t.id };
  }
  return { t: 'end' };
}

/** solo.special.Caster. The rules say nothing about helping or resisting spells, so it never spends tokens on that. */
function cast(s: GameState, u: Unit): Action {
  const hurt = mendable(s, u)[0];
  if (hurt) return { t: 'mend', unit: hurt.id };
  const list = s.spells[u.owner], n = list.length;
  const start = d3(noise(s, `cast${u.id}`)) + casterLevel(u);
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!canCast(s, u, i)) continue;
    const near = shuffle(spellTargets(s, u, list[i]), noise(s, `spell${u.id}`))
      .sort((a, b) => +a.activated - +b.activated || gap(u, a) - gap(u, b));
    return { t: 'cast', spell: i, targets: near.slice(0, list[i].targets).map(t => t.id), boost: 0 };
  }
  return { t: 'end' };
}

function plan(s: GameState): Action {
  const me = actor(s), p = s.pending[0];
  if (p?.t === 'strikeBack') return { t: 'strikeBack', yes: true };
  if (p?.t === 'dispel') return { t: 'dispel', n: 0 };
  if (p) return nudge(s);
  if (counting(s)) return { t: 'markers', n: null };
  if (s.phase === 'objectives') return placeObjective(s);
  if (s.phase !== 'play') return place(s, me);
  if (s.active?.stage === 'cast') return cast(s, unitOf(s, s.active.unit));
  if (s.active) return shoot(s, unitOf(s, s.active.unit));
  return decide(s, pickUnit(s, me)).action;
}

export const official: AI = {
  id: 'official', name: 'Official',
  blurb: "OPR's own solo rules. Predictable, and heads straight for objectives.",
  choose(state) { const s = structuredClone(state); return withFreeMoves(s, () => plan(s)); },
};
