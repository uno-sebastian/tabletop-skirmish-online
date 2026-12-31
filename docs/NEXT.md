# Next: smooth dice, a scream, whose roll it is, a banner after each round, saving online games, windows for what is out of view, then CI timings

Updated 2026-12-30. Delete each part once it is done, and this file with the last one.

## Where things stand

Requests 1, 2, 6, 7, 8 and 9 are done on the branch `next-requests`: flags start beside the board, glide, and stand only where a miniature could; misplaced
units stay where they are dropped; a charge with a target only asks to confirm; messages are in the battle log. The branch is neither pushed nor merged.
All 420 unit tests and all 67 browser tests passed. "Dice thrown over the battlefield are seen..." failed once while both suites ran at the same time, and passed 4 times alone.

Flags may not stand in woods either: the user decided that on 2026-12-30 (`house.flag-woods`).

## The user's requests (not started, except for measuring 3)

### 3. A slight lag when dice are first dragged out of the tray

**Measured on 2026-12-30, not fixed yet.** With a real graphics card, the first time dice leave the tray in a match one frame takes about 217 ms. Of that,
219 ms is `Table.props()`, and later drags take 2 ms, since `Scenery.props()` keeps its answer (`things`). Drawing is not the cause: no frame took over
3 ms to draw.

- The slow part must be `Scenery.walls` in `table/terrain.ts`, going by the code: it feels out every ruin with a ray each half inch, against the whole model. That part
  was not timed on its own.
- Likely fixes: work it out ahead, in small pieces while nothing happens after the models have loaded, or keep the walls of each ruin model once, as
  `engine/walls.ts` does for the rules. Check with the same measurement that no frame is long any more.

### 4. The Wilhelm scream, as a rare Easter egg

The user wants it to happen rarely. When and how often is not decided. A suggestion: about 1 in 50 times that a miniature is lost, falls or runs away,
and at most once a match.

- Looked up on 2026-12-30: several articles, Wikipedia among them, say that Craig Smith put the whole original session on Freesound for the USC as CC0.
  The Freesound page itself has not been opened, so check the licence there. Downloading the file needs the user's yes.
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

### 14. A subtle sound when it is your turn to roll

Noted on 2026-12-30, to be done later. "Your turn" has a sound and a sign on screen. When the player has to roll, there should be a sound too: a different
one, and subtle.

- Goes well with request 5, which makes the same moment visible in the tray.
- `callTurn` in `game.ts` plays `turn`. The dice wait for the player when `DiceTray.roll` is called with `manual`, and again after tilted dice (stage `redo`
  back to `hand`): decide whether that second time needs the sound.
- A new recipe in `sound/recipes.ts`, with its `LEVEL` and a group in `levels.ts`. A fight has several rolls, so it must not get tiresome. With two players
  on one device every roll is thrown by hand: decide whether it should sound for each.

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
