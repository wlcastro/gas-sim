# ADR-003: Export Projects to Apps Script

## Status

Accepted

## Context

gas-sim runs a project's code locally against real Google APIs. The code in `config.files` is already plain Apps Script: scripts without modules that share one global scope. Moving it to Apps Script is still a manual job: each `.js` file is copied by hand or pushed with clasp, and `appsscript.json` is written by hand.

Two things make that harder than copying files:

* Libraries are declared in `gas.config.js` as local paths. The `dependencies.libraries` entry of `appsscript.json` needs the published library's script ID and version instead.
* People also use gas-sim to develop libraries. A library is loaded by every script that uses it, so its size matters.

Constraints:

* clasp's default OAuth client will be disabled on 2027-03-01. After that, clasp users must bring their own OAuth client, which gas-sim users already do.
* Pushing code with the Apps Script API needs the `script.projects` scope and a manual opt-in in the user's Apps Script settings. gas-sim asks only for `spreadsheets` today.
* Apps Script has no source maps. Errors in minified code point at unreadable lines.
* The editor builds a library's autocomplete from the JSDoc of its public functions.

## Problem

gas-sim cannot produce the files Apps Script needs, so the step from a working local project to a deployed one is manual and error-prone, and libraries cannot be shipped in a smaller form.

## Decision

gas-sim exports projects to Apps Script in three steps, each in its own pull request.

1. **Library config names the published library.** A `libraries` entry can be an object `{ path, scriptId, version, developmentMode }`. `version` is a version number or `'stable'` and is required with `scriptId`. The path-string form still works, and `gas-sim run` reads only `path`. Script IDs of libraries live in `gas.config.js`, because everyone who builds the project needs the same IDs.
2. **`gas-sim build`** writes a folder ready for Apps Script: one `.gs` file per file of `config.files`, keeping subfolders as `/` in the name, plus an `appsscript.json` built from the config. The playground is never exported (ADR-002). A library without `scriptId` stops the build with an error, because the exported code would fail on its identifier.
3. **`gas-sim build --minify`** shrinks the output. The goals, in order, are size, speed, then hiding the code. Top-level names are kept, since they are a library's public API. By default the JSDoc and parameter names of public functions (names not ending in `_`) are kept too, so library autocomplete stays correct. `--minify=strip` removes them for the smallest output.

Pushing to Apps Script is out of scope for now. The output is sent by copy and paste or with clasp. A later `gas-sim push` will use the Apps Script API with the user's own OAuth client, and will ask for `script.projects` only when it runs.

## Alternatives Considered

* Rely on clasp for everything → rejected as the long-term answer because clasp does not know gas-sim's library config and will require users to bring their own OAuth client in 2027 anyway. clasp remains a valid way to send the build output.
* Build and push in the first release → rejected because the push needs a new scope, a manual API opt-in and a decision on where the target script ID lives. Building first delivers most of the value with none of that.
* Keep library script IDs in a local file outside git (like `.clasp.json`) → rejected because a library's ID and version are dependencies, the same for everyone, like entries in `package.json`. Only the push target varies per person and environment, and that choice is deferred to the push.
* Minify with everything stripped by default → rejected because consumers of a library would lose its autocomplete documentation, and minified parameter names would no longer match the JSDoc.
* Bundle all files into one `.gs` → not chosen by default because it changes how errors name files. It can be revisited as a minify option.

## Implementation

* Step 1 is done: `LibraryConfig`, `ResolvedLibrary` and `resolveLibraries()` in `@gas-sim/core`, validated in `ConfigLoader.ts`.
* `gas-sim build` is a new command in the `gas-sim` package. It reuses `loadUserFiles()` to list the files and `resolveLibraries()` to write `dependencies.libraries`.
* The minifier is esbuild, added as a dependency of the CLI only. `@gas-sim/core` gains no new dependency.
* No migration: projects that do not run `gas-sim build` behave as before.

## Consequences

### Positive

* A working local project becomes an Apps Script project with one command, manifest included.
* Libraries can ship smaller without losing autocomplete documentation.
* The runtime and the export share one config, so library mappings are written once.

### Negative

* `gas.config.js` grows fields that only the export uses.
* Minified libraries are hard to debug in Apps Script, since there are no source maps.
* Keeping JSDoc and parameter names of public functions needs a step beyond plain esbuild minification.
* gas-sim runs files in alphabetical order, while Apps Script follows the project's file list. Top-level code that depends on another file's top-level code can behave differently after export.

## Invariants Impact

* Introduced: `gas-sim run` never reads `scriptId`, `version` or `developmentMode`.
* Introduced: the export contains only `config.files` and the manifest, never the playground.
* Introduced: minification never renames top-level names.
* Unchanged: user-facing GAS APIs stay synchronous, and `@gas-sim/core` keeps its dependency list.

## Notes

The decision is also recorded for agents in `.agents/context/decision-log.md`. Library manifest fields follow https://developers.google.com/apps-script/manifest/dependencies: when `developmentMode` is `true`, Apps Script ignores `version`.

## Future Work

* `gas-sim push` through the Apps Script API, and where its target script ID lives (a default in `gas.config.js`, overridden by a local file or `--script-id`).
* Creating a library version on push.
* A way to set the file order of the export when top-level code depends on it.
