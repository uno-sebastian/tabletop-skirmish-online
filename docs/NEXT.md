# Next: measure the faster browser tests in CI

Written 2026-12-30, on the branch `faster-ci-tests`. Delete this file once it is done. **Ask before pushing or merging to `main`**, as that
publishes the site. The user agreed to pushing this branch and running CI on it.

## The problem

Part 5 of 8 took 6 min 48 s in run 52885677669, against 3 to 4¼ minutes for the others. Three older tests took 3 to 5 times their usual time.

## What was found

- In the three runs before, those tests took their usual time: throwing dice by hand 20 to 25 s, jumping 9 to 10 s, hearing a unit 10 to 18 s.
- They ran right after "a game that was left can be resumed", which never closed its pages. Measured by the browser's own CPU time, drawing in
  software: an idle page uses 0.1 cores, **a finished game about 4**, and none once closed. A CI machine has about that many.
- So this is the likely cause. It is not proven until CI shows it. Not to blame: `drag` (two of the three never use it), and the game code of
  `9f0ac36` (the jump test took as long before it as after).

## What was changed, in tests only

- `tidy` in `tests/e2e/helpers.ts` closes such pages after each test in `online.spec.ts`.
- The resume test sets its saved game to the last round, so it plays one round to the end instead of four.
- The two scream tests roll 4 fixed attacks instead of 12 random ones. Whether that saves time is not known.

Locally the unit tests pass, and so does every browser test: 74 in one full run, and the two scream tests after their dice were corrected.

## What to do

1. Look at the CI run started on this branch: `gh run list --branch faster-ci-tests`. Are the three tests back to their usual time?
2. Get about three runs. Start more with `gh workflow run deploy.yml --ref faster-ci-tests`, **one after the other**: a new run cancels one that
   is still going on the same branch.
3. `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>` for each, then `npm run test:e2e:part -- times reports`. Don't
   commit `reports`. Check that the parts come out even.
4. Delete this file, and ask before merging to `main`.

No test is dropped and there are no retries: the user wants CI faster "without sacrificing good testing work".

## Afterwards

- A finished game probably keeps a player's computer busy too, while the end screen is open. Find out what keeps drawing. A real graphics card will
  cope better than the software drawing this was measured with.
- `ai-difficulty` and `three-teams` are separate branches with worktrees and handovers of their own. Neither is ready to merge.
- Browser tests in two worktrees at once clash on ports 5199 and 9100, and spoil each other's timings.
