// ============================================================
// ContextBuilder — Builds the VM execution context
// ============================================================
// Loads all user files from the `files/` directory. The runtime
// runs each one as its own script, named after the file. Injects GAS service stubs into the
// global context so user code can call SpreadsheetApp, Logger, etc.
//
// Mirrors GAS behavior: all files share a single global scope.
// The optional playground directory loads after them, in the same
// scope, for local-only scripts that exercise the project.
//
// Local Libraries: each library is loaded into its own isolated
// VM context with shared services. Only the library's top-level
// functions and variables are exposed to the main script via
// a namespace object (e.g., MyLib.myFunction()).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import type { GasConfig } from '../types';
import type { Runtime } from './Runtime';

/**
 * Recursively collect the files under `dir` whose name passes `accept`,
 * sorted by path. Dot-files and dot-directories are skipped and
 * symlinked directories are not traversed.
 */
function findFiles(dir: string, accept: (name: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        accept(entry.name) &&
        (entry.isFile() ||
          (entry.isSymbolicLink() && fs.statSync(full).isFile()))
      ) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * Recursively collect all `.js` files under `dir`, sorted by path.
 *
 * Replaces the former `glob.sync('<dir>/**\/*.js')` call with the same
 * semantics: dot-files and dot-directories are skipped and symlinked
 * directories are not traversed.
 */
function findJsFiles(dir: string): string[] {
  return findFiles(dir, (name) => name.endsWith('.js'));
}

/**
 * List every file of `config.files`, as paths relative to it with `/`
 * separators, in the order {@link loadUserFiles} uses. Dot-files are
 * left out. `gas-sim build` uses it to find the files that are not
 * code, such as HtmlService templates.
 */
export function listProjectFiles(config: Pick<GasConfig, 'files'>, projectDir: string): string[] {
  const filesDir = path.resolve(projectDir, config.files);
  if (!fs.existsSync(filesDir)) {
    throw new Error(`Files directory not found: ${filesDir}`);
  }
  return findFiles(filesDir, () => true).map((file) =>
    path.relative(filesDir, file).split(path.sep).join('/')
  );
}

/** One user script file, named by its path relative to the files directory. */
export interface UserFile {
  /** Relative path, e.g. "Code.js". Used as the script name in stack traces. */
  name: string;
  /** File contents. */
  source: string;
}

/**
 * Load all user files, in alphabetical order (matching GAS behavior
 * where file order can matter for top-level code).
 */
export function loadUserFiles(config: GasConfig, projectDir: string): UserFile[] {
  const filesDir = path.resolve(projectDir, config.files);

  if (!fs.existsSync(filesDir)) {
    throw new Error(`Files directory not found: ${filesDir}`);
  }

  const files = findJsFiles(filesDir);

  if (files.length === 0) {
    throw new Error(`No .js files found in ${filesDir}`);
  }

  return files.map((file) => ({
    name: path.relative(filesDir, file).split(path.sep).join('/'),
    source: fs.readFileSync(file, 'utf8'),
  }));
}

/** True when `inner` is `outer` or a directory inside it. */
function isSameOrInside(inner: string, outer: string): boolean {
  const rel = path.relative(outer, inner);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Load the playground files, in alphabetical order, or none when
 * `config.playground` is unset. They run after the user files, in the
 * same global scope, and are named by their path relative to the
 * project (e.g. "playground/try.js") so stack traces tell them apart.
 *
 * The playground and the files directory must not contain each other,
 * or the same file would load twice. An empty playground is allowed.
 */
export function loadPlaygroundFiles(config: GasConfig, projectDir: string): UserFile[] {
  if (config.playground === undefined) return [];

  const playgroundDir = path.resolve(projectDir, config.playground);
  const filesDir = path.resolve(projectDir, config.files);

  if (!fs.existsSync(playgroundDir) || !fs.statSync(playgroundDir).isDirectory()) {
    throw new Error(`Playground directory not found: ${playgroundDir}`);
  }

  if (isSameOrInside(playgroundDir, filesDir) || isSameOrInside(filesDir, playgroundDir)) {
    throw new Error(
      `The playground directory (${playgroundDir}) and the files directory (${filesDir}) must not contain each other`
    );
  }

  return findJsFiles(playgroundDir).map((file) => ({
    name: path.relative(projectDir, file).split(path.sep).join('/'),
    source: fs.readFileSync(file, 'utf8'),
  }));
}

/**
 * Build the combined source code from all user files.
 * Files are concatenated in alphabetical order, each preceded by a
 * source marker comment.
 */
export function loadUserCode(config: GasConfig, projectDir: string): string {
  const chunks: string[] = [];
  for (const file of loadUserFiles(config, projectDir)) {
    chunks.push(`// --- ${file.name} ---`);
    chunks.push(file.source);
    chunks.push('');
  }

  return chunks.join('\n');
}

/**
 * Load source code from a library directory.
 * Resolves the library path relative to the project directory.
 * The library directory must contain .js files (either directly or
 * in a `files/` subdirectory if it has its own gas.config.js).
 */
export function loadLibraryCode(
  identifier: string,
  libraryPath: string,
  projectDir: string
): string {
  const absoluteLibPath = path.resolve(projectDir, libraryPath);

  if (!fs.existsSync(absoluteLibPath)) {
    throw new Error(
      `Library "${identifier}": directory not found: ${absoluteLibPath}`
    );
  }

  // Check if library has its own gas.config.js
  const libConfigPath = path.join(absoluteLibPath, 'gas.config.js');
  let filesDir: string;

  if (fs.existsSync(libConfigPath)) {
    // Load the library's config to find its files directory
    delete require.cache[require.resolve(libConfigPath)];
    const libConfig = require(libConfigPath);
    filesDir = path.resolve(absoluteLibPath, libConfig.files ?? './files');
  } else {
    // Default: look for files/ subdirectory, fallback to root
    const defaultFilesDir = path.join(absoluteLibPath, 'files');
    filesDir = fs.existsSync(defaultFilesDir)
      ? defaultFilesDir
      : absoluteLibPath;
  }

  if (!fs.existsSync(filesDir)) {
    throw new Error(
      `Library "${identifier}": files directory not found: ${filesDir}`
    );
  }

  const files = findJsFiles(filesDir);

  if (files.length === 0) {
    throw new Error(
      `Library "${identifier}": no .js files found in ${filesDir}`
    );
  }

  const chunks: string[] = [];
  for (const file of files) {
    const relativePath = path.relative(filesDir, file);
    const source = fs.readFileSync(file, 'utf8');
    chunks.push(`// --- [${identifier}] ${relativePath} ---`);
    chunks.push(source);
    chunks.push('');
  }

  return chunks.join('\n');
}

/**
 * Build a library namespace by executing library code in an isolated
 * VM context and extracting its top-level functions and variables.
 *
 * GAS FIDELITY: In real GAS, libraries run in their own scope.
 * Library code can use services (SpreadsheetApp, Logger, etc.) but
 * cannot access the main script's globals. The main script accesses
 * libraries through a namespace identifier. Functions whose name ends
 * in `_` are private and left out of the namespace.
 *
 * @param runtime - Runtime instance for Logger/console
 * @param services - Services to inject (SpreadsheetApp, etc.)
 * @param identifier - Library identifier (e.g., "MyLib")
 * @param sourceCode - Combined source code of the library
 * @returns Namespace object with library's exported members
 */
export function buildLibraryNamespace(
  runtime: Runtime,
  services: Record<string, unknown>,
  identifier: string,
  sourceCode: string
): Record<string, unknown> {
  // Build an isolated context for the library with shared services
  const libSandbox: Record<string, unknown> = {
    // Services are shared — library can use SpreadsheetApp, etc.
    ...services,

    // Logger and console are shared through the runtime
    Logger: createLogger(runtime),
    console: createSafeConsole(runtime),

    // Standard JS globals (same as main context)
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
    undefined,
    NaN,
    Infinity,
  };

  // Capture builtin keys BEFORE contextification and script execution.
  // Use getOwnPropertyNames because vm.createContext may add non-enumerable
  // properties, and function/var declarations in newer Node.js versions
  // may also be non-enumerable.
  const builtinKeys = new Set(Object.getOwnPropertyNames(libSandbox));

  const libContext = vm.createContext(libSandbox, {
    name: `gas-sim-library-${identifier}`,
  });

  // Capture any keys added by vm.createContext itself (e.g. globalThis)
  for (const key of Object.getOwnPropertyNames(libContext)) {
    builtinKeys.add(key);
  }

  // Execute library code to define its functions and variables
  const script = new vm.Script(sourceCode, {
    filename: `gas-sim-lib-${identifier}.js`,
  });
  script.runInContext(libContext);

  // Extract all user-defined members (functions + variables)
  // Exclude built-in globals that we injected, and private functions:
  // GAS FIDELITY: a library function whose name ends in `_` is not
  // visible to the scripts that use the library. Library code itself
  // can still call it.
  const namespace: Record<string, unknown> = {};

  for (const key of Object.getOwnPropertyNames(libContext)) {
    if (builtinKeys.has(key)) continue;
    const value = libContext[key];
    if (key.endsWith('_') && typeof value === 'function') continue;
    namespace[key] = value;
  }

  return namespace;
}

/**
 * Build a secure VM context with GAS service stubs injected.
 *
 * SECURITY: The sandbox does NOT expose:
 * - require / import
 * - process
 * - fs, path, child_process, etc.
 * - __dirname, __filename
 *
 * Only whitelisted globals are available, matching the GAS environment.
 *
 * @param runtime - Runtime instance for Logger/console
 * @param services - GAS services to inject
 * @param libraries - Optional library namespaces to inject (e.g., { MyLib: { fn1, fn2 } })
 */
export function buildContext(
  runtime: Runtime,
  services: Record<string, unknown>,
  libraries?: Record<string, Record<string, unknown>>
): vm.Context {
  const sandbox: Record<string, unknown> = {
    // === GAS Services (injected based on config) ===
    ...services,

    // === Local Libraries (injected as namespace objects) ===
    ...(libraries ?? {}),

    // === Logger (GAS built-in) ===
    Logger: createLogger(runtime),

    // === Console (convenience, not in real GAS but useful for debugging) ===
    console: createSafeConsole(runtime),

    // === Standard JS globals that GAS provides ===
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise, // GAS has limited Promise support
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
    undefined,
    NaN,
    Infinity,
  };

  return vm.createContext(sandbox, {
    name: 'gas-sim-sandbox',
  });
}

/**
 * Create a Logger object that mimics GAS's Logger.
 */
function createLogger(runtime: Runtime) {
  return {
    log(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(formatted);
    },
    getLog(): string {
      return runtime.getLogs().join('\n');
    },
    clear(): void {
      runtime.clearLogs();
    },
  };
}

/**
 * Create a safe console that captures output but prevents Node access.
 */
function createSafeConsole(runtime: Runtime) {
  return {
    log(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(formatted, 'Info', 'console');
    },
    warn(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(formatted, 'Warning', 'console.warn');
    },
    error(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(formatted, 'Error', 'console.error');
    },
    info(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(formatted, 'Info', 'console.info');
    },
  };
}

function formatLog(message: unknown, args: unknown[]): string {
  const parts = [String(message), ...args.map(String)];
  return parts.join(' ');
}
