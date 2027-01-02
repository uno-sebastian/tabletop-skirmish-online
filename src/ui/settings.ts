import { DICE_MM } from '../net/live';
import { COLORS, SIDES, chosen, colorPicker, wireColors } from './colors';
import { playerName, setPlayerName } from '../data/storage';
import { esc } from './dom';
import { inForce, setMeasures } from './measures';
import { diceSize, lessMotion, setCalm, setDiceSize } from './prefs';
import { speaker } from './sound';
import { TOP } from './sound/levels';
import { levelsHtml, wireLevels } from './sound/window';
import { calm, setSimple, simple } from './table/device';
import { face } from './table/dice';
import { openDialog } from './top';

/** What this player likes, in one window over the menu or the game. Every choice counts at once and stays on this device. */

const SIZES = [[DICE_MM.least, 'Mini'], [DICE_MM.normal, 'Normal'], [DICE_MM.most, 'Jumbo']] as const;
const sizeName = (mm: number) => { const s = SIZES.find(([v]) => v === mm); return `${s ? `${s[1]}, ` : ''}${mm} mm`; };

/** In a game the name and the colour are settled, so they are left out. `resized` is called when the size of the dice has changed, and `changed` after anything has. */
export function openSettings(home: Element, o: { game: boolean; /** The host decides on the measurements. */ guest?: boolean; resized?: () => void; changed?: () => void }) {
  if (home.querySelector('.settings-box')) return;
  const d = document.createElement('dialog'), ac = new AbortController(), check = (id: string, on: boolean, name: string, what: string, fixed = false) => `<label class="check"><input type="checkbox" data-set="${id}" ${on ? 'checked' : ''} ${fixed ? 'disabled' : ''}><span><b>${name}</b><br>${what}</span></label>`;
  const still = calm() && !lessMotion(), mm = diceSize(), volume = Math.round(speaker.level('all') * 100), side = o.game ? SIDES[0] : COLORS[chosen()[0]];
  d.className = 'settings-box';
  d.setAttribute('aria-label', 'Settings');
  d.innerHTML = `<header><h2>Settings</h2><form method="dialog"><button class="quiet" aria-label="Close settings">×</button></form></header>
    ${o.game ? '' : `<label>Your name<input data-set="name" maxlength="20" value="${esc(playerName())}" autocomplete="nickname"></label>${colorPicker(0, 'Your color')}`}
    <fieldset class="either" data-plain><legend>Measurements</legend>${([['in', 'Inches'], ['cm', 'Centimeters']] as const).map(([v, name]) => `<label><input type="radio" name="measures" data-set="measures" value="${v}" ${inForce() === v ? 'checked' : ''} ${o.guest ? 'disabled' : ''}><span>${name}</span></label>`).join('')}${o.guest ? '<p>The host chose this for the match.</p>' : ''}</fieldset>
    <section class="dice-size" data-plain><h3>Dice size <output>${sizeName(mm)}</output></h3><input type="range" aria-label="Dice size" data-set="dice" min="${DICE_MM.least}" max="${DICE_MM.most}" step="1" value="${mm}" aria-valuetext="${sizeName(mm)}">
      <div class="acts">${SIZES.map(([v, name]) => `<button type="button" data-mm="${v}" aria-pressed="${v === mm}">${name}</button>`).join('')}</div>
      <div class="sample" style="--c:${side.fill};--on:${side.ink};--mm:${mm}mm" aria-hidden="true">${face(6)}</div>
      <p>Big dice shrink a little when there are too many for the tray.</p></section>
    ${check('sound', !speaker.muted, 'Sound', 'Dice, weapons, music and everything else. Voice chat stays on.')}
    <label>Volume<input type="range" data-set="volume" min="0" max="${TOP * 100}" step="5" value="${volume}" aria-valuetext="${volume}%"></label>
    ${levelsHtml()}
    ${check('calm', calm(), 'Less motion', still ? 'Your device asks for this everywhere.' : 'Units and dice go straight to where they end up.', still)}
    ${check('simple', simple(), 'Simpler graphics', `For slow devices. ${o.game ? 'Starts the next time you open a game.' : 'No shadows, and a coarser picture.'}`)}`;
  // Before the listeners below, so that they find the new colour.
  if (!o.game) wireColors(d, ac.signal, null);
  const size = (v: number, done: boolean) => {
    d.querySelector('.dice-size output')!.textContent = sizeName(v);
    const slider = d.querySelector<HTMLInputElement>('[data-set=dice]')!;
    slider.value = String(v);
    slider.setAttribute('aria-valuetext', sizeName(v));
    (d.querySelector('.sample') as HTMLElement).style.setProperty('--mm', `${v}mm`);
    d.querySelectorAll<HTMLElement>('[data-mm]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.mm! === v)));
    if (!done || v === diceSize()) return;
    setDiceSize(v);
    o.resized?.();
  };
  d.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.set === 'dice') size(+el.value, false);
    if (el.dataset.set === 'volume') { speaker.setLevel('all', +el.value / 100); el.setAttribute('aria-valuetext', `${el.value}%`); }
  });
  wireLevels(d);
  d.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    switch (el.dataset.set) {
      case 'name': setPlayerName(el.value.trim()); break;
      case 'measures': setMeasures(el.value === 'cm' ? 'cm' : 'in'); break;
      case 'dice': size(+el.value, true); break;
      case 'sound': if (speaker.muted === el.checked) speaker.toggle(); break;
      case 'volume': speaker.play('thonk.wood'); break;
      case 'calm': setCalm(el.checked); break;
      case 'simple': setSimple(el.checked); break;
    }
    if (/^color-/.test(el.name)) { const c = COLORS[chosen()[0]], s = (d.querySelector('.sample') as HTMLElement).style; s.setProperty('--c', c.fill); s.setProperty('--on', c.ink); }
    o.changed?.();
  });
  d.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-mm]');
    if (b) size(+b.dataset.mm!, true);
    // Beside the window.
    if (e.target === d) d.close();
  });
  home.append(d);
  openDialog(d, () => { ac.abort(); d.remove(); });
}
