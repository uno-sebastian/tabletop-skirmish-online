# Tabletop Skirmish Online

Browser version of OPR's Grimdark Future: Firefight. Static site (Vite, TypeScript, no framework), peer-to-peer online play.

## Commands

- `npm test`: unit tests, about 25s. Run after every change. Each team hosts only the next one in the list: `VITE_PAIRS=all` plays every pairing, `VITE_GAMES=5` more boards.
- `npm run test:e2e`: real browsers with a local PeerJS server, about 3 minutes with `-- --workers=6`, and it uses the whole processor. Run after touching `src/ui`, `src/net` or `src/data`.
- `npm run sim -- --a official --b tactical --games 60`: AI against AI.
- `npm run build`: type-check and build.

## Ground rules

- Check rules questions in `rules/*.json`, not the PDFs. `grep -h '"special.Blast"' rules/*.json` prints one whole rule.
- A rules change means changing three things together: `rules/*.json`, `src/engine/`, and a `rule('<id>', ...)` test.
- `src/engine/` stays pure: no DOM, no network, no `Math.random`, no clocks. All dice go through `rng.ts`.
- Anything from another player, a file or storage is untrusted: `cleanTeam` for teams, `judgeGuest` for actions, `esc`/`num` for display.
- Bump `STATE_VERSION` when `GameState` changes shape, or old saves and mismatched players will break.
- Everything players read is in US spelling: color, armor, centimeters, gray.
- Summarise OPR's rules in our own words, and don't copy their army book profiles into the repo. Built-in teams are original.

## Skills

`app-architecture`, `firefight-rules`, `army-builder`, `ai-opponents` in `.claude/skills/`.
