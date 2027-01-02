---
name: app-architecture
description: How Tabletop Skirmish Online fits together - game state, turn flow, game modes, PeerJS online play, the board UI, and which tests cover what. Use before adding a feature, changing screens or online play, or tracking down a bug.
---

# How the app works

## One engine, every mode

`reduce(state, action, player)` in `src/engine/game.ts` is the only way a game changes. It copies the state, applies the
action, and returns the copy, or throws `RuleError` with a message fit to show the player.

- `GameState` is plain JSON, including the dice seed, so it can be saved, sent and replayed.
- `actor(state)` says whose decision it is. Don't use `state.turn` for this: strike-back, dispel, push and consolidate decisions
  sit in `state.pending` and may belong to the other player.
- With `ask`, `newGame` leaves `objectivesTotal` at 0 until a `markers` action rolls for or sets the number of objectives (`counting`). Against the AI the player does it.
- Phases: `objectives`, `deploy`, `scout`, then each round `ambush` and `play`, finally `over`.
- Deployment alternates, unless `GameState.deployLast` names a side, as in every game against the AI. Then the other side is `arranging`: it can `deploy`
  units again and again, `reserve` or `recall` them, and ends with `deployed`. The state holds the unfinished layout, so it survives a reload.
- Before it activates, a unit can make a `free` move (Bounding, Nimble, Teleport). `GameState.start` then says that it is the one to activate, and `mayDo` which actions are left.
- It can also `cast` before it activates (`mayCast`). That sets `GameState.start` too, with the spells already tried in `start.cast`. They go along into `active.cast`, because each spell gets one try per activation.
- An activation: `activate`, then `cast` or `mend` if possible, then `shoot` any number of times or a melee, then `end`.
  A `cast` before `activate` can have a `move`: the unit first goes part of its way, and `start.used` takes that off whatever it does next (`moveLeft`, `whyNot`). In the view that is
  the planned move (`trip`), and `casting` is the game as it will be from there. Never use `moveOf` for a limit in `ui/`.
  Spells can be cast before `activate`, in the `cast` stage, and in the `shoot` stage until the first shot (`mayCast`). The AIs only use the `cast` stage.
  `active.stage` says which part it is in. Stages with nothing to do are skipped.
- `endActivation` runs morale, then waits if a push is pending. `passTurn` hands over or ends the round.

| File | Holds |
| --- | --- |
| `engine/movement.ts` | Routes (`pathTo`, `chargePath`, `reach`), climbing, jumping, placement, falling back |
| `engine/spells.ts` | Spell targets, tokens, casting and resisting, Mend |
| `engine/combat.ts` | Hits, blocks, wounds, and `expected()` for the AI |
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

Only the AI mode has `session.undo`. `playLocal` keeps the state before each of the player's decisions, in memory only. `GameView.rewind` shows an
earlier state at once, without playing anything out. The toggle is `wargame.undo`. `seq` goes back too, which is safe because nobody else is connected.

The screens before a game keep every choice as soon as it is made: `REMEMBERED` in `app.ts` lists the fields. The name is kept when the game starts.

## Saved games

- Games on one device and against the AI are kept in `wargame.save.v1`. The latest online game is kept apart, in `wargame.online.v1`, by the host only: the guest's copy has no dice seed.
- `openHost(..., saved)` goes on with it under a new code. Whoever joins gets the second side as it was saved, whatever name and team they send. It is deleted once the game is over, and replaced when somebody joins a new one.

## Online play

`src/net/online.ts`. PeerJS's public server only introduces the browsers. There is no lobby, on purpose.

- The host is the authority. The guest sends `{action, seq}` and gets the whole state back with the dice seed blanked.
- `judgeGuest` in `src/net/protocol.ts` decides: apply, resend (stale `seq`), or refuse. Never skip it.
- PeerJS closes the connection on a JSON message over about 16 KB, and a state is bigger than that. Send with `post()`, which
  splits long messages. The fake peer in the tests has the same limit.
