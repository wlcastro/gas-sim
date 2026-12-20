# @gas-sim/core

## 0.7.0

### Minor Changes

- 1a88ab2: New `gas-sim build` command: writes the project as Apps Script files, one `.gs` per `.js` file of `files` plus an `appsscript.json` with the time zone, the V8 runtime and the libraries' `scriptId` and `version`. The output goes to `dist/` (or `--out`), and the playground is left out. `@gas-sim/core` now exports `loadUserFiles`.
- 7145df1: Record the execution log with time and level. `ExecutionResult.logEntries` and `Runtime.getLogEntries()` give each `Logger`/`console` entry as `{ time, level, message }`, with the GAS levels `Info`, `Warning` and `Error`. The entries are still available after the run throws, and `Logger.clear()` does not remove them, like the GAS execution log.
- 2ee6bb2: Library functions whose name ends in `_` are now private, as in Apps Script: they are left out of the library's namespace, so `MyLib.helper_` is `undefined` in the script that uses the library. Code inside the library still calls them. Variables are unchanged.
- 7fe1961: A `libraries` entry in `gas.config.js` can be an object, `{ path, scriptId, version, developmentMode }`, that also names the published Apps Script library. `version` is a version number or `'stable'` and is required with `scriptId`. The path-string form still works. `resolveLibraries()` returns every entry in the object form, and the `LibraryConfig` and `ResolvedLibrary` types are exported.
- bb6bd96: `gas.config.js` accepts `logStyle` (`box`, `lines`, `bar`, `rail` or `plain`), the style `gas-sim run` uses to draw the execution log. The valid values are exported as `LOG_STYLES`.
- e0d4574: New optional `playground` path in `gas.config.js`. Its `.js` files run after `files/`, in the same global scope, so local-only scripts can exercise the project (private `_` functions included) without living in `files/`. It has no default: projects that do not set it load nothing new. `loadPlaygroundFiles()` is exported.
- cb87ae2: `gas.config.js` accepts `timeZone`, the IANA time zone of the Apps Script project (for example `'America/Sao_Paulo'`). `gas-sim build` writes it to `appsscript.json`; `gas-sim run` does not read it.

### Patch Changes

- 0c0d19d: Run each user file as its own script named after the file, so stack traces point at the user's file and line (`at main (Code.js:2:3)`) instead of a combined bundle. All files are compiled before any runs, so a syntax error in one file stops the execution before any top-level code runs.
- 1adc228: Keep the type and stack of errors thrown by user code. Errors from the VM sandbox were wrapped in a plain `Error`, which hid the line of the user's script.

## 0.6.0

### Minor Changes

- 2742d47: `gas-sim auth` now reports a missing, invalid or wrong-type `client_secret.json` as incomplete setup, with the full one-time setup steps, instead of "Authentication failed". Core exports `loadClientSecret`, `findClientSecretPath` and `ClientSecretError`.
- 46c85b3: Require Node.js 24 or later. Node.js 22 reaches end of life in April 2027.

### Patch Changes

- 1676441: `gas-sim auth` now also accepts the redirect URL pasted into the terminal, so sign-in works when the browser cannot reach the local callback server (devcontainers, SSH, Codespaces). The command also exits right after signing in instead of waiting for the 5-minute timeout timer.
- 64be1ff: `gas-sim auth` now recognizes a service account key saved as `client_secret.json` and explains that a "Desktop app" OAuth client is needed.
- ea818f0: Ship the TypeScript declarations (`dist/index.d.ts` and friends). The build deleted them, so `types` pointed to a missing file.
- ba552c0: Update googleapis to 191 (google-auth-library 11, gaxios 8).
