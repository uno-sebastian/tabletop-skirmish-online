import type { GameState, Player, Pt, Unit } from '../engine/types';
import { inRange, maySeize } from '../engine/game';
import { totalWounds, woundsLeft } from '../engine/rules';
import { gap } from '../engine/geometry';
import { HELP_RANGE, MAX_TOKENS, casterLevel, helpers } from '../engine/spells';
import { esc, num } from './dom';

/** Wounds left. A unit that isn't on the table yet has all of them. */
export const health = (u: Unit) => num(u.status === 'waiting' || u.status === 'reserve' ? totalWounds(u.def) : woundsLeft(u));
/** The two parts of every unit's label: its health on its team's colour, then its name. The letter for twins is in the name. */
export const labelParts = (u: Unit, extra = '') => `<i data-hint="Health" data-more="${health(u)} of ${num(totalWounds(u.def))} wounds left">${health(u)}</i><b>${esc(u.def.name)}${extra}</b>`;
/** How a unit is shown on every screen, the same as above the table. */
export const unitLabel = (u: Unit) => `<span class="unit p${u.owner ? 1 : 0}" data-plain>${labelParts(u)}</span>`;

const tokens = (n: number) => `${num(n)} token${n === 1 ? '' : 's'}`;
/** A dot for each spell token, for the label above the table. A Caster that has spent them all shows an empty one. */
export const orbs = (u: Unit) => (u.tokens > 0 || casterLevel(u) ? `<span class="orbs" data-hint="Spell tokens" data-more="${num(u.tokens)} of ${MAX_TOKENS}, to spend on spells" role="img" aria-label="${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'}">${
  '<s></s>'.repeat(Math.max(0, Math.min(MAX_TOKENS, num(u.tokens)))) || '<s class="none"></s>'}</span>` : '');
const PENNANT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 22V3"/><path class="cloth" d="M6 4h13l-4 4.5 4 4.5H6z"/></svg>';
/** A little flag for a unit that is close enough to an objective, for the label above the table. `at` is where its models are, or would be after a move that is being planned. */
export function pennant(s: GameState, u: Unit, at: Pt[]): string {
  if (!at.length) return '';
  const here = { ...u, models: at.map(p => ({ x: p.x, y: p.y, w: 0 })) }, near = s.objectives.flatMap((o, i) => (inRange(here, o) ? [i + 1] : []));
  if (!near.length) return '';
  const what = `In range of objective ${near.join(' and ')}`, can = maySeize(s, u);
  const more = can ? 'Within 3", so it counts at the end of the round' : u.shaken ? 'But Shaken units can\'t seize or contest' : 'But it arrived this round, so it can\'t seize or contest yet';
  return `<span class="pennant${can ? '' : ' idle'}" data-hint="${what}" data-more="${esc(more)}" role="img" aria-label="${what}">${PENNANT}</span>`;
}
/** The same sign in the list of controls. */
export const PENNANT_SIGN = `<span class="pennant">${PENNANT}</span>`;
/**
 * Whose tokens `p` can spend on a spell that `u` casts, and whose are too far away. `cost` is what the caster still has to pay for the spell itself.
 */
export function purse(s: GameState, u: Unit, p: Player, cost = 0): string {
  const near = helpers(s, u, p), has = near.map(h => ({ h, n: h.tokens - (h.id === u.id ? cost : 0) })).filter(k => k.n > 0), total = has.reduce((n, k) => n + k.n, 0);
  const far = s.units.filter(h => h.owner === p && h.status === 'board' && h.tokens > 0 && !near.includes(h) && gap(h, u) > HELP_RANGE);
  return `You can spend ${cost ? `${num(total)} more` : tokens(total)}: ${has.map(k => `${esc(k.h.def.name)} has ${num(k.n)}`).join(', ')}.${has.length > 1 ? ' The closest pays first.' : ''}${
    far.length ? ` Too far away to help, over ${HELP_RANGE}": ${far.map(h => `${esc(h.def.name)} with ${num(h.tokens)}`).join(', ')}.` : ''}`;
}
