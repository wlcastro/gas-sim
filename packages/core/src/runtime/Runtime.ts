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

import { types } from 'node:util';
import type {
  ExecutionContext,
  ExecutionResult,
  GasConfig,
  LogEntry,
  LogLevel,
  Operation,
  SyncExecutor,
} from '../types';
import { OperationQueue } from './OperationQueue';
import { ValueCache } from './ValueCache';
import { ExecSyncBridge } from './SyncBridge';
import { WorkerSyncBridge } from './WorkerSyncBridge';
import { loadUserFiles, loadPlaygroundFiles, buildContext, loadLibraryCode, buildLibraryNamespace } from './ContextBuilder';
import { runInVm } from './VmRunner';
import { loadConfig, resolveLibraries } from '../config/ConfigLoader';
import { resolveScriptTimeZone } from '../config/timeZone';
import { loadProjectManifest } from '../config/manifest';
import { applyProcessTimeZone } from './processTimeZone';
import { createSessionFactory } from '../services/Session/Session';
import { createUtilitiesFactory } from '../services/Utilities/Utilities';

/**
 * Normalize a value thrown by user code into an Error of this realm.
 *
 * Errors thrown inside the VM sandbox belong to the sandbox realm, so
 * `instanceof Error` is false for them. Wrapping them with
 * `new Error(String(err))` would drop the original type and the stack
 * that points at the user's script. Instead, rebuild them with the
 * matching host constructor and keep the original name, message and
 * stack.
 */
function toHostError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }

  if (types.isNativeError(err)) {
    const { name, message, stack } = err as Error;
    const HostCtor = (globalThis as Record<string, unknown>)[name];
    const hostError =
      typeof HostCtor === 'function' && HostCtor.prototype instanceof Error
        ? new (HostCtor as ErrorConstructor)(message, { cause: err })
        : new Error(message, { cause: err });
    hostError.name = name;
    hostError.stack = stack;
    return hostError;
  }

  return new Error(String(err));
}

export class Runtime {
  readonly operationQueue: OperationQueue;
  readonly valueCache: ValueCache;
  readonly syncExecutor: SyncExecutor;
  private logs: string[] = [];
  private logEntries: LogEntry[] = [];
  private projectDir?: string;

  /**
   * Runtime-level metadata cache keyed by spreadsheetId.
   * Shared across all Spreadsheet instances so that multiple
   * calls to openById(sameId) reuse the same metadata.
   * Lifetime: one execution cycle (cleared after flush).
   */
  private readonly metadataCache = new Map<string, unknown>();

  /**
   * Runtime-level sheet data cache keyed by "spreadsheetId:'SheetName'".
   * Stores the full-sheet values fetched via spreadsheets.values.get.
   * Shared across getLastRow/getLastColumn/getValues calls.
   * Lifetime: one execution cycle (cleared after flush).
   * Invalidated on any write/clear/append/delete to the sheet.
   */
  private readonly sheetDataCache = new Map<string, unknown[][]>();

  constructor(syncExecutor?: SyncExecutor, projectDir?: string) {
    this.operationQueue = new OperationQueue();
    this.valueCache = new ValueCache();
    this.projectDir = projectDir;
    this.syncExecutor = syncExecutor ?? Runtime.createDefaultExecutor(projectDir);
  }

  /**
   * Create the default SyncExecutor.
   * Uses WorkerSyncBridge (persistent worker_thread) when the compiled
   * worker file is available. Falls back to ExecSyncBridge (execFileSync)
   * if the worker file is not found.
   */
  private static createDefaultExecutor(projectDir?: string): SyncExecutor {
    try {
      return new WorkerSyncBridge(projectDir);
    } catch {
      // Worker file not found — fall back to ExecSyncBridge
      return new ExecSyncBridge(projectDir);
    }
  }

  // === Metadata cache (OPT-1) ===

