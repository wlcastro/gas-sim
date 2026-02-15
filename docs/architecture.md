# gas-sim Architecture

## Overview

gas-sim is a local runtime that faithfully replicates the Google Apps Script (GAS) execution environment. It executes user-authored GAS code locally, connected to real Google APIs, while preserving the synchronous execution semantics that define the GAS platform.

This document describes the runtime's execution model, synchronization strategy, sandboxing approach, and package architecture.

## Core Principles

1. **GAS Fidelity** — User code must be identical to what runs in the GAS editor. No syntax adaptations, no `async/await`, no Node.js idioms.
2. **Synchronous API Surface** — All service methods exposed to user code return values synchronously, matching GAS behavior.
3. **Real Google APIs** — Operations affect real Google Sheets (not mocked). The runtime authenticates via OAuth2 and issues requests against production Google APIs.
4. **Secure Sandbox** — User code runs in an isolated `node:vm` context without access to Node.js internals.

## Execution Model

When a user invokes `npx gas-sim run <function>`, the following sequence executes:

```
npx gas-sim run main
        │
        ▼
┌─────────────────────────┐
│ 1. Load gas.config.js   │
│ 2. Load files/*.js      │
│ 3. Load local libraries │
│    (isolated VM each)   │
│ 4. Build VM context     │
│    (services + libs)    │
│ 5. Execute function     │
│    in vm.createContext   │
│ 6. Flush operation      │
│    queue (writes)       │
│ 7. Return result        │
└─────────────────────────┘
```

Steps 1–3 constitute the **setup phase**: configuration is loaded, local libraries are each loaded into isolated VM contexts with shared services, user script files are read from disk and concatenated, and a VM execution context is constructed with injected service stubs, library namespaces, and whitelisted globals.

Step 5 is the **execution phase**: the target function runs inside the VM. During execution, read operations resolve synchronously via the SyncBridge, and write operations are enqueued to the OperationQueue. Library calls (e.g., `MyLib.fn()`) invoke functions in the library's pre-built namespace.

Steps 6–7 are the **flush phase**: all queued write operations are batched and sent to the Google Sheets API. The runtime then returns the function result, execution time, and captured logs.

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

### Write Semantics

Write operations (`setValue`, `setValues`) do not execute against the Google API at call time. They are appended to an operation queue and also written to an intra-execution `ValueCache` (write-through). The queue is processed only after the user function returns. This design has several properties:

- **Write-through caching** — `setValue()` stores the value in the `ValueCache` immediately, so a subsequent `getValue()` on the same range within the same execution returns the written value without hitting the API.
- **Deterministic ordering** — within a spreadsheet group, writes execute in first-insertion order (see Ordering below).
- **Batched non-transactional flush** — all writes for a given execution are grouped by `spreadsheetId` and sent to the Google API after user code returns. Groups targeting different spreadsheets execute in parallel via `Promise.all()`. Within each group, operations execute sequentially as independent API calls. There is no rollback and no transaction boundary — if one write fails, previously committed writes within the same group are not reverted. Partial failure is possible.
- **GAS-equivalent batching** — GAS itself batches writes and flushes them at the end of execution. gas-sim replicates this behavior.
- **Synchronous API surface** — from the user's perspective, `setValue()` returns immediately and synchronously. The async network I/O happens outside the user's execution scope, during the flush phase.

### Read Semantics

Read operations (`getValue`, `getValues`) must return real data synchronously. The runtime uses an intra-execution `ValueCache` to avoid redundant API calls:

1. **Cache check** — `getValue()` first checks the `ValueCache`. If a value exists (from a prior read or a write-through via `setValue()`), it is returned immediately.
2. **Cache miss** — on a miss, the `SyncBridge` spawns a child process via `execFileSync`, which performs the async Google API call and returns the result via stdout. The parent process blocks until the result is available. The fetched value is then stored in the `ValueCache`.
3. **Subsequent reads** — any further `getValue()` call on the same range within the same execution returns the cached value without an API call.

This means:

- **First read per range hits the API** — the initial `getValue()` on a range that has not been written to fetches live data from Google Sheets.
- **Subsequent reads are cached** — repeated reads on the same range return the cached value. The cache is not invalidated during execution.
- **Reads after writes return the written value** — because `setValue()` populates the `ValueCache` (write-through), a `getValue()` issued after a `setValue()` on the same range returns the locally cached written value, not the remote state. Writes have not yet been flushed to the API at this point.
- **Cache lifetime** — the `ValueCache` is cleared at the end of each execution cycle, after flush completes.

### Execution Boundaries

Service APIs are synchronous from the user's perspective. During the execution phase (step 4), `runInVm()` runs user code synchronously via `vm.Script.runInContext()`. All service method calls (`getValue`, `setValue`, etc.) return synchronously.

