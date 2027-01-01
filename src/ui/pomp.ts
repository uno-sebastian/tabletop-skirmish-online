import { ROUNDS, other, type GameState, type Player } from '../engine/types';
import { MARKERS, score } from '../engine/game';
import { esc, num } from './dom';
import { mapOf } from '../engine/maps';
import { zoneText } from '../engine/layouts';
import type { Clash, Fall } from './rolls';
import { unitLabel } from './label';
import type { View } from './feats';

/** The showy parts: the welcome before a match and the banner when a fight starts. */

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

const QUIPS = [
  'Oh ho ho. Here we go, buddy. Get ready to lose.',
  'Well, well. Somebody brought their lucky dice.',
  'Pull up a chair. This won\'t take long.',
  'Hope you packed a broom for all those miniatures.',
  'May your dice be hot and your excuses be short.',
];

const HAT = `<svg class="hat" viewBox="0 0 120 70" aria-hidden="true"><path class="crown" d="M34 48C36 22 40 8 50 9c5 .5 6 5 10 5s5-4.500 10-5c10-1 14 13 16 39z"/>
  <path class="band" d="M33.500 48c.4-4 .8-7 1.300-10 16 5 34 5 50 0 .6 3 1 6 1.400 10z"/><path class="brim" d="M4 44c10 5 20 7 30 6 18 4 34 4 52 0 10 1 20-1 30-6-6 14-28 20-56 20S10 58 4 44z"/></svg>`;

/** What there is to do about objectives before anyone deploys. */
function claim(s: GameState): string {
  const there = s.objectives.length, left = num(s.objectivesTotal) - there;
  if (!s.objectivesTotal) return `Roll for ${MARKERS.least} to ${MARKERS.most} objectives or pick a number, then take turns placing them.`;
  const known = there ? `${there === 1 ? 'One objective is' : `${there} objectives are`} in place already. ` : '';
  return known + (left > 0 ? `Take turns placing ${left}${there ? ' more' : ' objectives'}. ${esc(s.names[s.turn])} goes first.` : '');
}

export function introHtml(s: GameState): string {
  const side = (p: Player) => `<div class="corner p${p}"><b>${esc(s.names[p])}</b><span>${esc(s.teams[p])}</span></div>`;
  return `<div class="faceoff">${side(0)}<i>v</i>${side(1)}</div>
    <div class="welcome">${HAT}<h2>Let the match begin</h2><p class="quip">${esc(pick(QUIPS))}</p>
      <ol><li><b>Claim the ground</b> Map: ${esc(mapOf(s.map).name)}. ${claim(s)}</li>
        <li><b>Deploy</b> Line your team up ${zoneText(s)}.</li>
        <li><b>Fight</b> ${ROUNDS} rounds. Whoever holds the most objectives at the end wins.</li></ol>
      <button class="main" data-act="begin" autofocus>Bring it on</button></div>`;
}

const CRY = { ranged: ['Open fire', 'Weapons free', 'Light them up'], melee: ['Into the fray', 'Steel on steel', 'No quarter'] };

export function clashHtml(c: Clash): string {
  const side = (u: Clash['a'], text: string) => `<div class="fighter p${u.owner ? 1 : 0}"><small>${text}</small>${unitLabel(u)}</div>`;
  return `<div class="bout ${c.kind}">${side(c.a, c.kind === 'melee' ? 'Charging' : 'Shooting')}<h2>${pick(CRY[c.kind])}</h2>${side(c.b, c.kind === 'melee' ? 'Standing ground' : 'Under fire')}</div>`;
}

const unitsLeft = (s: GameState, p: Player) => { const of = s.units.filter(u => u.owner === p); return `${of.filter(u => u.status !== 'dead').length} of ${of.length}`; };
const HURRY = ['Get a move on!', 'Time to do something about it.', 'Are you going to stand for that?'];
const AHEAD = ['Don\'t get comfortable.', 'Now keep it that way.', 'They will want those back.'];
const LEVEL = ['Somebody make a move.', 'Too close to call. Fix that.'];
/** Who is winning, and what they or the others should do about it. `me` is whose screen this is, or null if it is shared. */
export function standing(s: GameState, me: Player | null): { fact: string; nag: string } {
  const [a, b] = score(s), name = (p: Player) => s.names[p];
  if (a === b) return { fact: a ? `All square at ${a} each.` : 'Nobody holds an objective yet.', nag: pick(a ? LEVEL : HURRY.slice(0, 1)) };
  const lead: Player = a > b ? 0 : 1;
  if (me === lead) return { fact: 'You are winning.', nag: pick(AHEAD) };
  return { fact: `${name(lead)} is winning.`, nag: me === null ? `${name(other(lead))}, get a move on!` : pick(HURRY) };
}
/** Between two rounds, in the style of the welcome. `s` is the game as the new round begins. */
export function roundHtml(s: GameState, me: Player | null): string {
  const [a, b] = score(s), { fact, nag } = standing(s, me), n = num(s.round);
  const side = (p: Player) => `<div class="corner p${p}"><b>${esc(s.names[p])}</b><span>${esc(s.teams[p])}</span><small>${unitsLeft(s, p)} units left</small></div>`;
  return `<div class="recess"><div class="faceoff">${side(0)}<i>${num(a)} : ${num(b)}</i>${side(1)}</div>
    <div class="welcome">${HAT}<h2>Round ${n - 1} is over</h2><p class="fact">${esc(fact)}</p><p class="quip">${esc(nag)}</p>
      <p>${n === ROUNDS ? 'The last round begins. It decides the match.' : `Round ${n} of ${ROUNDS} begins.`}</p><small class="onward">Click to continue</small></div></div>`;
}
/** Long enough to read at leisure. Whoever is done sooner clicks. */
export const roundTime = 7000;

