import { speaker } from '.';
import { GROUPS, topOf } from './levels';

const show = (v: number) => `${Math.round(v * 100)}%`;

/** A slider for each kind of sound, folded away until it is wanted. How loud everything is has a slider of its own in the settings. */
export const levelsHtml = () => `<details class="levels" data-plain><summary>Sound levels</summary><p>Let go of a slider to hear it.</p>
    <div class="sliders">${GROUPS.filter(g => g.id !== 'all').map(g => { const v = speaker.level(g.id); return `<label><span>${g.name}</span><input type="range" min="0" max="${topOf(g) * 100}" step="5" value="${Math.round(v * 100)}" data-group="${g.id}"><output>${show(v)}</output></label>`; }).join('')}</div>
    <button type="button" data-levels="reset">Reset all to 100%</button></details>`;

/** Listens to those sliders. */
export function wireLevels(el: HTMLElement) {
  const group = (e: Event) => GROUPS.find(g => g.id === (e.target as HTMLElement).dataset.group);
  el.addEventListener('input', e => {
    const g = group(e), at = e.target as HTMLInputElement;
    if (!g) return;
    speaker.setLevel(g.id, +at.value / 100);
    at.nextElementSibling!.textContent = `${at.value}%`;
  });
  el.addEventListener('change', e => { const g = group(e); if (g?.music) speaker.tryMusic(g.music); else if (g?.sample) speaker.play(g.sample); });
  el.querySelector('[data-levels=reset]')!.addEventListener('click', () => {
    const all = speaker.level('all');
    speaker.resetLevels();
    speaker.setLevel('all', all);
    for (const at of el.querySelectorAll<HTMLInputElement>('[data-group]')) { at.value = '100'; at.nextElementSibling!.textContent = '100%'; }
  });
}
