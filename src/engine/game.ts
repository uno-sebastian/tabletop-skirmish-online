import { nameTwins } from './twins';
import {
  ROUNDS, STATE_VERSION, other,
  type Action, type ActionKind, type Start, type Bonuses, type GameState, type Pending, type Player, type Pt, type Team, type Unit,
} from './types';
import { ambusher, armed, atHalf, closeHunter, has, isMelee, moveOf, shareAuras, unitHas, useBoons, val, withArmyRule, woundsLeft } from './rules';
import { dist, gap, gapTo, levelAt } from './geometry';
import { d6, rand, roll } from './rng';
import { mapOf } from './maps';
import { layoutOf } from './layouts';
import { nameOf } from './terrain';
import {
  arrived, canBlink, canPlaceObjective, canSlide, slidesOverMines, chargePath, deployAt, dropTo, enterPath, follow, inMines, landing, pathTo, regroup, separate, shift, standing, FALL_MIN, type Jump, type Path,
  flagSpot, hasRoom,
} from './movement';
import {
  applyWounds, attack, canShoot, carriers, deadlyFirst, destroy, impact, ravage, retaliate, rollWild, shooters, strikers,
} from './combat';
import { edge, rollBurst, score } from './challenge';
import { COMMON_SPELLS, MAX_TOKENS, canCast, mendable, resolveSpell, spare, spellTargets, spendTokens, tried } from './spells';

export class RuleError extends Error {}
const must: (c: unknown, m: string) => asserts c = (c, m) => { if (!c) throw new RuleError(m); };

/** The fewest and most objectives there can be, which is what D3+2 gives. */
export const MARKERS = { least: 3, most: 5 };
/** Nobody has rolled for the number of objectives yet, or chosen it. */
export const counting = (s: GameState) => s.phase === 'objectives' && !s.objectivesTotal;
function setMarkers(s: GameState, n: number) {
  s.objectivesTotal = n;
  s.turn = rand(s) < 0.5 ? 0 : 1;
  s.log.push({ k: 'head', text: `${n} objectives` });
  s.log.push({ k: 'info', p: s.turn, text: `${s.names[s.turn]} places first` });
}

const spellsOf = (t: Team) => structuredClone(t.spells?.length ? t.spells : COMMON_SPELLS);
/** With `ask`, a player decides on the number of objectives first: never the side that deploys last, which is a computer. Otherwise it is rolled at once. */
export function newGame(teams: [Team, Team], names: [string, string], seed: number, deployLast: Player | null = null, map = 'random', bonuses: Bonuses | null = null, ask = false, layout = 'standard'): GameState {
  const s: GameState = {
    v: STATE_VERSION, rng: seed | 0, seq: 0, phase: 'objectives', round: 0, turn: 0, first: 0,
    finishedFirst: null, names, teams: [teams[0].name, teams[1].name], spells: [spellsOf(teams[0]), spellsOf(teams[1])], map: mapOf(map).id, layout: layoutOf(layout).id, swapped: false, salt: Math.floor(rand({ rng: (seed ^ 0x5bf03635) | 0 }) * 1000), terrain: [], objectives: [],
    objectivesTotal: 0, units: [], start: null, active: null, pending: [], passed: [false, false],
    deployLast, challenge: bonuses && { ...bonuses, left: 0 }, winner: null, log: [],
  };
  s.terrain = mapOf(map).build(s);
  const { fixed, total, uneven } = layoutOf(layout);
  if (uneven) s.swapped = rand(s) < 0.5;
  teams.forEach((t, p) => t.units.forEach((def, i) => s.units.push({
    id: `${p}-${i}`, owner: p as Player, def: withArmyRule(t, def), models: [], status: 'waiting',
    activated: false, shaken: false, fatigued: false, ambushRound: 0, spent: [], hurt: 0,
    moved: false, ran: false, tokens: 0, boons: [], auras: [],
  })));
  nameTwins(s.units);
  shareAuras(s.units);
  for (const p of fixed) s.objectives.push({ ...flagSpot(s, p), owner: null });
  if (total) {
    if (fixed.length < total) setMarkers(s, total);
    else {
      s.objectivesTotal = total;
      s.log.push({ k: 'head', text: `${total} objectives` });
      startDeploying(s);
    }
  } else if (ask) {
    s.turn = deployLast === null ? 0 : other(deployLast);
    s.log.push({ k: 'head', text: 'Setting up' });
  } else setMarkers(s, Math.ceil(d6(s) / 2) + 2);
  return s;
}

/** Whose decision the game is waiting on. */
export const actor = (s: GameState): Player => s.pending[0]?.player ?? s.turn;
export const unitOf = (s: GameState, id: string): Unit => {
  const u = s.units.find(x => x.id === id);
  must(u, 'No such unit');
  return u;
};
const board = (s: GameState, p?: Player) =>
  s.units.filter(u => u.status === 'board' && (p === undefined || u.owner === p));
