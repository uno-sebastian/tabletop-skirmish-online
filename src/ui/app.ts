import { STATE_VERSION, type Action, type Bonuses, type GameState, type Player, type Team } from '../engine/types';
import { actor, newGame, ready, reduce } from '../engine/game';
import { nameTwins, plainName } from '../engine/twins';
import { AIS, MENU, findAI } from '../ai';
import { allowed } from '../ai/shared';
import { guestIdentity, judgeGuest } from '../net/protocol';
import {
  allTeams, cleanTeam, customTeams, deleteTeam, findTeam, loadGame, loadOnline, newId, playerName, saveGame, saveOnline, saveTeam,
  setPlayerName, teamPoints, teamWarnings, type LocalMode,
} from '../data/storage';
import { BUILTIN } from '../data/teams';
import SOURCES from '../models/sources.json';
import { Guest, Host, cleanCode } from '../net/online';
import { esc, keep, num, recall } from './dom';
import { spellList, unitCard } from './cards';
import { COMMON_SPELLS } from '../engine/spells';
import { RULES, ruleText, val, withArmyRule } from '../engine/rules';
import { mapPicker, pickedLayout, pickedMap, wireMaps } from './maps';
import { GameView, type Session } from './game';
import { openEditor } from './editor';
import { closeGlossary, watchGlossary } from './glossary';
import { speaker } from './sound';
import { applyMeasures, followHost, measures } from './measures';
import { applyMotion, diceSize } from './prefs';
import { openSettings } from './settings';
import { DICE_MM, cleanLook, type Look } from '../net/live';
import { cryFor, moodOf } from './ponder';
import { crumb, report, reports } from './crash';
import { onProblems, problemsHtml } from './problems';
import { chosen, colorPicker, wireColors } from './colors';

const licence = (kind: string, version: string) => `<a href="https://creativecommons.org/licenses/${kind.toLowerCase()}/${version}/" target="_blank" rel="noopener">CC ${esc(kind)} ${version}</a>`;

const AI_DELAY = 650;
/**
 * When the AI is seen to think, in milliseconds: the time before the words appear, from the words to the doodle, from the doodle
 * to its hum, and for the hum before it acts. While its turn goes on by itself, it only does so again after QUIET.
 */
const PAUSE = 250, FACE = 500, VOICE = 500, HUM = 1050, QUIET = 7000;
/** The time between the AI calling out and doing it, in milliseconds. */
const CRY = 450;
/** How many of your decisions can be taken back against the AI. */
const BACK = 300;
let root: HTMLElement;
/** Tears down whatever screen is showing (listeners, timers, connections). */
let leave: () => void = () => {};

const seed = () => crypto.getRandomValues(new Int32Array(1))[0];

function screen(html: string, on: (act: string, id: string, el: HTMLElement) => void, cleanup: () => void = () => {}) {
  leave();
  crumb('Screen', /<h1>(.*?)<\/h1>/.exec(html)?.[1] ?? '');
  closeGlossary();
  const ac = new AbortController();
  leave = () => { ac.abort(); cleanup(); leave = () => {}; };
  root.innerHTML = html;
  scrollTo(0, 0);
  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (b) on(b.dataset.act!, b.dataset.id ?? '', b);
  }, { signal: ac.signal });
  return ac.signal;
}

const page = (title: string, body: string) => `<main class="page"><header class="page-head">
  <button class="quiet" data-act="menu">Menu</button><h1>${title}</h1></header>${body}</main>`;

export function startApp(el: HTMLElement) {
  root = el;
  watchGlossary();
  speaker.watch();
  applyMeasures();
  applyMotion();
  const fromLink = () => cleanCode(new URLSearchParams(location.hash.slice(1)).get('join') ?? '');
  addEventListener('hashchange', () => { if (fromLink()) join(fromLink()); });
  if (fromLink()) join(fromLink()); else menu();
}

