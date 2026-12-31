/**
 * AI against AI. Usage:
 *   npm run sim -- --a official --b tactical --games 60 --seed 1 [--teams meridian,mire] [--bonus tied,losing] [--json out.json]
 * Every board is played twice with the AIs swapping sides, so neither gets the better team or edge.
 * `--bonus` gives A some of OPR's challenge bonuses: activations, tied, losing, or all.
 * An AI against itself plays each board once, because swapping would repeat the same game, unless one has a bonus.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AIS } from '../src/ai';
import { playMatch } from '../src/ai/match';
import { MAPS } from '../src/engine/maps';
import { BUILTIN } from '../src/data/teams';
import type { Bonuses } from '../src/engine/types';

interface Row { seed: number; teams: [string, string]; aSide: 0 | 1; result: 'a' | 'b' | 'draw'; diff: number; rounds: number; wipeout: boolean; slowA: number; slowB: number }

const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const [a, b] = ['a', 'b'].map((k, i) => {
  const id = arg(k, i ? 'tactical' : 'official'), ai = AIS.find(x => x.id === id);
  if (!ai) { console.error(`Unknown AI "${id}". Choose from: ${AIS.map(x => x.id).join(', ')}`); process.exit(1); }
  return ai;
});
const games = Math.max(2, Math.ceil(+arg('games', '60') / 2) * 2), seed0 = +arg('seed', '1');
const only = arg('teams', '');
const teams = only ? only.split(',').map(id => {
  const t = BUILTIN.find(x => x.id === id);
  if (!t) { console.error(`Unknown team "${id}". Choose from: ${BUILTIN.map(x => x.id).join(', ')}`); process.exit(1); }
  return t;
}) : BUILTIN;
const map = arg('map', 'random');
if (!MAPS.some(m => m.id === map)) { console.error(`Unknown map "${map}". Choose from: ${MAPS.map(m => m.id).join(', ')}`); process.exit(1); }
const EXTRAS = ['activations', 'tied', 'losing'], asked = arg('bonus', '').split(',').filter(Boolean), extras = asked.includes('all') ? EXTRAS : asked;
for (const x of extras) if (!EXTRAS.includes(x)) { console.error(`Unknown bonus "${x}". Choose from: ${EXTRAS.join(', ')}, all`); process.exit(1); }
const bonusFor = (side: 0 | 1): Bonuses | null => (extras.length ? { side, activations: extras.includes('activations'), tied: extras.includes('tied'), losing: extras.includes('losing') } : null);
const pairs = teams.flatMap(x => teams.map(y => [x, y] as const));

function run(i: number): Row {
  const swap = a !== b || extras.length > 0, board = swap ? Math.floor(i / 2) : i, side = (swap ? i % 2 : 0) as 0 | 1;
  const [x, y] = pairs[board % pairs.length], seed = seed0 * 100_003 + board * 7919;
  const r = playMatch(side ? [b, a] : [a, b], [x, y], seed, undefined, map, bonusFor(side));
  const mine = r.score[side], theirs = r.score[side ? 0 : 1];
  return {
    seed, teams: [x.id, y.id], aSide: side, result: r.winner === 'draw' ? 'draw' : r.winner === side ? 'a' : 'b',
    diff: mine - theirs, rounds: r.rounds, wipeout: r.wipeout, slowA: r.slowest[side], slowB: r.slowest[side ? 0 : 1],
  };
}

if (process.send) {
  process.on('message', (list: number[]) => { process.send!(list.map(run), () => process.exit(0)); });
} else {
  const n = Math.min(games, Math.max(1, Math.min(8, availableParallelism() - 2)));
  const t0 = Date.now();
  const parts = await Promise.all(Array.from({ length: n }, (_, k) => new Promise<Row[]>((ok, bad) => {
    let got: Row[] | null = null;
    const c = fork(fileURLToPath(import.meta.url), process.argv.slice(2), { execArgv: process.execArgv });
    c.on('message', m => { got = m as Row[]; });
    c.on('exit', code => (got ? ok(got) : bad(new Error(`Worker stopped with code ${code}`))));
    c.send(Array.from({ length: games }, (_, i) => i).filter(i => i % n === k));
  })));
  const rows = parts.flat();
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const w = count(r => r.result === 'a'), l = count(r => r.result === 'b'), d = games - w - l;
  // Draws count half. The margin is a 95% interval.
  const p = (w + d / 2) / games, margin = 1.96 * Math.sqrt(Math.max(p * (1 - p), 0.01) / games);
  const avg = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0) / games;
  if (extras.length) console.log(`${a.id} has ${extras.join(', ')}`);
  console.log(`${a.id} v ${b.id}: ${w} won, ${l} lost, ${d} drawn in ${games} games (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  console.log(`${a.id} score ${(p * 100).toFixed(0)}% +/- ${(margin * 100).toFixed(0)}${Math.abs(p - 0.5) < margin ? ', too close to call' : ''}`);
  console.log(`Objective lead ${avg(r => r.diff).toFixed(2)}, wipe-outs ${count(r => r.wipeout)}, slowest move ${Math.max(...rows.map(r => r.slowA)).toFixed(0)} / ${Math.max(...rows.map(r => r.slowB)).toFixed(0)} ms`);
  console.log('\nTeam results, whoever plays them:');
  for (const t of teams) {
    const g = rows.flatMap(r => r.teams[0] === r.teams[1] ? [] : r.teams.map((id, i) => ({ id, r, i }))).filter(x => x.id === t.id);
    const won = g.filter(({ r, i }) => r.result !== 'draw' && (r.result === 'a') === (r.aSide === i)).length;
    const drew = g.filter(({ r }) => r.result === 'draw').length;
    if (g.length) console.log(`  ${t.name}: ${won} won, ${g.length - won - drew} lost, ${drew} drawn`);
  }
  const out = arg('json', '');
  if (out) { writeFileSync(out, JSON.stringify({ a: a.id, b: b.id, bonus: extras, games, seed: seed0, rows }, null, 1)); console.log(`\nEvery game saved to ${out}`); }
}
