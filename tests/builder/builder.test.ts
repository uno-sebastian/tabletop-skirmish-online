import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  LIMITS, allTeams, cleanTeam, customTeams, deleteTeam, findTeam, loadGame, loadOnline, saveGame, saveOnline, saveTeam, teamPoints, teamWarnings,
} from '../../src/data/storage';
import { parseRules, suggestPoints } from '../../src/data/points';
import { BUILTIN } from '../../src/data/teams';
import { RULES, rulesText } from '../../src/engine/rules';
import { newGame } from '../../src/engine/game';
import { playMatch } from '../../src/ai/match';
import { AIS } from '../../src/ai';
import type { Team, UnitDef } from '../../src/engine/types';

let store: Record<string, string>;
beforeEach(() => {
  store = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; },
  });
});
const mine = (): Team => ({ ...cleanTeam(structuredClone(BUILTIN[1]))!, id: 'mine', name: 'Mine' });

describe('built-in teams', () => {
  test('are fair, legal and unchanged by cleaning', () => {
    const pts = BUILTIN.map(teamPoints);
    expect(Math.max(...pts) - Math.min(...pts)).toBeLessThanOrEqual(10);
    for (const t of BUILTIN) {
      expect(teamWarnings(t)).toEqual([]);
      expect({ ...cleanTeam(structuredClone(t)), builtin: true }).toEqual(t);
    }
  });
});

describe('saving', () => {
  test('save, edit, reload and delete', () => {
    expect(saveTeam(mine())).toBe(true);
    expect(customTeams()).toEqual([mine()]);
    saveTeam({ ...mine(), name: 'Renamed' });
    expect(customTeams().map(t => t.name)).toEqual(['Renamed']);
    expect(findTeam('mine')?.name).toBe('Renamed');
    expect(allTeams()).toHaveLength(BUILTIN.length + 1);
    deleteTeam('mine');
    expect(customTeams()).toEqual([]);
  });
  test('damaged storage and full disks do not crash', () => {
    store['wargame.teams.v1'] = '{oops';
    expect(customTeams()).toEqual([]);
    store['wargame.teams.v1'] = '[null, 5, {"name":"ok","units":[]}]';
    expect(customTeams().map(t => t.name)).toEqual(['ok']);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    expect(saveTeam(mine())).toBe(false);
  });
  test('unfinished games come back, old formats are dropped', () => {
    const state = newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 1);
    saveGame({ mode: 'ai', state, ai: 'tactical' });
    expect(loadGame()).toEqual({ mode: 'ai', state, ai: 'tactical' });
    saveGame({ mode: 'ai', state: { ...state, v: -1 } });
    expect(loadGame()).toBeNull();
  });
  test('an online game is kept apart from the others, and only while it can go on', () => {
    const state = newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 1);
    saveOnline(state);
    saveGame(null);
    expect(loadOnline()).toEqual(state);
    for (const bad of [{ ...state, v: -1 }, { ...state, phase: 'over' as const }, { ...state, units: [] }, { ...state, names: 'AB' as never }]) { saveOnline(bad); expect(loadOnline()).toBeNull(); }
    saveOnline(null);
    expect(loadOnline()).toBeNull();
  });
});

describe('importing', () => {
  test('exported teams import unchanged', () => expect(cleanTeam(JSON.parse(JSON.stringify(mine())))).toEqual(mine()));
  test('hostile files are tamed', () => {
    const t = cleanTeam({
      name: 'x'.repeat(99), units: [
        { name: '', quality: 99, defense: -4, tough: 1e9, models: 1e9, points: 'abc', rules: [{ n: 'constructor' }, { n: 'AP' }, { n: 'Fear', v: -3 }], weapons: 'no' },
        null, ...Array(50).fill({}),
      ],
    })!;
    expect(t.name).toHaveLength(32);
    expect(t.units).toHaveLength(LIMITS.units);
    expect(t.units[0]).toMatchObject({ name: 'Unnamed unit', quality: 6, defense: 2, tough: LIMITS.tough, models: LIMITS.models, points: 0, rules: [{ n: 'Fear', v: 1 }], weapons: [] });
    for (const x of [null, 5, 'x', undefined]) expect(cleanTeam(x)).toBeNull();
  });
});

describe('rule text', () => {
  test('every supported rule survives being typed in', () => {
    for (const on of ['unit', 'weapon'] as const) {
      const rules = Object.entries(RULES).filter(([, r]) => r.on === on).map(([n, r]) => (r.x ? { n, v: 3 } : { n }));
      expect(parseRules(rulesText(rules), RULES, on)).toEqual({ rules, unknown: [] });
      expect(rules.length).toBeGreaterThan(12);
    }
  });
  test('forgiving about case and spacing, honest about the rest', () => {
    expect(parseRules(' ap( +2 ) ,RENDING,, Bogus, Hero', RULES, 'weapon'))
      .toEqual({ rules: [{ n: 'AP', v: 2 }, { n: 'Rending' }], unknown: ['Bogus', 'Hero'] });
  });
});

describe('suggested points', () => {
  const base: UnitDef = { id: 'a', name: 'a', models: 1, quality: 4, defense: 4, tough: 3, points: 0, rules: [], weapons: [{ name: 'g', range: 24, attacks: 4, rules: [] }] };
  const cost = (x: Partial<UnitDef>) => suggestPoints({ ...base, ...x });
  const gun = (x: Partial<UnitDef['weapons'][0]>) => cost({ weapons: [{ ...base.weapons[0], ...x }] });
  test('better always costs more', () => {
    expect(cost({ quality: 3 })).toBeGreaterThan(cost({}));
    expect(cost({ defense: 3 })).toBeGreaterThan(cost({}));
    expect(cost({ tough: 6 })).toBeGreaterThan(cost({}));
    expect(cost({ models: 3 })).toBeGreaterThan(cost({}));
    expect(gun({ attacks: 6 })).toBeGreaterThan(gun({}));
    expect(gun({ range: 36 })).toBeGreaterThan(gun({}));
    expect(gun({ rules: [{ n: 'AP', v: 2 }] })).toBeGreaterThan(gun({}));
    // Prices round to 5, so compare on something big enough to show it.
    expect(cost({ tough: 12, rules: [{ n: 'Slow' }] })).toBeLessThan(cost({ tough: 12 }));
  });
});

test('a custom team can play a full game', () => {
  const t = mine();
  t.units = t.units.slice(0, 2);
  t.units.push({ ...t.units[0], id: 'n', name: 'Turret', models: 1, rules: [{ n: 'Immobile' }], weapons: [{ name: 'Big gun', range: 36, attacks: 3, rules: [{ n: 'Deadly', v: 3 }, { n: 'Limited' }] }] });
  expect(playMatch([AIS[0], AIS[1]], [t, BUILTIN[0]], 5).rounds).toBeGreaterThan(0);
});
