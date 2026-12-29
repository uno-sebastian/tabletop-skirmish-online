import {
  BOARD, ROUNDS, ZONE, other,
  type Action, type ActionKind, type GameState, type LogEntry, type Player, type Pt, type Terrain, type Unit,
} from '../engine/types';
import { ambusher, baseRadius, has, isMelee, isRanged, moveOf, unitHas, val, woundsLeft } from '../engine/rules';
import { formation, dist } from '../engine/geometry';
import { TERRAIN_INFO } from '../engine/terrain';
import { canDeploy, canPlaceObjective, chargePath, dropTo, foesOf, inMines, pathTo, reach, type Path } from '../engine/movement';
import { canShoot, carriers, expected, inCover, shooters } from '../engine/combat';
import { NUDGE, RuleError, actor, canNudge, placeable, score } from '../engine/game';
import { esc, num, render } from './dom';
import { spellText, unitCard } from './cards';
import { canCast, castNeed, mendable, spare, spellTargets } from '../engine/spells';

export interface Session {
  mode: 'hotseat' | 'ai' | 'host' | 'guest';
  /** The side this browser controls, or null when it controls both. */
  me: Player | null;
  state: GameState;
  /** Shown instead of the prompt, e.g. while reconnecting. Blocks input. */
  notice: string;
  /** The connection is gone for good, so `notice` is final. */
  ended?: boolean;
  send(a: Action): void;
  quit(): void;
  rematch: (() => void) | null;
}

interface Ghost { to: Pt; path: Path | null; action: Action; note: string }

export class GameView {
  private sel: string | null = null;
  private look: string | null = null;
  private mode: Exclude<ActionKind, 'hold'> | null = null;
  private ghost: Ghost | null = null;
  private weapon = -1;
  private spell = -1;
  private picks: string[] = [];
  private boost = 0;
  private reachPath = '';
  private error = '';
  private tab: 'log' | 'units' = 'log';
  private svg: SVGSVGElement;
  private tokens = new Map<string, SVGGElement>();
  private abort = new AbortController();
  private lastSeq = -1;

  constructor(private root: HTMLElement, private ses: Session) {
    root.innerHTML = `<div class="game">
      <header class="bar"></header>
      <div class="table"><svg viewBox="0 0 ${BOARD} ${BOARD}" role="img" aria-label="Battlefield, 48 by 48 inches">
        <defs><clipPath id="edge"><rect width="48" height="48"/></clipPath>
          <pattern id="stipple" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M.2.3l.25.05-.1.2zM.65.7l.2-.12.05.24z"/></pattern>
          <pattern id="hatch" width=".8" height=".8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0h.3v.8H0z"/></pattern>
          <pattern id="grid" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M6 0H0v6" fill="none"/></pattern>
        </defs>
        <rect class="ground" width="48" height="48"/><rect class="gridlines" width="48" height="48" fill="url(#grid)"/>
        <g class="zones"></g><g class="terrain"></g><path class="reach"/><g class="marks"></g><g class="units"></g><g class="over" clip-path="url(#edge)"></g>
      </svg></div>
      <aside class="panel"><section class="prompt" aria-live="polite"></section><section class="detail"></section>
        <nav class="tabs"></nav><section class="feed"></section></aside>
    </div>`;
    this.svg = root.querySelector('svg')!;
    const o = { signal: this.abort.signal };
    this.svg.addEventListener('click', e => this.onBoard(e), o);
    root.addEventListener('click', e => this.onButton(e), o);
    window.addEventListener('keydown', e => { if (e.key === 'Escape') this.cancel(); }, o);
    // Lets you poke at a running game from the console during development.
    if (import.meta.env.DEV) (window as unknown as { game: Session }).game = ses;
    this.update();
  }

  destroy() { this.abort.abort(); }

  private get s() { return this.ses.state; }
  private get mine() {
    return this.s.phase !== 'over' && !this.ses.notice && (this.ses.me === null || actor(this.s) === this.ses.me);
  }
  private unit(id: string | null) { return this.s.units.find(u => u.id === id) ?? null; }

  /** Call after the session's state or notice changes. */
  update() {
    const s = this.s;
    if (s.seq !== this.lastSeq) {
      this.lastSeq = s.seq;
      this.ghost = null; this.mode = null; this.error = ''; this.weapon = -1; this.look = null;
      this.spell = -1; this.picks = []; this.boost = 0;
      const u = this.unit(this.sel);
      if (s.active) this.sel = s.active.unit;
      else if (!u || u.owner !== actor(s) || u.activated || u.status === 'dead' || s.phase !== 'play') this.sel = null;
      if (this.mine) {
        const list = placeable(s, actor(s));
        if (list.length) this.sel = list[0].id;
      }
      this.pickWeapon();
    }
    this.draw();
  }

