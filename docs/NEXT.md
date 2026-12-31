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
