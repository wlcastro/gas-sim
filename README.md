# gas-sim

**Local runtime designed to faithfully replicate Google Apps Script behavior.**

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-orange.svg)
![Node: >=22](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Overview

gas-sim executes Google Apps Script code locally against real Google APIs. User code is written exactly as it would appear in the GAS editor — synchronous, no `async/await`, no Node.js-specific adaptations.

The runtime uses a `node:vm` sandbox with injected service stubs. Write operations are executed immediately via SyncBridge and cached locally so that reads after writes return the written value within the same execution. Read operations are resolved synchronously via a persistent `worker_thread` (with `SharedArrayBuffer` + `Atomics`) and cached for the duration of the execution. Three cache layers (cell values, spreadsheet metadata, full-sheet data) minimize redundant API calls. The result is a local execution model that preserves GAS's synchronous API surface with low latency.

## Why gas-sim?

- **Core services always available** — `Logger` and `UrlFetchApp` are injected into every runtime, even when `services: []`.
- **Optional service model** — `SpreadsheetApp` is only enabled when specified in `gas.config.js.services`.
- **GAS-compatible syntax** — code is identical to what runs in the Google Apps Script editor.
- **Synchronous API** — no `async/await` required from user code.
- **Real Google APIs** — operations affect real spreadsheets, not mocks.
- **Secure sandbox** — user code runs in an isolated VM without access to Node.js internals.
- **Multi-layer caching** — metadata, sheet data, and cell values are cached per-execution to minimize API calls.
- **Persistent worker** — `worker_threads` + `Atomics` keeps googleapis loaded across calls, avoiding per-call bootstrap overhead.

## Installation

```bash
npx create-gas-script my-project
cd my-project
npm install
```

This scaffolds a project with the following structure:

```
my-project/
├── package.json          # depends on gas-sim (latest)
├── gas.config.js
├── files/
│   └── Code.js
└── .gitignore
```

The generated `package.json` declares `"gas-sim": "latest"` as a dependency. This is intentional:

- Ensures the scaffolded project always resolves to the most recent published CLI.
- Avoids stale version pins in generated projects.
- Simplifies the initial developer experience.

After running `npm install`, the `gas-sim` CLI and its transitive dependency `@gas-sim/core` are available locally.

### Google Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (type: Desktop App).
3. Enable the **Google Sheets API**.
4. Download the credentials JSON.
5. Save it as `client_secret.json` in one of these locations:

| Location | Description |
|----------|-------------|
| `<project>/.gas-sim/client_secret.json` | **Project-local** (recommended for teams) |
| `~/.gas-sim/client_secret.json` | **Global** fallback |

gas-sim checks the project directory first and falls back to the global directory. The `.gas-sim/` folder is automatically added to `.gitignore` by `create-gas-script`.

## Quick Start

```bash
# 1. Scaffold
npx create-gas-script my-project
cd my-project
npm install

# 2. Authenticate
npx gas-sim auth

# 3. Edit files/Code.js
# 4. Run
npx gas-sim run main
```

Example `files/Code.js`:

```javascript
function main() {
  var ss = SpreadsheetApp.openById("YOUR_SPREADSHEET_ID");
  var sheet = ss.getActiveSheet();
  var range = sheet.getRange("A1");

  var value = range.getValue();
  Logger.log("Current value: " + value);

  range.setValue("Hello from gas-sim!");
}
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

Then in your code:

```javascript
function main() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getActiveSheet();
  Logger.log("Sheet name: " + sheet.getName());
}
```

This is equivalent to a container-bound script in GAS — a script created from within a spreadsheet.

## UrlFetchApp

The `UrlFetchApp` service is now supported as a synchronous, non-cached HTTP client. It uses `SyncExecutor` under the hood and performs a real network request on each call.

```js
function main() {
  const res = UrlFetchApp.fetch("https://example.com");
  Logger.log(res.getContentText());
}
```

- ✅ synchronous API (no `async/await` in user code)
- ✅ real HTTP request on each call
- ✅ no ValueCache usage (no result caching)
- ✅ supports `fetch(url)` and `fetch(url, params)` with options:
  - `method`: `'get' | 'post' | 'put' | 'delete'` (normalized uppercase)
  - `headers`: `Record<string, string>`
  - `payload`: string

### ⚠️ Network Behavior

- Each `UrlFetchApp.fetch()` executes a real HTTP request.
- No caching layer exists; repeated calls to the same URL are not deduplicated.
- Responses depend on external systems and can be non-deterministic.
- HTTP status codes 4xx/5xx are returned in `HTTPResponse.getResponseCode()` and do not throw.
- Network/system errors may throw.

## How It Works

gas-sim uses a dual strategy to reproduce GAS's synchronous execution model:

| Operation Type | Strategy | Mechanism |
|---------------|----------|----------|
| **Writes** (`setValue`) | Immediate + Cache | Executed via SyncExecutor immediately; value cached for subsequent reads. OperationQueue is secondary for flush only. |
| **Reads** (`getValue`) | Sync Bridge + Cache | Persistent `worker_thread` with `Atomics.wait`; cached per-execution |

## Execution Model

- **Writes are executed immediately** in runtime memory and captured in `ValueCache`.
- **`range.setValue(10); range.getValue();` returns `10` immediately**, no latency from queue semantics.
- **`OperationQueue` is an internal delivery path**, not the primary API for script behavior.
- **Read-after-write consistency** is guaranteed using cache in the same execution.
- **Synchronous user semantics**: user calls never need `async/await`.

Example:

```js
function main() {
  const ss = SpreadsheetApp.openById("SPREADSHEET_ID");
  const r = ss.getActiveSheet().getRange("A1");

  r.setValue(10);
  const value = r.getValue(); // returns 10
  Logger.log(value);
}
```

## ⚠️ No Transactional Guarantees

- CRITICAL: **No rollback**. If a value fails during delivery, prior writes may remain applied.
- Partial updates can occur in a single execution.
- Each write is executed independently via SyncExecutor at call time. OperationQueue flush may still occur, but it is not the primary write mechanism.
- The runtime is designed for GAS-like behavior, not atomic database transactions.

Three cache layers minimize API calls:

| Cache | What it caches | Shared across |
|-------|---------------|---------------|
| **ValueCache** | Cell values (read + write-through) | Same range within execution |
| **MetadataCache** | Spreadsheet structure (`spreadsheets.get`) | All `Spreadsheet` instances for same ID |
| **SheetDataCache** | Full-sheet values for `getLastRow`/`getLastColumn` | Unified fetch + pre-populates ValueCache |

User code runs in a `node:vm` sandbox with only GAS globals available (no `require`, `process`, `fs`). See [docs/architecture.md](docs/architecture.md) for the full execution model.

### Configuration

`gas.config.js`:

```javascript
module.exports = {
  // Path to script files (like GAS editor tabs)
  files: "./files",

  // Default entry function (null = specify at CLI)
  entry: null,

  // Enabled services
  services: ["SpreadsheetApp"],

  // Spreadsheet this project is bound to (optional)
  // Enables SpreadsheetApp.getActiveSpreadsheet()
  activeSpreadsheetId: "YOUR_SPREADSHEET_ID",

  // Local libraries (optional)
  // Keys = identifiers used in code (e.g., MyLib.fn())
  // Values = paths to library project directories
  libraries: {
    // "MyLib": "../my-library"
  },
};
```

## Local Libraries

gas-sim supports **local libraries** that mirror the GAS library system. A library is a separate project whose top-level functions and variables are exposed to the main script through a namespace identifier.

### Configuring Libraries

Add a `libraries` mapping to your `gas.config.js`:

```javascript
// gas.config.js
module.exports = {
  files: "./files",
  services: ["SpreadsheetApp"],
  libraries: {
    Utils: "../shared-utils",
    DateLib: "../../date_utils",
  },
};
```

Each key is a **valid JavaScript identifier** that becomes the namespace in your code. Each value is a **relative path** to the library's project directory.

### Library Structure

A library directory follows the same conventions as a main project:

```
shared-utils/
├── gas.config.js      # Optional — if present, its `files` path is used
└── files/
    ├── Helpers.js
    └── Formatters.js
