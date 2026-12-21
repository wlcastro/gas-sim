# gas-sim

**Local runtime designed to faithfully replicate Google Apps Script behavior.**

[![npm](https://img.shields.io/npm/v/gas-sim)](https://www.npmjs.com/package/gas-sim)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node: >=24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org)

---

## Overview
gas-sim executes Google Apps Script code locally against real Google APIs. User code is written exactly as it would appear in the GAS editor — synchronous, no `async/await`, no Node.js-specific adaptations.

- Core services are always available: `Logger`, `UrlFetchApp`, `Session`, `Utilities`.
- Optional services are config-driven: `SpreadsheetApp` only when included in `services`.
- `services: []` runs in plain JS mode with core services still available.

## Installation

```bash
npx create-gas-script my-project
cd my-project
npm install
```

Or install globally:

```bash
npm install -g gas-sim
```

## Quick Start

```bash
# 1. Scaffold a project
npx create-gas-script my-project
cd my-project
npm install

# 2. Authenticate with Google
npx gas-sim auth

# 3. Edit files/Code.js, then run
npx gas-sim run main
```

### Google Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (type: Desktop App).
3. Enable the **Google Sheets API**.
4. Download the credentials JSON.
5. Save it as `client_secret.json` in one of these locations:

| Location | Description |
|----------|-------------|
| `<project>/.gas-sim/client_secret.json` | **Project-local** (recommended) |
| `~/.gas-sim/client_secret.json` | **Global** fallback (`$GAS_SIM_HOME/client_secret.json` when set) |

## CLI Commands

### `gas-sim run <function>`

Execute a global function from the project.

```bash
npx gas-sim run main
npx gas-sim run main --dir ./my-project
npx gas-sim run main --log-style rail
```

| Option | Description |
|--------|-------------|
| `-d, --dir <path>` | Project directory (default: the current directory) |
| `--log-style <style>` | Execution log style: `box`, `lines`, `bar`, `rail` or `plain` |

The function's return value and the run time are printed after the log. The command exits with status 1 when the run fails.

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

### `gas-sim auth`

Authenticate with Google OAuth2.

```bash
npx gas-sim auth
npx gas-sim auth --status
```

The token is saved outside the project, one file per OAuth client: `~/.gas-sim/credentials/<client_id>.json`, readable by you only. Set `GAS_SIM_HOME` to use another folder than `~/.gas-sim`; in a devcontainer or Docker, point it at a persistent volume so the token survives rebuilds. `--status` prints the client secret in use and the token path it checked.

## How It Works

- **VM Sandbox** — user code runs inside `node:vm`, isolated from Node.js internals.
- **Sync Bridge** — synchronous GAS calls are translated to async Google API operations via `execFileSync`.
- **Immediate writes** — each `setValue()`/`setValues()` is sent to Google Sheets when it is called; writes are not batched yet.
- **Value Cache** — reads-after-writes return consistent values within a single run.

## Part of the gas-sim monorepo

This package is part of the [gas-sim](https://github.com/wlcastro/gas-sim) monorepo:

| Package | Description |
|---------|-------------|
| [@gas-sim/core](https://www.npmjs.com/package/@gas-sim/core) | Runtime engine |
| **gas-sim** | CLI (this package) |
| [create-gas-script](https://www.npmjs.com/package/create-gas-script) | Project scaffolder |

## License

[MIT](LICENSE)
