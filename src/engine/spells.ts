import type { GameState, Player, Spell, Unit } from './types';
import { BOONS, baseRadius, unitHas, val, woundsLeft } from './rules';
import { gap, visiblePoints } from './geometry';
import { d6 } from './rng';
import { spellHits } from './combat';

export const MAX_TOKENS = 6, CAST_ON = 4, HELP_RANGE = 18;

/** For teams with a Caster and no spells of their own. Original to this project. */
export const COMMON_SPELLS: Spell[] = [
  { name: 'Clear Sight', cost: 1, kind: 'bless', range: 12, targets: 1, hits: 0, rules: [], gives: 'Precise' },
  { name: 'Static Lash', cost: 1, kind: 'hits', range: 18, targets: 1, hits: 2, rules: [{ n: 'AP', v: 1 }], gives: '' },
  { name: 'Blurred Shapes', cost: 2, kind: 'bless', range: 12, targets: 2, hits: 0, rules: [], gives: 'Evasive' },
  { name: 'Shard Storm', cost: 2, kind: 'hits', range: 12, targets: 1, hits: 5, rules: [], gives: '' },
  { name: 'Brittle Plate', cost: 3, kind: 'curse', range: 18, targets: 2, hits: 0, rules: [], gives: 'Exposed' },
  { name: 'Void Lance', cost: 3, kind: 'hits', range: 18, targets: 1, hits: 2, rules: [{ n: 'AP', v: 3 }, { n: 'Deadly', v: 3 }], gives: '' },
];

/** Units this spell could affect. Enemies must be in sight. */
export function spellTargets(s: GameState, u: Unit, x: Spell): Unit[] {
  const ally = x.kind === 'bless';
  return s.units.filter(t => t.status === 'board' && (t.owner === u.owner) === ally
    && (t.id === u.id || gap(u, t) <= x.range)
    && (x.kind === 'hits' || !unitHas(t, x.gives))
    && (ally || u.models.some(m => t.models.some(n => visiblePoints(m, n, baseRadius(t.def), s.terrain, u, t) > 0))));
}

/** Spells that this unit has already tried in this activation, before or after choosing its action. */
export const tried = (s: GameState, u: Unit): number[] => (s.active ? s.active.cast : s.start?.unit === u.id ? s.start.cast : []);
/** Is there any point in trying this spell now? */
export const canCast = (s: GameState, u: Unit, i: number): boolean => {
  const x = s.spells[u.owner][i];
  return !!x && unitHas(u, 'Caster') && u.tokens >= x.cost && !tried(s, u).includes(i) && spellTargets(s, u, x).length > 0;
};

/** Units of `p` whose tokens can help or hinder a spell cast by `u`, closest first. */
export const helpers = (s: GameState, u: Unit, p: Player): Unit[] => s.units
  .filter(h => h.owner === p && h.status === 'board' && h.tokens > 0 && (h.id === u.id || gap(h, u) <= HELP_RANGE))
  .sort((a, b) => gap(a, u) - gap(b, u));
export const spare = (s: GameState, u: Unit, p: Player) => helpers(s, u, p).reduce((n, h) => n + h.tokens, 0);

export function spendTokens(s: GameState, u: Unit, p: Player, n: number) {
  for (const h of helpers(s, u, p)) {
    const k = Math.min(n, h.tokens);
    h.tokens -= k;
    n -= k;
  }
}

/** The unmodified roll needed. */
export const castNeed = (u: Unit, shift: number) =>
  Math.max(2, Math.min(6, CAST_ON - shift - (unitHas(u, 'Spell Amplifier') ? 1 : 0)));

export function resolveSpell(s: GameState, u: Unit, x: Spell, targets: Unit[], shift: number) {
  const need = castNeed(u, shift), d = d6(s), ok = d >= need;
  s.log.push({ k: 'dice', p: u.owner, dice: [d], need, on: targets.map(t => t.id), text: `${u.def.name} casts ${x.name}${ok ? '' : ', which fizzles'}` });
  if (!ok) return;
  for (const t of targets) {
    if (t.status !== 'board') continue;
    if (x.kind === 'hits') spellHits(s, x, t);
    else if (Object.hasOwn(BOONS, x.gives)) {
      t.boons.push({ n: x.gives });
      s.log.push({ k: 'info', p: u.owner, text: `${t.def.name} gets ${x.gives} for its next use` });
    }
  }
}

// ---- Mend ----

/** Friends a unit with Mend could heal. */
export const mendable = (s: GameState, u: Unit): Unit[] => (!unitHas(u, 'Mend') || s.active?.mended ? []
  : s.units.filter(t => t.status === 'board' && t.owner === u.owner && t.def.tough > 1 && gap(t, u) <= 3
    && woundsLeft(t) < t.models.length * t.def.tough));

export const casterLevel = (u: Unit) => val(u.def, 'Caster');
