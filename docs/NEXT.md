# Next: check that CI is green, then use its timings

Updated 2026-12-30, on branch `fix-climb-test`, no pull request yet. Delete this file once it is done.

**Goal:** the GitHub Action passes reliably, and takes about 3 to 4 minutes instead of 6 to 8, with every test kept.

Everything left needs GitHub's machines. Before starting, look at https://www.githubstatus.com: on 2026-12-30 an outage ("Run start delays
for Actions runners") kept run 52830190034 in the queue for 2 hours with no job started, so it was cancelled. If no job starts within about
10 minutes, tell the user and stop, rather than wait.

## Done

- The dice test ("flicked across the tray") is fixed. Proven cause: a gap of over 300 ms between two mouse moves counts as a rest, and the
  test waited for the page at each move. The game was right, so only the test changed. Other tests with the same kind of fault were fixed too.
- The online tests give a guest longer to join. A full run at home with CI's settings failed there once: the guest got in 0.6 s after the
  limit of 20 s. The connection was made at once, but both tables start up together, which takes 8 to 9 s even on a good day.
- The browser tests run in 8 parts, and each part saves its times as `browser-test-times-<part>`, kept for 7 days.
- `tests/e2e/times.json` has all 62 tests, but its times are from the home computer.
- Locally all pass: 417 unit tests, 62 browser tests, the build. The CI notes are in the `app-architecture` skill.

## Left

1. Push (**ask first**), then three CI runs of this branch, which the user agreed to on 2026-12-30. All three must pass. They have to go one
   after another, as a new run cancels the last: `gh workflow run deploy.yml --ref fix-climb-test`.
2. If one fails, find the cause. No retries, and no dropped or shortened tests. For the traces: `gh run download <run>`.
3. Make `tests/e2e/times.json` from those runs. For each run:
   `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>`, then `npm run test:e2e:part -- times reports`, and
   delete `reports`. Expect a modest gain, and don't chase perfectly equal parts.
4. Run `npm test`, delete this file, commit. **Ask before pushing.**
5. Ask whether to open a pull request into `main`. Merging publishes the site.