function menu() {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const save = loadGame(), online = loadOnline();
  const item = (act: string, t: string, d: string) => `<button data-act="${act}"><b>${t}</b><span>${d}</span></button>`;
  screen(`<main class="menu"><div class="title"><h1>Tabletop Skirmish Online</h1>
      <p>Small squads, big guns, four rounds. Plays Grimdark Future: Firefight in your browser.</p></div>
    <nav aria-label="Main menu"><section class="here"><h2>Play here</h2>
      ${save ? item('resume', 'Resume game', `Round ${num(save.state.round)}, ${esc(save.state.teams[0])} v ${esc(save.state.teams[1])}`) : ''}
      ${item('ai', 'Play the AI', 'You against the computer')}
      ${item('hotseat', 'Single device', 'Two players, one screen')}
      </section><section class="online"><h2>Play online</h2>
      ${online ? item('again', 'Resume online game', `Round ${num(online.round)}, against ${esc(online.names[1])}. They join with a new code`) : ''}
      ${item('host', 'Host a game', 'Get a code to send to a friend')}
      ${item('join', 'Join a game', 'Enter a friend\'s code')}
      </section><section class="yours"><h2>Your teams</h2>
      ${item('teams', 'Teams', 'Browse, change and import teams')}
      ${item('build', 'Build a new team', 'Pick units, weapons and rules')}
    </section><section class="settings"><h2>Settings</h2>
      ${item('settings', 'Change settings', 'Dice size, inches or centimeters, color, sound and more')}
    </section></nav>
    <footer>${reports().length ? `<button class="quiet problems" data-act="problems">Problem reports (${reports().length})</button> ` : ''}Unofficial fan project, not affiliated with or endorsed by OPR Games. Get the
      <a href="https://www.onepagerules.com/games/grimdark-future-firefight" target="_blank" rel="noopener">free official rules</a>.
      <details class="credits" data-plain><summary>Miniatures and scenery by dutchmogul and others</summary>
        <p>By <a href="https://www.thingiverse.com/dutchmogul/designs" target="_blank" rel="noopener">dutchmogul</a> (Arian Croft, Ill Gotten Games) unless another maker is named. We changed them for this game:
        bases removed, turned, scaled, simplified and colored, and the containers rebuilt in our sizes. Our versions are shared under the same licenses, for non-commercial use.</p>
        <ul>${SOURCES.models.filter((m, i, all) => all.findIndex(o => o.thing === m.thing) === i).map(m => `<li><a href="https://www.thingiverse.com/thing:${num(m.thing)}" target="_blank" rel="noopener">${esc(m.title)}</a>${m.maker ? ` by ${esc(m.maker)}` : ''},
          ${licence(m.license, '4.0')}${m.based ? `, based on <a href="https://www.thingiverse.com/thing:${num(m.based.thing)}" target="_blank" rel="noopener">a design by ${esc(m.based.maker)}</a>, ${licence(m.based.license, m.based.version)}` : ''}</li>`).join('')}</ul></details></footer></main>`,
  act => {
    if (act === 'resume' && save) playLocal(save.mode, save.state, undefined, save.ai);
    else if (act === 'again' && online) openHost(online.names[0], teamsOf(online)[0], online.map, online.layout, online);
    else if (act === 'ai' || act === 'hotseat') setupLocal(act);
    else if (act === 'host') host();
    else if (act === 'join') join('');
    else if (act === 'teams') teams();
    else if (act === 'build') edit(blank());
    else if (act === 'settings') openSettings(root, { game: false });
    else if (act === 'problems') problems();
  });
}

/** Everything that has gone wrong in this browser, for passing on. */
function problems() {
  screen(page('Problem reports', problemsHtml()), (act, id, b) => {
    if (act === 'menu') menu();
    else if (onProblems(act, id, b)) problems();
  });
}

// ---- Team picking ----

