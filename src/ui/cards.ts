import type { Rule, Spell, Unit, UnitDef } from '../engine/types';
import { ALIASES, giftText, ruleText, totalWounds, val } from '../engine/rules';
import { esc, num } from './dom';
import { explain } from './glossary';
import { health, unitLabel } from './label';

/** A unit's own rules, its auras last. */
const ownRules = (d: UnitDef): Rule[] => [...d.rules, ...(d.auras ?? []).map(a => ({ n: `${a.n} Aura` }))];
const ruleChips = (rules: UnitDef['rules']) => rules
  .map(r => esc(ruleText(r))).join(', ');

/** What a spell does, in one line. */
export function spellText(x: Spell): string {
  const who = num(x.targets) > 1 ? `Up to ${num(x.targets)} ${x.kind === 'bless' ? 'friends' : 'enemies'}` : x.kind === 'bless' ? 'One friend' : 'One enemy';
  const n = num(x.hits);
  const what = x.kind === 'hits' ? `${n} hit${n === 1 ? '' : 's'}${x.rules.length ? ` with ${ruleChips(x.rules)}` : ''}`
    : `gets ${ruleChips([{ n: x.gives }])} once`;
  return `${who} within ${num(x.range)}": ${what}`;
}
export const spellList = (list: Spell[]) => `<ol class="spells">${list.map(x =>
  `<li><b>${esc(x.name)}</b> <small>${num(x.cost)} token${x.cost > 1 ? 's' : ''}</small><br>${spellText(x)}</li>`).join('')}</ol>`;

export function unitCard(d: UnitDef, u?: Unit, spells?: Spell[]): string {
  const state = u ? [
    u.status === 'dead' ? 'Destroyed' : u.status === 'reserve' ? 'In reserve' : '',
    u.inside !== undefined && u.status === 'board' ? `Inside a building${u.floor ? `, floor ${num(u.floor + 1)}` : ''}` : '', u.shaken ? 'Shaken' : '', u.fatigued ? 'Fatigued' : '', u.activated && u.status === 'board' ? 'Activated' : '',
    val(d, 'Caster') && u.status !== 'dead' ? `${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'}` : '',
    ...u.boons.map(b => `${esc(b.n)} from a spell`),
    ...new Set(u.auras.map(a => `${esc(giftText(a))} from an aura`)),
  ].filter(Boolean) : [];
  return `<article class="card ${u ? `p${num(u.owner)}` : ''}">
    <header><h3>${u ? unitLabel(u) : esc(d.name)}${d.models > 1 ? ` <small>x${num(d.models)}</small>` : ''}</h3><span class="pts">${num(d.points)} pts</span></header>
    <dl class="stats">
      <div><dt>Quality</dt><dd>${num(d.quality)}+</dd></div>
      <div><dt>Defense</dt><dd>${num(d.defense)}+</dd></div>
      <div><dt>${u ? 'Wounds left' : 'Tough'}</dt><dd>${u ? `${health(u)}/${num(totalWounds(d))}` : num(d.tough)}</dd></div>
    </dl>
    ${state.length ? `<p class="state">${state.join(' · ')}</p>` : ''}
    ${ownRules(d).length ? `<p class="rules">${ruleChips(ownRules(d))}</p>` : ''}
    <table><thead><tr><th>Weapon</th><th>Range</th><th>Attacks</th><th>Rules</th></tr></thead><tbody>
    ${d.weapons.map((w, i) => `<tr class="${u?.spent.includes(i) ? 'spent' : ''}"><td>${w.count ? `${num(w.count)}x ` : ''}${esc(w.name)}</td>
      <td>${w.range ? `${num(w.range)}"` : 'Melee'}</td><td>${num(w.attacks)}</td><td>${ruleChips(w.rules) || '–'}</td></tr>`).join('')}
    </tbody></table>${spells && val(d, 'Caster') ? `<details class="help"><summary>Spells</summary>${spellList(spells)}</details>` : ''}</article>`;
}

/** What each special rule of a unit, its weapons and the spells and auras on it does. A rule that comes with several numbers is told once, with an X. */
export const rulesOf = (d: UnitDef, more: Rule[] = []) => explained([...ownRules(d), ...d.weapons.flatMap(w => w.rules), ...more]);
function explained(list: Rule[]): { title: string; text: string }[] {
  const all = new Map<string, Set<string>>();
  for (const r of list) all.set(r.n, (all.get(r.n) ?? new Set()).add(ruleText(r)));
  return [...all].flatMap(([n, shown]) => {
    const e = explain(ALIASES[n] ?? n, shown.size === 1 ? [...shown][0] : n);
    return e ? [{ title: shown.size === 1 ? [...shown][0] : e.title, text: e.text }] : [];
  });
}

const powers = (rules: { title: string; text: string }[]) => (rules.length ? `<dl class="powers">${rules.map(r => `<div><dt data-plain>${esc(r.title)}</dt> <dd>${esc(r.text)}</dd></div>`).join('')}</dl>` : '');

/** The card shown while the pointer is on the button of a spell. */
export const spellCard = (x: Spell) => `<article class="card"><header><h3 data-plain>${esc(x.name)}</h3><span class="pts">${num(x.cost)} token${x.cost > 1 ? 's' : ''}</span></header>
    <p>${spellText(x)}</p></article>${powers(explained(x.kind === 'hits' ? x.rules : [{ n: x.gives }]))}`;

/** The card shown while the pointer is on a unit. It explains each rule right away. Other words have info boxes. */
export function peekCard(u: Unit, spells: Spell[], note: string): string {
  return `${unitCard(u.def, u)}${note ? `<p class="far">${note}</p>` : ''}
    ${powers(rulesOf(u.def, [...u.boons, ...u.auras]))}
    ${val(u.def, 'Caster') ? spellList(spells) : ''}`;
}
