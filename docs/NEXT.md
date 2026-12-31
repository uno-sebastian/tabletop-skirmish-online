# Next: flags beside the board, units left where they are dropped, smooth dice, a scream, whose roll it is, simpler charges, flags on firm ground that move smoothly, messages in the log, then CI timings

Updated 2026-12-30. Delete each part once it is done, and this file with the last one.

## The user's requests (nothing started)

The pointers come from a quick search, not from working on it. Line numbers may have moved.

### 1. Objective flags start beside the board

Against the AI and against another player, the match opens with all of its flags standing beside the board. Players drag them on, or place them, and
the AI's are seen to move from the side to their spot.

**Why:** it shows from the start how many objectives there are. It feels like a tabletop and not just an online game. And players follow what the
other side does: "I just saw them move a token from the side onto the board, that's why there is a flag there."

- The number is already in the state (`objectivesTotal`, rolled in `newGame`), so the flags still beside the board are that minus `objectives.length`.
  The state shouldn't need a new shape.
- `table/table.ts`: units not on the board stand on `shelf()`. Flags are drawn by `objective()`, and the one being placed is `Marks.objective`, dragged
  as `OBJECTIVE`. Leave room for them in `home()` and `cover()`.
- `game.ts`: `promptHtml` for the `objectives` phase, `onDrag`, `NOT_THERE`. Clicking the glowing area, adjusting and the double click work today and
  have a test ("objectives: slow clicks only try spots..."). The user said "drag them or place them", so keep them.
- Online, the plan sent in `net/live.ts` already says where the next objective is held. The AIs place through `official.ts`, with no movement shown.
- The welcome covers the table at the start, so the flags must be seen once it closes.

### 2. A unit dropped in a wrong place stays there

While arranging an army at the start, a unit put in an improper place slowly goes back to where it was. Instead it should stay where it was dropped,
with Confirm disabled and "1 unit in improper place" added to the "X units left to place" line.

- `game.ts`: the arranging branch below `onDrag` (about line 1015) only sends `deploy` if `canDeploy` agrees. `arrangeHtml` has the line and the button.
- The engine must go on refusing such places, also from a guest. So the misplaced units are probably best kept in the view only, not in the state.
  Then decide what a reload, Undo and "Hold in reserve" do with them, and how to mark them on the table.
- Moving one unit can make another right or wrong, so check them all again after each move. Word it for several units too.

### 3. A slight lag when dice are first dragged out of the tray

To look into: measure before changing anything. Not investigated yet. Places to look, as guesses only:

- `takeOut` in `table/dice.ts` hands the dice to `table/boarddice.ts`, which then builds the physics (`new Dice(...)`) with every miniature and piece
  of scenery from `Table.props()`.
- The tray and the table have a renderer each, so the first dice on the table may need their shaders and textures made there. If it only happens the
  first time, that points here, and warming it up beforehand may help.

### 4. The Wilhelm scream, as a rare Easter egg

The user wants it to happen rarely. When and how often is not decided. A suggestion: about 1 in 50 times that a miniature is lost, falls or runs away,
and at most once a match.

- It is a real recording, while every sound so far is synthesised (`src/ui/sound/recipes.ts`), so the game would get its first sound file. Check the
  licence at the source first: the original is believed to be on Freesound as CC0, from the USC archive, but that is from memory. Credit it like the
  models. If the licence isn't clear, make a scream like it in `recipes.ts` instead, and tell the user.
- It must follow the volume sliders and mute, and be heard only once the loss is shown, so that it gives nothing away.
- The chance is only for show, so it stays out of `src/engine/` and its dice. Tests need a way to force it, and it must not upset the sound tests.
- Don't mention it in the README, or it is no Easter egg.

### 5. The dice tray shows whose roll it is

When the enemy rolls, the tray should look clearly different from when the player has to roll. The user's ideas: fade the tray's colours, give it the
enemy's colours, or make it look like a separate box. In their words: "the ui emphasizes that the enemy is rolling in the dice box. okay, now you need
to roll in the dice box".

- Today only the thin top border has the side's colour (`.tray.p0`, `.tray.p1` in `style.css`), besides the dice and the words in the header.
  `.tray` also gets `hand` while dice wait for the player, and `theirs` for the other player's dice. Check when each is set in `table/dice.ts`.
- A suggestion: the enemy's roll tints the whole tray in their colour, a little dimmed, with their name in the header. The player's turn to roll is
  bright, with "Your roll" and a short highlight. Show the user a picture of two or three looks before building one.
