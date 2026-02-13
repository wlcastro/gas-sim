// ============================================================
// VmRunner — Executes user code inside a VM sandbox
// ============================================================
// Uses node:vm to run the combined user code in an isolated
// context. This mirrors how GAS executes code: all files share
// one global scope, and a specific function is then invoked.
// ============================================================

import vm from 'node:vm';

export interface VmRunResult {
  /** Return value from the executed function */
  returnValue: unknown;
}

/**
 * Run combined user source code in a VM context, then
 * invoke the specified entry function.
 *
 * @param sourceCode - Combined source from all user files
 * @param context - VM context with injected services
 * @param entryFunction - Name of the global function to execute
 * @returns Result of the function execution
 */
export function runInVm(
  sourceCode: string,
  context: vm.Context,
  entryFunction: string
): VmRunResult {
  // Step 1: Execute all source code to define global functions/variables
  const script = new vm.Script(sourceCode, {
    filename: 'gas-sim-bundle.js',
  });
  script.runInContext(context);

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
