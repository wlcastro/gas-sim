// ============================================================
// Sheet — Represents a single sheet within a spreadsheet
// ============================================================
// Mirrors GAS's Sheet class.
// ============================================================

import type { Runtime } from '../../runtime/Runtime';
import { Range } from './Range';

export class Sheet {
  private readonly runtime: Runtime;
  private readonly spreadsheetId: string;
  private readonly sheetId: number;
  private readonly sheetName: string;

  constructor(
    runtime: Runtime,
    spreadsheetId: string,
    sheetId: number,
    sheetName: string
  ) {
    this.runtime = runtime;
    this.spreadsheetId = spreadsheetId;
    this.sheetId = sheetId;
    this.sheetName = sheetName;
  }

  /**
   * Returns a Range for the given A1 notation.
   * Examples: "A1", "A1:B5", "Sheet1!A1:C3"
   */
  getRange(a1Notation: string): Range;

  /**
   * Returns a Range for the given row, column, and optional dimensions.
   */
  getRange(row: number, column: number, numRows?: number, numColumns?: number): Range;

  getRange(
    rowOrA1: string | number,
    column?: number,
    numRows?: number,
    numColumns?: number
  ): Range {
    let a1Notation: string;

    if (typeof rowOrA1 === 'string') {
      // A1 notation — prepend sheet name if not already present
      if (rowOrA1.includes('!')) {
        a1Notation = rowOrA1;
      } else {
        a1Notation = `'${this.sheetName}'!${rowOrA1}`;
      }
    } else {
      // Row/column notation → convert to A1
      const startCol = columnToLetter(column!);
      const startRow = rowOrA1;

      if (numRows !== undefined && numColumns !== undefined) {
        const endCol = columnToLetter(column! + numColumns - 1);
        const endRow = startRow + numRows - 1;
        a1Notation = `'${this.sheetName}'!${startCol}${startRow}:${endCol}${endRow}`;
      } else if (numRows !== undefined) {
        const endRow = startRow + numRows - 1;
        a1Notation = `'${this.sheetName}'!${startCol}${startRow}:${startCol}${endRow}`;
      } else {
        a1Notation = `'${this.sheetName}'!${startCol}${startRow}`;
      }
    }

    return new Range(this.runtime, this.spreadsheetId, a1Notation);
  }

  /**
   * Returns the name of this sheet.
   */
  getName(): string {
    return this.sheetName;
  }

  /**
   * Returns the ID of this sheet (within the spreadsheet).
   */
  getSheetId(): number {
    return this.sheetId;
  }

  /**
   * Returns the position of the last row that has content.
   * Equivalent to GAS Sheet.getLastRow().
   *
   * Returns 0 if the sheet is empty.
   */
  getLastRow(): number {
    const result = this.runtime.syncExecutor.execute<SheetsValuesResponse>({
      service: 'sheets',
      method: 'spreadsheets.values.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: `'${this.sheetName}'`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      },
    });

    const values = result.values;
    if (!values || values.length === 0) return 0;

    // Find the last row that has at least one non-empty cell
    for (let i = values.length - 1; i >= 0; i--) {
      const row = values[i];
      if (row && row.some((cell: unknown) => cell !== '' && cell !== null && cell !== undefined)) {
        return i + 1; // 1-based
      }
    }

    return 0;
  }

  /**
   * Returns the position of the last column that has content.
   * Equivalent to GAS Sheet.getLastColumn().
   *
   * Returns 0 if the sheet is empty.
   */
  getLastColumn(): number {
    const result = this.runtime.syncExecutor.execute<SheetsValuesResponse>({
      service: 'sheets',
      method: 'spreadsheets.values.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: `'${this.sheetName}'`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      },
    });

    const values = result.values;
    if (!values || values.length === 0) return 0;

    let maxCol = 0;
    for (const row of values) {
      if (!row) continue;
      for (let c = row.length - 1; c >= 0; c--) {
        if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
          if (c + 1 > maxCol) maxCol = c + 1; // 1-based
          break;
        }
      }
    }

    return maxCol;
  }

  /**
   * Clears all content from the sheet.
   * Equivalent to GAS Sheet.clear().
   *
   * Executed immediately via SyncBridge (matching GAS behavior
   * where clears are instantly visible to subsequent reads).
   *
   * @returns this — for method chaining (GAS compatible)
   */
  clear(): Sheet {
    this.runtime.syncExecutor.execute({
      service: 'sheets',
      method: 'spreadsheets.values.clear',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: `'${this.sheetName}'`,
      },
    });

    // Invalidate any cached values for this sheet
    this.runtime.valueCache.clearByPrefix(
      this.spreadsheetId,
      `'${this.sheetName}'`
    );

    return this;
  }

  /**
   * Appends a row of values to the bottom of the sheet.
   * Equivalent to GAS Sheet.appendRow(rowContents).
   *
   * Uses spreadsheets.values.append which appends after the last row
   * with data. This is executed immediately via SyncBridge (not queued)
   * because GAS's appendRow is an immediate structural write — the
   * row position is determined at call time and subsequent reads
   * (like getLastRow) must reflect the new state.
   *
   * @param rowContents - Array of values for the new row
   * @returns this — for method chaining (GAS compatible)
   */
  appendRow(rowContents: unknown[]): Sheet {
    this.runtime.syncExecutor.execute({
      service: 'sheets',
      method: 'spreadsheets.values.append',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: `'${this.sheetName}'`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: [rowContents],
        },
      },
    });

    // Invalidate cached values since data has changed
    this.runtime.valueCache.clearByPrefix(
      this.spreadsheetId,
      `'${this.sheetName}'`
    );

    return this;
  }

  /**
   * Deletes a single row at the given position.
   * Equivalent to GAS Sheet.deleteRow(rowPosition).
   *
   * Executed immediately via SyncBridge (structural mutation).
   *
   * @param rowPosition - 1-based row number to delete
   * @returns this — for method chaining
   */
  deleteRow(rowPosition: number): Sheet {
    return this.deleteRows(rowPosition, 1);
  }

  /**
   * Deletes a number of rows starting at the given position.
   * Equivalent to GAS Sheet.deleteRows(rowPosition, howMany).
   *
   * Executed immediately via SyncBridge (structural mutation).
   *
   * @param rowPosition - 1-based row number of the first row to delete
   * @param howMany - Number of rows to delete
   * @returns this — for method chaining
   */
  deleteRows(rowPosition: number, howMany: number): Sheet {
    const requests = [
      {
        deleteDimension: {
          range: {
            sheetId: this.sheetId,
            dimension: 'ROWS',
            startIndex: rowPosition - 1, // 0-based
            endIndex: rowPosition - 1 + howMany,
          },
        },
      },
    ];

    this.runtime.syncExecutor.execute({
      service: 'sheets',
      method: 'spreadsheets.batchUpdate',
      params: {
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests },
      },
    });

    // Invalidate cached values since row structure changed
    this.runtime.valueCache.clearByPrefix(
      this.spreadsheetId,
      `'${this.sheetName}'`
    );

    return this;
  }
}

// === Internal types for API response shapes ===

interface SheetsValuesResponse {
  range?: string;
  majorDimension?: string;
  values?: unknown[][];
}

/**
 * Convert a 1-based column number to a letter (1=A, 2=B, ..., 27=AA).
 */
function columnToLetter(column: number): string {
  let letter = '';
  let remaining = column;

  while (remaining > 0) {
    const mod = (remaining - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    remaining = Math.floor((remaining - mod) / 26);
  }

  return letter;
}
