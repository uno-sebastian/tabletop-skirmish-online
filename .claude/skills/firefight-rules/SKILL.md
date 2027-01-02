---
name: firefight-rules
description: Check, fix or add Grimdark Future Firefight game rules in Tabletop Skirmish Online using the rules data files. Use for any question about whether the game follows the official rules, for rules bugs, for adding a special rule or terrain type, and when OPR publishes a new rules version.
---

# Working with the rules

`rules/core.json`, `rules/solo.json`, `rules/army.json` (army books) and `rules/house.json` (our own rulings) are the reference. Don't open the PDFs to check a rule.
Each rule is one line:

```
grep -hi 'cover' rules/*.json              # search
grep -h '"status": "missing"' rules/*.json # what isn't in the game
grep -rn "special.Blast" tests             # its tests
```

If a rule seems wrong or unclear in the file itself, ask the user to check the official PDF rather than guessing.

## Is this rule working?

1. Read its line, including `values`, `status` and `note`. `simplified` means a known, accepted difference.
2. Run its tests: `npx vitest run -t "special.Blast"`.
3. If the tests pass but play looks wrong, write a failing test for that situation first, then fix the engine.

## Writing a rule test

```ts
rule('special.Stealth', 'penalty only beyond its range', v => {
  // v is the rule's "values". Use it instead of typing numbers.
  expect(wounds(shoot({}, { at: { x: 10, y: 24 }, rules: 'Stealth' }, [4]), 1)).toBe(0);
});
```

Helpers in `tests/helpers.ts`:

- `scene(...)`: units on an empty board. Add terrain with `slab(kind, x, y, halfWidth, halfHeight)`.
- `shoot(attacker, target, dice)` and `charge(attacker, target, dice)`: one attack with exact dice.
- `strikeBack(state, dice)`: answers a charge.

Dice order: to hit (all), to block (all), Regeneration, morale, Fearless, push. `shoot` fails if dice are left over, which
catches rolls that never happened. Always test both sides of a limit, such as 9.1" and 8.9".

## Adding a special rule

1. Set its line in `rules/core.json` to `implemented`. For a rule from an army book, add a line to
   `rules/army.json` in our own words. If it only renames an existing rule, add it to `ALIASES` in `rules.ts` instead and stop.
2. Add it to `RULES` in `src/engine/rules.ts`. That makes it appear in tooltips and the team builder.
3. Implement it. To-hit and Defense changes go in `profile()` in `combat.ts`; movement in `moveLimit()` or `passes()`.
   Rules about the closest target use `near` there, and must be listed in `closeHunter`.
   Ask `unitHas(u, 'Name')`, never `unit.def.rules`: only `unitHas` also sees rules from spells and auras. For a weapon's rules, use
   `armed(u, weapon, melee)` first, which adds what auras give it.
4. Update `expected()` in `combat.ts`, or both AIs will misjudge it.
5. Give it a price in `src/data/points.ts`. If spells may give it, add it to `BOONS`.
   If an official aura gives it, add that to `AURAS` in `rules.ts`, by its official name without "Aura".
6. Write the test. `coverage.test.ts` fails until you do.

## New official version

Compare the new PDF with `rules/*.json`, edit the lines that changed and `meta.version`, then run `npm test`. Tests that read
`values` will fail wherever the engine still has the old numbers.
