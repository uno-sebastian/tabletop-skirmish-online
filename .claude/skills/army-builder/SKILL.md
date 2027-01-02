---
name: army-builder
description: How teams, units, weapons and points work in Tabletop Skirmish Online, including the team editor, saved and imported team files, and the built-in teams. Use when changing or balancing teams, adding a unit, editing the team builder, or explaining army rules.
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
| `mini`, `paint` | see `src/data/minis.ts` | How it looks on the table. No effect on the rules. Without them a miniature is picked for it |
| `auras` | up to 4 | Auras it has, and who gets them: `{ "n": "Stealth", "to": ["<unit id>"] }`. See below |
| `weapons` | up to 6 | `range` 0 is melee. `count` is how many models carry it, if not all |

A team can also have:

- `armyRule`: one unit rule every unit gets. `withArmyRule` adds it when a game starts, and prices include it.
- `spells`: up to 6, used by its Casters. Kinds are `hits`, `bless` and `curse`. Without any, Casters use `COMMON_SPELLS`.

An aura gives a rule to its own unit and up to 2 friends, picked in the team editor. `n` is a key of `AURAS` in
`src/engine/rules.ts`, the official name without "Aura", and `to` holds the `id`s of those friends. Some give a weapon rule, only in
melee or only when shooting. Units on the board lose it when the unit it comes from is destroyed.

The limits are `LIMITS` in `src/data/storage.ts`. Five models is a real limit: the movement formation supports no more
without checking coherency again.

Standard size is 400 points. Force organisation limits come from `setup.force-org` in `rules/core.json` and are shown as
warnings by `teamWarnings`, never enforced, because the official rules call them optional.

## Points

`suggestPoints` in `src/data/points.ts` is our own estimate. OPR's formula is not public. Players can type official Army Forge
costs over it. Never present our numbers as official.

`suggestPoints` only sees the unit itself. For a unit in a team use `priceIn(team, unit)`, which adds the team's `armyRule` and every
aura that reaches the unit: each unit that gets a rule from an aura pays for it, not only the one it comes from.

## Where teams live

- Built-in: `src/data/teams.ts`. Original to this project. Do not add profiles or names from OPR's army books,
  and only use OPR's own special rules: the point of this project is to play Firefight, not a variant of it.
- Player-made: `localStorage`, key `wargame.teams.v1`.
- Every team from storage, a file or an opponent goes through `cleanTeam`, which rebuilds it from known fields. A new field
  must be added there too or it silently disappears. Miniatures from earlier versions are renamed there with `OLD_MINIS`.

## Changing a built-in team

1. Edit `src/data/teams.ts`. Points are worked out for you. Give a new unit its own look in `LOOKS`: a test checks that no two
   kinds of unit in a team share both miniature and paint.
2. `npm test` checks that the built-in teams stay within 10 points of each other and within the limits.
3. Check balance both ways, since the AIs play very differently:
   `npm run sim -- --a tactical --b tactical --games 120` and the same with `official`.
   Read "Team results". Even 100 games a team can be off by 20 wins, so confirm on another `--seed` before changing anything.

## Tests

`tests/builder/` for data, `tests/e2e/builder.spec.ts` for the editor screens.
