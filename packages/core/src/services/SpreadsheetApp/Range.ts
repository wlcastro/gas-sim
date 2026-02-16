// ============================================================
// Range — Represents a range of cells in a sheet
// ============================================================
// Mirrors GAS's Range class with immediate writes.
//
// Write behavior (GAS fidelity):
//   - setValue()/setValues() execute immediately via SyncBridge,
//     just like GAS applies writes to its in-memory model instantly.
//   - Values are also cached so subsequent reads return them fast.
//
// Read cache behavior (GAS fidelity):
//   - First getValue() fetches from API and caches the result
//   - Subsequent getValue() on the same range returns cached value
// ============================================================

import type { Runtime } from '../../runtime/Runtime';

export class Range {
  private readonly runtime: Runtime;
  private readonly spreadsheetId: string;
  private readonly a1Notation: string;

  constructor(
    runtime: Runtime,
    spreadsheetId: string,
    a1Notation: string
  ) {
    this.runtime = runtime;
    this.spreadsheetId = spreadsheetId;
    this.a1Notation = a1Notation;
  }

  /**
   * Extract the sheet name from a1Notation.
   * Format: "'SheetName'!A1:B2" → "SheetName"
   * Returns undefined if no sheet name is present.
   */
  private getSheetName(): string | undefined {
    const match = this.a1Notation.match(/^'([^']+)'/);
    return match?.[1];
  }

  /**
   * Returns the value of the top-left cell in the range.
   *
   * Checks the intra-execution ValueCache first (covers both
   * write-through from setValue and read cache from a prior getValue).
   * Only calls SyncBridge on cache miss.
   */
  getValue(): unknown {
    // 1. Check write-through / read cache
    const cached = this.runtime.valueCache.get(
      this.spreadsheetId,
      this.a1Notation
    );
    if (cached.hit) {
      return cached.value;
    }

    // 2. Cache miss — fetch from API via SyncBridge
    const result = this.runtime.syncExecutor.execute<SheetsValuesResponse>({
      service: 'sheets',
      method: 'spreadsheets.values.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: this.a1Notation,
        valueRenderOption: 'UNFORMATTED_VALUE',
      },
    });

    // Extract value (or empty string if no data)
    const value =
      result.values && result.values.length > 0 && result.values[0].length > 0
        ? result.values[0][0]
        : '';

    // 3. Store in read cache for subsequent calls
    this.runtime.valueCache.set(this.spreadsheetId, this.a1Notation, value);

    return value;
  }

  /**
   * Returns a 2D array of values for the range.
   *
   * Checks the intra-execution ValueCache first.
   * Only calls SyncBridge on cache miss.
   */
  getValues(): unknown[][] {
    // 1. Check cache
    const cached = this.runtime.valueCache.getValues(
      this.spreadsheetId,
      this.a1Notation
    );
    if (cached.hit) {
      return cached.values;
    }

    // 2. Cache miss — fetch from API
    const result = this.runtime.syncExecutor.execute<SheetsValuesResponse>({
      service: 'sheets',
      method: 'spreadsheets.values.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: this.a1Notation,
        valueRenderOption: 'UNFORMATTED_VALUE',
      },
    });

    const values = result.values ?? [[]];

    // 3. Store in read cache
    this.runtime.valueCache.setValues(
      this.spreadsheetId,
      this.a1Notation,
      values
    );

    return values;
  }

  /**
   * Sets the value of the range.
   *
   * Executes immediately via SyncBridge (matching GAS behavior
   * where writes are instantly visible to subsequent reads).
   * Also caches the value for read optimization.
   *
   * @returns this — for method chaining (GAS compatible)
   */
  setValue(value: unknown): Range {
    // 1. Execute write immediately via SyncBridge
    this.runtime.syncExecutor.execute({
      service: 'sheets',
      method: 'spreadsheets.values.update',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: this.a1Notation,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[value]],
        },
      },
    });

    // 2. Update read cache
    this.runtime.valueCache.set(this.spreadsheetId, this.a1Notation, value);

    // 3. Invalidate sheet data cache (OPT-2) — full sheet data is now stale
    const sheetName = this.getSheetName();
    if (sheetName) {
      this.runtime.invalidateSheetData(this.spreadsheetId, sheetName);
    }

    return this;
  }

  /**
   * Sets a 2D array of values for the range.
   *
   * Executes immediately via SyncBridge (matching GAS behavior).
   * Also caches the values for read optimization.
   *
   * @returns this — for method chaining (GAS compatible)
   */
  setValues(values: unknown[][]): Range {
    // 1. Execute write immediately via SyncBridge
    this.runtime.syncExecutor.execute({
      service: 'sheets',
      method: 'spreadsheets.values.update',
      params: {
        spreadsheetId: this.spreadsheetId,
        range: this.a1Notation,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values,
        },
      },
    });

    // 2. Update read cache
    this.runtime.valueCache.setValues(
      this.spreadsheetId,
      this.a1Notation,
      values
    );

    // 3. Invalidate sheet data cache (OPT-2) — full sheet data is now stale
    const sheetName = this.getSheetName();
    if (sheetName) {
      this.runtime.invalidateSheetData(this.spreadsheetId, sheetName);
    }

    return this;
  }

  /**
   * Returns the A1 notation of this range.
   */
  getA1Notation(): string {
    return this.a1Notation;
  }
}

// === Internal types ===

interface SheetsValuesResponse {
  range?: string;
  majorDimension?: string;
  values?: unknown[][];
}
