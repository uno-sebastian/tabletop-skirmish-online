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

## To do

1. `npm run test:e2e`. It has **not** been run since the engine, AI and team changes. Check first that no other session is running
   a simulation or browser tests, which clash on ports 5199 and 9100. Then `npm run build`, and fix what fails.
2. `npm test` once more. After the last team change only `builder.test.ts` was run. Just before it, everything passed except
   the points check in that file, which has since been fixed.
3. Time the slowest move again on a few seeds, now that the teams have changed.
4. Optional: the Vigil is still a little strong (63% and 58%) and the Canopy a little weak (46% and 40%). It is in `TODO.md`.
5. Ask the user about pushing and merging.

## For the merge

The branch `challenge-bonuses`, from the session "Dificulty", also changes `src/ai/shared.ts` (`meleeOut`), one line in
`src/ai/tactical.ts` (`spellWounds` takes the state first), `tests/ai/referee.ts` and `STATE_VERSION` (11). Its results were measured with
the old three teams. `main` still has the "Out of charge reach" crash that `7ef5471` fixes here.
