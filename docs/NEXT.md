# Next: finish the three new teams (branch `three-teams`)

Written 2026-12-30. Work in the worktree `.claude/worktrees/three-teams`. Pushed to GitHub as a branch, not merged: ask before merging or pushing to `main`. Delete this section once it is done.
The part below, about slow browser tests, is handled on another branch (`faster-ci-tests`): leave it alone here.

The user asked for three more teams "and their correct ai, powers/magic/features", on a new branch from `main`.

## Done

- Teams in `src/data/teams.ts`: Pale Canopy (415 points, spells, Protected), Saltwind Corsairs (415, spells, Hit & Run Shooter, Quick Shot) and
  Obsidian Foundry (425, no spells, Fortified, Mend). They have six new paints, and use only rules the engine already had.
- Tactical (`src/ai/tactical.ts`): shoots after a rush with Quick Shot, walks healers to the wounded (`mendValue`), casters into range (`magicValue`), and picks
  the best spot after Hit & Run (`slip`). Official is unchanged on purpose, as it follows OPR's rules.
- `tests/ai/tactical.test.ts` is new, and there is a `games3` to `games5`. Tests that paired teams with `% 3` now use all of them. Two checks in
  `feats.test.ts` were too strict for the new teams: a blessing whose own text says "wound", and Mend, which is only told once it is done.

## To do, in this order

1. **A crash.** `npm run sim -- --a tactical --b tactical --games 160 --seed 21 --teams corsair` is the place to look: the same options, but against the old
   Tactical, ended in `RuleError: Out of charge reach` (`activate` in `src/engine/game.ts`). An AI chose a charge that the engine refused. Not known: which AI,
   and whether it is older than this branch. Things to check: the AIs call `chargePath(..., max, false)` and the engine leaves the last argument out, and
   Following Wind gives Fast, which no other team's spells do. Write a failing test first.
2. **Is the new Tactical better?** Not shown yet. Against the old one: 49% +/- 8 over 144 games with all teams, 47% +/- 8 over 160 with only the Foundry.
   Compare by copying `main`'s `tactical.ts` to a temporary file and adding it to `AIS`. Try the `mend` and `magic` weights at 0 one at a time, and drop what doesn't help.
3. **Speed.** Its slowest move was 1.2 to 1.4 s with 8 games at once on a busy machine (the old one: 0.7 to 1.7 s). Time a single game: the aim is under 300 ms.
4. **Balance.** One run only, 40 games a team, Tactical: Cinder 27-6, Corsairs 20-15, Mire 17-15, Foundry 14-18, Canopy 12-23, Meridian 7-20. Too few to act on. Run
   both AIs on two seeds, then adjust.
5. **All the tests.** The whole unit suite has not been run since the last changes. An earlier run had 5 failures and only 2 were looked at (points and call-outs, both fixed).
   The browser tests have not been run, and nobody has looked at the new teams on the table.
6. **Docs.** `README.md`, the `army-builder` skill ("three built-in teams"), and the baseline in `docs/ai-roadmap.md`.

The machine was at full load from this and another session. Run one simulation at a time.

---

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
