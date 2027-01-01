import type { GameState, Rule, Spell, Team, UnitDef, Weapon } from '../engine/types';
import { STATE_VERSION } from '../engine/types';
import { AURAS, BOONS, CURSES, RULES, has, totalWounds } from '../engine/rules';
import { BUILTIN } from './teams';
import { MINIS, OLD_MINIS, PAINTS } from './minis';

const TEAMS = 'wargame.teams.v1', SAVE = 'wargame.save.v1', ONLINE = 'wargame.online.v1', NAME = 'wargame.name';

export const LIMITS = { units: 12, models: 5, weapons: 6, tough: 12, attacks: 12, range: 48, auras: 4, spells: 6, cost: 3, spellHits: 9 };

const read = <T>(k: string): T | null => {
  try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; }
};
/** Returns false if the browser refused (private mode, quota). */
const write = (k: string, v: unknown): boolean => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};

const str = (v: unknown, max: number, fallback: string) =>
  (typeof v === 'string' ? v.trim().slice(0, max) : '') || fallback;
const int = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};
/** A key of `o`, as a field to spread in, or nothing. */
const known = (o: object, k: string, v: unknown) => (typeof v === 'string' && Object.hasOwn(o, v) ? { [k]: v } : {});
const renamed = (v: unknown) => (typeof v === 'string' && Object.hasOwn(OLD_MINIS, v) ? OLD_MINIS[v] : v);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

const rules = (v: unknown, on: 'unit' | 'weapon'): Rule[] => arr(v)
  .filter(r => r && Object.hasOwn(RULES, r.n) && RULES[r.n].on === on)
  .slice(0, 12)
  .map(r => (RULES[r.n].x ? { n: String(r.n), v: int(r.v, 1, 12, 1) } : { n: String(r.n) }));

/** Which unit rules a spell of each kind may give. */
export const spellGifts = (kind: Spell['kind']) =>
  (kind === 'hits' ? [] : Object.keys(BOONS).filter(n => CURSES.includes(n) === (kind === 'curse')));

function spell(x: any): Spell {
  const kind: Spell['kind'] = x?.kind === 'bless' || x?.kind === 'curse' ? x.kind : 'hits';
  const gifts = spellGifts(kind);
  return {
    name: str(x?.name, 32, 'Unnamed spell'), cost: int(x?.cost, 1, LIMITS.cost, 1), kind,
    range: int(x?.range, 1, LIMITS.range, 12), targets: int(x?.targets, 1, 3, 1),
    hits: kind === 'hits' ? int(x?.hits, 1, LIMITS.spellHits, 1) : 0,
    rules: kind === 'hits' ? rules(x?.rules, 'weapon') : [],
    gives: kind === 'hits' ? '' : gifts.includes(x?.gives) ? x.gives : gifts[0],
  };
}

export const newId = () => Math.random().toString(36).slice(2, 10);

/** Rebuilds a team from untrusted JSON (an import file, storage or another player). */
export function cleanTeam(raw: any): Team | null {
  if (!raw || typeof raw !== 'object') return null;
  const units = arr(raw.units).slice(0, LIMITS.units).map((d): UnitDef => {
    const models = int(d?.models, 1, LIMITS.models, 1);
    return {
      id: str(d?.id, 20, newId()), name: str(d?.name, 32, 'Unnamed unit'), models,
      quality: int(d?.quality, 2, 6, 4), defense: int(d?.defense, 2, 6, 4), tough: int(d?.tough, 1, LIMITS.tough, 1),
      points: int(d?.points, 0, 2000, 0), rules: rules(d?.rules, 'unit'),
      weapons: arr(d?.weapons).slice(0, LIMITS.weapons).map((w): Weapon => {
        const count = int(w?.count, 1, models, models);
        return {
          name: str(w?.name, 32, 'Weapon'), range: int(w?.range, 0, LIMITS.range, 0),
          attacks: int(w?.attacks, 1, LIMITS.attacks, 1), rules: rules(w?.rules, 'weapon'),
          ...(count < models ? { count } : {}),
        };
      }),
      ...known(MINIS, 'mini', renamed(d?.mini)), ...known(PAINTS, 'paint', d?.paint),
    };
  });
  // Who an aura was picked for only makes sense once every unit has its id.
  units.forEach((u, i) => {
    const auras = arr(arr(raw.units)[i]?.auras).filter((a, k, all) => a && typeof a.n === 'string' && Object.hasOwn(AURAS, a.n) && all.findIndex(b => b?.n === a.n) === k).slice(0, LIMITS.auras)
      .map(a => ({ n: a.n as string, to: [...new Set(arr(a.to))].filter(id => id !== u.id && units.some(x => x.id === id)).slice(0, 2) as string[] }));
    if (auras.length) u.auras = auras;
  });
  const armyRule = rules([raw.armyRule], 'unit')[0];
  const spells = arr(raw.spells).slice(0, LIMITS.spells).map(spell);
  return {
    id: str(raw.id, 20, newId()), name: str(raw.name, 32, 'Unnamed team'), blurb: str(raw.blurb, 160, ''), units,
    ...(armyRule ? { armyRule } : {}), ...(spells.length ? { spells } : {}),
  };
}

