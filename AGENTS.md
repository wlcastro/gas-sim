# AGENTS.md

Guidance for AI coding agents (Claude Code, GitHub Copilot, Codex and others) working on gas-sim. Human contributors should start with [CONTRIBUTING.md](CONTRIBUTING.md); everything there applies to agents too.

## What this project is

gas-sim is a local runtime that runs Google Apps Script code against real Google APIs while keeping GAS's synchronous API. It is an npm workspaces monorepo with three packages: `@gas-sim/core` (runtime), `gas-sim` (CLI) and `create-gas-script` (scaffolding).

## Commands

```bash
npm ci          # install
npm run build   # build all packages
npm test        # unit tests (node:test, no Google API calls)
npm run lint    # ESLint
```

Run build, test and lint before proposing a change.

## Rules that must not be broken

- User-facing GAS APIs stay synchronous. Async work is hidden behind the sync executor.
- Core services (`Logger`, `UrlFetchApp`) are always injected; optional services (`SpreadsheetApp`) only when listed in `gas.config.js`.
- The VM sandbox is an explicit whitelist. Never expose Node.js globals to user code.
- All runtime caches are scoped to one execution and cleared at its end.
- Treat source code and tests as the authority over prose docs.
- Follow the commit and branch conventions in CONTRIBUTING.md; one concern per commit.

## Detailed context

The files in [.agents/context](.agents/context) hold the detailed rules. Read the ones relevant to the task:

| File | Covers |
|------|--------|
| [project-overview.md](.agents/context/project-overview.md) | Scope, guarantees and current product focus |
| [invariants.md](.agents/context/invariants.md) | Safety, sandboxing and API semantics that must hold |
| [architecture.md](.agents/context/architecture.md) | Execution flow and actual write model, at code level |
| [api-contracts.md](.agents/context/api-contracts.md) | Public API contracts |
| [business-rules.md](.agents/context/business-rules.md) | Behavioral rules |
| [data-model.md](.agents/context/data-model.md) | Data structures |
| [coding-standards.md](.agents/context/coding-standards.md) | Code and test conventions |
| [anti-patterns.md](.agents/context/anti-patterns.md) | What to avoid |
| [git-conventions.md](.agents/context/git-conventions.md) | Commit, branch and PR rules, with agent-specific enforcement |
| [release-process.md](.agents/context/release-process.md) | Step-by-step npm release: changesets, staged trusted publishing, approval, recovery |
| [decision-log.md](.agents/context/decision-log.md) | Past decisions |
| [glossary.md](.agents/context/glossary.md) | Terms |

The human-facing design references are [docs/architecture.md](docs/architecture.md), [docs/service-model.md](docs/service-model.md) and the ADRs in [docs/adr](docs/adr).
