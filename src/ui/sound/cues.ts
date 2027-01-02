import type { GameState, LogEntry, Pt, Spell, Terrain, Weapon } from '../../engine/types';
import { ptInside } from '../../engine/geometry';
import { has, val } from '../../engine/rules';
import { DECK, isContainer } from '../../engine/terrain';
import type { Scene } from './music';
import type { Sound } from './recipes';

/** Works out which sounds belong to what happened. Nothing here makes any noise. */

export type Surface = 'ground' | 'wood' | 'stone' | 'metal';
export type Gun = 'rifle' | 'shotgun' | 'laser' | 'launcher' | 'flame' | 'spit';
export type Blade = 'blade' | 'blunt' | 'claw';
export type Element = 'fire' | 'storm' | 'venom' | 'void' | 'shard' | 'swarm' | 'arcane';

/** Concrete rather than earth. */
const PAVED = ['yard', 'tomb', 'city-1', 'city-4', 'city-6'];
/** What a miniature stands on here, as the models show it. Spots off the board are the wooden frame and shelves. */
export function surfaceAt(terrain: Terrain[], map: string, p: Pt, size: number): Surface {
  if (p.x < 0 || p.y < 0 || p.x > size || p.y > size) return 'wood';
  const here = terrain.filter(t => ptInside(p, t)), top = here.filter(t => t.kind === 'high').sort((a, b) => (b.h ?? 0) - (a.h ?? 0))[0];
  // Platforms have a deck of planks or steel. Houses and towers have tiled roofs.
  if (top) return isContainer(top) || top.art === DECK ? 'metal' : top.art ? 'stone' : 'wood';
  if (here.some(t => t.kind === 'ruin')) return 'wood';
  if (here.some(t => t.kind === 'rubble')) return 'stone';
  return here.length || !PAVED.includes(map) ? 'ground' : 'stone';
}

// Teams can be made by players, so weapons and spells are recognised by their names first and their rules second.
export function gunOf(w: Weapon): Gun {
  if (/flam|fire|burn|inferno|torch|melta/i.test(w.name)) return 'flame';
  if (/acid|spit|spore|venom|bile|toxi|slime/i.test(w.name)) return 'spit';
  if (/scatter|shotgun|buckshot|blunderbuss/i.test(w.name)) return 'shotgun';
  if (/laser|plasma|beam|\barc\b|rail|fusion|ion\b|pulse|energy|lance/i.test(w.name)) return 'laser';
  return /rocket|missile|grenade|mortar|launch|cannon|bomb/i.test(w.name) || val(w, 'Blast') ? 'launcher' : 'rifle';
}
export function bladeOf(w: Weapon): Blade {
  if (/claw|talon|limb|teeth|fang|bite|barb|tail|sting|horn|jaw/i.test(w.name)) return 'claw';
  return /maul|hammer|fist|butt|\bram\b|bar\b|club|mace|staff|punch|shield|stomp|wrench/i.test(w.name) ? 'blunt' : 'blade';
}
export function elementOf(x: Spell): Element {
  if (/fire|flam|burn|cinder|inferno|blaze/i.test(x.name)) return 'fire';
  if (/static|\barc\b|discharge|lightning|thunder|shock|volt|maelstrom|tempest/i.test(x.name)) return 'storm';
  if (/swarm|insect|locust|stinging|brood/i.test(x.name)) return 'swarm';
  if (/acid|caustic|rain|drown|venom|poison|toxi|rot|bile|spore/i.test(x.name)) return 'venom';
  if (/void|beam|dark|shadow|gravit|lance|doom/i.test(x.name)) return 'void';
  if (/shard|drone|blade|splinter|ice|crystal|needle|metal/i.test(x.name)) return 'shard';
  const w = { rules: x.rules } as Weapon;
  return has(w, 'Blast') ? 'fire' : has(w, 'Deadly') || val(w, 'AP') >= 3 ? 'void' : 'arcane';
}

/** The sound of the attack that is being resolved, for each shot or swing of it. */
export interface Attack { sound: Sound; melee: boolean }
const blunt: Attack = { sound: 'swing.blunt', melee: true }, claw: Attack = { sound: 'swing.claw', melee: true };

/** The spell that a log line casts, with the sound of it. Spells of one kind take turns between its two sets. */
function spellIn(l: LogEntry, s: GameState): { sound: Sound; harm: boolean } | null {
  const book = l.p === 0 || l.p === 1 ? s.spells[l.p] : null, name = / casts (.+?)(, which fizzles)?$/.exec(l.text)?.[1];
  const x = book?.find(k => k.name === name);
  if (!x) return null;
  const set = (book!.filter(k => k.kind === x.kind).indexOf(x) % 2) as 0 | 1;
  return x.kind === 'hits' ? { sound: `spell.${elementOf(x)}.${set}`, harm: true } : { sound: x.kind === 'bless' ? `bless.${set}` : `curse.${set}`, harm: false };
}