/** What is remembered of these screens, besides the name and the colours: by the id or the name of its field. */
const REMEMBERED: Record<string, string> = {
  t0: 'team', t1: 'rival', foe: 'foe', undo: 'undo', map: 'map', layout: 'layout',
  'extra-activations': 'extra.activations', 'extra-tied': 'extra.tied', 'extra-losing': 'extra.losing',
};
/** Keeps every choice as soon as it is made. */
function remember(signal: AbortSignal) {
  root.addEventListener('change', e => {
    const f = e.target as HTMLInputElement | HTMLSelectElement, k = REMEMBERED[f.id || f.name];
    if (k) keep(k, f.type === 'checkbox' ? ((f as HTMLInputElement).checked ? 'on' : 'off') : f.value);
  }, { signal });
}
const ticked = (id: string) => (recall(REMEMBERED[id]) === 'on' ? 'checked' : '');

/** Starts with the team picked last time, if it is still there and has units. */
const teamSelect = (id: string, label: string, usual: string) => {
  const last = recall(REMEMBERED[id]) ?? '', chosen = findTeam(last)?.units.length ? last : usual;
  const opt = (t: Team) => `<option value="${esc(t.id)}" ${t.id === chosen ? 'selected' : ''} ${t.units.length ? '' : 'disabled'}>${esc(t.name)} (${teamPoints(t)} pts)</option>`;
  const own = customTeams();
  return `<label>${label}<select id="${id}"><optgroup label="Built-in">${BUILTIN.map(opt).join('')}</optgroup>
    ${own.length ? `<optgroup label="Your teams">${own.map(opt).join('')}</optgroup>` : ''}</select></label><div class="brief" data-for="${id}"></div>`;
};

function wireBriefs(signal: AbortSignal) {
  const show = () => root.querySelectorAll<HTMLElement>('.brief').forEach(b => {
    const t = findTeam(root.querySelector<HTMLSelectElement>(`#${b.dataset.for}`)!.value);
    b.innerHTML = t ? `<p>${esc(t.blurb)}</p><ul>${t.units.map(u => `<li>${esc(u.name)}${u.models > 1 ? ` x${num(u.models)}` : ''}</li>`).join('')}</ul>` : '';
  });
  root.addEventListener('change', show, { signal });
  show();
}
const field = (id: string) => root.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!.value;
const nameField = (id: string, label: string, v: string) =>
  `<label>${label}<input id="${id}" maxlength="20" value="${esc(v)}" autocomplete="nickname"></label>`;

/** OPR's optional extras for its own AI, by their name in `Bonuses`. */
const EXTRAS = [
  ['activations', 'Extra activations', 'It activates D3 units each time it is its turn.'],
  ['tied', 'Bonus when tied', 'It gets +1 to hit while you hold as many objectives as it does. Round 1 counts.'],
  ['losing', 'Bonus when behind', 'It gets +1 to hit and +1 to block while you hold more objectives.'],
] as const;
const extrasHtml = () => `<fieldset class="extras"><legend></legend>${EXTRAS.map(([k, name, what]) =>
  `<label class="check extra"><input type="checkbox" id="extra-${k}" ${ticked(`extra-${k}`)}><span><b>${name}</b><br>${what}</span></label>`).join('')}
  <label class="check"><input type="checkbox" id="undo" ${ticked('undo')}><span><b>Let me undo my moves</b><br>For learning and testing. You can also change this during the game.</span></label></fieldset>`;
/** What was ticked, for the computer's side. Only OPR's own AI has these. */
function pickedExtras(foe: string): Bonuses | null {
  const on = (k: string) => foe === AIS[0].id && root.querySelector<HTMLInputElement>(`#extra-${k}`)!.checked;
  const b = { side: 1 as Player, activations: on('activations'), tied: on('tied'), losing: on('losing') };
  return b.activations || b.tied || b.losing ? b : null;
}

