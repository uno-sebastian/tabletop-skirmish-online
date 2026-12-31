# Next: part 5 of the browser tests is slow in CI

Written 2026-12-30, not started. Delete this file once it is done.

## Where things stand

All 14 requests of 2026-12-30 are on `main`, pushed and published. CI passed: run 52885677669, on commit `9f0ac36`. **Ask before pushing**, as a
push to `main` publishes the site.

## The problem

`npm run test:e2e:part -- 5/8` took 6 min 48 s in that run. The other seven parts took 3 to 4¼ minutes, so everything waits for this one. It was
planned for 174 s of tests and took 384 s. From the run's own reports:

| Test in part 5 | Planned | Took |
| --- | --- | --- |
| `online.spec.ts`: a game that was left can be resumed with a new code | none, so it counted as average (19 s) | 85 s |
| `play.spec.ts`: throw the dice by hand, without giving away the result | 23 s | 72 s |
| `sound.spec.ts`: hear a unit picked up, set down and shooting | 14 s | 70 s |
| `play.spec.ts`: jump between platforms | 10 s | 47 s |

The other six took about as long as planned.

- **Known:** the new tests have no time in `tests/e2e/times.json`, so `scripts/split.ts` can't share them out well. Others without one that are long:
  the two about a loss and a scream in `sound.spec.ts` (49 and 50 s, parts 6 and 8).
- **Not known:** why three older tests took 3 to 5 times as long as planned. It is one run, so it may have been a slow machine. Another suspect is `drag` in
  `tests/e2e/helpers.ts`, which since `9f0ac36` waits until the camera is still (`table.fly`). Check which of the three use it before blaming it.

## What to do

1. See whether the three are slow in other runs too. `gh workflow run deploy.yml --ref <branch>` starts one, and
   `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>` gets its times. If they are slow every time, find out why first, or the
   new times would only hide it.
2. Write a new `times.json` from about three runs: `npm run test:e2e:part -- times reports`. That alone should even out the parts.
3. Make the longest new tests shorter without checking less. The resume test plays a whole game to its end only to see that the save is deleted: it could
   start again from a state close to the end. The two scream tests could share one match, or start closer to the loss.

The user wants CI faster "without sacrificing good testing work", so no test is dropped and there are still no retries.

# Also: the scream test has too little time

`sound.spec.ts`: "a loss can come with a scream, once" waits 25 s for the loss screen, which takes about 24 s on this desktop (12 runs, 2026-12-30: 23.3 to
26.9 s, the same before and after the change to Easy). So it fails now and then: once in the full run, and in 2 of 4 runs on its own. Starting closer to the
loss, as step 3 above suggests, would fix it. Its twin without a scream has the same limit.
