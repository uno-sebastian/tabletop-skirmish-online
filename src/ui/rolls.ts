import type { GameState, LogEntry, Player, Pt, Unit } from '../engine/types';
import { arrived, chargePath, enterPath, pathTo, sameRoom, standing, type Path } from '../engine/movement';
import { mayDo, moveLeft } from '../engine/game';

/** Log lines in `next` that `prev` doesn't have. The log is cut to 250 lines, so its length says nothing. */
export function newLines(prev: GameState, next: GameState): LogEntry[] {
  const a = prev.log, b = next.log, same = (x: LogEntry, y: LogEntry) => x.text === y.text && x.k === y.k && String(x.dice) === String(y.dice);
  for (let n = 0; n <= b.length; n++) {
    let ok = true;
    for (let i = 1; ok && i <= Math.min(a.length, b.length - n); i++) ok = same(a[a.length - i], b[b.length - n - i]);
    if (ok) return b.slice(b.length - n);
  }
  return b;
}

/** What a roll is for, with the outcome taken out of the log line, to show while the dice are still in the air. */
export const why = (text: string) => text
  .replace(/, \d+ hits?$/, '').replace(/: \d+ wounds? through$/, '').replace(/ (passes|fails) morale$/, ' tests morale')
  .replace(/ and (recovers|falls|holds firm)$/, '').replace(/ ignores \d+$/, ' tries to ignore wounds').replace(/ is unpredictable: .*$/, ' is unpredictable')
  .replace(/^(Number of objectives, D3\+2): \d$/, '$1').replace(/, which fizzles$/, '').replace(/ activates \d units?( in a row)?$/, ' rolls for how many units it activates');

/**
 * How a line fits into a fight: `start` opens a new exchange, `answer` is rolled against the lines before it,
 * and `other` has nothing to do with them.
 */
export function part(text: string): 'start' | 'answer' | 'other' {
  if (/ blocks( \(cover\))?: \d+ wounds? through$/.test(text) || / ignores \d+$/.test(text)) return 'answer';
  return strikes(text) || / casts | rolls for 6s$| retaliates with \d+ hits$| falls \d+"$| crosses dangerous ground$| will not retreat$/.test(text) ? 'start' : 'other';
}
export const strikes = (text: string) => /, \d+ hits?$| ravages /.test(text);

/** `prev` with units moved to where `next` has them, but no losses yet. Shown while the dice decide. `put` places one unit elsewhere. */
export function moved(prev: GameState, next: GameState, put?: { unit: string; to: Pt } & Pick<Path, 'into' | 'floor' | 'lanes'>): GameState {
  return {
    ...prev,
    units: prev.units.map(u => {
      const n = next.units.find(x => x.id === u.id), a = u.models[0], b = put?.unit === u.id ? put.to : n?.models[0], at = put?.unit === u.id ? { inside: put.into, floor: put.floor } : n ?? {};
      if (!a || !b || (a.x === b.x && a.y === b.y && sameRoom(u, at))) return u;
      if (put?.unit === u.id) return put.lanes ? arrived(u, put) : standing(prev, u, b, at.inside, at.floor);
      // Losses are taken from the end, and the others stand where they are, also if they had to squeeze in.
      const there = standing(prev, u, b, at.inside, at.floor);
      return { ...there, models: there.models.map((m, i) => (n?.models[i] ? { ...m, x: n.models[i].x, y: n.models[i].y } : m)) };
    }),
  };
}

const near = (list: Unit[], next: GameState) => list.find(u => u.id === next.active?.unit)
  ?? list.find(u => { const k = next.units.find(k => k.id === u.id), n = k?.models[0]; return !k || !n || n.x !== u.models[0].x || n.y !== u.models[0].y || !sameRoom(u, k); }) ?? list[0];

/** The activation that `next` begins, if its unit moves, or the part of its move that it makes to cast a spell. The log is the only record of what a finished activation did. */
function setOff(prev: GameState, next: GameState, lines: LogEntry[]) {
  if (prev.phase !== 'play' || prev.active || prev.pending.length) return null;
  for (const l of lines) {
    const list = prev.units.filter(u => u.owner === l.p && u.status === 'board' && !u.activated && l.text.startsWith(u.def.name) && /^ (advances |rushes |charges |moves \d)/.test(l.text.slice(u.def.name.length)));
    if (!list.length) continue;
    const unit = near(list, next), rest = l.text.slice(unit.def.name.length + 1), kind = rest.startsWith('charges') ? 'charge' as const : rest.startsWith('rushes') || (rest.startsWith('moves') && mayDo(prev, unit, 'rush')) ? 'rush' as const : 'advance' as const;
    const foes = kind === 'charge' ? prev.units.filter(t => t.owner !== unit.owner && t.status === 'board' && rest === `charges ${t.def.name}`) : [];
    return { unit, kind, foe: foes.find(t => t.id === next.active?.foe) ?? foes[0] ?? null };
  }
  return null;
}

