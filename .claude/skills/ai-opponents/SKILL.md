---
name: ai-opponents
description: The computer opponents in Tabletop Skirmish Online - OPR's official solo AI, the tactical AI, the AI-against-AI simulator, and how to add or tune an opponent. Use when changing AI behaviour, adding a difficulty level, or comparing AIs or teams by simulation.
---

# Computer opponents

| ID | File | What it is |
| --- | --- | --- |
| `official` | `src/ai/official.ts` | OPR's Solo & Co-Op Rules v3.6.0. The default |
| `tactical` | `src/ai/tactical.ts` | Scores every move one step ahead, and shoots after a rush with Quick Shot. Stronger |
| `easy`, `cautious`, `aggressive` | `src/ai/levels.ts` | Tactical with mistakes, or with other weights |

## Contract

An `AI` (`src/ai/shared.ts`) has `choose(state): Action`. It must:

- be pure: same state, same action, and never change the state it is given
- never read or advance `state.rng`. For randomness use `noise(state, 'label')`, which is repeatable
  and differs between games through `state.salt`, also on a fixed map
- answer every kind of decision, including `state.pending`. The easy way to list them is to read `official.choose`
- wrap its plan in `withFreeMoves` (`shared.ts`), which adds Bounding, Nimble and Teleport and keeps to what is allowed after them
- cast, mend and resist spells: `state.active.stage === 'cast'`, and `dispel` in `state.pending`
- decide in well under a second on a phone. Aim for under 300 ms on a desktop

`tests/ai/match.test.ts` checks the first two for every registered AI, and `tests/ai/games*.test.ts` plays full games under
`referee.ts`. There, each team hosts only the next one. `VITE_PAIRS=all npm test` plays every pairing. A new team needs its own `games<n>.test.ts`.

## The official AI must stay official

It implements `rules/solo.json`. Don't make it smarter. If it plays badly but follows the rules, that is correct. Where the
wording is open, the choice is recorded in the rule's `note`. Improvements belong in another AI.

OPR's optional challenge bonuses (`solo.challenge.*`) are engine rules, not part of the AI: `GameState.challenge` says which side has which,
and `src/engine/challenge.ts` applies them. The start screen offers them only with Official. Off by default, and then they roll no dice.

## Simulator

```
npm run sim -- --a official --b tactical --games 60 --seed 1 --teams meridian,mire --map yard --json out.json
```

- Each board is played twice with sides swapped, so keep `--games` even. An AI against itself plays each board once.
- "slowest move" is 3 to 4 times what a player sees, because 8 games run at once. Time a single game to check the 300 ms aim.
- The same options always give the same results.
- "too close to call" means the difference is within the 95% margin. Use more games before claiming an improvement.
- `--bonus tied,losing` (or `activations`, or `all`) gives A those challenge bonuses.
- Compare a new version with the old one, not only with `official`. Beating a weak opponent proves little.

## Adding an opponent

1. Create `src/ai/<name>.ts` exporting an `AI`, and add it to `AIS` and `MENU` (easiest first) in `src/ai/index.ts`. The tests and simulator use
   `AIS`, the start screen uses `MENU`. Leave `official` first, because the first is the default.
2. For a variation on tactical: `tactical({ weights: { fear: 0.5 } }, { id, name, blurb })`, as in `src/ai/levels.ts`. `slips` makes it err.
3. Run `npm test`, then the simulator against `tactical`.

Planned work is in `docs/ai-roadmap.md`.
