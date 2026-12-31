# AI roadmap

Two engines exist: **Official** (OPR's solo rules, the default) and **Tactical** (scores each move one step ahead). **Easy**, **Cautious** and
**Aggressive** are Tactical with other settings, in `src/ai/levels.ts`.
All plug into the same `AI` interface, and `npm run sim` measures any two against each other.

## Baseline

Measured December 2026, after spells, elevation and army rules were added and Mire Brood was changed.

| Match | Result |
| --- | --- |
| Official v Tactical (`--games 200 --seed 5`) | Official won 33, lost 151, drew 16: a 21% score, +/- 6 |
| Official v Official (`--games 243 --seed 41`) | Meridian 41-52, Mire 39-56, Cinder 62-34 |
| Tactical v Tactical (`--games 243 --seed 41`) | Meridian 45-47, Mire 46-53, Cinder 49-40 |

Team results swing a lot between seeds: Mire scored 92-92 with Official over 200 other games. Cinder Reclaimers look
strongest in the Official AI's hands.

Results from before this date for an AI against itself counted every game twice, so ignore them.

Difficulty levels, measured 2026-12-30 on seed 11 only, so these are rough:

| Match | Score of the first |
| --- | --- |
| Easy v Official (60 games) | 41%, +/- 12 |
| Cautious v Tactical (72 games) | 44%, +/- 11 |
| Aggressive v Tactical (72 games) | 51%, +/- 12 |

Tried for Easy and dropped: taking the second or third best move. Even when it always did, it scored 56% against Official.

## Next steps, in order

1. **Finish the difficulty levels.** They are in the game, but Easy is hardly weaker than Official. It moves at random and still deploys
   and shoots as well as Tactical, so make it shoot worse too. Cautious and Aggressive are styles, about as strong as Tactical.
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
