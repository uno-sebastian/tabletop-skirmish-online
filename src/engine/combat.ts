import type { GameState, Pt, Rule, Spell, Unit, Weapon, Wild } from './types';
import { armed, atHalf, baseRadius, closeHunter, endAuras, giftText, has, isRanged, rangeOn, unitHas, useBoons, val } from './rules';
import { baseInside, dist, gap, ptInside, visiblePoints, wallBetween } from './geometry';
import { d6, roll } from './rng';
import { edge } from './challenge';
import { storeysApart } from './buildings';
import { sameRoom, standing } from './movement';

export interface AttackOpts { melee: boolean; charging: boolean; hold: boolean; wild?: Wild | null }

/** How many models in the unit still carry this weapon (carriers are removed last). */
export const carriers = (u: Unit, w: Weapon) => Math.min(w.count ?? u.def.models, u.models.length);

/** Carriers in range and line of sight of the target. */
export function shooters(s: GameState, u: Unit, w: Weapon, t: Unit, hold: boolean): number {
  const rr = baseRadius(u.def) + baseRadius(t.def);
  const blind = hold && has(armed(u, w, false), 'Indirect'), range = rangeOn(w.range, t);
  return u.models.slice(0, carriers(u, w)).filter(m =>
    t.models.some(n => dist(m, n) - rr <= range
      && (blind || visiblePoints(m, n, baseRadius(t.def), s.terrain, u, t) > 0))).length;
}

/** Is this model in cover terrain, or in a building? Groups need the whole base inside, single models most of it. */
export const inCoverTerrain = (s: GameState, u: Unit, m: Pt) => u.inside !== undefined || s.terrain.some(t => (t.kind === 'woods' || t.kind === 'ruin')
  && (u.def.models > 1 ? baseInside(m, baseRadius(u.def), t) : ptInside(m, t)));

export function inCover(s: GameState, u: Unit, t: Unit, w: Weapon, hold: boolean): boolean {
  w = armed(u, w, false);
  if (has(w, 'Blast') || has(w, 'Ignores Cover')) return false;
  const ignoreSight = hold && has(w, 'Indirect');
  const r = baseRadius(t.def);
  const covered = t.models.filter(n => {
    if (inCoverTerrain(s, t, n)) return true;
    if (ignoreSight) return false;
    const from = u.models.reduce((a, b) => (dist(b, n) < dist(a, n) ? b : a));
    return wallBetween(from, n, s.terrain, u, t) || visiblePoints(from, n, r, s.terrain, u, t) <= 2;
  }).length;
  return covered * 2 > t.models.length;
}

export function canShoot(s: GameState, u: Unit, i: number, t: Unit): boolean {
  const a = s.active, w = u.def.weapons[i];
  if (!a || a.unit !== u.id || a.stage !== 'shoot' || !w || !isRanged(w)) return false;
  if (t.owner === u.owner || t.status !== 'board') return false;
  if (a.fired.includes(i) || u.spent.includes(i)) return false;
  if (!a.targets.includes(t.id) && a.targets.length >= 2) return false;
  return shooters(s, u, w, t, a.action === 'hold') > 0;
}

/** Enemies the unit could shoot at after moving to `to` with this action, or into a building. For showing while a move is being planned. */
export function targetsFrom(s: GameState, u: Unit, to: Pt, action: 'hold' | 'advance' | 'rush', into?: number, floor?: number): string[] {
  if (action === 'rush' && !unitHas(u, 'Quick Shot')) return [];
  const there = action === 'hold' ? u : standing(s, u, to, into, floor);
  return s.units.filter(t => t.owner !== u.owner && t.status === 'board'
    && u.def.weapons.some((w, i) => isRanged(w) && !u.spent.includes(i) && shooters(s, there, w, t, action === 'hold') > 0)).map(t => t.id);
}

const ignoresRegen = (w: Weapon) =>
  ['Bane', 'Rending', 'Unstoppable', 'Ignores Regeneration', 'Disintegrate', 'Puncture'].some(n => has(w, n));

interface Profile {
  need: number;
  mod: number;
  fatigued: boolean;
  extraOnSix: number;
  /** Extra AP on natural 6s to hit. */
  sixAp: number;
  ap: number;
  /** Bonus to the target's defense rolls. */
  def: number;
  cover: boolean;
  /** The target re-rolls natural 6s to block. */
  reroll: boolean;
  /** Extra wounds for each natural 1 to block. */
  shred: number;
  /** This is the closest enemy it could attack. Only worked out for units with a rule about it. */
  near: boolean;
}

