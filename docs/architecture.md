# gas-sim Architecture

## Overview

gas-sim is a local runtime that faithfully replicates the Google Apps Script (GAS) execution environment. It executes user-authored GAS code locally, connected to real Google APIs, while preserving the synchronous execution semantics that define the GAS platform.

This document describes the runtime's execution model, synchronization strategy, sandboxing approach, and package architecture.

## Core Principles

1. **GAS Fidelity** — User code must be identical to what runs in the GAS editor. No syntax adaptations, no `async/await`, no Node.js idioms.
2. **Synchronous API Surface** — All service methods exposed to user code return values synchronously, matching GAS behavior.
3. **Real Google APIs** — Operations affect real Google Sheets (not mocked). The runtime authenticates via OAuth2 and issues requests against production Google APIs.
4. **Secure Sandbox** — User code runs in an isolated `node:vm` context without access to Node.js internals.

## Service Model

- Core services are always available in every execution:
  - `Logger` (built-in, log capture)
  - `UrlFetchApp` (synchronous HTTP client)
  - `Session` (script time zone and locale)
- Optional services are config-driven:
  - `SpreadsheetApp` (requires `services: ['SpreadsheetApp']` in gas.config.js)
- `Runtime.buildServices()` injects core services unconditionally and only loads optional services surfaced in `config.services`.

## Script time zone

- `Runtime.execute()` resolves the project's `timeZone` with `resolveScriptTimeZone()` (fallback `Etc/GMT`, the same one `gas-sim build` uses) and sets `process.env.TZ` to it for the length of the execution. `Date` and Intl inside the sandbox follow the process TZ, so local time matches GAS, where it follows the script's time zone.
- The previous TZ is restored when the execution ends, even when it throws. The execution log keeps the machine's time.
- `applyProcessTimeZone()` checks Node's offset against Intl and throws when Node could not load the zone, since Node falls back to UTC without a warning.
- TZ belongs to the whole process, so two executions running at the same time in one process must not use different zones. The CLI runs one execution per process.

## UrlFetchApp

- Provides synchronous HTTP access via `SyncExecutor`.
- Each call executes a real HTTP request; there is no simulated response.
- No caching is used (`ValueCache` is NOT used for UrlFetchApp responses).
- No batching or queue-based semantics; each `fetch()` is immediate and independent.
- Behavior is consistent with GAS synchronous model: user code does not use `async`/`await` and receives an `HTTPResponse` synchronously.

## Execution Model

When a user invokes `npx gas-sim run <function>`, the following sequence executes:

```
npx gas-sim run main
        │
        ▼
┌─────────────────────────┐
│ 1. Load gas.config.js   │
│ 2. Load files/*.js      │
│    (then playground/)   │
│ 3. Load local libraries │
│    (isolated VM each)   │
│ 4. Build VM context     │
│    (services + libs)    │
│ 5. Execute function     │
│    in vm.createContext  │
│ 6. Flush OperationQueue │
│    (unused by services) │
│ 7. Return result        │
└─────────────────────────┘
```

Steps 1–3 constitute the **setup phase**: configuration is loaded, local libraries are each loaded into isolated VM contexts with shared services, user script files are read from disk (each one later runs as its own script named after the file, so stack traces point at `Code.js:2`), followed by the files of the optional `playground` directory (named by their project path, such as `playground/try.js`), and a VM execution context is constructed with injected service stubs, library namespaces, and whitelisted globals.

Step 5 is the **execution phase**: the target function runs inside the VM. During execution, read operations resolve synchronously via the SyncBridge, and write operations are executed immediately via SyncExecutor with updates written to ValueCache. Library calls (e.g., `MyLib.fn()`) invoke functions in the library's pre-built namespace.

Steps 6–7 are the **flush phase**: the runtime flushes `OperationQueue`. No service enqueues to it today, because SpreadsheetApp writes were already sent to Google Sheets during step 5, so this phase normally sends nothing. After flush, the runtime returns the function result, execution time, and captured logs.

## ExecutionContext

### Separation from GasConfig

`GasConfig` describes the static structure of a project: which files to load, which services to enable, which libraries to include. It is loaded from `gas.config.js` and is an author-time artifact.

