import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { RULES } from '../../src/engine/rules';
import { reduce } from '../../src/engine/game';
import { COMMON_SPELLS } from '../../src/engine/spells';
import type { GameState, LogEntry } from '../../src/engine/types';
import { deal, featsOf, readingTime, viewOf, type Feat, type View } from '../../src/ui/feats';
import { featHtml } from '../../src/ui/pomp';
import { newLines } from '../../src/ui/rolls';
import { castSound, cuesOf } from '../../src/ui/sound/cues';
import { charge, hold, rig, scene, shoot, strikeBack, weapon, type Spec } from '../helpers';

const spell = (name: string) => COMMON_SPELLS.findIndex(x => x.name === name);
/** u0 casts at u1, or at its friend u2, with exactly these dice. */
function cast(name: string, targets: string[], dice: number[], foe: Partial<Spec> = {}, tweak?: (s: GameState) => void) {
  const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Caster(3)' }, { p: 1, at: { x: 10, y: 18 }, tough: 6, ...foe }, { p: 0, at: { x: 16, y: 10 } });
  s.spells = [COMMON_SPELLS, COMMON_SPELLS];
  s.units[0].tokens = 3;
  tweak?.(s);
  const was = hold(s);
  rig(...dice);
  return { was, next: reduce(was, { t: 'cast', spell: spell(name), targets, boost: 0 }, 0) };
}
const only = (was: GameState, next: GameState) => { const f = featsOf(was, next); expect(f).toHaveLength(1); return f[0]; };
const says = (v: View) => [v.verdict, v.about, ...v.notes, ...v.facts.map(f => `${f.unit.def.name}: ${f.text}`), ...[...v.signs.values()].map(s => s.text)].join(' | ');
const sign = (v: View, id: string) => v.signs.get(id)?.text;

describe('spells in plain words', () => {
  test('an attack spell: who, on whom, and what it did', () => {
    const { was, next } = cast('Static Lash', ['u1'], [5, 1, 6]), f = only(was, next), v = viewOf(f);
    expect([f.name, f.by.id, f.on.map(u => u.id)]).toEqual(['Static Lash', 'u0', ['u1']]);
    expect(v).toMatchObject({ sort: 'Attack spell', verdict: 'It works!', tone: 'good' });
    expect(v.facts.map(x => [x.unit.id, x.text])).toEqual([['u1', 'Takes 1 wound: blocks 1 of 2 hits']]);
    expect([sign(v, 'u0'), sign(v, 'u1')]).toEqual(['Cast', '1 wound']);
  });
  test('a fizzle still says who it was meant for', () => {
    const { was, next } = cast('Static Lash', ['u1'], [2]), v = viewOf(only(was, next));
    expect(v.feat.on.map(u => u.id)).toEqual(['u1']);
    expect(v.verdict).toContain('fizzles');
    expect([sign(v, 'u0'), sign(v, 'u1'), v.facts.length]).toEqual(['Fizzled', 'No effect', 0]);
  });
  test('blessings and curses say what they give, and for how long', () => {
    const good = cast('Clear Sight', ['u2'], [5]), v = viewOf(only(good.was, good.next));
    expect(v.sort).toBe('Blessing');
    expect(v.facts.map(x => [x.unit.id, x.text])).toEqual([['u2', 'Precise. +1 to hit. Lasts for its next attack.']]);
    const bad = cast('Brittle Plate', ['u1'], [5]), w = viewOf(only(bad.was, bad.next));
    expect(w).toMatchObject({ sort: 'Curse' });
    expect(w.facts[0].text).toBe('Exposed. -1 to its defense rolls. Lasts for the next attack against it.');
    expect(w.signs.get('u1')).toEqual({ text: 'Exposed', tone: 'bad' });
  });
  test('a unit that blesses itself is marked with what it gets', () => {
    const { was, next } = cast('Clear Sight', ['u0'], [5]), v = viewOf(only(was, next));
    expect([...v.signs]).toEqual([['u0', { text: 'Precise', tone: 'good' }]]);
    expect(featHtml([v], true)).toContain('itself');
  });
  test('a target that is killed, one that blocks, and one with Spell Resistance', () => {
    const dead = cast('Static Lash', ['u1'], [5, 1, 1], { tough: 1 });
    expect(viewOf(only(dead.was, dead.next)).facts[0].text).toMatch(/^Destroyed/);
    const block = cast('Static Lash', ['u1'], [5, 6, 6]);
    expect(viewOf(only(block.was, block.next)).facts[0].text).toBe('Blocks all 2 hits');
    const ward = cast('Static Lash', ['u1'], [5, 1, 1, 6, 6], { rules: 'Spell Resistance' });
    expect(viewOf(only(ward.was, ward.next)).facts[0].text).toBe('Unharmed: Spell Resistance stops 2 wounds');
  });
  test('tokens spent to resist belong to the spell', () => {
    const { next: asked } = cast('Static Lash', ['u1'], [], { rules: 'Caster(2)' }, s => { s.units[1].tokens = 2; });
    expect(asked.pending[0]?.t).toBe('dispel');
    rig(5);
    const f = only(asked, reduce(asked, { t: 'dispel', n: 2 }, 1));
    expect(f.lines).toHaveLength(2);
    expect(viewOf(f).notes).toEqual(['B spends 2 to resist']);
    expect(viewOf(f).verdict).toContain('fizzles');
  });
  test('healing', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Mend' }, { p: 1, at: { x: 40, y: 40 } }, { p: 0, at: { x: 12.5, y: 10 }, tough: 6 });
    s.units[2].models[0].w = 4;
    const was = hold(s);
    rig(3);
    const v = viewOf(only(was, reduce(was, { t: 'mend', unit: 'u2' }, 0)));
    expect(v).toMatchObject({ sort: 'Healing', facts: [{ text: 'Gets 2 wounds back.' }] });
    expect(sign(v, 'u2')).toBe('+2 wounds');
  });
});