function setupLocal(mode: LocalMode) {
  const ai = mode === 'ai', last = findAI(recall('foe') ?? '');
  const signal = screen(page(ai ? 'Play the AI' : 'Single device', `<div class="cols">
      <section class="p0"><h2>${ai ? 'You' : 'Player 1'}</h2>${nameField('n0', 'Name', playerName() || (ai ? 'You' : 'Player 1'))}${teamSelect('t0', 'Team', 'meridian')}${colorPicker(0, 'Color')}</section>
      <section class="p1"><h2>${ai ? 'Computer' : 'Player 2'}</h2>${ai ? `<label>Opponent<select id="foe">${MENU.map(a => `<option value="${a.id}" ${a === last ? 'selected' : ''}>${a.name}</option>`).join('')}</select></label>` : nameField('n1', 'Name', 'Player 2')}${teamSelect('t1', 'Team', 'mire')}${colorPicker(1, 'Color')}
        ${ai ? `<p class="foe-blurb"></p>${extrasHtml()}` : ''}</section>
    </div>${mapPicker(recall('map'), recall('layout'))}<p class="balance"></p><div class="acts"><button class="main" data-act="start">Start game</button></div>`),
  act => {
    if (act === 'menu') return menu();
    if (act !== 'start') return;
    const a = findTeam(field('t0')), b = findTeam(field('t1'));
    if (!a || !b) return;
    const name = field('n0').trim();
    if (name && name !== 'You' && name !== 'Player 1') setPlayerName(name);
    const foe = ai ? findAI(field('foe')) : null;
    const names: [string, string] = [name || 'Player 1', ai ? 'Computer' : field('n1').trim() || 'Player 2'];
    playLocal(mode, newGame([a, b], names, seed(), ai ? 1 : null, pickedMap(root), foe && pickedExtras(foe.id), true, pickedLayout(root)), [a, b], foe?.id);
  });
  wireMaps(root, signal);
  wireBriefs(signal);
  remember(signal);
  wireColors(root, signal, null);
  const balance = () => {
    const [a, b] = ['t0', 't1'].map(i => teamPoints(findTeam(field(i))!));
    root.querySelector('.balance')!.textContent = Math.abs(a - b) > 20 ? `These teams are ${Math.abs(a - b)} points apart, so expect a lopsided game.` : '';
    if (!ai) return;
    root.querySelector('.foe-blurb')!.textContent = findAI(field('foe')).blurb;
    const official = field('foe') === AIS[0].id;
    root.querySelectorAll<HTMLElement>('.extra').forEach(x => { x.hidden = !official; });
    root.querySelector('.extras legend')!.textContent = official ? 'Make it harder' : 'Options';
  };
  root.addEventListener('change', balance, { signal });
  balance();
}

// ---- Playing ----

/** Rebuilds teams from a finished game so "Play again" works after a reload too. */
const teamsOf = (s: GameState): [Team, Team] => ([0, 1] as Player[]).map(p => ({
  id: `p${p}`, name: s.teams[p], blurb: '', spells: s.spells[p], units: s.units.filter(u => u.owner === p).map(u => ({ ...u.def, name: plainName(u, s.units) })),
})) as [Team, Team];