```

If the library has its own `gas.config.js`, gas-sim reads its `files` property to locate source files. Otherwise, gas-sim looks for a `files/` subdirectory (or falls back to the root directory).

### Using Libraries in Code

Call library functions through their namespace identifier:

```javascript
// files/Code.js
function main() {
  var formatted = Utils.formatCurrency(1234.5);
  Logger.log(formatted);  // "$1,234.50"

  var today = DateLib.today();
  Logger.log(today);
}
```

### Library Behavior

| Property | Behavior |
|----------|----------|
| **Isolation** | Each library runs in its own VM context — it cannot access the main script's globals |
| **Shared services** | Libraries have full access to injected services (`SpreadsheetApp`, `Logger`, etc.) |
| **Shared Logger** | `Logger.log()` calls from libraries appear in the same log stream as the main script |
| **No `require`/`import`** | Libraries run in the same sandboxed environment — no Node.js internals |
| **Identifier validation** | Library identifiers must be valid JS identifiers (`MyLib` ✅, `my-lib` ❌) |

This behavior matches how GAS libraries work: isolated scope, shared services, namespace-based access.

## CLI Commands

| Command | Description |
|---------|-------------|
| `npx gas-sim run <function>` | Execute a global function |
| `npx gas-sim auth` | Authenticate with Google |
| `npx gas-sim auth --status` | Check auth status |

### Supported APIs (MVP)

#### SpreadsheetApp

| Method | Status |
|--------|--------|
| `SpreadsheetApp.openById(id)` | ✅ |
| `SpreadsheetApp.getActiveSpreadsheet()` | ✅ |
| `Spreadsheet.getActiveSheet()` | ✅ |
| `Spreadsheet.getSheetByName(name)` | ✅ |
| `Sheet.getRange(a1)` | ✅ |
| `Sheet.getRange(row, col, ...)` | ✅ |
| `Range.getValue()` | ✅ |
| `Range.getValues()` | ✅ |
| `Range.setValue(value)` | ✅ |
| `Range.setValues(values)` | ✅ |

#### Logger

| Method | Status |
|--------|--------|
| `Logger.log(message)` | ✅ |
| `Logger.getLog()` | ✅ |
| `Logger.clear()` | ✅ |

`Logger.log()` captures output during execution. All logs are displayed after the function completes:

```
--- Logs ---
Starting...
Value: 42
Done!
--- End Logs ---
```

#### Plain JS Mode

If no services are configured, gas-sim runs as a pure JavaScript executor — no Google credentials required:

```javascript
// gas.config.js
module.exports = {
  files: "./files",
  entry: null,
  services: [],  // no services → pure JS mode
};
```

## Stability

This project is **experimental**. It is under active development and not yet suitable for production use.

- APIs and CLI behavior may change between releases without prior deprecation.
- Error messages and edge-case handling are not yet comprehensive.

gas-sim is intended for early adopters, contributors, and developers interested in exploring local GAS execution. Feedback and contributions are welcome.

## Monorepo Structure

This repository is an **npm workspaces** monorepo. The three packages are published independently to npm:

```
gas-sim/                        # Repository root (private, not published)
├── packages/
│   ├── core/                   # @gas-sim/core — Runtime engine (library)
│   │   ├── src/
│   │   │   ├── runtime/        # VM, queue, sync bridge
│   │   │   ├── services/       # GAS service implementations
│   │   │   ├── auth/           # OAuth2
│   │   │   └── config/         # Config loader
│   │   └── package.json
│   ├── gas-sim/                # gas-sim — CLI (binary)
│   │   ├── src/
│   │   │   ├── cli.ts          # Entry point (bin: gas-sim)
│   │   │   └── commands/       # run, auth
│   │   └── package.json
│   └── create-gas-script/      # create-gas-script — Scaffolding (binary)
│       ├── src/
│       │   └── index.ts        # Entry point (bin: create-gas-script)
│       └── package.json
├── docs/
├── examples/
└── README.md
```

### Published Packages

| Package | npm Name | Purpose | Exposes CLI? |
|---------|----------|---------|--------------|
| `packages/core` | `@gas-sim/core` | Runtime engine, services, auth | No |
| `packages/gas-sim` | `gas-sim` | CLI (`gas-sim run`, `gas-sim auth`) | Yes |
| `packages/create-gas-script` | `create-gas-script` | Project scaffolding | Yes |

### Dependency Graph

```
create-gas-script  (no runtime deps on core)
gas-sim  →  @gas-sim/core
```

- **`gas-sim`** depends on `@gas-sim/core` for the runtime engine.
- **`create-gas-script`** is standalone — it only generates project files and does not depend on `@gas-sim/core`.
- The **root `package.json`** is `private: true` and is never published. It exists solely to orchestrate workspaces during development.

### Versioning

All three packages currently share the same version (`0.4.0`), but they are versioned independently. When making a breaking change to `@gas-sim/core`, bump its version and update the dependency in `gas-sim` accordingly.

## Development

```bash
# Install all workspace dependencies
npm install

