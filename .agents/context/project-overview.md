# gas-sim Project Overview

## Core Identity

- CRITICAL: This is a deterministic runtime simulation. Execution behavior must be reproducible given the same inputs, configuration, and project files.
- CRITICAL: Synchronous execution model is fundamental. User code executes as synchronous GAS-like functions, and the runtime preserves a synchronous API boundary.
- CRITICAL: Not a full GAS platform. gas-sim intentionally emulates a subset of GAS behavior focused on SpreadsheetApp and does not claim all Apps Script host features.

## System Guarantees

- CRITICAL: Follow strict invariants from `.agents/context/invariants.md` and architecture rules from `docs/architecture.md`.
- CRITICAL: `invariants.md` defines safety, sandboxing, and API semantics that implementations must not violate.
- CRITICAL: `architecture.md` defines component boundaries (core runtime, services, auth, CLI) and must be treated as the authoritative design reference.

## Purpose

- Confidence: HIGH. `gas-sim` is a local runtime intended to execute Google Apps Script-like code against real Google APIs while preserving a synchronous user-facing API.
- Confidence: HIGH. The repository is an npm workspaces monorepo with three main packages: `@gas-sim/core`, `gas-sim`, and `create-gas-script`.
- Confidence: HIGH. The current implemented product focus is Google Sheets, not the broader GAS platform.

## Current Product Scope

- CRITICAL: Core services are always enabled: `Logger`, `UrlFetchApp`, `Session` and `Utilities`.
- CRITICAL: Optional service `SpreadsheetApp` is enabled only when listed in `gas.config.js.services`.
- CRITICAL: `SpreadsheetApp` is the primary supported feature in the current product. All behavior validation should be benchmarked against `SpreadsheetApp` expectations.
- CRITICAL: Other GAS services (GmailApp, DriveApp, CalendarApp, etc.) are out of scope for now and may be treated as unimplemented.
- Confidence: HIGH. `@gas-sim/core` owns runtime execution, sync bridges, sandboxing, config loading, caching, auth integration, and the `SpreadsheetApp` service.
- Confidence: HIGH. `gas-sim` exposes the CLI commands `run`, `auth` and `build` (export to Apps Script files, ADR-003).
- Confidence: HIGH. `create-gas-script` scaffolds a new local project with `package.json`, `gas.config.js`, `files/Code.js`, and `.gitignore`.
- Confidence: HIGH. Plain JavaScript execution without Google APIs is supported when `services: []` is configured.

## Interpretation Rules

- CRITICAL: do not assume async behavior. The public API is designed for synchronous code; bridging internal async ops must appear sync.
- CRITICAL: do not assume persistence between runs. Each execution starts from project source and config; only external APIs (Sheets data) are persisted.
- CRITICAL: do not assume full GAS compatibility. Implemented behavior is a best-effort subset with known gaps.
- CRITICAL: do not treat runtime failures as hidden state commits; errors propagate and cleanup semantics follow the defined runtime lifecycle.

## Implemented Capabilities

- Confidence: HIGH. The runtime loads all `.js` files from the configured `files` directory, and runs them in alphabetical order as separate scripts (named after each file) in a shared VM global scope.
- Confidence: HIGH. Local libraries are supported via `gas.config.js` `libraries`, each loaded into its own isolated VM context and exposed under a namespace.
- Confidence: HIGH. The implemented `SpreadsheetApp` surface includes:
  - `SpreadsheetApp.openById()`
  - `SpreadsheetApp.getActiveSpreadsheet()`
  - `Spreadsheet.getActiveSheet()`, `getSheetByName()`, `getSheets()`, `getId()`, `getName()`, `insertSheet()`, `deleteSheet()`
  - `Sheet.getRange()`, `getLastRow()`, `getLastColumn()`, `clear()`, `appendRow()`, `deleteRow()`, `deleteRows()`
  - `Range.getValue()`, `getValues()`, `setValue()`, `setValues()`, `getA1Notation()`
- Confidence: HIGH. `Logger.log()`, `Logger.getLog()`, and `Logger.clear()` are implemented inside the VM context builder and backed by `Runtime` log storage.

## What The System Is Not Yet

- CRITICAL: Not yet supported: GmailApp, DriveApp, CalendarApp, ContactsApp, Admin SDK, and any Apps Script services outside SpreadsheetApp.
- CRITICAL: Not yet supported: triggers, WebApp request/response lifecycle, execution locks, and Apps Script publish/deploy patterns.
- CRITICAL: Not yet supported: plugin system, project-level add-ons, and multi-user authorization workflows.
- CRITICAL: No offline spreadsheet simulation is provided; the runtime requires live Google Sheets API connectivity for reads/writes.
- CRITICAL: No full GAS compatibility layer. This is targeted emulation with a narrow implemented subset; any behavior not explicitly listed may differ.


## Package Map

## `packages/core`

- Confidence: HIGH. Exports the runtime and related primitives.
- Confidence: HIGH. Depends on `googleapis` and `glob`; the OAuth flow opens the browser with the platform command (`open`, `xdg-open`, `rundll32`), no package.
- Confidence: HIGH. Requires Node `>=24.0.0`.

## `packages/gas-sim`

- Confidence: HIGH. Depends on `@gas-sim/core` and `commander`; colors come from `node:util` `styleText`.
- Confidence: HIGH. Provides the `gas-sim` binary.

## `packages/create-gas-script`

- Confidence: HIGH. Provides the `create-gas-script` binary.
- Confidence: HIGH. Has no dependency on `@gas-sim/core`.

## Documentation vs Implementation Gaps

- Confidence: HIGH. The root README states that write operations are executed immediately via SyncBridge. This matches the current `Range`, `Sheet.clear`, `Sheet.appendRow`, `Sheet.deleteRows`, `Spreadsheet.insertSheet`, and `Spreadsheet.deleteSheet` implementations.
- Confidence: HIGH. The root `docs/architecture.md` still describes queued writes with end-of-execution flushing as the main SpreadsheetApp write model. That is no longer true for the implemented SpreadsheetApp service.
- Confidence: HIGH. The code still contains `OperationQueue` and `Runtime.execute()` still flushes it in `finally`, but normal SpreadsheetApp writes do not enqueue there anymore.
- Confidence: HIGH. The README and architecture documentation together create a split-brain description of write semantics. The code follows immediate-write semantics for the implemented service surface.
- Confidence: HIGH. The CLI package version is `0.4.0`, but `packages/gas-sim/src/cli.ts` hardcodes `.version('0.2.0')`.

## Unknowns

- Confidence: LOW. UNKNOWN whether the long-term intended architecture is to return to queued writes or to standardize on immediate writes.
- Confidence: MEDIUM. UNKNOWN whether the version mismatch in the CLI is accidental or deliberate legacy compatibility.
