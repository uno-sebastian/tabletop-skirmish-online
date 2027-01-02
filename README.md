# Tabletop Skirmish Online

**[Play it here](https://uno-sebastian.github.io/tabletop-skirmish-online/)**

Play [Grimdark Future: Firefight](https://www.onepagerules.com/games/grimdark-future-firefight) in the browser:
against the AI, on one device, or online with a friend. It is a static site with no server of its own.

Unofficial fan project, not affiliated with or endorsed by OPR Games. Grimdark Future: Firefight belongs to
OPR Games. The built-in teams are original to this project, and rule summaries are in our own words.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # rules, AI, connection and team builder tests, about 25 seconds. VITE_PAIRS=all pits every team against every other
npm run test:e2e   # real browsers, including a full online game, about 3 minutes. Needs Chrome, or set E2E_BROWSER=msedge
npm run sim        # AI against AI, see docs/ai-roadmap.md
npm run build      # type-check and build to dist/
```

## Teams

The built-in ones are all close to the standard 400 points. You can also build your own, or change a copy of one of these.

- **Meridian Wardens**: armored garrison troops, few and steady at mid range.
- **Mire Brood**: fast swamp predators, deadly once they reach you. Spells.
- **Cinder Reclaimers**: salvage crews with borrowed heavy guns. Spells.
- **Pale Canopy**: a creeping fungus and its thralls, slow to kill. Spells.
- **Farwake Expedition**: mapmakers on dead worlds, a mixed crew with a ship overhead. Spells.
- **Saltwind Corsairs**: raiders who shoot, then slip away. Spells.
- **Glasswing Cell**: saboteurs in suits of living glass. Few, and hard to reach until they move.
- **Obsidian Foundry**: walking engines and the keeper who mends them. Brutal up close.
- **Kitewatch Rangers**: marsh rangers who spot with kites. Strong at long range, weak in melee. Spells.
- **Thornmane Pack**: a horned pack that never backs down. Wild charges, weak guns. Spells.
- **Nightlamp School**: apprentice lamplighters led by their teachers. Many bodies, lucky streaks up close. Spells.
- **Verdigris Order**: armored knights eaten by living rust, who keep getting up. Spells.
- **Stillbell Tribunal**: judges whose bells smother sorcery. Sturdy, short-ranged, and hard on Casters.
- **Dawnward Vigil**: five elite sentinels, each a master of one thing.

## Maps

Choose one when you start or host a game. A rematch uses the same choice.

- **Random**: a different battlefield every game.
- **Pilgrims' Cross**: pale abbeys and the tombs of saints where two cobbled roads meet.
- **Sporefall**: a mossy city full of giant mushrooms, with a dirt track through it.
- **Winterwatch**: snow, pines and a frozen road.
- **Foundry Nine**: reactors, containers and steel decks along an asphalt road.
- **The Lost Gardens**: sandstone villas, hedges and gravel paths.
- **Cinder Gate**: a burnt city on ground that still glows.
- **Tomb halls**: dark passages with narrow openings, and hardly any long shots.
- **Container yard**: open lanes between containers, steel decks and reactors, with two towers in the middle.
- **Overgrown quarter**: ruins and fungal woods, with few long shots.
- **High terraces**: a brick town, its houses with roofs at 2", 4" and 6". Climb from story to story, or jump across the street.
- **Pine ridge**: dark woods and tall rocks around an alien monolith.
- **Crash site**: a crashed saucer between chemical tanks, reactors, empty housing and steel platforms.

The first six are cities with two strongholds, and the dice decide which way round each lies. Strongholds are open yards behind low walls, with a tall corner: units can stand
below its floors, 3.5" up, and on top at 6". The large ruins have a floor at 3.5" too. Low walls are seen over, but give cover.
Units see and shoot through the windows in the tall walls too, and whoever is behind one is in cover.

Then choose where the sides start. Every layout goes with every map: the standard one, or the zones and objectives of a scenario from OPR's free
Tournament Pack (1 to 4) or Narrative Pack (Weightless, Spec-Ops, Lab Raid). The rest of those scenarios isn't used, so the winner is always whoever
holds the most objectives.

Units can climb on containers and platforms, shoot from them and jump between them. Going up or down more than 3" at once takes a ladder or stairs. Landmarks (rocks, wrecks, tanks and thick walls) and the walls of ruins are solid.

## The table

- Drag to turn, right-drag or WASD to slide, wheel or pinch to zoom, Q and E to turn. **T** looks from above, **R** resets the view.
- Pick a miniature up and drag it to move, charge or deploy. The tape shows the distance and what the move would be, and signs
  above enemies show who could be shot from there or charged. Clicking a unit shows the same from where it stands, with a
  dashed ring for the reach of each weapon. Right-click while dragging puts it back.
- Against the AI you deploy your whole team at once: drag units from the shelf, rearrange them freely, then press Confirm. The AI
  deploys after that. With two players, you take turns placing one unit each.
- First roll for the number of objectives, or pick it, unless the layout has a number of its own. That goes for matches against the AI too.
- Towers and houses can be entered through doors and windows: click one, or drag a unit onto it. A moving unit stays on its own floor, or
  goes to the lowest one within reach. The buttons beside it take the stairs or the ladder, and are gray when it can't get there. Next to a
  building there is one for the ladder to the roof. Move out and back within 4 seconds, and it still goes to the floor you chose.
- Units can start the game in a building too. Drop one on a building in your deployment zone, then use the same buttons to pick its floor or the roof.
- Distances are in inches or centimeters (1" = 2.5 cm), as you like. Online, the host's choice counts for both players.
- "Settings", in the main menu and at the left of the table, has measurements, the size of your dice (12 mm mini to 50 mm jumbo), sound, less motion and simpler graphics. Your name and color are there too, but only from the main menu.
- Objectives go in the glowing area: click to try a spot, drag to adjust, double-click to place.
- Everything makes a sound, and quiet music plays behind it. It picks up a beat when units shoot, and turns dark and heavy in melee. While a spell is cast, resisted and rolled for, it shimmers over a heartbeat. The speaker button at the top left turns it all off, and stays that way.
  "Sound levels" in the settings has a slider for each kind of sound.
- You are blue and the enemy is red, unless you pick other colors before a match. Online, both screens show the same colors. If you both pick the same one, the host's army
  gets a grayer shade of it. If you both pick black or white, the host keeps it and the other army turns gray. You also see each other's dice size.
- Every unit is shown with its health on its team's color, then its name. Units of the same kind get a Greek letter, such as Skitterlings β.
- A green check mark means that a unit has acted this round. Its miniatures go dull as well.
- Rest the mouse on any unit, or on a button that names one, to see its weapons, special rules and spells.
  Move onto the card to look up its underlined words. On a touch screen, tap the unit.
- When the computer is thinking, a doodle pops up above the words that say so. It calls out when it moves ("Ah-ha!") and when it attacks ("Grrr!").
  The "mmm" and the calls each have their own volume slider.
- Against the AI you can turn on Undo, before the match or at the top left. "Take back" (Ctrl+Z) then undoes your last decision and
  whatever the computer did since, as often as you like. The dice stay the same: the same move gives the same rolls.
  Steps from before a page reload can't be taken back.
- **M** measures between any two points or miniatures. **P** hides the battle log.
- Grab your dice with the mouse, swing them and let go while moving: they fly the way your hand was going. A plain click only
  puts them back. Space or "Throw for me" also throws.
- Online, you see what the other player does as they do it: the unit in their hand, the move they think better of, and their dice, also when they throw them over
  the battlefield. A chime and "Your turn" tell you when it is up to you again, and there is a reminder after 10 seconds.
- Online, type below the battle log to send the other player a message. It pops up on their screen with a button to reply. Both of you find it in the battle log until the page is closed or reloaded.
- Online, you can also talk. "Mic" at the top left turns your microphone on, and off again for real, not just muted. It is always off to begin with. A microphone beside a name
  shows who has theirs on. While the other player's is on, "Mute" and the slider below it set whether and how loud you hear them. Headphones keep them from hearing your game.
- The host's browser saves the latest online game after every step. Choose Resume online game in the menu, and send your friend the new code. They get their own side back.
- When dice fly out of view, or an enemy unit moves there, a small round window at the edge shows it from above and points to where it is.
- When units fight, the camera turns to show both above the dice tray, then goes back to your view. Hits and block dice then fight
  it out in the tray.
- Every miniature that is removed gets a slide of its own, and so does the end of the match. Click to close a slide early.
- A unit that routs isn't destroyed but runs away: its miniatures hop off the slide, and then off the table.
- Units keep their formation, but go through narrow gaps one by one: if one base fits through, the whole unit does.
- Walls of ruins that still stand stop movement and sight. Doors, windows and gaps don't stop sight, and low rubble is stepped over.
- Dotted words explain themselves: point at one, or click or tap it to keep its box open. Words inside a box open another on top, up
  to five. On a touch screen, hold a word that sits on a button. Tapping terrain explains it too.
  The texts are in [`src/data/glossary.json`](src/data/glossary.json): add an entry and it works everywhere.
- Carry the dice out of the tray to throw them across the battlefield. A fast swing goes straight over the edge, a slow hand has
  to pull a little further. Once they are out you can swing them right across the tray: they only go back in if you hold them still
  over it for a moment. Dice bounce back from the edges of the table, and knock over miniatures and scenery, which are put
  back afterwards. Dice that don't lie flat are thrown again.
- Each roll is laid out above the tray just as it fell. Then the dice fight it out, and failed blocks and blocked hits are crossed off one by one.

`npm run build` puts the models in `dist/`. Without the files the game still runs, with plain stand-in shapes.

## When something breaks

A note says so, and you can usually play on. The error is kept in your browser with what led up to it and the game as it was; nothing is sent
anywhere. **Problem reports** at the foot of the main menu lists the last five. Copy one into a
[new issue](https://github.com/uno-sebastian/tabletop-skirmish-online/issues/new) to get it fixed, but know that it holds player and team names.

## Deploy

`.github/workflows/deploy.yml` runs the unit tests, the browser tests and the build on every pull request and every push to `main`.
A push to `main` is published only if all of them pass. In a fork, set **Settings > Pages > Source** to **GitHub Actions** once.

## How it fits together

| Folder | What it does |
| --- | --- |
| `src/engine/` | The rules. No browser code. `reduce(state, action, player)` returns the next state or throws `RuleError`. |
| `src/ai/` | Computer opponents and the match runner. |
| `rules/` | The official rules as data, which the tests check against. |
| `src/data/` | Built-in teams, points estimate, saving, and cleaning of untrusted team data. |
| `src/net/` | PeerJS host and guest, and what the host accepts from a guest. |
| `src/ui/` | Menus, team editor and the game screen. |
| `src/ui/table/` | The 3D table and dice tray (three.js, cannon-es). |
| `src/ui/sound/` | Sound effects and music, made in the browser with Web Audio. |
| `src/sounds/` | The few that are recordings, with their sources and licenses. |
| `src/models/` | Miniatures, buildings and plants. See [Models](#models) for sources and licenses. |

Game state is plain JSON and includes the dice seed, so every mode uses the same engine and any game can be saved.

**Online play:** the PeerJS public broker introduces the two browsers, then the game runs directly between them.
There is no lobby or game list; you share a 6-character code or link. The host's browser runs the rules and rolls
the dice. The guest sends actions and gets the full state back, so the two cannot drift apart. A dropped guest
reconnects automatically. Voice chat is a PeerJS call between the same two browsers, encrypted like the rest. If the host closes the page, the game is over. The host could cheat with developer tools,
so play with people you trust.

## Models

Miniatures and most scenery are by [dutchmogul](https://www.thingiverse.com/dutchmogul/designs) (Arian Croft, Ill Gotten Games), the mines by
gametree3d, and the containers follow a design by phrxmd. All were changed for this game. They are under Creative Commons licenses that allow a free
site with the credit in the main menu, and nothing commercial. [`src/models/README.md`](src/models/README.md) lists each model with its license, and
how to add one.

## Rules coverage

[`rules/`](rules/README.md) lists every rule in the official Core Rules v3.6.1 and Solo & Co-Op Rules v3.6.0 with its
status, plus our own decisions where the official rules leave a gap. Spellcasting, elevation (climbing, jumping and falling)
and about 50 common army book rules are in the game. So are the optional AI
challenge bonuses. Not in yet: auras and about 300 rarer army rules. [`TODO.md`](TODO.md) has the backlog.

Suggested points in the team builder are a home-made estimate. OPR's calculator is not public.
