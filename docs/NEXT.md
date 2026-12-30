# Next: use CI's timings to make it a little faster

Updated 2026-12-30. Delete this file once it is done.

**Goal:** the GitHub Action passes reliably and takes about 3 to 4 minutes, with every test kept.

## Done

- GitHub is back, and three runs in a row on `main` passed and were published: 52859774775 (12 minutes, just after the outage), 52862984641 and
  52865317098 (both a little over 4 minutes). The site is up to date with 286ee53.
- Every message and choice is at the bottom centre, and nothing is shown there while moves play out ("Watch the table" is gone). The rule and its
  exceptions are in the `app-architecture` skill; a test in `tests/e2e/play.spec.ts` fails if a message box is added elsewhere.

## Left

1. Make `tests/e2e/times.json` from those three runs. Their times are kept for 7 days, so until 2027-01-06. For each run:
   `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>`, then `npm run test:e2e:part -- times reports`, and delete `reports`.
   The file has times from the home computer, and none yet for the four "every message and choice" tests. Expect a modest gain, and don't chase
   perfectly equal parts.
2. Run `npm test`, delete this file, commit. **Ask before pushing**: a push to `main` publishes the site.

If a run fails, find the cause and fix it. No retries, and no dropped or shortened tests. For the traces: `gh run download <run>`.

## Asked, not decided

The user asked whether players should choose how dice cancel, as in Kill Team. In Firefight there is no such choice: one block die per hit. The advice
was to leave it, and that the defender's split of Blast hits, which the game does by itself, is the official choice to add if they want one. They
haven't asked for any change, so don't start on it.