`ExecutionContext` describes the bindings for a single execution: which spreadsheet is "active", and in the future, what triggered the execution, who the effective user is, etc. It is a runtime-time artifact constructed by `Runtime.execute()` from config values (and, in the future, CLI overrides or trigger system inputs).

This separation is intentional:

- **Config is declarative.** It says "this project is bound to spreadsheet X."
- **Context is operational.** It says "this execution's active spreadsheet is X."

Today the mapping is 1:1 (context reads from config). In the future, the same config may produce different contexts depending on how execution is triggered:

```
gas.config.js                  CLI override (future)
  activeSpreadsheetId   ←or→   --active-spreadsheet-id
        │                              │
        └──────────┬───────────────────┘
                   ▼
           ExecutionContext
        { activeSpreadsheetId }
                   │
                   ▼
        Service factories receive
        ExecutionContext (not config)
```

### Interface

```typescript
interface ExecutionContext {
  activeSpreadsheetId?: string;
}
```

The interface is intentionally minimal. Future execution-scoped bindings (trigger type, trigger source, effective user, HTTP request for web apps) will be added here as optional fields, without modifying `GasConfig` or `Runtime`'s public API.

### Lifecycle

1. `Runtime.execute()` loads `GasConfig` from disk.
2. Constructs a fresh `ExecutionContext` from config values.
3. Passes `ExecutionContext` to `buildServices()`.
4. Service factories (e.g., `createSpreadsheetAppFactory`) close over the context.
5. User code accesses execution bindings through service methods (e.g., `getActiveSpreadsheet()`).
6. The `ExecutionContext` is scoped to the `execute()` call — no global state, no leakage between executions.

### Active Spreadsheet

In GAS, `SpreadsheetApp.getActiveSpreadsheet()` returns the spreadsheet that the script is bound to (container-bound scripts) or the spreadsheet that triggered the execution (spreadsheet triggers). Standalone scripts that are not bound to a spreadsheet throw an error.

gas-sim replicates this via `activeSpreadsheetId` in `gas.config.js`:

```javascript
module.exports = {
  files: "./files",
  services: ["SpreadsheetApp"],
  activeSpreadsheetId: "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms",
};
```

When `activeSpreadsheetId` is set, `SpreadsheetApp.getActiveSpreadsheet()` returns a `Spreadsheet` object bound to that ID. When omitted, calling `getActiveSpreadsheet()` throws an error — matching GAS behavior for standalone scripts.

## Execution Consistency Model

The runtime enforces a deterministic execution model designed to match GAS's observable behavior:

## Write Model (Authoritative)

- **Immediate execution** — each `setValue()`/`setValues()` call is sent to the Google Sheets API through `SyncExecutor` when it is made: one API call per write. The written value is also stored in the local `ValueCache`.
- **No write queue in use** — no SpreadsheetApp method enqueues to `OperationQueue`. The queue and its end-of-execution flush still exist, so `ExecutionResult.operationsFlushed` is `0` for SpreadsheetApp writes. Whether writes should move to a queue with batched delivery, as GAS does, is an open decision.
- **No transactional guarantees** — each API write is independent. Partial updates are possible, and there is no rollback model.
- **Read-after-write consistency** — local cache ensures following reads in the same execution observe the recent write value.

## Source of Truth (Execution)

- **During execution**: `ValueCache` is the source of truth for read-after-write behavior.
- **After execution**: Google Sheets is the source of truth; every write was already sent during execution.

### Write Semantics

Write operations (`setValue`, `setValues`) are sent to the Google Sheets API immediately via SyncExecutor and stored in `ValueCache` for read-after-write consistency.

- **Write-through caching** — `setValue()` stores the value in `ValueCache` immediately, so a subsequent `getValue()` on the same range within the same execution returns the written value without hitting the API.
- **No sequential batch guarantees** — writes are sent as independent operations; a partial failure may leave some writes committed and others not.
- **Synchronous API surface** — from the user's perspective, `setValue()` and `getValue()` return synchronously.

### Read Semantics

Read operations (`getValue`, `getValues`) must return real data synchronously. The runtime uses an intra-execution `ValueCache` to avoid redundant API calls:

