# gas-sim API Contracts

## Contract Model

- CRITICAL: This is NOT an HTTP API. These contracts describe runtime/library interfaces, not network endpoints.
- CRITICAL: Contracts express behavior exposed to user scripts (`files/` runtime), and CLI entry points (`gas-sim run`, `gas-sim auth`).
- CRITICAL: These contracts are for runtime promises and API surface visible to consumer code.

## API Stability Rules

- CRITICAL: Public exports in `@gas-sim/core` are stable API contracts.
- CRITICAL: Breaking changes must be versioned (semver major) and documented in changelog.
- CRITICAL: Internal helpers are explicitly non-contract unless listed in public exports.

## Public Package Contracts

## `@gas-sim/core`

- Confidence: HIGH. Exported classes and functions are:
  - `Runtime`
  - `OperationQueue` (exported, but per `Non-Contracts` this is not guaranteed part of SpreadsheetApp stable behavior)
  - `ExecSyncBridge`
  - `loadConfig`
  - `getAuthClient`
  - `authorize`
  - `isAuthenticated`
  - `getCredentialsPath`
  - `findCredentialsPath`
  - `getGasSimHome`
  - `getClientSecretPath`
  - `findClientSecretPath`
  - `loadClientSecret`
  - `ClientSecretError`
- Confidence: HIGH. Exported types are `Operation`, `SyncOperation`, `SyncExecutor`, `GasConfig`, `ExecutionContext`, `ExecutionResult`, `StoredCredentials`, and `OAuthClientConfig`.

## `gas-sim` CLI

- Confidence: HIGH. Supported commands are:
  - `gas-sim run <function> [-d|--dir <path>]`
  - `gas-sim auth [--status] [-d|--dir <path>]`
  - `gas-sim build [-d|--dir <path>] [-o|--out <path>]`
- Confidence: HIGH. `build` writes each `.js` file of `config.files` as `.gs` (same relative path), copies each `.html` file as it is, warns about and skips any other file (dot-files aside), plus `appsscript.json` (`timeZone`, `dependencies.libraries`, `exceptionLogging: STACKDRIVER`, `runtimeVersion: V8`) to `--out` (default `dist`, relative to the project). It never exports the playground, stops when a library has no `scriptId`, and only replaces an output folder that is empty or holds an earlier `appsscript.json`.
- Confidence: HIGH. When `files/appsscript.json` exists, `build` uses it as the manifest base and keeps every key it does not manage. `gas.config.js` adds `timeZone` and libraries; a different `timeZone`, or a library with the same `userSymbol` and another `libraryId`/`version`/`developmentMode`, stops the build. A path-only library takes `scriptId`/`version` from the manifest. A library only in the manifest is kept, with a warning.
- Confidence: HIGH. `run` warns when `files/appsscript.json` has a different `timeZone` from the config, libraries the config does not load, or `enabledAdvancedServices`.
- Confidence: HIGH. `run` resolves the project directory to an absolute path before constructing the runtime.
- Confidence: HIGH. `auth --status` checks for a saved token of the project's OAuth client, not its freshness. It prints the client secret and the token path; when not authenticated, also the gas-sim home and the `GAS_SIM_HOME` hint. A missing or invalid client secret is reported as not authenticated, with the setup message. It exits `0` in every case.

## Configuration Contract

```ts
interface GasConfig {
  files: string;
  playground?: string;          // opt-in, no default
  entry: string | null;
  services: string[];
  libraries?: Record<string, string | LibraryConfig>;
  activeSpreadsheetId?: string;
  timeZone?: string;           // IANA zone; run executes in it, build writes it (then files/appsscript.json, then Etc/GMT)
  logStyle?: 'box' | 'lines' | 'bar' | 'rail' | 'plain';
}

interface LibraryConfig {
  path: string;
  scriptId?: string;
  version?: string | number;   // positive integer or 'stable'
  developmentMode?: boolean;
}
```

- Confidence: HIGH. `resolveLibraries(config)` returns every library entry as `{ path, scriptId?, version?, developmentMode? }`, with `version` as a string. The runtime only reads `path`; the other fields name the published GAS library (`dependencies.libraries` in `appsscript.json`).

- Confidence: HIGH. `logStyle` only affects how the CLI draws the execution log; `loadConfig` rejects values outside `LOG_STYLES`. The CLI picks the style from `--log-style`, then `GAS_SIM_LOG_STYLE`, then `plain` when stdout is not a TTY, then `logStyle`, then `box`.
- Confidence: HIGH. `entry` exists in config but is not consumed by CLI execution flow; the CLI still requires an explicit function name argument.
- Confidence: HIGH. `services` is optional, but `UrlFetchApp` is always available regardless of this array; specifying `[]` enables plain JS mode with core services available and no optional service injection.
- Confidence: HIGH. Optional services such as `SpreadsheetApp` are loaded only when included in `services`.
- Confidence: HIGH. Unknown service names do not throw during service construction; `Runtime.buildServices()` logs a warning and continues.

