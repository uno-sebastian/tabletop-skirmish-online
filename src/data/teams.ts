import type { Spell, Team, UnitDef, Weapon } from '../engine/types';
import { RULES, withArmyRule } from '../engine/rules';
import { parseRules, suggestPoints } from './points';

/** The built-in teams are original to this project, not copied from OPR army books. */

const w = (name: string, range: number, attacks: number, rules = '', count?: number): Weapon =>
  ({ name, range, attacks, rules: parseRules(rules, RULES, 'weapon').rules, ...(count ? { count } : {}) });

const u = (id: string, name: string, models: number, quality: number, defense: number, tough: number,
  rules: string, ...weapons: Weapon[]): UnitDef => {
  return { id, name, models, quality, defense, tough, points: 0, rules: parseRules(rules, RULES, 'unit').rules, weapons };
};

const hits = (name: string, cost: number, range: number, n: number, rules = '', targets = 1): Spell =>
  ({ name, cost, kind: 'hits', range, targets, hits: n, rules: parseRules(rules, RULES, 'weapon').rules, gives: '' });
const gift = (kind: 'bless' | 'curse', name: string, cost: number, range: number, gives: string, targets = 1): Spell =>
  ({ name, cost, kind, range, targets, hits: 0, rules: [], gives });

/** Which miniature stands for each unit. Units in one team never share one, so they can be told apart. */
const LOOKS: Record<string, [mini: string, paint: string]> = {
  captain: ['praetor', 'command'], 'line-a': ['enforcer', 'steel'], 'line-b': ['enforcer', 'steel'], lance: ['exoknight', 'steel'], breacher: ['peacekeeper', 'steel'],
  matriarch: ['slasher', 'venom'], 'skitter-a': ['slisk', 'moss'], 'skitter-b': ['slisk', 'moss'], lurker: ['krogg', 'moss'], spitter: ['mytoan', 'venom'],
  boss: ['engineer', 'brass'], 'scrap-a': ['goblin', 'ember'], 'scrap-b': ['goblin', 'ember'], longshot: ['scav', 'ember'], hauler: ['repairmech', 'ember'],
  elder: ['pontiff', 'crimson'], 'thread-a': ['mytoan', 'bone'], 'thread-b': ['mytoan', 'bone'], rootbeast: ['understrider', 'bone'], thrall: ['krogg', 'bone'],
  surveyor: ['commander', 'navy'], 'chart-a': ['enforcer', 'teal'], sextant: ['cipher', 'navy'], mudhound: ['darkwood', 'hide'], boilerman: ['hardsuit', 'copper'],
  corsair: ['witch', 'navy'], 'deck-a': ['colonist', 'teal'], 'deck-b': ['colonist', 'teal'], harpooner: ['krogg', 'teal'], bilge: ['goblin', 'navy'],
  'first-glass': ['praetor', 'obsidian'], prism: ['hardsuit', 'venom'], cutter: ['exoknight', 'obsidian'], dimmer: ['peacekeeper', 'venom'], moths: ['slisk', 'bone'],
  forgemaster: ['trader', 'copper'], 'piston-a': ['warbot', 'obsidian'], 'piston-b': ['warbot', 'obsidian'], bulwark: ['peacekeeper', 'copper'], crucible: ['cipher', 'obsidian'],
  'kite-captain': ['witch', 'dawn'], 'reed-a': ['krogg', 'hide'], 'reed-b': ['krogg', 'hide'], punt: ['hardsuit', 'moss'], kiteflyer: ['colonist', 'moss'],
  packlord: ['tikbalang', 'warpaint'], 'mane-a': ['darkwood', 'hide'], 'mane-b': ['darkwood', 'hide'], bonecaller: ['juggernaut', 'warpaint'], mauler: ['minotaur', 'hide'],
  lampmaster: ['trader', 'sunlit'], 'pupil-a': ['colonist', 'brass'], 'pupil-b': ['colonist', 'brass'], prefect: ['scav', 'sunlit'], matron: ['engineer', 'brass'],
  prior: ['draugr', 'iron'], 'rusted-a': ['bonesuit', 'verdigris'], 'rusted-b': ['bonesuit', 'verdigris'], chanter: ['arcanist', 'iron'], acid: ['exoknight', 'verdigris'],
  'high-ringer': ['arcanist', 'steel'], 'toll-a': ['peacekeeper', 'iron'], 'toll-b': ['peacekeeper', 'iron'], hammerer: ['blade', 'steel'], censer: ['hardsuit', 'iron'],
  marshal: ['commander', 'sunlit'], storm: ['blade', 'dawn'], rifle: ['spacer', 'dawn'], far: ['kneeler', 'dawn'], siege: ['hardsuit', 'sunlit'],
};

