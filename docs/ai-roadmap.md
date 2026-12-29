# AI roadmap

Two opponents exist: **Official** (OPR's solo rules, the default) and **Tactical** (scores each move one step ahead).
Both plug into the same `AI` interface, and `npm run sim` measures any two against each other.

## Baseline

| Match | Games | Result |
| --- | --- | --- |
| Official v Tactical (`--games 200 --seed 5`) | 200 | Official won 38, lost 146, drew 16: a 23% score, +/- 6 |
| Official v Official (`--games 60 --seed 9`) | 60 | Mire Brood won 2 and lost 22; Meridian Wardens won 22 and lost 4 |
| Tactical v Tactical (`--games 60 --seed 9`) | 60 | Teams much closer: Meridian 10-16, Mire 10-10, Cinder 14-8 |

So Mire Brood is a weak team in the Official AI's hands, though not in Tactical's.

## Next steps, in order

1. **Difficulty levels from what we have.** Easy: Tactical that sometimes picks its second or third choice. Cautious and
   Aggressive: Tactical with different weights. Cheap, and gives players variety.
   *Done when:* each level beats the one below it at least 60% of the time over 200 games.
2. **OPR's challenge bonuses** for the Official AI: D3 activations, and bonuses when tied or behind. These are listed as
   `solo.challenge.*` in `rules/solo.json`. They need engine support, because they change dice rolls and turn order.
3. **Automatic tuning.** A script that nudges `WEIGHTS` in `tactical.ts`, plays a few hundred games, and keeps what wins.
   *Done when:* tuned weights beat the hand-picked ones over 400 games on seeds not used for tuning.
4. **Two-step lookahead.** For its best five or so moves, Tactical also considers the enemy's best reply. Use average damage
   (`expected()`) instead of rolling dice. Run it in a Web Worker so the page stays responsive.
   *Done when:* beats Tactical at least 60% over 200 games, under 1 second per move.
5. **Search with simulated games** (Monte Carlo tree search). Play many quick games ahead with Tactical or Official making
   both sides' moves. The match runner and pure engine already allow this; the engine would need to be faster, mostly in
   route finding.
6. **Watch mode.** AI against AI on the board, to see why an AI loses instead of only how often.

## Measuring

- 60 games detects only large differences (about 13 points either way). Use 200 or more before accepting a change.
- Tune on one `--seed` and confirm on another.
- Look at team results too: an AI that only wins with one team has learned the team, not the game.