1. **Cache check** — `getValue()` first checks the `ValueCache`. If a value exists (from a prior read or a write-through via `setValue()`), it is returned immediately.
2. **Cache miss** — on a miss, the `SyncBridge` spawns a child process via `execFileSync`, which performs the async Google API call and returns the result via stdout. The parent process blocks until the result is available. The fetched value is then stored in the `ValueCache`.
3. **Subsequent reads** — any further `getValue()` call on the same range within the same execution returns the cached value without an API call.

This means:

- **First read per range hits the API** — the initial `getValue()` on a range that has not been written to fetches live data from Google Sheets.
- **Subsequent reads are cached** — repeated reads on the same range return the cached value. The cache is not invalidated during execution.
- **Reads after writes return the written value** — because `setValue()` populates the `ValueCache` (write-through), a `getValue()` issued after a `setValue()` on the same range returns the locally cached written value without another API call. The write itself has already been sent.
- **Cache lifetime** — the `ValueCache` is cleared at the end of each execution cycle, after flush completes.

### Execution Boundaries

Service APIs are synchronous from the user's perspective. During the execution phase (step 4), `runInVm()` runs user code synchronously via `vm.Script.runInContext()`. All service method calls (`getValue`, `setValue`, etc.) return synchronously.

The runtime internally performs asynchronous operations during the flush phase (step 5), where `OperationQueue.flush()` uses `async/await` and `Promise.all()`. `Promise` is exposed in the sandbox as a whitelisted global. If user code schedules microtasks (e.g., via `Promise.resolve().then(...)`), those microtasks may execute during the flush phase when the event loop is active. The runtime does not prevent or intercept `Promise` usage within user code.

## SyncBridge Design

### Problem

Google APIs in Node.js are inherently asynchronous. GAS executes everything synchronously. The runtime must bridge this gap without exposing async semantics to user code.

### Solution

The `SyncBridge` uses a synchronous blocking mechanism to execute async API calls from the main thread:

```
Range.getValue()
  → SyncBridge.execute(operation)
    → block main thread until result available
    → parse result
  → return value to user code
```

The interface is abstracted behind `SyncExecutor`:

```typescript
interface SyncExecutor {
  execute<T>(operation: SyncOperation): T;
}
```

### Implementations

#### WorkerSyncBridge (default — `worker_threads` + `Atomics`)

The primary implementation uses a **persistent worker thread** that loads `googleapis` and authenticates once on first call, then reuses both for all subsequent operations within the execution:

```
Main Thread                          Worker Thread
─────────────                        ─────────────
1. postMessage({ op, sab })    →     (receives via parentPort)
2. Atomics.wait(sab, 0, 0)          3. await ensureInitialized()
   [blocked]                            (loads googleapis + auth
                                          ONCE, reuses after)
                                     4. await executeOperation(op)
                                     5. responsePort.postMessage(result)
                                     6. Atomics.store(sab, 0, 1)
                                        Atomics.notify(sab, 0)
7. [wakes up]                  ←
8. receiveMessageOnPort(port1)
9. return result
```

Key properties:
- **Single bootstrap** — `googleapis` (~400ms) and OAuth2 auth are loaded once per execution, not per call.
- **SharedArrayBuffer + Atomics** — main thread blocks with `Atomics.wait()`, worker wakes it with `Atomics.notify()`.
- **MessageChannel** — responses flow through a transferred `MessagePort` so the main thread can read them synchronously via `receiveMessageOnPort()`.
- **Automatic termination** — the worker is terminated at the end of `Runtime.execute()`.

#### ExecSyncBridge (fallback — `execFileSync`)

The fallback implementation spawns a child process per call:

```
Range.getValue()
  → ExecSyncBridge.execute(operation)
    → execFileSync(sync-bridge-worker.js, operation)
      → load googleapis + auth
      → async Google API call
      → return result via stdout
    → parse JSON result
  → return value to user code
```

Used when the compiled `worker-thread.js` is not found (e.g., running from source without building). This is a correctness-first design with higher per-call overhead.

### Selection Logic

`Runtime.createDefaultExecutor()` tries `WorkerSyncBridge` first. If the worker file is not found (throws in constructor), it falls back to `ExecSyncBridge`. When a custom `SyncExecutor` is passed to the `Runtime` constructor (e.g., for testing), neither default is used.