# Build all packages
npm run build

# Run tests
npm test

# Run example
cd examples/hello-sheets
npx gas-sim run main
```

## Testing the Published Experience Locally

You can simulate the full `npx` experience without publishing to npm by using `npm pack` and `npm link`.

### Option A: Using `npm pack`

```bash
# 1. Build all packages
npm run build

# 2. Pack each package into a tarball
cd packages/core && npm pack && cd ../..
cd packages/gas-sim && npm pack && cd ../..
cd packages/create-gas-script && npm pack && cd ../..

# 3. Create a test project using the local tarball
node packages/create-gas-script/dist/index.js my-test-project

# 4. In the test project, install from local tarballs
cd my-test-project
npm install ../packages/gas-sim/gas-sim-0.2.0.tgz \
            ../packages/core/gas-sim-core-0.2.0.tgz

# 5. Run
npx gas-sim run main
```

### Option B: Using `npm link`

```bash
# 1. Build all packages
npm run build

# 2. Link packages globally
cd packages/core && npm link && cd ../..
cd packages/gas-sim && npm link && npm link @gas-sim/core && cd ../..
cd packages/create-gas-script && npm link && cd ../..

# 3. Scaffold and run
npx create-gas-script my-test-project
cd my-test-project
npm link gas-sim
npx gas-sim run main
```

### Publishing Order

When publishing to npm for the first time (or after a `@gas-sim/core` version bump):

1. `npm publish` — `@gas-sim/core` (other packages depend on it)
2. `npm publish` — `gas-sim`
3. `npm publish` — `create-gas-script`

## Roadmap

- [x] SpreadsheetApp (MVP)
- [x] SpreadsheetApp.getActiveSpreadsheet()
- [x] Logger.log() support
- [x] Plain JS mode (no auth)
- [x] Write-through cache (GAS fidelity)
- [x] Operation deduplication
- [x] Local Libraries
- [x] worker_threads sync bridge (performance)
- [x] Metadata cache (runtime-level, shared across instances)
- [x] Sheet data cache (unified getLastRow/getLastColumn fetch)
- [ ] GmailApp
- [ ] DriveApp
- [ ] Triggers (time-based, event-based)
- [ ] WebApp (doGet/doPost)
- [ ] Plugin system

## License

MIT
