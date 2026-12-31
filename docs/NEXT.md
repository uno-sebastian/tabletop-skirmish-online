# Next: finish the branch `three-teams`

Written 2026-12-31. Work in the worktree `.claude/worktrees/three-teams`. Everything is committed, and the latest commits are not
pushed: ask the user before pushing, opening a pull request or merging. Delete this file once all is done.

Only OPR's own special rules are allowed, also for new teams. The user said so on 2026-12-31.

## Done

1. **Faster `npm test`**: about 25 s on a quiet computer, was 76 s. Teams play in a ring, `VITE_PAIRS=all` plays every pairing.
   The engine checks cheap things first and remembers its last route searches (`flood` in `movement.ts`), with the same moves as before.
2. **Tactical compared with `main`'s**: only shooting after a rush stayed. Figures in `docs/ai-roadmap.md`.
3. **Slowest move**: 137 ms for Tactical and 217 ms for Official, in one game per team with nothing else running. That was before the
   teams were balanced, and from one seed.
4. **Three more teams**: Thornmane Pack, Verdigris Order, Dawnward Vigil. Both AIs cast every spell, which `tests/ai/tactical.test.ts` checks.
5. **Balance**: all nine teams, both AIs, two seeds each. All score 40% to 63%, was 28% to 75%. This changed Cinder, Canopy, Foundry,
   Verdigris and Vigil, and the prices of Unpredictable and Versatile Expert in `points.ts`. The Verdigris Order is no longer Slow.
6. **On the table**: all six new teams were looked at in the browser, with no errors. Their looks have not changed since.
7. **Docs**: README, skills, roadmap and backlog.

## Merged on the night of 31 December 2026

`ai-difficulty` and `challenge-bonuses` are in local `main` (461 unit tests, 78 browser tests and the build passed), and `main` is
in this branch (471 unit tests pass, in 30 s). `STATE_VERSION` is 11. Nothing is pushed: only the user decides that.

## To do

1. `npm run build` and `npm run test:e2e` on this branch.
2. Time the slowest move in single games on a few seeds, for every opponent, with nothing else running. The aim is under 300 ms.
3. Balance of the nine teams with Official and Tactical, two seeds each (`--games 648`). If the Vigil or the Canopy is outside 40-60%,
   small changes, at most two rounds.
4. Measure the difficulty levels and the challenge bonuses again: their figures come from the old three teams.
5. Update README.md, the skills, docs/ai-roadmap.md and TODO.md, then delete this file.
6. Ask the user about pushing.
