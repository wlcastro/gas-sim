# @gas-sim/core

> Core runtime engine for [gas-sim](https://github.com/wlcastro/gas-sim) — the low-level VM sandbox, sync bridge, and service stubs that power the gas-sim CLI.

[![npm](https://img.shields.io/npm/v/@gas-sim/core)](https://www.npmjs.com/package/@gas-sim/core)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node: >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)

---

## Overview

`@gas-sim/core` is the runtime engine behind **gas-sim**. It provides:

- **VM Sandbox** (`node:vm`) — runs user code in an isolated context without access to Node.js internals.
- **Sync Bridge** — translates synchronous GAS-style API calls into real asynchronous Google API operations using `execFileSync` child processes.
- **Operation Queue** — batches write operations and flushes them after execution.
- **Value Cache** — ensures reads-after-writes return consistent values within a single execution.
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

const runtime = new Runtime({ projectDir: './my-gas-project' });
await runtime.execute('myFunction');
```

## Part of the gas-sim monorepo

This package is part of the [gas-sim](https://github.com/wlcastro/gas-sim) monorepo:

| Package | Description |
|---------|-------------|
| **@gas-sim/core** | Runtime engine (this package) |
| [gas-sim](https://www.npmjs.com/package/gas-sim) | CLI for running GAS code locally |
| [create-gas-script](https://www.npmjs.com/package/create-gas-script) | Project scaffolder |

## License

[MIT](LICENSE)
