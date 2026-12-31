# Backlog

- **Dawnward Vigil balance.** It still wins a little too often with the Official AI (61%), see `docs/ai-roadmap.md`.
- **Easy's slowest moves** come close to the 300 ms aim, because it looks for a charge route with every unit and not only the promising ones.
- **Auras** and the rarer army book rules, marked `missing` in `rules/army.json`.
- **AIs that jump** between platforms.
- **Splitting Blast hits.** The official rules let the defender choose, and the game does it by itself. Only if it is wanted: it was
  discussed on 2026-12-30 and not asked for.
- **A finished game keeps drawing.** With the end screen open, a page used about 4 processor cores, against 0.1 for an idle
  one. That was measured with software drawing, so a real graphics card will cope better. Find out what keeps drawing.
- **Browser tests in two worktrees at once** clash on ports 5199 and 9100.
- **The scream tests have little time to spare.** "a loss can come with a scream, once" in `sound.spec.ts` waits up to 25 s for the loss
  screen, which took 22.8 to 23.8 s in 6 runs on 2026-12-30, even with fewer dice. Find out what takes so long, or start closer to the loss.
  Its twin without a scream has the same limit.

Plans for the AIs are in `docs/ai-roadmap.md`.
