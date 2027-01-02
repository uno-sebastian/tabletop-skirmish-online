/** The miniatures and paint schemes a unit can use. Looks only: bases and rules come from the unit's stats. */

export interface Mini {
  name: string;
  /** One file per pose. The models of a unit take turns. */
  files: string[];
  /** Height of the top of the head in inches, if arms or weapons reach higher. */
  head?: number;
}
export const MINIS: Record<string, Mini> = {
  praetor: { name: 'Caped officer', files: ['praetor'] },
  enforcer: { name: 'Armored rifleman', files: ['enforcer-1', 'enforcer-2', 'enforcer-3'], head: 1.2 },
  exoknight: { name: 'Powered armor', files: ['exoknight'], head: 1.25 },
  peacekeeper: { name: 'Riot shield', files: ['peacekeeper'] },
  slasher: { name: 'Four-armed beast', files: ['slasher'], head: 1.04 },
  slisk: { name: 'Lizard warrior', files: ['slisk-1', 'slisk-2'], head: 1.04 },
  krogg: { name: 'Frog hunter', files: ['krogg'], head: 1.06 },
  mytoan: { name: 'Walking mushroom', files: ['mytoan-1', 'mytoan-2', 'mytoan-3'] },
  engineer: { name: 'Masked engineer', files: ['engineer'] },
  goblin: { name: 'Space goblin', files: ['goblin-1', 'goblin-2', 'goblin-3'] },
  scav: { name: 'Scavenger with pistol', files: ['scav'] },
  repairmech: { name: 'Squat robot', files: ['repairmech'] },
  pontiff: { name: 'Mushroom elder', files: ['pontiff'] },
  understrider: { name: 'Mushroom giant', files: ['understrider'] },
  witch: { name: 'Witch with torch', files: ['witch'], head: 1.14 },
  colonist: { name: 'Colonist', files: ['colonist-1', 'colonist-2', 'colonist-3'] },
  trader: { name: 'Dwarf in a spacesuit', files: ['trader'] },
  warbot: { name: 'War robot', files: ['warbot'] },
  cipher: { name: 'Robot on tracks', files: ['cipher'] },
  tikbalang: { name: 'Horse-headed warrior', files: ['tikbalang'] },
  darkwood: { name: 'Horned raider', files: ['marauder', 'stalker'], head: 1.1 },
  juggernaut: { name: 'Horned mace bearer', files: ['juggernaut'] },
  minotaur: { name: 'Minotaur', files: ['minotaur'] },
  draugr: { name: 'Undead lord', files: ['draugr'] },
  bonesuit: { name: 'Skeleton in a spacesuit', files: ['bonesuit-1', 'bonesuit-2'] },
  arcanist: { name: 'Staff bearer', files: ['arcanist'], head: 1.24 },
  commander: { name: 'Caped trooper', files: ['commander'] },
  blade: { name: 'Powered armor with sword', files: ['blade'], head: 1.32 },
  spacer: { name: 'Helmeted rifleman', files: ['spacer'], head: 1.29 },
  kneeler: { name: 'Kneeling trooper', files: ['kneeler'] },
  hardsuit: { name: 'Heavy suit', files: ['hardsuit'] },
  gunslinger: { name: 'Gunslinger', files: ['gunslinger'] },
  trooper: { name: 'Trooper with air tanks', files: ['trooper-1', 'trooper-2', 'trooper-3'], head: 1.27 },
  walker: { name: 'Egg-shaped robot on legs', files: ['walker'] },
  scrapper: { name: 'Wasteland fighter with axe', files: ['scrapper'], head: 1.31 },
  mechanic: { name: 'Mechanic with air tanks', files: ['mechanic'] },
  highblood: { name: 'Flying noble in a cape', files: ['highblood'] },
  cyclops: { name: 'One-eyed robot with rifle', files: ['cyclops'] },
  warden: { name: 'One-eyed robot with shield', files: ['warden'], head: 1.26 },
  officer: { name: 'Officer in a space helmet', files: ['officer'] },
  drone: { name: 'Hovering drone', files: ['drone'] },
  ranger: { name: 'Commando with beret', files: ['ranger'] },
  infantry: { name: 'Soldier with gas mask', files: ['infantry-1', 'infantry-2'] },
  gatling: { name: 'Mercenary with rotary gun', files: ['gatling'] },
  lookout: { name: 'Lookout with telescope', files: ['lookout'], head: 1.22 },
  gothi: { name: 'Bearded elder with staff', files: ['gothi'] },
  acolyte: { name: 'Hooded cultist', files: ['acolyte-1', 'acolyte-2', 'acolyte-3'], head: 1.22 },
  gretel: { name: 'Blindfolded duelist', files: ['gretel'], head: 1.3 },
  vala: { name: 'Robed seer with staff', files: ['vala'], head: 1.27 },
  cosmolord: { name: 'Knight with sword and book', files: ['cosmolord'] },
  cosmoknight: { name: 'Space knight', files: ['cosmoknight-1', 'cosmoknight-2'], head: 1.28 },
  kharek: { name: 'Priest with mace', files: ['kharek'] },
  'hardsuit-b': { name: 'Heavy suit, gun raised', files: ['hardsuit-2'] },
  troll: { name: 'Troll with katana', files: ['troll'], head: 1.48 },
  pigman: { name: 'Pig-headed commando', files: ['pigman'] },
  demonsworn: { name: 'Horned knight with poleaxe', files: ['demonsworn'] },
  medic: { name: 'Medic with mechanical arm', files: ['medic'] },
  overseer: { name: 'Colony overseer', files: ['overseer'] },
};
/** The miniatures of earlier versions, and what stands in for them in teams that still name one. */
export const OLD_MINIS: Record<string, string> = {
  sister: 'praetor', dwarf: 'goblin', crossbow: 'scav', samurai: 'peacekeeper', soldier: 'enforcer', elf: 'praetor', robot: 'repairmech', lizard: 'slisk',
};

