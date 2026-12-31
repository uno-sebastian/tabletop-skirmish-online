import type { UnitDef } from '../../engine/types';
import { MINIS, PAINTS } from '../../data/minis';
import { base } from '../../engine/twins';
import { miniGeometry } from './assets';

/** Which of `MINIS` a unit gets. */
export function miniOf(def: UnitDef): string {
  if (def.mini && Object.hasOwn(MINIS, def.mini)) return def.mini;
  // Units without a chosen miniature get one that stays the same for the whole game.
  const names = Object.keys(MINIS);
  return names[[...base(`${def.name}`)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % names.length];
}

/** The miniature that stands for a unit's model number `index`, and how large it is. `geo` is null while the models load, or if one is missing. */
export function look(def: UnitDef, owner: number, index: number) {
  const paint = def.paint && Object.hasOwn(PAINTS, def.paint) ? def.paint : owner ? 'steel' : 'ember';
  return { geo: miniGeometry(miniOf(def), paint, index), size: def.tough >= 6 ? 1.65 : def.tough >= 3 ? 1.22 : 1 };
}
