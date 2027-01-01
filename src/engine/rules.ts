import type { Gift, Rule, Team, Unit, UnitDef, Weapon } from './types';

/**
 * Every special rule the engine implements. Descriptions are our own short summaries
 * for tooltips; the official wording is in the free core rules PDF.
 */
export interface RuleInfo { on: 'unit' | 'weapon'; x?: boolean; text: string }

export const RULES: Record<string, RuleInfo> = {
  Ambush: { on: 'unit', text: 'Can be kept in reserve, then arrive from round 2 more than 9" from enemies.' },
  Fast: { on: 'unit', text: 'Advances 2" further; rushes and charges 4" further.' },
  Fear: { on: 'unit', x: true, text: 'Enemies count X extra wounds when working out who lost a melee.' },
  Fearless: { on: 'unit', text: 'A failed morale test is passed after all on a 4+.' },
  Flying: { on: 'unit', text: 'Moves over units and terrain, ignoring terrain effects.' },
  Furious: { on: 'unit', text: 'When charging, natural 6s to hit score one extra hit.' },
  Hero: { on: 'unit', text: 'Friends within 6" can use this unit\'s Quality for morale.' },
  Immobile: { on: 'unit', text: 'Can only Hold and can never be moved.' },
  Impact: { on: 'unit', x: true, text: 'Rolls X dice when charging; each 2+ is a hit. Not while fatigued.' },
  Regeneration: { on: 'unit', text: 'Ignores each wound on a 5+.' },
  Relentless: { on: 'unit', text: 'Shooting from over 9" away, natural 6s to hit score one extra hit.' },
  Scout: { on: 'unit', text: 'Can deploy last, up to 9" beyond the deployment zone.' },
  Slow: { on: 'unit', text: 'Advances 2" less; rushes and charges 4" less.' },
  Stealth: { on: 'unit', text: 'Attackers over 9" away get -1 to hit when shooting.' },
  Strider: { on: 'unit', text: 'Ignores difficult terrain.' },
  Caster: { on: 'unit', x: true, text: 'Gets X spell tokens each round, up to 6, and spends them to cast spells on a 4+.' },
  'Spell Amplifier': { on: 'unit', text: '+1 to casting rolls.' },
  // Common army book rules, see rules/army.json.
  Agile: { on: 'unit', text: 'Advances 1" further; rushes and charges 2" further.' },
  'Bad Shot': { on: 'unit', text: '-1 to hit when shooting.' },
  Bravery: { on: 'unit', text: '+1 to morale tests.' },
  Dodge: { on: 'unit', text: 'Enemies get -1 to hit it in melee, unless it is fatigued.' },
  Evasive: { on: 'unit', text: 'Enemies get -1 to hit it.' },
  Exposed: { on: 'unit', text: '-1 to its defense rolls.' },
  Fortified: { on: 'unit', text: 'Enemy AP against it is reduced by 1.' },
  'Good Shot': { on: 'unit', text: '+1 to hit when shooting.' },
  'Hit & Run': { on: 'unit', text: 'Once per round, moves up to 3" after shooting or melee.' },
  'Hit & Run Fighter': { on: 'unit', text: 'Once per round, moves up to 3" after melee.' },
  'Hit & Run Shooter': { on: 'unit', text: 'Once per round, moves up to 3" after shooting.' },
  Imprecise: { on: 'unit', text: '-1 to hit.' },
  Infiltrate: { on: 'unit', text: 'As Ambush, but only needs to be over 3" from enemies.' },
  'Melee Evasion': { on: 'unit', text: 'Enemies get -1 to hit it in melee.' },
  'Melee Slayer': { on: 'unit', text: 'AP(+2) when charging units with Tough 9 or more.' },
  Mend: { on: 'unit', text: 'Before attacking, heals D3 wounds on a friendly model with Tough within 3".' },
  Nimble: { on: 'unit', text: 'When activated, can first move up to D3".' },
  'No Retreat': { on: 'unit', text: 'Passes failed morale tests, but takes a wound for each 1-3 on a die per wound it has left.' },
  'Melee Shrouding': { on: 'unit', text: 'Until it moves each round, chargers reach 2" less far to it, but never under 6".' },
  'Piercing Charge': { on: 'unit', text: 'AP(+1) when charging.' },
  'Piercing Marksman': { on: 'unit', text: 'AP(+1) when shooting from over 9" away.' },
  Precise: { on: 'unit', text: '+1 to hit.' },
  Predator: { on: 'unit', text: 'Each natural 6 to hit gives one more attack.' },
  Protected: { on: 'unit', text: 'Ignores each wound on a 6.' },
  Quick: { on: 'unit', text: 'Advances, rushes and charges 2" further.' },
  'Quick Shot': { on: 'unit', text: 'Can shoot after rushing.' },
  'Ranged Shrouding': { on: 'unit', text: 'Until it moves each round, guns reach 4" less far to it, but never under 6".' },
  'Rapid Advance': { on: 'unit', text: 'Advances 4" further.' },
  'Rapid Rush': { on: 'unit', text: 'Rushes 6" further.' },
  Ravage: { on: 'unit', x: true, text: 'Before its melee attacks, rolls X dice per model; each 6 is a wound. Not while fatigued.' },
  'Repel Ambushers': { on: 'unit', text: 'Enemies arriving from Ambush must stay over 12" away.' },
  Retaliate: { on: 'unit', x: true, text: 'Attackers take X hits for each wound they cause it in melee.' },
  Screened: { on: 'unit', text: 'Until it moves each round, shooters and chargers get -1 to hit it.' },
  Shielded: { on: 'unit', text: '+1 to defense rolls, except against spells.' },
  Shrouded: { on: 'unit', text: 'Until it moves each round, guns reach 4" less far to it and chargers 2" less, but never under 6".' },
  Slayer: { on: 'unit', text: 'AP(+2) against Tough 9 or more when charging, or when holding and shooting.' },
  'Spell Resistance': { on: 'unit', text: 'Ignores wounds from spells on a 2+ and others on a 6.' },
  Steadfast: { on: 'unit', text: 'If Shaken when a round starts, recovers on a 4+.' },
  Teleport: { on: 'unit', text: 'Before moving, can be placed anywhere within 3", or within 6" if it then rushes. It cannot Hold afterwards.' },
  Unpredictable: { on: 'unit', text: 'Rolls a die when attacking: 1-3 gives AP(+1), 4-6 gives +1 to hit.' },
  'Unpredictable Fighter': { on: 'unit', text: 'Rolls a die in melee: 1-3 gives AP(+1), 4-6 gives +1 to hit.' },
  'Unpredictable Shooter': { on: 'unit', text: 'Rolls a die when shooting: 1-3 gives AP(+1), 4-6 gives +1 to hit.' },
  Valiant: { on: 'unit', text: '+1 to morale tests until it moves each round.' },
  Bounding: { on: 'unit', text: 'When activated, can first move up to D3+1".' },
  Brutal: { on: 'unit', text: 'Against the closest enemy it can shoot or charge, natural 6s to hit score one extra hit.' },
  'Brutal Gunner': { on: 'unit', text: 'Shooting at the closest enemy it can, natural 6s to hit score one extra hit.' },
  'Piercing Warrior': { on: 'unit', text: 'AP(+1) against the closest enemy it can shoot or charge.' },
  'Versatile Warrior': { on: 'unit', text: 'AP(+1) or +1 to hit, whichever is better, against the closest enemy it can shoot or charge.' },
  Violent: { on: 'unit', text: 'Against the closest enemy it can shoot or charge, natural 1s to block cause one extra wound.' },
  'Versatile Expert': { on: 'unit', text: 'Attacks with AP(+1) or +1 to hit, whichever is better.' },
  Wavering: { on: 'unit', text: '-1 to morale tests.' },
  AP: { on: 'weapon', x: true, text: 'Target has -X to its defense rolls.' },
  Assault: { on: 'weapon', text: 'A ranged weapon that can also be used in melee.' },
  Bane: { on: 'weapon', text: 'Ignores Regeneration; the target re-rolls natural 6s to block.' },
  Blast: { on: 'weapon', x: true, text: 'Ignores cover. Hits are multiplied by X and spread over nearby enemies, at most one per model.' },
  Counter: { on: 'weapon', text: 'Strikes first when charged, unless fatigued.' },
  Deadly: { on: 'weapon', x: true, text: 'Each wound is multiplied by X on a single model.' },
  Indirect: { on: 'weapon', text: 'When holding, can shoot without line of sight.' },
  Limited: { on: 'weapon', text: 'Can only be used once per game.' },
  Reliable: { on: 'weapon', text: 'Attacks at Quality 2+.' },
  Rending: { on: 'weapon', text: 'Ignores Regeneration; natural 6s to hit get AP(+4).' },
  Shred: { on: 'weapon', text: 'Natural 1s to block cause one extra wound.' },
  Surge: { on: 'weapon', text: 'Natural 6s to hit score one extra hit.' },
  Thrust: { on: 'weapon', text: 'When charging, +1 to hit and AP(+1).' },
  Decimate: { on: 'weapon', text: 'Units above half strength re-roll natural 6s to block.' },
  Destructive: { on: 'weapon', text: 'AP(+1) against units above half strength.' },
  Disintegrate: { on: 'weapon', text: 'Ignores Regeneration; AP(+2) against Tough 9 or more.' },
  Fracture: { on: 'weapon', text: 'Natural 6s to hit get AP(+2).' },
  'Ignores Cover': { on: 'weapon', text: 'Ignores cover.' },
  'Ignores Regeneration': { on: 'weapon', text: 'Ignores Regeneration.' },
  Lacerate: { on: 'weapon', text: 'The target re-rolls natural 6s to block.' },
  Puncture: { on: 'weapon', text: 'Ignores Regeneration; AP(+2) against Defense 2+ and 3+.' },
  Purge: { on: 'weapon', text: 'AP(+2) against Shaken or Fatigued units.' },
  Shatter: { on: 'weapon', text: 'Natural 6s to hit get AP(+3).' },
  Smash: { on: 'weapon', text: 'Beyond half range, the target re-rolls natural 6s to block.' },
  Unstoppable: { on: 'weapon', text: 'Ignores Regeneration and penalties to hit.' },
};

