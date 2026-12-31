# Next: finish the three new teams (branch `three-teams`)

Written 2026-12-30. Work in the worktree `.claude/worktrees/three-teams`. Pushed to GitHub as a branch, not merged: ask before merging or pushing to `main`. Delete this section once it is done.

The user asked for three more teams "and their correct ai, powers/magic/features", on a new branch from `main`.

## Done

- Teams in `src/data/teams.ts`: Pale Canopy (415 points, spells, Protected), Saltwind Corsairs (415, spells, Hit & Run Shooter, Quick Shot) and
  Obsidian Foundry (425, no spells, Fortified, Mend). They have six new paints, and use only rules the engine already had.
- Tactical (`src/ai/tactical.ts`): shoots after a rush with Quick Shot, walks healers to the wounded (`mendValue`), casters into range (`magicValue`), and picks
  the best spot after Hit & Run (`slip`). Official is unchanged on purpose, as it follows OPR's rules.
- `tests/ai/tactical.test.ts` is new, and there is a `games3` to `games5`. Tests that paired teams with `% 3` now use all of them. Two checks in
  `feats.test.ts` were too strict for the new teams: a blessing whose own text says "wound", and Mend, which is only told once it is done.

- `main` is merged in (`2761b1e`), with the faster browser tests.
- The crash "Out of charge reach" is fixed (`7ef5471`): `at()` in `src/ai/shared.ts` put units back with rounding errors, so an AI could find a route
  the engine didn't. **`main` still has this bug**, so the published game does too.
- All tests pass: 468 unit tests, 76 browser tests, and the build. The referee in `tests/ai/referee.ts` now knows Infiltrate, Repel Ambushers and
  Fast from a spell, which no team used before.
- `README.md` and the `army-builder` skill name all six teams.

## To do, in this order

1. **Fewer pairings in `npm test`.** It takes 76 s or more, where `CLAUDE.md` and `README.md` say 12 s, because `tests/ai/games.ts` plays every team
   against every team. The user doesn't want every combination. Suggested: a ring, where each team hosts only the next one in `BUILTIN`, with both AIs
   swapping sides. Every team then plays home and away with both AIs, and nine teams need 18 games instead of 162. Keep all pairings behind an
   environment variable, like `VITE_GAMES`. Then correct the times in the docs.
2. **Is the new Tactical better?** Not shown yet. After the crash fix it scored 53% +/- 12 against the old one (72 games, `--seed 101`, too few). Copy
   `git show main:src/ai/tactical.ts` to a temporary file and add it to `AIS`, along with one variant per feature. Do not commit these. Then drop
   what doesn't help. The runs that were planned, none of them started:
   - `tactical({ mend: 0 })`: `--teams foundry --games 320`
   - `tactical({ magic: 0 })`: `--teams mire,cinder,canopy,corsair --games 384`
   - a copy without the `slip` line in `choose`, and a copy with `quick = false`: `--teams corsair --games 320` each
   - the old one: all teams, `--games 432`. Keep `--games` a multiple of 72 for all teams, so that every pairing is played equally often.
3. **Speed.** Not timed yet. Time a single game with nothing else running: the aim is under 300 ms for the slowest move.
4. **Three more teams**, asked for by the user on 2026-12-30, each based on a Kill Team team:
   - Fellgor Ravagers: https://assets.warhammer-community.com/kt3_fellgor_ravagers_online_rules_eng_20-poatqflin9-emxiyix26w.pdf
   - Plague Marines (Death Guard): https://assets.warhammer-community.com/killteam_teamrules_plague_marines_eng_06.11-jxlbddo5j3.pdf
   - Angels of Death: https://assets.warhammer-community.com/rules-downloads/kill-team/team-rules/angels-of-death/killteam_teamrules_angelsofdeath_eng_02.10.24.pdf

   Take the way they play, not their names, texts or profiles: the built-in teams are original. Prefer rules the engine already has.
5. **Balance.** All nine teams, both AIs, two seeds each, then adjust. Too few games so far to act on, but two small runs agree that Cinder is strong
   (27-6 and 14-3) and the Foundry weak (14-18 and 3-13).
6. **Look at the six new teams on the table** in the browser. Nobody has yet.
7. **Docs.** `README.md` and the `army-builder` skill for nine teams, the baseline in `docs/ai-roadmap.md`, and what Tactical now does in the
   `ai-opponents` skill. Then remove this file.

Run one simulation at a time, and check first that no other session is running one, or the browser tests, which clash on ports 5199 and 9100. A game takes
about 1.2 s with 8 at once, so 400 games take about 8 minutes. Ask before pushing, opening a pull request or merging.
