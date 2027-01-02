import type { Player } from '../engine/types';
import { keep, recall } from './dom';

/** `fill` is for panels and dice, `lit` for words on a dark page, `ink` for words on the fill, `rim` for bases and `glow` for outlines. */
export interface Color { name: string; fill: string; lit: string; ink: string; rim: string; glow: string }
export const COLORS = {
  red: { name: 'Red', fill: '#b83a26', lit: '#f08b76', ink: '#fff', rim: '#c8432c', glow: '#ff4a2e' },
  orange: { name: 'Orange', fill: '#b85a12', lit: '#f5a862', ink: '#fff', rim: '#e0741c', glow: '#ff8a2a' },
  yellow: { name: 'Yellow', fill: '#d8b02a', lit: '#f2d675', ink: '#1a1e25', rim: '#e6bd2e', glow: '#ffe04a' },
  green: { name: 'Green', fill: '#2f7a3a', lit: '#86cf8f', ink: '#fff', rim: '#3d9649', glow: '#52e06a' },
  blue: { name: 'Blue', fill: '#2266b4', lit: '#82b8f2', ink: '#fff', rim: '#2b78cf', glow: '#46a6ff' },
  indigo: { name: 'Indigo', fill: '#4a3fb0', lit: '#aba4f6', ink: '#fff', rim: '#5549c9', glow: '#7d70ff' },
  violet: { name: 'Violet', fill: '#8a3ba2', lit: '#d99aec', ink: '#fff', rim: '#a54ac0', glow: '#e070ff' },
  white: { name: 'White', fill: '#e6e3da', lit: '#ffffff', ink: '#1a1e25', rim: '#f0ede4', glow: '#ffffff' },
  black: { name: 'Black', fill: '#121417', lit: '#aeb6c2', ink: '#fff', rim: '#16181c', glow: '#8c97a8' },
} satisfies Record<string, Color>;
export type ColorId = keyof typeof COLORS;
const isColor = (v: unknown): v is ColorId => typeof v === 'string' && Object.hasOwn(COLORS, v);

/** The colours this device uses for its own side and for the other one. They are never the same. */
export function chosen(): [mine: ColorId, theirs: ColorId] {
  const [a, b] = (recall('colors') ?? '').split(','), mine = isColor(a) ? a : 'blue';
  return [mine, isColor(b) && b !== mine ? b : mine === 'red' ? 'blue' : 'red'];
}
/** Picks a colour for your own side (0) or the other one (1). If it was taken, the two swap. */
export function choose(who: 0 | 1, id: string) {
  const now = chosen();
  if (!isColor(id)) return;
  if (now[1 - who] === id) now[1 - who] = now[who];
  now[who] = id;
  keep('colors', now.join());
}

/** The same colour with most of the colour taken out of it. */
export function dulled(c: Color): Color {
  const dull = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), grey = r * 0.3 + g * 0.59 + b * 0.11;
    return `#${[r, g, b].map(v => Math.round(grey + (v - grey) * 0.3).toString(16).padStart(2, '0')).join('')}`;
  };
  return { name: `Dull ${c.name.toLowerCase()}`, fill: dull(c.fill), lit: dull(c.lit), ink: c.ink, rim: dull(c.rim), glow: dull(c.glow) };
}
/** Black and white have no colour to lose, so one of the two turns grey. */
const GREYED: Partial<Record<ColorId, Color>> = {
  white: { name: 'Light gray', fill: '#9b9c9d', lit: '#c3c5c8', ink: '#1a1e25', rim: '#a3a4a6', glow: '#b4b7bb' },
  black: { name: 'Dark gray', fill: '#50555d', lit: '#a3a9b3', ink: '#fff', rim: '#5d636c', glow: '#7c838e' },
};
/**
 * The colours of host and guest, the same on both screens. If they picked the same one, the host's army gets a duller shade of it.
 * With two black or two white armies it is the guest's that turns grey.
 */
export function apart(host: unknown, guest: unknown): [Color, Color] {
  const a = isColor(host) ? host : 'blue', b = isColor(guest) ? guest : 'red', grey = GREYED[a];
  return a !== b ? [COLORS[a], COLORS[b]] : grey ? [COLORS[a], grey] : [dulled(COLORS[a]), COLORS[a]];
}

/** The colours of player 1 and player 2 on this screen. Online, the other player's screen shows the same. */
export const SIDES: [Color, Color] = [COLORS.blue, COLORS.red];
/** Puts the chosen colours to use. `me` is the side this screen belongs to. A shared screen counts as player 1's. Online, `picked` has the choices of host and guest. */
export function wear(me: Player | null, picked?: [unknown, unknown]) {
  const [mine, theirs] = chosen();
  if (picked) [SIDES[0], SIDES[1]] = apart(...picked);
  else { SIDES[me ?? 0] = COLORS[mine]; SIDES[me === 1 ? 0 : 1] = COLORS[theirs]; }
  SIDES.forEach((c, p) => { for (const k of ['fill', 'lit', 'ink'] as const) document.documentElement.style.setProperty(`--p${p}-${k}`, c[k]); });
}

/** A row of colours to choose from. */
export const colorPicker = (who: 0 | 1, title: string) => `<fieldset class="colors" data-plain><legend>${title}</legend>${(Object.keys(COLORS) as ColorId[]).map(id =>
  `<label title="${COLORS[id].name}"><input type="radio" name="color-${who}" value="${id}" aria-label="${COLORS[id].name}" ${chosen()[who] === id ? 'checked' : ''}><i style="background:${COLORS[id].fill}"></i></label>`).join('')}</fieldset>`;
export function wireColors(root: HTMLElement, signal: AbortSignal, me: Player | null) {
  wear(me);
  root.addEventListener('change', e => {
    const el = e.target as HTMLInputElement, who = /^color-([01])$/.exec(el.name)?.[1];
    if (!who) return;
    choose(+who as 0 | 1, el.value);
    wear(me);
    // The other side may have had to swap.
    chosen().forEach((id, k) => { const o = root.querySelector<HTMLInputElement>(`[name=color-${k}][value=${id}]`); if (o) o.checked = true; });
  }, { signal });
}