/** Could this unit be the next to activate, as far as its own side goes? After a free move or a spell no other unit can. */
export const fresh = (s: GameState, u: Unit) => u.status === 'board' && !u.activated && (!s.start || s.start.unit === u.id);
export const ready = (s: GameState, p: Player) => board(s, p).filter(u => fresh(s, u));
/** What `s.start` is for a unit that has done nothing yet. */
export const begun = (unit: string): Start => ({ unit, bound: false, blink: null, mines: false, cast: [], used: 0, rough: false, dared: false });
/** How far a unit can go with an action, less what it has moved already to cast a spell. */
export const moveLeft = (s: GameState, u: Unit, a: 'advance' | 'rush' | 'charge'): number => {
  const b = s.start?.unit === u.id ? s.start : null, max = moveOf(u, a);
  return b ? Math.max(0, (b.rough ? Math.min(6, max) : max) - b.used) : max;
};
/** Why an action is no longer open to a unit that has teleported or moved before choosing it, or '' if it is. */
export const whyNot = (s: GameState, u: Unit, a: ActionKind): string => {
  const b = s.start?.unit === u.id ? s.start : null;
  if (!b) return '';
  if (b.used && a === 'hold') return 'It has already moved';
  if (b.used && a !== 'hold' && b.used > moveOf(u, a) + 1e-6) return 'Not enough movement';
  return !b.blink || a === 'rush' || (b.blink === 'move' && a !== 'hold') ? '' : b.blink === 'rush' ? 'After teleporting that far it can only Rush' : 'After teleporting it cannot Hold';
};
/** Is this action still open to a unit? */
export const mayDo = (s: GameState, u: Unit, a: ActionKind) => !whyNot(s, u, a);

/** May this unit cast now? It can before it chooses an action, which includes part of its move, and after moving. Either way before it attacks. */
export const mayCast = (s: GameState, u: Unit): boolean => !s.pending.length && (s.active ? s.active.unit === u.id && (s.active.stage === 'cast' || (s.active.stage === 'shoot' && !s.active.fired.length))
  : s.phase === 'play' && u.owner === s.turn && fresh(s, u) && !u.shaken);

const BOUNDS = ['Bounding', 'Nimble'];
/** How far a teleport goes before an Advance or a Charge, and before a Rush. */
export const BLINK = { move: 3, rush: 6 };
/** The free moves a unit could make now, before it activates. Not in a building: nobody slides or is put down in there. */
export function freeMoves(s: GameState, u: Unit): ('bound' | 'blink')[] {
  if (s.phase !== 'play' || s.active || s.pending.length || u.owner !== s.turn || !fresh(s, u) || u.shaken || u.inside !== undefined || unitHas(u, 'Immobile') || s.start?.used) return [];
  return [...(BOUNDS.some(n => unitHas(u, n)) && !s.start?.bound && !s.start?.blink ? ['bound' as const] : []), ...(unitHas(u, 'Teleport') && !s.start?.blink ? ['blink' as const] : [])];
}

/** Units the current player could place right now. */
export function placeable(s: GameState, p: Player): Unit[] {
  const mine = s.units.filter(u => u.owner === p);
  if (s.phase === 'deploy') return mine.filter(u => u.status === 'waiting');
  if (s.phase !== 'scout' && s.phase !== 'ambush') return [];
  return mine.filter(u => u.status === 'reserve' && (s.phase === 'scout' ? u.late || unitHas(u, 'Scout') : ambusher(u)));
}

/** The side to act places its whole army at once, moving units around freely until it says it is done. */
export const arranging = (s: GameState) => s.phase === 'deploy' && s.deployLast !== null && s.turn !== s.deployLast;

const rollOff = (s: GameState, why: string): Player => {
  const p: Player = rand(s) < 0.5 ? 0 : 1;
  s.log.push({ k: 'info', p, text: `${s.names[p]} wins the roll-off ${why}` });
  return p;
};

/** Pure: returns the next state, or throws RuleError if `by` may not do this. */
export function reduce(prev: GameState, a: Action, by: Player): GameState {
  must(prev.phase !== 'over', 'The game is over');
  must(actor(prev) === by, 'Not your turn');
  const s = structuredClone(prev);
  s.seq++;
  apply(s, a, by);
  // Whatever could still be decided, such as a move after the melee, no longer matters.
  if (s.phase === 'play') wipedOut(s);
  if (s.log.length > 250) s.log.splice(0, s.log.length - 250);
  return s;
}

function startDeploying(s: GameState) {
  s.phase = 'deploy';
  s.log.push({ k: 'head', text: 'Deployment' });
  s.first = s.turn = rollOff(s, s.deployLast === null ? 'and deploys first' : 'and takes the first turn');
  nextPlacement(s, s.turn);
}

/** Takes a unit off the board, or out of the building it is in. */
function lift(u: Unit) { u.models = []; delete u.inside; delete u.floor; delete u.late; }