/** Army books give the same rule different names. Typing any of these gives the rule on the right. */
export const ALIASES: Record<string, string> = {
  'Ballistic Vest': 'Fortified', Guardian: 'Fortified', Primeborn: 'Fortified',
  'Battle-Hardened': 'Valiant', 'Hive Bond': 'Valiant', 'Hold the Line': 'Valiant',
  Battleborn: 'Steadfast', 'Brute Courage': 'Steadfast',
  Berserker: 'Brutal', Devout: 'Brutal', Ferocious: 'Brutal',
  'Cyber-Eyes': 'Brutal Gunner', 'Targeting Visor': 'Brutal Gunner',
  'Badlands Hunter': 'Violent', Infected: 'Violent', Warbound: 'Violent',
  Havocbound: 'Piercing Warrior', Watchborn: 'Versatile Warrior',
  Bloodborn: 'Predator', 'Clan Warrior': 'Predator', Primal: 'Predator', Psychotic: 'Predator',
  Changebound: 'Screened', 'Machine-Fog': 'Screened',
  Guerrilla: 'Hit & Run', Harassing: 'Hit & Run',
  Lustbound: 'Agile', Runner: 'Agile', Scurry: 'Agile',
  Plaguebound: 'Protected', 'Self-Repair': 'Protected',
  'Unique Hero': 'Hero',
};