  /**
   * Get cached spreadsheet metadata.
   * Returns undefined on cache miss.
   */
  getCachedMetadata(spreadsheetId: string): unknown | undefined {
    return this.metadataCache.get(spreadsheetId);
  }

  /**
   * Store spreadsheet metadata in the runtime cache.
   */
  setCachedMetadata(spreadsheetId: string, metadata: unknown): void {
    this.metadataCache.set(spreadsheetId, metadata);
  }

  /**
   * Invalidate cached metadata for a spreadsheet.
   * Called after structural mutations (insertSheet, deleteSheet).
   */
  invalidateMetadata(spreadsheetId: string): void {
    this.metadataCache.delete(spreadsheetId);
  }

  // === Sheet data cache (OPT-2) ===

  /**
   * Build the cache key for full-sheet data.
   */
  private static sheetDataKey(spreadsheetId: string, sheetName: string): string {
    return `${spreadsheetId}:'${sheetName}'`;
  }

  /**
   * Get cached full-sheet data.
   * Returns undefined on cache miss.
   */
  getCachedSheetData(spreadsheetId: string, sheetName: string): unknown[][] | undefined {
    return this.sheetDataCache.get(Runtime.sheetDataKey(spreadsheetId, sheetName));
  }

  /**
   * Store full-sheet data in the runtime cache.
   */
  setCachedSheetData(spreadsheetId: string, sheetName: string, data: unknown[][]): void {
    this.sheetDataCache.set(Runtime.sheetDataKey(spreadsheetId, sheetName), data);
  }

  /**
   * Invalidate cached sheet data for a specific sheet.
   * Called after writes, clears, appends, or row deletions.
   */
  invalidateSheetData(spreadsheetId: string, sheetName: string): void {
    this.sheetDataCache.delete(Runtime.sheetDataKey(spreadsheetId, sheetName));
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
    this.logEntries = [];

    // 1. Load configuration
    const config = loadConfig(projectDir);

    // 2. Run in the script's time zone, as GAS does: gas.config.js,
    //    then files/appsscript.json, then the fallback. The process TZ
    //    is restored when the execution ends, even when it throws.
    const { timeZone } = resolveScriptTimeZone(config, loadProjectManifest(config, projectDir));
    const restoreTimeZone = applyProcessTimeZone(timeZone);
    try {
      return await this.executeInScriptTimeZone(projectDir, functionName, config, timeZone, startTime);
    } finally {
      restoreTimeZone();
    }
  }

  /** Steps of {@link execute} that run in the script's time zone. */
  private async executeInScriptTimeZone(
    projectDir: string,
    functionName: string,
    config: GasConfig,
    timeZone: string,
    startTime: number
  ): Promise<ExecutionResult> {
    // 3. Construct execution context from config
    //    ExecutionContext is the execution-scoped binding—separate
    //    from GasConfig which describes project structure.
    //    Future: CLI overrides and trigger metadata will feed into
    //    this object without touching GasConfig.
    const executionContext: ExecutionContext = {
      activeSpreadsheetId: config.activeSpreadsheetId ?? undefined,
    };

    // 4. Build services based on config + execution context
    const services = this.buildServices(config, executionContext, timeZone);

    // 5. Load local libraries (each in its own isolated context)
    const libraries: Record<string, Record<string, unknown>> = {};
    for (const [identifier, lib] of Object.entries(resolveLibraries(config))) {
      const libSourceCode = loadLibraryCode(identifier, lib.path, projectDir);
      libraries[identifier] = buildLibraryNamespace(
        this,
        services,
        identifier,
        libSourceCode
      );
    }

    // 6. Build VM context (with services + libraries)
    const context = buildContext(this, services, libraries);

    // 7. Load user code, then the playground (same global scope)
    const userFiles = [
      ...loadUserFiles(config, projectDir),
      ...loadPlaygroundFiles(config, projectDir),
    ];

    // 8. Execute the function in the sandbox
    //    Flush ALWAYS happens (try/finally) — GAS applies pending
    //    writes even when user code throws an error.
    let returnValue: unknown;
    let userError: Error | null = null;

    try {
      ({ returnValue } = runInVm(userFiles, context, functionName));
    } catch (err) {
      userError = toHostError(err);
    }

    // 9. Flush operation queue (execute all pending writes)
    //    This runs even when user code threw — matching GAS behavior.
    let operationsFlushed = 0;
    try {
      if (this.operationQueue.length > 0) {
        const { executeOperationBatch } = await import(
          '../services/SpreadsheetApp/executor'
        );
        operationsFlushed = await this.operationQueue.flush(
          (ops: Operation[]) => executeOperationBatch(ops, projectDir)
        );
      }
    } finally {
      // Always clear caches at end of execution
      this.valueCache.clear();
      this.metadataCache.clear();
      this.sheetDataCache.clear();

      // Terminate persistent worker if using WorkerSyncBridge
      if (this.syncExecutor instanceof WorkerSyncBridge) {
        await this.syncExecutor.terminate();
      }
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
      logEntries: this.getLogEntries(),
    };
  }

