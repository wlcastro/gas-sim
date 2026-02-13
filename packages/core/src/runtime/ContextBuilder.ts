// ============================================================
// ContextBuilder — Builds the VM execution context
// ============================================================
// Loads all user files from the `files/` directory and combines
// them into a single script. Injects GAS service stubs into the
// global context so user code can call SpreadsheetApp, Logger, etc.
//
// Mirrors GAS behavior: all files share a single global scope.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { glob } from 'glob';
import type { GasConfig } from '../types';
import type { Runtime } from './Runtime';

/**
 * Build the combined source code from all user files.
 * Files are concatenated in alphabetical order (matching GAS behavior
 * where file order can matter for function declarations).
 */
export function loadUserCode(config: GasConfig, projectDir: string): string {
  const filesDir = path.resolve(projectDir, config.files);

  if (!fs.existsSync(filesDir)) {
    throw new Error(`Files directory not found: ${filesDir}`);
  }

  const pattern = path.join(filesDir, '**/*.js');
  const files = glob.sync(pattern).sort();

  if (files.length === 0) {
    throw new Error(`No .js files found in ${filesDir}`);
  }

  // Combine all files with source markers for debugging
  const chunks: string[] = [];
  for (const file of files) {
    const relativePath = path.relative(filesDir, file);
    const source = fs.readFileSync(file, 'utf8');
    chunks.push(`// --- ${relativePath} ---`);
    chunks.push(source);
    chunks.push('');
  }

  return chunks.join('\n');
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
 */
export function buildContext(
  runtime: Runtime,
  services: Record<string, unknown>
): vm.Context {
  const sandbox: Record<string, unknown> = {
    // === GAS Services (injected based on config) ===
    ...services,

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
      runtime.addLog(`[console] ${formatted}`);
    },
    warn(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(`[console.warn] ${formatted}`);
    },
    error(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(`[console.error] ${formatted}`);
    },
    info(message: unknown, ...args: unknown[]): void {
      const formatted = formatLog(message, args);
      runtime.addLog(`[console.info] ${formatted}`);
    },
  };
}

function formatLog(message: unknown, args: unknown[]): string {
  const parts = [String(message), ...args.map(String)];
  return parts.join(' ');
}