/**
 * Is `t` the closest enemy this weapon could be fired at, or that the unit could charge? Striking back is neither. Before a charge, any closer
 * enemy counts, because looking for a route to each would be too slow for the AIs. The charge itself does look, see `Active.near`.
 */
function nearest(s: GameState, u: Unit, w: Weapon, t: Unit, o: AttackOpts): boolean {
  if (!closeHunter(u) || (o.melee && !o.charging)) return false;
  if (o.melee && s.active?.unit === u.id && s.active.foe === t.id) return s.active.near;
  const g = gap(u, t) - 1e-6;
  return !s.units.some(e => e.owner === t.owner && e.status === 'board' && gap(u, e) < g && (o.melee || shooters(s, u, w, e, o.hold) > 0));
}

/** One of these is rolled each time the unit attacks. */
const isWild = (u: Unit, melee: boolean) =>
  unitHas(u, 'Unpredictable') || unitHas(u, melee ? 'Unpredictable Fighter' : 'Unpredictable Shooter');

/** Rolls for Unpredictable rules, or returns null when the unit has none. */
export function rollWild(s: GameState, u: Unit, melee: boolean): Wild | null {
  if (!isWild(u, melee)) return null;
  const d = d6(s), w: Wild = d <= 3 ? 'ap' : 'hit';
  s.log.push({ k: 'dice', p: u.owner, dice: [d], text: `${u.def.name} is unpredictable: ${w === 'ap' ? 'AP(+1)' : '+1 to hit'}` });
  return w;
}

function profile(s: GameState, u: Unit, w: Weapon, t: Unit, o: AttackOpts): Profile {
  const g = gap(u, t), far = !o.melee && g > 9;
  const charge = o.melee && o.charging, thrust = charge && has(w, 'Thrust');
  const big = t.def.tough >= 9, strong = !atHalf(t);
  const cover = !o.melee && inCover(s, u, t, w, o.hold), near = nearest(s, u, w, t, o);
  const n = (yes: boolean, x = 1) => (yes ? x : 0);
  const penalty = n(far && unitHas(t, 'Stealth')) + n(unitHas(t, 'Evasive')) + n(o.melee && unitHas(t, 'Melee Evasion'))
    + n(o.melee && unitHas(t, 'Dodge') && !t.fatigued) + n((!o.melee || o.charging) && unitHas(t, 'Screened') && !t.moved);
  return {
    need: has(w, 'Reliable') ? 2 : u.def.quality,
    mod: n(thrust) + n(unitHas(u, 'Precise')) + n(!o.melee && unitHas(u, 'Good Shot')) - n(!o.melee && unitHas(u, 'Bad Shot'))
      - n(unitHas(u, 'Imprecise')) - (has(w, 'Unstoppable') ? 0 : penalty) + n(o.wild === 'hit') + edge(s, u.owner).hit,
    fatigued: o.melee && (u.fatigued || u.shaken),
    extraOnSix: n(has(w, 'Surge')) + n(charge && unitHas(u, 'Furious')) + n(far && unitHas(u, 'Relentless'))
      + n(near && unitHas(u, 'Brutal')) + n(near && !o.melee && unitHas(u, 'Brutal Gunner')),
    sixAp: n(has(w, 'Rending'), 4) + n(has(w, 'Shatter'), 3) + n(has(w, 'Fracture'), 2),
    ap: val(w, 'AP') + n(thrust) + n(charge && unitHas(u, 'Piercing Charge')) + n(far && unitHas(u, 'Piercing Marksman'))
      + n(big && charge && unitHas(u, 'Melee Slayer'), 2) + n(big && (charge || (!o.melee && o.hold)) && unitHas(u, 'Slayer'), 2)
      + n(has(w, 'Purge') && (t.shaken || t.fatigued), 2) + n(has(w, 'Destructive') && strong)
      + n(has(w, 'Disintegrate') && big, 2) + n(has(w, 'Puncture') && t.def.defense <= 3, 2) + n(o.wild === 'ap') + n(near && unitHas(u, 'Piercing Warrior')),
    def: n(cover) + n(unitHas(t, 'Shielded')) - n(unitHas(t, 'Exposed')) + edge(s, t.owner).def,
    cover,
    reroll: has(w, 'Bane') || has(w, 'Lacerate') || (has(w, 'Decimate') && strong) || (!o.melee && has(w, 'Smash') && g > w.range / 2),
    shred: n(has(w, 'Shred')) + n(near && unitHas(u, 'Violent')),
    near,
  };
}

