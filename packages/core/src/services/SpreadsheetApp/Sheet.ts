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
