import { speaker } from '.';
import { GROUPS, TOP } from './levels';

/** The little window with a slider for each kind of sound. It stays open while the game goes on. */
export function openMixer(el: HTMLElement) {
  const show = (v: number) => `${Math.round(v * 100)}%`;
  el.innerHTML = `<header><h2>Sound levels</h2><button class="quiet" data-act="mixer" aria-label="Close sound levels">×</button></header>
    ${speaker.muted ? '<p class="warn">Sound is muted. <button data-act="sound">Turn it on</button></p>' : '<p>Let go of a slider to hear it.</p>'}
    <div class="sliders">${GROUPS.map(g => { const v = speaker.level(g.id); return `<label class="${g.id === 'all' ? 'master' : ''}"><span>${g.name}</span><input type="range" min="0" max="${TOP * 100}" step="5" value="${Math.round(v * 100)}" data-group="${g.id}"><output>${show(v)}</output></label>`; }).join('')}</div>
    <button data-act="mixer-reset">Reset all to 100%</button>`;
  el.hidden = false;
}
/** Listens to the sliders of a mixer window for as long as the game is on screen. */
export function wireMixer(el: HTMLElement, signal: AbortSignal) {
  const group = (e: Event) => GROUPS.find(g => g.id === (e.target as HTMLElement).dataset.group);
  el.addEventListener('input', e => {
    const g = group(e), at = e.target as HTMLInputElement;
    if (!g) return;
    speaker.setLevel(g.id, +at.value / 100);
    at.nextElementSibling!.textContent = `${at.value}%`;
  }, { signal });
  el.addEventListener('change', e => { const g = group(e); if (g?.sample) speaker.play(g.sample); }, { signal });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); el.hidden = true; } }, { signal });
}