/** The unmodified face needed: 6 always succeeds, 1 always fails. */
const face = (need: number, mod: number) => Math.max(2, Math.min(6, need - mod));
/** Fortified takes 1 off, but never below 0. */
const apOn = (t: Unit, ap: number) => (unitHas(t, 'Fortified') ? Math.max(0, ap - 1) : ap);

function average(u: Unit, w: Weapon, n: number, t: Unit, p: Profile): number {
  const six = p.fatigued ? 0 : 1 / 6;
  const dice = n * w.attacks * (1 + (unitHas(u, 'Predator') ? six : 0));
  const pHit = p.fatigued ? 1 / 6 : (7 - face(p.need, p.mod)) / 6;
  const blast = Math.min(Math.max(1, val(w, 'Blast')), t.models.length);
  const fail = (ap: number) => {
    const miss = 1 - (7 - face(t.def.defense, p.def - apOn(t, ap))) / 6;
    return miss + (p.reroll ? miss / 6 : 0) + p.shred / 6;
  };
  const keen = p.sixAp ? six : 0;
  let wounds = dice * blast * ((pHit - keen + p.extraOnSix * six) * fail(p.ap) + keen * fail(p.ap + p.sixAp));
  wounds *= Math.min(Math.max(1, val(w, 'Deadly')), t.def.tough);
  for (const need of ignoreRolls(t, !ignoresRegen(w), false)) wounds *= (need - 1) / 6;
  return wounds;
}

/** Versatile Expert and Versatile Warrior pick the better bonus for each attack. */
function versatile(s: GameState, u: Unit, w: Weapon, t: Unit, o: AttackOpts): Profile {
  w = armed(u, w, o.melee);
  const p = profile(s, u, w, t, o);
  if (!unitHas(u, 'Versatile Expert') && !(p.near && unitHas(u, 'Versatile Warrior'))) return p;
  const hit = { ...p, mod: p.mod + 1 }, ap = { ...p, ap: p.ap + 1 };
  return average(u, w, 1, t, hit) >= average(u, w, 1, t, ap) ? hit : ap;
}

/** Average wounds this attack should cause, for the UI preview and the AI. */
export function expected(s: GameState, u: Unit, w: Weapon, n: number, t: Unit, o: AttackOpts): number {
  w = armed(u, w, o.melee);
  if (o.wild || !isWild(u, o.melee)) return average(u, w, n, t, versatile(s, u, w, t, o));
  return (['hit', 'ap'] as Wild[]).reduce((a, wild) => a + average(u, w, n, t, versatile(s, u, w, t, { ...o, wild })) / 2, 0);
}

/** Rolls that ignore wounds, as the lowest successful face. */
function ignoreRolls(t: Unit, regen: boolean, spell: boolean): number[] {
  const out: number[] = [];
  if (regen && unitHas(t, 'Regeneration')) out.push(5);
  if (unitHas(t, 'Protected')) out.push(6);
  if (unitHas(t, 'Spell Resistance')) out.push(spell ? 2 : 6);
  return out;
}

export interface WoundOpts { regen?: boolean; spell?: boolean; /** Nothing can ignore these. */ sure?: boolean }

/** Takes a unit out of the game, with its auras. */
export function destroy(s: GameState, u: Unit, how: string) {
  u.status = 'dead';
  u.models = [];
  s.log.push({ k: 'bad', p: u.owner, text: `${u.def.name} ${how}` });
  for (const x of endAuras(s.units, u)) s.log.push({ k: 'info', p: u.owner, text: `${x.unit.def.name} loses ${x.gifts.map(giftText).join(' and ')}` });
}

/** Puts wounds on the unit. `packets` that don't carry over come from Deadly. Returns wounds suffered. */
export function applyWounds(s: GameState, t: Unit, packets: number[], o: WoundOpts = {}): number {
  let taken = 0;
  for (let w of packets) {
    if (!t.models.length) break;
    for (const need of o.sure ? [] : ignoreRolls(t, o.regen !== false, !!o.spell)) {
      if (!w) break;
      const d = roll(s, w);
      const saved = d.filter(x => x >= need).length;
      s.log.push({ k: 'dice', p: t.owner, text: `${t.def.name} ignores ${saved}`, dice: d, need });
      w -= saved;
    }
    const m = t.models[t.models.length - 1];
    const dealt = Math.min(w, t.def.tough - m.w);
    m.w += dealt;
    taken += dealt;
    if (m.w >= t.def.tough) t.models.pop();
  }
  t.hurt += taken;
  if (!t.models.length) {
    destroy(s, t, 'destroyed');
  } else if (taken) {
    s.log.push({ k: 'info', p: t.owner, text: `${t.def.name} takes ${taken} wound${taken > 1 ? 's' : ''}` });
  }
  return taken;
}

