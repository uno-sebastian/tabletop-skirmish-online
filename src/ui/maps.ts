import { BOARD, type Terrain } from '../engine/types';
import { MAPS, mapOf, roadsOn, type GameMap } from '../engine/maps';
import { LAYOUTS, layoutOf, type Layout } from '../engine/layouts';
import { PINES, SHRUBS, isContainer, isLoft, isLow, wallsOf } from '../engine/terrain';
import { lookOf } from './looks';
import { esc, num } from './dom';

/** The zones of both sides, and the objectives that have a place of their own. */
const zones = (l: Layout) => l.zones.map((list, p) => list.map(z => `<polygon points="${z.map(q => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ')}" class="${p ? 'far' : 'near'}"/>`).join('')).join('');
const flags = (l: Layout) => l.fixed.map(p => `<circle cx="${p.x}" cy="${p.y}" r="1.5" class="flag"/>`).join('');
/** The pieces the game would really use, from above. */
function pieces(m: GameMap): string {
  const box = (t: Terrain, cls: string) => (t.round ? `<circle cx="${num(t.x)}" cy="${num(t.y)}" r="${num(t.hw)}" class="${cls}"/>`
    : `<rect x="${num(t.x - t.hw)}" y="${num(t.y - t.hh)}" width="${num(2 * t.hw)}" height="${num(2 * t.hh)}" class="${cls}"/>`);
  return m.id === 'random' ? `<text x="${BOARD / 2}" y="${BOARD / 2 + 7}">?</text>`
    : draw(m.build({ rng: 1 }));
  function draw(all: Terrain[]) {
    return roadsOn(m.id, all).map(l => `<polyline points="${l.map(q => q.map(num).join(',')).join(' ')}" class="road"/>`).join('') + all.map(t => box(t, isContainer(t) ? 'cargo' : isLoft(t) ? `loft${num(t.h) > 4 ? ' top' : ''}` : t.kind === 'high' && num(t.h) > 2 ? `high tall${num(t.h) > 4 ? ' top' : ''}` : t.art === PINES ? 'pines' : t.art === SHRUBS ? 'shrubs' : t.kind) + wallsOf(t).map(w => box(w, isLow(w) ? 'wall low' : 'wall')).join('')).join('');
  }
}
const plan = (cls: string, body: string, soil?: string) => `<svg viewBox="0 0 ${BOARD} ${BOARD}" class="plan ${cls}"${soil ? ` style="background:${soil}"` : ''} aria-hidden="true">${body}</svg>`;
/** The colour of most of the ground. */
const soilOf = (id: string) => { const g = lookOf(id).ground; return g && (g.left < 0.5 ? g.soil : g.slab); };
const option = (name: string, id: string, first: boolean, drawing: string, title: string, blurb: string) =>
  `<label><input type="radio" name="${name}" value="${id}" ${first ? 'checked' : ''}>${drawing}<span><b>${esc(title)}</b> ${esc(blurb)}</span></label>`;

/** Every map, drawn with the zones of the chosen layout, and every layout. Starts with the given two, if they still exist. */
export function mapPicker(map: string | null, layout: string | null) {
  const at = mapOf(map ?? undefined), on = layoutOf(layout ?? undefined);
  return `<fieldset class="maps" data-plain><legend>Map</legend>${MAPS.map(m =>
  option('map', m.id, m.id === at.id, plan(`${m.id}${m.id.startsWith('city') ? ' city' : ''}`, `<g class="zones">${zones(on)}</g>${pieces(m)}<g class="flags">${flags(on)}</g>`, soilOf(m.id)), m.name, m.blurb)).join('')}</fieldset>
  <fieldset class="maps layouts" data-plain><legend>Starting zones and objectives</legend>${LAYOUTS.map(l => option('layout', l.id, l.id === on.id, plan('bare', zones(l) + flags(l)), l.name, l.blurb)).join('')}</fieldset>`;
}
const picked = (root: ParentNode, name: string) => root.querySelector<HTMLInputElement>(`[name=${name}]:checked`)?.value;
export const pickedMap = (root: ParentNode) => mapOf(picked(root, 'map')).id;
export const pickedLayout = (root: ParentNode) => layoutOf(picked(root, 'layout')).id;
/** Shows the chosen layout on every map. */
export function wireMaps(root: ParentNode, signal: AbortSignal) {
  root.querySelector('.layouts')?.addEventListener('change', () => {
    const l = layoutOf(picked(root, 'layout'));
    for (const g of root.querySelectorAll('.plan .zones')) g.innerHTML = zones(l);
    for (const g of root.querySelectorAll('.plan .flags')) g.innerHTML = flags(l);
  }, { signal });
}