function apply(s: GameState, a: Action, by: Player) {
  if (s.pending.length) return resolvePending(s, a);
  switch (a.t) {
    case 'markers': {
      must(counting(s), 'The number of objectives is settled');
      if (a.n !== null) {
        must(Number.isInteger(a.n) && a.n >= MARKERS.least && a.n <= MARKERS.most, `Choose ${MARKERS.least} to ${MARKERS.most} objectives`);
        return setMarkers(s, a.n);
      }
      const d = d6(s), n = Math.ceil(d / 2) + 2;
      s.log.push({ k: 'dice', p: by, dice: [d], text: `Number of objectives, D3+2: ${n}` });
      return setMarkers(s, n);
    }
    case 'objective': {
      must(!counting(s), 'First settle how many objectives there are');
      must(s.phase === 'objectives' && canPlaceObjective(s, a.to), 'Objectives go outside both deployment zones, over 9" apart');
      s.objectives.push({ x: a.to.x, y: a.to.y, owner: null });
      s.turn = other(by);
      if (s.objectives.length >= s.objectivesTotal) startDeploying(s);
      return;
    }
    case 'reserve': {
      const u = unitOf(s, a.unit), free = arranging(s);
      must(s.phase === 'deploy' && u.owner === by && (u.status === 'waiting' || (free && u.status === 'board')), 'This unit cannot be held back');
      const may = ambusher(u) || unitHas(u, 'Scout');
      must(may || (u.status === 'waiting' && !hasRoom(s, u)), 'This unit cannot be held back while there is room for it');
      u.status = 'reserve';
      lift(u);
      if (!may) u.late = true;
      if (free) return;
      s.log.push({ k: 'info', p: by, text: `${u.def.name} held in reserve` });
      if (!placeable(s, by).length) nextPlacement(s, other(by));
      return;
    }
    case 'deploy': {
      const u = unitOf(s, a.unit), free = arranging(s);
      const at = u.owner === by && (free || placeable(s, by).includes(u)) ? deployAt(s, u, a.to, a.into, a.floor) : null;
      must(at, 'Cannot deploy there');
      lift(u);
      u.models = at.map(p => ({ ...p, w: 0 }));
      if (a.into !== undefined) { u.inside = a.into; if (a.floor) u.floor = a.floor; }
      u.status = 'board';
      if (free) return;
      if (s.phase === 'ambush') u.ambushRound = s.round;
      s.log.push({ k: 'info', p: by, text: `${u.def.name} ${s.phase === 'ambush' ? 'arrives from ambush' : 'deploys'}` });
      return nextPlacement(s, other(by));
    }
    case 'recall': {
      const u = unitOf(s, a.unit);
      must(arranging(s) && u.owner === by, 'This unit cannot be taken back');
      u.status = 'waiting';
      lift(u);
      return;
    }
    case 'deployed':
      must(arranging(s), 'You are not deploying now');
      must(!placeable(s, by).length, 'Some units are still on the shelf');
      // Only the final arrangement is worth a place in the log.
      for (const u of s.units) if (u.owner === by)
        s.log.push({ k: 'info', p: by, text: `${u.def.name} ${u.status === 'reserve' ? 'held in reserve' : 'deploys'}` });
      return nextPlacement(s, other(by));
    case 'pass':
      must(s.phase === 'ambush' || s.phase === 'scout', 'You cannot pass now');
      s.passed[by] = true;
      return nextPlacement(s, other(by));
    case 'free': {
      const u = unitOf(s, a.unit);
      must(u.owner === by && freeMoves(s, u).includes(a.rule), 'That unit has no free move now');
      if (a.rule === 'blink') { s.pending.push({ t: 'blink', player: by, unit: u.id, max: BLINK.rush }); return; }
      // With both rules it makes both moves, as one.
      const dice = BOUNDS.filter(n => unitHas(u, n)).map(() => d6(s));
      const max = dice.reduce((n, d) => n + Math.ceil(d / 2), 0) + +unitHas(u, 'Bounding');
      s.log.push({ k: 'dice', p: by, dice, text: `${u.def.name} bounds up to ${max}"` });
      s.start = { ...(s.start ?? begun(u.id)), bound: true, mines: inMines(s, u) };
      s.pending.push({ t: 'bound', player: by, unit: u.id, max });
      return;
    }
    case 'activate': return activate(s, a, by);
    case 'shoot': {
      const act = s.active;
      must(act, 'Activate a unit first');
      const u = unitOf(s, act.unit), t = unitOf(s, a.target), w = u.def.weapons[a.weapon];
      must(canShoot(s, u, a.weapon, t), 'That shot is not possible');
      const hold = act.action === 'hold';
      act.wild ??= rollWild(s, u, false);
      const n = shooters(s, u, w, t, hold);
      act.fired.push(a.weapon);
      if (!act.targets.includes(t.id)) act.targets.push(t.id);
      if (has(w, 'Limited')) u.spent.push(a.weapon);
      attack(s, u, w, n, t, { melee: false, charging: false, hold, wild: act.wild });
      if (!hasShot(s, u)) endActivation(s);
      return;
    }
    case 'cast': {
      const early = !s.active;
      must(s.active || typeof a.unit === 'string', 'Choose who casts first');
      const u = unitOf(s, s.active?.unit ?? a.unit!), x = s.spells[by][a.spell];
      must(mayCast(s, u), 'Spells are cast before attacking, by a unit that is not Shaken');
      const ids = Array.isArray(a.targets) ? [...a.targets] : [];
      /** What is wrong with this spell, cast by the unit from where `k` stands. */
      const wrong = (k: Unit) => {
        const at = k === u ? s : { ...s, units: s.units.map(o => (o === u ? k : o)) };
        if (!canCast(at, k, a.spell)) return 'That spell cannot be cast';
        const valid = spellTargets(at, k, x);
        if (!ids.length || ids.length > x.targets || new Set(ids).size !== ids.length || !ids.every(id => valid.some(t => t.id === id))) return 'Choose valid targets';
        return Number.isInteger(a.boost) && a.boost >= 0 && a.boost <= spare(at, k, by) - x.cost ? '' : 'Not enough spell tokens';
      };
      if (a.move) {
        must(early, 'It has already moved');
        const path = partWay(s, u, a.move);
        // Everything is checked before any dice are rolled for the way.
        const no = wrong(path.lanes ? arrived(u, path) : standing(s, u, path.pts[path.pts.length - 1]));
        must(!no, no);
        // It may have fallen or lost its leader to a mine. Then there is no spell, and no tokens are spent.
        if (!stride(s, u, path) || wrong(u)) return;
      } else { const no = wrong(u); must(!no, no); }
      u.tokens -= x.cost;
      spendTokens(s, u, by, a.boost);
      // Having cast, it is the one to activate.
      if (early) s.start ??= begun(u.id);
      tried(s, u).push(a.spell);
      if (a.boost) s.log.push({ k: 'info', p: by, text: `${a.boost} extra token${a.boost > 1 ? 's' : ''} behind ${x.name}` });
      if (spare(s, u, other(by))) {
        s.pending.push({ t: 'dispel', player: other(by), unit: u.id, spell: a.spell, targets: [...ids], boost: a.boost });
        return;
      }
      resolveSpell(s, u, x, ids.map(id => unitOf(s, id)), a.boost);
      return afterSpell(s);
    }
    case 'mend': {
      const act = s.active;
      must(act?.stage === 'cast', 'Mend is used after moving and before attacking');
      const u = unitOf(s, act.unit), t = unitOf(s, a.unit);
      must(mendable(s, u).includes(t), 'That unit cannot be healed');
      const m = t.models[t.models.length - 1], n = Math.min(m.w, Math.ceil(d6(s) / 2));
      m.w -= n;
      act.mended = true;
      s.log.push({ k: 'info', p: by, text: `${u.def.name} heals ${n} on ${t.def.name}` });
      return castOrAttack(s);
    }
    case 'end':
      must(s.active, 'No unit is active');
      if (s.active.stage === 'cast') return attackStage(s);
      return endActivation(s);
    default:
      throw new RuleError('That is not possible right now');
  }
}

