# Next: a smaller download

Updated 2026-12-31. XS and S are done, on the branch `smaller-download`. Delete this file when M is decided.

## Where it stands

Three commits on `smaller-download`, **not pushed or merged. Ask before either**:

1. The new miniatures, scenery and maps.
2. XS: the build publishes the models gzipped (`packedModels` in `vite.config.ts`, `unpack` in `assets.ts`).
3. S: a match fetches only what it draws (`modelsFor` in `src/ui/table/needs.ts`).

XS and S each passed `npm test`, `npm run build` and `npm run test:e2e -- --workers=6`, and Pine ridge and Crash site were looked at on the built site.

First match, Meridian Wardens against Mire Brood, measured in Chrome with a local server that compresses what GitHub Pages does:

| | Models | Everything |
| --- | --- | --- |
| Online before this branch (41 models) | 6.54 MB | 6.97 MB |
| With the new models (77), before XS | 12.16 MB | 12.59 MB |
| After XS | 4.40 MB | 4.82 MB |
| After S | 1.23 to 1.66 MB, 25 to 35 files, depending on the map | 1.66 to 2.08 MB |

## Still to do

1. **M: only the measurement**, then tell the user whether it is worth doing. Don't build it unasked.
2. **After a push to main:** check that the live site sends the small size. GitHub Pages itself could not be tested before a push. Take the address
   of a `.bin` from the live script, because a build on Windows gives other hashes than GitHub's. It should be the size of the file, 20 to 210 KB:

```
curl -s -H "Accept-Encoding: gzip" -o /dev/null -w "%{size_download}" <address of a model on the live site>
```

## M: a compact binary format

Only worth it if phones are slow to start, or if the number of models doubles. Measure first: time `parseObj` for one match on a slow phone or with
the browser's processor slowed 6 times. If it takes well under half a second after S, skip this.
For the measurement: open the dev server in Playwright, slow it with `Emulation.setCPUThrottlingRate` at 6, fetch the files of `modelsFor(newGame(...))` for
each map, and time `parseObj` on them. Time `computeVertexNormals` and `computeBoundingBox` separately, because M would not save those.

- Format for each model: a short header (counts, offset, scale), positions as 16-bit whole numbers, triangle corners as 16-bit indices. All 77 models
  have fewer than 65,536 points; make the build fail if one ever has more. Then gzip, as in XS.
- Containers also have a shade for each point (the fourth number of `v`), which the trial left out. Keep it, for example as one byte.
- Make it in the build from the `.obj` files, so those stay the source and nothing else has to change. Normals and colours are still worked out in
  the browser.
- 16 bits over the largest side is finer than 0.01 mm, so nothing should look different. The rules read walls and sizes from the `.obj` files,
  never from this format.

Done when: a unit test turns every model into the format and back within 0.01 mm, with the same triangles, and pictures of a match before and after look the same.

## Checks, if M is built

`npm test`, `npm run build`, `npm run test:e2e -- --workers=6`, and a look at a match on Pine ridge and on Crash site.
