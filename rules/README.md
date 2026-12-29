# Rules as data

These files are what the code and tests are checked against, so nobody has to re-read the PDFs.

| File | Contents |
| --- | --- |
| `core.json` | Core Rules v3.6.1 |
| `solo.json` | Solo & Co-Op Rules v3.6.0, which the default AI follows |
| `army.json` | About 50 common special rules from the official army books, and the main ones still missing |
| `house.json` | Decisions of our own where the official rules leave a gap |

Each rule is one line, so `grep` finds a whole rule at once:

- `id`: used by tests, as in `rule('terrain.difficult', ...)`
- `values`: the numbers. Tests read them from here instead of repeating them
- `status`: `implemented`, `simplified` (works, but differs as described in `note`) or `missing`
- `page`: page in the official PDF
- `text`: a summary in our own words. Don't paste OPR's wording, which is copyrighted

`tests/rules/coverage.test.ts` fails if an implemented rule has no test, if a test names an unknown rule, or if the
engine and these files disagree about which special rules exist.

**When OPR publishes a new version:** update the changed lines and `meta.version`, run `npm test`, and fix what fails.
