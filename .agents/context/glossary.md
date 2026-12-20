# gas-sim Glossary

## Glossary Rules

- CRITICAL: Terms defined in this glossary are authoritative across all docs in the repository.
- CRITICAL: AI agents must not reinterpret or extend meanings for documented terms unless a formal update is made to this glossary.
- CRITICAL: If there is conflict between code behavior and prose, code behavior is ground truth; update docs to match.

## Severity Levels

- CRITICAL: Unsurmountable for correctness or safety (runtime invariants, auth flows, tenant separation).
- HIGH: Important for fidelity and architecture (execution model, caching semantics, write strategy).
- MEDIUM: Helpful for developer ergonomics and implementation details.

## Core Terms

### Runtime
- Severity: CRITICAL
- Confidence: HIGH.
- The orchestration object that loads config, builds services and context, executes user code in a sandbox, flushes queued operations, manages logs, and owns execution-scoped caches.
- See: architecture.md / invariants.md / data-model.md

### Execution Scope
- Severity: HIGH
- Confidence: HIGH.
- The scope of a single runtime run invocation; includes one set of user code execution, one operation queue, one value cache, one log object.
- See: invariants.md / architecture.md

### Determinism
- Severity: HIGH
- Confidence: MEDIUM.
- The guarantee that the same user script and same input state produce the same output and side effects, assuming stable external API state; in gas-sim, manifests in ordered op queue flush and stable mapper semantics.
- See: invariants.md / architecture.md

### SyncExecutor
- Severity: HIGH
- Confidence: HIGH.
- Abstraction for blocking execution of an async Google API call so user code sees a synchronous result.
- Implementations: WorkerSyncBridge, ExecSyncBridge.
- See: architecture.md / data-model.md

### WorkerSyncBridge
- Severity: MEDIUM
- Confidence: HIGH.
- Persistent worker-thread implementation of `SyncExecutor` using `SharedArrayBuffer`, `Atomics`, and `MessageChannel`.
- See: architecture.md / invariants.md

### ExecSyncBridge
- Severity: MEDIUM
- Confidence: HIGH.
- Fallback `SyncExecutor` implementation that spawns a child Node process per call using `execFileSync`.
- See: architecture.md / invariants.md

### Write Model
- Severity: HIGH
- Confidence: HIGH.
- The internal strategy for managing mutation operations.
- `Immediate`: updates to memory as side effect of `setValue()` etc.
- `Deferred`: operations are queued and flushed after script finishes, with write-through behavior for consistency.
- gas-sim uses hybrid: writes are queued but also mirror state in `ValueCache` for in-execution reads.
- See: architecture.md / data-model.md

### Source of Truth
- Severity: HIGH
- Confidence: HIGH.
- The canonical authority for data values during execution.
- For gas-sim runtime: `ValueCache` during execution reflects most recent scripted writes; external Google Sheet is source-of-truth after flush.
- See: invariants.md / architecture.md

### OperationQueue
- Severity: HIGH
- Confidence: HIGH.
- Deferred operation buffer with deduplication and spreadsheet grouping.
- Implements last-write-wins per key (spreadsheetId+range) with batch flush semantics.
- See: architecture.md / data-model.md

### ValueCache
- Severity: HIGH
- Confidence: HIGH.
- Intra-execution cache for scalar and matrix range values.
- Acts as in-memory source of truth inside a runtime invocation for read-after-write and repeated reads.
- See: architecture.md / data-model.md

### Metadata Cache
- Severity: MEDIUM
- Confidence: HIGH.
- Runtime-level execution-scoped cache for spreadsheet structure retrieved by `spreadsheets.get`.
- See: architecture.md / data-model.md

### Sheet Data Cache
- Severity: MEDIUM
- Confidence: HIGH.
- Runtime-level execution-scoped cache for full-sheet value reads used by `getLastRow()` and `getLastColumn()`.
- See: architecture.md / data-model.md

### ExecutionContext
- Severity: MEDIUM
- Confidence: HIGH.
- Execution-scoped bindings derived from config and intended to grow over time. Currently contains `activeSpreadsheetId`.
- See: architecture.md / data-model.md

### Core Service
- Severity: CRITICAL
- Confidence: HIGH.
- A service provided by the runtime regardless of `gas.config.js.services`. In gas-sim, core services are `Logger`, `UrlFetchApp`, `Session` and `Utilities`.
- Core services must always be present in the sandbox and fail loudly if an internal error happens.
- See: architecture.md / invariants.md / api-contracts.md

### Optional Service
- Severity: HIGH
- Confidence: HIGH.
- A service that is added to the VM context only when explicitly configured in `gas.config.js.services`. In gas-sim, `SpreadsheetApp` is an optional service.
- Optional services are the mechanism used to reduce dependency/authorization requirements for plain JS mode.
- See: architecture.md / invariants.md / api-contracts.md

### Plain JS Mode
- Severity: MEDIUM
- Confidence: HIGH.
- Runtime mode when `services: []`; no optional service factories are constructed and auth is not needed.
- See: architecture.md / invariants.md

### Local Library
- Severity: MEDIUM
- Confidence: HIGH.
- Separate project directory loaded into its own VM context and exposed to the main script as a namespace object.
- See: architecture.md / data-model.md

### Playground
- Severity: MEDIUM
- Confidence: HIGH.
- Optional directory named by `gas.config.js playground`, with local-only scripts that run after `files/` in the same global scope. Not part of the project's Apps Script code.
- See: architecture.md / decision-log.md

### Safe Console
- Severity: MEDIUM
- Confidence: HIGH.
- The injected `console` object inside the VM that writes into runtime logs instead of the host console.
- See: architecture.md / invariants.md

### Active Spreadsheet
- Severity: MEDIUM
- Confidence: HIGH.
- The spreadsheet bound to an execution through `gas.config.js activeSpreadsheetId`, used by `SpreadsheetApp.getActiveSpreadsheet()`.
- See: architecture.md / data-model.md

### Documentation Drift
- Severity: MEDIUM
- Confidence: HIGH.
- Any mismatch between README or architecture prose and the actual code and tests. This repository currently has meaningful drift around write semantics.
- See: architecture.md / invariants.md

## Anti-Ambiguity Rules

- "Synchronous" refers strictly to the user-facing API behavior in scripts (e.g., `SpreadsheetApp.getRange().getValue()` returns directly, not a Promise).
- "Execution" means one runtime invocation started by `gas-sim run <function>`.
- 