/** The call-out for a spell or for special rules, above the choices. `done` when all is told and it only waits to be read. */
export function featHtml(views: View[], done: boolean): string {
  const [v] = views, more = done ? '<button class="quiet onward">Continue</button>' : '';
  if (v.feat.kind === 'rule') return `<div class="tale rules p${v.feat.p}" data-plain><small>${views.length > 1 ? 'Special rules' : v.sort}</small>
    <ul>${views.map(k => `<li class="${k.tone}"><b>${esc(k.feat.name)}</b> ${unitLabel(k.feat.by)} <span>${esc(k.verdict)}</span></li>`).join('')}</ul>${more}</div>`;
  const self = v.feat.on.length === 1 && v.feat.on[0].id === v.feat.by.id;
  return `<div class="tale ${v.feat.kind} p${v.feat.p}" data-plain><small>${v.sort}</small><h2>${esc(v.feat.name)}</h2>
    <p class="who">${unitLabel(v.feat.by)} ${v.feat.kind === 'heal' ? 'heals' : 'casts it on'} ${self ? 'itself' : v.feat.on.map(unitLabel).join(' ')}</p>
    ${v.about ? `<p class="about">${esc(v.about)}</p>` : ''}${v.notes.map(n => `<p class="about">${esc(n)}</p>`).join('')}
    <p class="verdict ${v.tone}">${esc(v.verdict)}</p>${v.facts.length ? `<ul>${v.facts.map(k => `<li>${unitLabel(k.unit)} <span>${esc(k.text)}</span></li>`).join('')}</ul>` : ''}${more}</div>`;
}

const SHIELD = `<svg class="shield" viewBox="0 0 100 110" aria-hidden="true"><g class="left"><path d="M50 4C36 14 22 17 8 17c0 40 10 70 38 88l-6-26 12-18-14-20z"/></g>
  <g class="right"><path d="M50 4c14 10 28 13 42 13 0 40-10 70-46 88l-6-26 12-18-14-20z"/></g></svg>`;
const CANDLE = `<svg class="candle" viewBox="0 0 60 120" aria-hidden="true"><path class="smoke" d="M30 42c-9-9 9-15 0-24s7-11 1-18"/><path class="flame" d="M30 14c9 12 10 18 10 22a10 10 0 0 1-20 0c0-4 2-10 10-22z"/>
  <path class="wick" d="M30 52v-8"/><path class="wax" d="M18 54c4-5 20-5 24 0v56H18z"/><path class="dish" d="M6 108h48l-6 9H12z"/></svg>`;

const WON = {
  dead: { cry: ['Wiped out', 'Down they go', 'Crushed'], words: ['Somebody fetch the broom.', 'Back in the box they go.', 'That will leave a gap in the line.'] },
  fled: { cry: ['They run', 'Broken'], words: ['Look at them go.', 'Courage is not for everyone.'] },
  some: { cry: ['Got one', 'A clean hit', 'One less'], many: ['Thinning them out', 'Down in a row', 'Good shooting'], words: ['Keep it up.', 'The rest look nervous.', 'More where that came from.'] },
};
const LOST = {
  dead: { cry: ['Fallen', 'Lost', 'Gone'], words: ['They held as long as they could.', 'Remember the name. Then get even.', 'The line is quieter now.'] },
  fled: { cry: ['They broke', 'Scattered'], words: ['It was more than anyone could stand.', 'Nobody blames them. Almost nobody.'] },
  some: { cry: ['One down', 'A friend falls'], many: ['Heavy losses', 'The ranks thin'], words: ['Close the gap. Hold on.', 'The others fight on.'] },
};