function playLocal(mode: LocalMode, state: GameState, teams = teamsOf(state), aiId = '') {
  leave();
  closeGlossary();
  // Games saved before units had letters.
  nameTwins(state.units);
  const foe = findAI(aiId);
  // The computer's voice, high or low, is another one every match.
  const pitch = 105 * 2 ** (Math.random() * 1.1);
  let view: GameView, timer = 0, hummed = -QUIET, asked = true, cried = '';
  /** The game before each of the player's decisions. Steps never change a state, so keeping them is safe. */
  const past: GameState[] = [];
  const think = () => {
    clearTimeout(timer);
    if (mode !== 'ai' || ses.state.phase === 'over' || actor(ses.state) !== 1) return;
    const s = ses.state, between = !s.active && !s.pending.length;
    // Let the last move and its dice finish on the table first.
    timer = window.setTimeout(() => view.whenIdle(() => {
      // It thinks out loud before it turns to another unit: whenever the player has just acted, and now and then.
      if (!between || !(asked || performance.now() - hummed > QUIET)) return play();
      asked = false;
      hummed = performance.now();
      view.ponder('words');
      timer = window.setTimeout(() => {
        view.ponder('face');
        timer = window.setTimeout(() => {
          view.ponder('hum');
          speaker.play('hum', { pitch, gain: 0.7 });
          timer = window.setTimeout(play, HUM);
        }, VOICE);
      }, FACE);
    }), between && asked ? PAUSE : AI_DELAY);
  };
  const play = () => {
    const was = ses.state;
    let next: GameState, mood: ReturnType<typeof moodOf> = null;
    try { const a = foe.choose(was); next = reduce(was, a, 1); mood = moodOf(a, was); } catch (e) {
      console.error('AI chose an illegal action, using a safe one instead', e);
      report(e, true);
      const s = ses.state, u = ready(s, 1)[0];
      next = reduce(s, s.active ? { t: 'end' } : s.phase === 'play' ? allowed(s, { t: 'activate', unit: u.id, action: 'hold' }) : { t: 'pass' }, 1);
    }
    // Once for each attack, however many weapons and spells go into it.
    const once = `${was.round} ${(was.active ?? next.active)?.unit ?? was.seq} ${mood}`;
    if (!mood || once === cried) return commit(next);
    cried = once;
    const c = cryFor(mood);
    view.cry(c);
    speaker.play(c.sound, { pitch, gain: 0.7 });
    timer = window.setTimeout(() => commit(next), CRY);
  };
  const store = (s: GameState) => { ses.state = s; saveGame(s.phase === 'over' ? null : { mode, state: s, ai: foe.id }); };
  const commit = (s: GameState) => {
    store(s);
    view.update();
    think();
  };
  const ses: Session = {
    mode, me: mode === 'ai' ? 0 : null, state, notice: '',
    send: a => {
      const was = ses.state, next = reduce(was, a, actor(was));
      if (mode === 'ai') { past.push(was); if (past.length > BACK) past.shift(); asked = true; }
      commit(next);
    },
    undo: mode !== 'ai' ? undefined : {
      left: () => past.length,
      go: () => {
        const s = past.pop();
        if (!s) return;
        clearTimeout(timer);
        store(s);
        view.rewind();
        think();
      },
    },
    quit: menu,
    rematch: () => playLocal(mode, newGame(teams, ses.state.names, seed(), mode === 'ai' ? 1 : null, ses.state.map, ses.state.challenge, true, ses.state.layout), teams, foe.id),
  };
  leave = () => { clearTimeout(timer); view.destroy(); leave = () => {}; };
  view = new GameView(root, ses);
  saveGame({ mode, state, ai: foe.id });
  think();
}

/** What this player looks like, for the other one. */
const myLook = (): Look => ({ k: 'look', color: chosen()[0], mm: diceSize(), units: measures() });
const PLAIN: [Look, Look] = [{ k: 'look', color: 'blue', mm: DICE_MM.normal, units: 'in' }, { k: 'look', color: 'red', mm: DICE_MM.normal, units: 'in' }];
const SAME = '<p>If you both pick the same color, the host\'s army gets a duller shade of it. With two black or two white armies, the other one turns gray.</p>';

const warnUnload = (e: BeforeUnloadEvent) => e.preventDefault();

