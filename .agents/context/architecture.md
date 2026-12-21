# gas-sim Architecture

## Core Architectural Model

- CRITICAL: gas-sim is a synchronous simulation layer over asynchronous Google APIs.
- CRITICAL: user-facing operations (SpreadsheetApp, Logger, etc.) are exposed as synchronous calls; user code executes as if call returns immediately.
- CRITICAL: the runtime scope is per invocation; there is no cross-execution persistence unless explicit project storage is added. All in-memory state (ValueCache, OperationQueue, metadata cache) is cleared after each `Runtime.execute()`.
- See invariants.md for enforced guarantees (API behavior, sandbox constraints, cache lifetimes).

## High-Level Shape

- Confidence: HIGH. The system is organized around a synchronous facade on top of asynchronous Google APIs.
- Confidence: HIGH. The main execution path is `CLI -> Runtime -> ConfigLoader -> ContextBuilder -> VmRunner -> service methods -> SyncExecutor`.
- Confidence: HIGH. The runtime separates loading, sandbox construction, and Google API mediation.
- Confidence: HIGH. Core and optional services are distinguished:
  - Core services are always available: `Logger`, `UrlFetchApp`, `Session`, `Utilities`.
  - Optional services are config-driven: `SpreadsheetApp`.
- Confidence: HIGH. `Runtime.buildServices()` always injects core services and selectively adds optional ones from `gas.config.js`.

## Runtime Execution Flow

1. Confidence: HIGH. `Runtime.execute(projectDir, functionName)` loads `gas.config.js` through `loadConfig()`.
2. Confidence: HIGH. It derives a minimal `ExecutionContext` containing `activeSpreadsheetId`.
3. Confidence: HIGH. It builds enabled services through `Runtime.buildServices()`.
4. Confidence: HIGH. It loads local libraries, if configured, by reading their source and evaluating each library in its own VM context.
5. Confidence: HIGH. It builds the main sandbox via `buildContext()`.
6. Confidence: HIGH. It loads user project `.js` files from `config.files` via `loadUserFiles()`, sorted alphabetically, then, when `config.playground` is set, the playground's `.js` files via `loadPlaygroundFiles()`, named by their path from the project root. `runInVm()` compiles all of them first, then runs each as its own `vm.Script` named after the file.
7. Confidence: HIGH. It executes the chosen global function through `runInVm()`.
8. Confidence: HIGH. It always attempts to flush `OperationQueue` in a `finally` block.
9. Confidence: HIGH. It always clears `ValueCache`, runtime metadata cache, and runtime sheet data cache at the end of execution.
10. Confidence: HIGH. If the active sync executor is `WorkerSyncBridge`, the worker is explicitly terminated at the end of execution.

## Actual Write Model

- CRITICAL: The implemented SpreadsheetApp write model is immediate execution through the sync executor. OperationQueue is not the primary path for SpreadsheetApp mutations in current implementation.
- Confidence: HIGH. `Range.setValue()` and `Range.setValues()` call `runtime.syncExecutor.execute()` with `spreadsheets.values.update` immediately.
- Confidence: HIGH. `Sheet.clear()` calls `spreadsheets.values.clear` immediately.
- Confidence: HIGH. `Sheet.appendRow()` calls `spreadsheets.values.append` immediately.
- Confidence: HIGH. `Sheet.deleteRow()` and `deleteRows()` call `spreadsheets.batchUpdate` immediately.
- Confidence: HIGH. `Spreadsheet.insertSheet()` and `deleteSheet()` call `spreadsheets.batchUpdate` immediately.
- Confidence: HIGH. The operation queue remains available, but it is not the primary path for the implemented SpreadsheetApp mutations.
- See `invariants.md` for write/flush consistency expectations and non-transactional guarantees.

## UrlFetchApp

- CRITICAL: UrlFetchApp provides synchronous HTTP access from user code through the same SyncExecutor model used by SpreadsheetApp.
- CRITICAL: Each UrlFetchApp.fetch() call executes a real HTTP request (no cache lookup) synchronously via worker or exec bridge.
- HIGH: UrlFetchApp does NOT use ValueCache; responses are not cached and every invocation may hit the network.
- HIGH: UrlFetchApp is NOT batched and does not use OperationQueue semantics.
- Confidence: HIGH. UrlFetchApp behavior mirrors GAS synchronous HTTP semantics for the implemented subset (fetch(), HTTPResponse object), with explicit non-throwing HTTP error codes.

## Non-Goals

- Confidence: HIGH. This implementation does not claim full GAS parity; it is a fidelity layer with gaps in API coverage.
- Confidence: HIGH. No transactional guarantees are provided; partially applied operations are possible in failure cases.
- Confidence: HIGH. No implicit persistence between runtime executes (state is scoped to each `Runtime.execute()` invocation).
- See invariants.md for the exact set of non-goals and design constraints.

## Read Model

- Confidence: HIGH. Reads are synchronous from user code perspective.
- Confidence: HIGH. `Range.getValue()` and `Range.getValues()` consult `ValueCache` first.
- Confidence: HIGH. On cache miss they call `runtime.syncExecutor.execute()` using `spreadsheets.values.get`.
- Confidence: HIGH. `Spreadsheet` metadata reads use `spreadsheets.get` and are cached in a runtime-level metadata map.
- Confidence: HIGH. `Sheet.getLastRow()` and `getLastColumn()` share a full-sheet fetch cache keyed by spreadsheet and sheet name.

