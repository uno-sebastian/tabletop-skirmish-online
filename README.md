# Wargame Online

Play [Grimdark Future: Firefight](https://www.onepagerules.com/games/grimdark-future-firefight) in the browser:
against the AI, on one device, or online with a friend. It is a static site with no server of its own.

Unofficial fan project, not affiliated with or endorsed by OPR Games. Grimdark Future: Firefight belongs to
OPR Games. The built-in teams are original to this project, and rule summaries are in our own words.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # rules, AI, connection and team builder tests, about 12 seconds
npm run test:e2e   # real browsers, including a full online game. Needs Chrome, or set E2E_BROWSER=msedge
npm run sim        # AI against AI, see docs/ai-roadmap.md
npm run build      # type-check and build to dist/
```

## Deploy

`.github/workflows/deploy.yml` tests, builds and publishes every push to `main`. In the GitHub repository, set
**Settings > Pages > Source** to **GitHub Actions** once.

## How it fits together

| Folder | What it does |
| --- | --- |
| `src/engine/` | The rules. No browser code. `reduce(state, action, player)` returns the next state or throws `RuleError`. |
| `src/ai/` | Computer opponents and the match runner. |
| `rules/` | The official rules as data, which the tests check against. |
| `src/data/` | Built-in teams, points estimate, saving, and cleaning of untrusted team data. |
| `src/net/` | PeerJS host and guest, and what the host accepts from a guest. |
| `src/ui/` | Menus, team editor and board. |

Game state is plain JSON and includes the dice seed, so every mode uses the same engine and any game can be saved.

**Online play:** the PeerJS public broker introduces the two browsers, then the game runs directly between them.
There is no lobby or game list; you share a 6-character code or link. The host's browser runs the rules and rolls
the dice. The guest sends actions and gets the full state back, so the two cannot drift apart. A dropped guest
reconnects automatically. If the host closes the page, the game is over. The host could cheat with developer tools,
so play with people you trust.

## Rules coverage

[`rules/`](rules/README.md) lists every rule in the official Core Rules v3.6.1 and Solo & Co-Op Rules v3.6.0 with its
status, plus our own decisions where the official rules leave a gap. Not in the game yet: spellcasting (Caster),
elevation (jumping and falling), the optional AI challenge bonuses, and army-specific rules.

Suggested points in the team builder are a home-made estimate. OPR's calculator is not public.
