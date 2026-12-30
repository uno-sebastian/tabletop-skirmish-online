import type { Action, GameState } from '../engine/types';
import { esc } from './dom';
import type { Sound } from './sound/recipes';

/** How far the computer's thinking has got on screen: only the words, then the doodle too, then it scratches its head. */
export type Ponder = 'words' | 'face' | 'hum';
/** What the computer calls out as it acts: it has had an idea, or it goes for somebody. */
export type Mood = 'move' | 'attack';
export interface Cry { mood: Mood; words: string; sound: Sound }

/** What is written is also what the voice says. */
const CRIES: Record<Mood, Cry[]> = {
  move: [{ mood: 'move', words: 'Ah-ha!', sound: 'cry.move.0' }, { mood: 'move', words: 'Oho!', sound: 'cry.move.1' }],
  attack: [{ mood: 'attack', words: 'Grrr!', sound: 'cry.attack.0' }, { mood: 'attack', words: 'Hmph!', sound: 'cry.attack.1' }],
};
export const cryFor = (mood: Mood): Cry => CRIES[mood][Math.random() < 0.65 ? 0 : 1];

/** Whether an action is worth calling out. `s` is the state before it. */
export function moodOf(a: Action, s: GameState): Mood | null {
  if (a.t === 'activate') return a.action === 'charge' ? 'attack' : a.action === 'hold' ? null : 'move';
  if (a.t === 'shoot' || (a.t === 'strikeBack' && a.yes)) return 'attack';
  if (a.t === 'cast') { const u = s.units.find(k => k.id === s.active?.unit); return u && s.spells[u.owner][a.spell]?.kind === 'hits' ? 'attack' : null; }
  return null;
}

/** Lines are drawn twice, white under black, so that they stand out on any table. */
const line = (d: string) => `<path class="under" d="${d}"/><path d="${d}"/>`;
const dot = (x: number, y: number, r: number) => `<circle class="dot" cx="${x}" cy="${y}" r="${r}"/>`;
const HIP = line('M95 82 L113 97 L97 114') + dot(97, 114, 5), BODY = 'M38 128 C41 96 34 62 41 40 C48 17 88 8 98 32 C104 50 93 78 98 128';

/** Our own doodle of somebody at the table. It has no bottom edge, because it stands behind the words. */
const doodle = (back: string, face: string, front = '') => `<svg viewBox="0 -8 124 132" aria-hidden="true">
  ${back}<path class="under" d="${BODY}"/><path class="body" d="${BODY}"/>${face}${front}</svg>`;
const curl = `${line('M72 16 Q76 6 86 3')}<circle class="dot under" cx="88" cy="2" r="7"/>${dot(88, 2, 4.5)}`;

const THINKING = doodle(curl + HIP, `${dot(66, 38, 3.6)}${dot(86, 34, 3.6)}<path d="M60 60 Q70 51 78 55 T92 50"/>`,
  `<g class="arm">${line('M42 88 L17 66 L45 39')}${dot(45, 39, 6)}</g>`);
const CALLING: Record<Mood, string> = {
  // Eyes wide, a big grin, and a finger in the air.
  move: doodle(`${line('M70 16 L70 3')}<circle class="dot under" cx="70" cy="1" r="7"/>${dot(70, 1, 4.5)}${line('M42 88 L22 101 L40 115')}`,
    `${dot(64, 37, 5)}${dot(86, 34, 5)}<path class="mouth" d="M58 53 Q76 58 92 48 Q90 72 76 72 Q62 72 58 53Z"/>`,
    `<g class="arm">${line('M95 84 L115 68 L112 36')}${line('M112 34 L112 14')}${dot(112, 37, 6)}</g>`),
  // Brows down, a tight frown, and arms crossed.
  attack: doodle(curl, `<path d="M54 28 L68 34"/><path d="M77 33 L90 26"/>${dot(65, 41, 3.8)}${dot(87, 38, 3.8)}<path d="M53 67 Q60 55 75 55 L92 54"/>`,
    '<path d="M39 82 L57 103 L84 88 L92 94"/><path d="M97 82 L81 103 L54 88 L46 94"/>'),
};

export const ponderHtml = (name: string) => `<div class="doodle">${THINKING}</div><p>${esc(name)} is thinking<i>.</i><i>.</i><i>.</i></p>`;
export const cryHtml = (c: Cry) => `<div class="doodle">${CALLING[c.mood]}</div><p>${esc(c.words)}</p>`;