## Cache Layers

## ValueCache

- Confidence: HIGH. `ValueCache` is execution-scoped and cleared after each runtime execution.
- Confidence: HIGH. Keys are `spreadsheetId:a1Notation` for scalar values and `__values__:spreadsheetId:a1Notation` for 2D values.
- Confidence: HIGH. `setValues()` also caches the top-left scalar cell under the scalar key.
- Confidence: HIGH. `clearByPrefix()` invalidates both scalar and 2D entries for matching prefixes.

## Metadata Cache

- Confidence: HIGH. `Runtime` holds a metadata cache keyed by spreadsheet ID.
- Confidence: HIGH. Multiple `Spreadsheet` instances for the same ID share cached metadata during one execution.
- Confidence: HIGH. `insertSheet()` and `deleteSheet()` invalidate the metadata cache entry.

## Sheet Data Cache

- Confidence: HIGH. `Runtime` also holds a cache for full-sheet data keyed as `spreadsheetId:'SheetName'`.
- Confidence: HIGH. `Sheet.getLastRow()` and `getLastColumn()` use this cache.
- Confidence: HIGH. The full-sheet fetch pre-populates `ValueCache` for the corresponding rectangular `A1` range.
- Confidence: HIGH. Sheet mutations invalidate this sheet data cache.

## Sync Bridge Architecture

## WorkerSyncBridge

- Confidence: HIGH. This is the preferred default when the compiled `worker-thread.js` exists.
- Confidence: HIGH. It uses a persistent worker thread, a `MessageChannel`, and `SharedArrayBuffer` plus `Atomics.wait/notify` to block synchronously.
- Confidence: HIGH. The worker lazily initializes `googleapis`, auth, and the Sheets client once and then reuses them for subsequent calls.

## ExecSyncBridge

- Confidence: HIGH. This is the fallback when the worker file cannot be resolved.
- Confidence: HIGH. It spawns a child Node process per synchronous call using `execFileSync`.
- Confidence: HIGH. It forwards the optional `projectDir` so project-local credential lookup still works.

## VM and Sandbox Model

- CRITICAL: No escape to Node.js internals is allowed under any circumstance. `require`, `process`, `__dirname`, `__filename`, Node core modules, and native module loading paths must not be accessible from user code.
- Confidence: HIGH. User code is executed with `node:vm`.
- Confidence: HIGH. The sandbox intentionally omits `require`, `process`, `__dirname`, `__filename`, and Node core modules.
- Confidence: HIGH. The sandbox includes JS built-ins, injected services, `Logger`, and a safe `console` implementation that writes into runtime logs.
- Confidence: HIGH. All user files in the main project share one global scope because every file runs as a script in the same VM context. Playground files join that same scope, after the project files.
- Confidence: HIGH. The playground and `config.files` must not contain each other. A project loaded as a library never reads its own playground, because `loadLibraryCode()` only reads `files`.
- See invariants.md for enforcement of sandbox guarantees and allowed global objects.

## Library Model

- Confidence: HIGH. Libraries are loaded from paths declared in `gas.config.js`.
- Confidence: HIGH. If a library has its own `gas.config.js`, that config's `files` path is used. Otherwise the loader prefers `files/`, then falls back to the directory root.
- Confidence: HIGH. Libraries run in isolated VM contexts and cannot access main-script globals.
- Confidence: HIGH. Libraries share services, `Logger`, and the safe `console` with the main runtime.
- Confidence: HIGH. Library exports are discovered by diffing VM context properties before and after evaluation.
- Confidence: HIGH. Functions whose name ends in `_` are private, as in GAS: `buildLibraryNamespace()` leaves them out of the namespace. Variables ending in `_` are still exposed.

## Error Handling Model

- Confidence: HIGH. User-code errors are captured in `Runtime.execute()` and re-thrown only after the `OperationQueue` flush attempt and cache cleanup complete.
- Confidence: HIGH. For actual implemented SpreadsheetApp writes, most state-changing calls have already been sent to Google before a later user exception occurs.
- Confidence: HIGH. There is no rollback mechanism.
- Confidence: HIGH. `OperationQueue.flush()` uses `Promise.all()` across spreadsheet groups and propagates executor failures.

## Documentation vs Implementation Gaps

- Confidence: HIGH. `docs/architecture.md` was aligned with the immediate write model in December 2026: it states that no service enqueues to `OperationQueue` and that batched writes are an open decision.
- Confidence: HIGH. The docs describe `globalThis` as unavailable, but the tests only assert `global` is unavailable. The code does not explicitly disable `globalThis`.

## Unknowns

- Confidence: LOW. UNKNOWN whether future services are expected to use `OperationQueue` while SpreadsheetApp remains immediate, or whether the codebase is in transition.
- Confidence: MEDIUM. UNKNOWN whether `Promise` microtasks scheduled by user code can observe partially completed cleanup or flush behavior in edge cases.