## Runtime Contract (Severity: CRITICAL)

```ts
class Runtime {
  constructor(syncExecutor?: SyncExecutor, projectDir?: string)
  execute(projectDir: string, functionName: string): Promise<ExecutionResult>
}
```

- Severity: CRITICAL. `ExecutionResult` contains `returnValue`, `operationsFlushed`, `executionTimeMs`, `logs` and `logEntries`.
- Severity: HIGH. `logEntries` holds `{ time, level, message }` with GAS levels (`Info`, `Warning`, `Error`). `Runtime.getLogEntries()` returns them also after `execute()` throws; they reset at the start of each execution and survive `Logger.clear()`.
- Severity: CRITICAL. `operationsFlushed` reflects only flushed `OperationQueue` operations, not immediate SyncBridge writes.
- Severity: CRITICAL. For normal SpreadsheetApp mutations, `operationsFlushed` will usually be `0` even if writes occurred.

## SpreadsheetApp Contract (Severity: CRITICAL)

- Severity: CRITICAL. SpreadsheetApp behavior must be consistent with GAS runtime semantics in user code.
- Severity: HIGH. Writes to `Range` via `setValue()`/`setValues()` are treated as immediate in-memory updates before flush.
- Severity: MEDIUM. `OperationQueue` is an implementation detail in current core; it is not the public primary promise for write visibility (write semantics are in `Range` API).

## `createSpreadsheetAppFactory(runtime, executionContext)`

- Confidence: HIGH. Returns an object exposing `openById(id)` and `getActiveSpreadsheet()`.

## `Spreadsheet`

- Confidence: HIGH. Contractually implemented methods are `getActiveSheet()`, `getSheetByName(name)`, `getId()`, `getName()`, `getSheets()`, `insertSheet(name?)`, and `deleteSheet(sheet)`.

## `Sheet`

- Confidence: HIGH. Contractually implemented methods are `getRange()`, `getName()`, `getSheetId()`, `getLastRow()`, `getLastColumn()`, `clear()`, `appendRow(rowContents)`, `deleteRow(rowPosition)`, and `deleteRows(rowPosition, howMany)`.

## `Range`

- Confidence: HIGH. Contractually implemented methods are `getValue()`, `getValues()`, `setValue(value)`, `setValues(values)`, and `getA1Notation()`.

## Behavioral Contracts

- Confidence: HIGH. `Range.getValue()` returns `''` when the API returns no cell value for the requested range.
- Confidence: HIGH. `Range.getValues()` returns `result.values ?? [[]]` on cache miss.
- Confidence: HIGH. `Range.setValue()` and `setValues()` return `this` for chaining.
- Confidence: HIGH. `Sheet.clear()`, `appendRow()`, `deleteRow()`, and `deleteRows()` return `this` for chaining.
- Confidence: HIGH. `Spreadsheet.getSheetByName()` returns `null` rather than throwing for a missing sheet.
- Confidence: HIGH. `Spreadsheet.getActiveSheet()` throws if metadata contains no sheets.
- Confidence: HIGH. `SpreadsheetApp.getActiveSpreadsheet()` throws if `activeSpreadsheetId` is not configured.

## UrlFetchApp Contract (Severity: CRITICAL)

- Severity: CRITICAL. UrlFetchApp behavior must be consistent with GAS synchronous HTTP semantics in user code.
- Severity: HIGH. `fetch(url)` and `fetch(url, params)` are synchronous and always execute a real HTTP request via `SyncExecutor`.
- Severity: HIGH. No ValueCache is used; every call is network-fresh.
- Severity: MEDIUM. HTTP 4xx/5xx status codes are not thrown; they are represented in the returned `HTTPResponse`.
- Severity: MEDIUM. Network/system failures may throw and should be handled by caller.

## `createUrlFetchAppFactory(runtime, executionContext)`

- Confidence: HIGH. Returns an object exposing `fetch(url)` and `fetch(url, params)`.

## `HTTPResponse`

- Confidence: HIGH. Contractually implemented methods are `getContentText()`, `getResponseCode()`, and `getHeaders()`.

## Behavioral Contracts for UrlFetchApp

- Confidence: HIGH. `UrlFetchApp.fetch(url)` returns an `HTTPResponse` object.
- Confidence: HIGH. `UrlFetchApp.fetch(url, params)` accepts options `method`, `headers`, `payload` and uppercases the method.
- Confidence: HIGH. 404/500 are returned as `HTTPResponse.getResponseCode()` values, not thrown.
- Confidence: HIGH. No caching is allowed; each `fetch` calls SyncExecutor for network I/O.

## Session Contract (Severity: HIGH)