/** The way for part of a unit's move. */
function partWay(s: GameState, u: Unit, m: NonNullable<Extract<Action, { t: 'cast' }>['move']>): Path {
  must(m && m.to && Number.isFinite(m.to.x) && Number.isFinite(m.to.y), 'That is not a place');
  must(!unitHas(u, 'Immobile'), 'Immobile units can only Hold');
  must(m.as === 'advance' || m.as === 'rush', 'It can only advance or rush there');
  must(mayDo(s, u, m.as), whyNot(s, u, m.as));
  const max = moveLeft(s, u, m.as);
  must(m.into === undefined || Number.isInteger(m.into), 'That is not a building');
  const path = m.into === undefined ? pathTo(s, u, m.to, max) : enterPath(s, u, m.into, max, m.floor ?? 0, m.to);
  must(path, 'Out of reach');
  return path;
}

/** Makes part of a unit's move before it casts a spell. Returns false if that ended its activation. */
function stride(s: GameState, u: Unit, path: Path): boolean {
  const b = s.start ??= begun(u.id), risky = !b.dared && (b.mines || inMines(s, u) || path.dangerous);
  s.log.push({ k: 'info', p: u.owner, text: `${u.def.name} moves ${path.len.toFixed(1)}"${doorway(s, u, path)}` });
  u.moved = true;
  b.used += path.len;
  b.rough ||= path.difficult;
  const end = () => {
    s.start = null;
    s.active = activation(u, 'advance', b.cast);
    useBoons(u, 'move');
    endActivation(s);
    return false;
  };
  for (const j of path.jumps) if (!jump(s, u, path, j)) return end();
  follow(u, path);
  if (risky) { b.dared = true; if (dangerous(s, u, true)) return end(); }
  return true;
}
/** In the log: where a route leads, if it goes in or out of a building or up or down in it. */
function doorway(s: GameState, u: Unit, path: Path): string {
  const climbed = (path.floor ?? 0) - (u.floor ?? 0);
  return path.into !== undefined && path.into === u.inside ? climbed ? `, ${climbed > 0 ? 'up' : 'down'} the stairs` : ''
    : path.into === undefined ? u.inside === undefined ? '' : `, out of the ${nameOf(s.terrain[u.inside]).toLowerCase()}` : `, into the ${nameOf(s.terrain[path.into]).toLowerCase()}`;
}

/** Gives the next placement to `p`, or whoever still has something to place, or moves the phase on. */
function nextPlacement(s: GameState, p: Player) {
  const open = (q: Player) => !s.passed[q] && placeable(s, q).length > 0;
  if (s.phase === 'deploy' && p === s.deployLast && open(other(p))) p = other(p);
  if (open(p)) { s.turn = p; return; }
  if (open(other(p))) { s.turn = other(p); return; }
  s.passed = [false, false];
  if (s.phase === 'deploy') {
    s.phase = 'scout';
    return nextPlacement(s, s.first);
  }
  if (s.phase === 'scout') return startRound(s, s.first);
  beginTurns(s);
}

