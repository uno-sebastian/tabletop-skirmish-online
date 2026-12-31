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

1. **M: the user decides.** It is measured, see below. Don't build it unasked.
2. **After a push to main:** check that the live site sends the small size. GitHub Pages itself could not be tested before a push. Take the address
   of a `.bin` from the live script, because a build on Windows gives other hashes than GitHub's. It should be the size of the file, 20 to 210 KB:

```
curl -s -H "Accept-Encoding: gzip" -o /dev/null -w "%{size_download}" <address of a model on the live site>
```

## M: a compact binary format

Measured 2026-12-31 on the dev server in Chrome 159, a fresh page each time, three pairs of teams on each of the six maps. All the models of one match together:

| | Processor as it is | Slowed 6 times |
| --- | --- | --- |
| `parseObj` now | 89 to 121 ms | 0.7 to 1.1 s |
| of which normals and box, which M keeps | 11 to 15 ms | 0.1 to 0.15 s |
| Reading the trial format instead | 4 to 5 ms | 0.03 to 0.04 s |

- So M would save about 0.6 to 0.9 s of work on a phone that slow, and about a quarter of the models' download (1.2 to 1.6 MB becomes 0.9 to 1.2 MB).
- The work comes in pieces, one for each file, usually at most about 0.13 s when slowed. The time is spread over the download.
- It misses the limit set for skipping M, which was well under half a second.
- A faster parser for the same text gives the same result, but only saves about 14 to 24%, so it does not replace M.
- Slowing a PC 6 times only stands in for a phone. No real phone was tried.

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