- Heartbeats find dead links in about 14 seconds. The guest retries for 90 seconds using a secret token to reclaim its seat.
- Players watch each other through `live` messages (`src/net/live.ts`), sent straight between the browsers like everything else. They are only for show:
  `cleanLive` rebuilds each one, nothing in the game depends on them, and older versions ignore them. `GameView.share` sends the plan (unit in hand, where, which
  action, or which spell) about 15 times a second at most, and `showPlan` draws it. The route is worked out again by the watcher, never sent.
- Messages between players are `live` messages too (`Say`). `cleanWords` limits them to one line of 200 characters without hidden ones. `GameView.say` sends what
  is typed under the battle log, and `GameView.note` pops up what comes in. Both go into the battle log (`talk`), each with the number of lines the log had then. They are never stored, and never part of the state.
- Voice chat is `src/net/voice.ts`: one PeerJS call for each microphone, one way only. `Host` and `Guest` each have a `voice`, which the view gets as `session.voice`.
  It `meet`s the other player once both know each other, calls again when a call breaks off (`tend`), and stays on through a reconnect. Calls from anyone but the other player are
  closed unanswered (`knows`). The slider for its volume is beside the microphone button (`voiceHtml`) and is the same level as in the settings. Off stops the microphone itself, and nothing but a click turns it on. A `mic` message tells the other side whether it is on. `speaker.hear` plays what
  comes in, outside the mix, so that it goes on while the game is muted or in the background. It dips by 15% while "Your turn" rings (`DIP`). The browser tests use Chrome's fake microphone, which beeps.
- Each side sends a `look` (`net/live.ts`): colour, dice size and measurements. The guest's goes along in `hello`, the host's before its first state and again on a rejoin. Colours are fixed for the match; a new dice size or measurement is sent at once (`tellLook`). It isn't part of `GameState`, so an older browser just gets the defaults.
- Everyone's dice are thrown on their owner's screen. The other browser gets the hand and then the whole throw (`table/replay.ts`), and `DiceTray.watch` waits for it.
  A `done` message says that a player has seen a step to its end, so no more throws for it will come. If they can't come (`over`, `alone`), the dice are thrown locally.
- `VITE_PEER=localhost:9100` points at a local PeerJS server. The browser tests start one, and a dev server, on free ports, so several worktrees can run them at once.

## The table

`GameView` (`src/ui/game.ts`) decides what is legal and what to highlight. `Table` (`src/ui/table/table.ts`) only draws a
state plus `Marks` (rings, tape, reach, zones) and reports clicks and drags in inches. Keep rules out of `src/ui/table/`.

