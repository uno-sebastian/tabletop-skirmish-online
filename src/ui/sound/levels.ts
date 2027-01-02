import type { Scene } from './music';
import type { Sound } from './recipes';

/**
 * One slider for a kind of sound, in the settings. `has` says which sounds it is for, and `sample` is played to try it out.
 * `base` is how loud the group really is when its slider says 100%, set by ear. Without one it is 1.
 * `music` is the kind of music it is for instead, and then a few bars of that are played.
 * `top` is how far its slider goes, if not as far as the others.
 */
export interface Group { id: string; name: string; has: RegExp; base?: number; top?: number; music?: Scene; sample: Sound | null }
export const GROUPS: Group[] = [
  { id: 'all', name: 'Everything', has: /^$/, sample: 'thonk.wood' },
  { id: 'music', name: 'Background music', has: /^$/, music: 'calm', sample: null },
  { id: 'shooting', name: 'Shooting music', has: /^$/, music: 'ranged', sample: null },
  { id: 'melee', name: 'Melee music', has: /^$/, music: 'melee', sample: null },
  { id: 'magic', name: 'Spell music', has: /^$/, music: 'magic', sample: null },
  // Browsers play a voice at full volume at most.
  { id: 'voice', name: 'Voice chat', has: /^$/, top: 1, sample: null },
  { id: 'dice', name: 'Dice throws', has: /^die\./, base: 0.85, sample: 'die.felt' },
  { id: 'duel', name: 'Dice hit and blocked', has: /^(slice|shatter|parry|ricochet)$/, base: 0.5, sample: 'slice' },
  { id: 'ignore', name: 'Wounds ignored', has: /^ignore$/, base: 0.5, sample: 'ignore' },
  { id: 'gun', name: 'Guns', has: /^gun\./, base: 0.5, sample: 'gun.rifle' },
  { id: 'swing', name: 'Melee swings', has: /^swing\./, base: 0.5, sample: 'swing.blade' },
  { id: 'cast', name: 'Casting a spell', has: /^(cast|muse)\./, base: 0.4, sample: 'cast.harm' },
  { id: 'spell', name: 'Attack spells', has: /^(spell\.|fizzle$)/, base: 0.35, sample: 'spell.storm.0' },
  { id: 'gift', name: 'Blessings, curses, healing', has: /^(bless\.|curse\.|mend$)/, base: 0.45, sample: 'bless.0' },
  { id: 'power', name: 'Special rules', has: /^(ward|surge|wild|resolve|falter|grim|counter|dash|emerge)$/, base: 0.5, sample: 'resolve' },
  { id: 'step', name: 'Footsteps', has: /^step\./, base: 0.8, sample: 'step.stone' },
  { id: 'climb', name: 'Climbing', has: /^climb\./, base: 0.8, sample: 'climb.wood' },
  { id: 'jump', name: 'Jumping', has: /^jump$/, base: 0.8, sample: 'jump' },
  { id: 'thonk', name: 'Placement thud', has: /^thonk\./, base: 0.35, sample: 'thonk.ground' },
  { id: 'slup', name: 'Picking up', has: /^slup$/, sample: 'slup' },
  { id: 'select', name: 'Selecting', has: /^select$/, sample: 'select' },
  { id: 'fall', name: 'Falling over', has: /^(topple\.|crash$)/, base: 0.65, sample: 'topple.wood' },
  { id: 'mine', name: 'Mines', has: /^(boom|click)$/, base: 0.4, sample: 'boom' },
  { id: 'whoosh', name: 'Banners', has: /^whoosh\./, base: 0.55, sample: 'whoosh.melee' },
  { id: 'wreck', name: 'Models destroyed', has: /^(wreck\.|scream$)/, base: 0.6, sample: 'wreck.cut' },
  { id: 'jingle', name: 'Triumph and loss', has: /^(triumph|loss)$/, base: 0.65, sample: 'triumph' },
  { id: 'turn', name: 'Your turn', has: /^turn$/, base: 0.55, sample: 'turn' },
  { id: 'ready', name: 'Your dice to roll', has: /^ready$/, sample: 'ready' },
  { id: 'note', name: 'Messages', has: /^note$/, sample: 'note' },
  { id: 'hum', name: 'AI thinking', has: /^hum$/, base: 1.2, sample: 'hum' },
  { id: 'cry', name: 'AI calling out', has: /^cry\./, base: 0.54, sample: 'cry.move.0' },
];
const find = (s: Sound) => GROUPS.find(g => g.has.test(s));
export const groupOf = (s: Sound) => find(s)?.id ?? 'all';
export const baseOf = (s: Sound) => find(s)?.base ?? 1;

/** The loudest a slider goes. 1 is how the game is meant to sound. */
export const TOP = 2;
export const topOf = (g: Group | undefined) => g?.top ?? TOP;
/** Levels as they were saved. Anything odd is left out. */
export function readLevels(text: string | null): Map<string, number> {
  const out = new Map<string, number>();
  try {
    const o = JSON.parse(text ?? '{}');
    for (const g of GROUPS) if (Object.hasOwn(o, g.id) && Number.isFinite(o[g.id])) out.set(g.id, Math.max(0, Math.min(topOf(g), o[g.id])));
  } catch { /* As if nothing was saved. */ }
  return out;
}

/** The level that sounds the same now that 100% is only `by` of what it was. */
const rescaled = (v: number, by: number) => Math.min(TOP, Math.round((v / by) * 20) / 20);
/** Levels from before spells got quieter, with music of their own and a slider for casting. What is new is set like what it was part of, or is most like. */
export function withMagic(out: Map<string, number>): Map<string, number> {
  const cast = out.get('spell') ?? out.get('gift'), music = out.get('shooting');
  if (cast !== undefined) out.set('cast', cast);
  for (const [id, by] of [['cast', 0.8], ['spell', 0.7], ['gift', 0.9]] as const) if (out.has(id)) out.set(id, rescaled(out.get(id)!, by));
  if (music !== undefined) out.set('magic', music);
  return out;
}
/** Levels from before `turn` and `cry` got quieter and fights got their own music. Everything stays as loud as the player had set it. */
export function oldLevels(text: string | null): Map<string, number> {
  const out = readLevels(text), music = out.get('music');
  for (const [id, by] of [['turn', 0.55], ['cry', 0.45]] as const) if (out.has(id)) out.set(id, rescaled(out.get(id)!, by));
  if (music !== undefined) for (const id of ['shooting', 'melee']) out.set(id, music);
  return out;
}
