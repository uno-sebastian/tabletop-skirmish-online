import { BOARD, ZONE, type Terrain } from '../engine/types';
import { MAPS, mapOf, type GameMap } from '../engine/maps';
import { PINES, isContainer, wallsOf } from '../engine/terrain';
import { esc, num } from './dom';

/** A map from above, drawn from the pieces the game would really use. */
function plan(m: GameMap): string {
  const box = (t: Terrain, cls: string) => (t.round ? `<circle cx="${num(t.x)}" cy="${num(t.y)}" r="${num(t.hw)}" class="${cls}"/>`
    : `<rect x="${num(t.x - t.hw)}" y="${num(t.y - t.hh)}" width="${num(2 * t.hw)}" height="${num(2 * t.hh)}" class="${cls}"/>`);
  const inside = m.id === 'random' ? `<text x="${BOARD / 2}" y="${BOARD / 2 + 7}">?</text>`
    : m.build({ rng: 1 }).map(t => box(t, isContainer(t) ? 'cargo' : t.kind === 'high' && num(t.h) > 2 ? `high tall${num(t.h) > 4 ? ' top' : ''}` : t.art === PINES ? 'pines' : t.kind) + wallsOf(t).map(w => box(w, 'wall')).join('')).join('');
  return `<svg viewBox="0 0 ${BOARD} ${BOARD}" class="plan ${m.id}" aria-hidden="true"><rect class="far" width="${BOARD}" height="${ZONE}"/><rect class="near" y="${BOARD - ZONE}" width="${BOARD}" height="${ZONE}"/>${inside}</svg>`;
}

export const mapPicker = () => `<fieldset class="maps" data-plain><legend>Map</legend>${MAPS.map((m, i) =>
  `<label><input type="radio" name="map" value="${m.id}" ${i ? '' : 'checked'}>${plan(m)}<span><b>${esc(m.name)}</b> ${esc(m.blurb)}</span></label>`).join('')}</fieldset>`;
export const pickedMap = (root: ParentNode) => mapOf(root.querySelector<HTMLInputElement>('[name=map]:checked')?.value).id;
