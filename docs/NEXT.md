# Next: green CI, then faster CI

Written 2026-12-30, on branch `fix-climb-test` (pushed up to `a05ca4b`, no pull request yet). Delete this file once it is done.

**Goal:** the GitHub Action passes reliably, and takes about 3 to 4 minutes instead of 6 to 8, with every test kept.

## Where things stand

- All features are built. Everything passes locally: 416 unit tests, 62 browser tests.
- Neither CI run has passed. Each failed on one browser test, a different one each time:

| Run | Browser parts 1 to 4, minutes | Failed |
|---|---|---|
| 52812712079 | 5.2, 5.0, 4.1, 7.8 | `feats.spec.ts`, "a special rule is called out". Fixed in `a05ca4b`, and passed in the next run |
| 52815440727 | 4.3, 5.1, 5.7, 5.9 | `play.spec.ts:636`, "dice out on the battlefield can be flicked across the tray". **Not fixed** |

- Nearly all the time is browser tests. Setup is about 10 s a job, and the unit tests take about a minute alongside.
- Pushing a branch doesn't start CI. It runs for `main`, for pull requests, or with
  `gh workflow run deploy.yml --ref fix-climb-test`.

## Step 1: fix the dice test

It failed at line 655: `ways` was `[true, true, false, false, false, true, true, true]`, so the dice went back into the tray
during the sweep across it.

Likely cause, not yet proven: dice go back in when the pointer rests over the tray for `DWELL` = 300 ms (`src/ui/table/grip.ts`).
The test makes 8 moves and asks the page for `holding` after each. On a slow machine one of those gaps can pass 300 ms, which
is a real rest as far as the game can tell.

1. Prove it: note the time of each move in the page, or add a wait of over 300 ms between two moves, and see the same pattern.
2. If so, fix the test and leave `DWELL` alone. For example, note `holding` in the page on each `pointermove`, and send the
   moves without asking in between. The exact timing is already covered by `tests/builder/grip.test.ts`.
3. If it isn't, look for a real bug in `Grip.rest` or in how `dice.ts` calls it on slow frames.
4. Look through the other browser tests for the same two faults: a real-time limit in the game that a slow test can overrun,
   and reading something before the next frame has been drawn.

Done when: it passes 5 times with `CI=1 npx playwright test play -g "flicked across the tray" --repeat-each=5`.

## Step 2: eight parts instead of four

In `.github/workflows/deploy.yml`: `part: [1, ..., 8]`, `/8` in the command, and "of 8" in the job name. The repository is
public, so standard machines cost nothing. `scripts/split.ts` already takes any number of parts.

The browser tests add up to about 22 minutes of machine time, so 8 parts come to just under 3 minutes each if evenly dealt.
The limit is the longest single test, a whole game against the AI, at about 2 minutes.

## Step 3: timings from GitHub's own machines

`tests/e2e/times.json` was measured on the home computer, and lacks 5 of the 62 tests.

1. Have each part also write Playwright's JSON report (`PLAYWRIGHT_JSON_OUTPUT_NAME`, as `time` does in `scripts/e2e.ts`) and
   upload it, also when it passes.
2. Add a way to `scripts/e2e.ts` to build `times.json` from a folder of those reports. Leave out tests that failed.
3. Use the average of two or three runs. The machines differ: the same part 4 took 7.8 minutes once and 5.9 the next time.
   So expect a modest gain from this step, and don't chase perfectly equal parts.

## Step 4: check it

1. `npm test`, `npm run build` and `npm run test:e2e`.
2. **Ask before pushing.** Then start CI by hand, and run it three times. All three must pass.
3. Update the CI notes in `.claude/skills/app-architecture/SKILL.md` and, if needed, the README.
4. Ask whether to open a pull request into `main`. Merging publishes the site.

## Not doing

- Automatic retries: they would have hidden the timing faults found so far.
- Dropping or shortening the two whole AI games: nothing else plays a full match against each AI.
- Skipping browser tests for some changes.
- Two tests at once on each machine: drawing without a graphics card is slow enough already. Only worth a try if step 2 isn't
  enough, and only kept if repeated runs stay steady.