## Caching Architecture

The runtime maintains three cache layers, all scoped to a single execution cycle (cleared after flush):

### ValueCache (cell values)

Key format: `spreadsheetId:a1Notation` (single values) or `__values__:spreadsheetId:a1Notation` (2D arrays).

- **Write-through** — `setValue()` stores the value in cache immediately, so subsequent `getValue()` returns it without an API call.
- **Read cache** — first `getValue()` on a range fetches from API and caches; subsequent calls return the cached value.
- **Invalidation** — `Sheet.clear()`, `Sheet.appendRow()`, `Sheet.deleteRows()` call `clearByPrefix()` to invalidate all ranges for the affected sheet.
- **Lifetime** — cleared at end of `Runtime.execute()`.

### Metadata Cache (spreadsheet structure)

Key format: `spreadsheetId`.

- Stores `spreadsheets.get` responses (properties, sheet list).
- **Shared across instances** — multiple `Spreadsheet` objects created via `openById(sameId)` share the cache, eliminating redundant metadata fetches.
- **Invalidation** — `insertSheet()` and `deleteSheet()` call `invalidateMetadata(spreadsheetId)`.
- **Lifetime** — cleared at end of `Runtime.execute()`.

### Sheet Data Cache (full-sheet values)

Key format: `spreadsheetId:'SheetName'`.

- Stores full-sheet data from `spreadsheets.values.get(sheetName)`.
- **Unified fetch** — `getLastRow()` and `getLastColumn()` share a single API call via this cache.
- **ValueCache pre-population** — after fetching full-sheet data, the cache pre-populates the `ValueCache` with the computed A1:{lastCol}{lastRow} range, so a subsequent `getRange(1,1,lr,lc).getValues()` gets a cache hit.
- **Invalidation** — `Sheet.clear()`, `Sheet.appendRow()`, `Sheet.deleteRows()`, `Range.setValue()`, `Range.setValues()` invalidate this cache for the affected sheet.
- **Lifetime** — cleared at end of `Runtime.execute()`.

### Cache Invalidation Summary

| Mutation Method | ValueCache | Metadata Cache | Sheet Data Cache |
|----------------|------------|----------------|------------------|
| `Range.setValue()` | Updates entry | — | Invalidates sheet |
| `Range.setValues()` | Updates entry | — | Invalidates sheet |
| `Sheet.clear()` | Clears sheet prefix | — | Invalidates sheet |
| `Sheet.appendRow()` | Clears sheet prefix | — | Invalidates sheet |
| `Sheet.deleteRow/Rows()` | Clears sheet prefix | — | Invalidates sheet |
| `Spreadsheet.insertSheet()` | — | Invalidates SS | — |
| `Spreadsheet.deleteSheet()` | Clears sheet prefix | Invalidates SS | — |

## Operation Queue

