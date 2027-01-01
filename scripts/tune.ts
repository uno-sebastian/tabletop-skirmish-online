/**
 * Looks for better WEIGHTS for the Tactical AI by playing it against itself. Usage:
 *   npm run tune -- --games 1200 --rounds 2 --seed 100 [--from '{"fear":0.3}'] [--json out.json]
 * Every game of a round plays two opposite nudges of all weights against each other, so each game says something about every weight.
 * A line through the results gives the direction that wins. Then steps of several lengths in that direction play the weights they started
 * from, and the best one is kept if it clearly wins. Confirm the result with `--check '{"fear":0.3}'` on a seed that wasn't used here.
 * Boards take turns with all teams and maps. 1200 games are about 4 minutes, and each round plays twice that many.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tactical, WEIGHTS, type Weights } from '../src/ai/tactical';
import { playMatch } from '../src/ai/match';
import { BUILTIN } from '../src/data/teams';
import { MAPS } from '../src/engine/maps';

const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
type Key = keyof Weights;
const KEYS = Object.keys(WEIGHTS) as Key[];
/** How far one nudge goes: most weights change by up to a third or so. */
const NUDGE = 0.3, STEPS = [0.15, 0.3, 0.5];

interface Job { a: Partial<Weights>; b: Partial<Weights>; board: number; side: 0 | 1; seed: number }
/** 1 if `a` won, 0 if `b` did. */
function play({ a, b, board, side, seed }: Job): number {
  const A = tactical({ weights: a }), B = tactical({ weights: b }), n = BUILTIN.length;
  const teams: [typeof BUILTIN[0], typeof BUILTIN[0]] = [BUILTIN[board % n], BUILTIN[(board + 1 + Math.floor(board / n)) % n]];
  const { winner } = playMatch(side ? [B, A] : [A, B], teams, seed * 100_003 + board * 7919, undefined, MAPS[Math.floor(board / n) % MAPS.length].id);
  return winner === 'draw' ? 0.5 : +(winner === side);
}

/** Plays games in as many processes as there is room for. Each takes the next game when it is done with one. */
async function playAll(jobs: Job[]): Promise<number[]> {
  const out = new Array<number>(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, Math.min(10, availableParallelism() - 2))) }, () => new Promise<void>((ok, bad) => {
    const c = fork(fileURLToPath(import.meta.url), { execArgv: process.execArgv });
    let end = false;
    const give = () => { const i = next++; if (i < jobs.length) c.send({ i, job: jobs[i] }); else { end = true; c.send({ i: -1 }); } };
    c.on('message', m => { const { i, r } = m as { i: number; r: number }; out[i] = r; give(); });
    c.on('exit', code => (end ? ok() : bad(new Error(`Worker stopped with code ${code}`))));
    give();
  })));
  return out;
}

/** Repeatable random numbers, for choosing the nudges. */
function random(seed: number) {
  let h = seed >>> 0;
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const nudged = (w: Weights, by: Record<string, number>, k: number): Weights => Object.fromEntries(KEYS.map(n => [n, +(w[n] * Math.exp(k * by[n])).toFixed(3)])) as Weights;
/** Each board twice, with the sides swapped. */
const match = (a: Partial<Weights>, b: Partial<Weights>, games: number, seed: number): Job[] => Array.from({ length: games }, (_, i) => ({ a, b, board: i >> 1, side: (i % 2) as 0 | 1, seed }));
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const show = (p: number, n: number) => `${(p * 100).toFixed(1)}% +/- ${(196 * Math.sqrt(Math.max(p * (1 - p), 0.01) / n)).toFixed(1)}`;

async function main() {
  const games = Math.ceil(+arg('games', '1200') / 2) * 2, seed = +arg('seed', '100'), check = arg('check', '');
  if (check) {
    const r = await playAll(match(JSON.parse(check), {}, games, seed));
    console.log(`${check}\nagainst the weights in tactical.ts: ${show(mean(r), games)} over ${games} games on seed ${seed}`);
    return;
  }
  let now: Weights = { ...WEIGHTS, ...JSON.parse(arg('from', '{}')) };
  for (let round = 0; round < +arg('rounds', '2'); round++) {
    const roll = random(seed * 31 + round), t0 = Date.now();
    // One nudge for both games on a board.
    const nudges = Array.from({ length: games / 2 }, () => Object.fromEntries(KEYS.map(k => [k, roll() < 0.5 ? -1 : 1])) as Record<Key, number>);
    const res = await playAll(nudges.flatMap((by, i) => ([0, 1] as const).map((side): Job => ({ a: nudged(now, by, NUDGE), b: nudged(now, by, -NUDGE), board: i, side, seed: seed + round * 10 }))));
    // With independent nudges of equal size, the best line is the average of result times nudge.
    const pull = Object.fromEntries(KEYS.map(k => [k, mean(res.map((r, i) => (r - 0.5) * nudges[i >> 1][k]))])) as Record<Key, number>;
    const most = Math.max(...KEYS.map(k => Math.abs(pull[k]))), dir = Object.fromEntries(KEYS.map(k => [k, pull[k] / most]));
    console.log(`Round ${round + 1}, pull of each weight, +/- ${(196 * 0.5 / Math.sqrt(games)).toFixed(1)}: ${KEYS.map(k => `${k} ${(pull[k] * 100).toFixed(1)}`).join(', ')}`);
    const tries = STEPS.map(k => nudged(now, dir, k)), each = Math.ceil(games / STEPS.length / 2) * 2;
    const scores = await playAll(tries.flatMap(w => match(w, now, each, seed + round * 10 + 5)));
    const avg = tries.map((_, i) => mean(scores.slice(i * each, (i + 1) * each))), top = avg.indexOf(Math.max(...avg));
    console.log(`Steps ${STEPS.map((k, i) => `${k}: ${show(avg[i], each)}`).join(', ')} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    if (avg[top] < 0.52) { console.log('No step wins, so this is as good as it gets.'); break; }
    now = tries[top];
    console.log(JSON.stringify(now));
  }
  const out = arg('json', '');
  if (out) writeFileSync(out, JSON.stringify(now, null, 1));
}

if (process.send) process.on('message', ({ i, job }: { i: number; job: Job }) => { if (i < 0) process.exit(0); process.send!({ i, r: play(job) }); });
else await main();