function startRound(s: GameState, first: Player) {
  s.round++;
  s.first = s.turn = first;
  s.finishedFirst = null;
  s.passed = [false, false];
  s.log.push({ k: 'head', text: `Round ${s.round}` });
  if (s.challenge) {
    const p = s.challenge.side, e = edge(s, p);
    s.challenge.left = 0;
    if (e.hit) s.log.push({ k: 'info', p, text: `${s.names[p]} is ${e.def ? 'behind' : 'tied'} on objectives: +1 to hit${e.def ? ' and to block' : ''} this round` });
  }
  for (const u of s.units) {
    u.activated = u.fatigued = u.moved = u.ran = false;
    u.hurt = 0;
    if (u.status !== 'dead') u.tokens = Math.min(MAX_TOKENS, u.tokens + val(u.def, 'Caster'));
    if (u.shaken && u.status === 'board' && unitHas(u, 'Steadfast')) {
      const d = d6(s);
      u.shaken = d < 4;
      s.log.push({ k: 'dice', p: u.owner, dice: [d], need: 4, text: `${u.def.name} is Steadfast${d < 4 ? '' : ' and recovers'}` });
    }
  }
  s.phase = 'ambush';
  if (s.round > 1) nextPlacement(s, first);
  else beginTurns(s);
}

function beginTurns(s: GameState) {
  s.phase = 'play';
  passTurn(s, other(s.first));
}

/** Hands the turn over after `p` has acted, ending the round when nobody is left to activate. */
function passTurn(s: GameState, p: Player) {
  const q = other(p);
  if (s.finishedFirst === null) {
    if (!ready(s, p).length) s.finishedFirst = p;
    else if (!ready(s, q).length) s.finishedFirst = q;
  }
  const c = s.challenge, mine = ready(s, p).length, theirs = ready(s, q).length;
  if (c && c.side === p && c.left > 0 && mine) { c.left--; s.turn = p; return; }
  if (!theirs && !mine) return endRound(s);
  s.turn = theirs ? q : p;
  rollBurst(s, theirs || mine, theirs ? mine : 0);
}

/** How close to an objective a unit has to be to seize or contest it, in inches. */
const SEIZE = 3;
export const inRange = (u: Unit, o: Pt) => gapTo(u, o) <= SEIZE;
/** May this unit seize and contest objectives this round? */
export const maySeize = (s: GameState, u: Unit) => !u.shaken && u.ambushRound !== s.round;

function endRound(s: GameState) {
  s.objectives.forEach((o, i) => {
    const near = ([0, 1] as Player[]).map(p => board(s, p).some(u => maySeize(s, u) && inRange(u, o)));
    const now = near[0] && near[1] ? null : near[0] ? 0 : near[1] ? 1 : o.owner;
    if (now !== o.owner) {
      s.log.push(now === null
        ? { k: 'info', text: `Objective ${i + 1} is contested` }
        : { k: 'info', p: now, text: `${s.names[now]} seizes objective ${i + 1}` });
    }
    o.owner = now;
  });
  if (s.round >= ROUNDS) {
    const [a, b] = score(s);
    return finish(s, a === b ? 'draw' : a > b ? 0 : 1, `${a} to ${b} on objectives`);
  }
  startRound(s, s.finishedFirst ?? s.first);
}

export { score };

function finish(s: GameState, w: GameState['winner'], why: string) {
  s.phase = 'over';
  s.winner = w;
  s.active = null;
  s.pending = [];
  s.log.push({ k: 'head', text: w === 'draw' || w === null ? `Draw, ${why}` : `${s.names[w]} wins, ${why}` });
}

/** Ends the game if a side has nothing left, not even in reserve. */
function wipedOut(s: GameState): boolean {
  const left = ([0, 1] as Player[]).map(p => s.units.some(x => x.owner === p && x.status !== 'dead'));
  if (left[0] && left[1]) return false;
  finish(s, left[0] ? 0 : left[1] ? 1 : 'draw', 'the enemy team is wiped out');
  return true;
}

// ---- Activation ----

const activation = (u: Unit, action: ActionKind, cast: number[], foe: string | null = null): NonNullable<GameState['active']> => ({
  unit: u.id, action, stage: 'cast', foe, near: false, fired: [], targets: [], melee: [], cast, mended: false, wild: null,
});

