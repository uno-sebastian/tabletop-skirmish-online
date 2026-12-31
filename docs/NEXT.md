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

## Done since the merge

- Build passes. Browser tests: 77 of 78 passed with 9 workers, and the failed one (hovering over units) passed 4 out of 4 alone. A full
  run with 6 workers is still to come, at the very end.
- Slowest move: at most 291 ms in a real build, after making route finding faster with exactly the same moves.
- Balance, two rounds, which is all that was allowed: every team is within 40-60% with both AIs, except the Vigil with Official (60.9%, +/- 6).

## To do

1. Difficulty levels and challenge bonuses again, with `--games 324 --seed 12`. Running; the other docs are already updated.
2. Put those figures in `docs/ai-roadmap.md`, and time the slowest moves once more with the final teams.
3. The user asked: when that is done, merge the branch `dice-window-margin` too (its work is separate from this).
4. `npm test`, `npm run build` and `npm run test:e2e -- --workers=6`, then delete this file.
5. Ask the user about pushing.