describe('special rules that trigger', () => {
  const names = (a: GameState, b: GameState) => featsOf(a, b).map(f => f.name);
  const HEAD: LogEntry = { k: 'head', text: 'Round 1' };
  /** The state before, and after, as if all of the log were new. */
  const all = (b: GameState): [GameState, GameState] => [{ ...b, log: [HEAD], active: null, pending: [] }, { ...b, log: [HEAD, ...b.log] }];
  test('ignored wounds are one story, however many dice', () => {
    const b = shoot({ w: [weapon(24, 3)] }, { rules: 'Regeneration' }, [6, 6, 6, 1, 1, 1, 5, 1, 6]), f = featsOf(...all(b));
    expect(f.map(x => [x.name, x.lines.length])).toEqual([['Regeneration', 3]]);
    expect(viewOf(f[0]).verdict).toBe('Ignores 2 of 3 wounds.');
    expect(viewOf(f[0], 1).verdict).toBe('Ignores the wound.');
  });
  test('charging, striking first and hitting back', () => {
    const b = charge({ rules: 'Impact(2)' }, { rules: 'Retaliate(1)' }, [2, 2, 6, 6, 6, 1, 6]), f = featsOf(...all(b));
    expect(f.map(x => x.name)).toEqual(['Impact', 'Retaliate']);
    expect(viewOf(f[0]).verdict).toContain('2 hits');
    const [views] = deal(f);
    expect(views).toHaveLength(2);
    expect(featHtml(views, true)).toContain('Special rules');
    expect(names(b, strikeBack(b, [1]))).toEqual([]);
  });
  test('other rules, by their lines', () => {
    const s = scene({ p: 0, at: { x: 1, y: 1 }, rules: 'Hit & Run Shooter, Ambush' }, { p: 1, at: { x: 9, y: 9 } }), told = (text: string, dice?: number[]) => {
      const l: LogEntry = { k: 'dice', p: 0, text, dice };
      return viewOf(only(...all({ ...s, log: [l] })));
    };
    expect(told('U0 is unpredictable: +1 to hit', [5]).verdict).toContain('+1 to hit');
    expect(told('U0 is unpredictable: AP(+1)', [1]).verdict).toContain('AP(+1)');
    expect(told('U0 is Fearless and holds firm', [5]).tone).toBe('good');
    expect(told('U0 is Fearless', [1]).tone).toBe('bad');
    expect(told('U0 is Steadfast and recovers', [5]).verdict).toContain('no longer Shaken');
    expect(told('U0 will not retreat', [1, 5, 2]).verdict).toContain('2 wounds');
    expect(told('U0 ravages U1', [6, 1]).verdict).toBe('Tears into U1 for 1 wound.');
    expect(told('U0 counters').feat.name).toBe('Counter');
    expect(told('U0 slips away').feat).toMatchObject({ name: 'Hit & Run Shooter', chosen: true });
    expect(told('U0 arrives from ambush').feat.name).toBe('Ambush');
  });
  test('every one of them is heard', () => {
    const s = scene({ p: 0, at: { x: 1, y: 1 } });
    for (const t of ['is unpredictable: AP(+1)', 'is Fearless', 'is Fearless and holds firm', 'is Steadfast', 'is Steadfast and recovers', 'will not retreat', 'counters', 'slips away', 'arrives from ambush', 'heals 2 on U0'])
      expect(cuesOf({ k: 'info', p: 0, text: `U0 ${t}` }, s, null), t).toHaveLength(1);
    expect(cuesOf({ k: 'info', p: 0, text: 'Bo spends 2 to resist' }, s, null)[0].sound).toBe('ward');
    expect(cuesOf({ k: 'info', p: 0, text: '1 extra token behind Void Lance' }, s, null)[0].sound).toBe('surge');
  });
});