function activate(s: GameState, a: Extract<Action, { t: 'activate' }>, by: Player) {
  const u = unitOf(s, a.unit);
  must(s.phase === 'play' && !s.active, 'You cannot activate a unit now');
  must(u.owner === by && fresh(s, u), 'That unit cannot activate');
  must(mayDo(s, u, a.action), whyNot(s, u, a.action));
  const before = s.start ?? begun(u.id), mined = before.mines;
  s.active = activation(u, a.action, before.cast, a.action === 'charge' ? a.target : null);

  if (u.shaken) {
    must(a.action === 'hold', 'Shaken units must stay idle');
    s.log.push({ k: 'info', p: by, text: `${u.def.name} spends its activation recovering` });
    u.shaken = false;
    s.start = null;
    dangerous(s, u, inMines(s, u));
    return endActivation(s);
  }
  if (a.action === 'hold') {
    s.start = null;
    s.log.push({ k: 'info', p: by, text: `${u.def.name} holds` });
    if (dangerous(s, u, mined || inMines(s, u))) return endActivation(s);
  } else {
    must(!unitHas(u, 'Immobile'), 'Immobile units can only Hold');
    // How far it has gone already is needed to find the way.
    const max = moveLeft(s, u, a.action);
    let path: Path | null;
    let foe: Unit | null = null;
    if (a.action === 'charge') {
      foe = unitOf(s, a.target);
      must(foe.owner !== by && foe.status === 'board', 'Invalid charge target');
      must(u.def.weapons.some(w => isMelee(w)) || val(u.def, 'Impact'), 'This unit has no melee attacks');
      path = chargePath(s, u, foe, max);
      const g = gap(u, foe) - 1e-6;
      s.active.near = closeHunter(u) && !board(s, foe.owner).some(e => gap(u, e) < g && chargePath(s, u, e, max));
    } else if (a.into !== undefined) {
      must(Number.isInteger(a.into), 'That is not a building');
      must(a.to && Number.isFinite(a.to.x) && Number.isFinite(a.to.y), 'That is not a place');
      path = enterPath(s, u, a.into, max, a.floor ?? 0, a.to);
    } else path = pathTo(s, u, a.to, max);
    must(path, a.action === 'charge' ? 'Out of charge reach' : 'Out of reach');
    s.start = null;
    const indoors = doorway(s, u, path), risky = !before.dared && (mined || inMines(s, u) || path.dangerous);
    s.log.push({ k: 'info', p: by, text: !foe && before.used && path.len < 0.05 ? `${u.def.name} ends its ${a.action}` : foe ? `${u.def.name} charges ${foe.def.name}` : `${u.def.name} ${a.action === 'rush' ? 'rushes' : 'advances'} ${path.len.toFixed(1)}"${indoors}` });
    u.moved = true;
    useBoons(u, 'move');
    for (const j of path.jumps) if (!jump(s, u, path, j)) return endActivation(s);
    follow(u, path);
    if (dangerous(s, u, risky)) return endActivation(s);
  }
  castOrAttack(s);
}

/** One roll for the whole unit. Returns false if it fell. */
function jump(s: GameState, u: Unit, path: Path, j: Jump): boolean {
  const n = unitHas(u, 'Strider') ? Math.ceil(j.dice / 2) : j.dice;
  const dice = roll(s, n), ok = dice.every(d => d >= 2);
  s.log.push({ k: 'dice', p: u.owner, dice, need: 2, text: `${u.def.name} jumps${ok ? '' : ' and falls'}` });
  if (ok) return true;
  const a = path.pts[j.i], b = path.pts[j.i + 1];
  shift(u, a);
  const top = Math.max(...u.models.map(m => levelAt(m, s.terrain)));
  fall(s, u, j.fall, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.max(0, top - j.fall));
  return false;
}

/** Drops a unit to the ground, or to a storey at `level`, near a point. One model takes the damage; the rest climb down after it. */
function fall(s: GameState, u: Unit, height: number, near: Pt, level: number) {
  const to = landing(s, u, near, level);
  if (to) shift(u, to);
  if (height < FALL_MIN) return;
  const dice = roll(s, Math.ceil(height)), n = dice.filter(d => d <= 3).length;
  s.log.push({ k: 'dice', p: u.owner, dice, need: 4, text: `${u.def.name} falls ${height}"` });
  if (n) applyWounds(s, u, Array(n).fill(1));
}

/** A spell cast before choosing an action leads back to that choice. */
function afterSpell(s: GameState) { if (s.active) castOrAttack(s); }

/** Could the active unit still shoot at anything, now or once it goes on to shooting? */
export function hasShot(s: GameState, u: Unit): boolean {
  const a = s.active;
  if (!a || a.foe || (a.action === 'rush' && !unitHas(u, 'Quick Shot'))) return false;
  const then: GameState = a.stage === 'cast' ? { ...s, active: { ...a, stage: 'shoot' } } : s;
  return u.def.weapons.some((_, i) => board(s, other(u.owner)).some(e => canShoot(then, u, i, e)));
}

/** Waits while there are spells to cast or friends to mend, then goes on to the attack. Spells can still be cast there until the first shot. */
function castOrAttack(s: GameState) {
  const u = unitOf(s, s.active!.unit);
  if (s.spells[u.owner].some((_, i) => canCast(s, u, i)) || (s.active!.stage === 'cast' && mendable(s, u).length)) return;
  attackStage(s);
}

function attackStage(s: GameState) {
  const act = s.active!, u = unitOf(s, act.unit);
  if (act.foe) {
    const foe = unitOf(s, act.foe);
    // A spell may already have finished the target.
    if (foe.status !== 'board') return finishMelee(s, u, foe);
    return startMelee(s, u, foe);
  }
  // Nothing to shoot at: don't make the player click "end".
  if (!hasShot(s, u)) return endActivation(s);
  act.stage = 'shoot';
}

/** Rolls for dangerous ground. Returns true if the unit was wiped out. */
function dangerous(s: GameState, u: Unit, yes: boolean): boolean {
  if (!yes) return false;
  const dice = roll(s, woundsLeft(u));
  const n = dice.filter(d => d === 1).length;
  s.log.push({ k: 'dice', p: u.owner, dice, need: 2, text: `${u.def.name} crosses dangerous ground` });
  if (n) applyWounds(s, u, Array(n).fill(1));
  return u.status === 'dead';
}

