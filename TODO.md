# Backlog

- **Dawnward Vigil balance.** It still wins a little too often with the Official AI (61%), see `docs/ai-roadmap.md`.
- **Rarer army book rules**, marked `missing` in `rules/army.json`, as teams need them. Takedown is left out on purpose: its line there says why.
- **AIs that jump** between platforms.
- **Splitting Blast hits.** The official rules let the defender choose, and the game does it by itself. Only if it is wanted: it was
  discussed on 2026-12-30 and not asked for.
- **A compact binary model format.** Only if matches are slow to start on a real phone, or the number of models doubles: it was measured and
  skipped on 2026-12-31. With the processor slowed 6 times, `parseObj` takes 0.7 to 1.1 s for one match. 16-bit positions and corners, made
  from the `.obj` files in the build, would save 0.6 to 0.9 s of that and a quarter of the models' download. Normals would still be worked
  out in the browser, and the containers' shades must be kept. A faster parser for the text saves only 14 to 24%.

Plans for the AIs are in `docs/ai-roadmap.md`.
