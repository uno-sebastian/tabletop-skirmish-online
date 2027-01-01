import { test } from 'vitest';
import core from '../rules/core.json';
import solo from '../rules/solo.json';
import house from '../rules/house.json';
import army from '../rules/army.json';
import { newGame, reduce } from '../src/engine/game';
import { BUILTIN } from '../src/data/teams';
import { riggedDice } from '../src/engine/rng';
import { parseRules } from '../src/data/points';
import { RULES, baseRadius, shareAuras } from '../src/engine/rules';
import { formation } from '../src/engine/geometry';
import type { GameState, Player, Pt, Terrain, TerrainKind, UnitDef, Weapon } from '../src/engine/types';

export interface RuleEntry { id: string; name: string; page: number; status: 'implemented' | 'simplified' | 'missing'; values: Record<string, number>; text: string; note?: string }
export const BOOKS = { core: core.rules as unknown as RuleEntry[], solo: solo.rules as unknown as RuleEntry[], house: house.rules as unknown as RuleEntry[], army: army.rules as unknown as RuleEntry[] };
export const BOOK = new Map(Object.values(BOOKS).flat().map(r => [r.id, r]));
export const V = (id: string) => BOOK.get(id)!.values;

/** A test tied to a rule in rules/*.json. Its numbers come from the file, not the test. */
export function rule(id: string, what: string, fn: (v: Record<string, number>) => void) {
  const r = BOOK.get(id);
  if (!r) throw new Error(`No rule "${id}" in rules/`);
  test(`[${id}] ${what}`, () => { riggedDice.length = 0; try { fn(r.values); } finally { riggedDice.length = 0; } });
}

/** Queues exact dice. */
export const rig = (...d: number[]) => { riggedDice.length = 0; riggedDice.push(...d); };
export const diceLeft = () => riggedDice.length;

export const weapon = (range: number, attacks: number, rules = '', name = 'W'): Weapon =>
  ({ name, range, attacks, rules: parseRules(rules, RULES, 'weapon').rules });

export interface Spec { p: Player; at: Pt; q?: number; d?: number; tough?: number; n?: number; rules?: string; w?: Weapon[]; auras?: UnitDef['auras'] }

/** An empty board in round 1, player 0 to act. Unit ids are u0, u1, ... */
export function scene(...specs: Spec[]): GameState {
  const s = newGame([BUILTIN[0], BUILTIN[0]], ['A', 'B'], 1);
  s.phase = 'play'; s.round = 1; s.turn = 0; s.first = 0; s.terrain = []; s.objectives = []; s.log = [];
  s.units = specs.map((x, i) => {
    const def: UnitDef = {
      id: `u${i}`, name: `U${i}`, quality: x.q ?? 4, defense: x.d ?? 4, tough: x.tough ?? 1, models: x.n ?? 1, points: 50,
      rules: parseRules(x.rules ?? '', RULES, 'unit').rules, weapons: x.w ?? [weapon(24, 1), weapon(0, 1)], ...(x.auras ? { auras: x.auras } : {}),
    };
    return {
      id: `u${i}`, owner: x.p, def, status: 'board', activated: false, shaken: false, fatigued: false,
      ambushRound: 0, spent: [], hurt: 0, moved: false, ran: false, tokens: 0, boons: [], auras: [], models: formation(x.at, def.models, baseRadius(def)).map(m => ({ ...m, w: 0 })),
    };
  });
  shareAuras(s.units);
  return s;
}

export const slab = (kind: TerrainKind, x: number, y: number, hw: number, hh: number): Terrain => ({ kind, x, y, hw, hh });
export const wounds = (s: GameState, i: number) => s.units[i].models.reduce((a, m) => a + m.w, 0);

export const hold = (s: GameState, id = 'u0', by: Player = 0) => reduce(s, { t: 'activate', unit: id, action: 'hold' }, by);

/** u0 at (10,10) holds and shoots u1 (Tough 6, 8" away) with exactly these dice. u2 is far off. */
export function shoot(a: Partial<Spec>, b: Partial<Spec>, dice: number[], tweak?: (s: GameState) => void): GameState {
  const s = scene({ p: 0, at: { x: 10, y: 10 }, ...a }, { p: 1, at: { x: 10, y: 18 }, tough: 6, ...b }, { p: 1, at: { x: 40, y: 40 } });
  tweak?.(s);
  const h = hold(s);
  rig(...dice);
  const out = reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0);
  if (diceLeft()) throw new Error(`${diceLeft()} dice were never rolled`);
  return out;
}

/** u0 charges u1 from 7" away. Both are Tough 6 unless overridden. */
export function charge(a: Partial<Spec>, b: Partial<Spec>, dice: number[], tweak?: (s: GameState) => void): GameState {
  const s = scene({ p: 0, at: { x: 10, y: 10 }, tough: 6, ...a }, { p: 1, at: { x: 10, y: 18 }, tough: 6, ...b }, { p: 1, at: { x: 40, y: 40 } });
  tweak?.(s);
  rig(...dice);
  return reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
}
export const strikeBack = (s: GameState, dice: number[], yes = true) => { rig(...dice); return reduce(s, { t: 'strikeBack', yes }, 1); };
