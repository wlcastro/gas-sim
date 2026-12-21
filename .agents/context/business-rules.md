# gas-sim Business Rules

## Core Product Model

- Severity: CRITICAL. gas-sim simulates Google Apps Script behavior locally, not on Google's servers.
- Severity: CRITICAL. The system prioritizes a synchronous developer experience (GAS-esque call surface) even when underlying API calls are asynchronous.
- Severity: CRITICAL. gas-sim is NOT a full GAS implementation; compatibility is partial and limited to implemented subsystems.

## Primary Product Rules

- Severity: CRITICAL. User code is authored as plain GAS-style JavaScript, not async Node-style code.
- Severity: CRITICAL. The runtime must preserve a synchronous call surface for the user even when Google APIs are async internally.
- Severity: HIGH. Real Google Sheets are the backing store for SpreadsheetApp behavior, within implemented features only.

## Project Configuration Rules

- Confidence: HIGH. If `gas.config.js` is absent, defaults are used: `files: './files'`, `entry: null`, `services: ['SpreadsheetApp']`, `libraries: {}`.
- Confidence: HIGH. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are always available and do not require declaration in `services`.
- Confidence: HIGH. Optional services (`SpreadsheetApp`) are only activated when listed in `services`.
- Confidence: HIGH. `config.files` must be a string.
- Confidence: HIGH. `config.playground` is optional with no default; when set it must be a non-empty string.
- Confidence: HIGH. `config.services` must be an array.
- Confidence: HIGH. `config.libraries` must be an object, not `null` and not an array.
- Confidence: HIGH. `activeSpreadsheetId`, when present, must be a non-empty string.
- Confidence: HIGH. Library identifiers must match a valid JavaScript identifier regex.
- Confidence: HIGH. A library entry is a path string or an object with a non-empty `path`; unknown keys are rejected. `scriptId` is a non-empty string, `version` a positive integer or `'stable'`, `developmentMode` a boolean. `version` is required with `scriptId`, and `version`/`developmentMode` need `scriptId`.

## Authentication Rules

- Confidence: HIGH. The gas-sim home is `GAS_SIM_HOME` when set and not empty, else `~/.gas-sim`. It is read on every call (`getGasSimHome()`); when set, `~/.gas-sim` is not consulted.
- Confidence: HIGH. OAuth client secrets are resolved local-first from `<projectDir>/.gas-sim/client_secret.json`, then from `<gas-sim home>/client_secret.json`.
- Confidence: HIGH. Saved tokens are stored per OAuth client in `<gas-sim home>/credentials/<client_id>.json` (client_id reduced to `[A-Za-z0-9._-]`), file mode `0600`, folder `0700`. Load, refresh and save use that file (ADR-004).
- Confidence: HIGH. Tokens are never read from or written to the project folder.
- Confidence: HIGH. When the per-client file does not exist, the legacy `<gas-sim home>/credentials.json` is read; the next save writes the per-client file and the legacy file is never changed or deleted. A failed refresh of a legacy token says it may belong to another client.
- Confidence: HIGH. `getAuthClient()` refreshes the token before use when it has no access token, no usable `expiry_date` (missing, `0`, not a number) or less than 60 s left. Every token the OAuth2 client receives afterwards (googleapis refreshes on its own, e.g. on a 401 or near expiry in a long run) is saved through its `tokens` event, keeping the saved `refresh_token` and `scope` when the new token lacks them. Saves are atomic (temporary file and rename); a failed save warns with `[gas-sim]` and does not stop the run.
- Confidence: HIGH. `isAuthenticated()` and `auth --status` need a loadable client secret, since the token file is named after its `client_id`.
- Confidence: HIGH. Runtime use of Google APIs requires prior authentication, otherwise `getAuthClient()` throws an error that starts with `Not authenticated. Please run: npx gas-sim auth` and names the client secret, the token path checked and `GAS_SIM_HOME`.
- Confidence: HIGH. Plain JS mode avoids loading services and therefore avoids auth requirements.

## Execution Rules

- Confidence: HIGH. The function executed must exist as a global function in the shared VM context.
- Confidence: HIGH. The runtime returns captured logs, execution time, and the user function return value.
- Confidence: HIGH. Logs are execution-scoped and stored in-memory on the `Runtime` instance.
- Confidence: HIGH. Caches are cleared after each execution.

## Spreadsheet Rules

- Severity: HIGH. `SpreadsheetApp.openById(id)` requires a non-empty string ID.
- Severity: HIGH. `SpreadsheetApp.getActiveSpreadsheet()` only works when `ExecutionContext.activeSpreadsheetId` is populated from config.
- Severity: HIGH. `Spreadsheet.getActiveSheet()` returns the first sheet in metadata, not a UI-selected active sheet.
- Severity: HIGH. `Spreadsheet.getSheetByName(name)` returns `null` if the sheet does not exist.
- Severity: HIGH. `Sheet.getLastRow()` and `getLastColumn()` treat `''`, `null`, and `undefined` as empty cells.
- Severity: HIGH. `Sheet.clear()`, `appendRow()`, `deleteRow(s)`, `Range.setValue()`, and `Range.setValues()` all invalidate sheet-level caches.
- Severity: HIGH. `Spreadsheet.deleteSheet()` removes queued operations targeting the deleted sheet, even though current SpreadsheetApp writes are immediate.
- Severity: HIGH. Google Sheets is the backing store; behavior is limited to the features already implemented in this runtime.
- Severity: MEDIUM. Spreadsheet operations are applied immediately in runtime state, with no cross-execution transactionality or atomic rollback semantics.

## Non-Parity Rule

- Severity: MEDIUM. gas-sim does NOT guarantee full GAS compatibility; API surface, semantics, and edge cases are subject to implemented subset behavior.

## Non-Goals

- Severity: CRITICAL. Not a full GAS runtime implementation.
- Severity: CRITICAL. Not a transactional persistence system; operations are not guaranteed to be atomic across failures.
- Severity: CRITICAL. Not a persistent in-memory runtime across executions unless explicitly implemented by user code (execution scope resets each run).

## Logging Rules

- Confidence: HIGH. `Logger.log()` formats arguments by stringifying each with `String()` and joining with spaces.
- Confidence: HIGH. `console.log/info/warn/error` are not real host console calls inside the sandbox; they are captured into runtime logs with prefixes like `[console]` or `[console.warn]`.
- Confidence: HIGH. Libraries and main scripts share the same log stream within one execution.

## Documentation vs Implementation Gaps

- Confidence: HIGH. The README presents the project as a runtime that mimics GAS broadly, but the actual business scope is narrower and centered on SpreadsheetApp plus local-library execution.
- Confidence: HIGH. The implemented business rule for SpreadsheetApp is immediate mutation: one API call per write. The architecture docs say so; batched writes are an open decision.

## Unknowns

- Confidence: LOW. UNKNOWN whether the intended business rule for `getActiveSheet()` should later model a persisted active-tab concept instead of always returning the first sheet.
- Confidence: LOW. UNKNOWN whether credentials should eventually support per-profile token stores.
