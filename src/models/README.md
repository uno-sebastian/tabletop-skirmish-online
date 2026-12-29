# Models

Miniatures, ruins, tall platforms, woods and rubble are by [dutchmogul](https://www.thingiverse.com/dutchmogul/designs) (Arian Croft,
Ill Gotten Games), the mines by gametree3d and the containers after a design by phrxmd. All are from Thingiverse and changed for this
game. Low platforms are drawn in code, and so are plain stand-ins for files that are missing.

| Licence | Models | Conditions |
| --- | --- | --- |
| [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) | All except those below | Credit, non-commercial, share our versions under the same licence |
| [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) | Ruins, mines | Credit, non-commercial |
| [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Containers | Credit phrxmd and gundyboyz (whose [CC BY 3.0 design](https://www.thingiverse.com/thing:1392128) it builds on), share our versions under the same licence |

The files here are shared under those same licences. Players see the credit at the bottom of the main menu, made from `sources.json`. If you
add a model, check its licence first: some dutchmogul designs are NoDerivatives (ND), such as 2693270, 2504021 and 5667987, and can't be used.

| Key | Used for | Source | CC licence | Files | W x H x D |
| --- | --- | --- | --- | --- | --- |
| `praetor` | captain | [Dominion Praetor (15mm scale)](https://www.thingiverse.com/thing:1747064) | BY-NC-SA | 1 | 39 x 31 x 13 mm |
| `enforcer` | line-a line-b | [Dominion Enforcers Mark-V (18mm scale)](https://www.thingiverse.com/thing:1415333) | BY-NC-SA | 3 | 17 x 30 x 14 mm; 16 x 24 x 17 mm; 23 x 33 x 10 mm |
| `exoknight` | lance | [Dominion ExoKnight Mark V (18mm scale)](https://www.thingiverse.com/thing:1846141) | BY-NC-SA | 1 | 35 x 35 x 17 mm |
| `peacekeeper` | breacher | [Dominion Peacekeeper Mark-V (18mm scale)](https://www.thingiverse.com/thing:1413592) | BY-NC-SA | 1 | 34 x 32 x 12 mm |
| `slasher` | matriarch | [Starbrood Slasher (18mm scale)](https://www.thingiverse.com/thing:1921172) | BY-NC-SA | 1 | 42 x 38 x 20 mm |
| `slisk` | skitter-a skitter-b | [Slisk Warriors (15mm scale)](https://www.thingiverse.com/thing:1684168) | BY-NC-SA | 2 | 39 x 34 x 20 mm; 23 x 28 x 32 mm |
| `krogg` | lurker | [Krogg Swamp Stalkers (15mm scale)](https://www.thingiverse.com/thing:1731820) | BY-NC-SA | 1 | 18 x 46 x 8 mm |
| `mytoan` | spitter | [Mytoan Spore Soldiers (15mm scale)](https://www.thingiverse.com/thing:1596324) | BY-NC-SA | 3 | 23 x 30 x 19 mm; 21 x 30 x 19 mm; 21 x 30 x 19 mm |
| `engineer` | boss | [Freespace Engineer (15mm scale)](https://www.thingiverse.com/thing:1747034) | BY-NC-SA | 1 | 17 x 33 x 16 mm |
| `goblin` | scrap-a scrap-b | [Space Goblin Junker Crew (28mm/32mm scale)](https://www.thingiverse.com/thing:3292774) | BY-NC-SA | 3 | 29 x 27 x 19 mm; 18 x 28 x 19 mm; 25 x 25 x 15 mm |
| `scav` | longshot | [Tunnel Scav (18mm scale)](https://www.thingiverse.com/thing:2199266) | BY-NC-SA | 1 | 27 x 32 x 12 mm |
| `repairmech` | hauler | [Repair Mech (15mm scale)](https://www.thingiverse.com/thing:1700984) | BY-NC-SA | 1 | 25 x 23 x 27 mm |
| `ruin` | ruin | ["Bizarrchitecture" Arcane Ruins (15mm scale base set)](https://www.thingiverse.com/thing:1535920) | BY-NC | 5 | 8.1 x 4.4 x 5.7 in; 4.3 x 3.6 x 4.3 in; 7.6 x 3.9 x 4.4 in; 7.3 x 3.3 x 4.4 in; 7.6 x 1.3 x 4.3 in |
| `hab` | tower | [Modular Hab Units](https://www.thingiverse.com/thing:7317406) | BY-NC-SA | 1 | 4.8 x 4.0 x 6.9 in |
| `flora` | woods | [Alien Flora series 3 (any scale)](https://www.thingiverse.com/thing:3052978) | BY-NC-SA | 4 | 2.3 x 3.2 x 2.3 in; 1.6 x 1.6 x 1.6 in; 0.9 x 2.0 x 0.9 in; 1.5 x 1.9 x 1.4 in |
| `rubble` | rubble | [Delving Decor: Rocky Rubble (28mm/Heroic scale)](https://www.thingiverse.com/thing:2366953) | BY-NC-SA | 4 | 1.6 x 0.4 x 1.3 in; 1.5 x 0.3 x 1.3 in; 1.3 x 0.4 x 1.2 in; 1.7 x 0.1 x 1.1 in |
| `container` | high | [Customizable shipping container](https://www.thingiverse.com/thing:3917567) by phrxmd | BY-SA | 5 | 4, 5, 6 or 7 x 2 x 1.5 in; 3 x 2 x 3 in |
| `mine` | mines | [Generic Wargame - Mines](https://www.thingiverse.com/thing:2775127) by gametree3d | BY-NC | 3 | 15 x 5 x 16 mm; 14 x 3 x 14 mm; 14 x 2 x 14 mm |

| File | What it is |
| --- | --- |
| `sources.json` | Page, licence, files, size and conversion settings of every model. The converter and the credits read it |
| `scripts/models/convert.py` | STL to small OBJ: turns, slices off the base, stacks, scales, centres, simplifies, measures |
| `scripts/models/container.py` | Builds the containers from measurements, without an STL |
| `scripts/models/render.py` | Draws STL or OBJ files to a PNG from four sides, to check them |

## Conventions

- **Millimetres.** The game divides by 25.4. **Y is up, +Z is the front, +X is the right-hand side seen from the front.** Lowest point at `y = 0`.
- Geometry only: no materials, UVs or normals. The game works out colours itself (`src/ui/table/assets.ts`).
- Minis: origin on the ground between the feet, no base (the game draws one). 6,000 triangles, 160 KB. The game enlarges them by
  toughness (`look` in `src/ui/table/figure.ts`). `head` in `src/data/minis.ts` tells the paint where the head ends when arms or weapons reach higher.
- Terrain: origin in the middle of the outline. The game turns pieces by quarter turns and mirrors ruins.
- **Ruins:** doorways are 27 mm wide so that a 25 mm base fits. `ruin-b` is only the upper storey of its building: the opening in the
  ground floor is too narrow for a group or a 50 mm base.
- **Containers:** `container-<length>x<width>.obj` in inches, doors at +X. The page's STL is an open show model with rooms inside, so `container.py`
  builds closed ones by the same plan. If `makeTerrain` gets new container sizes, add them to `SIZES` and run it; a test compares the two. The fourth
  number of each point is its shade, because walls, frame and grooves touch and can't be told apart by position.
- **Hab:** two ground floors and a roof, with the roof exactly 4 in up and its parapet pressed flat, so that bases can stand at the edge. The game
  adds a hatch over the stairwell and a landing in the missing corner. The door faces +X. The page's `Hab_UpperLevel` has a balcony that
  would stick out of the area the rules use.

## Adding or changing a model

1. **Download by hand**, in a browser: Thingiverse answers scripts with a 403 that says robots and scraping aren't allowed. "Download as a guest" works
   without an account. Never commit an STL or a zip; `RAW/` and both file types are ignored by git. Skip `Split` files, they are cut in half for printing.
2. Set up Python once, outside the project (3.12 worked):
   `python -m venv venv`, then `venv/Scripts/python -m pip install --only-binary :all: numpy scipy pymeshlab fast-simplification`
3. Draw the STLs with `render.py`, and fill in `sources.json`. Bases are about 2 mm thick; a thin disc left under the feet means `cut` is a little too low.
4. `python scripts/models/convert.py <folder with STLs> [key ...] --out <folder>`, draw the results and compare. Then run it without `--out`.
5. After changing a ruin: put its half outline in `RUINS` (`src/engine/terrain.ts`), run `npm run walls`, then `npm test`. "No ruin traps a unit"
   finds openings that are too narrow. Bump `STATE_VERSION` if a name changed, because saved games hold it.

MeshLab's simplifier is best for minis and buildings. The faster one stalled on brickwork at 40,000 triangles or more and bent the walls; it is fine for plants and
rocks. The hab needs 24,000 triangles, or its roof tiles tilt. Always look at the picture: error figures alone miss lost spears and thin arms.
