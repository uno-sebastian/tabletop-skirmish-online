/**
 * Runs one of several equally long parts of the browser tests, for CI. Playwright's own shards hold equally many tests
 * instead, and some take fifty times as long as others. Usage:
 *   npm run test:e2e:part -- 2/4 [options for Playwright]
 *   npm run test:e2e:part -- time     measures every test the way CI runs it, and writes tests/e2e/times.json
 *   npm run test:e2e:part -- times reports     writes it from the reports in this folder, which CI saves with every run:
 *     gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { average, split } from './split';

const cli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url)), TIMES = fileURLToPath(new URL('../tests/e2e/times.json', import.meta.url));
interface Suite { title: string; file: string; suites?: Suite[]; specs: { title: string; file: string; tests: { results: { duration: number; status: string }[] }[] }[] }

/** Every test in a report, written the way `--test-list` wants it, with how long it took each time it passed. One that failed says nothing about that. */
function* specs(s: Suite, path: string[] = []): Generator<[string, number[]]> {
  for (const t of s.specs) yield [[t.file, ...path, t.title].join(' › '), t.tests.flatMap(x => x.results.filter(r => r.status === 'passed').map(r => r.duration))];
  for (const k of s.suites ?? []) yield* specs(k, [...path, k.title]);
}
/** The outermost suites are the files. */
const read = (json: string) => (JSON.parse(json).suites as Suite[]).flatMap(f => [...specs(f)]);
const list = () => read(execFileSync(process.execPath, [cli, 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 1e8 })).map(([k]) => k);
/** Writes the average times from these report files. */
function save(files: string[]) {
  const times = average(files.map(f => read(readFileSync(f, 'utf8')).flatMap(([k, all]) => all.map((ms): [string, number] => [k, ms]))));
  writeFileSync(TIMES, `${JSON.stringify(times, null, 1)}\n`);
  return times;
}

const [what = '', ...rest] = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'e2e-'));
let code = 1;
try {
  if (what === 'time') {
    const out = join(dir, 'times.json');
    code = spawnSync(process.execPath, [cli, 'test', '--reporter=list,json', ...rest], { stdio: 'inherit', env: { ...process.env, CI: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: out } }).status ?? 1;
    if (code) console.error('Not saved, because some tests failed.');
    else save([out]);
  } else if (what === 'times') {
    const files = globSync('**/*.json', { cwd: rest[0] }).map(f => join(rest[0], f));
    if (!files.length) throw new Error(`No reports in ${rest[0]}`);
    const times = save(files), missing = list().filter(t => !(t in times));
    console.log(`${Object.keys(times).length} tests timed, from ${files.length} reports`);
    if (missing.length) console.log(`No time yet, so they count as average ones:\n  ${missing.join('\n  ')}`);
    code = 0;
  } else {
    const [part, of] = what.split('/').map(Number);
    if (!(Number.isInteger(part) && Number.isInteger(of) && part >= 1 && part <= of)) throw new Error('Say which part, such as 2/4');
    const all = list(), mine = split(all, JSON.parse(readFileSync(TIMES, 'utf8')), of)[part - 1], file = join(dir, 'list.txt');
    writeFileSync(file, mine.tests.join('\n'));
    // Only CI keeps the times, as its machines are the ones that matter.
    const report = process.env.CI ? ['--reporter=list,json'] : [];
    if (process.env.CI) mkdirSync('e2e-times', { recursive: true });
    console.log(`Part ${part} of ${of}: ${mine.tests.length} of ${all.length} tests, about ${Math.round(mine.time)} s on the machine that timed them`);
    code = mine.tests.length ? spawnSync(process.execPath, [cli, 'test', `--test-list=${file}`, ...report, ...rest], { stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: `e2e-times/part-${part}.json` } }).status ?? 1 : 0;
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
process.exit(code);