/** What the defender's rolls depend on. */
interface Guard { def: number; cover: boolean; reroll: boolean; shred: number; spell?: boolean }

function blockHits(s: GameState, t: Unit, w: Weapon | null, hits: number[], g: Guard) {
  if (!hits.length || !t.models.length) return;
  const dice: number[] = [];
  let fails = 0;
  const need = (ap: number) => face(t.def.defense, g.def - apOn(t, ap));
  for (const ap of hits) {
    let d = d6(s);
    if (d === 6 && g.reroll) d = d6(s);
    dice.push(d);
    if (d < need(ap)) fails++;
    if (d === 1) fails += g.shred;
  }
  const same = hits.every(a => a === hits[0]);
  s.log.push({
    k: 'dice', p: t.owner, dice, need: same ? need(hits[0]) : undefined,
    text: `${t.def.name} blocks${g.cover ? ' (cover)' : ''}: ${fails} wound${fails === 1 ? '' : 's'} through`,
  });
  const deadly = w ? val(w, 'Deadly') : 0;
  applyWounds(s, t, Array(fails).fill(deadly || 1), { regen: !(w && ignoresRegen(w)), spell: g.spell });
}

/** Resolves one weapon's attack in full. Returns the units that were attacked. */
export function attack(s: GameState, u: Unit, w: Weapon, n: number, t: Unit, o: AttackOpts): Unit[] {
  w = armed(u, w, o.melee);
  const p = versatile(s, u, w, t, o);
  const need = p.fatigued ? 6 : face(p.need, p.mod);
  const dice = roll(s, n * w.attacks);
  // Predator attacks can't make more of themselves.
  if (unitHas(u, 'Predator') && !p.fatigued) dice.push(...roll(s, dice.filter(d => d === 6).length));
  const hits: number[] = [];
  for (const d of dice) {
    if (d < need) continue;
    const six = d === 6 && !p.fatigued;
    hits.push(p.ap + (six ? p.sixAp : 0));
    if (six) for (let i = 0; i < p.extraOnSix; i++) hits.push(p.ap);
  }
  useBoons(u, 'attack');
  s.log.push({
    k: 'dice', p: u.owner, dice, need,
    text: `${u.def.name}: ${w.name} at ${t.def.name}, ${hits.length} hit${hits.length === 1 ? '' : 's'}`,
  });
  return land(s, w, t, hits, p);
}

/** Splits up Blast hits, then rolls to block. */
function land(s: GameState, w: Weapon, t: Unit, hits: number[], g: Guard): Unit[] {
  useBoons(t, 'defend');
  const blast = val(w, 'Blast');
  if (!blast) {
    blockHits(s, t, w, hits, g);
    return [t];
  }
  // Blast: multiply, then share evenly between the target and its neighbours, max one hit per model.
  const pool = hits.flatMap(h => Array<number>(blast).fill(h)).sort((a, b) => b - a);
  const group = [t, ...s.units.filter(x => x.id !== t.id && x.status === 'board' && x.owner === t.owner && gap(x, t) <= 3)];
  const share = group.map(() => [] as number[]);
  for (let moved = true; pool.length && moved;) {
    moved = false;
    group.forEach((g, i) => {
      if (pool.length && share[i].length < g.models.length) { share[i].push(pool.shift()!); moved = true; }
    });
  }
  const struck = group.filter((_, i) => share[i].length);
  group.forEach((x, i) => {
    if (!share[i].length) return;
    useBoons(x, 'defend');
    blockHits(s, x, w, share[i], { ...g, def: (unitHas(x, 'Shielded') && !g.spell ? 1 : 0) - (unitHas(x, 'Exposed') ? 1 : 0) + edge(s, x.owner).def });
  });
  return struck.length ? struck : [t];
}