- Confidence: HIGH. `Session` is a core service, injected in the main and library contexts regardless of `services`.
- Confidence: HIGH. `getScriptTimeZone()` and `getTimeZone()` return the script time zone exactly as written: `config.timeZone`, else the `timeZone` of `files/appsscript.json`, else `FALLBACK_TIME_ZONE` (`Etc/GMT`).
- Confidence: HIGH. `getActiveUserLocale()` returns the machine's locale in the GAS form (`pt_BR`).
- Confidence: HIGH. `getActiveUser()`, `getEffectiveUser()`, `getTemporaryActiveUserKey()` and `getUser()` throw `[gas-sim] Session.<method>() is not implemented yet.`
- Confidence: HIGH. During `Runtime.execute()`, `process.env.TZ` is the script time zone; it is restored afterwards.

## Utilities Contract (Severity: HIGH)

- Confidence: HIGH. `Utilities` is a core service, injected in the main and library contexts regardless of `services`.
- Confidence: HIGH. `formatDate(date, timeZone, format)` follows Java `SimpleDateFormat` and always prints English names, whatever the locale.
- Confidence: HIGH. `timeZone` resolves like `java.util.TimeZone.getTimeZone()`: tzdb IDs and links (case-sensitive), Java's three-letter IDs (`EST` is fixed -05:00), custom `GMT±h[h][:mm]` IDs; anything else falls back to GMT without an error.
- Confidence: HIGH. Errors are `Error` objects named `Exception`, with Apps Script's texts: `Invalid argument: <pattern>`, `Invalid argument: <name>. Should be of type: <type>`, `The parameters (<types>) don't match the method signature for Utilities.formatDate.` They are in Portuguese when the machine locale starts with `pt`.
- Confidence: HIGH. An Invalid Date formats as the epoch. `null`, `undefined` and `''` count as a missing `timeZone` or `format`.
- Confidence: HIGH. Every other `Utilities` method throws `[gas-sim] Utilities.<method>() is not implemented yet.`
- Confidence: HIGH. `fixtures/gas-probe-formatDate.json` holds real Apps Script output; a change that breaks it breaks fidelity.

## Auth Contracts (Severity: CRITICAL)

- Severity: CRITICAL. `authorize(projectDir?)` performs interactive OAuth and saves the token to `<gas-sim home>/credentials/<client_id>.json` (mode `0600`), never in the project.
- Severity: HIGH. `getAuthClient(projectDir?)` loads the client secret local-first and the token of that client only (legacy `credentials.json` as fallback). Without a token it throws `Not authenticated. Please run: npx gas-sim auth` followed by the paths and the `GAS_SIM_HOME` hint.
- Severity: HIGH. `getGasSimHome()` returns `GAS_SIM_HOME` (resolved) when set and not empty, else `~/.gas-sim`, read on every call.
- Severity: HIGH. `isAuthenticated(projectDir?)` returns whether a token exists for the OAuth client in use; `false` when the client secret cannot be loaded. It never throws.
- Severity: HIGH. `getCredentialsPath(projectDir?)` returns where the token of the client in use is saved, or the legacy `<gas-sim home>/credentials.json` when the client secret cannot be loaded. It never throws and does not tell whether the file exists.
- Severity: HIGH. `findCredentialsPath(projectDir?)` returns the token file that would be read (per-client or legacy), or `null`.
- Severity: HIGH. `getClientSecretPath(projectDir?)` returns the resolved local or global client secret path, or the global path as a fallback hint.
- Severity: HIGH. `findClientSecretPath(projectDir?)` returns the existing local or global client secret path, or `null` when neither exists.
- Severity: HIGH. `loadClientSecret(projectDir?)` returns the validated `OAuthClientConfig` and throws `ClientSecretError` (`name === 'ClientSecretError'`) when the file is missing, is not valid JSON, is a service account key or a "Web application" client, or lacks `client_id`/`client_secret`. `authorize` and `getAuthClient` raise the same error.

## Non-Contracts (Severity: MEDIUM)

- Severity: MEDIUM. Internal helpers (e.g., config parsing helpers, low-level `services/` utilities) are not stable public API.
- Severity: MEDIUM. `OperationQueue` is exported but not guaranteed as primary SpreadsheetApp behavior contract.
- Severity: MEDIUM. CLI output format (console text/colors) is not guaranteed stable.

## Documentation vs Implementation Gaps

- Confidence: HIGH. README claims `Range.setValue()` behavior participates in a dual write/read strategy where writes are deferred and reads use the sync bridge. The code contract is simpler: writes are immediate, reads are cache-first.
- Confidence: HIGH. Architecture docs present `OperationQueue` as central to SpreadsheetApp writes, but the API contract of the current service layer no longer depends on it for those writes.
- Confidence: HIGH. README describes `npx gas-sim run main` as the main execution path, but config `entry` is not actually honored by the CLI.

## Unknowns

- Confidence: LOW. UNKNOWN whether the exported `OperationQueue` is meant as stable public API or only incidental exposure through `@gas-sim/core`.
