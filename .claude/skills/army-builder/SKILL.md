---
name: army-builder
description: How teams, units, weapons and points work in Wargame Online, including the team editor, saved and imported team files, and the three built-in teams. Use when changing or balancing teams, adding a unit, editing the team builder, or explaining army rules.
---

# Teams and the army builder

## What a unit is

| Field | Range | Meaning |
| --- | --- | --- |
| `quality` | 2 to 6 | Roll this or higher to hit and to pass morale. Lower is better |
| `defense` | 2 to 6 | Roll this or higher to block a hit. Lower is better |
| `tough` | 1 to 12 | Wounds each model takes before dying. Also sets base size: 1-2 small, 3-5 medium, 6+ large |
| `models` | 1 to 5 | Every model has the same stats |
| `rules` | | Unit rules, such as `{ "n": "Fear", "v": 1 }` |
| `weapons` | up to 6 | `range` 0 is melee. `count` is how many models carry it, if not all |

The limits are `LIMITS` in `src/data/storage.ts`. Five models is a real limit: the movement formation supports no more
without checking coherency again.

Standard size is 400 points. Force organisation limits come from `setup.force-org` in `rules/core.json` and are shown as
warnings by `teamWarnings`, never enforced, because the official rules call them optional.

## Points

`suggestPoints` in `src/data/points.ts` is our own estimate. OPR's formula is not public. Players can type official Army Forge
costs over it. Never present our numbers as official.

## Where teams live

- Built-in: `src/data/teams.ts`. Original to this project. Do not add profiles or names from OPR's army books.
- Player-made: `localStorage`, key `wargame.teams.v1`.
- Every team from storage, a file or an opponent goes through `cleanTeam`, which rebuilds it from known fields. A new field
  must be added there too or it silently disappears.

## Changing a built-in team

1. Edit `src/data/teams.ts`. Points are worked out for you.
2. `npm test` checks that the three teams stay within 10 points of each other and within the limits.
3. Check balance both ways, since the AIs play very differently:
   `npm run sim -- --a tactical --b tactical --games 120` and the same with `official`.
   Read "Team results". With about 80 games a team, only treat a gap of 15 or more wins over losses as real.

## Tests

`tests/builder/` for data, `tests/e2e/builder.spec.ts` for the editor screens.