// ---- Melee ----

type Which = 'all' | 'counter' | 'rest';

function strike(s: GameState, u: Unit, t: Unit, charging: boolean, which: Which) {
  const list = u.def.weapons
    .map((x, i) => { const w = armed(u, x, true); return { w, i, rules: w.rules }; })
    .filter(e => isMelee(e.w) && !u.spent.includes(e.i))
    .filter(e => which === 'all' || has(e.w, 'Counter') === (which === 'counter'))
    .sort(deadlyFirst);
  if (list.length && which !== 'rest') ravage(s, u, t, strikers(s, u, t, !charging));
  const wild = list.length && t.status === 'board' ? rollWild(s, u, true) : null;
  for (const { w, i } of list) {
    if (t.status !== 'board' || u.status !== 'board') return;
    const n = Math.min(carriers(u, w), strikers(s, u, t, !charging));
    if (!n) continue;
    if (has(w, 'Limited')) u.spent.push(i);
    const before = t.hurt;
    attack(s, u, w, n, t, { melee: true, charging, hold: false, wild });
    retaliate(s, t, u, t.hurt - before);
  }
}

const hasStrikes = (u: Unit, which: Which) => u.def.weapons.some((w, i) =>
  isMelee(w) && !u.spent.includes(i) && (which === 'all' || has(armed(u, w, true), 'Counter') === (which === 'counter')));

function startMelee(s: GameState, u: Unit, t: Unit) {
  const act = s.active!;
  act.stage = 'melee';
  act.melee = [u.id, t.id];
  impact(s, u, t, strikers(s, u, t, false));
  // Counter weapons go first, but only if their owner is fresh.
  const countered = t.status === 'board' && !t.fatigued && !t.shaken && hasStrikes(t, 'counter');
  if (countered) {
    s.log.push({ k: 'info', p: t.owner, text: `${t.def.name} counters` });
    strike(s, t, u, false, 'counter');
  }
  if (u.status === 'board' && t.status === 'board') strike(s, u, t, true, 'all');
  u.fatigued = true;
  if (u.status === 'board' && t.status === 'board' && hasStrikes(t, countered ? 'rest' : 'all')) {
    s.pending.push({ t: 'strikeBack', player: t.owner, unit: t.id, target: u.id });
    return;
  }
  if (countered) t.fatigued = true;
  finishMelee(s, u, t);
}

function finishMelee(s: GameState, u: Unit, t: Unit) {
  s.active!.stage = 'done';
  const alive = [u, t].filter(x => x.status === 'board');
  if (alive.length < 2) {
    if (alive[0] === u) regroup(s, u, t);
    if (alive.length && !unitHas(alive[0], 'Immobile') && alive[0].inside === undefined)
      s.pending.push({ t: 'consolidate', player: alive[0].owner, unit: alive[0].id });
    else endActivation(s);
    return;
  }
  separate(s, u, t);
  regroup(s, u, t);
  const a = u.hurt + val(t.def, 'Fear'), b = t.hurt + val(u.def, 'Fear');
  if (a === b) s.log.push({ k: 'info', text: 'The melee is a draw' });
  else {
    const [loser, winner] = a > b ? [u, t] : [t, u];
    s.log.push({ k: 'info', p: winner.owner, text: `${winner.def.name} wins the melee` });
    morale(s, loser, true, winner.owner);
  }
  if (!s.pending.length) endActivation(s);
}

// ---- Morale ----

export function moraleQuality(s: GameState, u: Unit): number {
  return Math.min(u.def.quality, ...board(s, u.owner)
    .filter(h => unitHas(h, 'Hero') && !h.shaken && gap(h, u) <= 6).map(h => h.def.quality));
}

/** `attacker` gets to try a push if the unit becomes Shaken. */
function morale(s: GameState, u: Unit, lostMelee: boolean, attacker: Player | null) {
  let ok = false;
  if (u.shaken) s.log.push({ k: 'bad', p: u.owner, text: `${u.def.name} is already Shaken and fails morale` });
  else {
    const mod = +unitHas(u, 'Bravery') + +(unitHas(u, 'Valiant') && !u.moved) - +unitHas(u, 'Wavering');
    const need = Math.max(2, Math.min(6, moraleQuality(s, u) - mod)), d = d6(s);
    ok = d >= need;
    useBoons(u, 'morale');
    s.log.push({ k: 'dice', p: u.owner, dice: [d], need, text: `${u.def.name} ${ok ? 'passes' : 'fails'} morale` });
  }
  if (!ok && unitHas(u, 'Fearless')) {
    const d = d6(s);
    ok = d >= 4;
    s.log.push({ k: 'dice', p: u.owner, dice: [d], need: 4, text: `${u.def.name} is Fearless${ok ? ' and holds firm' : ''}` });
  }
  if (!ok && unitHas(u, 'No Retreat')) {
    const dice = roll(s, woundsLeft(u)), n = dice.filter(d => d <= 3).length;
    s.log.push({ k: 'dice', p: u.owner, dice, need: 4, text: `${u.def.name} will not retreat` });
    if (n) applyWounds(s, u, Array(n).fill(1), { sure: true });
    return;
  }
  if (ok) return;
  if (lostMelee && atHalf(u)) {
    destroy(s, u, 'routs');
    return;
  }
  if (u.shaken) return;
  u.shaken = true;
  s.log.push({ k: 'bad', p: u.owner, text: `${u.def.name} is Shaken` });
  // Nobody can be pushed out of a building.
  if (attacker === null || unitHas(u, 'Immobile') || u.inside !== undefined) return;
  const d = d6(s);
  s.log.push({ k: 'dice', p: attacker, dice: [d], need: 4, text: `${s.names[attacker]} tries to push ${u.def.name}` });
  if (d >= 4) s.pending.push({ t: 'push', player: attacker, unit: u.id });
}

