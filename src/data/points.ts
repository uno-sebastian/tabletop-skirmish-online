import type { Rule, Team, UnitDef, Weapon } from '../engine/types';
import { ALIASES, AURAS, has, isMelee, isRanged, val, withArmyRule } from '../engine/rules';

/**
 * Suggested points. OPR's own calculator isn't public, so this is a home-made
 * approximation used to balance the built-in teams and to suggest a cost in the
 * editor. Players can always type in the official Army Forge cost instead.
 */
const BODY = [0, 0, 27, 19, 13.5, 10, 8];

const UNIT_MULT: Record<string, number> = {
  Regeneration: 1.3, Stealth: 1.15, Fearless: 1.08, Fast: 1.12, Slow: 0.9, Flying: 1.15,
  Strider: 1.05, Ambush: 1.08, Scout: 1.08, Immobile: 0.65,
  Agile: 1.06, Bounding: 1.08, Bravery: 1.05, Dodge: 1.08, Evasive: 1.3, Exposed: 0.8, Fortified: 1.12, 'Hit & Run': 1.1,
  'Hit & Run Fighter': 1.05, 'Hit & Run Shooter': 1.08, Infiltrate: 1.15, 'Melee Evasion': 1.1, Nimble: 1.05, 'No Retreat': 1.08,
  Protected: 1.15, Quick: 1.08, 'Rapid Advance': 1.1, 'Rapid Rush': 1.06, 'Repel Ambushers': 1.03, Screened: 1.1, 'Ranged Shrouding': 1.06, 'Melee Shrouding': 1.03, Shrouded: 1.08,
  Shielded: 1.25, 'Spell Resistance': 1.17, Steadfast: 1.06, Teleport: 1.1, Valiant: 1.04, Wavering: 0.95,
};

function weaponCost(w: Weapon, d: UnitDef): number {
  const q = has(w, 'Reliable') ? 2 : d.quality;
  let hit = (7 - q) / 6;
  if (has(w, 'Surge')) hit += 1 / 6;
  if (w.range === 0 && has(d, 'Furious')) hit += 0.1;
  if (w.range > 0 && has(d, 'Relentless')) hit += 0.12;
  const melee = w.range === 0, on = (n: string, x: number) => (has(d, n) ? x : 0);
  hit += on('Precise', 1 / 6) - on('Imprecise', 1 / 6) + on('Predator', hit / 6) + on('Versatile Expert', 0.18) + on('Unpredictable', 0.15)
    + on('Brutal', 0.12) + on('Versatile Warrior', 0.13);
  hit += melee ? on('Unpredictable Fighter', 0.15) : on('Good Shot', 1 / 6) - on('Bad Shot', 1 / 6) + on('Unpredictable Shooter', 0.15) + on('Brutal Gunner', 0.12);
  const ap = val(w, 'AP') + (melee ? on('Piercing Charge', 0.7) + on('Melee Slayer', 0.3) : on('Piercing Marksman', 0.8)) + on('Slayer', 0.3) + on('Piercing Warrior', 0.7);
  let c = w.attacks * Math.max(0.05, hit) * 5.5 * (1 + ap * 0.27);
  c *= w.range === 0 ? 0.8 : 0.55 + w.range / 40;
  const blast = val(w, 'Blast'), deadly = val(w, 'Deadly');
  if (blast) c *= 1 + (Math.min(blast, 6) - 1) * 0.45;
  if (deadly) c *= 1 + (Math.min(deadly, 6) - 1) * 0.45;
  const mult: Record<string, number> = {
    Rending: 1.25, Bane: 1.12, Shred: 1.2, Indirect: 1.15, Assault: 1.3, Thrust: 1.15,
    Counter: 1.1, Unstoppable: 1.08, Limited: 0.4,
    Decimate: 1.05, Destructive: 1.15, Disintegrate: 1.1, Fracture: 1.1, 'Ignores Cover': 1.06, 'Ignores Regeneration': 1.03,
    Lacerate: 1.08, Puncture: 1.15, Purge: 1.08, Shatter: 1.15, Smash: 1.05,
  };
  for (const r of w.rules) c *= mult[r.n] ?? 1;
  c *= 1 + on('Violent', 0.14);
  return melee ? c : c * (1 + on('Quick Shot', 0.2));
}

export function suggestPoints(d: UnitDef): number {
  let body = BODY[d.defense] * d.tough * (1.25 - d.quality * 0.1);
  for (const r of d.rules) body *= UNIT_MULT[r.n] ?? 1;
  body += val(d, 'Impact') * 2.5 + val(d, 'Fear') * 2 + val(d, 'Ravage') + val(d, 'Retaliate') * 3;
  const guns = d.weapons.reduce((a, w) => a + weaponCost(w, d) * Math.min(w.count ?? d.models, d.models), 0);
  const total = body * d.models + guns + (has(d, 'Hero') ? 10 : 0)
    + val(d, 'Caster') * 12 + (has(d, 'Spell Amplifier') ? 5 : 0) + (has(d, 'Mend') ? 10 : 0);
  return Math.max(5, Math.round(total / 5) * 5);
}

/** What a unit should cost in this team. The team's own rule and each aura are paid for by every unit that has them. */
export function priceIn(team: Pick<Team, 'armyRule' | 'units'>, d: UnitDef): number {
  const out = withArmyRule(team, d);
  for (const x of team.units) for (const a of x.auras ?? []) {
    if (x.id !== d.id && !a.to.includes(d.id)) continue;
    const g = AURAS[a.n], r: Rule = g.v ? { n: g.n, v: g.v } : { n: g.n };
    for (const to of g.on ? out.weapons.filter(g.on === 'melee' ? isMelee : isRanged) : [out]) if (g.v || !has(to, g.n)) to.rules.push(r);
  }
  return suggestPoints(out);
}

/** Parses "AP(1), Rending" against the known rules. Unknown names are reported, not kept. */
export function parseRules(text: string, known: Record<string, { on: string; x?: boolean }>, on: 'unit' | 'weapon') {
  const rules: Rule[] = [], unknown: string[] = [];
  for (const part of text.split(',').map(x => x.trim()).filter(Boolean)) {
    const m = /^([a-z &-]+?)\s*(?:\(\s*\+?(\d+)\s*\))?$/i.exec(part);
    const typed = m?.[1].toLowerCase();
    const real = Object.keys(ALIASES).find(k => k.toLowerCase() === typed);
    const name = real ? ALIASES[real].toLowerCase() : typed;
    const n = Object.keys(known).find(k => k.toLowerCase() === name && known[k].on === on);
    if (!m || !n) { unknown.push(part); continue; }
    if (rules.some(r => r.n === n)) continue;
    rules.push(known[n].x ? { n, v: Math.max(1, Math.min(12, +(m[2] ?? 1))) } : { n });
  }
  return { rules, unknown };
}
