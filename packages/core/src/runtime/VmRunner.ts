// ============================================================
// VmRunner — Executes user code inside a VM sandbox
// ============================================================
// Uses node:vm to run the combined user code in an isolated
// context. This mirrors how GAS executes code: all files share
// one global scope, and a specific function is then invoked.
// ============================================================

import vm from 'node:vm';
import type { UserFile } from './ContextBuilder';

export interface VmRunResult {
  /** Return value from the executed function */
  returnValue: unknown;
}

/**
 * Run user source code in a VM context, then invoke the specified
 * entry function.
 *
 * Given a list of files, each file runs as its own script named after
 * the file, so stack traces point at the user's file and line (like
 * "Code.gs:2" in GAS). All files are compiled before any of them runs:
 * a syntax error in one file stops the execution before any top-level
 * code runs, as in GAS.
 *
 * @param sourceCode - Combined source, or the list of user files
 * @param context - VM context with injected services
 * @param entryFunction - Name of the global function to execute
 * @returns Result of the function execution
 */
export function runInVm(
  sourceCode: string | UserFile[],
  context: vm.Context,
  entryFunction: string
): VmRunResult {
  // Step 1: Execute all source code to define global functions/variables
  const files: UserFile[] =
    typeof sourceCode === 'string'
      ? [{ name: 'gas-sim-bundle.js', source: sourceCode }]
      : sourceCode;
  const scripts = files.map(
    (file) => new vm.Script(file.source, { filename: file.name })
  );
  for (const script of scripts) {
    script.runInContext(context);
  }

  // Step 2: Check that the entry function exists
  const fn = context[entryFunction];
  if (typeof fn !== 'function') {
    const available = Object.keys(context).filter(
      (k) => typeof context[k] === 'function'
    );
    throw new Error(
      `Function "${entryFunction}" not found. Available functions: ${available.join(', ') || '(none)'}`
    );
  }

  // Step 3: Execute the entry function
  const returnValue = fn();

  return { returnValue };
}
