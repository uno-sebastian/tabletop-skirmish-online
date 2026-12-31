import { describe, expect, test } from 'vitest';
import { official } from '../../src/ai/official';
import { at } from '../../src/ai/shared';
import { tactical } from '../../src/ai/tactical';
import { BUILTIN } from '../../src/data/teams';
import { gap } from '../../src/engine/geometry';
import { reduce } from '../../src/engine/game';
import { rulesText } from '../../src/engine/rules';
import type { GameState, Spell } from '../../src/engine/types';
import { rig, scene, slab, weapon } from '../helpers';

const ai = tactical();
/** Tactical varies its games by the first piece of terrain, so there must be one. */
const plain = (s: GameState) => { s.terrain = [slab('rubble', 2, 46, 0.5, 0.5)]; return s; };
const zap: Spell = { name: 'Zap', cost: 1, kind: 'hits', range: 12, targets: 1, hits: 6, rules: [{ n: 'AP', v: 3 }], gives: '' };

describe('the tactical AI uses special rules', () => {
  test('Quick Shot: rushes into range to shoot, which others would not', () => {
    const go = (rules: string) => {
      const s = plain(scene({ p: 0, at: { x: 24, y: 40 }, rules, w: [weapon(12, 8, 'AP(3)')] }, { p: 1, at: { x: 24, y: 17 }, tough: 6, w: [weapon(12, 1)] }));
      return reduce(s, ai.choose(s), 0);
    };
    expect(go('Quick Shot').active).toMatchObject({ action: 'rush', stage: 'shoot' });
    expect(go('').active?.stage).not.toBe('shoot');
  });
  test('Mend: walks to a wounded friend and heals it', () => {
    const go = (wounds: number) => {
      const s = plain(scene({ p: 0, at: { x: 10, y: 40 }, rules: 'Mend', w: [weapon(0, 1)] }, { p: 0, at: { x: 20, y: 40 }, tough: 6 }, { p: 1, at: { x: 40, y: 4 } }));
      s.units[1].models[0].w = wounds;
      s.units[1].activated = true;
      return reduce(s, ai.choose(s), 0);
    };
    const hurt = go(4);
    expect(gap(hurt.units[0], hurt.units[1])).toBeLessThanOrEqual(3);
    expect(ai.choose(hurt)).toEqual({ t: 'mend', unit: 'u1' });
    expect(gap(go(0).units[0], go(0).units[1])).toBeGreaterThan(3);
  });
  test('Caster: walks into range of its best spell and casts it', () => {
    const go = (tokens: number) => {
      const s = plain(scene({ p: 0, at: { x: 24, y: 40 }, rules: 'Caster(1)', w: [weapon(12, 1)] }, { p: 1, at: { x: 24, y: 21 }, tough: 3, w: [weapon(24, 1)] }));
      s.spells = [[zap], []];
      s.units[0].tokens = tokens;
      return reduce(s, ai.choose(s), 0);
    };
    const near = go(1);
    expect(gap(near.units[0], near.units[1])).toBeLessThanOrEqual(12);
    expect(ai.choose(near)).toMatchObject({ t: 'cast', spell: 0, targets: ['u1'] });
  });
  test('Hit & Run: a shooter backs away from a fighter, and a fighter closes in', () => {
    const go = (mine: ReturnType<typeof weapon>[]) => {
      const s = plain(scene({ p: 0, at: { x: 24, y: 30 }, rules: 'Hit & Run', w: mine }, { p: 1, at: { x: 24, y: 17 }, tough: 6, w: [weapon(0, 8, 'AP(3)')] }, { p: 1, at: { x: 24, y: 2 }, w: [weapon(0, 1)] }));
      s.pending = [{ t: 'skirmish', player: 0, unit: 'u0' }];
      s.active = { unit: 'u0', action: 'hold', stage: 'done', fired: [0], targets: ['u1'], melee: [], cast: [], mended: false, wild: null } as unknown as GameState['active'];
      const next = reduce(s, ai.choose(s), 0);
      return gap(next.units[0], next.units[1]) - gap(s.units[0], s.units[1]);
    };
    expect(go([weapon(24, 4)])).toBeGreaterThan(0);
    expect(go([weapon(0, 4)])).toBeLessThan(0);
  });
});

test('trying out other spots leaves a unit exactly where it was', () => {
  // A rounding error of 2e-15" was once enough for an AI to find a charge that the engine then refused.
  const s = scene({ p: 0, at: { x: 24, y: 13 }, n: 5 }), was = structuredClone(s.units[0].models);
  for (let x = 12; x <= 36; x++) for (let y = 1; y <= 25; y++) at(s.units[0], { x, y }, () => 0);
  expect(s.units[0].models).toEqual(was);
});

describe('every built-in team', () => {
  const units = BUILTIN.flatMap(t => t.units.map(u => ({ t, u })));
  test.each(BUILTIN.filter(t => t.spells).map(t => [t.name, t] as const))('%s: both AIs can cast each of its spells, and each one works', (_, t) => {
    for (const x of t.spells!) for (const who of [official, ai]) {
      const s = plain(scene({ p: 0, at: { x: 24, y: 24 }, rules: 'Caster(3)' }, { p: 1, at: { x: 24, y: 32 }, tough: 6 }));
      s.spells = [[x], []];
      s.units[0].tokens = 6;
      s.active = { unit: 'u0', action: 'hold', stage: 'cast', fired: [], targets: [], melee: [], cast: [], mended: false, wild: null } as unknown as GameState['active'];
      const a = who.choose(s);
      expect(a, x.name).toMatchObject({ t: 'cast', spell: 0 });
      rig(6);
      const next = reduce(s, a, 0);
      if (x.kind === 'hits') expect(next.log.some(l => l.text.includes('blocks')), x.name).toBe(true);
      else expect(next.log.some(l => l.text.includes(`gets ${x.gives}`)), x.name).toBe(true);
      rig();
    }
  });
  test('has a hero, and only names rules that exist', () => {
    for (const t of BUILTIN) expect(t.units.filter(u => rulesText(u.rules).includes('Hero')), t.name).toHaveLength(1);
    expect(new Set(units.map(({ u }) => u.id)).size).toBe(units.length);
  });
});
