# gas-sim Data Model

## Core Data Model

- Severity: CRITICAL. Execution-scoped runtime model: each `gas-sim run` invocation gets a fresh runtime instance with independent context.
- Severity: CRITICAL. No persistent in-memory state is shared between executions. Caches in `Runtime`, `ValueCache`, and `OperationQueue` are transient and cleared at execution end.
- Severity: CRITICAL. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are always available in the VM context.
- Severity: CRITICAL. Optional services (`SpreadsheetApp`) are loaded only when listed in `gas.config.js.services`.
- Severity: CRITICAL. Google Sheets is the primary source of truth for spreadsheet data. All user-visible data is derived from Sheets API reads (`SyncOperation`) and writes (`OperationQueue` flush).
- Severity: CRITICAL. Runtime caches are temporary non-authoritative helpers; they improve latency but cannot be treated as absolute source of truth.
- Severity: HIGH. `SyncOperation` is the main synchronous execution path for reads and blocking calls.
- Severity: MEDIUM. `OperationQueue` is a secondary mutation pipeline for deferred writes and batching; it is not the authoritative model for immediate read-after-write semantics.

## Core Runtime Types

## `Operation`

```ts
interface Operation {
  service: string;
  method: string;
  params: Record<string, unknown>;
  meta?: {
    spreadsheetId?: string;
    [key: string]: unknown;
  };
}
```

- Confidence: HIGH. Used by `OperationQueue` for deferred writes or generic queued operations.
- Confidence: HIGH. Deduplication relies on `meta.spreadsheetId` and `meta.range` when present.

## `SyncOperation`

```ts
interface SyncOperation {
  service: string;
  method: string;
  params: Record<string, unknown>;
}
```

- Confidence: HIGH. Used by `SyncExecutor` implementations for immediate blocking operations.
- Severity: HIGH. `SyncOperation` is the primary execution model for read operations and any user call that must return synchronously during the current execution.

## `Operation`

- Severity: HIGH. `OperationQueue` is a secondary, deferred mutation path used to batch writes and to avoid exposing async `Promise` behavior to user code.
- Severity: MEDIUM. Operations are persisted in memory only until flush; they do not live across executions.

## `GasConfig`

- Confidence: HIGH. Data model fields are `files`, optional `playground`, `entry`, `services`, optional `libraries`, optional `activeSpreadsheetId`, and optional `logStyle`.

## `ExecutionContext`

- Confidence: HIGH. Current data model contains a single optional field: `activeSpreadsheetId`.
- Confidence: MEDIUM. The type is clearly intended to grow with more execution-scoped metadata later.

## `ExecutionResult`

- Confidence: HIGH. Includes `returnValue`, `operationsFlushed`, `executionTimeMs`, `logs`, and `logEntries` (`LogEntry`: `time`, `level`, `message`).

## Auth Data

## `StoredCredentials`

```ts
interface StoredCredentials {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expiry_date: number;
  scope: string;
}
```

- Confidence: HIGH. Persisted at `<gas-sim home>/credentials/<client_id>.json`, one file per OAuth client, mode `0600`; the gas-sim home is `GAS_SIM_HOME` or `~/.gas-sim`. The legacy `<gas-sim home>/credentials.json` is read as a fallback only (ADR-004).

## `OAuthClientConfig`

```ts
interface OAuthClientConfig {
  installed: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
}
```

- Confidence: HIGH. Loaded from project-local or global `client_secret.json`.

## Cache Models

## ValueCache

- Confidence: HIGH. Backed by `Map<string, unknown>`.
- Confidence: HIGH. Scalar key format: `spreadsheetId:a1Notation`.
- Confidence: HIGH. Matrix key format: `__values__:spreadsheetId:a1Notation`.

## Metadata Cache

- Confidence: HIGH. Backed by `Map<string, unknown>` in `Runtime`.
- Confidence: HIGH. Keyed by spreadsheet ID.

## Sheet Data Cache

- Confidence: HIGH. Backed by `Map<string, unknown[][]>` in `Runtime`.
- Confidence: HIGH. Keyed by `spreadsheetId:'SheetName'`.

## Derived External Shapes

- Confidence: HIGH. `Spreadsheet.getMetadata()` expects Google Sheets metadata shaped roughly as `properties.title` and `sheets[].properties`.
- Confidence: HIGH. `Range.getValue()` and `getValues()` expect Sheets API responses shaped roughly as `{ values?: unknown[][] }`.
- Confidence: HIGH. `Spreadsheet.insertSheet()` expects `batchUpdate` replies containing `replies[0].addSheet.properties`.

## Data Model Limitations

- Severity: CRITICAL. Not a complete Google Sheets object model. Only methods/fields in `SpreadsheetApp`, `Spreadsheet`, `Sheet`, `Range` that have been implemented are guaranteed.
- Severity: HIGH. Fields absent from this model (e.g. all non-implemented `Sheet` properties) must not be assumed to exist or behave as in full GAS.
- Severity: MEDIUM. External API shapes are approximated by selectors; this is intentionally narrow to avoid over-interpretation by generation systems.

## Data Lifecycle

- Severity: CRITICAL. Ephemeral data: runtime context, operation queue, value cache, sheet metadata cache, and `Logger` buffer exist only for one `gas-sim run` invocation.
- Severity: CRITICAL. Persistent data: only OAuth tokens in `<gas-sim home>/credentials/` and optionally `client_secret.json` are stored across executions.
- Severity: HIGH. External truth: Google Sheets API data is authoritative for cell values and sheet metadata.
- Severity: HIGH. Runtime caches are advisory: they reduce API operations but are invalidated entirely at the end of execution. They are non-authoritative and may be stale relative to the source of truth.
- Confidence: HIGH. Config is loaded from `gas.config.js` per execution path.
- Confidence: HIGH. Execution context is created per execution to enforce isolated sandbox semantics.
- Confidence: HIGH. Runtime caches are cleared at the end of each execution to avoid leaked state between runs.
- Confidence: HIGH. OAuth credentials persist across executions in user home environment, not in project state.
- Confidence: HIGH. The worker-thread bridge caches auth and the Sheets client only for the lifetime of the worker, which is tied to one runtime execution.

## Unknowns

- Confidence: LOW. Impact: MEDIUM. Affects correctness in concurrent execution scenarios. UNKNOWN whether `Runtime` instances are intended to be reused concurrently. The caches and logs are mutable instance state, but the code does not document concurrency guarantees.
- Confidence: LOW. Impact: LOW. Affects completeness. It is unclear whether additional fields (outside currently implemented subset) should be treated as read-only, write-through, or unsupported.