| File | Holds |
| --- | --- |
| `table/table.ts` | Scene, camera, picking, dragging, labels. Draws only when something changed: call `touch()` |
| `maps.ts` | The map picker and its previews |
| `table/terrain.ts` | A model for each piece of terrain, and how high a miniature stands on it |
| `table/lay.ts` | How things lie on each other. `restOn`: a base rests on stones, mines and markers, and tilts if it is only half on them. `makeRoom`: an objective turns its flag away from whoever stands there, and is pushed aside only if that isn't enough. Pure, and only for show |
| `table/assets.ts` | Loads and paints the OBJ files. A missing file becomes a stand-in shape. The build publishes them gzipped (`vite.config.ts`) |
| `table/needs.ts` | `modelsFor`: which model files a match needs. Only those are fetched, so whatever draws a new model must be listed here. `tests/builder/needs.test.ts` compares the two |
| `table/tops.ts` | How high a ruin reaches at each point, so that dice can knock it over. Never use rays for this: the models are detailed, and play would halt |
| `table/dice.ts`, `table/throw.ts` | The dice tray. `Dice` in `throw.ts` is live physics while the dice lie or are held. `fling` then works out the whole throw at once, and gives each die an extra turn as it leaves the hand so it lands on the engine's roll. Dice thrown for the player (`simulate`) whirl about three times as much as by hand; "Throw for me" shakes them first (`shaking`, `Dice.jolt`). Physics never sees the rolled values, which is why `Dice.toss` may pick the tidiest of three goes (up to ten for big dice). `tests/rules/dice.test.ts` checks that the rolls themselves are fair |
| `table/peep.ts` | Round windows at the edge of the page, for each die that flies out of view and for enemy units that move there (`Table.watchOut`). They look straight down, with up away from the player. `place` finds room: never over each other, the choices, the panel or the buttons. They are drawn in a corner of the table's own canvas just before the table is, and copied out |
| `table/duel.ts` | Hits and block dice fighting it out in the tray after a block roll. Only for show: `broken` in `rolls.ts` says which dice fail |
| `table/magic.ts` | Sparks around a Caster: a few for as long as its player thinks of a spell (`Marks.magic`), many more when it is cast (`Table.cast`). `tintOf` gives the color of a spell. With less motion or a slow device they shine in place |
| `table/outline.ts` | Outlines around the two units in a fight, drawn with the stencil buffer |
| `table/grip.ts` | The hand that holds the dice, in page pixels. Pure. In the tray it moves further than the pointer (`GAIN`), and the tray's edge holds it back unless it swings fast. Once the dice are out they only go back in when the hand rests over the tray (`DWELL`, `STILL`), so a swing may cross it. The throw is measured from its trail, not from the pointer |
| `table/boarddice.ts` | The same dice thrown over the battlefield, with the same invisible walls as the tray. `Table.props()` gives them miniatures and scenery (`Scenery.props()`) to knock over. Each `Prop` sleeps until it is hit, its path is recorded in `Throw.props` with the dice, and it is put back before the throw resolves. While a miniature lies there (`Mini.stood`), `animate` leaves it alone |
| `rolls.ts` | Reads a step from the log: which lines have dice, what they are for without giving away the result, which rolls answer which (`part`), who attacks whom (`duel`), when a fight starts (`clash`), which units were lost (`fallen`) and the route a unit walked (`journey`) |
| `pomp.ts` | The welcome before a match, the banner when a fight starts, the one between rounds (`roundHtml`: a veil with the score and who is ahead, shown last of all in `GameView.play`, for `roundTime` or until a click or key), the slide whenever a model is lost (`fallHtml`: triumph or sorrow, by whose screen it is) and the end of the match (`finaleHtml`). `reading` sets how long a slide stays, from its main text only |
| `feats.ts` | Spells, healing and special rules in plain words. Pure. `featsOf(prev, next)` finds them in the log, `viewOf(feat, n)` tells one from only its first `n` lines, `deal` groups them when all is told at once. `featHtml` in `pomp.ts` draws the call-out |
| `settings.ts`, `prefs.ts` | The settings window, for the menu and the game, and what it stores (`wargame.dice`, `wargame.motion`, `wargame.graphics`). Name and colour are only offered in the menu |
| `colors.ts` | The colours players pick, and `between()`, the colour of the ground where objectives go: yellow unless a side looks like that. Only for looks, so never in the state. Online they are sent as a `look` (see Online play), and `apart(host, guest)` settles two equal picks the same way on both screens. `wear(me, picked?)` fills `SIDES` for the 3D table and the CSS variables `--p0-*`, `--p1-*`; `.p0`/`.p1` turn those into `--c`, `--lit`, `--on` |
| `table/march.ts` | Splits a walk into stretches, so that units go straight up and down walls, with a time for each |
| `ponder.ts` | The doodle that shows the AI thinking. It is our own drawing. `think` in `app.ts` times the words, the doodle and its hum, and `GameView.ponder` shows each step. `moodOf` decides whether an action is called out ("Ah-ha!", "Grrrrr!"), and `GameView.cry` shows it just before the action |
| `table/wreck.ts` | A miniature being cut in two (melee) or broken to pieces (anything else) on a loss slide, after a pause to look at it. `fate` in `rolls.ts` says which |
| `table/flee.ts` | Units that rout run away instead of being destroyed. `hold` tips and hops a miniature like a toy in a hand, for the table (`Table.runOff`) and for the slide (`Flight`). `fleeTime` says how long the slide must stay. `Loss.ran` in `rolls.ts` says who ran |
| `table/stage.ts` | The turning miniatures on slides (`Stage`). When part of a unit is lost, the survivors (`Cast.left`) stand behind those that fall (`ranks`). After 15 to 22 s they have stopped (`turning`) and it no longer draws, because an end screen can stay open for hours. `table/figure.ts` gives the miniature for a unit, for the table and the slides |
| `glossary.ts` | Info boxes for game words. The words are in `src/data/glossary.json` |

