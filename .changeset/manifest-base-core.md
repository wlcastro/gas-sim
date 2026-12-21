---
"@gas-sim/core": minor
---

Read the `appsscript.json` that a project keeps in `files/` (for example as clasp's `rootDir`). `loadProjectManifest()` returns it, and the script time zone now resolves as `gas.config.js` `timeZone`, then the manifest's `timeZone`, then `Etc/GMT`. `gas-sim run` executes in that zone, and `Session.getScriptTimeZone()` returns it. `resolveScriptTimeZone()` takes the manifest as a second argument and reports where the zone came from (`source`) and a `conflict` when the two differ.
