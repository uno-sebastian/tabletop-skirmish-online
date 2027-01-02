import type { Pt } from '../engine/types';

/**
 * What a player is doing right now, sent to the other one so that they can watch: the unit in their hand, the dice they
 * throw. It is only for show. The game never depends on it, and a player who gets none of it can still play.
 */

/** One roll: the `seq` of the step it belongs to, and how many log lines of that step come after it, counting its own. */
export type RollKey = [seq: number, left: number];

/** A move being considered. `seq` is the state it is about. */
export interface Plan {
  k: 'plan'; seq: number;
  /** The unit that is selected or being moved. */
  unit: string | null;
  /** Where that unit, or while objectives are placed the next objective, is held or would go. */
  to: Pt | null;
  held: boolean; bad: boolean;
  act: 'advance' | 'rush' | 'charge' | null;
  /** The building it would go into, by its place in the terrain. */
  into?: number;
  /** The floor it would go to there, if that isn't the ground floor. */
  floor?: number;
  /** Who would be charged, or who a spell is aimed at. */
  at: string[];
  /** The spell being considered, by its place among those of that side. */
  spell?: number;
}
/** How wide and deep the sender's dice tray is, in die widths. */
type Size = [number, number];
/** Where the hand with the dice is: in the tray, over the battlefield, shaking them, or nowhere once they are put back. */
export interface Hand { k: 'hand'; key: RollKey; how: 'tray' | 'board' | 'shake' | 'none'; x: number; z: number; tray?: Size }
/** A whole throw, in whole numbers to keep it short. See `packThrow`. */
export interface Cast {
  k: 'throw'; key: RollKey; board: boolean; tray?: Size; n: number; frames: number; data: number[];
  /** Frame, speed, 1 for another die, x and z of every knock, one after the other. */
  knocks: number[];
  /** Dice to be thrown again: index, then 0. */
  bad: number[];
  /** What the dice knocked about on the battlefield: which thing, and where it was, like `data`. */
  props: [string, number[]][];
}
export type DiceNews = Hand | Cast | { k: 'skip'; key: RollKey };
/** The longest message, in characters. */
export const MOST_WORDS = 200;
/** `done` means that this player has seen everything up to that state, so no more throws for it will come. */
/** A few words from the other player. They stay in the battle log on both screens, but never in the game. */
export interface Say { k: 'say'; text: string }
/** Dice go from 12 mm to 50 mm across. 16 mm is the usual size. */
export const DICE_MM = { least: 12, normal: 16, most: 50 };
/** What a player's side looks like: the colour picked for the army, and how large the dice are. `units` is how distances are shown: the host's choice counts for both. */
export interface Look { k: 'look'; color: string; mm: number; units: 'in' | 'cm' }
export type Live = Look | Plan | DiceNews | Say | { k: 'done'; seq: number };

/** Every how many frames a throw is sent. The ones in between are filled in. */
export const EVERY = 3;
export const samples = (frames: number) => Math.ceil((frames - 1) / EVERY) + 1;
/** How many knocked over things are sent. */
export const MOST_PROPS = 40;
const MOST_DICE = 40, MOST_FRAMES = 400, MOST_KNOCKS = 3000, FAR = 200;

const whole = (v: unknown, most: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= most;
const near = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= FAR;
const list = (v: unknown, most: number, size: number): v is number[] => Array.isArray(v) && v.length <= most && v.every(x => Number.isFinite(x) && Math.abs(x) <= size);
const size = (v: unknown): { tray?: Size } => (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'number' && x >= 3 && x <= 40) ? { tray: [v[0], v[1]] } : {});
const id = (v: unknown): v is string => typeof v === 'string' && v.length <= 40;

/** A message on one line, without characters that can't be seen or that turn text around, or null if nothing is left of it. */
export function cleanWords(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 4 * MOST_WORDS ? v.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim().slice(0, MOST_WORDS) || null : null;
}

/** The other player's look, or null if there is none. Whether the colour exists is up to `colors.ts`. */
export function cleanLook(x: unknown): Look | null {
  const m = x as Record<string, unknown> | null;
  return m && typeof m === 'object' && m.k === 'look' && id(m.color) && whole(m.mm, DICE_MM.most) && m.mm >= DICE_MM.least ? { k: 'look', color: m.color, mm: m.mm, units: m.units === 'cm' ? 'cm' : 'in' } : null;
}

/** Rebuilds news from the other player out of only what it should hold, or null if it makes no sense. */
export function cleanLive(x: unknown): Live | null {
  if (!x || typeof x !== 'object') return null;
  const m = x as Record<string, any>;
  if (m.k === 'done') return whole(m.seq, 1e9) ? { k: 'done', seq: m.seq } : null;
  if (m.k === 'look') return cleanLook(m);
  if (m.k === 'say') { const text = cleanWords(m.text); return text ? { k: 'say', text } : null; }
  if (m.k === 'plan') {
    if (!whole(m.seq, 1e9)) return null;
    const to = m.to && near(m.to.x) && near(m.to.y) ? { x: m.to.x, y: m.to.y } : null;
    return {
      k: 'plan', seq: m.seq, unit: id(m.unit) ? m.unit : null, to, held: m.held === true, bad: m.bad === true,
      act: ['advance', 'rush', 'charge'].includes(m.act) ? m.act : null, at: Array.isArray(m.at) ? m.at.slice(0, 6).filter(id) : [], ...(whole(m.into, 200) ? { into: m.into, ...(whole(m.floor, 9) && m.floor ? { floor: m.floor } : {}) } : {}),
      ...(whole(m.spell, 20) ? { spell: m.spell } : {}),
    };
  }
  if (!Array.isArray(m.key) || !whole(m.key[0], 1e9) || !whole(m.key[1], 1e4)) return null;
  const key: RollKey = [m.key[0], m.key[1]];
  if (m.k === 'skip') return { k: 'skip', key };
  if (m.k === 'hand') return ['tray', 'board', 'shake', 'none'].includes(m.how) && near(m.x) && near(m.z) ? { k: 'hand', key, how: m.how, x: m.x, z: m.z, ...size(m.tray) } : null;
  if (m.k !== 'throw' || !whole(m.n, MOST_DICE) || !m.n || !whole(m.frames, MOST_FRAMES) || m.frames < 2) return null;
  const count = samples(m.frames) * m.n * 7;
  if (!list(m.data, count, FAR * 100) || m.data.length !== count || !list(m.knocks, MOST_KNOCKS, 1e5) || m.knocks.length % 5) return null;
  if (!list(m.bad, m.n * 2, m.n) || m.bad.length % 2 || m.bad.some((b: number, i: number) => i % 2 === 0 && !whole(b, m.n - 1))) return null;
  // Older versions don't send any.
  const props: Cast['props'] = [], long = samples(m.frames) * 7;
  if (m.props !== undefined && (!Array.isArray(m.props) || m.props.length > MOST_PROPS)) return null;
  for (const p of m.props ?? []) {
    if (!Array.isArray(p) || !id(p[0]) || !list(p[1], long, FAR * 100) || p[1].length !== long) return null;
    props.push([p[0], p[1]]);
  }
  return { k: 'throw', key, board: m.board === true, ...size(m.tray), n: m.n, frames: m.frames, data: m.data, knocks: m.knocks, bad: m.bad, props };
}
