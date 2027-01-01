import type { GameState, LogEntry, Player, Spell, Unit } from '../engine/types';
import { BOONS, RULES, ruleText, unitHas } from '../engine/rules';
import { duel, newLines } from './rolls';

/**
 * Spells and special rules, told in plain words. `featsOf` finds them in a step, and `viewOf` tells one from only those of
 * its log lines whose dice have landed, so that nothing on screen can give away the rest.
 */

export interface Feat {
  kind: 'spell' | 'heal' | 'rule';
  /** What the spell or the rule is called. */
  name: string;
  p: Player;
  by: Unit;
  /** Who it is aimed at. That is known before the dice are thrown. */
  on: Unit[];
  /** Its lines of the log, in order. */
  lines: LogEntry[];
  spell?: Spell;
  /** For an attack spell: what each line did, and to whom. That may be a neighbour of the target. */
  struck?: Map<LogEntry, Struck>;
  /** Its owner has just chosen to do this, so only the others need to be told. */
  chosen?: boolean;
}
interface Struck { unit: Unit; m: RegExpExecArray; what: 'block' | 'ignore' | 'take' | 'dead' }
export type Tone = 'wait' | 'good' | 'bad' | 'dull';
/** A short word above a unit on the table. */
export interface Sign { text: string; tone: Tone }
export interface View {
  feat: Feat;
  /** What sort of thing this is, and what it is meant to do. */
  sort: string; about: string;
  /** How it went so far. */
  verdict: string; tone: Tone;
  notes: string[];
  facts: { unit: Unit; text: string }[];
  signs: Map<string, Sign>;
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** The unit that a line begins with, if the rest of the line is `rest`. Of names that begin alike the longest counts. */
function lead(units: Unit[], l: LogEntry, rest: RegExp, p = l.p): { unit: Unit; m: RegExpExecArray } | null {
  const fits = units.flatMap(unit => {
    const m = (p === undefined || unit.owner === p) && l.text.startsWith(`${unit.def.name} `) ? rest.exec(l.text.slice(unit.def.name.length + 1)) : null;
    return m ? [{ unit, m }] : [];
  });
  return fits.sort((a, b) => b.unit.def.name.length - a.unit.def.name.length)[0] ?? null;
}

const CAST = /^casts (.+?)(, which fizzles)?$/, IGNORE = /^ignores (\d+)$/, GETS = /^gets (.+) for its next use$/;
const BLOCK = /^blocks(?: \(cover\))?: (\d+) wounds? through$/, TAKE = /^takes (\d+) wounds?$/, DEAD = /^destroyed$/;
const TOKENS = / spends \d+ to resist$|^\d+ extra tokens? behind /;

const strike = (units: Unit[], l: LogEntry): Struck | null => {
  for (const [what, rest] of [['block', BLOCK], ['ignore', IGNORE], ['take', TAKE], ['dead', DEAD]] as const) { const hit = lead(units, l, rest); if (hit) return { ...hit, what }; }
  return null;
};

/** Which rule it was that ignored a wound, by the roll it needs. */
const shield = (u: Unit, need?: number) => (need === 5 ? 'Regeneration' : need === 6 && unitHas(u, 'Protected') ? 'Protected' : 'Spell Resistance');
const which = (u: Unit, ...names: string[]) => names.find(n => unitHas(u, n)) ?? names[0];

/** Rules that take a single line. `foe` is about the other unit in the melee, `on` finds the target by its name. */
const RULE_LINES: { rest: RegExp; name: (u: Unit) => string; foe?: boolean; on?: boolean; chosen?: boolean }[] = [
  { rest: /^is unpredictable: /, name: u => which(u, 'Unpredictable', 'Unpredictable Fighter', 'Unpredictable Shooter') },
  { rest: /^slams in, \d+ hits$/, name: () => 'Impact', foe: true },
  { rest: /^ravages (.+)$/, name: () => 'Ravage', on: true },
  { rest: /^retaliates with \d+ hits$/, name: () => 'Retaliate', foe: true },
  { rest: /^counters$/, name: () => 'Counter', foe: true },
  { rest: /^is Fearless( and holds firm)?$/, name: () => 'Fearless' },
  { rest: /^is Steadfast( and recovers)?$/, name: () => 'Steadfast' },
  { rest: /^will not retreat$/, name: () => 'No Retreat' },
  { rest: /^slips away$/, name: u => which(u, 'Hit & Run', 'Hit & Run Fighter', 'Hit & Run Shooter'), chosen: true },
  { rest: /^bounds up to \d+"$/, name: u => which(u, 'Bounding', 'Nimble') },
  { rest: /^teleports$/, name: () => 'Teleport', chosen: true },
  { rest: /^arrives from ambush$/, name: u => which(u, 'Ambush', 'Infiltrate'), chosen: true },
];

/** Every spell and special rule that comes up between two states, in order. */
export function featsOf(prev: GameState, next: GameState): Feat[] {
  const lines = newLines(prev, next), units = prev.units, war = duel(prev, next), out: Feat[] = [];
  /** Tokens spent on the spell that follows. */
  let tokens: LogEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (TOKENS.test(l.text)) { tokens.push(l); continue; }
    if (l.p !== 0 && l.p !== 1) continue;
    const cast = lead(units, l, CAST);
    if (cast) {
      const x = prev.spells[l.p].find(k => k.name === cast.m[1]), mine = [...tokens, l], struck = new Map<LogEntry, Struck>(), ids = Array.isArray(l.on) ? l.on : [];
      const more = (k: LogEntry) => {
        if (x?.kind !== 'hits') return ids.some(id => k.text.startsWith(`${units.find(u => u.id === id)?.def.name} gets `));
        const hit = strike(units, k);
        if (hit) struck.set(k, hit);
        return !!hit || k.text === `${x.name} rolls for 6s`;
      };
      if (!cast.m[2]) while (i + 1 < lines.length && more(lines[i + 1])) mine.push(lines[++i]);
      tokens = [];
      out.push({ kind: 'spell', name: cast.m[1], p: l.p, by: cast.unit, on: ids.flatMap(id => units.find(u => u.id === id) ?? []), lines: mine, spell: x, struck });
      continue;
    }
    const heal = lead(units, l, /^heals (\d+) on (.+)$/);
    if (heal) { out.push({ kind: 'heal', name: 'Mend', p: l.p, by: heal.unit, on: units.filter(u => u.owner === l.p && u.def.name === heal.m[2]).slice(0, 1), lines: [l] }); continue; }
    const save = lead(units, l, IGNORE);
    if (save) {
      // Each wound is rolled for on its own, but it is one story.
      const mine = [l];
      while (i + 1 < lines.length && lines[i + 1].p === l.p && lead(units, lines[i + 1], IGNORE)?.unit === save.unit) mine.push(lines[++i]);
      out.push({ kind: 'rule', name: [...new Set(mine.map(k => shield(save.unit, k.need)))].join(' and '), p: l.p, by: save.unit, on: [], lines: mine });
      continue;
    }
    for (const r of RULE_LINES) {
      const hit = lead(units, l, r.rest);
      if (!hit) continue;
      const foe = r.foe && war ? (war.a.id === hit.unit.id ? war.b : war.a) : r.on ? units.find(u => u.owner !== l.p && u.def.name === hit.m[1]) : null;
      out.push({ kind: 'rule', name: r.name(hit.unit), p: l.p, by: hit.unit, on: foe ? [foe] : [], lines: [l], chosen: r.chosen });
      break;
    }
  }
  return out;
}

const ruleSays = (n: string) => (Object.hasOwn(RULES, n) ? RULES[n].text : n);
const WHEN = { attack: 'its next attack', defend: 'the next attack against it', move: 'its next move', morale: 'its next morale test' };
const lasts = (n: string) => (Object.hasOwn(BOONS, n) ? WHEN[BOONS[n]] : 'its next use');
const SORT = { hits: 'Attack spell', bless: 'Blessing', curse: 'Curse' };

/** What an attack spell has done to one unit. */
interface Harm { unit: Unit; hits: number; through: number; ignored: number; by: Set<string>; wounds: number; dead: boolean }
function harmText(h: Harm): string {
  const stopped = Math.max(0, h.hits - h.through), parts = [
    stopped && h.through ? `blocks ${stopped} of ${count(h.hits, 'hit')}` : '',
    h.ignored ? `${[...h.by].join(' and ')} stops ${count(h.ignored, 'wound')}` : '',
  ].filter(Boolean).join(', ');
  const main = h.dead ? 'Destroyed' : h.wounds ? `Takes ${count(h.wounds, 'wound')}` : !h.through ? (h.hits === 1 ? 'Blocks the hit' : `Blocks all ${h.hits} hits`)
    : h.ignored >= h.through ? 'Unharmed' : `${count(h.through, 'wound')} ${h.through === 1 ? 'gets' : 'get'} through`;
  return parts ? `${main}: ${parts}` : main;
}

function spellView(f: Feat, told: LogEntry[]): View {
  const x = f.spell, cast = f.lines.find(l => l.dice && l.on) ?? f.lines[f.lines.length - 1], landed = told.includes(cast), fizzled = landed && cast.text.endsWith(', which fizzles');
  const signs = new Map<string, Sign>(), facts: View['facts'] = [], all = [...f.on, f.by], notes = f.lines.filter(l => TOKENS.test(l.text)).map(l => l.text);
  for (const t of f.on) signs.set(t.id, fizzled ? { text: 'No effect', tone: 'dull' } : { text: 'Target', tone: 'wait' });
  // A unit can bless itself, and then what it gets matters more than that it is casting.
  if (!signs.has(f.by.id)) signs.set(f.by.id, !landed ? { text: 'Casting', tone: 'wait' } : fizzled ? { text: 'Fizzled', tone: 'dull' } : { text: 'Cast', tone: 'good' });
  const harms = new Map<string, Harm>();
  for (const l of landed ? told : []) {
    const gets = l !== cast && x && x.kind !== 'hits' ? all.find(u => l.text.startsWith(`${u.def.name} gets `) && GETS.test(l.text.slice(u.def.name.length + 1))) : null;
    if (gets) {
      facts.push({ unit: gets, text: `${x!.gives}. ${ruleSays(x!.gives)} Lasts for ${lasts(x!.gives)}.` });
      signs.set(gets.id, { text: x!.gives, tone: x!.kind === 'bless' ? 'good' : 'bad' });
      continue;
    }
    if (x?.kind !== 'hits' || l === cast) continue;
    const struck = f.struck?.get(l);
    if (!struck) continue;
    const { unit, m, what } = struck, h = harms.get(unit.id) ?? { unit, hits: 0, through: 0, ignored: 0, by: new Set<string>(), wounds: 0, dead: false };
    harms.set(unit.id, h);
    if (what === 'block') { h.hits += l.dice?.length ?? 0; h.through += +m[1]; }
    else if (what === 'ignore') { if (+m[1]) { h.ignored += +m[1]; h.by.add(shield(unit, l.need)); } }
    else if (what === 'take') h.wounds += +m[1];
    else h.dead = true;
  }
  for (const h of harms.values()) {
    facts.push({ unit: h.unit, text: harmText(h) });
    signs.set(h.unit.id, h.dead ? { text: 'Destroyed', tone: 'bad' } : h.wounds ? { text: count(h.wounds, 'wound'), tone: 'bad' }
      : !h.through ? { text: 'Blocked', tone: 'good' } : h.ignored >= h.through ? { text: 'Unharmed', tone: 'good' } : { text: 'Hit', tone: 'bad' });
  }
  const about = !x ? '' : x.kind === 'hits' ? `${count(x.hits, 'hit')}${f.on.length > 1 ? ' on each' : ''}${x.rules.length ? ` with ${x.rules.map(ruleText).join(', ')}` : ''}.` : `${x.gives}: ${ruleSays(x.gives)}`;
  return {
    feat: f, sort: x ? SORT[x.kind] : 'Spell', about: landed && !fizzled && facts.length ? '' : about, notes, facts, signs,
    verdict: !landed ? `Needs ${cast.need ?? 4}+ to work` : fizzled ? 'It fizzles. Nothing happens.' : 'It works!', tone: !landed ? 'wait' : fizzled ? 'dull' : 'good',
  };
}

function ruleSaid(f: Feat, told: LogEntry[]): { text: string; sign: string; tone: Tone } {
  const l = told[told.length - 1], t = l.text, foe = f.on[0]?.def.name ?? 'the enemy', n = Number(/ (?:with|in,) (\d+) hits$/.exec(t)?.[1] ?? 0);
  if (/ is unpredictable: /.test(t)) return t.endsWith('to hit') ? { text: 'It attacks with +1 to hit this time.', sign: '+1 to hit', tone: 'good' } : { text: 'Its attacks are harder to block this time: AP(+1).', sign: 'AP(+1)', tone: 'good' };
  if (/ slams in, /.test(t)) return { text: n ? `Slams into ${foe} for ${count(n, 'hit')}.` : `Charges in, but slams into nobody.`, sign: n ? count(n, 'hit') : 'Missed', tone: n ? 'good' : 'dull' };
  if (/ retaliates with /.test(t)) return { text: `Hurts ${foe} back with ${count(n, 'hit')}.`, sign: count(n, 'hit'), tone: 'good' };
  if (/ ravages /.test(t)) { const w = (l.dice ?? []).filter(d => d === 6).length; return w ? { text: `Tears into ${foe} for ${count(w, 'wound')}.`, sign: count(w, 'wound'), tone: 'good' } : { text: `Claws at ${foe}, but does no harm.`, sign: 'No harm', tone: 'dull' }; }
  if (t.endsWith(' counters')) return { text: `Strikes before ${foe} can.`, sign: 'Strikes first', tone: 'good' };
  if (/ is Fearless/.test(t)) return t.endsWith('firm') ? { text: 'Failed its morale test, but holds firm after all.', sign: 'Holds firm', tone: 'good' } : { text: 'Tried to hold firm, but could not.', sign: 'Lost its nerve', tone: 'bad' };
  if (/ is Steadfast/.test(t)) return t.endsWith('recovers') ? { text: 'Pulls itself together. It is no longer Shaken.', sign: 'Recovered', tone: 'good' } : { text: 'Could not pull itself together. It stays Shaken.', sign: 'Still Shaken', tone: 'bad' };
  if (t.endsWith(' will not retreat')) { const w = (l.dice ?? []).filter(d => d <= 3).length; return w ? { text: `Failed its morale test, but stays. It costs ${count(w, 'wound')}.`, sign: count(w, 'wound'), tone: 'bad' } : { text: 'Failed its morale test, but stays, and is unharmed.', sign: 'Stays', tone: 'good' }; }
  if (t.endsWith(' slips away')) return { text: 'Moves off after the fight.', sign: 'Slips away', tone: 'good' };
  const first = / bounds up to (\d+)"$/.exec(t);
  if (first) return { text: `Moves up to ${first[1]}" before it acts.`, sign: `${first[1]}"`, tone: 'good' };
  if (t.endsWith(' teleports')) return { text: 'Vanishes, and appears somewhere else.', sign: 'Teleports', tone: 'good' };
  if (t.endsWith(' arrives from ambush')) return { text: 'Comes out of hiding.', sign: 'Ambush', tone: 'good' };
  // Wounds ignored. With two such rules, the second only rolls for what the first let through.
  const all = told.filter(k => k.need === told[0].need).reduce((a, k) => a + (k.dice?.length ?? 0), 0), saved = told.reduce((a, k) => a + Number(/ ignores (\d+)$/.exec(k.text)?.[1] ?? 0), 0);
  return saved ? { text: all === 1 ? 'Ignores the wound.' : `Ignores ${saved} of ${count(all, 'wound')}.`, sign: `Ignores ${saved}`, tone: 'good' } : { text: all === 1 ? 'Could not ignore the wound.' : `Could not ignore any of ${count(all, 'wound')}.`, sign: 'Wounded', tone: 'bad' };
}

/** Tells a spell or rule from the first `n` of its lines. For a spell `n` can be 0: then it is only announced. */
export function viewOf(f: Feat, n = f.lines.length): View {
  const told = f.lines.slice(0, n);
  if (f.kind === 'spell') return spellView(f, told);
  if (f.kind === 'heal') {
    const back = Number(/ heals (\d+) on /.exec(f.lines[0].text)?.[1] ?? 0), signs = new Map<string, Sign>([[f.by.id, { text: 'Healing', tone: 'good' }]]);
    for (const t of f.on) signs.set(t.id, { text: `+${count(back, 'wound')}`, tone: 'good' });
    return { feat: f, sort: 'Healing', about: '', notes: [], verdict: 'It works!', tone: 'good', facts: f.on.map(unit => ({ unit, text: `Gets ${count(back, 'wound')} back.` })), signs };
  }
  const said = ruleSaid(f, told), signs = new Map<string, Sign>();
  for (const t of f.on) signs.set(t.id, { text: 'Target', tone: 'wait' });
  signs.set(f.by.id, { text: said.sign, tone: said.tone });
  return { feat: f, sort: 'Special rule', about: '', notes: [], verdict: said.text, tone: said.tone, facts: [], signs };
}
/** How the feats of one step are shared out when they are all told at once: a spell on its own, rules together. */
export function deal(feats: Feat[]): View[][] {
  const out: View[][] = [];
  for (const f of feats) {
    const last = out[out.length - 1];
    if (f.kind === 'rule' && last?.[0].feat.kind === 'rule' && last.length < ROWS) last.push(viewOf(f)); else out.push([viewOf(f)]);
  }
  return out;
}
/** The most rules told at once. */
export const ROWS = 4;

/** How long a call-out stays once all is told, in milliseconds. */
export function readingTime(views: View[]): number {
  const words = views.flatMap(v => [v.feat.name, v.feat.by.def.name, v.about, v.verdict, ...v.notes, ...v.facts.flatMap(k => [k.unit.def.name, k.text])]).join(' ').trim().split(/\s+/).length;
  return Math.max(2600, Math.min(9000, 1400 + 230 * words));
}
