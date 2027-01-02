export type Player = 0 | 1;
export interface Pt { x: number; y: number }

export interface Rule { n: string; v?: number }

/** range 0 = melee. `count` = how many models in the unit carry it (default: all). */
export interface Weapon {
  name: string;
  range: number;
  attacks: number;
  count?: number;
  rules: Rule[];
}

export interface UnitDef {
  id: string;
  name: string;
  quality: number;
  defense: number;
  tough: number;
  models: number;
  points: number;
  rules: Rule[];
  weapons: Weapon[];
  /** Auras it has, see `AURAS`, and which other units of its team each was picked for, by `id`. */
  auras?: { n: string; to: string[] }[];
  /** Which miniature and paint scheme stand for it on the table, see `src/data/minis.ts`. Looks only. */
  mini?: string;
  paint?: string;
}

/** What a unit has from an aura: a unit rule, or with `on` a rule for its weapons. `from` is the unit with the aura. */
export interface Gift extends Rule { on?: 'melee' | 'shooting'; from: string }

/** A spell either hits enemies or gives units a rule until its next use (see `BOONS`). */
export interface Spell {
  name: string;
  cost: number;
  kind: 'hits' | 'bless' | 'curse';
  range: number;
  /** How many units it can affect. */
  targets: number;
  /** For `hits`: hits on each target, with these weapon rules. */
  hits: number;
  rules: Rule[];
  /** For `bless` and `curse`: the unit rule it gives. */
  gives: string;
}

export interface Team {
  id: string;
  name: string;
  blurb: string;
  units: UnitDef[];
  /** A unit rule that every unit in the team has. */
  armyRule?: Rule;
  /** Used by Casters. Without any, they use the common spells. */
  spells?: Spell[];
  builtin?: boolean;
}

/** Only living models are stored. Wounds only ever sit on the last one. */
export interface Model extends Pt { w: number }

export interface Unit {
  id: string;
  owner: Player;
  def: UnitDef;
  models: Model[];
  status: 'waiting' | 'reserve' | 'board' | 'dead';
  /** Which piece of terrain it is inside of, by its place in the list. Only buildings can be entered, see `buildings.ts`. */
  inside?: number;
  /** Which floor of that building, from 0. Left out on the ground floor. */
  floor?: number;
  activated: boolean;
  shaken: boolean;
  fatigued: boolean;
  /** There was no room for it in its zone, so it deploys along with the Scouts. */
  late?: true;
  /** Round this unit arrived from Ambush (0 = deployed normally). */
  ambushRound: number;
  /** Indices of Limited weapons already used. */
  spent: number[];
  /** Wounds taken during the current activation. */
  hurt: number;
  /** Moved during its activation this round. */
  moved: boolean;
  /** Used its Hit & Run move this round. */
  ran: boolean;
  /** Spell tokens. */
  tokens: number;
  /** Rules from spells, each lost after its next use. */
  boons: { n: string; used?: boolean }[];
  /** Rules from auras, its own included. */
  auras: Gift[];
}

/** `block` is anything solid: landmarks such as rocks, and the walls of ruins, see `wallsOf`. */
export type TerrainKind = 'block' | 'woods' | 'ruin' | 'rubble' | 'mines' | 'high';
/** Rectangle by centre and half-size; `round` makes it an ellipse-free circle of radius hw. */
export interface Terrain { kind: TerrainKind; x: number; y: number; hw: number; hh: number; round?: boolean; /** Height of `high` pieces and landmarks, in inches. */ h?: number;
  /** Which model stands here, its quarter turns, and whether it is mirrored first. The walls of a ruin follow from these. */
  art?: string; turn?: number; flip?: boolean }

export interface Objective extends Pt { owner: Player | null }

export type ActionKind = 'hold' | 'advance' | 'rush' | 'charge';

export type Wild = 'hit' | 'ap';

export interface Active {
  unit: string;
  action: ActionKind;
  /** `cast` comes after moving and before attacking, and is skipped when there is nothing to do. Before moving, see `Start`. */
  stage: 'cast' | 'shoot' | 'melee' | 'done';
  /** Who is being charged. */
  foe: string | null;
  /** That was the closest enemy it could charge. Only worked out for units with a rule about it. */
  near: boolean;
  /** Spells already tried, and whether Mend was used. */
  cast: number[];
  mended: boolean;
  /** This activation's Unpredictable result. */
  wild: Wild | null;
  fired: number[];
  targets: string[];
  /** Units in this activation's melee: they skip the normal end-of-activation morale test. */
  melee: string[];
}

