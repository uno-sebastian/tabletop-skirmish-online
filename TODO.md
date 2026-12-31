# Backlog

- **OPR's AI challenge bonuses.** Optional extras for the Official AI, listed as `solo.challenge.*` in `rules/solo.json`:
  - activate D3 units each turn
  - +1 to hit while tied on objectives
  - +1 to hit and +1 to Defense rolls while behind on objectives

  These need a setting when starting a game, a field in `GameState` (bump `STATE_VERSION`), and changes to turn order and
  `profile()` in `combat.ts`.
- **Dawnward Vigil and Pale Canopy balance.** The Vigil wins a little too often and the Canopy too rarely, see `docs/ai-roadmap.md`.
- **Auras** and the rarer army book rules, marked `missing` in `rules/army.json`.
- **AIs that jump** between platforms.
- **Splitting Blast hits.** The official rules let the defender choose, and the game does it by itself. Only if it is wanted: it was
  discussed on 2026-12-30 and not asked for.
- **A finished game keeps drawing.** With the end screen open, a page used about 4 processor cores, against 0.1 for an idle
  one. That was measured with software drawing, so a real graphics card will cope better. Find out what keeps drawing.
- **Browser tests in two worktrees at once** clash on ports 5199 and 9100.

Plans for the AIs are in `docs/ai-roadmap.md`.
