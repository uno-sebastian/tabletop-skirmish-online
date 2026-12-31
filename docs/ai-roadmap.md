# AI roadmap

Two opponents exist: **Official** (OPR's solo rules, the default) and **Tactical** (scores each move one step ahead).
Both plug into the same `AI` interface, and `npm run sim` measures any two against each other.

## Baseline

Official v Tactical was measured in December 2026 with the first three teams, before the nine teams were balanced:
Official won 33, lost 151, drew 16 (`--games 200 --seed 5`), a 21% score, +/- 6.

The nine teams, measured 31 December 2026 with `--games 648` on seeds 31 and 32 for each AI against itself. Draws count
half, mirror matches are left out, and each figure is +/- 6.

| Team | Official | Tactical |
| --- | --- | --- |
| Meridian Wardens | 51% | 50% |
| Mire Brood | 55% | 54% |
| Cinder Reclaimers | 48% | 52% |
| Pale Canopy | 46% | 40% |
| Saltwind Corsairs | 51% | 56% |
| Obsidian Foundry | 44% | 47% |
| Thornmane Pack | 50% | 46% |
| Verdigris Order | 44% | 47% |
| Dawnward Vigil | 63% | 58% |

Single seeds differ by up to 14 points for one team, so confirm on a second seed.

Tried and dropped, because over 640 to 960 games they scored 50.6% to 51.4% against Tactical without them: walking healers to
the wounded, walking casters into range, and choosing the safest spot after Hit & Run. Shooting after a rush with Quick Shot
stayed: 53.5% over 640 games, though only 51% +/- 5 in 400 later ones.

Results from before this date for an AI against itself counted every game twice, so ignore them.

## Next steps, in order

1. **Difficulty levels from what we have.** Easy: Tactical that sometimes picks its second or third choice. Cautious and
   Aggressive: Tactical with different weights. Cheap, and gives players variety.
   *Done when:* each level beats the one below it at least 60% of the time over 200 games.
2. **OPR's challenge bonuses** for the Official AI: D3 activations, and bonuses when tied or behind. These are listed as
   `solo.challenge.*` in `rules/solo.json`. They need engine support, because they change dice rolls and turn order. Tracked in `TODO.md`.
3. **Automatic tuning.** A script that nudges `WEIGHTS` in `tactical.ts`, plays a few hundred games, and keeps what wins.
   *Done when:* tuned weights beat the hand-picked ones over 400 games on seeds not used for tuning.
4. **Two-step lookahead.** For its best five or so moves, Tactical also considers the enemy's best reply. Use average damage
   (`expected()`) instead of rolling dice. Run it in a Web Worker so the page stays responsive.
   *Done when:* beats Tactical at least 60% over 200 games, under 1 second per move.
5. **Search with simulated games** (Monte Carlo tree search). Play many quick games ahead with Tactical or Official making
   both sides' moves. The match runner and pure engine already allow this; the engine would need to be faster, mostly in
   route finding.
6. **Watch mode.** AI against AI on the board, to see why an AI loses instead of only how often.

7. **Tactical and jumping.** Neither AI ever jumps between platforms.

## Speed

The slowest move is about 220 ms on a desktop with nothing else running, and the average is 10 ms. Nearly all of it is
route finding. `npm run sim` reports 3 to 4 times that, because it plays 8 games at once.

## Measuring

- 60 games detects only large differences (about 13 points either way). Use 200 or more before accepting a change.
- Tune on one `--seed` and confirm on another.
- Look at team results too: an AI that only wins with one team has learned the team, not the game.