/** Runs end-of-activation morale once, then hands over when no decisions are left. */
function endActivation(s: GameState) {
  if (wipedOut(s)) return;
  const act = s.active!;
  const u = unitOf(s, act.unit);
  act.stage = 'done';
  for (const x of board(s)) {
    if (!x.hurt || !atHalf(x) || act.melee.includes(x.id)) continue;
    x.hurt = 0;
    morale(s, x, false, x.owner === u.owner ? null : u.owner);
  }
  for (const x of s.units) x.hurt = 0;
  if (s.pending.length) return;
  for (const x of board(s)) {
    const shot = x.id === u.id && act.fired.length > 0, fought = act.melee.includes(x.id);
    if (x.ran || x.shaken || x.inside !== undefined || unitHas(x, 'Immobile') || !(unitHas(x, 'Hit & Run') ? shot || fought
      : (shot && unitHas(x, 'Hit & Run Shooter')) || (fought && unitHas(x, 'Hit & Run Fighter')))) continue;
    x.ran = true;
    s.pending.push({ t: 'skirmish', player: x.owner, unit: x.id });
    return;
  }
  for (const x of s.units) x.boons = x.boons.filter(b => !b.used);
  u.activated = true;
  s.active = null;
  // Morale can cost a side its last unit too.
  if (wipedOut(s)) return;
  passTurn(s, u.owner);
}

/** Longest move for a pending decision. */
export const NUDGE = { push: 2, consolidate: 3, skirmish: 3 };
export type Nudge = Exclude<Pending, { t: 'strikeBack' | 'dispel' }>;
export const nudgeMax = (p: Nudge) => ('max' in p ? p.max : NUDGE[p.t]);
export const canNudge = (s: GameState, u: Unit, to: Pt, p: Nudge) =>
  (p.t === 'blink' ? canBlink(s, u, to, p.max) : canSlide(s, u, to, nudgeMax(p), p.t === 'push'));

function resolvePending(s: GameState, a: Action) {
  const p = s.pending[0];
  const u = unitOf(s, p.unit);
  if (p.t === 'strikeBack') {
    must(a.t === 'strikeBack', 'Decide whether to strike back first');
    const foe = unitOf(s, p.target);
    s.pending.shift();
    const countered = !u.fatigued && !u.shaken && hasStrikes(u, 'counter');
    if (a.yes) {
      strike(s, u, foe, false, countered ? 'rest' : 'all');
      u.fatigued = true;
    } else {
      s.log.push({ k: 'info', p: u.owner, text: `${u.def.name} does not strike back` });
      if (countered) u.fatigued = true;
    }
    return finishMelee(s, foe, u);
  }
  if (p.t === 'dispel') {
    must(a.t === 'dispel', 'Decide whether to resist the spell first');
    must(Number.isInteger(a.n) && a.n >= 0 && a.n <= spare(s, u, p.player), 'Not enough spell tokens');
    s.pending.shift();
    spendTokens(s, u, p.player, a.n);
    if (a.n) s.log.push({ k: 'info', p: p.player, text: `${s.names[p.player]} spends ${a.n} to resist` });
    resolveSpell(s, u, s.spells[u.owner][p.spell], p.targets.map(id => unitOf(s, id)), p.boost - a.n);
    return afterSpell(s);
  }
  must(a.t === 'move', p.t === 'push' ? 'Choose where to push the unit' : 'Choose where to move');
  if (a.to) {
    must(canNudge(s, u, a.to, p), 'The unit cannot go there');
    if (p.t === 'bound') { s.start!.mines ||= slidesOverMines(s, u, a.to); u.moved = true; }
    if (p.t === 'blink') s.start = { ...(s.start ?? begun(u.id)), mines: !!s.start?.mines || inMines(s, u), blink: dist(u.models[0], a.to) > BLINK.move + 1e-6 ? 'rush' : 'move' };
    const drop = p.t === 'push' ? dropTo(s, u, a.to) : 0;
    shift(u, a.to);
    s.log.push({ k: 'info', p: p.player, text: p.t === 'push' ? `${u.def.name} is pushed back` : `${u.def.name} ${{ skirmish: 'slips away', consolidate: 'consolidates', bound: 'moves first', blink: 'teleports' }[p.t]}` });
    if (drop) fall(s, u, drop, a.to, Math.min(...u.models.map(m => levelAt(m, s.terrain))));
  }
  s.pending.shift();
  // Its activation has yet to begin.
  if (p.t === 'bound' || p.t === 'blink') return;
  if (!s.pending.length) endActivation(s);
}
