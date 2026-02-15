// ============================================================
// Runtime — Main orchestrator for gas-sim execution
// ============================================================
// Coordinates the full lifecycle:
//   1. Load config
//   2. Build context with services
//   3. Load user code
//   4. Execute function in VM sandbox
//   5. Flush operation queue (batch writes)
//   6. Return result
// ============================================================

import type {
  ExecutionContext,
  ExecutionResult,
  GasConfig,
  Operation,
  SyncExecutor,
} from '../types';
import { OperationQueue } from './OperationQueue';
import { ValueCache } from './ValueCache';
import { ExecSyncBridge } from './SyncBridge';
import { loadUserCode, buildContext, loadLibraryCode, buildLibraryNamespace } from './ContextBuilder';
import { runInVm } from './VmRunner';
import { loadConfig } from '../config/ConfigLoader';

export class Runtime {
  readonly operationQueue: OperationQueue;
  readonly valueCache: ValueCache;
  readonly syncExecutor: SyncExecutor;
  private logs: string[] = [];
  private projectDir?: string;

  constructor(syncExecutor?: SyncExecutor, projectDir?: string) {
    this.operationQueue = new OperationQueue();
    this.valueCache = new ValueCache();
    this.projectDir = projectDir;
    this.syncExecutor = syncExecutor ?? new ExecSyncBridge(projectDir);
  }

  /**
   * Execute a user function from the project.
   *
   * GAS fidelity: flush always happens, even when user code throws.
   * This matches GAS behavior where writes applied to the in-memory
   * model are sent to the server before the error is reported.
   *
   * @param projectDir - Absolute path to the user's project directory
   * @param functionName - Name of the global function to execute
   * @returns Execution result with return value, logs, and stats
   */
  async execute(
    projectDir: string,
    functionName: string
  ): Promise<ExecutionResult> {
    const startTime = Date.now();

    // 1. Load configuration
    const config = loadConfig(projectDir);

    // 2. Construct execution context from config
    //    ExecutionContext is the execution-scoped binding—separate
    //    from GasConfig which describes project structure.
    //    Future: CLI overrides and trigger metadata will feed into
    //    this object without touching GasConfig.
    const executionContext: ExecutionContext = {
      activeSpreadsheetId: config.activeSpreadsheetId ?? undefined,
    };

    // 3. Build services based on config + execution context
    const services = this.buildServices(config, executionContext);

    // 4. Load local libraries (each in its own isolated context)
    const libraries: Record<string, Record<string, unknown>> = {};
    if (config.libraries && Object.keys(config.libraries).length > 0) {
      for (const [identifier, libPath] of Object.entries(config.libraries)) {
        const libSourceCode = loadLibraryCode(identifier, libPath, projectDir);
        libraries[identifier] = buildLibraryNamespace(
          this,
          services,
          identifier,
          libSourceCode
        );
      }
    }

    // 5. Build VM context (with services + libraries)
    const context = buildContext(this, services, libraries);

    // 6. Load user code
    const sourceCode = loadUserCode(config, projectDir);

    // 7. Execute the function in the sandbox
    //    Flush ALWAYS happens (try/finally) — GAS applies pending
    //    writes even when user code throws an error.
    let returnValue: unknown;
    let userError: Error | null = null;

    try {
      ({ returnValue } = runInVm(sourceCode, context, functionName));
    } catch (err) {
      userError = err instanceof Error ? err : new Error(String(err));
    }

    // 8. Flush operation queue (execute all pending writes)
    //    This runs even when user code threw — matching GAS behavior.
    let operationsFlushed = 0;
    try {
      if (this.operationQueue.length > 0) {
        const { executeOperationBatch } = await import(
          '../services/SpreadsheetApp/executor'
        );
        operationsFlushed = await this.operationQueue.flush(
          (ops: Operation[]) => executeOperationBatch(ops)
        );
      }
    } finally {
      // Always clear the value cache at end of execution
      this.valueCache.clear();
    }

    const executionTimeMs = Date.now() - startTime;

    // Re-throw user error after flush is complete
    if (userError) {
      throw userError;
    }

    return {
      returnValue,
      operationsFlushed,
      executionTimeMs,
      logs: [...this.logs],
    };
  }

  /**
   * Build service factories based on the enabled services in config.
   */
  private buildServices(
    config: GasConfig,
    executionContext: ExecutionContext
  ): Record<string, unknown> {
    const services: Record<string, unknown> = {};

    if (config.services.length === 0) {
      // Plain JS mode — no services, no auth required
      return services;
    }

    for (const serviceName of config.services) {
      switch (serviceName) {
        case 'SpreadsheetApp': {
          // Dynamic require to avoid loading googleapis when not needed
          const { createSpreadsheetAppFactory } = require(
            '../services/SpreadsheetApp/SpreadsheetApp'
          );
          services.SpreadsheetApp = createSpreadsheetAppFactory(
            this,
            executionContext
          );
          break;
        }
        // Future services will be added here:
        // case 'GmailApp': ...
        // case 'DriveApp': ...
        default:
          console.warn(`[gas-sim] Unknown service: ${serviceName}`);
      }
    }

    return services;
  }

  // === Log management ===

  addLog(message: string): void {
    this.logs.push(message);
  }

  getLogs(): string[] {
    return [...this.logs];
  }

  clearLogs(): void {
    this.logs = [];
  }
}