/** The route a unit takes in this step, for walking it there. `plan` is the route if this browser's player chose it. */
export function journey(prev: GameState, next: GameState, plan: { unit: string; path: Path } | null): { unit: Unit; path: Path } | null {
  const lines = newLines(prev, next), go = setOff(prev, next, lines);
  if (!go) return null;
  const { unit, kind, foe } = go, then = next.units.find(u => u.id === unit.id), end = then?.models[0];
  if (plan?.unit === unit.id) return { unit, path: plan.path };
  // Where a failed jump was headed is not known, and neither is where a dead unit stood.
  if (!end || lines.some(l => l.text === `${unit.def.name} jumps and falls`)) return null;
  // A move to cast a spell doesn't say what limit it had, only how long it was. The limit decides which way round it goes.
  const len = lines.map(l => l.text.startsWith(`${unit.def.name} moves `) ? parseFloat(l.text.slice(unit.def.name.length + 7)) : NaN).find(n => n >= 0);
  const way = (k: 'advance' | 'rush') => then?.inside !== undefined ? enterPath(prev, unit, then.inside, moveLeft(prev, unit, k), then.floor, end) : pathTo(prev, unit, end, moveLeft(prev, unit, k));
  const near = len === undefined || !mayDo(prev, unit, 'advance') ? null : way('advance');
  const path = near && Math.abs(near.len - len!) < 0.06 ? near : kind === 'charge' ? foe && chargePath(prev, unit, foe, moveLeft(prev, unit, 'charge')) : way(kind);
  return path ? { unit, path } : null;
}

export interface Clash { kind: 'ranged' | 'melee'; a: Unit; b: Unit; /** The first roll of the fight. */ line: LogEntry }
/** Who attacks whom in this step. */
export function duel(prev: GameState, next: GameState): Clash | null {
  const pend = prev.pending[0];
  const lines = newLines(prev, next), line = lines.find(l => l.dice?.length && strikes(l.text)), go = setOff(prev, next, lines);
  if (!line) return null;
  const find = (id?: string | null) => prev.units.find(u => u.id === id) ?? null;
  if (pend?.t === 'strikeBack') {
    const x = find(prev.active?.unit), y = find(prev.active?.foe);
    return x && y ? (line.p === x.owner ? { kind: 'melee', a: x, b: y, line } : { kind: 'melee', a: y, b: x, line }) : null;
  }
  if (pend && pend.t !== 'dispel') return null;
  const a = find(prev.active?.unit) ?? go?.unit ?? null, foe = find(prev.active?.foe) ?? go?.foe ?? null;
  if (!a) return null;
  if (foe) return { kind: 'melee', a, b: foe, line };
  const b = prev.units.filter(t => t.owner !== a.owner && t.status === 'board' && line.text.startsWith(`${a.def.name}: `) && line.text.includes(` at ${t.def.name}, `));
  const t = b.find(k => k.id === next.active?.targets.at(-1)) ?? b[0];
  return t ? { kind: 'ranged', a, b: t, line } : null;
}
/** A fight that starts in this step. Later shots at the same target and striking back belong to the same fight. */
export function clash(prev: GameState, next: GameState): Clash | null {
  const d = duel(prev, next);
  return !d || prev.pending[0]?.t === 'strikeBack' || (d.kind === 'ranged' && prev.active?.targets.includes(d.b.id)) ? null : d;
}

/** Which block dice let a wound through. Hits of mixed AP have no single number to beat, so then the log's count goes to the lowest dice. */
export function broken(dice: number[], need: number | undefined, text: string): boolean[] {
  if (need) return dice.map(d => d < need);
  const n = Number(/: (\d+) wounds? through$/.exec(text)?.[1] ?? 0), low = new Set(dice.map((d, i) => [d, i]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]));
  return dice.map((_, i) => low.has(i));
}

/** How those that didn't run away were lost in this step: in a melee or not. Null if everyone ran. */
export function fate(prev: GameState, next: GameState, f: Fall): 'cut' | 'break' | null {
  if (f.losses.every(l => l.ran)) return null;
  const d = duel(prev, next);
  return (d ? d.kind === 'melee' : newLines(prev, next).some(l => / ravages | retaliates with /.test(l.text))) ? 'cut' : 'break';
}

/** Miniatures taken off the table from one unit. */
export interface Loss { unit: Unit; models: number; left: number; /** The unit ran away. */ ran: boolean }
export interface Fall { owner: Player; losses: Loss[]; /** Whole units were lost, and they ran instead of being killed. */ fled: boolean }
/** An Easter egg: about one loss in this many comes with a famous scream. */
export const RARE = 50;
/**
 * Is this loss one of those? It is worked out from what happened, so that both screens of an online game agree without having to ask
 * each other. It is only for show, and has nothing to do with the game's dice.
 */
export function screams(next: GameState, f: Fall): boolean {
  let h = 2166136261;
  for (const c of JSON.stringify([next.seq, f.losses.map(l => [l.unit.id, l.left]), next.log.slice(-40).map(l => [l.text, l.dice])])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % RARE === 0;
}
/** Every miniature lost in this step, by side. */
export function fallen(prev: GameState, next: GameState): Fall[] {
  const lines = newLines(prev, next);
  return ([0, 1] as Player[]).flatMap(owner => {
    const losses = prev.units.flatMap((unit): Loss[] => {
      const now = next.units.find(n => n.id === unit.id);
      if (unit.owner !== owner || unit.status === 'dead' || !now) return [];
      const left = now.status === 'dead' ? 0 : now.models.length;
      // Units still off the table have no models yet.
      if (now.status === 'dead') return [{ unit, models: unit.models.length || unit.def.models, left, ran: lines.some(k => k.p === owner && k.text === `${unit.def.name} routs`) }];
      return unit.status === 'board' && left < unit.models.length ? [{ unit, models: unit.models.length - left, left, ran: false }] : [];
    // Destroyed units first.
    }).sort((a, b) => +(a.left > 0) - +(b.left > 0));
    const gone = losses.filter(l => !l.left);
    return losses.length ? [{ owner, losses, fled: gone.length > 0 && gone.every(l => l.ran) }] : [];
  });
}
