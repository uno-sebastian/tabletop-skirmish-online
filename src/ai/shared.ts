import type { Action, GameState, Pt, Unit } from '../engine/types';
import { baseRadius, isMelee, val } from '../engine/rules';
import { dist, formation, gapTo } from '../engine/geometry';
import { BLINK, canNudge, freeMoves, nudgeMax, mayDo, unitOf, type Nudge } from '../engine/game';
import { canBlink, dropTo, follow, inMines, shift, slidesOverMines, type Path } from '../engine/movement';
import { carriers, expected } from '../engine/combat';
import { edge } from '../engine/challenge';

/** An opponent. `choose` must be pure: same state in, same action out, and never touch the game's dice. */
export interface AI {
  id: string;
  name: string;
  blurb: string;
  choose(s: GameState): Action;
}

/** Random numbers derived from the position, so an AI is random between games but repeatable in tests. */
export function noise(s: GameState, salt: string, perTurn = true): () => number {
  const key = `${s.salt}|${JSON.stringify(s.terrain)}|${perTurn ? s.seq : ''}|${salt}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs `f` as if the unit's anchor stood at `p`. Puts back the exact numbers: shifting back would leave
 * rounding errors, and then the AI could find a route that the engine doesn't.
 */
export function at<T>(u: Unit, p: Pt, f: () => T): T {
  const old = u.models.map(m => ({ x: m.x, y: m.y })), { inside, floor } = u;
  if (inside === undefined) shift(u, p);
  // Anywhere else is outside.
  else if (p.x !== old[0].x || p.y !== old[0].y) {
    delete u.inside; delete u.floor;
    formation(p, old.length, baseRadius(u.def)).forEach((q, i) => { u.models[i].x = q.x; u.models[i].y = q.y; });
  }
  try { return f(); } finally { u.models.forEach((m, i) => { m.x = old[i].x; m.y = old[i].y; }); if (inside !== undefined) { u.inside = inside; if (floor) u.floor = floor; } }
}
/** The same as if it stood at the end of a route into a building. */
export function within<T>(u: Unit, path: Path, f: () => T): T {
  const { models: old, inside, floor } = u;
  u.models = old.map(m => ({ ...m }));
  follow(u, path);
  try { return f(); } finally { u.models = old; delete u.inside; delete u.floor; if (inside !== undefined) { u.inside = inside; if (floor) u.floor = floor; } }
}

/** Average wounds `u` deals to `t` in melee. */
export const meleeOut = (s: GameState, u: Unit, t: Unit, charging: boolean) => {
  let w = u.def.weapons.reduce((a, x) => a + (isMelee(x)
    ? expected(s, u, x, carriers(u, x), t, { melee: true, charging, hold: false }) : 0), 0);
  if (charging && !u.fatigued) w += val(u.def, 'Impact') * u.models.length * (5 / 6) * (Math.max(1, t.def.defense - 1 - edge(s, t.owner).def) / 6);
  return w;
};

/** Best spot for a push (off a ledge, or away from objectives) or for a move of its own (towards them). */
export function nudge(s: GameState): Action {
  const pend = s.pending[0] as Nudge, u = unitOf(s, pend.unit), away = pend.t === 'push';
  const max = nudgeMax(pend);
  const cur = u.models[0];
  const value = (p: Pt) => (away && dropTo(s, u, p) ? 20 : 0) + at(u, p, () => Math.min(...s.objectives.map(o => gapTo(u, o)))) * (away ? 1 : -1);
  let best: Pt | null = null, top = value(cur) + 0.1;
  for (let i = 0; i < 16; i++) for (const r of [max / 2, max - 0.01]) {
    const p = { x: cur.x + Math.cos((i * Math.PI) / 8) * r, y: cur.y + Math.sin((i * Math.PI) / 8) * r };
    const v = value(p);
    if (v > top && canNudge(s, u, p, pend) && !(pend.t === 'bound' && slidesOverMines(s, u, p))) { top = v; best = p; }
  }
  return { t: 'move', to: best };
}

/** Where to teleport before this action: closer to the enemy it charges, or to the objective it is heading for. Null if that isn't worth it. */
function blinkSpot(s: GameState, u: Unit, a: Action): Pt | null {
  if (a.t !== 'activate' || a.action === 'hold') return null;
  const max = a.action === 'rush' ? BLINK.rush : BLINK.move, cur = u.models[0];
  const goal = a.action === 'charge' ? unitOf(s, a.target).models[0] : [...s.objectives].sort((x, y) => dist(x, a.to) - dist(y, a.to))[0];
  if (!goal) return null;
  // Anywhere within reach of an objective is equally good.
  const far = (p: Pt) => Math.max(a.action === 'charge' ? 0 : 2.8, at(u, p, () => gapTo(u, goal)));
  let best: Pt | null = null, top = far(cur) - 0.5;
  for (let i = 0; i < 16; i++) for (const r of [max / 2, max - 0.01]) {
    const p = { x: cur.x + Math.cos((i * Math.PI) / 8) * r, y: cur.y + Math.sin((i * Math.PI) / 8) * r }, d = far(p);
    if (d < top && canBlink(s, u, p, max) && !at(u, p, () => inMines(s, u))) { top = d; best = p; }
  }
  return best;
}

/** The same plan, but allowed: after a teleport a unit can't Hold, and after a long one it can only Rush. */
export function allowed(s: GameState, a: Action): Action {
  if (a.t !== 'activate' || !s.start) return a;
  const u = unitOf(s, a.unit), { x, y } = u.models[0];
  if (mayDo(s, u, a.action)) return a;
  if (a.action === 'advance') return { ...a, action: 'rush' };
  return { t: 'activate', unit: a.unit, action: s.start.blink === 'rush' ? 'rush' : 'advance', to: { x, y } };
}

/** Makes an AI's plan, with the free moves that its unit has first. OPR's solo rules don't mention those, so every AI uses them alike. */
export function withFreeMoves(s: GameState, plan: () => Action): Action {
  const p = s.pending[0];
  if (p?.t === 'blink') {
    const u = unitOf(s, p.unit), { x, y } = u.models[0], was = s.start;
    // What would this unit do if it stood here? That may be something else than a moment ago, so a step towards an objective is next best.
    s.pending = [];
    s.start ??= { unit: u.id, bound: true, blink: null, mines: false, cast: [] };
    const a = plan();
    s.pending = [p];
    s.start = was;
    return { t: 'move', to: blinkSpot(s, u, a) ?? blinkSpot(s, u, { t: 'activate', unit: u.id, action: 'advance', to: { x, y } }) };
  }
  const a = allowed(s, plan());
  if (p || a.t !== 'activate') return a;
  const u = unitOf(s, a.unit), free = freeMoves(s, u);
  if (free.includes('bound')) return { t: 'free', unit: u.id, rule: 'bound' };
  return free.includes('blink') && blinkSpot(s, u, a) ? { t: 'free', unit: u.id, rule: 'blink' } : a;
}

