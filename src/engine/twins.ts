import type { Unit } from './types';

/** Tells apart units with the same name in one team: Skitterlings α, Skitterlings β. */
const GREEK = [...'αβγδεζηθικλμνξοπρστυφχψω'];
const LETTER = new RegExp(` (?:[${GREEK.join('')}]|#\\d+)$`);
type Named = Pick<Unit, 'owner' | 'def'>;

/** A unit's name without its letter. Letters that players typed themselves stay, unless there is a twin. */
export const base = (name: string) => name.replace(LETTER, '');
/** The name on the unit's profile, as its team has it. */
export const plainName = (u: Named, all: Named[]) =>
  (all.some(x => x !== u && x.owner === u.owner && base(x.def.name) === base(u.def.name)) ? base(u.def.name) : u.def.name);

/**
 * Gives a letter to each unit that shares its name with another of its team. It is part of the name, so that the log and
 * every screen say which one is meant, and it stays the same all match, whoever is lost. Doing it twice changes nothing.
 */
export function nameTwins(units: Named[]) {
  const seen = new Map<string, number>();
  const twins = units.filter(u => units.some(x => x !== u && x.owner === u.owner && x.def.name === u.def.name));
  for (const u of twins.map(u => ({ u, name: u.def.name }))) {
    const k = `${u.u.owner}${u.name}`, n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    u.u.def.name = `${u.name} ${GREEK[n] ?? `#${n + 1}`}`;
  }
}
