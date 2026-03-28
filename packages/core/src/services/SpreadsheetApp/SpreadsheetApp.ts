// ============================================================
// SpreadsheetApp — GAS-compatible SpreadsheetApp service
// ============================================================
// Entry point for the SpreadsheetApp service.
// Provides the same interface as GAS's SpreadsheetApp global.
//
// Currently implemented:
//   - SpreadsheetApp.openById(id)
// ============================================================

import type { Runtime } from '../../runtime/Runtime';
import type { ExecutionContext } from '../../types';
import { Spreadsheet } from './Spreadsheet';

/**
 * Create the SpreadsheetApp object that will be injected
 * into the VM context. Matches the GAS SpreadsheetApp interface.
 *
 * @param runtime - Runtime instance for sync operations and queue
 * @param executionContext - Execution-scoped bindings (active spreadsheet, etc.)
 */
export function createSpreadsheetAppFactory(
  runtime: Runtime,
  executionContext: ExecutionContext
) {
  return {
    /**
     * Opens the spreadsheet with the given ID.
     * Equivalent to GAS SpreadsheetApp.openById().
     *
     * @param id - The unique identifier for the spreadsheet
     * @returns A Spreadsheet object
     */
    openById(id: string): Spreadsheet {
      if (!id || typeof id !== 'string') {
        throw new Error('SpreadsheetApp.openById requires a valid spreadsheet ID');
      }
      return new Spreadsheet(runtime, id);
    },

    /**
     * Returns the active spreadsheet bound to this execution.
     * Equivalent to GAS SpreadsheetApp.getActiveSpreadsheet().
     *
     * In GAS, this is available for container-bound scripts (scripts
     * created from within a spreadsheet). In gas-sim, the binding is
     * declared via `activeSpreadsheetId` in gas.config.js.
     *
     * @throws Error if no active spreadsheet is bound
     * @returns A Spreadsheet object
     */
    getActiveSpreadsheet(): Spreadsheet {
      if (!executionContext.activeSpreadsheetId) {
        throw new Error(
          'No active spreadsheet in current execution context. ' +
          'Set "activeSpreadsheetId" in gas.config.js or use SpreadsheetApp.openById() instead.'
        );
      }
      return new Spreadsheet(runtime, executionContext.activeSpreadsheetId);
    },

    // === Future methods (not yet implemented) ===
    // openByUrl(url: string): Spreadsheet
    // create(name: string): Spreadsheet
  };
}