/** Unit rules a spell can give, and what counts as using them up. */
export const BOONS: Record<string, 'attack' | 'defend' | 'move' | 'morale'> = {
  Precise: 'attack', Predator: 'attack', Imprecise: 'attack',
  Evasive: 'defend', Shielded: 'defend', Fortified: 'defend', Protected: 'defend', Regeneration: 'defend', Exposed: 'defend',
  Agile: 'move', Fast: 'move', Strider: 'move', Slow: 'move',
  Bravery: 'morale', Wavering: 'morale',
};
/** The harmful ones. */
export const CURSES = ['Imprecise', 'Exposed', 'Slow', 'Wavering'];
export function useBoons(u: Unit, when: 'attack' | 'defend' | 'move' | 'morale') {
  for (const b of u.boons) if (BOONS[b.n] === when) b.used = true;
}

/**
 * What each aura gives: a unit rule, or with `on` a rule for the weapons used in melee or for shooting. The names are the official ones,
 * without "Aura". Auras of rules that the game doesn't have are left out.
 */
export const AURAS: Record<string, Omit<Gift, 'from'>> = {
  ...Object.fromEntries([
    'Ambush', 'Bounding', 'Bravery', 'Evasive', 'Fast', 'Fearless', 'Flying', 'Fortified', 'Furious', 'Hit & Run Fighter', 'Hit & Run Shooter', 'Infiltrate',
    'Melee Evasion', 'Melee Shrouding', 'Melee Slayer', 'No Retreat', 'Piercing Charge', 'Piercing Marksman', 'Predator', 'Protected', 'Quick Shot',
    'Ranged Shrouding', 'Rapid Advance', 'Rapid Rush', 'Regeneration', 'Relentless', 'Scout', 'Screened', 'Shielded', 'Spell Resistance', 'Steadfast',
    'Stealth', 'Strider', 'Teleport', 'Unpredictable Fighter', 'Unpredictable Shooter',
  ].map(n => [n, { n }])),
  'Precision Shooter': { n: 'Good Shot' }, Ravage: { n: 'Ravage', v: 1 },
  ...Object.fromEntries(['Bane', 'Counter', 'Rending', 'Shred', 'Thrust', 'Unstoppable'].map(n => [`${n} in Melee`, { n, on: 'melee' as const }])),
  ...Object.fromEntries(['Bane', 'Ignores Cover', 'Indirect', 'Rending', 'Shred', 'Unstoppable'].map(n => [`${n} when Shooting`, { n, on: 'shooting' as const }])),
};
/** What an aura or a part of it gives, in words. */
export const giftText = (g: Omit<Gift, 'from'>) => `${ruleText(g)}${g.on === 'melee' ? ' in melee' : g.on ? ' when shooting' : ''}`;
export const auraText = (n: string) => `Its own unit and up to 2 friends, picked before the game, have ${giftText(AURAS[n])}. Those on the board lose it when this unit is destroyed.`;

