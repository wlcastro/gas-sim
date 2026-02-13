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

  /** Cached spreadsheet metadata */
  private metadata: SpreadsheetMetadata | null = null;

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
   * Fetch and cache spreadsheet metadata via SyncBridge.
   */
  private getMetadata(): SpreadsheetMetadata {
    if (this.metadata) return this.metadata;

    this.metadata = this.runtime.syncExecutor.execute<SpreadsheetMetadata>({
      service: 'sheets',
      method: 'spreadsheets.get',
      params: {
        spreadsheetId: this.spreadsheetId,
        fields: 'properties.title,sheets.properties',
      },
    });

    return this.metadata;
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
