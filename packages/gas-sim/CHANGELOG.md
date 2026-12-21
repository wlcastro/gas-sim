# gas-sim

## 0.8.0

### Minor Changes

- b09b426: `gas-sim build` copies the `.html` files of `files/` (HtmlService templates, sidebars, dialogs) to the output with the same path, and warns about any other file it leaves out. `@gas-sim/core` exports `listProjectFiles()`, which lists every file of `files/`.
- d96e2e9: `gas-sim build` uses an existing `files/appsscript.json` as the base of the manifest it writes, so keys such as `oauthScopes`, `webapp`, `addOns` or `enabledAdvancedServices` are no longer dropped. `gas.config.js` adds its `timeZone` and libraries; a different `timeZone`, or a library with the same identifier and another `scriptId`, `version` or `developmentMode`, stops the build. A path-only library takes its `scriptId` and `version` from the manifest. `gas-sim run` uses the manifest's `timeZone` when the config has none, and warns about a different time zone, libraries it cannot load and advanced services it does not simulate.
- 274a911: OAuth tokens are now saved per OAuth client in `~/.gas-sim/credentials/<client_id>.json`, readable by you only, so projects with different OAuth clients no longer overwrite each other's token (issue #42, ADR-004). The new `GAS_SIM_HOME` environment variable replaces `~/.gas-sim`, for the global `client_secret.json` and for tokens: in a devcontainer or Docker, point it at a persistent volume. Tokens are still never read from the project folder. An existing `~/.gas-sim/credentials.json` keeps working until the next refresh or `gas-sim auth`. `gas-sim auth --status` and the "Not authenticated" error now print the client secret in use and the token path checked. `isAuthenticated()` and `getCredentialsPath()` take an optional `projectDir`, and `getGasSimHome()` and `findCredentialsPath()` are new exports.
- 280c3b5: `gas-sim run` reads `timeZone` from `gas.config.js` and runs the script in that zone. When it is not set, the run uses `Etc/GMT`, like `gas-sim build`, and prints a warning.

### Patch Changes

- aecf8f3: Upgrade `commander` from 12 to 15.
- 6781d1c: Drop the `chalk` dependency: terminal colors now come from Node's built-in `util.styleText`. Output is unchanged, and `NO_COLOR` and `FORCE_COLOR` still work. This removes six packages from the install, all of them unmaintained for years.
- Updated dependencies [b09b426]
- Updated dependencies [aecf8f3]
- Updated dependencies [d96e2e9]
- Updated dependencies [274a911]
- Updated dependencies [74aaddc]
- Updated dependencies [a0743ba]
- Updated dependencies [20865c8]
- Updated dependencies [7ce3da9]
- Updated dependencies [4b1f80f]
  - @gas-sim/core@0.8.0

## 0.7.0

### Minor Changes

- 1a88ab2: New `gas-sim build` command: writes the project as Apps Script files, one `.gs` per `.js` file of `files` plus an `appsscript.json` with the time zone, the V8 runtime and the libraries' `scriptId` and `version`. The output goes to `dist/` (or `--out`), and the playground is left out. `@gas-sim/core` now exports `loadUserFiles`.
- 9efaee2: `gas-sim run` shows the run like the GAS execution log: `Execution started`, each log with its time and colored level, then `Execution completed` or the error. Logs written before an error are no longer lost. Choose the look with `--log-style`, `GAS_SIM_LOG_STYLE` or `logStyle` in `gas.config.js`: `box` (default), `lines`, `bar`, `rail` or `plain`, which is used automatically when the output is not a terminal. The whole log, errors included, now goes to stdout.
- 2a98d4e: `gas-sim run` shows errors from user code like the GAS execution log: the error, then one `function @ File.js:line` line per user frame, without runtime internals.

### Patch Changes

- Updated dependencies [1a88ab2]
- Updated dependencies [7145df1]
- Updated dependencies [2ee6bb2]
- Updated dependencies [7fe1961]
- Updated dependencies [bb6bd96]
- Updated dependencies [e0d4574]
- Updated dependencies [cb87ae2]
- Updated dependencies [0c0d19d]
- Updated dependencies [1adc228]
  - @gas-sim/core@0.7.0

## 0.6.0

### Minor Changes

- 46c85b3: Require Node.js 24 or later. Node.js 22 reaches end of life in April 2027.

### Patch Changes

- 2742d47: `gas-sim auth` now reports a missing, invalid or wrong-type `client_secret.json` as incomplete setup, with the full one-time setup steps, instead of "Authentication failed". Core exports `loadClientSecret`, `findClientSecretPath` and `ClientSecretError`.
- b76eb4a: `gas-sim --version` now prints the installed CLI version instead of the version of the project that runs it.
- Updated dependencies [1676441]
- Updated dependencies [64be1ff]
- Updated dependencies [2742d47]
- Updated dependencies [ea818f0]
- Updated dependencies [ba552c0]
- Updated dependencies [46c85b3]
  - @gas-sim/core@0.6.0
