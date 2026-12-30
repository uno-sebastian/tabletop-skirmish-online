# Next: check that CI is green, then use its timings

Written 2026-12-30, on branch `fix-climb-test`, no pull request yet. Delete this file once it is done.

**Goal:** the GitHub Action passes reliably, and takes about 3 to 4 minutes instead of 6 to 8, with every test kept.

## Done

- The dice test ("flicked across the tray") is fixed. Proven cause: a gap of over 300 ms between two mouse moves counts as a rest, and the
  test waited for the page at each move. The game was right, so only the test changed. Other tests with the same kind of fault were fixed too.
- The browser tests run in 8 parts, and each part saves its times as `browser-test-times-<part>`, kept for 7 days.
- Locally all pass: 417 unit tests, 62 browser tests, the build. The CI notes are in the `app-architecture` skill.

## Left

1. The user agreed to three CI runs of this branch, started by hand after the push of 2026-12-30. See
   `gh run list --branch fix-climb-test`. All three must pass. They have to go one after another, as a new run cancels the last:
   `gh workflow run deploy.yml --ref fix-climb-test`.
   The first, 52830190034, sat in the queue for over 2 hours with no job started, because of a GitHub outage ("Run start delays for
   Actions runners", from 20:05 UTC on 2026-12-30), not because of our workflow. Check https://www.githubstatus.com, then that run, before
   starting another: a new one would cancel it.
2. If one fails, find the cause. No retries, and no dropped or shortened tests. For the traces: `gh run download <run>`.
3. Make `tests/e2e/times.json` from those runs, which is still from the home computer and lacks 5 tests. For each run:
   `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>`, then `npm run test:e2e:part -- times reports`, and
   delete `reports`. Expect a modest gain, and don't chase perfectly equal parts.
4. Run `npm test`, delete this file, commit. **Ask before pushing.**
5. Ask whether to open a pull request into `main`. Merging publishes the site.