/** What a unit has done before its action is chosen: free moves, spells, and the part of its move that it made to cast them. */
export interface Start {
  unit: string;
  /** Has used Bounding or Nimble. */
  bound: boolean;
  /** Has teleported, and how it must go on: not with Hold, or only with Rush. */
  blink: null | 'move' | 'rush';
  /** It was in a minefield, or crossed one. */
  mines: boolean;
  /** Spells already tried. */
  cast: number[];
  /** How many inches of its move it has used. Whatever it goes on to do has that much less. */
  used: number;
  /** It touched difficult ground on the way, which limits all of its move. */
  rough: boolean;
  /** It has rolled for dangerous ground. Once is enough. */
  dared: boolean;
}

export type Pending =
  | { t: 'strikeBack'; player: Player; unit: string; target: string }
  | { t: 'push'; player: Player; unit: string }
  | { t: 'consolidate'; player: Player; unit: string }
  | { t: 'skirmish'; player: Player; unit: string }
  /** A free move before activating, up to `max` inches: Bounding or Nimble, and Teleport. */
  | { t: 'bound' | 'blink'; player: Player; unit: string; max: number }
  /** `unit` is the caster; `player` may spend tokens against it. */
  | { t: 'dispel'; player: Player; unit: string; spell: number; targets: string[]; boost: number };

export interface LogEntry {
  k: 'info' | 'head' | 'dice' | 'bad';
  p?: Player;
  text: string;
  dice?: number[];
  /** Lowest face that counts as a success, for colouring. */
  need?: number;
  /** For a spell being cast: the units it was aimed at, by id. A spell that fizzles leaves no other trace of them. */
  on?: string[];
}

/** OPR's optional bonuses for a computer player, see `challenge.ts`. */
export interface Bonuses { side: Player; activations: boolean; tied: boolean; losing: boolean }
/** `left` is how many more units its side activates before the turn passes. */
export interface Challenge extends Bonuses { left: number }

export type Phase = 'objectives' | 'deploy' | 'scout' | 'ambush' | 'play' | 'over';

export interface GameState {
  v: number;
  rng: number;
  seq: number;
  phase: Phase;
  round: number;
  turn: Player;
  first: Player;
  finishedFirst: Player | null;
  names: [string, string];
  teams: [string, string];
  spells: [Spell[], Spell[]];
  /** Which map this is, see `maps.ts`. */
  map: string;
  /** How the sides start, see `layouts.ts`. `swapped` says who got which zone, where the two differ. */
  layout: string;
  swapped: boolean;
  /** 0 to 999, different for each game, so an AI doesn't play every game on one map alike. It says nothing useful about the dice. */
  salt: number;
  terrain: Terrain[];
  objectives: Objective[];
  /** 0 until it has been rolled or chosen, see `counting`. */
  objectivesTotal: number;
  units: Unit[];
  /** A unit that has made a free move or cast a spell, and so is the one to activate. */
  start: Start | null;
  active: Active | null;
  pending: Pending[];
  passed: [boolean, boolean];
  /** Solo rules: this side deploys only after the other has arranged its whole army and confirmed, see `arranging`. */
  deployLast: Player | null;
  challenge: Challenge | null;
  winner: Player | 'draw' | null;
  log: LogEntry[];
}

export type Action =
  /** How many objectives there will be: `n`, or null to roll for it. */
  | { t: 'markers'; n: number | null }
  | { t: 'objective'; to: Pt }
  /** `into` and `floor` as in `activate`. */
  | { t: 'deploy'; unit: string; to: Pt; into?: number; floor?: number }
  | { t: 'reserve'; unit: string }
  /** While arranging: back to the shelf, and done arranging. */
  | { t: 'recall'; unit: string }
  | { t: 'deployed' }
  | { t: 'pass' }
  /** A free move before activating, see `Start`. */
  | { t: 'free'; unit: string; rule: 'bound' | 'blink' }
  | { t: 'activate'; unit: string; action: 'hold' }
  /** With `into`, `to` is in that building, on `floor`, or on the ground floor without one. Otherwise it is outside, or on a roof. */
  | { t: 'activate'; unit: string; action: 'advance' | 'rush'; to: Pt; into?: number; floor?: number }
  | { t: 'activate'; unit: string; action: 'charge'; target: string }
  | { t: 'shoot'; weapon: number; target: string }
  /** `unit` says who casts before choosing its action. After that it is the active unit. */
  | { t: 'cast'; unit?: string; spell: number; targets: string[]; boost: number; /** Before its action is chosen it can first move this way, which counts against its move. `as` is how far it may go: no further than that action would let it. */ move?: { as: 'advance' | 'rush'; to: Pt; into?: number; floor?: number } }
  | { t: 'dispel'; n: number }
  | { t: 'mend'; unit: string }
  /** Done casting, or done shooting. */
  | { t: 'end' }
  | { t: 'strikeBack'; yes: boolean }
  | { t: 'move'; to: Pt | null };

export const BOARD = 48;
export const ZONE = 12;
export const ROUNDS = 4;
export const STATE_VERSION = 20;

export const other = (p: Player): Player => (p === 0 ? 1 : 0);
