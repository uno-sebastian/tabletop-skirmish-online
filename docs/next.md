# Next: a smaller download

Written 2026-12-31. Do the steps in order; each one stands on its own and gets its own commit. Delete this file when they are done.

## Before you start

The new miniatures and scenery (23 minis, 13 scenery models, the maps Pine ridge and Crash site, `STATE_VERSION` 12) are finished and tested,
but were **not committed or pushed** when this was written. Look at `git status` first. Commit them as their own change, on a branch, before
touching anything here. Ask before each push. Ideally step XS goes online together with them.

## Where we stand

| | Now | Limit of GitHub Pages |
| --- | --- | --- |
| Built site (`dist`) | 19 MB, of which 5 MB is the source map that players don't fetch | 1 GB |
| Models, 77 `.obj` files | 12.15 MB sent, 4.37 MB if gzipped (minis 2.62, scenery 1.74) | |
| First visit in all | about 12.5 MB, so about 8,000 new players a month | 100 GB a month, a soft limit |

We are nowhere near a limit. This is about how long a new player waits.

Two causes:

1. **GitHub Pages doesn't compress `.obj`.** Checked on the live site: the script arrives with `Content-Encoding: gzip`, but models come as
   `Content-Type: application/x-tgif` at full size.
2. **Every match loads every model.** `loadModels()` in `src/ui/table/assets.ts` fetches all of them, whichever teams and map are played.

| Size | Step | Models sent on a first match |
| --- | --- | --- |
| XS | Get them sent compressed | 12.15 → about 4.4 MB (measured with gzip) |
| S | Load only what the match needs | about 1.5 to 2.5 MB (estimate) |
| M | A compact binary format | the full set would be about 3.3 MB (measured on a trial), and quicker to read |

## XS: get the models sent compressed

Keep the `.obj` files in `src/models` as they are: `scripts/walls.ts`, the converters and `tests/builder/table.test.ts` read them. Only what the
build publishes has to change.

- **Suggested:** a small Vite plugin that publishes each model gzipped (`.obj.gz`), unpacked in the browser with `DecompressionStream('gzip')`. It
  doesn't depend on what GitHub chooses to compress. Watch out for servers, such as Vite's own, that send `.gz` with `Content-Encoding: gzip`: the
  browser then unpacks it first and doing it again fails. Look at the first two bytes (`1f 8b`) before unpacking, or use a neutral ending such as `.bin`.
- **Simpler, but check it first:** publish them under an ending that GitHub does compress. `.js` is proven; `.txt` and `.json` are likely but not tested.
- `urls` in `assets.ts` is an `import.meta.glob` with `?url`. The dev server and the browser tests must keep working too, not only the build.
- A model that fails to load must still be left out quietly, with the stand-in drawn instead.

Done when: `npm run build` publishes about 4.4 MB of models, all tests pass, and after the push the live site really sends the small size:

```
curl -s -H "Accept-Encoding: gzip" -o /dev/null -w "%{size_download}" <address of a model on the live site>
```

Take the address from the live script. File names contain a hash, and a local build on Windows gives other hashes than GitHub's.

## S: load only what the match needs

- `loadModels()` keeps one promise for everything (`loading ??=`). Make it take a list of files and keep one promise **per file**, so a second match
  only fetches what is new.
- Its one caller is the constructor in `src/ui/table/table.ts`, which then rebuilds the scenery and minis and sets `data-ready`. The browser tests wait
  for `data-ready`, so set it only when everything this match needs is there.
- What a match needs:
  - every pose in `MINIS[...]` for the units of both teams. Teams can be made by players: use what `figure.ts` really picks, including its fallback
    for units without a `mini`.
  - for each piece of terrain: its `art` (ruins, towers, landmarks, `DECK`, `PINES`), `containerOf(...)` for containers, `PLANTS` for other woods,
    `ROCKS` for rubble and `MINES` for mines. Names may come from another player, so only look them up in the known lists.
- Best kept as one pure function, `modelsFor(state)`, with a unit test: for every map and every built-in team, it lists every file that drawing asks
  for and no other team's minis.
- Check slides, dialogs (`stage.ts`), wrecks, resuming a saved match, a rematch with other teams, and joining online. All draw miniatures.
- Optional: fetch the rest quietly once the match is ready. That makes the next match start at once but gives back most of the saving in traffic,
  so leave it out unless switching teams feels slow.

Done when: a browser test counts the model requests of one match and finds no other team's files, and the README of the models says how a new model gets loaded.

## M: a compact binary format

Only worth it if phones are slow to start, or if the number of models doubles. Measure first: time `parseObj` for one match on a slow phone or with
the browser's processor slowed 6 times. If it takes well under half a second after S, skip this.

- Format for each model: a short header (counts, offset, scale), positions as 16-bit whole numbers, triangle corners as 16-bit indices. All 77 models
  have fewer than 65,536 points; make the build fail if one ever has more. Then gzip, as in XS.
- Containers also have a shade for each point (the fourth number of `v`), which the trial left out. Keep it, for example as one byte.
- Make it in the build from the `.obj` files, so those stay the source and nothing else has to change. Normals and colours are still worked out in
  the browser.
- 16 bits over the largest side is finer than 0.01 mm, so nothing should look different. The rules read walls and sizes from the `.obj` files,
  never from this format.

Done when: a unit test turns every model into the format and back within 0.01 mm, with the same triangles, and pictures of a match before and after look the same.

## Checks for every step

`npm test`, `npm run build`, `npm run test:e2e -- --workers=6`, and a look at a match on Pine ridge and on Crash site.
