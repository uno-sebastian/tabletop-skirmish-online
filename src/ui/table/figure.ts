import type { UnitDef } from '../../engine/types';
import { MINIS, PAINTS } from '../../data/minis';
import { miniGeometry } from './assets';

export const OWNER = ['#c8432c', '#2a86ab'];

/** The miniature that stands for a unit's model number `index`, and how large it is. `geo` is null while the models load, or if one is missing. */
export function look(def: UnitDef, owner: number, index: number) {
  const names = Object.keys(MINIS);
  // Units without a chosen miniature get one that stays the same for the whole game.
  const pick = [...`${def.name}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % names.length;
  const mini = def.mini && Object.hasOwn(MINIS, def.mini) ? def.mini : names[pick];
  const paint = def.paint && Object.hasOwn(PAINTS, def.paint) ? def.paint : owner ? 'steel' : 'ember';
  return { geo: miniGeometry(mini, paint, index), size: def.tough >= 6 ? 1.65 : def.tough >= 3 ? 1.22 : 1 };
}
