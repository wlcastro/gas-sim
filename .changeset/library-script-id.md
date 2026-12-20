---
"@gas-sim/core": minor
---

A `libraries` entry in `gas.config.js` can be an object, `{ path, scriptId, version, developmentMode }`, that also names the published Apps Script library. `version` is a version number or `'stable'` and is required with `scriptId`. The path-string form still works. `resolveLibraries()` returns every entry in the object form, and the `LibraryConfig` and `ResolvedLibrary` types are exported.
