// ============================================================
// WorkerSyncBridge — Persistent worker SyncExecutor (OPT-3)
// ============================================================
// Implements SyncExecutor using a long-lived worker_thread.
// The worker loads googleapis and auth ONCE, avoiding the
// ~400ms bootstrap cost per call that ExecSyncBridge incurs.
//
// Synchronization protocol:
//   Commands:  Main → Worker via worker.postMessage (parentPort)
//   Responses: Worker → Main via MessageChannel (port2 → port1)
//   Blocking:  SharedArrayBuffer + Atomics.wait/notify
//
// Flow per execute() call:
//   1. Main posts { id, op, sab } via worker.postMessage()
//   2. Main blocks with Atomics.wait(sab, 0, 0)
//   3. Worker processes op, posts result on responsePort (port2)
//   4. Worker does Atomics.store(sab, 0, 1) + Atomics.notify(sab, 0)
//   5. Main wakes, reads result via receiveMessageOnPort(port1)
//
// Lifecycle:
//   - Worker created lazily on first execute() call
//   - Terminated explicitly via terminate() or at end of Runtime
//   - Falls back to ExecSyncBridge if worker path not found
// ============================================================

import {
  Worker,
  MessageChannel,
  receiveMessageOnPort,
} from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import type { SyncExecutor, SyncOperation } from '../types';

interface WorkerResponse {
  id: number;
  data?: unknown;
  error?: string;
}

export class WorkerSyncBridge implements SyncExecutor {
  private worker: Worker | null = null;
  private readonly workerPath: string;
  private readonly projectDir?: string;
  private messageId = 0;

  /**
   * port1 stays on main thread — we read responses from it.
   * port2 is transferred to the worker — it posts responses on it.
   */
  private channel: MessageChannel | null = null;

  constructor(projectDir?: string) {
    this.projectDir = projectDir;

    // Resolve the compiled worker path
    const candidate = path.join(__dirname, 'worker-thread.js');
    if (fs.existsSync(candidate)) {
      this.workerPath = candidate;
    } else {
      // Running from src/runtime/ via tsx
      const devCandidate = path.resolve(
        __dirname,
        '../../dist/worker-thread.js'
      );
      if (!fs.existsSync(devCandidate)) {
        throw new Error(
          `WorkerSyncBridge worker not found. Run "npm run build" in @gas-sim/core first.\n` +
          `  Looked at: ${candidate}\n` +
          `  Also at:   ${devCandidate}`
        );
      }
      this.workerPath = devCandidate;
    }
  }

  /**
   * Boot the worker thread if not already running.
   */
  private ensureWorker(): void {
    if (this.worker) return;

    this.channel = new MessageChannel();

    this.worker = new Worker(this.workerPath, {
      workerData: { responsePort: this.channel.port2 },
      transferList: [this.channel.port2],
    });

    // Unref worker so it doesn't prevent process exit
    this.worker.unref();

    // Handle worker errors
    this.worker.on('error', (err) => {
      console.error('[gas-sim] WorkerSyncBridge worker error:', err.message);
    });
  }

  /**
   * Execute a synchronous operation by delegating to the persistent worker.
   * Blocks the main thread until the worker responds.
   */
  execute<T = unknown>(operation: SyncOperation): T {
    this.ensureWorker();

    if (!this.worker || !this.channel) {
      throw new Error('WorkerSyncBridge: worker failed to start');
    }

    const id = this.messageId++;
    const sab = new SharedArrayBuffer(4);
    const lock = new Int32Array(sab);
    Atomics.store(lock, 0, 0);

    // Send command to worker via parentPort
    this.worker.postMessage({
      id,
      op: operation,
      sab,
      projectDir: this.projectDir,
    });

    // Block until worker signals completion (timeout: 30s)
    const waitResult = Atomics.wait(lock, 0, 0, 30_000);
    if (waitResult === 'timed-out') {
      throw new Error(
        `WorkerSyncBridge timed out for ${operation.service}.${operation.method}`
      );
    }

    // Read result from port1 (worker posted on port2)
    const msg = receiveMessageOnPort(this.channel.port1);
    if (!msg) {
      throw new Error(
        `WorkerSyncBridge: no response received for ${operation.service}.${operation.method}`
      );
    }

    const response = msg.message as WorkerResponse;

    if (response.error) {
      throw new Error(`WorkerSyncBridge error: ${response.error}`);
    }

    return response.data as T;
  }

  /**
   * Terminate the worker thread.
   * Should be called when the Runtime is done executing.
   */
  async terminate(): Promise<void> {
    if (this.channel) {
      this.channel.port1.close();
      this.channel = null;
    }
    if (this.worker) {
      await this.worker.terminate();
      this.worker = null;
      this.messageId = 0;
    }
  }
}
