# gas-sim Coding Standards

## Language and Packaging Standards

- Confidence: HIGH. Source code is written in TypeScript and built to CommonJS with `tsup`.
- Confidence: HIGH. Each package declares Node `>=24.0.0`.
- Confidence: HIGH. Packages are managed through npm workspaces.

## Structural Conventions

- Confidence: HIGH. Core logic is organized by responsibility: `runtime`, `services`, `auth`, `config`.
- Confidence: HIGH. Public package surfaces re-export from `src/index.ts` files.
- Confidence: HIGH. Tests are colocated with runtime and service code under `src/**/*.test.ts`, with additional manual E2E scripts under `packages/core/tests`.

## Runtime Design Conventions

- Confidence: HIGH. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are always injected into the VM at runtime and are not gated by project config.
- Confidence: HIGH. Optional services (e.g., `SpreadsheetApp`) are loaded only when declared in `gas.config.js.services`.
- Confidence: HIGH. Service methods exposed to user code are synchronous in signature.
- Confidence: HIGH. Runtime internals may be async, but async behavior is hidden behind `SyncExecutor` or `Runtime.execute()`.
- Confidence: HIGH. Caching is execution-scoped unless explicitly documented otherwise.
- Confidence: HIGH. Cache invalidation is explicit and colocated with mutating service methods.

## Sandbox Conventions

- Confidence: HIGH. The VM context is explicitly whitelisted instead of exposing Node globals and trying to block them afterward.
- Confidence: HIGH. The code favors helper factories such as `createLogger()` and `createSafeConsole()` to control sandbox behavior.

## Testing Standards Observed In Code

- Confidence: HIGH. Unit tests use the Node built-in test runner with `node:test` and `assert/strict`.
- Confidence: HIGH. External APIs are isolated in unit tests via a `MockSyncExecutor` pattern.
- Confidence: HIGH. Behavior-oriented tests exist for runtime fidelity, sandbox isolation, local libraries, caching, and service methods.
- Confidence: HIGH. Manual E2E scripts exist for plain JS mode and real spreadsheet integration.

## Error Handling Standards Observed In Code

- Confidence: HIGH. Errors are usually surfaced with explicit user-facing context, for example when worker files or credentials are missing.
- Confidence: HIGH. CLI commands catch top-level errors and exit with status `1`.
- Confidence: HIGH. Internal runtime methods usually throw generic `Error` instances rather than custom error types.

## Inconsistencies and Style Drift

- Confidence: HIGH. Some comments are stale and still describe queue-based writes in places where code now performs immediate writes.
- Confidence: HIGH. Package versioning is inconsistent in source metadata: `packages/gas-sim/package.json` is `0.4.0`, `packages/create-gas-script/package.json` is `0.2.0`, and `cli.ts` hardcodes version `0.2.0`.
- Confidence: HIGH. `Runtime.buildServices()` uses dynamic `require()` instead of static imports to avoid loading Google dependencies in plain JS mode. This is a deliberate pragmatic exception.

## Effective Contribution Guidance For AI Agents

- Confidence: HIGH. Treat the source code and tests as the authority; do not trust README or architecture prose for write semantics.
- Confidence: HIGH. Preserve synchronous public APIs.
- Confidence: HIGH. When changing spreadsheet mutations, also inspect `ValueCache`, sheet-data invalidation, and metadata invalidation paths.
- Confidence: HIGH. When changing auth behavior, inspect both `GoogleAuth.ts` and the sync bridge worker pathways because auth resolution is used from worker and child-process execution.