- The engine rolls before the dice are thrown. `GameView.shown` is the state on screen and trails `ses.state` until the dice land.
  Draw from `shown`, decide from `ses.state`. The AI waits with `view.whenIdle`.
- `GameView.perform` plays out one step: walk, camera (`Table.lookAt`), banner, outlines and arrow (`Marks.fight`), then each roll.
  `aftermath` gives the player their view back (`Table.release`), unless they moved the camera themselves. With dice off the camera stays put.
  A unit that must jump waits at the edge for its dice. A move the player has confirmed is played out too: `Table.putBack` first returns the unit to its start.
  Meanwhile the table shows `staged`, not `shown`, so redraw with `drawTable()` rather than calling `table.sync` yourself.
- Spells and special rules get a call-out (`.feat`) above the choices, and `Marks.signs` puts an outline and a word on the caster, the targets
  and anyone else involved. `perform` passes only lines whose dice have landed to `viewOf`, so a call-out can't give away a result. Keep it that way: never
  build one from `ses.state`. A spell is announced first (`herald`), then `reveal` adds each line, then the tray shrinks and the camera makes room, and `read`
  holds play until `readingTime` is over or it is clicked. Rules that follow each other share one call-out.
- With dice off, `recount` tells it all at once. For the other side's it holds play, with units moved but losses not shown yet. For the player's own
  (`aside`) only the AI waits, and the next step (`send`) puts it away. What players choose themselves (`chosen`: Hit & Run, Ambush) is only told to the other side.
- `LogEntry.on` on a spell's line holds its targets, by id. A fizzled spell leaves no other trace of them.
- To call out another rule, let the engine log a line for it, then add it to `RULE_LINES` and `ruleSaid` in `feats.ts` and to `POWERS` in `sound/cues.ts`.
  Rules that only change a roll, such as Furious or Rending, have no line of their own and are not called out.
- Never write a tooltip for a game word. `glossary.ts` marks words in anything the page shows, special rules included. To explain a new
  word, add an entry to `src/data/glossary.json`. Put `data-plain` on text that should stay unmarked, such as names people chose.
- `rolls.ts` matches the wording of log lines. If you reword one in the engine, run `tests/builder/table.test.ts`.
- The enemy's tray (`.foe`) is grey but for the dice, and says so on top (`DiceTray.whose`). It is as large as the player's own, on purpose: rolling dice is what the game is about, so don't shrink it. The felt is 33% of the page wide and 33.33% high, on a phone 100% and 50% (`--felt-w`, `--felt-h`), and `mould` in `throw.ts` gives the physics the same shape. Throws sent to the other browser carry the shape of the sender's tray. With two players on one device there is no enemy, so both do.
- Each player picks a dice size from 12 to 50 mm (`prefs.ts`), and 16 mm is 1 unit in the tray. `trayDie`, `boardDie` and `sortedSize` in `throw.ts` cap it by how many dice there are, so big dice shrink in a crowd and in the sorting boxes.
- Dice can't leave the table or the tray. Going from one to the other, each die keeps its place on the page, its size and its speed (`takeOut`, `bringBack`).
- A roll is shown above the tray as it fell (`DiceTray.show`) before anything is done with it. `score` and `settle` then mark each die. In a duel they do so blow by blow.
- Dice that end tilted (`Throw.bad`) show a random number and are thrown again; the engine's roll is what they
  show when they lie flat. After four tries tilted dice count.
