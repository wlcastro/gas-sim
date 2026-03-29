// ============================================================
// Spreadsheet — Represents a Google Spreadsheet
// ============================================================
// Mirrors GAS's Spreadsheet class.
// Uses SyncBridge for reads (e.g., getting sheet metadata)
// and OperationQueue for writes.
// ============================================================

import type { Runtime } from '../../runtime/Runtime';
import { Sheet } from './Sheet';

export class Spreadsheet {
  private readonly runtime: Runtime;
  private readonly spreadsheetId: string;

  constructor(runtime: Runtime, spreadsheetId: string) {
    this.runtime = runtime;
    this.spreadsheetId = spreadsheetId;
  }

  /**
   * Returns the first sheet (index 0) in the spreadsheet.
   * In GAS, getActiveSheet() returns the currently active sheet.
   * Since we don't have a UI, we return the first sheet.
   */
  getActiveSheet(): Sheet {
    const meta = this.getMetadata();
    if (!meta.sheets || meta.sheets.length === 0) {
      throw new Error('Spreadsheet has no sheets');
    }
    const firstSheet = meta.sheets[0];
    return new Sheet(
      this.runtime,
      this.spreadsheetId,
      firstSheet.properties.sheetId,
      firstSheet.properties.title
    );
  }

  /**
   * Returns the sheet with the given name.
   */
  getSheetByName(name: string): Sheet | null {
    const meta = this.getMetadata();
    const found = meta.sheets?.find(
      (s: SheetMeta) => s.properties.title === name
    );
    if (!found) return null;
    return new Sheet(
      this.runtime,
      this.spreadsheetId,
      found.properties.sheetId,
      found.properties.title
    );
  }

  /**
   * Returns the ID of this spreadsheet.
   */
  getId(): string {
    return this.spreadsheetId;
  }

  /**
   * Returns the name of this spreadsheet.
   */
  getName(): string {
    const meta = this.getMetadata();
    return meta.properties?.title ?? '';
  }

  /**
   * Returns all sheets in this spreadsheet.
   */
  getSheets(): Sheet[] {
    const meta = this.getMetadata();
    if (!meta.sheets || meta.sheets.length === 0) return [];
    return meta.sheets.map(
      (s: SheetMeta) =>
        new Sheet(
          this.runtime,
          this.spreadsheetId,
          s.properties.sheetId,
          s.properties.title
        )
    );
  }

  /**
   * Inserts a new sheet into the spreadsheet.
   * Equivalent to GAS Spreadsheet.insertSheet(name).
   *
   * This is a structural mutation executed immediately via SyncBridge
   * (not queued), matching GAS behavior where insertSheet returns
   * the newly created Sheet object synchronously.
   *
   * @param name - Optional name for the new sheet. If omitted, Google assigns a default name.
   * @returns The newly created Sheet
   */
  insertSheet(name?: string): Sheet {
    const requests: unknown[] = [
      {
        addSheet: {
          properties: {
            ...(name !== undefined ? { title: name } : {}),
          },
        },
      },
    ];

    const result = this.runtime.syncExecutor.execute<BatchUpdateResponse>({
      service: 'sheets',
      method: 'spreadsheets.batchUpdate',
      params: {
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests },
      },
    });

    const reply = result.replies?.[0]?.addSheet;
    if (!reply?.properties) {
      throw new Error('Failed to insert sheet — no reply from API');
    }

    // Invalidate cached metadata since the sheet list changed
    this.runtime.invalidateMetadata(this.spreadsheetId);

    return new Sheet(
      this.runtime,
      this.spreadsheetId,
      reply.properties.sheetId,
      reply.properties.title
    );
  }

  /**
   * Deletes a sheet from the spreadsheet.
   * Equivalent to GAS Spreadsheet.deleteSheet(sheet).
   *
   * Executed immediately via SyncBridge (structural mutation).
   *
   * @param sheet - The Sheet object to delete
   */
  deleteSheet(sheet: Sheet): void {
    const requests: unknown[] = [
      {
        deleteSheet: {
          sheetId: sheet.getSheetId(),
        },
      },
    ];

    this.runtime.syncExecutor.execute<BatchUpdateResponse>({
      service: 'sheets',
      method: 'spreadsheets.batchUpdate',
      params: {
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests },
      },
    });

    // Purge any queued operations for this sheet—they would fail
    // at flush time since the sheet no longer exists.
    const sheetName = sheet.getName();
    this.runtime.operationQueue.removeBySheet(
      this.spreadsheetId,
      sheetName
    );

    // Clear cached values for the deleted sheet
    this.runtime.valueCache.clearByPrefix(
      this.spreadsheetId,
      `'${sheetName}'`
    );

    // Invalidate cached metadata since the sheet list changed
    this.runtime.invalidateMetadata(this.spreadsheetId);
  }

  /**
   * Fetch and cache spreadsheet metadata via SyncBridge.
   * Uses the Runtime-level metadata cache (OPT-1) so that
   * multiple Spreadsheet instances for the same ID share one fetch.
   */
  private getMetadata(): SpreadsheetMetadata {
    // 1. Check Runtime-level cache (shared across instances)
    const cached = this.runtime.getCachedMetadata(this.spreadsheetId);
    if (cached) return cached as SpreadsheetMetadata;

    // 2. Cache miss — fetch from API
    const meta = this.runtime.syncExecutor.execute<SpreadsheetMetadata>({
      service: 'sheets',
      method: 'spreadsheets.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        fields: 'properties.title,sheets.properties',
      },
    });

    // 3. Store in Runtime cache
    this.runtime.setCachedMetadata(this.spreadsheetId, meta);

    return meta;
  }
}

// === Internal types for API response shapes ===

interface SheetProperties {
  sheetId: number;
  title: string;
  index: number;
}

interface SheetMeta {
  properties: SheetProperties;
}

interface SpreadsheetMetadata {
  properties?: { title?: string };
  sheets?: SheetMeta[];
}

interface BatchUpdateReply {
  addSheet?: {
    properties: SheetProperties;
  };
}

interface BatchUpdateResponse {
  replies?: BatchUpdateReply[];
}
