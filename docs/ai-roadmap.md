# AI roadmap

Two engines exist: **Official** (OPR's solo rules, the default) and **Tactical** (scores each move one step ahead). **Easy**, **Cautious** and
**Aggressive** are Tactical with other settings, in `src/ai/levels.ts`.
All plug into the same `AI` interface, and `npm run sim` measures any two against each other.

## Baseline

Official v Tactical, measured 31 December 2026 with all nine teams: Official won 49, lost 246, drew 29 (`--games 324 --seed 12`), a 20% score, +/- 4.

The nine teams, measured 31 December 2026 with `--games 648` on seeds 31 and 32 for each AI against itself. Draws count
half, mirror matches are left out, and each figure is +/- 6.

| Team | Official | Tactical |
| --- | --- | --- |
| Meridian Wardens | 54% | 49% |
| Mire Brood | 58% | 58% |
| Cinder Reclaimers | 45% | 52% |
| Pale Canopy | 44% | 50% |
| Saltwind Corsairs | 51% | 55% |
| Obsidian Foundry | 41% | 44% |
| Thornmane Pack | 50% | 44% |
| Verdigris Order | 46% | 48% |
| Dawnward Vigil | 61% | 50% |

The Vigil stays a little strong with Official, which makes good use of its guns. Weakening those guns and changing its Marshal moved it from
63% only to 61%. Its Fearless sentinels are the next thing to look at.

Single seeds differ by up to 14 points for one team, so confirm on a second seed.

Tried and dropped, because over 640 to 960 games they scored 50.6% to 51.4% against Tactical without them: walking healers to
the wounded, walking casters into range, and choosing the safest spot after Hit & Run. Shooting after a rush with Quick Shot
stayed: 53.5% over 640 games, though only 51% +/- 5 in 400 later ones.

Jumping between platforms was also tried for Tactical and dropped, on 1 January 2027. It weighed the place to land against the chance and the cost of
a fall. Against Tactical without it, it scored 50.2% +/- 4.9 over 400 games on High terraces and Container yard (seed 41), and 49.5% +/- 6.9 over 200 on
High terraces (seed 42). In those 600 games it found only 8 jumps worth the risk, and 5 of them ended in a fall: one die fails 1 time in 6, two
dice 3 times in 10, and a fall ends the activation. Walking and ladders nearly always do as well. OPR's solo rules don't mention jumping, so Official doesn't either.

Results from before this date for an AI against itself counted every game twice, so ignore them.

Difficulty levels, measured 31 December 2026 with all nine teams and `--games 324 --seed 12`, which plays every pairing equally often:

| Match | Won, lost, drew | Score of the first |
| --- | --- | --- |
| Easy v Official | 74, 188, 62 | 32%, +/- 5 |
| Cautious v Official | 235, 52, 37 | 78%, +/- 4 |
| Aggressive v Official | 250, 46, 28 | 81%, +/- 4 |
| Cautious v Tactical | 100, 148, 76 | 43%, +/- 5 |
| Aggressive v Tactical | 132, 126, 66 | 51%, +/- 5 |

So there are three strengths: Easy, Official, and the other three. Aggressive is about as strong as Tactical, and Cautious a little weaker.

Easy picks a random unit and kind of move, and deploys, shoots and casts at random. A move still goes to the best place for its kind, so making that
random too is the next thing to try if Easy must be weaker still.

Tried for Easy, with the first three teams: always taking the second or third best move scored 56% against Official. Random moves alone scored 41% (60 games, seed 11), with random
targets as well 44%, and with random deployment and spells too 30%.

OPR's challenge bonuses for Official, measured the same way with `--bonus`. Won, lost, drew, and Official's score, +/- 5:

| Bonus | Against plain Official | Against Tactical |
| --- | --- | --- |
| None | 50% by definition | 49, 246, 29: 20% |
| Extra activations | 159, 137, 28: 53% | 48, 247, 29: 19% |
| When tied | 158, 125, 41: 55% | 63, 231, 30: 24% |
| When behind | 161, 116, 47: 57% | 89, 193, 42: 34% |
| All three | 191, 96, 37: 65% | 111, 172, 41: 41% |

All three together clearly help, and so does the bonus when behind. Extra activations and the bonus when tied are too close to call on their own.
Even with everything on, Official stays weaker than Tactical.

## Next steps, in order

1. **Search with simulated games** (Monte Carlo tree search). Play many quick games ahead with Tactical or Official making
   both sides' moves. The match runner and pure engine already allow this; the engine would need to be faster, mostly in
   route finding.
2. **Watch mode.** AI against AI on the board, to see why an AI loses instead of only how often.

## Tuning

`npm run tune` nudges all `WEIGHTS` of Tactical at once, plays the nudges against each other, and keeps a step in the winning direction if it wins.
On 1 January 2027, two rounds on seed 100 (4800 games, 22 minutes) raised the value of objectives, above all contested ones and in the last round, and
lowered cover and charge damage. The second round found nothing better. Rounded, the new weights scored 53.9, 52.9, 52.8 and 53.9% against the hand-picked
ones on seeds 501 to 504, which weren't used for tuning: 53.4% +/- 2.4 over 1600 games. That is a small gain, and 400 games alone don't prove it.

The tables above were measured with the weights from before. Cautious and Aggressive share the new values where they have none of their own, and
haven't been measured again.

## Looking two steps ahead: tried and dropped

On 1 January 2027, Tactical took the enemy's best reply into account: for its best 6 or 12 moves it worked out the board after average damage,
scored what the enemy could do next, and subtracted a share of that. It had to score 60% in under 1 second a move. Against Tactical without it,
on random maps and the Container yard, 200 games per row, all on seed 601 (+/- 6.9 points):

| Share of the best reply | Moves tried (per unit) | Share of other replies | Score | Slowest move |
| --- | --- | --- | --- | --- |
| 0.3 | 6 (2) | none | 49.5% | 2.5 s |
| 0.6 | 6 (2) | none | 50.7% | 3.9 s |
| 1 | 6 (2) | none | 49.3% | 4.0 s |
| 0.3 | 12 (4) | none | 50.0% | 2.6 s |
| 0.6 | 6 (2) | 0.3 | 50.0% | 4.1 s |
| 0.6 | 12 (4) | 0.15 | 52.0% | 7.8 s |

The times are from 10 games at once. In 32 games one after another, the second row's slowest move took 1.0 s, against 1.6 s for the same games 10 at once.
No setting was near 60%, so none was run on a second seed.
Why it doesn't help wasn't measured. A likely reason is that both scores already count the same objectives, so the reply adds little. Another try should
score the whole board after both moves instead of adding up the scores of single moves.

## Speed

Slowest move in 54 games of each AI against itself, seeds 1 and 2, timed again alone in a bundled build on 1 January 2027:

| AI | Before | Now |
| --- | --- | --- |
| Official | 239 ms | 295 ms |
| Tactical | 471 ms | 348 ms |
| Easy | 792 ms | 670 ms |
| Cautious | 511 ms | 486 ms |
| Aggressive | 628 ms | 368 ms |

"Before" played other games, without walking round buildings. In the same positions with the same routes, 12 of the slowest moves went from 401 to 226 ms
on average, because route searches now stop once they have the answer. Most moves are far below the aim of 300 ms, but in a few positions it is still
missed. Nearly all of the time is route finding for Mire Brood's large, fast units, on maps with many buildings. Easy is worst because it weighs up every
unit before it makes a mistake. `npm run sim` reports 3 to 4 times these times, because it plays 8 games at once.

## Measuring

- 60 games detects only large differences (about 13 points either way). Use 200 or more before accepting a change.
- Tune on one `--seed` and confirm on others: `npm run tune -- --check '{"fear":0.3}' --games 400 --seed 501` plays changed weights against the current ones.
- Look at team results too: an AI that only wins with one team has learned the team, not the game.