The runtime internally performs asynchronous operations during the flush phase (step 5), where `OperationQueue.flush()` uses `async/await` and `Promise.all()`. `Promise` is exposed in the sandbox as a whitelisted global. If user code schedules microtasks (e.g., via `Promise.resolve().then(...)`), those microtasks may execute during the flush phase when the event loop is active. The runtime does not prevent or intercept `Promise` usage within user code.

## SyncBridge Design

### Problem

Google APIs in Node.js are inherently asynchronous. GAS executes everything synchronously. The runtime must bridge this gap without exposing async semantics to user code.

### Solution

The `SyncBridge` uses `execFileSync` to spawn a worker process that performs the async API call:

```
Range.getValue()
  → SyncBridge.execute(operation)
    → execFileSync(worker.js, operation)
      → async Google API call
      → return result via stdout
    → parse JSON result
  → return value to user code
```

The interface is abstracted behind `SyncExecutor`:

```typescript
interface SyncExecutor {
  execute<T>(operation: SyncOperation): T;
}
```

The current implementation, `ExecSyncBridge`, uses `child_process.execFileSync`. This is a correctness-first design. Future implementations may use `worker_threads` with `SharedArrayBuffer` and `Atomics.wait()` for lower overhead, without changing the interface contract.

## Operation Queue

Write operations are managed by the `OperationQueue`:

```
Range.setValue("Hello") → OperationQueue.enqueue(op)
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

The library context is created, the library's source code is executed inside it, and then user-defined members (functions + variables) are extracted by comparing `Object.getOwnPropertyNames()` before and after script execution. These members are collected into a plain object that becomes the namespace.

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

When the `libraries` config entry points to a directory:

1. If the directory has a `gas.config.js`, its `files` property determines where to look for `.js` files.
2. If no `gas.config.js` exists, gas-sim looks for a `files/` subdirectory.
3. If neither exists, gas-sim treats the directory root as the source directory.

All `.js` files are loaded and concatenated (sorted alphabetically) — identical to how main project files are loaded.

#### Shared Logger

Libraries receive the same `Logger` and `console` objects as the main script, backed by the same `Runtime` instance. This means:

- `Logger.log()` calls from library code appear interleaved in the main execution's log stream, in call order.
- `Logger.getLog()` returns logs from both the main script and all libraries.
- `Logger.clear()` clears logs from everywhere.

This matches GAS behavior where library logging integrates seamlessly with the main script's logs.

## Performance Considerations

The current synchronous execution strategy prioritizes correctness over performance. The primary cost centers are:

### `execFileSync` Overhead

Each synchronous read operation spawns a new child process. This incurs:

- **Process creation cost** — `fork()`/`exec()` system calls, Node.js initialization, and module loading for each read.
- **Serialization overhead** — operation parameters and results are serialized to/from JSON via stdout/stdin.
- **Latency** — typical per-read latency is dominated by the Google API round-trip, plus measurable process spawn overhead from `execFileSync`.

The SyncBridge model introduces measurable process spawn overhead in addition to Google API latency. Benchmark scripts are available in `packages/core/bench/` for manual measurement. Actual performance depends on host environment and network conditions.

For scripts with many read operations, this overhead compounds. A script reading 100 cells individually would spawn 100 child processes.

### Batching Efficiency

Write operations benefit from grouping. N writes to the same spreadsheet within a single execution are grouped into a single executor call. Currently, each write within the group results in an independent API call (sequential within the group). This mirrors how GAS batches writes at end of execution. A future optimization will use `spreadsheets.values.batchUpdate` to combine multiple value updates into a single API call.

### Tradeoffs

| Concern | Current Approach | Tradeoff |
|---------|-----------------|----------|
| Read correctness | `execFileSync` per read | High latency, guaranteed synchronous |
| Write correctness | Operation queue + non-transactional batch flush | Low latency during execution, grouped API calls per spreadsheet |
| Sandbox isolation | `node:vm` | Full isolation, no escapes |
| API fidelity | Real Google APIs | Network-dependent, no offline mode |

### Future: `worker_threads` + `Atomics.wait()`

A planned alternative to `execFileSync` uses a persistent worker thread with `SharedArrayBuffer` and `Atomics.wait()`:

1. The main thread writes the operation to a shared buffer and calls `Atomics.wait()`.
2. The worker thread reads the operation, performs the async API call, writes the result to the shared buffer, and calls `Atomics.notify()`.
3. The main thread wakes and reads the result.

This eliminates per-read process creation overhead while preserving the synchronous contract. The `SyncExecutor` interface is designed to support this swap without changes to service implementations or user-facing behavior.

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
6. Add a write handler in `executor.ts` (for operations that are enqueued and flushed).

The dual-strategy architecture (SyncBridge for reads, OperationQueue for writes) applies uniformly to all services. New services follow the same pattern without modifications to the runtime core.