/** What strikes in this line, or null if nothing does. `s` is the state before it. */
export function attackOf(l: LogEntry, s: GameState): Attack | null {
  if (/ slams in, \d+ hits$/.test(l.text)) return blunt;
  if (/ ravages | retaliates with \d+ hits$/.test(l.text)) return claw;
  const spell = spellIn(l, s);
  if (spell) return spell.harm ? { sound: spell.sound, melee: false } : null;
  if (!/, \d+ hits?$/.test(l.text)) return null;
  for (const u of s.units) if (u.owner === l.p && l.text.startsWith(`${u.def.name}: `)) {
    const w = u.def.weapons.find(k => l.text.startsWith(`${u.def.name}: ${k.name} at `));
    // Some guns can also be used in a melee, but they still sound like guns.
    if (w) return !w.range ? { sound: `swing.${bladeOf(w)}`, melee: true } : { sound: `gun.${gunOf(w)}`, melee: false };
  }
  return null;
}

/** A sound that is made `n` times in quick succession. */
export interface Cue { sound: Sound; n: number }
/** The most shots or swings heard for one roll. A few already sound like a lot. */
const MOST = 5;
const some = (sound: Sound, n: number): Cue[] => (n > 0 ? [{ sound, n: Math.min(MOST, n) }] : []);

/** Special rules and spell tokens that make a noise of their own. */
const POWERS: [RegExp, Sound][] = [
  [/ spends \d+ to resist$/, 'ward'], [/^\d+ extra tokens? behind /, 'surge'], [/ is unpredictable: /, 'wild'],
  [/ is (Fearless and holds firm|Steadfast and recovers)$/, 'resolve'], [/ is (Fearless|Steadfast)$/, 'falter'], [/ will not retreat$/, 'grim'],
  [/ counters$/, 'counter'], [/ slips away$/, 'dash'], [/ bounds up to \d+"$/, 'dash'], [/ teleports$/, 'emerge'], [/ arrives from ambush$/, 'emerge'],
];
/** The words of a spell, before anybody knows whether it works. */
export const castSound = (x: Spell | undefined): Sound => (x?.kind === 'bless' ? 'cast.gift' : 'cast.harm');

/** Somebody is thinking of casting it. */
export const museSound = (x: Spell): Sound => (x.kind === 'bless' ? 'muse.gift' : 'muse.harm');

/**
 * What one line of the log sounds like, once its dice have landed. `attack` is the attack that it belongs to.
 * With `fought`, the dice have already fought it out in the tray, with the noise that goes with it.
 */
export function cuesOf(l: LogEntry, s: GameState, attack: Attack | null, fought = false): Cue[] {
  const t = l.text, dice = l.dice ?? [];
  if (/ casts /.test(t)) return t.endsWith(', which fizzles') ? some('fizzle', 1) : some(spellIn(l, s)?.sound ?? 'spell.arcane.0', 1);
  const power = POWERS.find(([what]) => what.test(t));
  if (power) return some(power[1], 1);
  const block = / blocks(?: \(cover\))?: (\d+) wounds? through$/.exec(t);
  if (block) {
    if (fought) return [];
    const through = Math.min(dice.length, +block[1]), melee = !!attack?.melee;
    return [...some(melee ? 'slice' : 'shatter', through), ...some(melee ? 'parry' : 'ricochet', dice.length - through)];
  }
  if (/ crosses dangerous ground$/.test(t)) { const n = dice.filter(d => d === 1).length; return n ? some('boom', n) : some('click', 1); }
  const ignored = / ignores (\d+)$/.exec(t);
  if (ignored) return some('ignore', +ignored[1]);
  if (/ falls \d+"$/.test(t)) return some('crash', 1);
  if (/ heals \d+ on /.test(t)) return some('mend', 1);
  const own = attackOf(l, s);
  return own ? some(own.sound, dice.length || 1) : [];
}

/** What the music should be for: `fight` is the one being played out, and `spell` says that one is being cast, rolled for or told. Apart from that, players may be choosing targets, or whether to strike back or to resist. */
export function sceneOf(s: GameState, fight: { melee: boolean } | null, spell = false): Scene {
  if (s.phase === 'over') return 'calm';
  if (fight) return fight.melee ? 'melee' : 'ranged';
  if (s.pending[0]?.t === 'strikeBack') return 'melee';
  if (spell || s.pending[0]?.t === 'dispel') return 'magic';
  return !s.pending.length && s.active?.stage === 'shoot' ? 'ranged' : 'calm';
}
