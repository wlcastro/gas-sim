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
import { Spreadsheet } from './Spreadsheet';

/**
 * Create the SpreadsheetApp object that will be injected
 * into the VM context. Matches the GAS SpreadsheetApp interface.
 */
export function createSpreadsheetAppFactory(runtime: Runtime) {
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

    // === Future methods (not yet implemented) ===
    // openByUrl(url: string): Spreadsheet
    // getActiveSpreadsheet(): Spreadsheet
    // create(name: string): Spreadsheet
  };
}
