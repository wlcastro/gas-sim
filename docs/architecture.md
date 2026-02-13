# gas-sim Architecture

## Overview

gas-sim is a local runtime that faithfully replicates the Google Apps Script (GAS) execution environment. It allows developers to write and run GAS-compatible code locally, connected to real Google APIs.

## Core Principles

1. **100% GAS Fidelity** — User code must be identical to what runs in the GAS editor
2. **Synchronous API** — No `async/await` required from the user
3. **Real Google APIs** — Operations affect real Google Sheets (not mocked)
4. **Secure Sandbox** — User code runs in an isolated VM without Node.js access

## Execution Flow

```
npx gas-sim run main
        │
        ▼
┌─────────────────────────┐
│ 1. Load gas.config.js   │
│ 2. Load files/*.js      │
│ 3. Build VM context     │
│    (inject services)    │
│ 4. Execute function     │
│    in vm.createContext   │
│ 5. Flush operation      │
│    queue (writes)       │
│ 6. Return result        │
└─────────────────────────┘
```

## Synchronous Execution Strategy

### Problem
Google APIs in Node.js are asynchronous, but GAS executes everything synchronously.

### Solution: Dual Strategy

#### Writes (Operation Queue)
Write operations like `setValue()` don't execute immediately. They enqueue an operation:

```
Range.setValue("Hello") → OperationQueue.enqueue(op)
```

After the user function completes, the runtime calls `OperationQueue.flush()`, which processes all writes in batch via the Google Sheets API.

**Benefits:**
- Synchronous from user's perspective (immediate return)
- Efficient batching (groups by spreadsheetId)
- Mirrors GAS behavior (GAS also batches writes)

#### Reads (SyncBridge)
Read operations like `getValue()` need to return actual data synchronously. The `SyncBridge` uses `execFileSync` to spawn a child process:

```
Range.getValue()
  → SyncBridge.execute(operation)
    → execFileSync(worker.js, operation)
      → async Google API call
      → return result via stdout
    → parse JSON result
  → return value to user code
```

**Interface abstraction (`SyncExecutor`):**
```typescript
interface SyncExecutor {
  execute<T>(operation: SyncOperation): T;
}
```

The `ExecSyncBridge` implements this interface. Future implementations can swap to `worker_threads + Atomics.wait()` for better performance without changing any other code.

## VM Sandbox Security

The VM context does NOT expose:
- `require` / `import`
- `process`
- `fs`, `path`, `child_process`
- `__dirname`, `__filename`
- `global`, `globalThis`

Only whitelisted globals are available (JSON, Math, Date, etc.), plus injected GAS services.

## Package Structure

| Package | Purpose |
|---------|---------|
| `@gas-sim/core` | Runtime engine, services, auth |
| `gas-sim` | CLI (`gas-sim run`, `gas-sim auth`) |
| `create-gas-script` | Project scaffolding |

## Adding New Services

To add a new GAS service (e.g., GmailApp):

1. Create `packages/core/src/services/GmailApp/`
2. Implement the service classes
3. Create a factory function
4. Register in `Runtime.buildServices()`
5. Add handler in `sync-bridge-worker.ts` (for reads)
6. Add handler in `executor.ts` (for writes)