- `Marks.threats` marks enemies only where they stand, from the moment a unit is selected. Don't add lists or off-screen arrows: overlooking a target is part of the game.
- Don't show players percentages or average damage. Name the roll that is needed ("needs 4+") instead. Working out who to attack is part of the game.
- `GameView.peekAt` opens a unit's card (`peekCard` in `cards.ts`) for the unit under the pointer, and for buttons listed in `UNIT_BUTTONS`. The card stays open while the pointer is on its way to it, in it, or in an info box opened from it (`reading`, `approach`).
- Players always throw their own dice: there is no setting, on purpose. The browser tests set `wargame.test.dice` to `auto` or `off` to save time, which only works in development. The game also acts as with dice off when 3D can't start.
- Maps are in `engine/maps.ts`. `GameState.map` holds the id, and `newGame` falls back to `random` for one it doesn't know. To add one, list
  one half of the pieces and let `whole` mirror it. `tests/rules/maps.test.ts` checks spacing, routes and room for objectives, and plays whole games.
  The picker with its previews is `src/ui/maps.ts`; ground colours are `GROUNDS` in `table/table.ts`. The id is also a CSS class on the preview, so don't pick one that `style.css` already uses.
- `city-1` to `city-6` copy the places of a published tournament layout for another skirmish game (the middle 30" by 22"), with a ring of ruins around it. Don't use that
  game's names for them. `CITIES` gives each its name, story, roads and what fills the gaps. They aren't symmetric, so `build` rolls for which way round they lie, and `roadsOn` turns the roads along.
- Two surfaces in the same plane flicker. `tests/builder/flicker.test.ts` finds them in all scenery drawn in code: let one stick out by 0.005" or more.
- Everything on a map should look as if it belongs together. `ui/looks.ts` has one `Look` per map: the colour of all stone, what lies on top of it (snow, moss), banners and the
  ground, which `ui/streets.ts` paints. A new map needs one, and no pieces of another style (gothic ruins next to containers, say).
- The city's buildings are in `engine/sites.ts`, with sizes players measured on a real set: `SITES` has the walls and doorways of each, `LOFTS` the floors between them. On the board
  a building is a `ruin` plus one `high` piece for each floor (`site()` in `maps.ts`). The space below a floor is a room (`isLoft`, counted as a house), and its top is the roof. Floors aren't 2" apart there,
  so use `heightOf(t, floor)`, `stairs` and `hatch` instead of multiplying by `LEVEL`. `npm run city` makes the models from the same numbers, and `tests/builder/table.test.ts` compares them.
- Walls up to `LOW` are seen over and give cover (`lowBetween`). Taller ones are seen over from the height of the floor behind them. The random map leaves out the pieces in `CITY`.
- Starting layouts are in `engine/layouts.ts`, and any of them goes with any map. `GameState.layout` holds the id, and `swapped` who got which zone if they differ. Never compare
  with `ZONE` or an edge: ask `outOfZone` and `betweenZones`. A layout can put objectives down itself (`fixed`), even all of them, and then a game starts with `deploy`.
  A unit without any room in its zone can be held back (`Unit.late`) and deploys with the Scouts.
- `solids` remembers its answer for each terrain list, so replace a piece instead of changing it.
- Containers are `high` pieces made by `container()`, 2" high. `block` pieces are landmarks (`LANDMARKS`, made by `landmark()`): solid, often round, and
  seen over from their height `h`. The walls that `wallsOf` works out are `block` too, but without `h`, so they always stop sight.
- A unit can't end a move with its base in the side of a platform (`restOk`), but it can pass by (`segOk`).
- `high` pieces that touch are storeys of one building: only the height difference costs movement. Each spot has one height to anyone outside.
  Rooms are kept apart from that: a unit in a building has `Unit.inside`, the building's index in `terrain`, and stands on the floor (`FLOOR`), in nobody's way. Keep their edges off the half-inch grid that routes use.
