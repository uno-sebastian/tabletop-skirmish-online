/**
 * Runs one of several equally long parts of the browser tests, for CI. Playwright's own shards hold equally many tests
 * instead, and some take fifty times as long as others. Usage:
 *   npm run test:e2e:part -- 2/4 [options for Playwright]
 *   npm run test:e2e:part -- time     measures every test the way CI runs it, and writes tests/e2e/times.json
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { split } from './split';

const cli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url)), TIMES = fileURLToPath(new URL('../tests/e2e/times.json', import.meta.url));
interface Suite { title: string; file: string; suites?: Suite[]; specs: { title: string; file: string; tests: { results: { duration: number }[] }[] }[] }

/** Every test in a report, written the way `--test-list` wants it, with how long it took. */
function* specs(s: Suite, path: string[] = []): Generator<[string, number]> {
  for (const t of s.specs) yield [[t.file, ...path, t.title].join(' › '), Math.max(0, ...t.tests.flatMap(x => x.results.map(r => r.duration)))];
  for (const k of s.suites ?? []) yield* specs(k, [...path, k.title]);
}
/** The outermost suites are the files. */
const read = (json: string) => (JSON.parse(json).suites as Suite[]).flatMap(f => [...specs(f)]);

const [what = '', ...rest] = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'e2e-'));
let code = 1;
try {
  if (what === 'time') {
    const out = join(dir, 'times.json');
    code = spawnSync(process.execPath, [cli, 'test', '--reporter=list,json', ...rest], { stdio: 'inherit', env: { ...process.env, CI: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: out } }).status ?? 1;
    // A test that failed says nothing about how long it takes.
    if (code) console.error('Not saved, because some tests failed.');
    else writeFileSync(TIMES, `${JSON.stringify(Object.fromEntries(read(readFileSync(out, 'utf8')).map(([k, ms]) => [k, +(ms / 1000).toFixed(1)])), null, 1)}\n`);
  } else {
    const [part, of] = what.split('/').map(Number);
    if (!(Number.isInteger(part) && Number.isInteger(of) && part >= 1 && part <= of)) throw new Error('Say which part, such as 2/4');
    const all = read(execFileSync(process.execPath, [cli, 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 1e8 })).map(([k]) => k);
    const mine = split(all, JSON.parse(readFileSync(TIMES, 'utf8')), of)[part - 1], list = join(dir, 'list.txt');
    writeFileSync(list, mine.tests.join('\n'));
    console.log(`Part ${part} of ${of}: ${mine.tests.length} of ${all.length} tests, about ${Math.round(mine.time)} s on the machine that timed them`);
    code = mine.tests.length ? spawnSync(process.execPath, [cli, 'test', `--test-list=${list}`, ...rest], { stdio: 'inherit' }).status ?? 1 : 0;
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
process.exit(code);