/** Prices each unit with the team's army-wide rule included. */
const priced = (t: Team): Team => ({ ...t, units: t.units.map(d => ({
  ...d, points: suggestPoints(withArmyRule(t, d)), mini: LOOKS[d.id][0], paint: LOOKS[d.id][1],
})) });

const TEAMS: Team[] = [
  {
    id: 'meridian', name: 'Meridian Wardens', builtin: true,
    blurb: 'Armored garrison troops. Few models, hard to shift, steady at mid range.',
    armyRule: { n: 'Steadfast' },
    units: [
      u('captain', 'Warden Captain', 1, 3, 3, 3, 'Hero, Fearless', w('Master Carbine', 24, 3, 'AP(1)'), w('Power Maul', 0, 3, 'AP(2)')),
      u('line-a', 'Line Wardens', 3, 4, 3, 1, '', w('Warden Rifle', 24, 1, 'AP(1)'), w('Rifle Butt', 0, 1)),
      u('line-b', 'Line Wardens', 3, 4, 3, 1, '', w('Warden Rifle', 24, 1, 'AP(1)'), w('Rifle Butt', 0, 1)),
      u('lance', 'Lance Gunner', 1, 4, 3, 3, '', w('Arc Lance', 30, 1, 'AP(4), Deadly(3), Reliable'), w('Fists', 0, 1)),
      u('breacher', 'Breacher', 1, 3, 2, 3, 'Slow', w('Scattergun', 12, 4, 'AP(1)'), w('Breaching Ram', 0, 2, 'AP(2), Counter')),
    ],
  },
  {
    id: 'mire', name: 'Mire Brood', builtin: true,
    blurb: 'Fast swamp predators. Hard to hit from afar, and deadly once they reach you.',
    armyRule: { n: 'Agile' },
    spells: [
      gift('bless', 'Scent of Prey', 1, 12, 'Predator'),
      hits('Stinging Swarm', 1, 18, 3),
      gift('bless', 'Rising Mist', 2, 12, 'Evasive', 2),
      hits('Caustic Rain', 2, 18, 2, 'Blast(3)'),
      gift('curse', 'Rotting Armor', 3, 18, 'Exposed', 2),
      hits('Drowning Grasp', 3, 12, 6, 'AP(1)'),
    ],
    units: [
      u('matriarch', 'Brood Matriarch', 1, 3, 4, 6, 'Hero, Furious, Caster(1)', w('Acid Spit', 12, 2, 'AP(1), Assault'), w('Scything Limbs', 0, 5, 'AP(1), Rending')),
      u('skitter-a', 'Skitterlings', 4, 4, 5, 1, 'Fast, Stealth', w('Needle Claws', 0, 2, 'Surge')),
      u('skitter-b', 'Skitterlings', 4, 4, 5, 1, 'Fast, Stealth', w('Needle Claws', 0, 2, 'Surge')),
      u('lurker', 'Bog Lurker', 1, 3, 4, 3, 'Ambush, Stealth, Strider', w('Hooked Talons', 0, 4, 'AP(1), Rending')),
      u('spitter', 'Spore Spitters', 3, 4, 4, 1, 'Regeneration', w('Spore Mortar', 24, 1, 'Blast(3), Indirect'), w('Barbs', 0, 1)),
    ],
  },
  {
    id: 'cinder', name: 'Cinder Reclaimers', builtin: true,
    blurb: 'Salvage crews with borrowed heavy guns. Fragile, flexible and full of tricks.',
    armyRule: { n: 'Unpredictable Shooter' },
    spells: [
      gift('bless', 'Targeting Relay', 1, 12, 'Precise'),
      hits('Arc Discharge', 1, 18, 2, 'AP(1)'),
      gift('bless', 'Smoke Canisters', 2, 12, 'Evasive', 2),
      hits('Drone Strike', 2, 18, 4, 'Surge'),
      gift('curse', 'Magnet Mine', 3, 18, 'Slow', 3),
      hits('Overcharged Beam', 3, 18, 2, 'AP(3), Deadly(3)'),
    ],
    units: [
      u('boss', 'Crew Boss', 1, 3, 4, 3, 'Hero, Caster(1)', w('Twin Slugger', 18, 2, 'AP(1)'), w('Cutting Torch', 0, 2, 'AP(3)')),
      u('scrap-a', 'Scrap Gang', 5, 4, 5, 1, 'Fearless', w('Slug Gun', 18, 1), w('Crowbar', 0, 1), w('Rocket Tube', 24, 1, 'AP(2)', 1)),
      u('scrap-b', 'Scrap Gang', 5, 4, 5, 1, 'Fearless', w('Slug Gun', 18, 1), w('Crowbar', 0, 1), w('Flame Jet', 12, 1, 'Reliable, Blast(3)', 1)),
      u('longshot', 'Longshot', 1, 3, 5, 3, 'Scout, Stealth', w('Rail Rifle', 36, 1, 'AP(1), Bane, Deadly(2)'), w('Knife', 0, 1)),
      u('hauler', 'Ember Hauler', 1, 4, 3, 6, 'Impact(3)', w('Rivet Cannon', 24, 2, 'AP(1)'), w('Crusher Claw', 0, 2, 'AP(1)')),
    ],
  },
  {
    id: 'canopy', name: 'Pale Canopy', builtin: true,
    blurb: 'A creeping fungus and its thralls. Slow to kill, and it wins by staying put.',
    armyRule: { n: 'Protected' },
    spells: [
      gift('bless', 'Knitting Threads', 1, 12, 'Regeneration'),
      hits('Choking Spores', 1, 18, 3),
      gift('bless', 'Hardened Bark', 2, 12, 'Shielded', 2),
      hits('Bursting Sporepods', 2, 18, 2, 'Blast(3)'),
      gift('curse', 'Dreaming Haze', 3, 18, 'Imprecise', 2),
      hits('Dark Bloom', 3, 12, 3, 'AP(2), Deadly(2)'),
    ],
    units: [
      u('elder', 'Elder Cap', 1, 4, 4, 6, 'Hero, Caster(2)', w('Spore Cloud', 18, 3, 'AP(1)'), w('Club Stalks', 0, 3, 'AP(1)')),
      u('thread-a', 'Threadlings', 5, 5, 5, 1, 'Fearless', w('Spore Pipe', 24, 1), w('Stinging Threads', 0, 1)),
      u('thread-b', 'Threadlings', 5, 5, 5, 1, 'Fearless', w('Spore Pipe', 24, 1), w('Stinging Threads', 0, 1)),
      u('rootbeast', 'Rootbound Beast', 1, 4, 4, 6, 'Fear(2)', w('Root Claws', 0, 6, 'AP(1), Shred')),
      u('thrall', 'Marsh Thralls', 3, 4, 5, 1, 'Strider', w('Spore Pots', 18, 1, 'Blast(3)'), w('Bone Spear', 0, 1, 'Thrust')),
    ],
  },
  {
    id: 'farwake', name: 'Farwake Expedition', builtin: true,
    blurb: 'Mapmakers on dead worlds. A mixed crew, with a ship overhead that answers when called.',
    armyRule: { n: 'Valiant' },
    spells: [
      gift('bless', 'Fresh Bearings', 1, 12, 'Fast'),
      hits('Ranging Shot', 1, 24, 2, 'AP(1)'),
      gift('bless', 'Dropped Plating', 2, 18, 'Shielded', 2),
      hits('Ballast Dump', 2, 24, 2, 'Blast(3)'),
      gift('curse', 'Searchlight', 3, 24, 'Exposed', 2),
      hits('Keel Lance', 3, 24, 2, 'AP(3), Deadly(3)'),
    ],
    units: [
      u('surveyor', 'Chief Surveyor', 1, 3, 4, 3, 'Hero', w('Long Revolver', 24, 4, 'AP(1)'), w('Ice Axe', 0, 3, 'AP(1)')),
      u('chart-a', 'Chart Crew', 5, 4, 4, 1, '', w('Crew Rifle', 24, 1), w('Trench Spade', 0, 1), w('Belt Gun', 24, 4, 'AP(1)', 1)),
      u('sextant', 'Walking Sextant', 1, 4, 4, 3, 'Caster(2)', w('Plumb Laser', 24, 1, 'AP(2)'), w('Spark Prod', 0, 2, 'AP(1)')),
      u('mudhound', 'Camp Guide', 1, 3, 4, 3, 'Fast, Strider', w('Bolas', 12, 1), w('Skinning Knives', 0, 5, 'AP(1), Rending')),
      u('boilerman', 'Boilerman', 1, 4, 3, 3, 'Mend', w('Steam Gun', 12, 5, 'AP(1)'), w('Pipe Wrench', 0, 3, 'AP(1)')),
    ],
  },
  {
    id: 'corsair', name: 'Saltwind Corsairs', builtin: true,
    blurb: 'Raiders with a weather-witch for a captain. They shoot, then slip away.',
    armyRule: { n: 'Hit & Run Shooter' },
    spells: [
      gift('bless', 'Following Wind', 1, 12, 'Fast'),
      hits('Mast Lightning', 1, 18, 2, 'Surge'),
      gift('bless', 'Sea Fog', 2, 12, 'Evasive', 2),
      hits('Thunderclap', 2, 18, 4, 'Shatter'),
      gift('curse', 'Undertow', 3, 24, 'Slow', 2),
      hits('Maelstrom', 3, 12, 3, 'AP(1), Blast(3)'),
    ],
    units: [
      u('corsair', 'Corsair Captain', 1, 3, 4, 3, 'Hero, Quick Shot, Caster(1)', w('Brace of Pistols', 12, 4, 'AP(1)'), w('Boarding Sabre', 0, 3, 'AP(1), Rending')),
      u('deck-a', 'Deckhands', 5, 4, 5, 1, 'Strider', w('Salt Carbine', 18, 1, 'AP(1)'), w('Hatchet', 0, 1, 'AP(1)')),
      u('deck-b', 'Deckhands', 5, 4, 5, 1, 'Strider', w('Salt Carbine', 18, 1, 'AP(1)'), w('Hatchet', 0, 1, 'AP(1)')),
      u('harpooner', 'Harpooner', 1, 3, 4, 3, 'Relentless', w('Harpoon Gun', 24, 2, 'AP(2), Deadly(3)'), w('Gaff Hook', 0, 2)),
      u('bilge', 'Bilge Runners', 4, 4, 5, 1, 'Infiltrate', w('Scatter Pistol', 12, 2), w('Gutting Knife', 0, 2, 'Rending')),
    ],
  },
  {
    id: 'glasswing', name: 'Glasswing Cell', builtin: true,
    blurb: 'Saboteurs in suits of living glass. A handful of them, and hard to aim at until they move.',
    armyRule: { n: 'Shrouded' },
    units: [
      u('first-glass', 'First Pane', 1, 3, 3, 3, 'Hero', w('Splinter Gun', 18, 4, 'AP(1)'), w('Glass Knife', 0, 3, 'AP(1)')),
      u('prism', 'Prism Gunner', 1, 4, 3, 3, 'Relentless', w('Prism Repeater', 24, 6), w('Elbow Blades', 0, 2)),
      u('cutter', 'Lens Cutter', 1, 3, 3, 3, 'Infiltrate', w('Lens Beam', 12, 1, 'AP(4), Deadly(3)'), w('Elbow Blades', 0, 3, 'AP(1)')),
      u('dimmer', 'Dimmer', 1, 4, 3, 3, 'Teleport', w('Shatter Flask', 12, 1, 'AP(1), Reliable, Blast(3)'), w('Elbow Blades', 0, 3)),
      u('moths', 'Mirror Moths', 4, 4, 5, 1, 'Flying, Scout', w('Dazzle Beam', 18, 1, 'Surge'), w('Wing Edge', 0, 1)),
    ],
  },
  {
    id: 'foundry', name: 'Obsidian Foundry', builtin: true,
    blurb: 'Walking engines and their keeper. Few, but quick to charge and brutal up close.',
    armyRule: { n: 'Fortified' },
    units: [
      u('forgemaster', 'Forgemaster', 1, 3, 4, 3, 'Hero, Mend', w('Rivet Gun', 18, 3), w('Forge Hammer', 0, 3, 'AP(2)')),
      u('piston-a', 'Piston Guard', 1, 4, 3, 3, 'Furious, Fast', w('Bolt Thrower', 18, 1, 'AP(1)'), w('Piston Fists', 0, 4, 'AP(1)')),
      u('piston-b', 'Piston Guard', 1, 4, 3, 3, 'Furious, Fast', w('Bolt Thrower', 18, 1, 'AP(1)'), w('Piston Fists', 0, 4, 'AP(1)')),
      u('bulwark', 'Bulwark', 1, 4, 3, 3, 'Repel Ambushers', w('Slag Burner', 12, 1, 'Reliable, Blast(3)'), w('Shield Slam', 0, 2, 'AP(1), Counter')),
      u('crucible', 'Crucible Engine', 1, 4, 4, 6, 'Impact(3)', w('Molten Mortar', 24, 2, 'Blast(3), Indirect'), w('Grinding Wheels', 0, 3, 'AP(1)')),
    ],
  },
  {
    id: 'kitewatch', name: 'Kitewatch Rangers', builtin: true,
    blurb: 'Marsh rangers who spot with kites and strike from the reeds. Deadly far off, clumsy up close.',
    armyRule: { n: 'Piercing Marksman' },
    spells: [
      gift('bless', 'Red Streamer', 1, 18, 'Precise'),
      hits('Falling Darts', 1, 24, 3),
      gift('curse', 'Circling Kite', 2, 24, 'Exposed'),
      gift('bless', 'Low Mist', 2, 12, 'Evasive', 2),
      gift('curse', 'Tangled Lines', 3, 24, 'Slow', 3),
      hits('Powder Kite', 3, 24, 3, 'AP(1), Blast(3)'),
    ],
    units: [
      u('kite-captain', 'Marsh Captain', 1, 3, 4, 4, 'Hero, Fearless', w('Tuned Carbine', 24, 3), w('Machete', 0, 4, 'AP(1)')),
      u('reed-a', 'Reed Rangers', 4, 4, 5, 1, 'Strider', w('Reed Carbine', 24, 1), w('Eel Spear', 0, 2, 'Counter'), w('Duck Gun', 18, 2, '', 1)),
      u('reed-b', 'Reed Rangers', 4, 4, 5, 1, 'Strider', w('Reed Carbine', 24, 1), w('Eel Spear', 0, 2, 'Counter'), w('Duck Gun', 18, 2, '', 1)),
      u('punt', 'Punt Gunner', 1, 3, 4, 6, 'Slow', w('Punt Gun', 30, 1, 'AP(2), Deadly(3)'), w('Boat Hook', 0, 3, 'AP(1)')),
      u('kiteflyer', 'Kite Flyer', 1, 4, 4, 3, 'Caster(2), Stealth', w('Signal Rocket', 24, 1, 'Blast(3)'), w('Line Cutter', 0, 1)),
    ],
  },
  {
    id: 'pack', name: 'Thornmane Pack', builtin: true,
    blurb: 'A horned pack that never backs down. Weak guns, wild charges, and it hurts to hit back.',
    armyRule: { n: 'Furious' },
    spells: [
      gift('bless', 'Blood Drum', 1, 12, 'Fast'),
      hits('Bone Splinters', 1, 18, 3),
      gift('bless', 'War Howl', 2, 12, 'Predator', 2),
      hits('Shade Stampede', 2, 18, 4, 'Surge'),
      gift('curse', "Hunter's Moon", 3, 18, 'Exposed', 2),
      hits('Marrow Spike', 3, 12, 2, 'AP(3), Deadly(3)'),
    ],
    units: [
      u('packlord', 'Packlord', 1, 3, 4, 3, 'Hero, Retaliate(1)', w('Slug Pistol', 12, 2, 'AP(1)'), w('Great Cleaver', 0, 5, 'AP(1), Rending')),
      u('mane-a', 'Thornmanes', 5, 4, 5, 1, 'No Retreat', w('Scrap Pistol', 12, 1), w('Hatchets', 0, 2)),
      u('mane-b', 'Thornmanes', 5, 4, 5, 1, 'No Retreat', w('Scrap Pistol', 12, 1), w('Hatchets', 0, 2)),
      u('bonecaller', 'Bonecaller', 1, 4, 5, 3, 'Caster(2)', w('Rattle Staff', 0, 2, 'AP(1)')),
      u('mauler', 'Mauler', 1, 4, 4, 6, 'Fast, Fear(1), Retaliate(1)', w('Hooked Claws', 0, 5, 'AP(1), Rending')),
    ],
  },
  {
    id: 'nightlamp', name: 'Nightlamp School', builtin: true,
    blurb: 'Apprentice lamplighters on their first night out. Shaky alone, fierce while the lamps burn.',
    armyRule: { n: 'Predator' },
    spells: [
      gift('bless', 'Steady Flame', 1, 12, 'Precise'),
      hits('Spilled Oil', 1, 18, 3),
      gift('bless', 'Roll Call', 2, 18, 'Bravery', 3),
      hits('Bursting Lantern', 2, 18, 2, 'Blast(3)'),
      gift('curse', 'Lights Out', 3, 18, 'Imprecise', 2),
      hits('White Glare', 3, 12, 6, 'AP(1)'),
    ],
    units: [
      u('lampmaster', 'Lampmaster', 1, 3, 4, 3, 'Hero, Caster(1)', w('Flare Pistol', 12, 3, 'AP(1)'), w('Lighting Pole', 0, 4, 'AP(1), Thrust')),
      u('pupil-a', 'Pupils', 5, 4, 5, 1, '', w('Wick Gun', 12, 1), w('Snuffer Hook', 0, 2), w('Oil Torch', 12, 1, 'Reliable, Blast(3)', 1)),
      u('pupil-b', 'Pupils', 5, 4, 5, 1, '', w('Wick Gun', 12, 1), w('Snuffer Hook', 0, 2), w('Oil Torch', 12, 1, 'Reliable, Blast(3)', 1)),
      u('prefect', 'Head Prefect', 1, 3, 4, 3, 'Furious, Fast', w('Twin Snuffers', 0, 5, 'AP(1), Rending')),
      u('matron', 'School Matron', 1, 4, 4, 3, 'Mend', w('Lamp Gun', 18, 3, 'AP(1)'), w('Ladle', 0, 3)),
    ],
  },
  {
    id: 'verdigris', name: 'Verdigris Order', builtin: true,
    blurb: 'Armored knights eaten by living rust. Few guns reach far, but they keep getting up.',
    armyRule: { n: 'Regeneration' },
    spells: [
      gift('bless', 'Thickening Scale', 1, 12, 'Fortified'),
      hits('Flaking Cloud', 1, 18, 2, 'Shred'),
      gift('curse', 'Creeping Rust', 2, 18, 'Exposed'),
      hits('Acid Rain', 2, 18, 2, 'Blast(3)'),
      gift('curse', 'Seized Joints', 3, 18, 'Slow', 3),
      gift('curse', 'Blinding Rot', 3, 18, 'Imprecise', 2),
    ],
    units: [
      u('prior', 'Rust Prior', 1, 3, 4, 3, 'Hero', w('Corroded Pistol', 12, 3, 'AP(1), Shred'), w('Pitted Greatsword', 0, 4, 'AP(1), Shred')),
      u('rusted-a', 'Corroded Brothers', 3, 4, 3, 1, '', w('Scale Rifle', 24, 1, 'AP(1), Shred'), w('Gauntlet', 0, 1)),
      u('rusted-b', 'Corroded Brothers', 3, 4, 3, 1, '', w('Scale Rifle', 24, 1, 'AP(1), Shred'), w('Gauntlet', 0, 1)),
      u('chanter', 'Rust Chanter', 1, 4, 4, 3, 'Caster(2)', w('Bell Staff', 0, 2, 'AP(1)')),
      u('acid', 'Acid Bearer', 1, 4, 3, 3, '', w('Acid Sprayer', 12, 2, 'Reliable, Blast(3), Shred'), w('Gauntlet', 0, 1)),
    ],
  },
  {
    id: 'stillbell', name: 'Stillbell Tribunal', builtin: true,
    blurb: 'Judges who carry cast bells. Their hum smothers sorcery, and their hammers settle the rest.',
    armyRule: { n: 'Spell Resistance' },
    units: [
      u('high-ringer', 'High Ringer', 1, 3, 3, 3, 'Hero, Fearless', w('Verdict Pistol', 12, 2, 'AP(1)'), w('Bell Mace', 0, 3, 'AP(2)')),
      u('toll-a', 'Tollkeepers', 3, 4, 3, 1, '', w('Chain Carbine', 18, 1, 'AP(1)'), w('Handbell Flail', 0, 2)),
      u('toll-b', 'Tollkeepers', 3, 4, 3, 1, '', w('Chain Carbine', 18, 1, 'AP(1)'), w('Handbell Flail', 0, 2)),
      u('hammerer', 'Bronze Hammerer', 1, 3, 3, 3, 'Furious, Fast', w('Founder\'s Hammer', 0, 4, 'AP(2)')),
      u('censer', 'Slag Pourer', 1, 4, 3, 3, 'Repel Ambushers', w('Burning Ladle', 12, 1, 'AP(1), Reliable, Blast(3)'), w('Iron Hook', 0, 2)),
    ],
  },
  {
    id: 'vigil', name: 'Dawnward Vigil', builtin: true,
    blurb: 'Five elite sentinels, each a master of one thing. Every loss hurts.',
    armyRule: { n: 'Versatile Expert' },
    units: [
      u('marshal', 'Vigil Marshal', 1, 3, 2, 3, 'Hero, Fearless', w('Sun Pistol', 12, 2, 'AP(1)'), w('Dawn Blade', 0, 4, 'AP(2)')),
      u('storm', 'Storm Sentinel', 1, 4, 3, 3, 'Fearless, Quick Shot', w('Heavy Pistol', 12, 2, 'AP(1)'), w('Chain Glaive', 0, 3, 'AP(1)')),
      u('rifle', 'Rifle Sentinel', 1, 4, 3, 3, 'Fearless', w('Vigil Rifle', 18, 3, 'AP(1)'), w('Fists', 0, 2)),
      u('far', 'Far Sentinel', 1, 3, 4, 3, 'Stealth, Scout', w('Long Rifle', 30, 1, 'AP(2), Deadly(2)'), w('Fists', 0, 2)),
      u('siege', 'Siege Sentinel', 1, 4, 3, 3, 'Fearless, Slow, Relentless', w('Heavy Repeater', 24, 3, 'AP(1)'), w('Fists', 0, 2)),
    ],
  },
];

export const BUILTIN: Team[] = TEAMS.map(priced);
