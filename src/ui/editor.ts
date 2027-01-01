import type { Spell, Team, UnitDef } from '../engine/types';
import { AURAS, RULES, rulesText, val } from '../engine/rules';
import { COMMON_SPELLS } from '../engine/spells';
import { LIMITS, cleanTeam, newId, spellGifts, teamPoints, teamWarnings } from '../data/storage';
import { parseRules, priceIn, suggestPoints } from '../data/points';
import { MINIS, PAINTS } from '../data/minis';
import { esc, num } from './dom';

interface Events { save(t: Team): boolean; cancel(): void }

const blankUnit = (): UnitDef => {
  const d: UnitDef = {
    id: newId(), name: 'New unit', models: 1, quality: 4, defense: 4, tough: 1, points: 0, rules: [],
    weapons: [{ name: 'Rifle', range: 24, attacks: 1, rules: [] }, { name: 'Knife', range: 0, attacks: 1, rules: [] }],
  };
  d.points = suggestPoints(d);
  return d;
};

const ruleHelp = (on: 'unit' | 'weapon') => Object.entries(RULES).filter(([, r]) => r.on === on)
  .map(([n, r]) => `<dt>${n}${r.x ? '(X)' : ''}</dt><dd>${esc(r.text)}</dd>`).join('');

/** Edits `team` in place; nothing is stored until Save. Inputs are addressed by data-f="unit.weapon.field". */
export function openEditor(el: HTMLElement, team: Team, signal: AbortSignal, ev: Events) {
  const inp = (f: string, label: string, v: string | number, attrs = '') =>
    `<label>${label}<input data-f="${f}" value="${esc(v)}" ${attrs}></label>`;
  const nums = (f: string, label: string, v: number, lo: number, hi: number) =>
    inp(f, label, num(v), `type="number" inputmode="numeric" min="${lo}" max="${hi}" required`);

  const price = (d: UnitDef) => priceIn(team, d);
  /** After something that can change what several units cost. */
  const reprice = () => team.units.forEach((d, i) => { el.querySelector(`[data-sug="${i}"]`)!.textContent = String(price(d)); });
  const called = (i: number) => `${i + 1}. ${team.units[i].name}`;
  const choice = (f: string, label: string, v: string, options: [string, string][]) =>
    `<label>${label}<select data-f="${f}">${options.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

  const spellHtml = (x: Spell, i: number) => `<div class="row weapon">${inp(`spell.${i}.name`, 'Spell', x.name, 'maxlength="32"')}
      ${nums(`spell.${i}.cost`, 'Tokens', x.cost, 1, LIMITS.cost)}
      ${choice(`spell.${i}.kind`, 'Type', x.kind, [['hits', 'Hits enemies'], ['bless', 'Helps friends'], ['curse', 'Hinders enemies']])}
      ${nums(`spell.${i}.range`, 'Range in inches', x.range, 1, LIMITS.range)}${nums(`spell.${i}.targets`, 'Targets', x.targets, 1, 3)}
      ${x.kind === 'hits' ? nums(`spell.${i}.hits`, 'Hits', x.hits, 1, LIMITS.spellHits) + inp(`spell.${i}.rules`, 'Rules', rulesText(x.rules), 'placeholder="AP(1)"')
      : choice(`spell.${i}.gives`, 'Gives', x.gives, spellGifts(x.kind).map(n => [n, `${n}: ${RULES[n].text}`]))}
      <button data-ed="dels" data-i="${i}" aria-label="Remove ${esc(x.name)}">Remove</button></div>
      <p class="error" data-err="spell.${i}.rules"></p>`;
  const spellsHtml = () => {
    if (!team.units.some(d => val(d, 'Caster')) && !team.spells?.length) return '';
    const list = team.spells ?? [];
    return `<fieldset class="unit"><legend>Spells</legend>${list.length ? list.map(spellHtml).join('')
      : '<p>Your Casters will use the common spells. You can also write your own.</p>'}
      <div class="acts">${list.length ? '' : '<button data-ed="copys">Start from the common spells</button>'}
      ${list.length < LIMITS.spells ? '<button data-ed="adds">Add spell</button>' : ''}</div></fieldset>`;
  };

  const auraHtml = (d: UnitDef, i: number) => (d.auras ?? []).map((a, k) => `<div class="row weapon">
      ${choice(`${i}.aura.${k}.n`, 'Aura', a.n, Object.keys(AURAS).filter(n => n === a.n || !d.auras!.some(b => b.n === n)).sort().map(n => [n, `${n}: ${RULES[AURAS[n].n].text}`]))}
      ${[0, 1].map(j => `<label>${j ? 'And for' : 'Also for'}<select data-f="${i}.aura.${k}.${j}"><option value="">Nobody</option>${team.units.map((x, m) => (x === d ? '' : `<option value="${esc(x.id)}" data-called="${m}" ${a.to[j] === x.id ? 'selected' : ''}>${esc(called(m))}</option>`)).join('')}</select></label>`).join('')}
      <button data-ed="delr" data-i="${i}" data-j="${k}" aria-label="Remove the ${esc(a.n)} Aura">Remove</button></div>`).join('');

  const unitHtml = (d: UnitDef, i: number) => `<fieldset class="unit"><legend>${esc(d.name)}</legend>
    <div class="row">${inp(`${i}.name`, 'Name', d.name, 'maxlength="32" class="wide"')}
      ${nums(`${i}.models`, 'Models', d.models, 1, LIMITS.models)}${nums(`${i}.quality`, 'Quality', d.quality, 2, 6)}
      ${nums(`${i}.defense`, 'Defense', d.defense, 2, 6)}${nums(`${i}.tough`, 'Tough', d.tough, 1, LIMITS.tough)}
      ${nums(`${i}.points`, 'Points', d.points, 0, 2000)}
      ${choice(`${i}.mini`, 'Miniature', d.mini ?? '', [['', 'Any'], ...Object.entries(MINIS).map(([k, m]): [string, string] => [k, m.name])])}
      ${choice(`${i}.paint`, 'Paint', d.paint ?? '', [['', 'Team colour'], ...Object.entries(PAINTS).map(([k, p]): [string, string] => [k, p.name])])}</div>
    <div class="row">${inp(`${i}.rules`, 'Special rules, separated by commas', rulesText(d.rules), 'class="wide" placeholder="Hero, Fear(1)"')}
      <button data-ed="suggest" data-i="${i}">Suggest points: <span data-sug="${i}">${price(d)}</span></button></div>
    <p class="error" data-err="${i}.rules"></p>
    ${auraHtml(d, i)}
    ${d.weapons.map((w, j) => `<div class="row weapon">${inp(`${i}.${j}.name`, 'Weapon', w.name, 'maxlength="32"')}
      ${nums(`${i}.${j}.range`, 'Range in inches, 0 for melee', w.range, 0, LIMITS.range)}${nums(`${i}.${j}.attacks`, 'Attacks', w.attacks, 1, LIMITS.attacks)}
      ${d.models > 1 ? nums(`${i}.${j}.count`, 'Carried by', w.count ?? d.models, 1, d.models) : ''}
      ${inp(`${i}.${j}.rules`, 'Rules', rulesText(w.rules), 'placeholder="AP(1), Rending"')}
      <button data-ed="delw" data-i="${i}" data-j="${j}" aria-label="Remove ${esc(w.name)}">Remove</button></div>
      <p class="error" data-err="${i}.${j}.rules"></p>`).join('')}
    <div class="acts">${d.weapons.length < LIMITS.weapons ? `<button data-ed="addw" data-i="${i}">Add weapon</button>` : ''}
      ${(d.auras?.length ?? 0) < LIMITS.auras ? `<button data-ed="addr" data-i="${i}">Add aura</button>` : ''}
      <button data-ed="dup" data-i="${i}">Duplicate unit</button><button data-ed="delu" data-i="${i}">Remove unit</button></div></fieldset>`;

  const sumHtml = () => `<b>${team.units.length} unit${team.units.length === 1 ? '' : 's'}, ${teamPoints(team)} pts</b>${teamWarnings(team).map(w => `<p class="warn">${esc(w)}</p>`).join('')}`;
  const draw = () => {
    el.innerHTML = `<div class="row">${inp('name', 'Team name', team.name, 'maxlength="32" class="wide"')}
        ${inp('blurb', 'Description', team.blurb, 'maxlength="160" class="wide"')}
        ${choice('armyRule', 'Army-wide rule, which every unit gets', team.armyRule?.n ?? '', [['', 'None'], ...Object.entries(RULES)
          .filter(([, r]) => r.on === 'unit' && !r.x).map(([n, r]): [string, string] => [n, `${n}: ${r.text}`])])}</div>
      <p>Stats and points can be copied straight from <a href="https://army-forge.onepagerules.com/" target="_blank" rel="noopener">Army Forge</a>.
        The suggested points are this site's own estimate, not OPR's.</p>
      <details class="help"><summary>Which special rules are supported?</summary>
        <div class="cols"><section><h3>Units</h3><dl>${ruleHelp('unit')}</dl></section><section><h3>Weapons</h3><dl>${ruleHelp('weapon')}</dl></section></div></details>
      ${team.units.map(unitHtml).join('')}
      ${team.units.length < LIMITS.units ? '<button data-ed="addu">Add unit</button>' : ''}
      ${spellsHtml()}
      <div class="savebar"><div class="sum">${sumHtml()}</div><p class="error" data-err="save" role="alert"></p>
        <div class="acts"><button class="main" data-ed="save">Save team</button><button data-ed="cancel">Discard changes</button></div></div>`;
  };

  el.addEventListener('input', e => {
    const t = e.target as HTMLInputElement, f = t.dataset.f;
    if (!f) return;
    const k = f.split('.');
    const key = k[k.length - 1];
    if (key === 'armyRule') {
      if (t.value) team.armyRule = { n: t.value }; else delete team.armyRule;
      return reprice();
    }
    if (k.length === 1) { (team as any)[key] = t.value; return; }
    if (k[0] === 'spell') {
      const x: any = team.spells![+k[1]];
      if (key === 'rules') {
        const r = parseRules(t.value, RULES, 'weapon');
        x.rules = r.rules;
        el.querySelector(`[data-err="${f}"]`)!.textContent = r.unknown.length
          ? `Not supported here, so it will be ignored: ${r.unknown.join(', ')}` : '';
      } else if (key === 'name' || key === 'gives') x[key] = t.value;
      else if (key === 'kind') {
        Object.assign(x, { kind: t.value, gives: spellGifts(t.value as Spell['kind'])[0] ?? '', hits: x.hits || 1 });
        draw();
      } else if (t.value !== '' && t.checkValidity()) x[key] = Math.round(+t.value);
      return;
    }
    const d = team.units[+k[0]];
    if (k[1] === 'aura') {
      const a = d.auras![+k[2]];
      if (key === 'n') { a.n = t.value; return draw(); }
      a.to = [...new Set([0, 1].map(j => el.querySelector<HTMLSelectElement>(`[data-f="${k[0]}.aura.${k[2]}.${j}"]`)!.value).filter(Boolean))];
      return reprice();
    }
    const obj: any = k.length === 3 ? d.weapons[+k[1]] : d;
    if (key === 'rules') {
      const r = parseRules(t.value, RULES, k.length === 3 ? 'weapon' : 'unit');
      obj.rules = r.rules;
      el.querySelector(`[data-err="${f}"]`)!.textContent = r.unknown.length
        ? `Not supported here, so it will be ignored: ${r.unknown.join(', ')}${r.unknown.some(x => /\baura$/i.test(x)) ? '. Auras have their own button below.' : ''}` : '';
    } else if (key === 'mini' || key === 'paint') {
      if (t.value) obj[key] = t.value; else delete obj[key];
    } else if (key === 'name') {
      obj.name = t.value;
      if (k.length === 2) {
        t.closest('fieldset')!.querySelector('legend')!.textContent = t.value;
        for (const o of el.querySelectorAll(`[data-called="${k[0]}"]`)) o.textContent = called(+k[0]);
      }
    } else if (t.value !== '' && t.checkValidity()) obj[key] = Math.round(+t.value);
    el.querySelector(`[data-sug="${k[0]}"]`)!.textContent = String(price(d));
    el.querySelector('.sum')!.innerHTML = sumHtml();
  }, { signal });

  // Adding or removing Caster shows or hides the spells.
  el.addEventListener('change', e => {
    const f = (e.target as HTMLElement).dataset.f;
    if (!f || !/^\d+\.rules$/.test(f) || !!el.querySelector('[data-ed="adds"], [data-ed="dels"]') === team.units.some(d => val(d, 'Caster'))) return;
    // Wait for the click that ended the edit, or its button would vanish from under it.
    setTimeout(() => { if (!signal.aborted) draw(); }, 200);
  }, { signal });

  // "Carried by" only exists for groups, so changing the model count redraws the unit.
  el.addEventListener('change', e => {
    const f = (e.target as HTMLElement).dataset.f;
    if (!f?.endsWith('.models')) return;
    const d = team.units[+f.split('.')[0]];
    for (const w of d.weapons) if (w.count && w.count >= d.models) delete w.count;
    draw();
    el.querySelector<HTMLElement>(`[data-f="${f}"]`)?.focus();
  }, { signal });

  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-ed]');
    if (!b) return;
    const i = +(b.dataset.i ?? 0), j = +(b.dataset.j ?? 0), d = team.units[i];
    switch (b.dataset.ed) {
      case 'addu': team.units.push(blankUnit()); break;
      case 'delu': team.units.splice(i, 1); break;
      case 'dup': team.units.splice(i + 1, 0, { ...structuredClone(d), id: newId() }); break;
      case 'addw': d.weapons.push({ name: 'Weapon', range: 0, attacks: 1, rules: [] }); break;
      case 'copys': team.spells = structuredClone(COMMON_SPELLS); break;
      case 'adds': (team.spells ??= []).push({ name: 'New spell', cost: 1, kind: 'hits', range: 18, targets: 1, hits: 2, rules: [], gives: '' }); break;
      case 'dels': team.spells!.splice(i, 1); if (!team.spells!.length) delete team.spells; break;
      case 'delw': d.weapons.splice(j, 1); break;
      case 'addr': (d.auras ??= []).push({ n: Object.keys(AURAS).find(n => !d.auras!.some(a => a.n === n))!, to: [] }); break;
      case 'delr': d.auras!.splice(j, 1); if (!d.auras!.length) delete d.auras; break;
      case 'suggest': d.points = price(d); break;
      case 'cancel': return ev.cancel();
      case 'save': {
        const bad = el.querySelector<HTMLInputElement>('input:invalid');
        if (bad) { bad.reportValidity(); return; }
        if (!team.units.length) { el.querySelector('[data-err="save"]')!.textContent = 'Add at least one unit first.'; return; }
        if (!ev.save(cleanTeam(team)!))
          el.querySelector('[data-err="save"]')!.textContent = 'Your browser would not save the team. Check that site storage is allowed.';
        return;
      }
    }
    draw();
  }, { signal });
  draw();
}