> **Not used by SpreadsheetApp today.** SpreadsheetApp writes go to the API immediately (see [Write Model](#write-model-authoritative)). `OperationQueue` remains in the runtime, exported and tested, and `Runtime.execute()` still flushes it, but no service enqueues to it. This section describes how it behaves for an operation that is enqueued.

```
runtime.operationQueue.enqueue(op)
```

After user function execution completes, the runtime calls `OperationQueue.flush()`. The flush process:

1. Deduplicates operations (last-write-wins per range).
2. Groups operations by `spreadsheetId`.
3. Executes groups in parallel (`Promise.all`); within each group, operations execute sequentially as independent API calls.
4. Clears the queue and reports the number of operations flushed.

Properties:

- **First-insertion ordering with last-write-wins** — when multiple writes target the same range, only the last value is retained (last-write-wins deduplication). The flush position of that range is determined by when it was *first* written, not when it was last written. Within a spreadsheet group, operations execute in this first-insertion order.
- **Deduplication** — redundant writes to the same range within a single execution are collapsed. The dedup key is `spreadsheetId:a1Notation`. Operations without range metadata are never deduplicated.
- **Parallel execution across spreadsheets** — `flush()` groups operations by `spreadsheetId` and executes groups in parallel via `Promise.all()`. Global strict FIFO ordering across different spreadsheets is not guaranteed.
- **Batching by grouping** — multiple writes to the same spreadsheet are grouped and submitted in sequence within one executor call. Each write is currently an independent API call (future optimization: `batchUpdate`).

## VM Sandbox

User code executes in a `node:vm` context. The sandbox explicitly does NOT expose:

- `require` / `import`
- `process`
- `fs`, `path`, `child_process`
- `__dirname`, `__filename`
- `global`, `globalThis`

Only whitelisted globals are available:

- Standard built-ins: `JSON`, `Math`, `Date`, `Array`, `Object`, `String`, `Number`, `RegExp`, `Error`, `Map`, `Set`, `Promise`, `console`
- Injected GAS services: `SpreadsheetApp`, `Logger`, and any other configured services

This isolation ensures user code cannot escape the sandbox or interact with the host system.

## Local Libraries

### GAS Library Model

In the real GAS environment, libraries are standalone script projects that are attached to a main project via a unique script ID and given an identifier (e.g., `MyLib`). Library code:

- Runs in its own scope — it cannot see the main project's globals.
- Has access to all GAS services (`SpreadsheetApp`, `Logger`, etc.).
- Exposes its top-level functions and variables to the main project through the identifier namespace (e.g., `MyLib.helperFunction()`).
- Keeps private the functions whose name ends in `_`: they are not part of the namespace, but the library's own code can call them.

### gas-sim Implementation

gas-sim replicates this model using isolated `node:vm` contexts:

```
gas.config.js
  libraries: { MyLib: "../path/to/lib" }
        │
        ▼
┌──────────────────────────────┐
│ 1. loadLibraryCode()         │  Read .js files from library dir
│ 2. buildLibraryNamespace()   │  Execute in isolated vm.Context
│ 3. Extract user-defined      │  getOwnPropertyNames() diff
│    members into namespace    │
│ 4. Inject namespace into     │  { MyLib: { fn1, fn2, ... } }
│    main script context       │
└──────────────────────────────┘
```

#### Context Isolation Strategy

Each library gets its own `vm.createContext()` with:

| Injected | Not Injected |
|----------|-------------|
| GAS services (`SpreadsheetApp`, etc.) | Main script globals |
| `Logger`, `console` (shared Runtime instance) | `require`, `process`, `fs` |
| Standard JS globals (`JSON`, `Math`, etc.) | Other libraries' internals |

The library context is created, the library's source code is executed inside it, and then user-defined members (functions + variables) are extracted by comparing `Object.getOwnPropertyNames()` before and after script execution. These members, except functions whose name ends in `_`, are collected into a plain object that becomes the namespace.

The namespace is then spread into the main script's sandbox alongside services:

```typescript
const sandbox = {
  ...services,           // SpreadsheetApp, etc.
  ...(libraries ?? {}),  // { MyLib: { fn1, fn2 }, OtherLib: { ... } }
  Logger: ...,
  console: ...,
  // ... standard globals
};
```

#### Library Resolution

A `libraries` entry is either a path string or an object `{ path, scriptId?, version?, developmentMode? }`. `resolveLibraries()` turns every entry into the object form, and the runtime only reads `path`; the other fields name the published GAS library for when the project is exported to Apps Script.

When the entry's `path` points to a directory:

1. If the directory has a `gas.config.js`, its `files` property determines where to look for `.js` files.
2. If no `gas.config.js` exists, gas-sim looks for a `files/` subdirectory.
3. If neither exists, gas-sim treats the directory root as the source directory.

All `.js` files are loaded and concatenated (sorted alphabetically) into one library script.

#### Shared Logger

Libraries receive the same `Logger` and `console` objects as the main script, backed by the same `Runtime` instance. This means:

- `Logger.log()` calls from library code appear interleaved in the main execution's log stream, in call order.
- `Logger.getLog()` returns logs from both the main script and all libraries.
- `Logger.clear()` clears logs from everywhere.

This matches GAS behavior where library logging integrates seamlessly with the main script's logs.

## Performance Characteristics

The runtime's performance is shaped by three optimization layers introduced in v0.4.0:

### Caching Impact

| Cache Layer | What it eliminates | Typical savings |
|-------------|-------------------|----------------|
| **Metadata Cache** | Redundant `spreadsheets.get` calls | ~25 calls for projects that create multiple `Spreadsheet` instances |
| **Sheet Data Cache** | Duplicate `spreadsheets.values.get` for `getLastRow()`/`getLastColumn()` + pre-populates ValueCache for subsequent `getValues()` | ~24 calls for read-heavy patterns like `readTable()` |
| **ValueCache** | Repeated reads on the same range | Varies with usage pattern |

### SyncBridge Performance

| Implementation | Per-call cost | Bootstrap cost | Best for |
|---------------|--------------|---------------|----------|
| **WorkerSyncBridge** | ~0.3–0.5s (API round-trip only) | ~400ms first call (googleapis + auth) | Production use (default) |
| **ExecSyncBridge** | ~1.0–1.5s (spawn + bootstrap + API) | Per call | Fallback / development |

The `WorkerSyncBridge` amortizes the googleapis loading and OAuth2 initialization across all calls in an execution, reducing per-call overhead to primarily the Google API round-trip time.

### Aggregate Impact (measured with gs_db test suite)

| Configuration | SyncBridge calls | Estimated time |
|--------------|-----------------|----------------|
| No caching + ExecSyncBridge (v0.3.0) | ~84 | ~97s |
| + Metadata Cache (OPT-1) | ~59 | ~68s |
| + Sheet Data Cache (OPT-2) | ~31 | ~36s |
| + WorkerSyncBridge (OPT-3) | ~31 | ~13s |

### Write Cost

Writes are not batched: N `setValue()`/`setValues()` calls make N sequential API calls during execution. GAS instead buffers writes and sends them in batches. Moving to queued, batched writes (for example with `spreadsheets.values.batchUpdate`) is an open decision. The e2e script (`packages/core/e2e/e2e-spreadsheet.ts`) prints the read and write API calls of each test.

### Tradeoffs

| Concern | Current Approach | Tradeoff |
|---------|-----------------|----------|
| Read correctness | Persistent worker thread with Atomics blocking | Low latency, guaranteed synchronous |
| Write correctness | Immediate, non-transactional API call per write | Simple read-after-write; one API round trip per write |
| Cache correctness | Invalidation on every mutation | Ensures consistency, may cause re-fetches |
| Sandbox isolation | `node:vm` | Full isolation, no escapes |
| API fidelity | Real Google APIs | Network-dependent, no offline mode |

## Package Architecture

This repository is an **npm workspaces** monorepo. Each package is published independently to npm.

| Package | npm Name | Purpose | Exposes CLI? |
|---------|----------|---------|--------------|
| `packages/core` | `@gas-sim/core` | Runtime engine, services, auth | No |
| `packages/gas-sim` | `gas-sim` | CLI (`gas-sim run`, `gas-sim auth`) | Yes (`gas-sim`) |
| `packages/create-gas-script` | `create-gas-script` | Project scaffolding | Yes (`create-gas-script`) |

### Dependency Graph

```
create-gas-script  (standalone — no dependency on @gas-sim/core)
gas-sim  →  @gas-sim/core
```

- The root `package.json` is `private: true` and is never published to npm.
- `gas-sim` depends on `@gas-sim/core` (the runtime).
- `create-gas-script` is fully standalone — it only generates static files (`package.json`, `gas.config.js`, `files/Code.js`) and has no runtime dependency on `@gas-sim/core`.
- The scaffolded `package.json` includes `"gas-sim": "latest"` as a dependency, which the user installs via `npm install`.

## Extensibility

### Adding New Services

To add a new GAS service (e.g., `GmailApp`):

1. Create `packages/core/src/services/GmailApp/`.
2. Implement the service classes with synchronous method signatures matching the GAS API.
3. Create a factory function that constructs the service with injected `SyncExecutor` and `OperationQueue` references.
4. Register the service in `Runtime.buildServices()`.
5. Add a read handler in `sync-bridge-worker.ts` (for operations that require synchronous API calls).
6. Send writes through `SyncExecutor` as well, as SpreadsheetApp does. `executor.ts` handles only operations enqueued to `OperationQueue`, which no service uses today.

Services perform both reads and writes through `SyncExecutor`, so new services need no changes to the runtime core.
