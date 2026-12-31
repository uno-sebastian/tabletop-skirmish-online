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

Difficulty levels, measured 2026-12-30 with `--games 200 --seed 12`:

| Match | Won, lost, drew | Score of the first |
| --- | --- | --- |
| Easy v Official | 59, 109, 32 | 38%, +/- 7 |
| Cautious v Official | 162, 26, 12 | 84%, +/- 5 |
| Aggressive v Official | 164, 25, 11 | 85%, +/- 5 |
| Cautious v Tactical | 72, 85, 43 | 47%, +/- 7 |
| Aggressive v Tactical | 93, 71, 36 | 56%, +/- 7 |

So there are three strengths: Easy, Official, and the other three. Cautious and Aggressive are styles, about as strong as Tactical.

Easy picks a random unit and kind of move, and deploys, shoots and casts at random. A move still goes to the best place for its kind, so making that
random too is the next thing to try if Easy must be weaker still.

Tried for Easy: always taking the second or third best move scored 56% against Official. Random moves alone scored 41% (60 games, seed 11), with random
targets as well 44%, and with random deployment and spells too 30%.

OPR's challenge bonuses for Official, measured 2026-12-31 with `--games 200 --seed 12` and `--bonus`. Won, lost, drew, and Official's score:

| Bonus | Against plain Official | Against Tactical |
| --- | --- | --- |
| None | 50% by definition | 23, 167, 10: 14%, +/- 5 |
| Extra activations | 85, 85, 30: 50%, +/- 7 | 34, 152, 14: 21%, +/- 6 |
| When tied | 92, 81, 27: 53%, +/- 7 | 31, 154, 15: 19%, +/- 5 |
| When behind | 105, 71, 24: 59%, +/- 7 | 35, 139, 26: 24%, +/- 6 |
| All three | 110, 59, 31: 63%, +/- 7 | 65, 115, 20: 38%, +/- 7 |

All three together clearly help, and so does the bonus when behind. Extra activations and the bonus when tied are too close to call on their own.
Even with everything on, Official stays weaker than Tactical.

## Next steps, in order

1. **Automatic tuning.** A script that nudges `WEIGHTS` in `tactical.ts`, plays a few hundred games, and keeps what wins.
   *Done when:* tuned weights beat the hand-picked ones over 400 games on seeds not used for tuning.
2. **Two-step lookahead.** For its best five or so moves, Tactical also considers the enemy's best reply. Use average damage
   (`expected()`) instead of rolling dice. Run it in a Web Worker so the page stays responsive.
   *Done when:* beats Tactical at least 60% over 200 games, under 1 second per move.
3. **Search with simulated games** (Monte Carlo tree search). Play many quick games ahead with Tactical or Official making
   both sides' moves. The match runner and pure engine already allow this; the engine would need to be faster, mostly in
   route finding.
4. **Watch mode.** AI against AI on the board, to see why an AI loses instead of only how often.
5. **Tactical and jumping.** Neither AI ever jumps between platforms.

## Speed

The slowest move is about 220 ms on a desktop with nothing else running, and the average is 10 ms. Nearly all of it is
route finding. `npm run sim` reports 3 to 4 times that, because it plays 8 games at once.

## Measuring

- 60 games detects only large differences (about 13 points either way). Use 200 or more before accepting a change.
- Tune on one `--seed` and confirm on another.
- Look at team results too: an AI that only wins with one team has learned the team, not the game.
