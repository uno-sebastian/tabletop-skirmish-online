import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { MAPS } from '../../src/engine/maps';
import { COMMON_SPELLS } from '../../src/engine/spells';
import { BOARD, type GameState, type LogEntry, type Terrain, type Weapon } from '../../src/engine/types';
import { newLines } from '../../src/ui/rolls';
import { attackOf, bladeOf, cuesOf, elementOf, gunOf, sceneOf, surfaceAt, type Attack } from '../../src/ui/sound/cues';
import { RECIPES, type Sound } from '../../src/ui/sound/recipes';
import { bar } from '../../src/ui/sound/music';
import { GROUPS, TOP, baseOf, groupOf, oldLevels, readLevels, withMagic } from '../../src/ui/sound/levels';
import { cryFor, moodOf } from '../../src/ui/ponder';
import { Dice, SOFT, simulate } from '../../src/ui/table/throw';

const weapon = (name: string, rules: Weapon['rules'] = []): Weapon => ({ name, range: 24, attacks: 1, rules });

describe('what things sound like', () => {
  test('the ground sounds like what the models show', () => {
    const at = { x: 10, y: 10 }, on = (map: string, ...t: Partial<Terrain>[]) => surfaceAt(t.map(k => ({ kind: 'high', x: 10, y: 10, hw: 2, hh: 2, ...k }) as Terrain), map, at, BOARD);
    expect(on('random')).toBe('ground');
    expect(on('yard')).toBe('stone');
    expect(on('random', { kind: 'high', h: 2, art: 'container' })).toBe('metal');
    expect(on('random', { kind: 'high', h: 2 })).toBe('wood');
    expect(on('random', { kind: 'high', h: 2, art: 'deck' })).toBe('metal');
    expect(on('random', { kind: 'high', h: 4, art: 'hab' })).toBe('stone');
    expect(on('random', { kind: 'rubble' })).toBe('stone');
    expect(on('yard', { kind: 'woods', round: true })).toBe('ground');
    expect(surfaceAt([], 'random', { x: 10, y: BOARD + 3 }, BOARD)).toBe('wood');
    const heard = new Set(MAPS.flatMap(m => { const t = m.build({ rng: 5 }); return t.map(k => surfaceAt(t, m.id, k, BOARD)); }));
    expect([...heard].sort()).toEqual(['ground', 'metal', 'stone', 'wood']);
  });
  test('weapons and spells are told apart', () => {
    expect(['Warden Rifle', 'Scattergun', 'Arc Lance', 'Rocket Tube', 'Flame Jet', 'Acid Spit'].map(n => gunOf(weapon(n)))).toEqual(['rifle', 'shotgun', 'laser', 'launcher', 'flame', 'spit']);
    expect(gunOf(weapon('Thing', [{ n: 'Blast', v: 3 }]))).toBe('launcher');
    expect(['Power Maul', 'Hooked Talons', 'Knife'].map(n => bladeOf(weapon(n)))).toEqual(['blunt', 'claw', 'blade']);
    expect(COMMON_SPELLS.filter(x => x.kind === 'hits').map(elementOf)).toEqual(['storm', 'shard', 'void']);
  });

  test('whole games only ask for sounds that exist, and every kind of roll in a fight is heard', () => {
    const heard = new Set<string>();
    let blocks = 0;
    for (const [i, t] of BUILTIN.entries()) playMatch([AIS[0], AIS[1]], [t, BUILTIN[(i + 1) % BUILTIN.length]], 11 + i, (a, _, b) => {
      let attack: Attack | null = null;
      for (const l of newLines(a, b)) {
        attack = attackOf(l, a) ?? attack;
        const list = cuesOf(l, a, attack);
        for (const c of list) { expect(RECIPES).toHaveProperty([c.sound]); expect(c.n).toBeGreaterThan(0); expect(c.n).toBeLessThanOrEqual(5); heard.add(c.sound); }
        if (!/ blocks/.test(l.text)) continue;
        blocks++;
        // Something must have struck first, and it must be known what.
        expect(attack, l.text).not.toBeNull();
        expect(list.length).toBeGreaterThan(0);
        expect(cuesOf(l, a, attack, true)).toEqual([]);
      }
    });
    expect(blocks).toBeGreaterThan(50);
    for (const s of ['gun.rifle', 'shatter', 'ricochet', 'slice', 'parry', 'ignore']) expect([...heard]).toContain(s);
  });

  const line = (text: string, dice?: number[], p: 0 | 1 = 0): LogEntry => ({ k: 'dice', p, text, dice });
  const s = { units: [], spells: [COMMON_SPELLS, COMMON_SPELLS] } as unknown as GameState;
  test('a gun sounds like a gun, even when it is used in a melee', () => {
    const def = BUILTIN.find(t => t.id === 'mire')!.units.find(u => u.id === 'matriarch')!, with1 = { ...s, units: [{ owner: 1, def }] } as unknown as GameState;
    expect(attackOf(line('Brood Matriarch: Acid Spit at Bo, 0 hits', [1, 1], 1), with1)).toEqual({ sound: 'gun.spit', melee: false });
    expect(attackOf(line('Brood Matriarch: Scything Limbs at Bo, 1 hit', [5], 1), with1)).toEqual({ sound: 'swing.claw', melee: true });
  });
  test('mines go off for every one that is rolled', () => {
    expect(cuesOf(line('Bo crosses dangerous ground', [1, 4, 1]), s, null)).toEqual([{ sound: 'boom', n: 2 }]);
    expect(cuesOf(line('Bo crosses dangerous ground', [3]), s, null)).toEqual([{ sound: 'click', n: 1 }]);
  });
  test('spells sound like what they do, and each kind has two sets', () => {
    const cast = (name: string) => cuesOf(line(`Bo casts ${name}`, [5]), s, null)[0].sound;
    expect(['Clear Sight', 'Blurred Shapes', 'Brittle Plate', 'Static Lash', 'Shard Storm', 'Void Lance'].map(cast)).toEqual(['bless.0', 'bless.1', 'curse.0', 'spell.storm.0', 'spell.shard.1', 'spell.void.0']);
    expect(cuesOf(line('Bo casts Void Lance, which fizzles', [2]), s, null)[0].sound).toBe('fizzle');
    expect(attackOf(line('Bo casts Void Lance', [5]), s)).toEqual({ sound: 'spell.void.0', melee: false });
    expect(attackOf(line('Bo casts Clear Sight', [5]), s)).toBeNull();
  });

  test('every sound has one slider of its own, and saved levels are checked', () => {
    for (const s of Object.keys(RECIPES) as Sound[]) expect(GROUPS.filter(g => g.has.test(s)), s).toHaveLength(1);
    for (const g of GROUPS) if (g.sample && g.id !== 'all') expect(groupOf(g.sample)).toBe(g.id);
    expect([...readLevels('{"dice":0.5,"gun":99,"music":"loud","nope":1}')]).toEqual([['dice', 0.5], ['gun', TOP]]);
    // A voice can't be made louder than it comes in.
    expect([...readLevels('{"voice":2}')]).toEqual([['voice', 1]]);
    for (const bad of [null, '', 'null', '[', '5']) expect(readLevels(bad).size).toBe(0);
  });

  test('the music turns to a fight while there is one, and to what kind it is', () => {
    const on = (o: object) => ({ phase: 'play', pending: [], active: null, ...o }) as unknown as GameState, back = { pending: [{ t: 'strikeBack' }], active: { stage: 'melee' } };
    expect(sceneOf(on({}), null)).toBe('calm');
    expect(sceneOf(on({ active: { stage: 'cast' } }), null)).toBe('calm');
    expect(sceneOf(on({ active: { stage: 'shoot' } }), null)).toBe('ranged');
    expect(sceneOf(on(back), null)).toBe('melee');
    // Pushing an enemy or moving on after a fight is moving again.
    expect(sceneOf(on({ pending: [{ t: 'push' }], active: { stage: 'shoot' } }), null)).toBe('calm');
    expect(sceneOf(on({}), { melee: true })).toBe('melee');
    expect(sceneOf(on(back), { melee: false })).toBe('ranged');
    expect(sceneOf(on({ phase: 'over' }), { melee: true })).toBe('calm');
  });
  test('the music is for a spell from its words until it is settled, also while somebody may resist it', () => {
    const on = (o: object) => ({ phase: 'play', pending: [], active: null, ...o }) as unknown as GameState;
    expect(sceneOf(on({}), null, true)).toBe('magic');
    expect(sceneOf(on({ active: { stage: 'shoot' } }), null, true)).toBe('magic');
    expect(sceneOf(on({ pending: [{ t: 'dispel' }] }), null)).toBe('magic');
    expect(sceneOf(on({ pending: [{ t: 'dispel' }], active: { stage: 'cast' } }), null)).toBe('magic');
    expect(sceneOf(on({}), { melee: true }, true)).toBe('melee');
    expect(sceneOf(on({ phase: 'over' }), null, true)).toBe('calm');
  });
  test('every bar of a fight stays in time, and melee is the lower of the two', () => {
    const low = (k: 'ranged' | 'melee' | 'magic') => { let bass = 0, all = 0; for (let n = 0; n < 8; n++) for (const x of bar(k, n)) { expect(x.at).toBeGreaterThanOrEqual(0); expect(x.at).toBeLessThan(16); all += x.loud; if (x.f < 130 && x.type) bass += x.loud; } return bass / all; };
    expect(low('melee')).toBeGreaterThan(0.85);
    expect(low('ranged')).toBeLessThan(0.65);
    expect(low('magic')).toBeLessThan(0.65);
  });

  test('100% is as loud as it was set by ear', () => {
    expect((['gun.rifle', 'thonk.wood', 'wreck.cut', 'hum', 'slup', 'turn', 'cry.move.0', 'muse.gift', 'cast.harm', 'spell.storm.0', 'bless.0'] as Sound[]).map(baseOf)).toEqual([0.5, 0.35, 0.6, 1.2, 1, 0.55, 0.54, 0.4, 0.4, 0.35, 0.45]);
  });
  test('levels saved before spells had sliders of their own sound the same', () => {
    expect(Object.fromEntries(withMagic(readLevels('{"spell":0.4,"gift":0.9,"shooting":0.6}')))).toEqual({ spell: 0.55, gift: 1, shooting: 0.6, cast: 0.5, magic: 0.6 });
    expect(withMagic(readLevels(null)).size).toBe(0);
  });
  test('levels saved before 100% changed stay as loud as they were', () => {
    expect(Object.fromEntries(oldLevels('{"turn":0.55,"cry":0.45,"gun":0.5,"music":0.3}'))).toEqual({ turn: 1, cry: 1, gun: 0.5, music: 0.3, shooting: 0.3, melee: 0.3 });
    expect(oldLevels('{"turn":2}').get('turn')).toBe(TOP);
    expect(oldLevels(null).size).toBe(0);
  });
  test('the computer calls out when it moves or attacks, and not for anything else', () => {
    const on = { ...s, active: { unit: 'u' }, units: [{ id: 'u', owner: 1 }] } as unknown as GameState, spell = (kind: string) => COMMON_SPELLS.findIndex(x => x.kind === kind), to = { x: 1, y: 1 };
    expect(moodOf({ t: 'activate', unit: 'u', action: 'advance', to }, on)).toBe('move');
    expect(moodOf({ t: 'activate', unit: 'u', action: 'rush', to }, on)).toBe('move');
    expect(moodOf({ t: 'activate', unit: 'u', action: 'charge', target: 'v' }, on)).toBe('attack');
    expect(moodOf({ t: 'shoot', weapon: 0, target: 'v' }, on)).toBe('attack');
    expect(moodOf({ t: 'strikeBack', yes: true }, on)).toBe('attack');
    expect(moodOf({ t: 'cast', spell: spell('hits'), targets: ['v'], boost: 0 }, on)).toBe('attack');
    expect(moodOf({ t: 'cast', spell: spell('bless'), targets: ['u'], boost: 0 }, on)).toBeNull();
    for (const a of [{ t: 'activate', unit: 'u', action: 'hold' }, { t: 'end' }, { t: 'strikeBack', yes: false }, { t: 'deploy', unit: 'u', to }] as const) expect(moodOf(a, on)).toBeNull();
    for (const m of ['move', 'attack'] as const) expect(RECIPES).toHaveProperty([cryFor(m).sound]);
  });

  test('thrown dice knock while they move, and are quiet once they lie still', () => {
    let a = 7;
    const t = simulate([1, 2, 3, 4, 5, 6], { x: 0.8, z: 0.2 }, new Dice(6, undefined, () => (a = (a * 16807) % 2147483647) / 2147483647));
    expect(t.knocks.length).toBeGreaterThan(6);
    expect(t.knocks.some(k => k.die) && t.knocks.some(k => !k.die)).toBe(true);
    t.knocks.forEach((k, i) => { expect(k.speed).toBeGreaterThan(SOFT); expect(k.frame).toBeLessThan(t.frames); if (i) expect(k.frame).toBeGreaterThanOrEqual(t.knocks[i - 1].frame); });
  });
});