function host() {
  const old = loadOnline();
  const signal = screen(page('Host a game', `<div class="cols"><section class="p0">${nameField('n0', 'Your name', playerName())}${teamSelect('t0', 'Your team', 'meridian')}${colorPicker(0, 'Your color')}${SAME}</section></div>${mapPicker(recall('map'), recall('layout'))}
    ${old ? `<p>Your saved game against ${esc(old.names[1])} will be replaced once somebody joins this one. To go on with it instead, choose Resume online game in the menu.</p>` : ''}
    <div class="acts"><button class="main" data-act="open">Get a code</button></div>`),
  act => {
    if (act === 'menu') return menu();
    if (act !== 'open') return;
    const team = findTeam(field('t0')), name = field('n0').trim() || 'Host';
    if (!team) return;
    setPlayerName(name);
    openHost(name, team, pickedMap(root), pickedLayout(root));
  });
  wireMaps(root, signal);
  wireBriefs(signal);
  remember(signal);
  wireColors(root, signal, 0);
}

/** Opens a game for a friend to join. With a `saved` one it goes on from there, and whoever joins gets the other side in it, not the team they picked. */
function openHost(name: string, team: Team, map: string, layout: string, saved?: GameState) {
  let ses: Session | null = null, view: GameView | null = null, code = '';
  const link = () => `${location.origin}${location.pathname}#join=${code}`;
  const wait = (body: string) => { const b = root.querySelector('.wait'); if (b) b.innerHTML = body; };
  /** Saved after every step, until the game is over. */
  const store = (s: GameState) => { ses!.state = s; saveOnline(s.phase === 'over' ? null : s); };
  const net = new Host({
    code: c => {
      code = c;
      wait(`<p>Send this code, or the link, to the person you want to play.</p><output class="code">${esc(c)}</output>
        <div class="acts"><button class="main" data-act="copy">Copy link</button></div>
        <p>Waiting for them to join. Keep this page open: the game runs here.</p>`);
    },
    joined: (n, t, look) => {
      const guest = saved ? { name: saved.names[1], team: teamsOf(saved)[1] } : guestIdentity(n, t, name);
      if (!guest) { wait('<p>The other player sent a broken team. Go back and host again.</p>'); net.close(); return; }
      const fresh = () => newGame([team, guest.team], [name, guest.name], seed(), null, map, null, true, layout);
      const commit = (s: GameState) => { store(s); net.sendState(s); view!.update(); };
      ses = {
        mode: 'host', me: 0, state: saved ?? fresh(), notice: '', send: a => commit(reduce(ses!.state, a, 0)), live: m => net.send({ t: 'live', m }), voice: net.voice,
        looks: [myLook(), cleanLook(look) ?? PLAIN[1]], quit: menu,
        // seq keeps rising so both views notice the new game.
        rematch: () => { const seq = ses!.state.seq + 1; view!.destroy(); store({ ...fresh(), seq }); view = new GameView(root, ses!); net.sendState(ses!.state); },
      };
      const stop = leave;
      leave = () => { stop(); view?.destroy(); removeEventListener('beforeunload', warnUnload); leave = () => {}; };
      view = new GameView(root, ses);
      addEventListener('beforeunload', warnUnload);
      store(ses.state);
      // First, so that the other player's table opens in the right colours.
      net.send({ t: 'live', m: ses.looks![0] });
      net.sendState(ses.state);
    },
    live: m => { if (m.k === 'look' && ses) ses.looks![1].mm = m.mm; view?.overhear(m); },
    rejoined: look => { crumb('Guest is back'); if (ses) { ses.notice = ''; ses.looks![1].mm = cleanLook(look)?.mm ?? ses.looks![1].mm; net.send({ t: 'live', m: ses.looks![0] }); net.sendState(ses.state); view!.update(); } },
    action: (a, seq) => {
      if (!ses) return;
      const r = judgeGuest(ses.state, a, seq);
      if ('why' in r) return net.send({ t: 'reject', why: r.why });
      net.sendState(r.state);
      if (r.state === ses.state) return;
      store(r.state);
      view!.update();
    },
    lost: () => { if (ses) { ses.notice = `${ses.state.names[1]} lost connection. Waiting for them to come back.`; view!.update(); } },
    left: () => { if (ses) { ses.notice = `${ses.state.names[1]} left the game.${ses.state.phase === 'over' ? '' : ' It is saved: choose Resume online game in the menu to go on with it.'}`; ses.ended = true; ses.rematch = null; removeEventListener('beforeunload', warnUnload); view!.update(); } },
    error: why => { crumb('Connection', why); if (!ses) wait(`<p class="error" role="alert">${esc(why)}</p>`); },
  });
  net.voice.heard = s => speaker.hear(s);
  speaker.ignoring = false;
  screen(page(saved ? 'Resume online game' : 'Host a game', '<div class="wait" aria-live="polite"><p>Getting a code...</p></div>'), (act, _, b) => {
    if (act === 'menu') menu();
    if (act === 'copy') navigator.clipboard.writeText(link()).then(() => { b.textContent = 'Link copied'; }, () => { b.textContent = link(); });
  }, () => net.close());
}