/** Gives every unit what the auras in its team were picked for. */
export function shareAuras(units: Unit[]) {
  for (const u of units) for (const a of u.def.auras ?? []) {
    const friends = a.to.slice(0, 2).map(id => units.find(x => x !== u && x.owner === u.owner && x.def.id === id));
    for (const x of new Set([u, ...friends])) x?.auras.push({ ...AURAS[a.n], from: u.id });
  }
}
/** Takes away what a destroyed unit gave to those on the board, and returns them with what each lost. Units still in reserve keep it. */
export function endAuras(units: Unit[], from: Unit): { unit: Unit; gifts: Gift[] }[] {
  return units.filter(x => x !== from && x.status === 'board').map(unit => {
    const gifts = unit.auras.filter(a => a.from === from.id);
    unit.auras = unit.auras.filter(a => a.from !== from.id);
    return { unit, gifts };
  }).filter(x => x.gifts.length);
}
/** The weapon as this unit uses it, with what auras give to it. */
export function armed(u: Unit, w: Weapon, melee: boolean): Weapon {
  const more = u.auras.filter(a => a.on === (melee ? 'melee' : 'shooting') && !has(w, a.n));
  return more.length ? { ...w, rules: [...w.rules, ...more.map(a => ({ n: a.n }))] } : w;
}

