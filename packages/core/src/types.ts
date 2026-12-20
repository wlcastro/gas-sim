// ============================================================
// @gas-sim/core — Types & Interfaces
// ============================================================

/**
 * Represents a queued write operation to be flushed after
 * user function execution.
 */
export interface Operation {
  /** Service identifier (e.g., 'sheets') */
  service: string;
  /** API method to call (e.g., 'spreadsheets.values.update') */
  method: string;
  /** Parameters for the API call */
  params: Record<string, unknown>;
  /** Metadata for grouping/batching */
  meta?: {
    spreadsheetId?: string;
    [key: string]: unknown;
  };
}

/**
 * Represents a synchronous read operation that must return data
 * immediately to the user's code.
 */
export interface SyncOperation {
  /** Service identifier */
  service: string;
  /** API method to call */
  method: string;
  /** Parameters for the API call */
  params: Record<string, unknown>;
}

/**
 * Abstract interface for synchronous execution of async operations.
 * MVP: implemented via execFileSync.
 * Future: can be swapped for worker_threads + Atomics.
 */
export interface SyncExecutor {
  /**
   * Execute an operation synchronously, returning the result.
   * The implementation must block until the result is available.
   */
  execute<T = unknown>(operation: SyncOperation): T;
}

/**
 * Configuration loaded from gas.config.js
 */
export interface GasConfig {
  /** Path to the files directory (relative to project root) */
  files: string;
  /**
   * Path to the playground directory (relative to project root).
   * Its `.js` files run after the `files` directory, in the same global
   * scope, so they can call everything the project defines. They exist
   * only locally and are never part of the project's Apps Script code.
   * Optional, with no default: nothing is loaded when it is unset.
   */
  playground?: string;
  /** Entry function name (null = specified at CLI) */
  entry: string | null;
  /** List of services to enable */
  services: string[];
  /**
   * Local libraries mapping.
   * Keys are the identifiers used in code (e.g., `MyLib.method()`).
   * Each value is either the path to the library project directory
   * (relative to project root) or a {@link LibraryConfig} that also names
   * the published GAS library. The library directory must contain a
   * `files/` subdirectory (or its own gas.config.js).
   * Use `resolveLibraries()` to read every entry in the object form.
   * Defaults to `{}` when omitted.
   */
  libraries?: Record<string, string | LibraryConfig>;
  /**
   * Spreadsheet ID that this project is bound to.
   * When set, `SpreadsheetApp.getActiveSpreadsheet()` returns this spreadsheet.
   * Equivalent to a container-bound script in GAS.
   * Optional — standalone scripts leave this unset.
   */
  activeSpreadsheetId?: string;
  /**
   * How `gas-sim run` draws the execution log in the terminal.
   * Defaults to `'box'`. See {@link LogStyle}.
   */
  logStyle?: LogStyle;
  /**
   * IANA time zone of the Apps Script project, such as `'America/Sao_Paulo'`.
   * `gas-sim run` runs the script in it (Date, Intl and
   * `Session.getScriptTimeZone()`), and `gas-sim build` writes it to
   * `appsscript.json`. Both use `'Etc/GMT'` when it is not set.
   */
  timeZone?: string;
}

/**
 * One library entry of `gas.config.js`, in its object form.
 *
 * `gas-sim run` only reads `path`. The other fields name the published
 * GAS library, as the `dependencies.libraries` entry of `appsscript.json`
 * does, and are used when the project is exported to Apps Script.
 */
export interface LibraryConfig {
  /** Path to the library project directory (relative to project root) */
  path: string;
  /** Script ID of the published library project (`libraryId` in the manifest) */
  scriptId?: string;
  /**
   * Library version: a version number or `'stable'`. Required with
   * `scriptId`. A number is read as its string form.
   */
  version?: string | number;
  /** When `true`, Apps Script ignores `version` and uses the library's current code */
  developmentMode?: boolean;
}

/**
 * A library entry as `resolveLibraries()` returns it: always an object,
 * with `version` as a string, like `appsscript.json` writes it.
 */
export interface ResolvedLibrary {
  path: string;
  scriptId?: string;
  version?: string;
  developmentMode?: boolean;
}

/**
 * Layouts the CLI offers for the execution log:
 * - `box`: full box around every entry (default)
 * - `lines`: horizontal separators only
 * - `bar`: colored bar on Notice, Warning and Error lines
 * - `rail`: vertical rail with one marker per entry
 * - `plain`: no box and no color, one entry per line
 */
export type LogStyle = 'box' | 'lines' | 'bar' | 'rail' | 'plain';

/**
 * Level of an execution log entry, as the GAS execution log names it.
 * `Logger.log`, `console.log` and `console.info` are `Info`,
 * `console.warn` is `Warning` and `console.error` is `Error`.
 */
export type LogLevel = 'Info' | 'Warning' | 'Error';

/**
 * One entry of the execution log.
 */
export interface LogEntry {
  /** When the script wrote the entry */
  time: Date;
  level: LogLevel;
  /** The message, without any `[console]` prefix */
  message: string;
}

/**
 * Execution-scoped context constructed by the Runtime.
 *
 * Separates execution bindings from project configuration:
 * - GasConfig describes project structure (files, services, libraries).
 * - ExecutionContext describes the bindings for a single execution
 *   (active spreadsheet, future: trigger metadata, user identity).
 *
 * The Runtime constructs this from config values and (in the future)
 * CLI overrides or trigger system inputs.
 */
export interface ExecutionContext {
  /** Spreadsheet bound to this execution, if any */
  activeSpreadsheetId?: string;
}

/**
 * Result of a runtime execution.
 */
export interface ExecutionResult {
  /** Return value from the user function */
  returnValue: unknown;
  /** Number of operations that were flushed */
  operationsFlushed: number;
  /** Execution time in milliseconds */
  executionTimeMs: number;
  /**
   * Logs captured during execution, as plain strings. `console`
   * messages carry a `[console]`, `[console.warn]`, ... prefix.
   */
  logs: string[];
  /** The execution log: every entry with its time and level */
  logEntries: LogEntry[];
}

/**
 * Credentials stored outside the project, one file per OAuth client:
 * <gas-sim home>/credentials/<client_id>.json, where the gas-sim
 * home is $GAS_SIM_HOME or ~/.gas-sim (ADR-004).
 */
export interface StoredCredentials {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expiry_date: number;
  scope: string;
}

/**
 * OAuth client configuration from ~/.gas-sim/client_secret.json
 */
export interface OAuthClientConfig {
  installed: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
}