- Buildings in `engine/terrain.ts` (`RUINS`, `TOWERS`, `LANDMARKS`) use the real size of their models in `src/models/terrain`. `tests/builder/table.test.ts` checks this.
- `Unit.floor` is the floor it is on there (left out on the ground floor), 2" (`LEVEL`) each. Every floor is a space of its own that several units can share.
- `engine/buildings.ts` says which pieces can be entered (`enterable`), and where their doors, windows (`openingsOf`) and stairs are. In `movement.ts`,
  `berths` lists the spots where a unit fits on a floor, `access` finds every way in once, and `settleIn` turns the two into a `Path`. `enterPath` does all
  three. Each model walks by itself, so such a `Path` has `lanes`, and its steps have a height `h` while inside. `standing` puts a unit
  somewhere else, inside or out: use it instead of shifting models. Pass whole units on to `visiblePoints`, so that it knows their floors.
  `Scenery.open` cuts the building open above the floor to look at.
- Outside, a unit moves as one formation. Where that doesn't fit or goes a long way round, `singly` walks its models one by one, and the `Path` has `lanes` too.
  `reach`, `pathTo` and `chargeTo` all do this. `narrows` finds the gaps where it could help, because these searches are slow: time the AIs after changing them.
- Units can also be deployed on a floor: `bays` lists the spots, `deployAt` checks one, and `canDeploy` is only for the ground and roofs. The AIs don't use this.
- Which floor a move goes to is up to `ui/game.ts`: `storeyFor` picks it, `changeStorey` is what the buttons beside the unit do, and `climbs` lists those buttons.
  While deploying, `settle` and `restorey` do the same without a route. In an army that is being arranged each step is played at once, so the buttons belong to the unit put down last (`placed`).
