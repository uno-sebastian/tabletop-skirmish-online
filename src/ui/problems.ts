import { forget, reports, type Report } from './crash';
import { esc, num } from './dom';

/** What the player sees of errors: a note when one happens, and the page with all reports. */

const ISSUES = 'https://github.com/uno-sebastian/tabletop-skirmish-online/issues/new';

const when = (at: string) => { const d = new Date(at); return Number.isNaN(+d) ? '' : d.toLocaleString(); };

/** Tells the player that something broke, on top of whatever is on screen. */
export function showProblem(r: Report) {
  document.querySelector('.crash')?.remove();
  const el = document.createElement('div');
  el.className = 'crash';
  el.setAttribute('role', 'alert');
  el.dataset.plain = '';
  el.innerHTML = `<b>Something went wrong</b><p>You may be able to play on. If the game is stuck, reload the page: games on this device can be resumed from the menu.</p>
    <p><small>${esc(r.error.slice(0, 160))}</small></p>
    <div class="acts"><button class="main" data-crash="copy">Copy report</button><button data-crash="close">Close</button></div>`;
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-crash]');
    if (b?.dataset.crash === 'close') el.remove();
    else if (b) copy(r, b);
  });
  document.body.append(el);
  // Dialogs lie on top of everything else, except for what comes after them.
  el.popover = 'manual';
  el.showPopover?.();
}

function copy(r: Report, b: HTMLElement) {
  navigator.clipboard.writeText(JSON.stringify(r, null, 1)).then(() => { b.textContent = 'Copied'; }, () => save(r));
}
function save(r: Report) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' }));
  a.download = `problem-${r.at.replace(/[^0-9]+/g, '-').slice(0, 19)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function problemsHtml(): string {
  const list = reports();
  return `<p>These stay in this browser. To get one fixed, copy it and paste it into a <a href="${ISSUES}" target="_blank" rel="noopener">new issue on GitHub</a>, which everyone can read.
      A report holds the error, what happened just before, and the game itself with its player and team names.</p>
    ${list.length ? '<div class="acts"><button data-act="forget">Delete all reports</button></div>' : '<p>There are none.</p>'}
    ${list.map((r, i) => `<details class="team problem" data-plain ${i ? '' : 'open'}><summary><b>${esc(r.error.slice(0, 120))}</b><span>${esc(when(r.last))}${num(r.times) > 1 ? `, ${num(r.times)} times` : ''}</span></summary>
      <div class="acts"><button class="main" data-act="copy" data-id="${i}">Copy report</button><button data-act="save" data-id="${i}">Save as a file</button></div>
      <p>Version ${esc(r.build)}. ${esc(r.browser)}</p><pre>${esc(r.stack || r.error)}</pre><h3>Just before</h3><pre>${esc((Array.isArray(r.trail) ? r.trail : []).slice(-20).join('\n'))}</pre></details>`).join('')}`;
}
/** Handles the buttons of that page. Returns true if it has to be drawn again. */
export function onProblems(act: string, id: string, b: HTMLElement): boolean {
  if (act === 'forget') { forget(); return true; }
  const r = reports()[+id];
  if (r && act === 'copy') copy(r, b);
  if (r && act === 'save') save(r);
  return false;
}
