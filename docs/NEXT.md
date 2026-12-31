# Next: merge the faster browser tests

Written 2026-12-30, on the branch `faster-ci-tests`. Delete this file once it is done. **Ask before pushing or merging to `main`**, as that
publishes the site. The user agreed to pushing this branch and running CI on it.

## The problem

Part 5 of 8 took 6 min 48 s in run 52885677669, against 3 to 4¼ minutes for the others. Three older tests took 3 to 5 times their usual time.

## What was found

- In the three runs before, those tests took their usual time: throwing dice by hand 20 to 25 s, jumping 9 to 10 s, hearing a unit 10 to 18 s.
- They ran right after "a game that was left can be resumed", which never closed its pages. Measured by the browser's own CPU time, drawing in
  software: an idle page uses 0.1 cores, **a finished game about 4**, and none once closed. A CI machine has about that many.
- So this is the likely cause, and the times in CI are normal again since it was fixed. Not to blame: `drag` (two of the three never use it), and the game code of
  `9f0ac36` (the jump test took as long before it as after).

## What was changed, in tests only

- `tidy` in `tests/e2e/helpers.ts` closes such pages after each test in `online.spec.ts`.
- The resume test sets its saved game to the last round, so it plays one round to the end instead of four.
- The two scream tests roll 4 fixed attacks instead of 12 random ones. That saves a little time.

Locally the unit tests pass, and so does every browser test: 74 in one full run, and the two scream tests after their dice were corrected.

## The result

CI run 52896633387, on `9a87696`, passed. Part 5 took 171 s instead of 408, and the longest part (6) took 239 s. Throwing dice by hand is back to
17 s, jumping to 6 s, hearing a unit to 11 s. The resume test went from 85 to 29 s, the scream tests from about 50 to 46 and 36 s.

## What to do

1. Merge to `main` and push, once the user says so. That publishes the site.
2. Optional: a new `times.json` from about three runs, which would even out the parts a little more (they now take 146 to 239 s). Runs on one branch
   cancel each other, so start them one after the other. `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>` for each, then
   `npm run test:e2e:part -- times reports`. Don't commit `reports`.
3. Delete this file.

No test is dropped and there are no retries: the user wants CI faster "without sacrificing good testing work".

## Afterwards

- A finished game probably keeps a player's computer busy too, while the end screen is open. Find out what keeps drawing. A real graphics card will
  cope better than the software drawing this was measured with.
- `ai-difficulty` and `three-teams` are separate branches with worktrees and handovers of their own. Neither is ready to merge.
- Browser tests in two worktrees at once clash on ports 5199 and 9100, and spoil each other's timings.
