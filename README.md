# gas-sim

**Local runtime designed to faithfully replicate Google Apps Script behavior.**

[![CI](https://github.com/wlcastro/gas-sim/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/wlcastro/gas-sim/actions/workflows/ci.yml)
![Stability: Experimental](https://img.shields.io/badge/stability-experimental-orange.svg)
![Node: >=24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Overview

gas-sim executes Google Apps Script code locally against real Google APIs. User code is written exactly as it would appear in the GAS editor — synchronous, no `async/await`, no Node.js-specific adaptations.

The runtime uses a `node:vm` sandbox with injected service stubs. Write operations are executed immediately via SyncBridge and cached locally so that reads after writes return the written value within the same execution. Read operations are resolved synchronously via a persistent `worker_thread` (with `SharedArrayBuffer` + `Atomics`) and cached for the duration of the execution. Three cache layers (cell values, spreadsheet metadata, full-sheet data) minimize redundant API calls. The result is a local execution model that preserves GAS's synchronous API surface with low latency.

## Why gas-sim?

- **Core services always available** — `Logger`, `UrlFetchApp`, `Session` and `Utilities` are injected into every runtime, even when `services: []`.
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
| `~/.gas-sim/client_secret.json` | **Global** fallback (`$GAS_SIM_HOME/client_secret.json` when set) |

gas-sim checks the project directory first and falls back to the global directory. The `.gas-sim/` folder is automatically added to `.gitignore` by `create-gas-script`.

### Where tokens are saved

`npx gas-sim auth` saves the token in the **gas-sim home**, never in the project, one file per OAuth client:

```
~/.gas-sim/credentials/<client_id>.json
```

The `client_id` comes from the `client_secret.json` in use, so projects with different OAuth clients keep separate tokens. Token files are readable by you only (mode `0600`). Tokens saved by earlier versions in `~/.gas-sim/credentials.json` keep working until the next refresh or `gas-sim auth` writes the per-client file.

Set `GAS_SIM_HOME` to use another folder instead of `~/.gas-sim`, for the global `client_secret.json` and for tokens. `npx gas-sim auth --status` prints the client secret in use and the token path it checked.

#### Devcontainers and Docker

In a container, `$HOME` is usually lost on rebuild while the project folder is kept, so the token disappears. Keep it on a volume outside the project and point `GAS_SIM_HOME` at it, for example in `devcontainer.json`:

```jsonc
"mounts": ["source=gas-sim-home,target=/gas-sim-home,type=volume"],
"containerEnv": { "GAS_SIM_HOME": "/gas-sim-home" }
```

or with Docker: `docker run -v gas-sim-home:/gas-sim-home -e GAS_SIM_HOME=/gas-sim-home ...`. Run `npx gas-sim auth` once in the container. Do not point `GAS_SIM_HOME` inside the project: the token would travel with commits, images and archives of it (ADR-004).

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

## Session and the script time zone

`Session` is always available. The script runs in the `timeZone` of `gas.config.js`, as in Apps Script: `Session.getScriptTimeZone()` returns it, and `Date` and Intl inside the script use it for local time (`getHours()`, `getTimezoneOffset()`, `toString()`, `new Date(2026, 0, 15)`).

```javascript
function showZone() {
  Logger.log(Session.getScriptTimeZone());     // "America/Sao_Paulo"
  Logger.log(new Date().getTimezoneOffset());  // 180
}
```

- Without `timeZone` in `gas.config.js`, the run uses the `timeZone` of `files/appsscript.json`, when the project keeps one there (see [An Existing appsscript.json](#an-existing-appsscriptjson)). Without either, it uses `Etc/GMT`, the same fallback as `gas-sim build`, and prints a warning.
- `timeZone` must be an IANA name such as `America/Sao_Paulo`; offsets such as `+03:00` are rejected.
- `Session.getActiveUserLocale()` returns the machine's locale, such as `pt_BR`. Locale-dependent output (`toLocaleString()`, the zone name in `toString()`) also follows the machine, where Apps Script uses the user's locale.
- `getActiveUser()`, `getEffectiveUser()` and `getTemporaryActiveUserKey()` are not implemented yet and throw.
- The time zone is set on the Node process for the length of the run. When you embed `@gas-sim/core`, do not run two executions with different zones at the same time in one process.

## Utilities.formatDate

`Utilities` is always available. `formatDate` gives the same text as Apps Script: Java `SimpleDateFormat` patterns, English names whatever the locale, and Java's zone names.

```javascript
function stamp() {
  var d = new Date('2026-07-04T23:59:59Z');
  Logger.log(Utilities.formatDate(d, 'Europe/London', "yyyy-MM-dd'T'HH:mm z"));  // "2026-07-05T00:59 BST"
  Logger.log(Utilities.formatDate(d, Session.getScriptTimeZone(), 'EEEE, MMMM d'));
}
```

- An unknown time zone falls back to GMT without an error, as in Apps Script. Zone IDs are case-sensitive, and Java's short IDs work (`EST` is a fixed -05:00, `PST`, `IST`).
- `z` prints Java's abbreviation (`EST`, `BST`, `CEST`, `IST`) or `GMT-03:00` where Java has none; `zzzz` prints the long name.
- Errors use Apps Script's messages, in English, or in Portuguese when the machine locale is `pt`.
- Limitations: dates before 1582-10-15 use the Gregorian calendar, where Java switches to the Julian one. Zone names that Java builds from the current rules (`GMT-03:00`) use the offset at the date instead, which only differs for old dates in a zone whose offset has since changed. `SystemV/*` zone IDs fall back to GMT.
- The other `Utilities` methods are not implemented yet and throw.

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

  // Local-only scripts, loaded after files/ (optional, no default)
  // See "Playground" below
  // playground: "./playground",

  // Default entry function (null = specify at CLI)
  entry: null,

  // Enabled services
  services: ["SpreadsheetApp"],

  // Spreadsheet this project is bound to (optional)
  // Enables SpreadsheetApp.getActiveSpreadsheet()
  activeSpreadsheetId: "YOUR_SPREADSHEET_ID",

  // Time zone of the script, used by run and written to appsscript.json by build (optional)
  timeZone: "America/Sao_Paulo",

  // Local libraries (optional)
  // Keys = identifiers used in code (e.g., MyLib.fn())
  // Values = paths to library project directories, or
  // { path, scriptId, version } to also name the published library
  libraries: {
    // "MyLib": "../my-library"
  },
};
```

## Playground

When you build a library, `files/` should hold only the library. Scripts that exist only to try it out belong somewhere else. Point `playground` at a folder for them:

```javascript
// gas.config.js
module.exports = {
  files: "./files",
  playground: "./playground",
  services: [],
};
```

```
my-library/
├── gas.config.js
├── files/            # the library: what goes to Apps Script
│   └── Lib.js
└── playground/       # local only
    └── try.js
```

The playground's `.js` files run after `files/`, in the same global scope, so they can call every function of the project, private ones (ending in `_`) included:

```javascript
// playground/try.js
function tryAdd() {
  Logger.log(add(2, 3));
}
```

```bash
npx gas-sim run tryAdd
```

| Property | Behavior |
|----------|----------|
| **Opt-in** | Nothing is loaded unless `playground` is set. A `test/` folder with your own unit tests is never picked up |
| **Scope** | Same global scope as `files/`, loaded after it, in alphabetical order |
| **Stack traces** | Playground files are named by their project path, e.g. `playground/try.js:2` |
| **Not part of the project** | When the project is used as a local library, its playground is not loaded |
| **Separate folders** | The playground and `files/` must not contain each other. An empty playground is allowed |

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

### Naming the Published Library

An entry can also be an object that names the Apps Script library the code uses once it runs in GAS. These are the fields of the `dependencies.libraries` entry of `appsscript.json`:

```javascript
libraries: {
  Utils: "../shared-utils",          // path only
  DateLib: {
    path: "../../date_utils",        // what gas-sim run loads
    scriptId: "1AbCdEf...",          // script ID of the published library
    version: 3,                      // a version number or "stable"
    developmentMode: false,          // optional: true uses the library's current code
  },
},
```

| Field | Rules |
|-------|-------|
| `path` | Required. Relative path to the library's project directory |
| `scriptId` | Optional. Non-empty string |
| `version` | Required with `scriptId`. A positive integer (number or string) or `"stable"` |
| `developmentMode` | Optional, `true` or `false`. Needs `scriptId`. When `true`, Apps Script ignores `version` |

`gas-sim run` only reads `path`. Unknown keys are rejected, so a typo such as `scriptID` fails with a clear error.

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
| **Private functions** | Functions whose name ends in `_` are private: `MyLib.helper_` is `undefined` in your script, but the library's own code can call it |
| **Shared services** | Libraries have full access to injected services (`SpreadsheetApp`, `Logger`, etc.) |
| **Shared Logger** | `Logger.log()` calls from libraries appear in the same log stream as the main script |
| **No `require`/`import`** | Libraries run in the same sandboxed environment — no Node.js internals |
| **Identifier validation** | Library identifiers must be valid JS identifiers (`MyLib` ✅, `my-lib` ❌) |

This behavior matches how GAS libraries work: isolated scope, shared services, namespace-based access.

## Exporting to Apps Script

`gas-sim build` writes the project as an Apps Script project, ready to paste into the editor or to push with [clasp](https://github.com/google/clasp):

```bash
npx gas-sim build            # writes to dist/
npx gas-sim build --out out  # another folder, relative to the project
```

```
dist/
├── appsscript.json
├── Code.gs            # from files/Code.js
├── Sidebar.html       # from files/Sidebar.html
└── utils/date.gs      # from files/utils/date.js
```

* Every `.js` file of `files` becomes a `.gs` file with the same path. Every `.html` file (HtmlService templates, sidebars, dialogs) is copied as it is. Any other file is left out with a warning, since Apps Script projects only hold scripts, HTML and `appsscript.json`. The playground is left out.
* `appsscript.json` gets `timeZone` from `gas.config.js` (or `Etc/GMT`, with a warning), `runtimeVersion: "V8"` and `exceptionLogging: "STACKDRIVER"`. When `files/` already holds an `appsscript.json`, the build starts from it instead (see below).
* Each library becomes a `dependencies.libraries` entry. A library needs `scriptId` and `version` (see [Naming the Published Library](#naming-the-published-library)); without them the build stops with an error.
* The output folder is replaced on every build. gas-sim only replaces a folder that is empty or holds an earlier build (`appsscript.json`), and never the project folder or one that overlaps `files` or the playground.
* gas-sim runs files in alphabetical order, while Apps Script follows the project's file list. Keep top-level code from depending on another file's top-level code.

### An Existing appsscript.json

Projects deployed with clasp often keep a hand-written `appsscript.json` in `files/` (clasp's `rootDir`). gas-sim reads it:

* `gas-sim build` uses it as the base of the manifest it writes. Every key gas-sim does not manage, such as `oauthScopes`, `webapp`, `executionApi`, `urlFetchWhitelist`, `addOns` or `dependencies.enabledAdvancedServices`, is kept as written.
* `timeZone`: `gas.config.js` wins when it has one, otherwise the manifest's is used, by both `run` and `build`. When both are set and differ, `build` stops with an error and `run` warns and uses the one in `gas.config.js`.
* Libraries are matched by identifier (`userSymbol`). A library in both places must name the same `scriptId`, `version` and `developmentMode`, or `build` stops with an error. A path-only entry in `gas.config.js` takes its `scriptId` and `version` from the manifest. A library only in the manifest is kept in the build, but `run` cannot load it without a `path`, so both commands warn.
* `run` warns about advanced services listed in the manifest, which gas-sim does not simulate.

### Sending the Build to Apps Script

`gas-sim build` only writes files. There are two ways to get them into an Apps Script project.

#### In the Apps Script editor (copy and paste)

Good for a first try or a small project.

1. Open the project at [script.google.com](https://script.google.com), or create one. For a script bound to a spreadsheet, open the sheet and choose **Extensions → Apps Script**.
2. In **Project Settings** (gear icon), check **Show "appsscript.json" manifest file in editor**.
3. Replace the content of `appsscript.json` with `dist/appsscript.json`.
4. For each `.gs` file in `dist/`, create a script file with the same name, without the extension (`Code`, or `utils/date` for `dist/utils/date.gs`), and paste its content. Delete files the build does not have.
5. Save. If the code uses a library, the editor lists it under **Libraries** because of the manifest.

Files run in the order the editor lists them. Create them in the order your top-level code needs.

#### With clasp

Better when you send changes often. [clasp](https://github.com/google/clasp) is Google's CLI for Apps Script projects.

1. Install it and enable the Apps Script API for your account at [script.google.com/home/usersettings](https://script.google.com/home/usersettings):
   ```bash
   npm install -g @google/clasp
   ```
2. Sign in. clasp's default OAuth client will be disabled on March 1st, 2027, so sign in with your own. The "Desktop app" client you made for gas-sim works, once the Apps Script API and the Google Drive API are enabled in its Google Cloud project:
   ```bash
   clasp login --creds ~/.gas-sim/client_secret.json
   ```
3. Link the project folder to a script, with `dist` as clasp's root folder. Run it in the project folder, so `.clasp.json` is written there and not inside `dist/`, which every build replaces. Pick one:
   ```bash
   clasp clone-script <scriptId> --rootDir dist                  # an existing script
   clasp create-script --title "My project" --rootDir dist       # a new standalone script
   clasp create-script --title "My project" --parentId <spreadsheetId> --rootDir dist  # a new script bound to a sheet
   ```
4. Build and push:
   ```bash
   npx gas-sim build
   clasp push
   ```

`clasp push` replaces every file of the online project with the content of `dist/`. Commit `.clasp.json` only if everyone who pushes should target the same script.

## CLI Commands

| Command | Description |
|---------|-------------|
| `npx gas-sim run <function>` | Execute a global function |
| `npx gas-sim run <function> --log-style <style>` | Execute it with another [log style](#log-styles) |
| `npx gas-sim build` | Write the project as Apps Script files to `dist/` ([details](#exporting-to-apps-script)) |
| `npx gas-sim build --out <dir>` | Write them to another folder, relative to the project |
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

`Logger.log()` and `console` capture output during execution. The logs are displayed after the function completes, in the [execution log](#execution-log).

#### Execution log

`gas-sim run` shows the run like the GAS editor's *Execution log*: a `Notice` when it starts, every `Logger` and `console` entry with its time and level, then `Execution completed` or the error with one `function @ File.js:line` line per user frame.

| Call | Level |
|------|-------|
| `Logger.log()`, `console.log()`, `console.info()` | `Info` |
| `console.warn()` | `Warning` |
| `console.error()`, an uncaught error | `Error` |

Entries written before an error are kept, as in GAS. Each level has its own color: `Notice` blue, `Info` the terminal's default, `Warning` orange and `Error` red.

##### Log styles

The log can be drawn in five styles. They share the same columns and colors and differ only in the frame:

| Style | Look |
|-------|------|
| `box` | Full box around every entry (default) |
| `lines` | Horizontal separators between entries |
| `bar` | Colored bar on `Notice`, `Warning` and `Error` lines |
| `rail` | Vertical rail with one `◇` marker per entry |
| `plain` | No frame and no color, one entry per line |

```
┌──────────────────────────────────────────────────────────────┐
│ 22:40:02  Notice   Execution started                         │
├──────────────────────────────────────────────────────────────┤
│ 22:40:02  Info     Updated A1 with: Hello from gas-sim!      │
├──────────────────────────────────────────────────────────────┤
│ 22:40:03  Error    ReferenceError: range is not defined      │
│                    myFunction  @  Code.js:4                  │
└──────────────────────────────────────────────────────────────┘
```

The framed styles wrap long messages to the terminal width (up to 110 columns). `plain` never wraps, so a long message stays on one line that can be copied or searched whole.

Pick a style, from the strongest setting to the weakest:

1. `--log-style <style>` on the command line: `npx gas-sim run main --log-style rail`
2. The `GAS_SIM_LOG_STYLE` environment variable, to keep a personal choice on your machine
3. `plain`, automatically, when the output is not a terminal (a file, a pipe or CI)
4. `logStyle` in `gas.config.js`, as the project's default
5. `box`

An unknown style name stops the run with an error that lists the valid ones. `NO_COLOR` turns colors off in any style.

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

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up the development environment, run the tests and open a pull request. Please also read the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security issue, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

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
- [x] Session.getScriptTimeZone() and the script time zone
- [x] Utilities.formatDate()
- [ ] GmailApp
- [ ] DriveApp
- [ ] Triggers (time-based, event-based)
- [ ] WebApp (doGet/doPost)
- [ ] Plugin system

## License

[MIT](LICENSE)
