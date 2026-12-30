import type { Unit } from '../engine/types';
import { totalWounds, woundsLeft } from '../engine/rules';
import { esc, num } from './dom';

/** Wounds left. A unit that isn't on the table yet has all of them. */
export const health = (u: Unit) => num(u.status === 'waiting' || u.status === 'reserve' ? totalWounds(u.def) : woundsLeft(u));
/** The two parts of every unit's label: its health on its team's colour, then its name. The letter for twins is in the name. */
export const labelParts = (u: Unit, extra = '') => `<i title="Wounds left">${health(u)}</i><b>${esc(u.def.name)}${extra}</b>`;
/** How a unit is shown on every screen, the same as above the table. */
export const unitLabel = (u: Unit) => `<span class="unit p${u.owner ? 1 : 0}" data-plain>${labelParts(u)}</span>`;