  /** Show why an action was refused. */
  fail(why: string) { this.error = why; this.ghost = null; this.draw(); }

  private pickWeapon() {
    const a = this.s.active, u = this.unit(a?.unit ?? null);
    if (!u || a!.stage !== 'shoot') return;
    this.weapon = u.def.weapons.findIndex((_, i) => foesOf(this.s, u).some(t => canShoot(this.s, u, i, t)));
  }

  private send(a: Action) {
    this.error = '';
    try { this.ses.send(a); } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      this.fail(e.message);
    }
  }

  private cancel() {
    if (this.ghost) this.ghost = null;
    else if (this.mode) this.mode = null;
    else if (!this.s.active) this.sel = this.s.phase === 'play' ? null : this.sel;
    this.look = null;
    this.draw();
  }

  // ---- Input ----

  private onBoard(e: MouseEvent) {
    const m = this.svg.getScreenCTM();
    if (!m) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const p = { x: q.x, y: q.y };
    const hit = this.s.units.filter(u => u.status === 'board')
      .map(u => ({ u, d: Math.min(...u.models.map(k => dist(k, p))) - baseRadius(u.def) }))
      .filter(h => h.d <= 0.35).sort((a, b) => a.d - b.d)[0]?.u ?? null;
    this.error = '';
    if (this.mine && this.tryBoard(p, hit)) { this.draw(); return; }
    if (hit) {
      if (this.mine && this.s.phase === 'play' && !this.s.active && !this.s.pending.length && hit.owner === actor(this.s) && !hit.activated) {
        this.sel = hit.id; this.look = null; this.mode = null; this.ghost = null;
      } else this.look = hit.id;
    } else this.look = null;
    this.draw();
  }

  /** Handles a click that means something in the current step. Returns false to fall back to inspecting. */
  private tryBoard(p: Pt, hit: Unit | null): boolean {
    const s = this.s, by = actor(s), g = this.ghost;
    // A second click on the same spot confirms, so a stray first click never commits.
    if (g && !('target' in g.action) && dist(g.to, p) < 0.7) { this.send(g.action); return true; }
    const pend = s.pending[0];
    if (pend) {
      if (pend.t === 'strikeBack' || pend.t === 'dispel') return false;
      const u = this.unit(pend.unit)!;
      const max = NUDGE[pend.t], push = pend.t === 'push';
      const from = u.models[0], d = dist(from, p);
      const to = d <= max ? p : { x: from.x + ((p.x - from.x) * max) / d, y: from.y + ((p.y - from.y) * max) / d };
      if (!canNudge(s, u, to, max, push)) { this.error = 'No room there. Units stay 1" apart, off solid terrain, and pay to climb.'; return true; }
      const drop = push ? dropTo(s, u, to) : 0;
      this.ghost = { to, path: null, action: { t: 'move', to }, note: `${dist(from, to).toFixed(1)}"${drop ? `, falls ${drop}"` : ''}` };
      return true;
    }
    if (s.phase === 'objectives') {
      if (!canPlaceObjective(s, p)) { this.error = 'Objectives go in the middle strip, over 9" apart and off solid terrain.'; this.ghost = null; return true; }
      this.ghost = { to: p, path: null, action: { t: 'objective', to: p }, note: 'Objective here' };
      return true;
    }
    const u = this.unit(this.sel);
    if (s.phase !== 'play') {
      if (hit) return false;
      if (!u || !placeable(s, by).includes(u)) return true;
      if (!canDeploy(s, u, p)) { this.error = this.whyNotDeploy(); this.ghost = null; return true; }
      this.ghost = { to: p, path: null, action: { t: 'deploy', unit: u.id, to: p }, note: 'Deploy here' };
      return true;
    }
    if (s.active) {
      if (hit && s.active.stage === 'cast' && this.spell >= 0) { this.togglePick(hit.id); return true; }
      if (hit && hit.owner !== by && this.weapon >= 0) {
        const a = this.unit(s.active.unit)!;
        if (canShoot(s, a, this.weapon, hit)) this.send({ t: 'shoot', weapon: this.weapon, target: hit.id });
        else { this.look = hit.id; this.error = `${a.def.weapons[this.weapon].name} cannot reach or see that unit.`; }
        return true;
      }
      return false;
    }
    if (!u || !this.mode) return false;
    if (this.mode === 'charge') {
      if (!hit || hit.owner === by) return false;
      this.aimCharge(u, hit);
      return true;
    }
    if (hit && hit.id !== u.id) return false;
    const max = moveOf(u, this.mode);
    let path = pathTo(s, u, p, max);
    if (!path) {
      // Forgive near misses: snap to the closest legal spot within an inch or so.
      const near = reach(s, u, max).map(n => ({ n, d: dist(n, p) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d <= 1.25) {
        p = { x: near.n.x, y: near.n.y };
        path = pathTo(s, u, p, max);
      }
    }
    if (!path) { this.error = 'Out of reach, or too close to something.'; this.ghost = null; return true; }
    this.ghost = {
      to: p, path, action: { t: 'activate', unit: u.id, action: this.mode, to: p },
      note: `${path.len.toFixed(1)}"${path.difficult ? ', difficult ground' : ''}${path.dangerous || inMines(s, u) ? ', dangerous ground' : ''}${this.jumpNote(path, u)}`,
    };
    return true;
  }

  private aimCharge(u: Unit, t: Unit) {
    const path = chargePath(this.s, u, t, moveOf(u, 'charge'));
    if (!path) { this.error = `${t.def.name} is out of charge reach.`; this.ghost = null; return; }
    this.look = t.id;
    this.ghost = {
      to: path.pts[path.pts.length - 1], path, action: { t: 'activate', unit: u.id, action: 'charge', target: t.id },
      note: `Charge ${t.def.name}, ${path.len.toFixed(1)}"${path.dangerous ? ', dangerous ground' : ''}${this.jumpNote(path, u)}`,
    };
  }

  private jumpNote(path: Path, u: Unit): string {
    if (!path.jumps.length) return '';
    const n = path.jumps.reduce((a, j) => a + (unitHas(u, 'Strider') ? Math.ceil(j.dice / 2) : j.dice), 0);
    return `. Needs a jump: ${Math.round((5 / 6) ** n * 100)}% to make it, or fall ${Math.max(...path.jumps.map(j => j.fall))}"`;
  }

  private togglePick(id: string) {
    const s = this.s, a = this.unit(s.active!.unit)!, x = s.spells[a.owner][this.spell];
    if (this.picks.includes(id)) this.picks = this.picks.filter(k => k !== id);
    else if (!spellTargets(s, a, x).some(t => t.id === id)) this.error = `${x.name} cannot reach or affect that unit.`;
    else this.picks = [...this.picks, id].slice(-x.targets);
  }

  private whyNotDeploy() {
    return this.s.phase === 'deploy' ? `Deploy within ${ZONE}" of your edge, 1" from other units and off solid terrain.`
      : this.s.phase === 'scout' ? 'Scouts deploy up to 9" beyond your zone and over 9" from enemies.'
        : 'Ambushers arrive over 9" from every enemy.';
  }

  private onButton(e: Event) {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const id = b.dataset.id ?? '', u = this.unit(this.sel);
    switch (b.dataset.act) {
      case 'quit': return this.ses.quit();
      case 'rematch': return this.ses.rematch?.();
      case 'tab': this.tab = id as 'log' | 'units'; break;
      case 'look': {
        const t = this.unit(id);
        if (this.mine && t && placeable(this.s, actor(this.s)).includes(t)) { this.sel = id; this.look = null; this.ghost = null; }
        else if (this.mine && t && t.owner === actor(this.s) && this.s.phase === 'play' && !this.s.active && !t.activated && t.status === 'board') {
          this.sel = id; this.look = null; this.mode = null; this.ghost = null;
        } else this.look = id;
        break;
      }
      default:
        if (!this.mine) return;
        switch (b.dataset.act) {
          case 'hold': if (u) return this.send({ t: 'activate', unit: u.id, action: 'hold' }); break;
          case 'mode': this.mode = id as typeof this.mode; this.ghost = null; this.error = ''; this.look = null; break;
          case 'aim': { const t = this.unit(id); if (u && t) this.aimCharge(u, t); break; }
          case 'confirm': if (this.ghost) return this.send(this.ghost.action); break;
          case 'cancel': return this.cancel();
          case 'weapon': this.weapon = +id; break;
          case 'spell': this.spell = +id; this.picks = []; this.boost = 0; this.error = ''; {
            const a = this.unit(this.s.active!.unit)!, list = spellTargets(this.s, a, this.s.spells[a.owner][this.spell]);
            if (list.length === 1) this.picks = [list[0].id];
            break;
          }
          case 'pick': this.togglePick(id); break;
          case 'boost': this.boost = +id; break;
          case 'cast': return this.send({ t: 'cast', spell: this.spell, targets: this.picks, boost: this.boost });
          case 'dispel': return this.send({ t: 'dispel', n: +id });
          case 'mend': return this.send({ t: 'mend', unit: id });
          case 'fire': return this.send({ t: 'shoot', weapon: this.weapon, target: id });
          case 'end': return this.send({ t: 'end' });
          case 'pass': return this.send({ t: 'pass' });
          case 'reserve': if (u) return this.send({ t: 'reserve', unit: u.id }); break;
          case 'strike': return this.send({ t: 'strikeBack', yes: id === 'yes' });
          case 'stay': return this.send({ t: 'move', to: null });
        }
    }
    this.draw();
  }

  // ---- Drawing ----

  private draw() {
    this.drawBar();
    this.drawBoard();
    render(this.q('.prompt'), this.promptHtml());
    const u = this.unit(this.look ?? this.sel);
    render(this.q('.detail'), u ? unitCard(u.def, u, this.s.spells[u.owner]) : this.legendHtml());
    render(this.q('.tabs'), (['log', 'units'] as const).map(t =>
      `<button data-act="tab" data-id="${t}" aria-pressed="${this.tab === t}">${t === 'log' ? 'Battle log' : 'Units'}</button>`).join(''));
    const feed = this.q('.feed');
    render(feed, this.tab === 'log' ? this.logHtml() : this.rosterHtml());
    if (this.tab === 'log') feed.scrollTop = 0;
  }

  private q(sel: string) { return this.root.querySelector(sel)!; }

  private drawBar() {
    const s = this.s, [a, b] = score(s), who = actor(s);
    const side = (p: Player, n: number) => `<div class="side p${p} ${who === p && s.phase !== 'over' ? 'now' : ''}">
      <b>${num(n)}</b><span>${esc(s.names[p])}<small>${esc(s.teams[p])}</small></span></div>`;
    render(this.q('.bar'), `${side(0, a)}<div class="round">${s.round ? `Round ${num(s.round)} of ${ROUNDS}` : 'Setting up'}</div>${side(1, b)}
      <button class="quiet" data-act="quit">Leave</button>`);
  }

  private terrainSvg(t: Terrain): string {
    const x = num(t.x), y = num(t.y), w = num(t.hw), h = num(t.hh);
    const shape = (cls: string, k = 0) => t.round
      ? `<circle class="${cls}" cx="${x}" cy="${y}" r="${w - k}"/>`
      : `<rect class="${cls}" x="${x - w + k}" y="${y - h + k}" width="${2 * (w - k)}" height="${2 * (h - k)}" rx=".25"/>`;
    const info = Object.hasOwn(TERRAIN_INFO, t.kind) ? TERRAIN_INFO[t.kind] : null;
    if (!info) return '';
    let art = '';
    if (t.kind === 'block') art = shape('block') + shape('block-top', 0.28);
    else if (t.kind === 'woods') art = shape('woods') + [0, 1, 2, 3, 4, 5].map(i => {
      const a = i * 1.047 + x, r = w * 0.58;
      return `<circle class="cap" cx="${num(x + Math.cos(a) * r)}" cy="${num(y + Math.sin(a) * r)}" r="${num(0.45 + ((i * 7 + x) % 3) * 0.14)}"/>`;
    }).join('') + `<circle class="cap" cx="${x}" cy="${y}" r=".7"/>`;
    else if (t.kind === 'ruin') art = shape('ruin') + `<path class="wall" d="M${x - w} ${y + h * 0.3}V${y - h}H${x + w * 0.4}M${x + w} ${y - h * 0.2}V${y + h}H${x - w * 0.3}"/>`;
    else if (t.kind === 'high') art = shape(num(t.h) > 3 ? 'high tall' : 'high') + shape('high-top', 0.3)
      + `<text class="height" x="${x}" y="${y + 0.35}">${num(t.h)}"</text>`;
    else if (t.kind === 'rubble') art = shape('rubble');
    else art = shape('mines');
    return `<g><title>${info.name}${t.kind === 'high' ? ` ${num(t.h)}" high` : ''}: ${info.text}</title>${art}</g>`;
  }

  private reachOf(u: Unit): string {
    if (!this.mode || this.mode === 'charge') return '';
    return reach(this.s, u, moveOf(u, this.mode)).map(n => `M${n.x - 0.25} ${n.y - 0.25}h.5v.5h-.5z`).join('');
  }

  private drawBoard() {
    const s = this.s, by = actor(s), u = this.unit(this.sel);
    const zones = s.phase === 'deploy' || s.phase === 'scout' || s.phase === 'objectives';
    this.q('.zones').innerHTML = zones ? `<rect class="p1" width="48" height="12"/><rect class="p0" y="36" width="48" height="12"/>` : '';
    if (!this.q('.terrain').childElementCount) this.q('.terrain').innerHTML = s.terrain.map(t => this.terrainSvg(t)).join('');

    this.reachPath = this.mine && u && this.mode ? this.reachOf(u) : '';
    this.q('.reach').setAttribute('d', this.reachPath);

    this.q('.marks').innerHTML = s.objectives.map((o, i) => {
      const x = num(o.x), y = num(o.y);
      return `<g class="obj ${o.owner === null ? '' : `p${num(o.owner)}`}"><circle class="zone" cx="${x}" cy="${y}" r="3"/>
        <path d="M${x} ${y - 0.95}L${x + 0.95} ${y}L${x} ${y + 0.95}L${x - 0.95} ${y}Z"/><text x="${x}" y="${y + 0.32}">${i + 1}</text></g>`;
    }).join('');

    // Tokens are kept between draws so moves animate.
    const layer = this.q('.units') as SVGGElement;
    const live = new Set<string>();
    const act = s.active ? this.unit(s.active.unit) : null;
    const canHit = (t: Unit) => this.mine && act && s.active!.stage === 'shoot' && this.weapon >= 0 && canShoot(s, act, this.weapon, t);
    const canPick = act && s.active!.stage === 'cast' && this.spell >= 0 ? spellTargets(s, act, s.spells[act.owner][this.spell]).map(t => t.id) : [];
    for (const k of s.units) {
      if (k.status !== 'board') continue;
      const r = baseRadius(k.def);
      const words = k.def.name.trim().split(/\s+/);
      const tag = (words.length > 1 ? words[0][0] + words[1][0] : k.def.name.slice(0, 2)).toUpperCase();
      k.models.forEach((m, i) => {
        const key = `${k.id}/${i}`;
        live.add(key);
        let g = this.tokens.get(key);
        if (!g) {
          g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          this.tokens.set(key, g);
          layer.append(g);
        }
        const cls = ['tok', `p${num(k.owner)}`, k.activated ? 'done' : '', k.shaken ? 'shaken' : '',
          k.id === this.sel ? 'sel' : '', k.id === this.look || this.picks.includes(k.id) ? 'look' : '', canHit(k) || (this.mine && canPick.includes(k.id)) ? 'hit' : '',
          this.mine && s.phase === 'play' && !s.active && !s.pending.length && k.owner === by && !k.activated ? 'can' : ''].join(' ');
        g.setAttribute('class', cls);
        g.style.transform = `translate(${num(m.x)}px,${num(m.y)}px)`;
        const left = k.def.tough - m.w;
        g.innerHTML = `<title>${esc(k.def.name)}</title><circle class="halo" r="${r + 0.28}"/>
          ${k.owner === 0 ? `<circle class="base" r="${r}"/>` : `<circle class="base" r="${r}"/><circle class="inner" r="${r * 0.8}"/>`}
          <text style="font-size:${r * 0.95}px" y="${r * 0.33}">${esc(tag)}</text>
          ${k.def.tough > 1 ? `<g class="hp"><circle cx="${r * 0.8}" cy="${r * 0.8}" r=".36"/><text x="${r * 0.8}" y="${r * 0.8 + 0.19}">${num(left)}</text></g>` : ''}
          ${k.shaken && i === 0 ? `<text class="flag" y="${-r - 0.25}">Shaken</text>` : ''}`;
      });
    }
    for (const [k, g] of this.tokens) if (!live.has(k)) { g.remove(); this.tokens.delete(k); }

    let over = '';
    if (this.mine && act && s.active!.stage === 'shoot' && this.weapon >= 0) {
      const w = act.def.weapons[this.weapon], m = act.models[0];
      over += `<circle class="range" cx="${num(m.x)}" cy="${num(m.y)}" r="${num(w.range + baseRadius(act.def))}"/>`;
    }
    const g = this.ghost;
    if (g) {
      const pts = g.path?.pts;
      if (pts) over += `<path class="route" d="M${pts.map(p => `${num(p.x)} ${num(p.y)}`).join('L')}"/>`;
      if (g.action.t === 'objective') over += `<circle class="ghost" cx="${num(g.to.x)}" cy="${num(g.to.y)}" r="1"/><circle class="route" cx="${num(g.to.x)}" cy="${num(g.to.y)}" r="9"/>`;
      else {
        const mover = this.unit(s.pending[0]?.unit ?? this.sel);
        if (mover) {
          const a = mover.models[0];
          const spots = a ? mover.models.map(m => ({ x: g.to.x + m.x - a.x, y: g.to.y + m.y - a.y })) : formation(g.to, mover.def.models, baseRadius(mover.def));
          over += spots.map(p => `<circle class="ghost p${num(mover.owner)}" cx="${num(p.x)}" cy="${num(p.y)}" r="${baseRadius(mover.def)}"/>`).join('');
        }
      }
    }
    this.q('.over').innerHTML = over;
  }

  private promptHtml(): string {
    const s = this.s;
    const err = this.error ? `<p class="error" role="alert">${esc(this.error)}</p>` : '';
    if (s.phase === 'over') {
      const [a, b] = score(s);
      const w = s.winner;
      return `<h2>${w === 'draw' || w === null ? 'A draw' : `${esc(s.names[w])} wins`}</h2>
        <p>${this.ses.notice ? esc(this.ses.notice) : `${s.units.some(u => u.owner === 0 && u.status !== 'dead') && s.units.some(u => u.owner === 1 && u.status !== 'dead') ? '' : 'The enemy team was wiped out. '}Objectives held: ${a} to ${b}.`}</p>
        <div class="acts">${this.ses.rematch ? '<button class="main" data-act="rematch">Play again</button>' : this.ses.mode === 'guest' ? '<p>The host can start another game.</p>' : ''}
        <button data-act="quit">Back to menu</button></div>`;
    }
    if (this.ses.ended) return `<h2>Game ended</h2><p>${esc(this.ses.notice)}</p><div class="acts"><button class="main" data-act="quit">Back to menu</button></div>`;
    if (this.ses.notice) return `<h2>Please wait</h2><p>${esc(this.ses.notice)}</p>`;
    const by = actor(s), name = esc(s.names[by]);
    if (!this.mine) return `<h2>${name} is deciding</h2><p>Click any unit to see its card.</p>`;
    const you = this.ses.me === null ? `${name}: ` : '';
    const g = this.ghost;
    const confirm = g ? `<p class="note">${esc(g.note)}</p><div class="acts"><button class="main" data-act="confirm">Confirm</button><button data-act="cancel">Cancel</button></div>` : '';
    const head = (t: string, p: string) => `<h2 class="p${by}">${you}${you ? t : t[0].toUpperCase() + t.slice(1)}</h2><p>${p}</p>`;

    const pend = s.pending[0];
    if (pend) {
      const u = this.unit(pend.unit)!;
      if (pend.t === 'strikeBack') return head('strike back?', `${esc(u.def.name)} was charged. Striking back leaves it Fatigued, hitting only on 6s in melee for the rest of the round.`)
        + `<div class="acts"><button class="main" data-act="strike" data-id="yes">Strike back</button><button data-act="strike" data-id="no">Hold off</button></div>`;
      if (pend.t === 'dispel') {
        const x = s.spells[u.owner][pend.spell], max = Math.min(6, spare(s, u, by));
        const odds = (n: number) => Math.round(((7 - castNeed(u, pend.boost - n)) / 6) * 100);
        return head('resist the spell?', `${esc(u.def.name)} casts ${esc(x.name)} on ${pend.targets.map(id => esc(this.unit(id)?.def.name)).join(' and ')}. ${spellText(x)}. Each token you spend makes it harder.`)
          + `<div class="pick">${Array.from({ length: max + 1 }, (_, n) => `<button data-act="dispel" data-id="${n}">${n ? `Spend ${n}` : 'Let it through'} <small>${odds(n)}% to work</small></button>`).join('')}</div>`;
      }
      return head(pend.t === 'push' ? 'push the enemy' : pend.t === 'skirmish' ? 'hit and run' : 'consolidate', pend.t === 'push'
        ? `Click where to push ${esc(u.def.name)}, up to 2" away.` : `Click where ${esc(u.def.name)} should move, up to 3".`)
        + err + confirm + (g ? '' : '<div class="acts"><button data-act="stay">Leave it there</button></div>');
    }
    const u = this.unit(this.sel);
    if (s.phase === 'objectives') return head('place an objective', `Click the middle of the board. ${s.objectives.length} of ${num(s.objectivesTotal)} placed.`) + err + confirm;
    if (s.phase !== 'play') {
      const list = placeable(s, by);
      const t = { deploy: 'deploy a unit', scout: 'deploy a Scout', ambush: 'bring in an Ambush unit', over: '' }[s.phase as 'deploy'];
      return head(t, `Pick a unit, then click the board. ${this.whyNotDeploy()}`) + err
        + `<div class="pick">${list.map(k => `<button data-act="look" data-id="${esc(k.id)}" aria-pressed="${k.id === this.sel}">${esc(k.def.name)}</button>`).join('')}</div>`
        + (confirm || `<div class="acts">${s.phase === 'deploy' && u && (ambusher(u) || unitHas(u, 'Scout')) ? '<button data-act="reserve">Hold in reserve</button>' : ''}
          ${s.phase === 'deploy' ? '' : '<button data-act="pass">Not now</button>'}</div>`);
    }
    if (s.active?.stage === 'cast') return this.castHtml(head, err);
    if (s.active) return this.shootHtml(head, err);
    if (!u) return head('choose a unit', 'Click one of your highlighted units to activate it.') + err;
    if (u.shaken) return head('recover', `${esc(u.def.name)} is Shaken. It must spend this activation idle.`)
      + '<div class="acts"><button class="main" data-act="hold">Recover</button><button data-act="cancel">Pick another</button></div>';

    const stuck = unitHas(u, 'Immobile');
    const fights = u.def.weapons.some(isMelee) || val(u.def, 'Impact') > 0;
    const shoots = u.def.weapons.some((w, i) => isRanged(w) && !u.spent.includes(i));
    const mode = (m: 'advance' | 'rush' | 'charge', sub: string, off: boolean) =>
      `<button data-act="mode" data-id="${m}" aria-pressed="${this.mode === m}" ${off ? 'disabled' : ''}>${m[0].toUpperCase() + m.slice(1)} <small>${sub}</small></button>`;
    const menu = `<div class="modes"><button data-act="hold">Hold <small>${shoots ? 'stay and shoot' : 'stay put'}</small></button>
      ${mode('advance', `${moveOf(u, 'advance')}"${shoots ? ', then shoot' : ''}`, stuck)}
      ${mode('rush', `${moveOf(u, 'rush')}", no shooting`, stuck)}
      ${mode('charge', `${moveOf(u, 'charge')}", then fight`, stuck || !fights)}</div>`;
    let hint = 'Choose an action.';
    let targets = '';
    if (this.mode === 'charge') {
      const list = foesOf(s, u).filter(t => chargePath(s, u, t, moveOf(u, 'charge')));
      hint = list.length ? 'Choose who to charge.' : 'Nobody is within charge reach.';
      targets = `<div class="pick">${list.map(t => {
        const w = u.def.weapons.reduce((a, x) => a + (isMelee(x) ? expected(s, u, x, carriers(u, x), t, { melee: true, charging: true, hold: false }) : 0), 0);
        return `<button data-act="aim" data-id="${esc(t.id)}">${esc(t.def.name)} <small>about ${w.toFixed(1)} wounds</small></button>`;
      }).join('')}</div>`;
    } else if (this.mode) hint = 'Click a shaded spot to move there.';
    return head(esc(u.def.name), hint) + menu + err + targets + confirm;
  }

  private castHtml(head: (t: string, p: string) => string, err: string): string {
    const s = this.s, u = this.unit(s.active!.unit)!, list = s.spells[u.owner], x = list[this.spell];
    const mend = mendable(s, u);
    const next = s.active!.foe ? 'Go on to melee' : s.active!.action === 'rush' && !unitHas(u, 'Quick Shot') ? 'End activation' : 'Go on to shooting';
    const spells = list.map((k, i) => `<button data-act="spell" data-id="${i}" aria-pressed="${i === this.spell}" ${canCast(s, u, i) ? '' : 'disabled'}>${esc(k.name)}
      <small>${s.active!.cast.includes(i) ? 'already tried' : k.cost > u.tokens ? `needs ${num(k.cost)} tokens` : canCast(s, u, i) ? `${num(k.cost)} token${k.cost > 1 ? 's' : ''}` : 'no target'}</small></button>`).join('');
    let aim = '';
    if (x) {
      const extra = Math.min(3, spare(s, u, u.owner) - x.cost);
      aim = `<p class="note">${spellText(x)}</p><div class="pick">${spellTargets(s, u, x).map(t =>
        `<button data-act="pick" data-id="${esc(t.id)}" aria-pressed="${this.picks.includes(t.id)}">${esc(t.def.name)} <small>${woundsLeft(t)} wounds left</small></button>`).join('')}</div>
        ${extra > 0 ? `<p>Spend extra tokens for better odds:</p><div class="pick">${Array.from({ length: extra + 1 }, (_, n) =>
        `<button data-act="boost" data-id="${n}" aria-pressed="${n === this.boost}">${n ? `${n} extra` : 'None'}</button>`).join('')}</div>` : ''}
        <div class="acts"><button class="main" data-act="cast" ${this.picks.length ? '' : 'disabled'}>Cast, ${Math.round(((7 - castNeed(u, this.boost)) / 6) * 100)}%</button></div>`;
    }
    const caster = unitHas(u, 'Caster');
    return head(caster ? `cast with ${esc(u.def.name)}` : 'heal a friend', caster ? `${num(u.tokens)} spell token${u.tokens === 1 ? '' : 's'} left. Unspent tokens carry over, up to 6.` : 'Restores up to 3 wounds.')
      + (caster ? `<div class="pick">${spells}</div>` : '') + err + aim
      + (mend.length ? `<div class="pick">${mend.map(t => `<button data-act="mend" data-id="${esc(t.id)}">Heal ${esc(t.def.name)}</button>`).join('')}</div>` : '')
      + `<div class="acts"><button data-act="end">${next}</button></div>`;
  }

  private shootHtml(head: (t: string, p: string) => string, err: string): string {
    const s = this.s, a = s.active!, u = this.unit(a.unit)!, hold = a.action === 'hold';
    const foes = foesOf(s, u);
    const guns = u.def.weapons.map((w, i) => ({ w, i })).filter(e => isRanged(e.w));
    const w = u.def.weapons[this.weapon];
    const targets = w ? foes.filter(t => canShoot(s, u, this.weapon, t)).map(t => {
      const n = shooters(s, u, w, t, hold), e = expected(s, u, w, n, t, { melee: false, charging: false, hold });
      return `<button data-act="fire" data-id="${esc(t.id)}">${esc(t.def.name)}
        <small>about ${e.toFixed(1)} of ${woundsLeft(t)} wounds${inCover(s, u, t, w, hold) ? ', in cover' : ''}</small></button>`;
    }).join('') : '';
    return head(`shoot with ${esc(u.def.name)}`, 'Pick a weapon, then a target. Up to two targets.')
      + `<div class="pick guns">${guns.map(({ w: x, i }) => {
        const ok = foes.some(t => canShoot(s, u, i, t));
        return `<button data-act="weapon" data-id="${i}" aria-pressed="${i === this.weapon}" ${ok ? '' : 'disabled'}>${esc(x.name)}
          <small>${a.fired.includes(i) ? 'fired' : ok ? `${num(x.range)}"${has(x, 'Limited') ? ', once per game' : ''}` : 'no target'}</small></button>`;
      }).join('')}</div>${err}<div class="pick targets">${targets}</div>
      <div class="acts"><button data-act="end">End activation</button></div>`;
  }

  private legendHtml(): string {
    const kinds = [...new Set(this.s.terrain.map(t => t.kind))].filter(k => Object.hasOwn(TERRAIN_INFO, k));
    return `<ul class="legend">${kinds.map(k => {
      const o = { block: '<rect class="block" width="2" height="2" rx=".2"/><rect class="block-top" x=".3" y=".3" width="1.4" height="1.4"/>',
        woods: '<circle class="woods" cx="1" cy="1" r="1"/><circle class="cap" cx="1" cy="1" r=".5"/>',
        ruin: '<rect class="ruin" width="2" height="2"/><path class="wall" d="M0 1.6V0h1.4"/>',
        rubble: '<rect class="rubble" width="2" height="2"/>', mines: '<circle class="mines" cx="1" cy="1" r="1"/>', high: '<rect class="high" width="2" height="2" rx=".1"/>' }[k];
      return `<li><svg viewBox="-.1 -.1 2.2 2.2" aria-hidden="true">${o}</svg><b>${TERRAIN_INFO[k].name}</b> ${TERRAIN_INFO[k].text}</li>`;
    }).join('')}</ul>`;
  }

  private logHtml(): string {
    const line = (l: LogEntry) => {
      const p = l.p === 0 || l.p === 1 ? `p${l.p}` : '';
      if (l.k === 'head') return `<li class="round-head">${esc(l.text)}</li>`;
      const dice = (l.dice ?? []).slice(0, 40).map(d =>
        `<i class="${l.need !== undefined ? (d >= l.need ? 'ok' : 'no') : ''}">${num(d)}</i>`).join('');
      return `<li class="${p} ${l.k === 'bad' ? 'bad' : ''}">${esc(l.text)}${dice ? `<span class="dice">${dice}</span>` : ''}</li>`;
    };
    return `<ol class="log">${[...this.s.log].reverse().map(line).join('')}</ol>`;
  }

  private rosterHtml(): string {
    const list = (p: Player) => `<h3 class="p${p}">${esc(this.s.teams[p])}</h3><div class="roster">${this.s.units.filter(u => u.owner === p).map(u => {
      const st = u.status === 'dead' ? 'destroyed' : u.status === 'reserve' ? 'reserve' : u.status === 'waiting' ? 'not deployed'
        : [u.shaken ? 'shaken' : '', u.activated ? 'activated' : 'ready'].filter(Boolean).join(', ');
      return `<button data-act="look" data-id="${esc(u.id)}" class="${u.status === 'dead' ? 'dead' : ''}">${esc(u.def.name)} <small>${st}</small></button>`;
    }).join('')}</div>`;
    const first = this.ses.me ?? 0;
    return list(first) + list(other(first));
  }
}