  /**
   * Core vs optional service model.
   *
   * Core services are always available, independent of config.services.
   * Optional services are loaded only when declared in config.services.
   *
   * In realtime GAS, Logger, UrlFetchApp, Session and Utilities are available by default.
   */
  private static readonly CORE_SERVICES = ['Logger', 'UrlFetchApp', 'Session', 'Utilities'];
  private static readonly OPTIONAL_SERVICES = ['SpreadsheetApp'];

  /**
   * Build service factories based on the enabled services in config.
   */
  private buildServices(
    config: GasConfig,
    executionContext: ExecutionContext,
    timeZone: string
  ): Record<string, unknown> {
    const services: Record<string, unknown> = {};

    // Core services are always available.
    // Logger is built into the VM context via ContextBuilder.createLogger().
    {
      const { createUrlFetchAppFactory } = require(
        '../services/UrlFetchApp/UrlFetchApp'
      );
      services.UrlFetchApp = createUrlFetchAppFactory(this, executionContext);
      services.Session = createSessionFactory(timeZone);
      services.Utilities = createUtilitiesFactory();
    }

    // Optional services are loaded based on project config.
    for (const serviceName of config.services) {
      switch (serviceName) {
        case 'SpreadsheetApp': {
          const { createSpreadsheetAppFactory } = require(
            '../services/SpreadsheetApp/SpreadsheetApp'
          );
          services.SpreadsheetApp = createSpreadsheetAppFactory(
            this,
            executionContext
          );
          break;
        }
        case 'UrlFetchApp':
        case 'Session':
        case 'Utilities': {
          // Core services are already loaded.
          break;
        }
        case 'Logger': {
          // Logger is core and built-in; no extra factory needed.
          break;
        }
        default:
          console.warn(`[gas-sim] Unknown service: ${serviceName}`);
      }
    }

    return services;
  }

  // === Log management ===

  /**
   * Record a log message.
   *
   * @param message - The message, as the user wrote it
   * @param level - Execution log level (default `Info`)
   * @param tag - Source shown as a prefix in `logs`, e.g. `console.warn`
   */
  addLog(message: string, level: LogLevel = 'Info', tag?: string): void {
    this.logs.push(tag ? `[${tag}] ${message}` : message);
    this.logEntries.push({ time: new Date(), level, message });
  }

  /**
   * The execution log of the current (or last) execution.
   *
   * Also available after `execute()` throws, so callers can show the
   * entries written before the error, as the GAS execution log does.
   * Unlike `logs`, `Logger.clear()` does not remove entries: in GAS it
   * clears `Logger.getLog()` but not the execution log.
   */
  getLogEntries(): LogEntry[] {
    return this.logEntries.map((entry) => ({ ...entry }));
  }

  getLogs(): string[] {
    return [...this.logs];
  }

  clearLogs(): void {
    this.logs = [];
  }
}
