# gas-sim

> Local runtime 100% faithful to Google Apps Script

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**gas-sim** lets you write and run Google Apps Script code locally, connected to real Google APIs. Your code is identical to what you'd write in the GAS editor — no `async/await`, no adaptations.

## Features

- **100% GAS-compatible syntax** — write code exactly as in the Google Apps Script editor
- **Synchronous API** — no `async/await` required
- **Real Google APIs** — operations affect real spreadsheets
- **Secure sandbox** — user code runs in an isolated VM
- **Operation batching** — writes are queued and flushed efficiently

## Quick Start

### 1. Create a project

```bash
npx create-gas-script my_project
cd my_project
```

This creates:

```
my_project/
├── gas.config.js
├── files/
│   └── Code.js
└── .gitignore
```

### 2. Set up Google credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
2. Create an **OAuth 2.0 Client ID** (type: Desktop App)
3. Enable the **Google Sheets API**
4. Download the credentials JSON
5. Save it as `client_secret.json` in one of these locations:

| Location | Description |
|----------|-------------|
| `<project>/.gas-sim/client_secret.json` | **Project-local** (recommended for teams) |
| `~/.gas-sim/client_secret.json` | **Global** fallback |

gas-sim checks the project directory first and falls back to the global directory. The `.gas-sim/` folder is automatically added to `.gitignore` by `create-gas-script`.

### 3. Authenticate

```bash
npx gas-sim auth
```

### 4. Write your code

Edit `files/Code.js`:

```javascript
function main() {
  var ss = SpreadsheetApp.openById("YOUR_SPREADSHEET_ID");
  var sheet = ss.getActiveSheet();
  var range = sheet.getRange("A1");

  // Read
  var value = range.getValue();
  Logger.log("Current value: " + value);

  // Write
  range.setValue("Hello from gas-sim!");
}
```

### 5. Run

```bash
npx gas-sim run main
```

## How It Works

gas-sim uses a dual strategy to simulate GAS's synchronous behavior:

| Operation Type | Strategy | Mechanism |
|---------------|----------|-----------|
| **Writes** (`setValue`) | Operation Queue | Enqueued during execution, batched and flushed after |
| **Reads** (`getValue`) | Sync Bridge | `execFileSync` child process for synchronous API calls |

User code runs in a `node:vm` sandbox with only GAS globals available (no `require`, `process`, `fs`).

## Configuration

`gas.config.js`:

```javascript
module.exports = {
  // Path to script files (like GAS editor tabs)
  files: "./files",

  // Default entry function (null = specify at CLI)
  entry: null,

  // Enabled services
  services: ["SpreadsheetApp"],
};
```

## CLI Commands

| Command | Description |
|---------|-------------|
| `gas-sim run <function>` | Execute a global function |
| `gas-sim auth` | Authenticate with Google |
| `gas-sim auth --status` | Check auth status |

## Supported APIs (MVP)

### SpreadsheetApp

| Method | Status |
|--------|--------|
| `SpreadsheetApp.openById(id)` | ✅ |
| `Spreadsheet.getActiveSheet()` | ✅ |
| `Spreadsheet.getSheetByName(name)` | ✅ |
| `Sheet.getRange(a1)` | ✅ |
| `Sheet.getRange(row, col, ...)` | ✅ |
| `Range.getValue()` | ✅ |
| `Range.getValues()` | ✅ |
| `Range.setValue(value)` | ✅ |
| `Range.setValues(values)` | ✅ |

### Logger

| Method | Status |
|--------|--------|
| `Logger.log(message)` | ✅ |
| `Logger.getLog()` | ✅ |
| `Logger.clear()` | ✅ |

`Logger.log()` captures output during execution. All logs are displayed in the terminal after the function completes:

```javascript
function main() {
  Logger.log("Starting...");
  Logger.log("Value: " + 42);
  Logger.log("Done!");
}
```

```
--- Logs ---
Starting...
Value: 42
Done!
--- End Logs ---
```

### Plain JS Mode

If no services are configured, gas-sim runs as a pure JavaScript executor — no Google credentials required:

```javascript
// gas.config.js
module.exports = {
  files: "./files",
  entry: null,
  services: [],  // no services → pure JS mode
};
```

This is useful for testing logic, utilities, or any code that doesn't interact with Google APIs.

## Project Structure

```
gas-sim/
├── packages/
│   ├── core/                  # Runtime engine
│   │   ├── runtime/           # VM, queue, sync bridge
│   │   ├── services/          # GAS service implementations
│   │   ├── auth/              # OAuth2
│   │   └── config/            # Config loader
│   ├── gas-sim/               # CLI
│   └── create-gas-script/     # Scaffolding
├── docs/
├── examples/
└── README.md
```

## Development

```bash
# Install dependencies
npm install

# Build all packages
npm run build

# Run example
cd examples/hello-sheets
npx gas-sim run main
```

## Roadmap

- [x] SpreadsheetApp (MVP)
- [x] Logger.log() support
- [x] Plain JS mode (no auth)
- [x] Write-through cache (GAS fidelity)
- [x] Operation deduplication
- [ ] GmailApp
- [ ] DriveApp
- [ ] Triggers (time-based, event-based)
- [ ] WebApp (doGet/doPost)
- [ ] Plugin system
- [ ] worker_threads sync bridge (performance)

## License

MIT
