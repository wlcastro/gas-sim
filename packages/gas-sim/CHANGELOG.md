# gas-sim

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
