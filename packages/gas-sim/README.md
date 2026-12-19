# gas-sim

**Local runtime designed to faithfully replicate Google Apps Script behavior.**

[![npm](https://img.shields.io/npm/v/gas-sim)](https://www.npmjs.com/package/gas-sim)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node: >=24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org)

---

## Overview
gas-sim executes Google Apps Script code locally against real Google APIs. User code is written exactly as it would appear in the GAS editor — synchronous, no `async/await`, no Node.js-specific adaptations.

- Core services are always available: `Logger`, `UrlFetchApp`.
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
| `~/.gas-sim/client_secret.json` | **Global** fallback |

## CLI Commands

### `gas-sim run <function>`

Execute a global function from the project.

```bash
npx gas-sim run main
npx gas-sim run main --dir ./my-project
```

### `gas-sim auth`

Authenticate with Google OAuth2.

```bash
npx gas-sim auth
npx gas-sim auth --status
```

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