/** Hits from a spell: no roll to hit, no cover, no Shielded. */
const asWeapon = (x: Spell): Weapon => ({ name: x.name, range: x.range, attacks: x.hits, rules: x.rules });
const spellGuard = (s: GameState, w: Weapon, t: Unit): Guard => ({
  def: (unitHas(t, 'Exposed') ? -1 : 0) + edge(s, t.owner).def, cover: false, spell: true, reroll: has(w, 'Bane') || has(w, 'Lacerate'), shred: has(w, 'Shred') ? 1 : 0,
});
export function spellHits(s: GameState, x: Spell, t: Unit) {
  const w = asWeapon(x);
  const ap = val(w, 'AP'), six = (has(w, 'Rending') ? 4 : 0) + (has(w, 'Shatter') ? 3 : 0) + (has(w, 'Fracture') ? 2 : 0);
  let list = Array<number>(x.hits).fill(ap);
  // Spells hit automatically, so rules that need a natural 6 roll for it separately.
  if (six || has(w, 'Surge')) {
    const dice = roll(s, x.hits);
    s.log.push({ k: 'dice', dice, need: 6, text: `${x.name} rolls for 6s` });
    list = dice.flatMap(d => (d < 6 ? [ap] : [ap + six, ...(has(w, 'Surge') ? [ap] : [])]));
  }
  land(s, w, t, list, spellGuard(s, w, t));
}
export function spellWounds(s: GameState, x: Spell, t: Unit): number {
  const w = asWeapon(x), g = spellGuard(s, w, t);
  const miss = 1 - (7 - face(t.def.defense, g.def - apOn(t, val(w, 'AP')))) / 6;
  let n = x.hits * (has(w, 'Surge') ? 7 / 6 : 1) * Math.min(Math.max(1, val(w, 'Blast')), t.models.length) * (miss + (g.reroll ? miss / 6 : 0) + g.shred / 6);
  n *= Math.min(Math.max(1, val(w, 'Deadly')), t.def.tough);
  for (const need of ignoreRolls(t, !ignoresRegen(w), true)) n *= (need - 1) / 6;
  return n;
}

/** Hits without a weapon: Impact and Retaliate. */
function plainHits(s: GameState, t: Unit, n: number) {
  blockHits(s, t, null, Array(n).fill(0), { def: +unitHas(t, 'Shielded') - +unitHas(t, 'Exposed') + edge(s, t.owner).def, cover: false, reroll: false, shred: 0 });
}
export function retaliate(s: GameState, u: Unit, t: Unit, wounds: number) {
  const n = wounds * val(u.def, 'Retaliate');
  if (!n || t.status !== 'board') return;
  s.log.push({ k: 'info', p: u.owner, text: `${u.def.name} retaliates with ${n} hits` });
  plainHits(s, t, n);
}
export function ravage(s: GameState, u: Unit, t: Unit, models: number) {
  const x = val(u.def, 'Ravage') + val({ rules: u.auras }, 'Ravage');
  if (!x || !models || u.fatigued || u.shaken) return;
  const dice = roll(s, x * models), n = dice.filter(d => d === 6).length;
  s.log.push({ k: 'dice', p: u.owner, dice, need: 6, text: `${u.def.name} ravages ${t.def.name}` });
  if (n) applyWounds(s, t, Array(n).fill(1));
}

/** Impact hits: no weapon rules, plain Defense roll. */
export function impact(s: GameState, u: Unit, t: Unit, models: number) {
  const x = val(u.def, 'Impact');
  if (!x || u.fatigued) return;
  const dice = roll(s, x * models);
  const hits = dice.filter(d => d >= 2).length;
  s.log.push({ k: 'dice', p: u.owner, dice, need: 2, text: `${u.def.name} slams in, ${hits} hits` });
  plainHits(s, t, hits);
}

/** Models of `u` close enough to strike, and on the same storey. Defenders may step up to 3" first, so they reach further. At a door everyone gets a turn. */
export function strikers(s: GameState, u: Unit, t: Unit, defending: boolean): number {
  if (!sameRoom(u, t)) return u.models.length;
  const reach = baseRadius(u.def) + baseRadius(t.def) + (defending && !unitHas(u, 'Immobile') ? 6 : 3);
  return u.models.filter(m => t.models.some(n => dist(m, n) <= reach && (u.inside !== undefined || !storeysApart(m, n, s.terrain)))).length;
}

export const deadlyFirst = (a: { rules: Rule[] }, b: { rules: Rule[] }) => +has(b, 'Deadly') - +has(a, 'Deadly');
