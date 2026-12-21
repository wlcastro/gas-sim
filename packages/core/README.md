# @gas-sim/core

> Core runtime engine for [gas-sim](https://github.com/wlcastro/gas-sim) — the low-level VM sandbox, sync bridge, and service stubs that power the gas-sim CLI.

[![npm](https://img.shields.io/npm/v/@gas-sim/core)](https://www.npmjs.com/package/@gas-sim/core)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node: >=24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org)

---

## Overview

`@gas-sim/core` is the runtime engine behind **gas-sim**. It provides:

- **VM Sandbox** (`node:vm`) — runs user code in an isolated context without access to Node.js internals.
- **Sync Bridge** — translates synchronous GAS-style API calls into real asynchronous Google API operations. Uses a persistent `worker_thread` with `SharedArrayBuffer` + `Atomics` by default (falls back to `execFileSync` child processes).
- **Service model** — core services `Logger`, `UrlFetchApp`, `Session` and `Utilities` are always injected. `SpreadsheetApp` is optional and config-driven (`services: ['SpreadsheetApp']`).
- **Immediate writes** — each `setValue()`/`setValues()` is one Google Sheets API call, made when it is called. Writes are not batched yet; the `OperationQueue` and its end-of-execution flush exist, but no service enqueues to it.
- **Value Cache** — ensures reads-after-writes return consistent values within a single execution.
- **Metadata Cache** — caches spreadsheet structure (`spreadsheets.get`) at the Runtime level, shared across all `Spreadsheet` instances for the same ID.
- **Sheet Data Cache** — unifies `getLastRow()`/`getLastColumn()` into a single API call and pre-populates the ValueCache for subsequent `getValues()`.
- **Service Stubs** — implements `SpreadsheetApp`, `Logger`, and other GAS globals.

## Installation

```bash
npm install @gas-sim/core
```

> **Note:** Most users should install the [`gas-sim`](https://www.npmjs.com/package/gas-sim) CLI instead.
> This package is the underlying engine and is intended for programmatic use or building custom tooling on top of the gas-sim runtime.

## Usage

```js
const { Runtime } = require('@gas-sim/core');

const runtime = new Runtime(undefined, './my-gas-project');
const result = await runtime.execute('./my-gas-project', 'myFunction');

console.log(result.returnValue);
console.log(`Execution time: ${result.executionTimeMs}ms`);
console.log('Logs:', result.logs);
```

### Container-Bound Scripts (Active Spreadsheet)

To use `SpreadsheetApp.getActiveSpreadsheet()`, set `activeSpreadsheetId` in `gas.config.js`:

```javascript
// gas.config.js
module.exports = {
  files: "./files",
  services: ["SpreadsheetApp"],
  activeSpreadsheetId: "YOUR_SPREADSHEET_ID",
};
```

Then in user code:

```javascript
function main() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getActiveSheet();
  Logger.log("Sheet name: " + sheet.getName());
}
```

When `activeSpreadsheetId` is set, `SpreadsheetApp.getActiveSpreadsheet()` returns a `Spreadsheet` object bound to that ID. When omitted, calling `getActiveSpreadsheet()` throws an error — matching GAS behavior for standalone scripts.

## Key Concepts

### GasConfig vs ExecutionContext

`@gas-sim/core` separates **project configuration** from **execution-scoped bindings**:

| Concept | Interface | Purpose | Source |
|---------|-----------|---------|--------|
| **GasConfig** | `GasConfig` | Describes project structure: files, services, libraries | `gas.config.js` |
| **ExecutionContext** | `ExecutionContext` | Describes bindings for a single execution: active spreadsheet | Constructed by `Runtime.execute()` |

This separation is intentional:

- **GasConfig is declarative** — it says "this project uses SpreadsheetApp and is bound to spreadsheet X."
- **ExecutionContext is operational** — it says "this execution's active spreadsheet is X."

Today the mapping is 1:1 (context reads from config). In the future, the same config may produce different contexts depending on how execution is triggered (e.g., CLI overrides, trigger metadata, user identity).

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

Service factories (e.g., `createSpreadsheetAppFactory`) receive the `ExecutionContext`, not the raw config. This ensures execution-scoped isolation: each `execute()` call constructs a fresh context, with no global state or leakage between executions.

### ExecutionContext Lifecycle

1. `Runtime.execute()` loads `GasConfig` from disk.
2. Constructs a fresh `ExecutionContext` from config values.
3. Passes `ExecutionContext` to service factories.
4. Service factories close over the context (e.g., `getActiveSpreadsheet()` reads from it).
5. User code accesses execution bindings through service methods.
6. The `ExecutionContext` is scoped to the `execute()` call — discarded after execution completes.

## Public API

### Exported Classes & Functions

```typescript
// Runtime — main orchestrator
import { Runtime } from '@gas-sim/core';

// Infrastructure
import { OperationQueue } from '@gas-sim/core';
import { ExecSyncBridge } from '@gas-sim/core';
import { WorkerSyncBridge } from '@gas-sim/core';
import { loadConfig } from '@gas-sim/core';

// Auth
import {
  getAuthClient,
  authorize,
  isAuthenticated,
  getCredentialsPath,
  getClientSecretPath,
  findClientSecretPath,
  loadClientSecret,
  ClientSecretError,
} from '@gas-sim/core';
```

### Exported Types

```typescript
import type {
  GasConfig,
  ExecutionContext,
  ExecutionResult,
  Operation,
  SyncOperation,
  SyncExecutor,
  StoredCredentials,
  OAuthClientConfig,
} from '@gas-sim/core';
```

### GasConfig

```typescript
interface GasConfig {
  files: string;                         // Path to files directory
  entry: string | null;                  // Entry function name (null = CLI-specified)
  services: string[];                    // Services to enable (e.g., ["SpreadsheetApp"])
  libraries?: Record<string, string>;    // Local libraries { identifier: path }
  activeSpreadsheetId?: string;          // Bound spreadsheet ID (optional)
  logStyle?: LogStyle;                   // How `gas-sim run` draws the log (optional)
}

type LogStyle = 'box' | 'lines' | 'bar' | 'rail' | 'plain';   // valid values: LOG_STYLES
```

### ExecutionContext

```typescript
interface ExecutionContext {
  activeSpreadsheetId?: string;          // Spreadsheet bound to this execution
}
```

### ExecutionResult

```typescript
interface ExecutionResult {
  returnValue: unknown;                  // Return value from user function
  operationsFlushed: number;             // Operations flushed from OperationQueue (0 for SpreadsheetApp writes, which are immediate)
  executionTimeMs: number;               // Execution time in milliseconds
  logs: string[];                        // Logs as strings ("[console.warn] ..." for console)
  logEntries: LogEntry[];                // The execution log, with time and level
}

interface LogEntry {
  time: Date;                            // When the script wrote it
  level: 'Info' | 'Warning' | 'Error';   // Logger.log, console.log/info: Info; console.warn: Warning; console.error: Error
  message: string;                       // Without any [console] prefix
}
```

`runtime.getLogEntries()` returns the same entries, and still works after `execute()` throws, so a caller can show what the script logged before the error. Each execution starts with an empty execution log. `Logger.clear()` empties `logs` and `Logger.getLog()`, but not `logEntries`, like the GAS execution log.

## Development

Unit tests live next to the code (`src/**/*.test.ts`) and never call Google APIs:

```bash
npm test
```

The `e2e/` and `bench/` folders hold manual scripts. The plain JS check needs no credentials; the others run against a real spreadsheet you own and need `npx gas-sim auth` first:

```bash
npm run e2e:plain                                    # plain JS mode, no Google APIs
SPREADSHEET_ID=<your-id> npm run e2e:spreadsheet     # full SpreadsheetApp flow
npm run bench                                        # sync bridge spawn overhead
SPREADSHEET_ID=<your-id> npm run bench:google        # read latency against Google
```

Use a throwaway spreadsheet: these scripts write to it.

## Part of the gas-sim monorepo

This package is part of the [gas-sim](https://github.com/wlcastro/gas-sim) monorepo:

| Package | Description |
|---------|-------------|
| **@gas-sim/core** | Runtime engine (this package) |
| [gas-sim](https://www.npmjs.com/package/gas-sim) | CLI for running GAS code locally |
| [create-gas-script](https://www.npmjs.com/package/create-gas-script) | Project scaffolder |

See [docs/architecture.md](https://github.com/wlcastro/gas-sim/blob/main/docs/architecture.md) for the full execution model, sandbox design, and extensibility guide.

## License

[MIT](LICENSE)
