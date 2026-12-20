---
"gas-sim": minor
"@gas-sim/core": minor
---

New `gas-sim build` command: writes the project as Apps Script files, one `.gs` per `.js` file of `files` plus an `appsscript.json` with the time zone, the V8 runtime and the libraries' `scriptId` and `version`. The output goes to `dist/` (or `--out`), and the playground is left out. `@gas-sim/core` now exports `loadUserFiles`.