- Players choose their colours, so don't rely on colour alone. With two players on one device there is no enemy: say whose roll it is by name.
- It stays at the bottom centre, like everything a player is told or asked. "Separate" is about its look, not its place.
- A block roll follows a hit roll at once, so the change from one side to the other must be easy to see within a fight too.

### 6. Once a charge has a target, only ask to confirm it

The user asked why charging offers other enemies to attack, when the charge itself already says who is attacked. They are right: a charge is made at
one enemy, and its `activate` action already holds the `target`. The engine and the rules need no change, only the prompt.

- Cause, from reading the code: `promptHtml` in `game.ts` lists every enemy within reach whenever `mode` is `charge`, also once one has been picked
  (`ghost` is set), right above Confirm. Dragging the unit onto an enemy sets the same mode, so the list shows up there too.
- With a target picked: no list and no "Choose who to charge", only who is charged, Confirm and Cancel. Cancel, or clicking or dragging to another
  enemy, still changes the target.
- With the Charge button and no target yet, the list is needed if several enemies are within reach. If there is only one, pick it at once and go
  straight to Confirm. That last part is a suggestion.
- Keep Confirm: the first click previews, and it prevents misclicks on phones.

### 7. Objective flags stand only where a miniature could

Flags should follow the same physical limits as miniatures, as on a real table. The user saw one in the forest. Nobody puts a marker half on a crate or
on a raised edge, but it may stand on anything a unit can move to, such as the flat top of a platform or a container.

- Best done together with request 1, as both change how flags are placed.
- `canPlaceObjective` in `src/engine/` decides where a flag may go. For miniatures it is `restOk`, which refuses a base in the side of a platform. Use the
  same check with the size of the flag's base, so that the two can't drift apart.
- Not clear, so ask the user: may a flag stand in woods? Units can move into them, but the forest was their example of what looks wrong. Perhaps the flag
  only cuts through the plants of the model there, which could also be solved by how it is drawn.
- It is a rules change: `rules/*.json` (a house rule if OPR says nothing), the engine and a `rule(...)` test together. Both AIs, the glowing area, the
  text of `NOT_THERE` and guests' actions must all follow it. `tests/rules/maps.test.ts` checks that every map still has room for all objectives.
- Saved games may hold flags in places that are no longer allowed. They should stay playable.

### 8. The other player's flag moves smoothly

While the other player tries out spots for an objective, the flag just appears in each new place. It should move there smoothly, as if they moved it by
hand, like their units already do.

- Build it together with request 1 (the flag comes from beside the board) and 7. The same movement should serve the other player, the AI and the way
  from the side onto the board.
- The plan from the other browser (`net/live.ts`) comes about 15 times a second at most while dragging, and as single jumps when they click from spot to
  spot. Glide between both. When they place it, it settles where it is, without jumping or being drawn twice.
- From a quick look, not checked: `table/table.ts` draws the flag from `Marks.objective` anew with each change, so it has nothing to move. Units keep
  their model and move towards their place. The flag probably needs the same.
- The player's own flag must still follow the pointer at once. With reduced motion (`calm()`), it may jump.

### 9. The conversation is in the battle log too

What players write to each other online should also be in the battle log, both what was sent and what came in, in between what happened in the game.
Today a message only pops up for a while, and the sender just sees "Sent".

- Taken to mean the messages between players. What the computer calls out ("Ah-ha!") was not mentioned: ask before adding that.
- `GameView.say` sends and `GameView.note` shows what comes in; `logHtml` draws the log from `state.log`. Messages are never part of the state, on
  purpose: the host's state is what counts, and `rolls.ts`, `feats.ts` and `sound/cues.ts` read the log's wording. So keep them in the view, each with
  the place in the log where it came, and mix them in when drawing. Undo doesn't matter here, as it is only for games against the AI.
- They are gone after a reload. Decide whether that is fine, and say so to the user. Today nothing is stored.
- Text from another player: `cleanWords`, then `esc()`, and `data-plain` so that no game words are marked in it. Show who said it, in their colour, and
  make it look different from what the game says. Limit how many are kept.
- The pop-up stays. Update the README, which says that a message "isn't kept", and the `app-architecture` skill.

### 10. A banner when a round is over

The user wants some sort of banner that tells the players when a round has ended. Noted on 2026-12-30, to be done later.

