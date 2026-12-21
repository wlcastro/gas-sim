# @gas-sim/core

## 0.8.0

### Minor Changes

- b09b426: `gas-sim build` copies the `.html` files of `files/` (HtmlService templates, sidebars, dialogs) to the output with the same path, and warns about any other file it leaves out. `@gas-sim/core` exports `listProjectFiles()`, which lists every file of `files/`.
- d96e2e9: Read the `appsscript.json` that a project keeps in `files/` (for example as clasp's `rootDir`). `loadProjectManifest()` returns it, and the script time zone now resolves as `gas.config.js` `timeZone`, then the manifest's `timeZone`, then `Etc/GMT`. `gas-sim run` executes in that zone, and `Session.getScriptTimeZone()` returns it. `resolveScriptTimeZone()` takes the manifest as a second argument and reports where the zone came from (`source`) and a `conflict` when the two differ.
- 274a911: OAuth tokens are now saved per OAuth client in `~/.gas-sim/credentials/<client_id>.json`, readable by you only, so projects with different OAuth clients no longer overwrite each other's token (issue #42, ADR-004). The new `GAS_SIM_HOME` environment variable replaces `~/.gas-sim`, for the global `client_secret.json` and for tokens: in a devcontainer or Docker, point it at a persistent volume. Tokens are still never read from the project folder. An existing `~/.gas-sim/credentials.json` keeps working until the next refresh or `gas-sim auth`. `gas-sim auth --status` and the "Not authenticated" error now print the client secret in use and the token path checked. `isAuthenticated()` and `getCredentialsPath()` take an optional `projectDir`, and `getGasSimHome()` and `findCredentialsPath()` are new exports.
- a0743ba: `gas-sim run` now runs in the script's time zone, as Apps Script does: inside the sandbox, `Date` (`getHours()`, `getTimezoneOffset()`, `toString()`, the local constructor) and Intl's default zone follow `timeZone` from `gas.config.js`, or `Etc/GMT` when it is not set, the same fallback as `gas-sim build`. The runtime sets the process `TZ` for the length of the execution and restores it afterwards, so two executions running at the same time in one process should not use different zones.
- 20865c8: New core service `Session`, always available like `Logger` and `UrlFetchApp`. `Session.getScriptTimeZone()` returns `timeZone` from `gas.config.js`, or `Etc/GMT` when it is not set, and `getTimeZone()` (deprecated in Apps Script) returns the same. `getActiveUserLocale()` returns the machine's locale in the Apps Script form, such as `pt_BR`. `getActiveUser()`, `getEffectiveUser()`, `getTemporaryActiveUserKey()` and `getUser()` are not implemented yet and throw.
- 4b1f80f: New core service `Utilities`, always available like `Logger` and `Session`. `Utilities.formatDate(date, timeZone, format)` gives the same text as Apps Script: Java `SimpleDateFormat` patterns, English names whatever the locale, Java's zone names for `z` and `zzzz` (`BST`, `IST`, `GMT-03:00`), Java's handling of zone IDs (an unknown zone falls back to GMT) and Apps Script's error messages, in English or in Portuguese by the machine locale. The other `Utilities` methods are not implemented yet and throw.

### Patch Changes

- aecf8f3: Drop the `open` dependency. `gas-sim auth` now opens the browser with the platform's own command (`open` on macOS, `xdg-open` on Linux, `rundll32` on Windows), without a shell. As before, the authorization URL is printed first, and a browser that cannot be opened is ignored.
- 74aaddc: Saved tokens without an `expiry_date`, or with less than a minute left, are now refreshed before use; before, a token without `expiry_date` was never refreshed by gas-sim. Tokens that googleapis refreshes on its own during a run are now saved too, so the next run does not refresh again. Token files are written atomically, and a failed save only prints a warning.
- 7ce3da9: `timeZone` in `gas.config.js` must be an IANA name written as such, for example `'America/Sao_Paulo'`. Offsets such as `'+03:00'` and names in the wrong case such as `'america/sao_paulo'` are now rejected: Intl accepts them, but the run would silently use UTC for them.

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