test('names from other players are escaped', () => {
  const { was, next } = cast('Static Lash', ['u1'], [2], {}, s => { s.units[0].def.name = '<img src=x>'; s.units[1].def.name = '<b>'; });
  const html = featHtml([viewOf(only(was, next))], true);
  expect(html).not.toMatch(/<img|<b><b>/);
  expect(html).toContain('&#60;img');
});

describe('whole games', () => {
  const all: { f: Feat; a: GameState; b: GameState }[] = [];
  for (const [i, t] of BUILTIN.entries()) for (const seed of [11, 40]) playMatch([AIS[0], AIS[1]], [t, BUILTIN[(i + 1) % BUILTIN.length]], seed + i, (a, _, b) => { for (const f of featsOf(a, b)) all.push({ f, a, b }); });

  test('every spell that is cast is told, with its caster and its targets', () => {
    const spells = all.filter(x => x.f.kind === 'spell');
    expect(spells.length).toBeGreaterThan(10);
    for (const { f, a, b } of spells) {
      expect(f.on.length).toBeGreaterThan(0);
      expect(f.on.every(u => (u.owner === f.p) === (f.spell!.kind === 'bless'))).toBe(true);
      const v = viewOf(f);
      if (v.tone === 'good') expect(v.facts.length, says(v)).toBeGreaterThan(0);
      for (const l of f.lines) expect(newLines(a, b)).toContain(l);
    }
  });
  test('nothing is given away before the dice have landed', () => {
    const twist = (l: LogEntry): LogEntry => ({ ...l, text: '?', dice: l.dice?.map(() => 1) });
    for (const { f } of all) for (let n = f.kind === 'spell' ? 0 : 1; n < f.lines.length; n++) {
      // Whatever the lines still to come may say, the call-out is the same. Only what a spell needs is known.
      const next = f.lines[n], blind = f.lines.map((l, i) => (i < n ? l : l.on ? { ...twist(l), text: `${f.by.def.name} casts ${f.name}` } : twist(l)));
      if (f.lines.some((l, i) => i >= n && / to resist$|^\d+ extra/.test(l.text))) continue;
      expect(says(viewOf({ ...f, lines: blind }, n)), next.text).toBe(says(viewOf(f, n)));
    }
    for (const { f } of all) if (f.kind === 'spell') expect(says(viewOf(f, 0)).replace(RULES[f.spell!.gives]?.text ?? '', '')).not.toMatch(/works|fizzle|wound|Blocked|No effect/);
  });
  test('the words of a spell sound the same whether it works or not', () => {
    expect(COMMON_SPELLS.map(castSound)).toEqual(['cast.gift', 'cast.harm', 'cast.gift', 'cast.harm', 'cast.harm', 'cast.harm']);
  });
  test('there is time to read each one, and no more than needed', () => {
    for (const { f } of all) { const v = [viewOf(f)], n = says(v[0]).split(/\s+/).length; expect(readingTime(v)).toBeGreaterThanOrEqual(2600); expect(readingTime(v)).toBeLessThanOrEqual(9000); if (n > 20) expect(readingTime(v)).toBeGreaterThan(4000); }
  });
});
