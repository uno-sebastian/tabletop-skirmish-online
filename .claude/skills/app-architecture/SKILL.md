---
name: app-architecture
description: How Wargame Online fits together - game state, turn flow, game modes, PeerJS online play, the board UI, and which tests cover what. Use before adding a feature, changing screens or online play, or tracking down a bug.
---

# How the app works

## One engine, every mode

`reduce(state, action, player)` in `src/engine/game.ts` is the only way a game changes. It copies the state, applies the
action, and returns the copy, or throws `RuleError` with a message fit to show the player.

- `GameState` is plain JSON, including the dice seed, so it can be saved, sent and replayed.
- `actor(state)` says whose decision it is. Don't use `state.turn` for this: strike-back, push and consolidate decisions
  sit in `state.pending` and may belong to the other player.
- Phases: `objectives`, `deploy`, `scout`, then each round `ambush` and `play`, finally `over`.
- An activation: `activate`, then `shoot` any number of times, then `end`. It ends itself when nothing can be shot.
- `endActivation` runs morale, then waits if a push is pending. `passTurn` hands over or ends the round.

| File | Holds |
| --- | --- |
| `engine/movement.ts` | Routes (`pathTo`, `chargePath`, `reach`), placement, falling back |
| `engine/combat.ts` | Hits, blocks, wounds, and `expected()` for previews and AI |
| `engine/geometry.ts` | Distances, line of sight, formations |
| `engine/rules.ts` | Special rule list with tooltips, move distances |

## Modes

`src/ui/app.ts` builds a `Session` for each mode and gives it to `GameView`. The view only calls `session.send(action)`
and redraws on `view.update()`. It never knows which mode it is in beyond `session.me` (null means both sides).

| Mode | `me` | `send` does |
| --- | --- | --- |
| Single device | null | reduce as whoever must act |
| AI | 0 | reduce, then the AI answers after a short pause |
| Host | 0 | reduce, then send the full state to the guest |
| Guest | 1 | check locally, then send the action to the host |

## Online play

`src/net/online.ts`. PeerJS's public server only introduces the browsers. There is no lobby, on purpose.

- The host is the authority. The guest sends `{action, seq}` and gets the whole state back with the dice seed blanked.
- `judgeGuest` in `src/net/protocol.ts` decides: apply, resend (stale `seq`), or refuse. Never skip it.
- Heartbeats find dead links in about 14 seconds. The guest retries for 90 seconds using a secret token to reclaim its seat.
- `VITE_PEER=localhost:9100` points at a local PeerJS server. The browser tests use this.

## UI conventions

- Buttons use `data-act` and `data-id`, handled by one click listener per screen.
- Escape all text with `esc()` and coerce all numbers with `num()`. Names and even coordinates can come from another player.
- First click previews, Confirm or a second click commits. Keep this: it prevents misclicks on phones.
- In development, `window.game` is the current session: `game.state`, `game.send(...)`.

## Tests

| Folder | Covers |
| --- | --- |
| `tests/rules/` | Every rule, plus routes on random boards checked by a separate walker |
| `tests/ai/` | OPR's AI, and full games watched by `referee.ts` |
| `tests/net/` | Joining, playing, cheating, dropping and reconnecting, with a fake PeerJS |
| `tests/builder/` | Saving, importing, points, limits |
| `tests/e2e/` | The same things in real browsers over real WebRTC |
