---
"gas-sim": minor
---

`gas-sim build` uses an existing `files/appsscript.json` as the base of the manifest it writes, so keys such as `oauthScopes`, `webapp`, `addOns` or `enabledAdvancedServices` are no longer dropped. `gas.config.js` adds its `timeZone` and libraries; a different `timeZone`, or a library with the same identifier and another `scriptId`, `version` or `developmentMode`, stops the build. A path-only library takes its `scriptId` and `version` from the manifest. `gas-sim run` uses the manifest's `timeZone` when the config has none, and warns about a different time zone, libraries it cannot load and advanced services it does not simulate.