function join(code: string) {
  const signal = screen(page('Join a game', `<div class="cols"><section class="p1">
      <label>Game code<input id="code" class="code-in" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}"></label>
      ${nameField('n0', 'Your name', playerName())}${teamSelect('t0', 'Your team', 'mire')}${colorPicker(0, 'Your color')}${SAME}</section></div>
    <p class="error" role="alert"></p><div class="acts"><button class="main" data-act="go">Join</button></div>`),
  act => {
    if (act === 'menu') return menu();
    if (act !== 'go') return;
    const c = cleanCode(field('code')), team = findTeam(field('t0')), name = field('n0').trim() || 'Guest';
    if (c.length !== 6) { root.querySelector('.error')!.textContent = 'Codes are 6 letters and numbers.'; return; }
    if (!team) return;
    setPlayerName(name);
    connect(c, name, team);
  });
  wireBriefs(signal);
  remember(signal);
  wireColors(root, signal, 1);
}

function connect(code: string, name: string, team: Team) {
  let ses: Session | null = null, view: GameView | null = null, host = PLAIN[0];
  const net = new Guest(code, name, team, myLook, {
    state: s => {
      if (s?.v !== STATE_VERSION || !Array.isArray(s.units)) return;
      if (!ses) {
        ses = {
          mode: 'guest', me: 1, state: s, notice: '', rematch: null, looks: [{ ...host }, myLook()],
          send: (a: Action) => {
            reduce(ses!.state, a, 1); // Checks the rules locally first, for an instant error message.
            net.send(a, ses!.state.seq);
          },
          live: m => net.live(m),
          voice: net.voice,
          quit: menu,
        };
        const stop = leave;
        leave = () => { stop(); view?.destroy(); followHost(null); removeEventListener('beforeunload', warnUnload); leave = () => {}; };
        followHost(host.units);
        view = new GameView(root, ses);
        addEventListener('beforeunload', warnUnload);
        return;
      }
      // A new game means a new board, so start the view afresh.
      const fresh = s.phase !== 'over' && ses.state.phase === 'over';
      ses.state = s;
      ses.notice = '';
      if (fresh) { view!.destroy(); view = new GameView(root, ses); } else view!.update();
    },
    reject: why => { crumb('Host refused', why); view?.fail(why); },
    live: m => { if (m.k === 'look') { if (ses) { Object.assign(ses.looks![0], { mm: m.mm, units: m.units }); followHost(m.units); } else host = m; } view?.overhear(m); },
    lost: () => { if (ses) { ses.notice = 'Connection lost. Trying to reconnect.'; view!.update(); } },
    ended: why => {
      removeEventListener('beforeunload', warnUnload);
      if (ses) { ses.notice = why; ses.ended = true; view!.update(); return; }
      const b = root.querySelector('.wait');
      if (b) b.innerHTML = `<p class="error" role="alert">${esc(why)}</p><div class="acts"><button class="main" data-act="back">Try again</button></div>`;
    },
  });
  net.voice.heard = s => speaker.hear(s);
  speaker.ignoring = false;
  screen(page('Join a game', `<div class="wait" aria-live="polite"><p>Connecting to ${esc(code)}...</p></div>`), act => {
    if (act === 'menu') menu();
    if (act === 'back') join(code);
  }, () => net.close());
}

