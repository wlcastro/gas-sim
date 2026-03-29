# create-gas-script

> Scaffold a new Google Apps Script project for [gas-sim](https://github.com/wlcastro/gas-sim).

[![npm](https://img.shields.io/npm/v/create-gas-script)](https://www.npmjs.com/package/create-gas-script)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node: >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)

---

## Usage

```bash
npx create-gas-script my-project
```

By default, the scaffolded `gas.config.js` enables `SpreadsheetApp`, but the runtime will always provide core services (`Logger`, `UrlFetchApp`) even if you set `services: []`.

`create-gas-script` also adds `.gas-sim/` to `.gitignore` to keep OAuth client secrets and tokens out of source control.

This creates the following project structure:

```
my-project/
├── package.json          # depends on gas-sim (latest)
├── gas.config.js         # gas-sim configuration
├── files/
│   └── Code.js           # your GAS code goes here
└── .gitignore
```

## Next Steps

```bash
cd my-project
npm install               # Install gas-sim CLI + runtime
npx gas-sim auth          # Authenticate with Google
npx gas-sim run main      # Run your function
```

Edit `files/Code.js` to write your Google Apps Script code — identical syntax to the GAS editor.

## Part of the gas-sim monorepo

This package is part of the [gas-sim](https://github.com/wlcastro/gas-sim) monorepo:

| Package | Description |
|---------|-------------|
| [@gas-sim/core](https://www.npmjs.com/package/@gas-sim/core) | Runtime engine |
| [gas-sim](https://www.npmjs.com/package/gas-sim) | CLI for running GAS code locally |
| **create-gas-script** | Project scaffolder (this package) |

## License

[MIT](LICENSE)
