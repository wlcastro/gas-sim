# gas-sim Decision Log

## Confirmed Implemented Decisions

## Use npm workspaces for the monorepo

- Confidence: HIGH. The repository uses npm workspaces, not Turborepo or pnpm workspaces.
- Evidence: root `package.json`.

## Use `node:vm` instead of process-level project execution

- Confidence: HIGH. User code and library code run in VM contexts.
- Evidence: `ContextBuilder.ts`, `VmRunner.ts`.

## Keep the user API synchronous

- Confidence: HIGH. Service methods exposed to user code are synchronous and call either the sync bridge or synchronous cache access.
- Evidence: `Range`, `Sheet`, `Spreadsheet`, `SpreadsheetApp`, tests.

## Prefer worker-thread sync bridge when build artifacts are available

- Confidence: HIGH. `Runtime.createDefaultExecutor()` tries `WorkerSyncBridge` first and falls back to `ExecSyncBridge`.
- Evidence: `Runtime.ts`.

## Publish to npm only from CI, staged and approved with 2FA

- Confidence: HIGH. `publish.yml` stages releases through npm trusted publishing (OIDC, no stored token, provenance attached); a maintainer approves each version on npmjs.com with 2FA. Adopted for 0.8.0 to raise the Socket supply chain score (74 on 0.7.0) and remove local publishing.
- Evidence: `.github/workflows/publish.yml`, `.github/scripts/stage-publish.mjs`, `release-process.md`.

## Resolve OAuth client secrets local-first, but persist tokens globally

- Confidence: HIGH. This is explicitly implemented in `GoogleAuth.ts`.

## Keep libraries isolated from the main project scope

- Confidence: HIGH. Libraries are executed in separate VM contexts and exposed as namespaces.

## Use execution-scoped caches, not persistent caches across runs

- Confidence: HIGH. Runtime caches are always cleared at the end of `execute()`.

## Treat plain JS execution as a first-class mode

- Confidence: HIGH. `Runtime.buildServices()` returns early when `services.length === 0`.

## Documentation vs Implementation Gaps

## Queue-based write architecture is no longer the implemented core path

- Confidence: HIGH. Earlier design documents favor an operation queue architecture for SpreadsheetApp writes.
- Confidence: HIGH. Current code executes SpreadsheetApp mutations immediately via `SyncExecutor` and uses caches to preserve read-after-write behavior.
- Confidence: HIGH. The repository therefore contains an architectural transition or divergence that is not resolved in documentation.

## CLI version string is manually hardcoded

- Confidence: HIGH. `cli.ts` hardcodes version `0.2.0` instead of reading package metadata.
- Confidence: HIGH. This decision, if intentional, is undocumented. More likely it is stale code.

## Core vs Optional Service Model

- Confidence: HIGH. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are always available and not required in `gas.config.js.services`.
- Confidence: HIGH. Optional services (`SpreadsheetApp`) are loaded only when configured in `gas.config.js.services`.
- Evidence: `Runtime.buildServices()` behavior in `packages/core/src/runtime/Runtime.ts`.
- Decision: ADR-001 `Introduce Core vs Optional Service Model`.

## Retained but secondary `OperationQueue`

- Confidence: HIGH. `OperationQueue` remains exported, tested, and flushed by `Runtime.execute()`.
- Confidence: HIGH. However, the implemented SpreadsheetApp service layer does not use it for normal writes.

## Opt-in `playground` for local-only scripts

- Confidence: HIGH. Decided 2026-12-20. A library project needs scripts that try it out without living in `files/`, which is what gets exported to Apps Script.
- Confidence: HIGH. The key is `playground` and has no default. A default folder such as `test/` would start loading existing unit tests (Jest, `node:test`) into the GAS sandbox, where `require` does not exist.
- Confidence: HIGH. Playground files share the global scope of `files/`, so they see private `_` functions. A mode that consumes the project through a namespace, as a GAS library consumer would, was deferred.
- Decision: ADR-002 `Opt-in Playground for Local-only Scripts`.

## Export projects to Apps Script

- Confidence: HIGH. Decided 2026-12-20. gas-sim exports a project to Apps Script in steps: library config with `scriptId`/`version` (done), then `gas-sim build` (`.gs` files plus `appsscript.json`), then `build --minify`.
- Confidence: HIGH. Library script IDs live in `gas.config.js`; they are dependencies, the same for everyone. Where the push target ID lives is deferred to `gas-sim push`.
- Confidence: HIGH. `push` is deferred. Output goes to Apps Script by copy and paste or clasp. clasp's default OAuth client ends on 2027-03-01, which favors a later push of gas-sim's own with the user's OAuth client.
- Confidence: HIGH. `--minify` keeps top-level names, and by default the JSDoc and parameter names of public functions; `--minify=strip` removes them. esbuild is a CLI-only dependency.
- Decision: ADR-003 `Export Projects to Apps Script`.

## Use an existing files/appsscript.json as the manifest base

- Confidence: HIGH. Decided 2026-12-20, after feedback from a clasp project that keeps its manifest in `files/`. The build ignored it and dropped its keys and time zone.
- Confidence: HIGH. The manifest is the base; `gas.config.js` adds and confirms. A real conflict (time zone, or a library's `scriptId`/`version`/`developmentMode`) is an error in `build`, never a silent pick. `run` resolves the time zone in the same order as `build` and warns instead of failing.
- Confidence: HIGH. A library only in the manifest is kept and warned about: `run` has no source for it. Fetching library code through the Apps Script API is a separate feature.

## OAuth token storage

- Confidence: HIGH. Decided 2026-12-20, from issue #42. Tokens stay outside the project: `<gas-sim home>/credentials/<client_id>.json`, one file per OAuth client, mode `0600`.
- Confidence: HIGH. `GAS_SIM_HOME` sets the gas-sim home (default `~/.gas-sim`) for the global client secret and for tokens; containers point it at a mounted volume.
- Confidence: HIGH. Resolving tokens project-first, like `client_secret.json`, was rejected: it puts the refresh token in the project tree, where commits, Docker images and archives can carry it.
- Confidence: HIGH. The legacy `<gas-sim home>/credentials.json` is read as a fallback until the next save writes the per-client file.
- Decision: ADR-004 `OAuth Token Storage`.

## Inferred But Not Explicit Decisions

- Confidence: MEDIUM. The code appears to favor correctness and developer ergonomics over strict architectural purity, for example using dynamic `require()` to avoid Google dependency loading in plain JS mode.
- Confidence: MEDIUM. The system favors simple data structures and explicit invalidation over generalized cache frameworks.

## Unknowns

- Confidence: LOW. UNKNOWN whether the long-term product direction is queue-first writes, immediate writes, or service-by-service variation.
- Confidence: LOW. UNKNOWN whether package versions are intentionally decoupled or currently drifting because of incomplete release hygiene.
