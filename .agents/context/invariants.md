# gas-sim Invariants

## Core System Invariants

- Severity: CRITICAL. The system is a synchronous simulation over asynchronous Google APIs.
- Severity: CRITICAL. All user-facing operations must behave synchronously; no user code paths may require `async/await`.
- Severity: CRITICAL. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are always available and cannot be disabled by `gas.config.js`.
- Severity: CRITICAL. Optional services (`SpreadsheetApp`) are enabled only if declared in `gas.config.js.services`.
- Severity: CRITICAL. Core services must fail loudly on runtime errors; no silent service skips.
- Severity: CRITICAL. Spreadsheet mutations are executed immediately via the runtime write model + SyncExecutor semantics from the user perspective.
- Severity: CRITICAL. There is no transactional rollback mechanism; partial updates may persist if the process fails after flush.
- Severity: CRITICAL. Execution is isolated and does not persist state unless explicitly implemented by state storage abstractions.
- Severity: CRITICAL. The system does not guarantee full parity with Google Apps Script.
- Severity: CRITICAL. Only explicitly implemented behaviors are supported; unimplemented GAS APIs are not assumed to work.

## Execution Invariants

- Severity: CRITICAL. A runtime execution always clears `ValueCache`, metadata cache, and sheet data cache before returning or re-throwing an error.
- Severity: CRITICAL. Runtime state is execution-scoped; no cross-execution state leakage may occur.
- Severity: CRITICAL. Caches are always cleared at the end of each `Runtime.execute()` invocation or on error.
- Severity: HIGH. If `syncExecutor` is a `WorkerSyncBridge`, the worker is terminated at the end of execution.
- Severity: HIGH. If user code throws, `Runtime.execute()` still attempts to flush the `OperationQueue` before re-throwing.

## Sandbox Invariants

- Severity: CRITICAL. User code must never escape the sandbox or access Node.js internals (`require`, `process`, `fs`, `__dirname`, `__filename`, `globals`) under any circumstance.
- Severity: HIGH. Main-project files share a single VM global scope.
- Severity: HIGH. Library code does not share the main script global scope.
- Severity: HIGH. Library functions whose name ends in `_` are never exposed in the library namespace.
- Severity: HIGH. Libraries and main script share the same runtime-backed `Logger` and safe `console` behavior.

## Configuration Invariants

- Severity: HIGH. `services` is always treated as an array after config loading.
- Severity: HIGH. `libraries` is always treated as an object after config loading.
- Severity: HIGH. Invalid library identifiers must fail config loading.
- Severity: HIGH. `activeSpreadsheetId`, if provided, must not be blank.

## Spreadsheet Cache Invariants

- Severity: HIGH. `ValueCache.clearByPrefix()` must invalidate both scalar and matrix cache entries for the targeted sheet prefix.
- Severity: HIGH. Any implemented sheet mutation must invalidate relevant runtime sheet-data cache.
- Severity: HIGH. `insertSheet()` and `deleteSheet()` must invalidate runtime metadata cache for that spreadsheet.

## Behavioral Invariants Backed By Tests

- Severity: HIGH. Repeated reads of the same cached range during one execution should not require another sync bridge call.
- Severity: HIGH. `setValue()` followed by `getValue()` on the same range during one execution should return the written value from cache.
- Severity: HIGH. `getLastRow()` and `getLastColumn()` derive emptiness by treating `''`, `null`, and `undefined` as empty.
- Severity: HIGH. `deleteSheet()` must remove queued operations for the deleted sheet so stale deferred operations are not later flushed.
- Severity: CRITICAL. The write model is immediate at the API surface (user code see mutations instantly); operation queue flush is internal execution detail.

## Structural Invariants

- Severity: HIGH. `SpreadsheetApp.openById()` always returns a `Spreadsheet` instance bound to a runtime and spreadsheet ID.
- Severity: HIGH. `Sheet.getRange()` always returns a `Range` object with A1 notation normalized to include the current sheet name when missing.
- Severity: HIGH. `Range` objects always carry both the runtime reference and spreadsheet ID.

## System Limitation Invariants

- Severity: CRITICAL. The system does not provide full GAS parity and must not be marketed as drop-in replacement for unimplemented APIs.
- Severity: CRITICAL. Only explicitly implemented behaviors are supported. All non-implemented APIs are out of scope until added via tests.

## Determinism Invariants

- Severity: CRITICAL. Given the same inputs and external state, execution must be deterministic.
- Severity: CRITICAL. Non-deterministic constructs (random, time-based, external state changes) are permitted only if explicitly marked and isolated.

## Documentation vs Implementation Gaps

- Severity: HIGH. A documentation-level invariant claims write operations are queued and flushed later. The code-level invariant for the implemented SpreadsheetApp surface is that most mutations are executed immediately.

## Unknowns

- Confidence: LOW. UNKNOWN whether `globalThis` absence is a required invariant. Potential impact: medium - could allow sandbox escape if ignored. Affects correctness of sandbox guarantees, not completeness of API.
- Confidence: LOW. UNKNOWN whether `SpreadsheetApp` runtime copy-on-write internals may cause stale read behavior with concurrent operations. Potential impact: high - could produce wrong cell values in edge execution orders. Affects correctness of value semantics.
- Confidence: LOW. UNKNOWN whether operation queue flush order is strictly consistent with GAS atomicity assumptions. Potential impact: high - could break behavior in failure recovery and sequencing. Affects correctness.

