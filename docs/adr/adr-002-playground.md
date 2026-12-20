# ADR-002: Opt-in Playground for Local-only Scripts

## Status

Accepted

## Context

Every `.js` file under `config.files` is loaded into one global scope, as the files of a GAS project are. That folder is the project's Apps Script code, and it is what a future `gas-sim build` will export.

People also use gas-sim to develop libraries. To try a library while writing it, they need scripts that call its functions with `gas-sim run`. Today the only place for those scripts is `files/`, so they become part of the library.

Constraints:

* Projects already exist. Some keep their own unit tests (Jest, `node:test`) in a `test/` folder next to `files/`.
* The VM sandbox has no `require`, `process` or other Node.js globals, so Node test files cannot run inside it.
* Libraries loaded through `libraries` read only their `files` directory.

## Problem

There is no way to keep local-only scripts out of the project's code while still running them against it with `gas-sim run`.

## Decision

Add an optional `playground` key to `gas.config.js`, holding a directory path.

* It has no default. When it is unset, no extra folder is loaded.
* When it is set, the playground's `.js` files are loaded after the files of `config.files`, in alphabetical order, into the same global scope. They can call every project function, private ones (ending in `_`) included.
* Playground files are named by their path from the project root (`playground/try.js`), so stack traces tell them apart from project files.
* The playground and `config.files` must not contain each other. An empty playground is allowed.
* A project loaded as a library never reads its own playground.
* The playground is not part of the project's Apps Script code, and export to Apps Script leaves it out.

## Alternatives Considered

* A default folder such as `test/`, loaded when present → rejected because existing projects would start loading their Node unit tests into the GAS sandbox after an update, and fail on `require`. The name also suggests TDD tests, which these scripts are not.
* A separate consumer project that declares the library in `libraries` → rejected as the main answer because it needs a second folder and config for a quick try-out. It already works and remains the way to test the public API only.
* An exclusion pattern inside `files/` (e.g. `*.test.js`) → rejected because the scripts would still live inside the project's code folder, which is what the feature is meant to avoid.
* Other names (`devFiles`, `dev/`, `local/`, `scratch/`) → `playground` was chosen because it says what the folder is for and does not clash with test tooling.
* Loading the project into the playground as a namespace, as a library consumer sees it → deferred. Sharing the global scope covers the main need, exercising the project while developing it, and is simpler.

## Implementation

* `GasConfig.playground?: string` in `packages/core/src/types.ts`, validated in `ConfigLoader.ts` as a non-empty string.
* `loadPlaygroundFiles()` in `ContextBuilder.ts`, exported from the runtime.
* `Runtime.execute()` runs `[...loadUserFiles(), ...loadPlaygroundFiles()]`.
* No migration: projects without the key behave as before.

## Consequences

### Positive

* Library code and local-only scripts live in separate folders.
* Existing projects, including those with a `test/` folder, are unaffected.
* Playground scripts see private functions, which makes trying internals easy.

### Negative

* Playground scripts see more than a real library consumer would, so they can miss mistakes in the public API, such as calling a private function.
* A playground function can shadow a project function of the same name, because it loads later in the same scope.

## Invariants Impact

* Introduced: nothing is loaded from the playground unless `config.playground` is set.
* Introduced: the playground and `config.files` never contain each other.
* Unchanged: the playground runs in the same sandbox as the project files, with the same whitelist.

## Notes

The decision is also recorded for agents in `.agents/context/decision-log.md`.

## Future Work

* `gas-sim build` exports `config.files` only.
* An optional namespace mode for the playground, so it can exercise only the public API of a library.
