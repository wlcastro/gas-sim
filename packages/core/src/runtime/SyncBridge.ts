// ============================================================
// SyncBridge — Synchronous execution of async API calls
// ============================================================
// Implements the SyncExecutor interface using execFileSync.
// This allows user code to call methods like getValue() and
// get a result back synchronously, even though the underlying
// Google API call is async.
//
// How it works:
// 1. Serializes the operation to JSON
// 2. Spawns a child process that runs sync-bridge-worker.ts
// 3. The worker loads credentials, makes the async API call,
//    and prints the result to stdout
// 4. execFileSync blocks until the worker completes
// 5. The result is parsed and returned synchronously
//
// Future improvement: Replace with worker_threads + Atomics
// for better performance (avoids process spawn per read).
// ============================================================

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { SyncExecutor, SyncOperation } from '../types';

/**
 * SyncBridge implementation using execFileSync.
 * Each synchronous read spawns a child process.
 */
export class ExecSyncBridge implements SyncExecutor {
  private readonly workerPath: string;
  private readonly projectDir?: string;

  constructor(projectDir?: string) {
    this.projectDir = projectDir;

    // Resolve the compiled worker path.
    // With tsup named entries, the worker lands at dist/sync-bridge-worker.js
    // (same dir as index.js), so path.join(__dirname, '...') works in all
    // install modes: npm pack, npm publish, npm link.
    const candidate = path.join(__dirname, 'sync-bridge-worker.js');

    if (fs.existsSync(candidate)) {
      this.workerPath = candidate;
    } else {
      // Running from src/runtime/ via tsx — resolve to dist/ of the package
      const devCandidate = path.resolve(
        __dirname,
        '../../dist/sync-bridge-worker.js'
      );
      if (!fs.existsSync(devCandidate)) {
        throw new Error(
          `SyncBridge worker not found. Run "npm run build" in @gas-sim/core first.\n` +
          `  Looked at: ${candidate}\n` +
          `  Also at:   ${devCandidate}`
        );
      }
      this.workerPath = devCandidate;
    }
  }

  /**
   * Execute a synchronous read operation by delegating to a child process.
   */
  execute<T = unknown>(operation: SyncOperation): T {
    try {
      const serialized = JSON.stringify(operation);

      // Pass projectDir as argv[3] so the worker can do local-first
      // client_secret.json lookup
      const args = [this.workerPath, serialized];
      if (this.projectDir) {
        args.push(this.projectDir);
      }

      const result = execFileSync(process.execPath, args, {
        encoding: 'utf8',
        // Timeout after 30 seconds to prevent hanging
        timeout: 30_000,
        // Don't inherit stdio — we capture stdout for the result
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          // Signal to the worker that it's running as a sync bridge
          GAS_SIM_SYNC_BRIDGE: '1',
        },
      });

      const parsed = JSON.parse(result.trim());

      if (parsed.error) {
        throw new Error(`SyncBridge error: ${parsed.error}`);
      }

      return parsed.data as T;
    } catch (error: unknown) {
      if (error instanceof Error) {
        // Re-throw with context
        throw new Error(
          `SyncBridge failed for ${operation.service}.${operation.method}: ${error.message}`
        );
      }
      throw error;
    }
  }
}