- Banners exist already: `GameView.slide` with the `.banner` element, used for fights (`clashHtml` in `pomp.ts`) and losses.
- The engine logs a `head` line for each new round (`passTurn` in `engine/game.ts` ends one), so the view can tell from the log or from `state.round`.
- It should come after the round's last dice and losses have been shown, also with dice off, and not get in the way of the end of the match, which has
  its own slide. Showing the score so far on it is a suggestion, not something the user asked for.

### 11. Save a game against a friend, and load it later

The user wants a way to save a game and load it again later, for when they play against a friend. Noted on 2026-12-30, to be done later.

- Today only games on one device and against the AI are saved (`saveGame` in `data/storage.ts`, called from `playLocal` in `app.ts`). Online games are
  lost once both have left: `openHost` always starts with `newGame`.
- The host has the whole state. The guest's copy has the dice seed blanked, so only the host can save a game that can go on.
- To decide with the user: one saved game or several, kept in the browser or as a file, and how the friend gets their side back (a new code, and joining
  as before). The guest's team comes from the saved state then, not from what they pick.
- A file, and whatever is in storage, is untrusted: nothing checks a whole `GameState` from outside yet. Mind `STATE_VERSION` too.

### 12. Dice that leave the screen are shown in a small round window

Noted on 2026-12-30, to be done later, **after a render test** (see 13). When dice move off the screen, a little circle at the edge points to where they
are and shows their value, as dogfight and space games point to what is out of view. In the user's words: "maybe the dice as an overlaid 3d texture
looking thing so the joy of watching it land on a value is not hidden".

- It must not be so big that it hides the board, and dice windows must not stack over each other or over the other things on the screen. So dice close
  together probably share one window.
- The dice should be seen rolling and landing in it, not just a number. A number shown before they lie still would give the result away.
- "Off screen" is for dice over the battlefield (`table/boarddice.ts`). `Table.seen` gives the place on the page. Dice behind the side panel, the dock or
  the tray can't be seen either: `GameView.clearing` knows which part of the table is free.

### 13. The same window for a unit that is moved out of view

Noted on 2026-12-30, to be done later. When the other player moves a unit where this player isn't looking, a similar window shows it, so that they
aren't out of the loop.

- The user's idea for both: a small window that uses the same camera, at the angle the player is looking from now, but panned to where the thing is.
- **First a render test**, as the user asked: a mock-up of the window with a few sizes and places, to get the look right before building either. Show it to
  the user.
- A second view of the same scene can be drawn by the table's own renderer into a part of its canvas (`setViewport`, `setScissor`), without another
  WebGL context. It costs a second drawing of the scene while it is open, so measure it on a slow device (`weak()`, `easeOff`).
- Moves come from `Marks.pose` (`far` while held, `walk` when played out). `perform` already moves the camera to a fight, and then no window is needed.
  The AI's moves probably count as well: ask.
- Messages and choices belong at the bottom centre. This window is an exception, as it points at a place: add it to the list in the `app-architecture`
  skill, and mind the test in `play.spec.ts`.

## CI timings

**Goal:** the GitHub Action passes reliably and takes about 3 to 4 minutes, with every test kept.

### Done

- GitHub is back, and three runs in a row on `main` passed and were published: 52859774775 (12 minutes, just after the outage), 52862984641 and
  52865317098 (both a little over 4 minutes). The site is up to date with 286ee53.
- Every message and choice is at the bottom centre, and nothing is shown there while moves play out ("Watch the table" is gone). The rule and its
  exceptions are in the `app-architecture` skill; a test in `tests/e2e/play.spec.ts` fails if a message box is added elsewhere.

### Left

1. Make `tests/e2e/times.json` from those three runs. Their times are kept for 7 days, so until 2027-01-06. For each run:
   `gh run download <run> --pattern 'browser-test-times-*' --dir reports/<run>`, then `npm run test:e2e:part -- times reports`, and delete `reports`.
   The file has times from the home computer, and none yet for the four "every message and choice" tests. Expect a modest gain, and don't chase
   perfectly equal parts.
2. Run `npm test`, delete this part, commit. **Ask before pushing**: a push to `main` publishes the site.

If a run fails, find the cause and fix it. No retries, and no dropped or shortened tests. For the traces: `gh run download <run>`.

## Asked, not decided

The user asked whether players should choose how dice cancel, as in Kill Team. In Firefight there is no such choice: one block die per hit. The advice
was to leave it, and that the defender's split of Blast hits, which the game does by itself, is the official choice to add if they want one. They
haven't asked for any change, so don't start on it.