// ---- Teams ----

const blank = (): Team => ({ id: newId(), name: 'New team', blurb: '', units: [] });

function teams(open = '') {
  const row = (t: Team) => {
    const warn = t.builtin ? [] : teamWarnings(t);
    return `<details class="team" ${t.id === open ? 'open' : ''}><summary><b>${esc(t.name)}</b><span>${t.units.length} units, ${teamPoints(t)} pts</span></summary>
      ${t.blurb ? `<p>${esc(t.blurb)}</p>` : ''}${t.armyRule ? `<p><b>Army-wide rule:</b> ${esc(ruleText(t.armyRule))}. ${esc(RULES[t.armyRule.n]?.text)}</p>` : ''}${warn.map(w => `<p class="warn">${esc(w)}</p>`).join('')}
      <div class="acts">${t.builtin ? '' : `<button class="main" data-act="edit" data-id="${esc(t.id)}">Edit</button>`}
        <button data-act="copy" data-id="${esc(t.id)}">${t.builtin ? 'Copy and edit' : 'Duplicate'}</button>
        <button data-act="export" data-id="${esc(t.id)}">Export</button>
        ${t.builtin ? '' : `<button data-act="delete" data-id="${esc(t.id)}">Delete</button>`}</div>
      <div class="cards">${t.units.map(u => unitCard(withArmyRule(t, u))).join('')}</div>
      ${t.units.some(u => val(u, 'Caster')) ? `<h3>Spells</h3>${spellList(t.spells ?? COMMON_SPELLS)}` : ''}</details>`;
  };
  const own = customTeams();
  const signal = screen(page('Teams', `<div class="acts"><button class="main" data-act="new">New team</button>
      <label class="file">Import a team file<input type="file" accept=".json,application/json"></label></div>
    <p class="error" role="alert"></p>
    <h2>Your teams</h2>${own.length ? own.map(row).join('') : '<p>None yet. Start from scratch, or copy a built-in team and change it.</p>'}
    <h2>Built-in teams</h2>${BUILTIN.map(row).join('')}`),
  (act, id) => {
    const t = allTeams().find(x => x.id === id);
    if (act === 'menu') return menu();
    if (act === 'new') return edit(blank());
    if (!t) return;
    if (act === 'edit') edit(structuredClone(t));
    else if (act === 'copy') edit({ ...cleanTeam(structuredClone(t))!, id: newId(), name: `${t.name} copy`.slice(0, 32) });
    else if (act === 'delete' && confirm(`Delete ${t.name}? This cannot be undone.`)) { deleteTeam(id); teams(); }
    else if (act === 'export') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' }));
      a.download = `${t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'team'}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  root.querySelector('input[type=file]')!.addEventListener('change', async e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    let t: Team | null = null;
    try { t = f.size < 200_000 ? cleanTeam(JSON.parse(await f.text())) : null; } catch { /* reported below */ }
    if (signal.aborted) return;
    if (!t?.units.length) { root.querySelector('.error')!.textContent = 'That file is not a team exported from this site.'; return; }
    t.id = newId();
    if (saveTeam(t)) teams(t.id);
    else root.querySelector('.error')!.textContent = 'Your browser would not save the team. Check that site storage is allowed.';
  }, { signal });
}

function edit(team: Team) {
  const signal = screen(page('Edit team', '<div class="editor"></div>'), act => {
    if (act === 'menu') menu();
  });
  openEditor(root.querySelector('.editor')!, team, signal, {
    save: t => { if (saveTeam(t)) teams(t.id); else return false; return true; },
    cancel: () => teams(),
  });
}