/** Colours for the main part, legs, trim and head, and gear held away from the body. */
export interface Paint { name: string; main: string; legs: string; trim: string; gear: string }
export const PAINTS: Record<string, Paint> = {
  steel: { name: 'Steel gray', main: '#8b9bb0', legs: '#4c5666', trim: '#e6dcc0', gear: '#3a3f48' },
  command: { name: 'Ivory and gold', main: '#e8e1cd', legs: '#6b7688', trim: '#d9a63a', gear: '#4a4438' },
  moss: { name: 'Swamp green', main: '#6f9a52', legs: '#46683d', trim: '#c9d67c', gear: '#5a4a38' },
  venom: { name: 'Violet', main: '#8a5fae', legs: '#4f3f6e', trim: '#b7e07a', gear: '#3f5a48' },
  ember: { name: 'Burnt orange', main: '#cf7a35', legs: '#5a4a40', trim: '#e9c98f', gear: '#45413f' },
  brass: { name: 'Black and brass', main: '#4a4644', legs: '#7a3b2a', trim: '#d8a848', gear: '#8f7a4a' },
  bone: { name: 'Bone white', main: '#d8ceb4', legs: '#8d8168', trim: '#b5524a', gear: '#5c5140' },
  crimson: { name: 'Crimson', main: '#a83a3a', legs: '#c9bd9f', trim: '#f0e4c8', gear: '#4d3a34' },
  teal: { name: 'Sea teal', main: '#3f9a94', legs: '#2b5a66', trim: '#e8c78a', gear: '#5a4634' },
  navy: { name: 'Navy and brass', main: '#2f4a78', legs: '#2a2f3d', trim: '#dcb45a', gear: '#6b5640' },
  obsidian: { name: 'Obsidian', main: '#3a3d4a', legs: '#23252e', trim: '#e2703a', gear: '#6d7280' },
  copper: { name: 'Copper', main: '#b0683f', legs: '#383a44', trim: '#7fb8a4', gear: '#5b5f6b' },
  hide: { name: 'Rust-brown hide', main: '#8a4b2f', legs: '#54382b', trim: '#e3d6b4', gear: '#6b6258' },
  warpaint: { name: 'Hide and war paint', main: '#5e4636', legs: '#3b2d26', trim: '#c8402f', gear: '#cfc3a2' },
  verdigris: { name: 'Verdigris', main: '#5fa58c', legs: '#4a4038', trim: '#b4713f', gear: '#39332f' },
  iron: { name: 'Rusted iron', main: '#5a4c44', legs: '#38322f', trim: '#79c2a5', gear: '#9a5a34' },
  dawn: { name: 'Pale gold', main: '#dcb866', legs: '#f0ebdf', trim: '#ffffff', gear: '#4b5566' },
  sunlit: { name: 'White and gold', main: '#f2eee4', legs: '#c39a48', trim: '#e0a92e', gear: '#3f4a5c' },
};