/** How long a slide stays, in milliseconds: long enough to read what matters. Jokes don't count, they are extra. */
export const reading = (facts: string) => Math.max(2800, Math.min(7000, 1700 + 320 * facts.trim().split(/\s+/).length));
export const clashTime = (c: Clash) => reading(`${c.a.def.name} ${c.b.def.name}`);
export const fallTime = (f: Fall) => 900 + reading(`They lost ${f.losses.map(l => l.unit.def.name + (l.left ? ' some down' : '')).join(' ')}`);

/**
 * Shown when miniatures are lost, whether or not their unit is gone. `me` is the side this screen belongs to; a shared
 * screen celebrates with the winner. The miniatures themselves float in `.float`.
 */
export function fallHtml(f: Fall, names: string[], me: Player | null): string {
  const sad = me === f.owner, gone = f.losses.filter(l => !l.left).length, n = f.losses.reduce((a, l) => a + l.models, 0);
  const set = sad ? LOST : WON, cry = gone ? set[f.fled ? 'fled' : 'dead'].cry : n > 1 ? set.some.many : set.some.cry, words = set[gone ? (f.fled ? 'fled' : 'dead') : 'some'].words;
  const models = `${n} model${n === 1 ? '' : 's'}`, units = gone === 1 ? 'unit' : `${gone} units`;
  const who = !gone ? (me === null ? `${names[f.owner]} loses ${models}` : sad ? `You lose ${models}` : `Enemy loses ${models}`)
    : me === null ? `${names[f.owner]} loses ${gone === 1 ? 'a unit' : units}` : `${sad ? 'Your' : 'Enemy'} ${units} ${f.fled ? 'ran away' : sad ? `${gone === 1 ? 'is' : 'are'} lost` : 'destroyed'}`;
  return `<div class="fall ${sad ? 'lost' : 'won'} ${gone ? 'whole' : 'part'} ${f.losses.some(l => l.ran) ? 'fled ' : ''}p${f.owner ? 1 : 0}">${sad ? '' : '<div class="rays"></div>'}${gone ? (sad ? CANDLE : SHIELD) : ''}<h2>${pick(cry)}</h2>
    <div class="float"></div><div class="names"><small>${esc(who)}</small>${f.losses.map(l => `<b class="${l.left ? '' : 'gone'}">${esc(l.unit.def.name)}</b>${l.left ? `<span>${num(l.models)} down, ${num(l.left)} left</span>` : ''}`).join('')}</div>
    <p class="quip">${pick(words)}</p><small class="onward">Click to continue</small></div>`;
}

const END = {
  win: { title: 'Victory', quips: ['Never in doubt. Well, almost never.', 'Frame those dice.', 'Tell everyone. Twice.'] },
  loss: { title: 'Defeat', quips: ['The dice were clearly broken.', 'Best of three?', 'A very brave way to lose.'] },
  draw: { title: 'A draw', quips: ['Nobody wins. Everybody is annoyed.', 'Same time tomorrow?'] },
};
export type Ending = keyof typeof END;
export const ending = (s: GameState, me: Player | null): Ending => (s.winner === null || s.winner === 'draw' ? 'draw' : me === null || s.winner === me ? 'win' : 'loss');

/** The last slide of a match, for the winner, the loser, or both on a shared screen. */
export function finaleHtml(s: GameState, me: Player | null, held: [number, number], acts: string): string {
  const end = ending(s, me), title = end !== 'draw' && me === null ? `${esc(s.names[s.winner as Player])} wins` : END[end].title;
  const left = (p: Player) => s.units.some(u => u.owner === p && u.status !== 'dead');
  const side = (p: Player) => `<div class="corner p${p} ${s.winner === p ? 'won-it' : ''}"><b>${esc(s.names[p])}</b><span>${esc(s.teams[p])}</span></div>`;
  const row = (what: string, a: string | number, b: string | number) => `<tr><td>${a}</td><th scope="row">${what}</th><td>${b}</td></tr>`;
  const wiped = ([0, 1] as Player[]).filter(p => !left(p));
  const why = wiped.length === 1 ? `${esc(s.names[wiped[0]])} has no units left.` : end === 'draw' ? 'Both sides hold the same number of objectives.' : `${esc(s.names[s.winner as Player])} holds the most objectives.`;
  return `<div class="faceoff">${side(0)}<i>${num(held[0])} : ${num(held[1])}</i>${side(1)}</div>
    <div class="welcome end-${end}">${HAT}<h2>${title}</h2><p>${why}</p><div class="float"></div>
      <table class="tally"><tbody>${row('Objectives held', num(held[0]), num(held[1]))}${row('Units left', unitsLeft(s, 0), unitsLeft(s, 1))}</tbody></table>
      <p class="quip">${esc(pick(END[end].quips))}</p><div class="acts">${acts}</div></div>`;
}