type HasRules = { rules: Rule[] };
export const has = (o: HasRules, n: string) => o.rules.some(r => r.n === n);
export const val = (o: HasRules, n: string) =>
  o.rules.reduce((a, r) => (r.n === n ? a + (r.v ?? 1) : a), 0);

export const unitHas = (u: Unit, n: string) => has(u.def, n) || u.boons.some(b => b.n === n) || u.auras.some(a => a.n === n && !a.on);
/** Has a rule that only works on the closest target, see `nearest` in `combat.ts`. */
export const closeHunter = (u: Unit) => ['Brutal', 'Brutal Gunner', 'Piercing Warrior', 'Versatile Warrior', 'Violent'].some(n => unitHas(u, n));
/** Comes from reserve during play. */
export const ambusher = (u: Unit) => unitHas(u, 'Ambush') || unitHas(u, 'Infiltrate');
export const isMelee = (w: Weapon) => w.range === 0 || has(w, 'Assault');
export const isRanged = (w: Weapon) => w.range > 0;

export const ruleText = (r: Rule) => (RULES[r.n]?.x ? `${r.n}(${r.v ?? 1})` : r.n);
export const rulesText = (rs: Rule[]) => rs.map(ruleText).join(', ');

export const baseRadius = (d: UnitDef) => (d.tough >= 6 ? 0.98 : d.tough >= 3 ? 0.63 : 0.5);

type Move = 'advance' | 'rush' | 'charge';
/** Extra inches on Advance, Rush and Charge. */
const PACE: Record<string, [number, number, number]> = {
  Fast: [2, 4, 4], Slow: [-2, -4, -4], Agile: [1, 2, 2], Quick: [2, 2, 2], 'Rapid Advance': [4, 0, 0], 'Rapid Rush': [0, 6, 0],
};
export function moveLimit(d: HasRules, a: Move): number {
  const i = ['advance', 'rush', 'charge'].indexOf(a);
  return Object.entries(PACE).reduce((n, [r, add]) => n + (has(d, r) ? add[i] : 0), a === 'advance' ? 6 : 12);
}
/** The same for a unit in play, including spells and auras on it. */
export const moveOf = (u: Unit, a: Move) =>
  moveLimit({ rules: [...u.def.rules, ...u.boons, ...u.auras.filter(x => !x.on)] }, a);

/** How far a weapon or a charge reaches when it is aimed at `t`. Shrouding shortens it, but not to less than 6". */
export function rangeOn(range: number, t: Unit, charge = false): number {
  if (t.moved || range <= 6 || !(unitHas(t, 'Shrouded') || unitHas(t, charge ? 'Melee Shrouding' : 'Ranged Shrouding'))) return range;
  return Math.max(6, range - (charge ? 2 : 4));
}

export const woundsLeft = (u: Unit) =>
  u.models.reduce((a, m) => a + u.def.tough - m.w, 0);
export const totalWounds = (d: UnitDef) => d.models * d.tough;

/** At or below half: by model count for groups, by Tough for single models. */
export const atHalf = (u: Unit) =>
  u.def.models > 1 ? u.models.length * 2 <= u.def.models : woundsLeft(u) * 2 <= u.def.tough;

/** The unit as it plays, with its team's army-wide rule. */
export const withArmyRule = (t: Pick<Team, 'armyRule'>, d: UnitDef): UnitDef => {
  const r = t.armyRule, out = structuredClone(d);
  if (r && !has(d, r.n)) out.rules.push({ ...r });
  return out;
};