- The game counts in inches everywhere. `ui/measures.ts` rewrites lengths on the page to centimetres for players who want that (online, `followHost` makes the host's choice count), so just write `6"` or `6 inches`.
- The windows in the walls of the cities are in `PANES` (`engine/sites.ts`). `npm run city` cuts exactly these into the models, and `clearRay` looks through them.
- The walls of ruins come from the models: `npm run walls` writes `engine/walls.ts`, and `wallsOf(piece)` places them. They are never stored in
  the state. Use `solids(terrain)` for everything that can't be walked through.
- A miniature can have several poses (`files` in `data/minis.ts`). A model's place in its unit decides which one it gets. Losses come off the end, so nobody changes pose.
- `src/models/README.md` says where the models come from and how to add one. The credits on the main menu are made from `src/models/sources.json`.
- On a slow device the table lowers its own quality, then drops shadows (`easeOff`).

- Everything a player is told or asked is at the bottom centre of the page, in `.dock`: the prompt, or the dice tray in its place, and on top of that call-outs (`.feat`),
  the reminder (`.nudge`) and the AI's doodle and cries (`.ponder`). New messages go in there too. The side panel makes the dock narrower but never moves it, and its text and
  buttons are centred. What must work over dialogs (`.notes`, `.crash`) can't be inside it, so it sits right above it with `--dock`, the height the dock reaches.
  Exceptions: slides, banners and "Your turn", which cover the page for a moment, boxes that belong to what the pointer is on, and the round windows, which point at a place. `play.spec.ts` checks all this.
- `callTurn` rings and shows "Your turn" when the other side is done and it has all been shown. `nudge` reminds a player who does nothing for 10 seconds. A tab in the
  background says it in its title, because nothing is played out or heard there.

- Objectives are `Flag`s in `table.ts`, which keep their model and move to their goal. During `objectives` those not placed yet stand beside the board, all alike, and
  get their number when taken. `Marks.objective` is the one being placed and `Marks.carried` whose hand holds it: this player's is followed at once, everything else glides.
- Low things are never in the way of a move, but are always under a unit that has been put down. So `Scenery.stand` is for a unit in a hand or on its way, and `Table.restAt`
  (`Scenery.rest` plus the objectives) for where it ends up. A marker that was pushed aside is only drawn there (`Flag.goal`): its 3" ring, range and scoring go by `Flag.home`, the place in the state.
  `makeWay` works this out from where everybody is drawn, and keeps the room for units on their way out (`leaving`).
- Units may end a move in woods, as the rules say. `Scenery.part` lifts off only the plants that a unit standing there would touch, arms included, and the symbols printed on the disk show what grows there. Only for show: the wood gives cover and stops sight as before.
- `pennant` in `label.ts` is the little flag on a unit's label while it is in range of an objective. It goes by where the unit is drawn, so it follows a move that is being planned. `inRange` and `maySeize` in `engine/game.ts` decide, as at the end of a round.
- While an army is arranged, a unit dropped where it can't stand stays there in the view only (`astray`). In the state it is `waiting`, so the engine never sees a wrong
  place. After each step `righted` deploys one that fits by now. `layouts` brings them back with Undo. After a reload they are on the shelf.

## When something breaks

`src/ui/crash.ts` catches errors nobody else has caught and keeps the last five in this browser (`wargame.crashes.v1`), each with the `crumb` trail before it and
the game state. There is no server to send them to. `problems.ts` shows the note (`showProblem`) and the reports page in the menu.

- `crumb(...)` anything that would help to explain an error later. `report(e, true)` keeps an error that the game has already dealt with, without telling the player.
- `crashes()` in the browser console lists the reports. `__BUILD__` (from `vite.config.ts`) says which version one came from.
- A report holds names other players chose. Escape it like everything else.

## Sound

`src/ui/sound/`. Everything is synthesised with Web Audio, but for one recording (`clip.ts`, `src/sounds/README.md`).
That one is an Easter egg: about 1 loss in 50 comes with it, once a match at most (`screams` in `rolls.ts`). It is worked out from the log, never from `Math.random`, so that both players of an online game hear it at the same loss. It is heard when the miniature breaks or runs on the slide. The browser tests turn it off with `wargame.test.scream`. Don't mention it in the README or the game.

| File | Holds |
| --- | --- |
| `recipes.ts` | One recipe per `Sound`, plus `LEVEL` (evens out loudness) and `echo`. `kit.ts` has the building blocks |
| `cues.ts` | Pure: which sounds belong to a log line (`cuesOf`), an attack (`attackOf`) or a spot on the board (`surfaceAt`). Weapons and spells are recognised by name, then by rules |
| `music.ts` | The background music. `bar` writes the notes of a fight, and `LOUD` is how loud each is, set by ear |
| `levels.ts`, `window.ts` | The groups with a volume slider (`wargame.levels.v5`), and the part of the settings window that shows them. `base` is how loud a group is at 100%. Each sound belongs to exactly one group |
| `index.ts` | `speaker`: `play`, `cue`, `toggle`, `playMusic`, `tryMusic`. Silent until the first click, while muted (`wargame.sound`), and while the page is hidden |

- `cues.ts` matches the wording of log lines, like `rolls.ts`. `tests/builder/sound.test.ts` plays whole games against it. So does `feats.ts`, with `tests/builder/feats.test.ts`.
- With dice on, a line is heard when its dice are told (`Roll.told`), never before: a sound must not give away a result. Duels make their own noise.
- Thinking of a spell is heard (`museSound`) and seen on both screens, so that the other player can read it like a face across the table. `GameView.brewing` says who is at it, for this player and for the other one's `plan`. `incant` does the same once it is cast. The computer doesn't think of spells this way.
- A spell has two sounds: its words (`castSound`) when it is announced, the same whether it works or not, and what it does (`cuesOf`) once its die has landed.
  With dice off, whatever has a call-out is heard along with it. Only the other lines are cut to the last few (`LINES`).
- `GameView.drawTable` tells `speaker.setScene` what the music is for (`sceneOf` in `cues.ts`). A fight is heard at once, from its banner on, and calm returns after `LINGER`.
  Spells have their own (`magic`): from the words of a spell, while the other side may resist it and its dice are rolled, until its call-out is gone. Thinking of one has no music.
  `LEVELS=1 npx playwright test sound -g "music of a fight"` shows how loud each kind is and how much of it is bass.
- Dice knocks are real: `Throw.knocks` lists each contact in the physics.
- After adding or changing a recipe, run `LEVELS=1 npx playwright test sound` to see how loud each one is.
- `ready` calls for a player whose dice wait to be thrown. It is much softer than `turn`, because it comes with every roll.
- In development, `window.speaker.heard` lists the latest sounds.

## UI conventions

- Buttons use `data-act` and `data-id`, handled by one click listener per screen.
- Show units with `unitLabel` (`src/ui/label.ts`), never with a bare name in a button or heading. `nameTwins` in `engine/twins.ts` adds the Greek letter to
  `def.name` when a game starts, so the log has it too. Use `plainName` to get back to the team's own name.
- Spell tokens belong to units: `orbs` in `label.ts` draws them as dots on the label above the table, and `purse` says whose can be spent on a spell. Never show a total for a player, because tokens too far away don't count.
- Escape all text with `esc()` and coerce all numbers with `num()`. Names and even coordinates can come from another player.
- A button that can't be used now stays in place, gray, and says why when it is pressed or pointed at: `grayed(why)` instead of `disabled`, shown by `GameView.excuse`.
- Hold has to be confirmed like every other action. It is a `ghost` like any plan, but `GameView.move` leaves it out, because nothing changes on the table.
- `data-hint` and `data-more` on a part of a unit's label, or on a sign above it, say what it is when the pointer is on it (`GameView.hint`). Labels above the table let the pointer through, so there `Table.partAt` looks for it.
- First click previews, Confirm or a second click commits (except while arranging an army, where one Confirm ends it all). Keep this: it prevents misclicks on phones. Objectives need a real
  double click instead of a second click, because people click around a lot while choosing a spot.
- Dialogs are `<dialog>` elements inside `.game`, opened with `openDialog` in `ui/top.ts`. An open one blocks clicks on everything outside it, so whatever must work on top of it (messages, the crash note) goes through `onTop`, which moves it into the dialog. Call `settle(d)` before taking an open dialog off the page. The AI waits until the welcome is closed (`whenIdle`).
- In development, `window.game` is the current session: `game.state`, `game.send(...)`, `window.table` is the 3D table and `window.tray` the dice tray.
- Browser tests find a spot on the table with `table.screen({x, y})`. Use `tap`, `drag` and `begin` (closes the welcome) from `tests/e2e/helpers.ts`; dice are off unless a test asks for them.
  `meet` starts a match against the AI with chosen units, spells and exact dice. A test that lets the AI play on should click `.feat` away, as `autoplay` does.

## Tests

| Folder | Covers |
| --- | --- |
| `tests/rules/` | Every rule, plus routes on random boards checked by a separate walker |
| `tests/ai/` | OPR's AI, and full games watched by `referee.ts` |
| `tests/net/` | Joining, playing, cheating, dropping and reconnecting, with a fake PeerJS |
| `tests/builder/` | Saving, round windows, importing, points, limits, call-outs, sounds, miniatures, dice physics, building sizes |
| `tests/e2e/` | The same things in real browsers over real WebRTC |

### In CI

- The browser tests run in 8 parts, one test at a time, on machines without a graphics card. They are several times slower than at home, so
  use `long(ms)` for timeouts. `CI=1 npx playwright test <file> -g "<name>" --repeat-each=5` runs a test the same way.
- Each part takes about as long as the others, going by `tests/e2e/times.json`. Every run saves its own times; `scripts/e2e.ts` says how to
  turn those of a few runs into a new `times.json`. A new test counts as an average one until then.
- Pushing a branch doesn't start CI, but a pull request does, and so does `gh workflow run deploy.yml --ref <branch>`.
- There are no retries, on purpose: they would hide faults in timing. The usual ones are:
  - The game has a limit in real time (a hand that rests, a double click, a slide that ends), and the test waits for the page in between. Use
    `sweep`, `fling`, `twice` and `stays` from `helpers.ts`.
  - The test reads something that is only noted when the next frame is drawn.