export const customTeams = (): Team[] =>
  arr(read(TEAMS)).map(cleanTeam).filter((t): t is Team => !!t);
export const allTeams = (): Team[] => [...BUILTIN, ...customTeams()];
export const findTeam = (id: string) => allTeams().find(t => t.id === id);

export function saveTeam(t: Team): boolean {
  const list = customTeams(), i = list.findIndex(x => x.id === t.id);
  if (i >= 0) list[i] = t; else list.push(t);
  return write(TEAMS, list);
}
export const deleteTeam = (id: string) => write(TEAMS, customTeams().filter(t => t.id !== id));

export const teamPoints = (t: Team) => t.units.reduce((a, d) => a + d.points, 0);

/** Optional force-organisation limits from the core rules, as friendly warnings. */
export function teamWarnings(t: Team): string[] {
  if (!t.units.length) return ['Add at least one unit before playing this team.'];
  const out: string[] = [];
  const pts = teamPoints(t), size = Math.max(400, Math.ceil(pts / 50) * 50), k = Math.floor(size / 400);
  const heroes = t.units.filter(d => has(d, 'Hero')).length;
  if (heroes > k) out.push(`${heroes} Heroes; the limit is ${k} at ${size} pts.`);
  if (t.units.length > size / 80) out.push(`${t.units.length} units; the limit is ${Math.floor(size / 80)} at ${size} pts.`);
  const tough = t.units.reduce((a, d) => a + totalWounds(d), 0);
  if (tough > (size / 40) * 3) out.push(`${tough} total Tough; the limit is ${Math.floor(size / 40) * 3} at ${size} pts.`);
  for (const d of t.units) if (d.points > size * 0.35) out.push(`${d.name} costs more than 35% of the team.`);
  const names = new Map<string, number>();
  for (const d of t.units) names.set(d.name, (names.get(d.name) ?? 0) + 1);
  for (const [n, c] of names) if (c > 1 + k) out.push(`${c} copies of ${n}; the limit is ${1 + k} at ${size} pts.`);
  return out;
}

export type LocalMode = 'hotseat' | 'ai';
export interface Save { mode: LocalMode; state: GameState; ai?: string }
export const saveGame = (g: Save | null) => (g ? write(SAVE, g) : localStorage.removeItem(SAVE));
export function loadGame(): Save | null {
  const g = read<Save>(SAVE);
  return g?.state?.v === STATE_VERSION && (g.mode === 'ai' || g.mode === 'hotseat') ? g : null;
}

/** The latest online game this browser hosted. Only the host has the dice seed, so only the host can go on with a game. */
export const saveOnline = (s: GameState | null) => (s ? write(ONLINE, s) : localStorage.removeItem(ONLINE));
export function loadOnline(): GameState | null {
  const s = read<GameState>(ONLINE), pair = (v: unknown) => Array.isArray(v) && v.length === 2;
  return s?.v === STATE_VERSION && s.phase !== 'over' && Array.isArray(s.units) && s.units.length > 0 && Array.isArray(s.log) && pair(s.names) && pair(s.teams) && pair(s.spells) ? s : null;
}

export const playerName = () => str(read<string>(NAME), 20, '');
export const setPlayerName = (n: string) => write(NAME, n.trim().slice(0, 20));
