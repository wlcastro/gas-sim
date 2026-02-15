// ============================================================
// Tests: Spreadsheet.insertSheet / deleteSheet
//        Sheet.clear / getLastRow / getLastColumn
// ============================================================
// Tests use a MockSyncExecutor to avoid real Google API calls.
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Runtime } from '../../runtime/Runtime';
import { Spreadsheet } from './Spreadsheet';
import { Sheet } from './Sheet';
import type { SyncExecutor, SyncOperation } from '../../types';

// === Mock SyncExecutor ===
class MockSyncExecutor implements SyncExecutor {
  calls: SyncOperation[] = [];
  responses: Map<string, unknown> = new Map();

  /** Set a canned response for a given method */
  onMethod(method: string, response: unknown): void {
    this.responses.set(method, response);
  }

  execute<T>(operation: SyncOperation): T {
    this.calls.push(operation);
    const resp = this.responses.get(operation.method);
    if (resp !== undefined) return resp as T;
    throw new Error(`MockSyncExecutor: no response for ${operation.method}`);
  }

  /** Return calls filtered by method */
  callsFor(method: string): SyncOperation[] {
    return this.calls.filter((c) => c.method === method);
  }

  reset(): void {
    this.calls = [];
  }
}

// ============================================================
// Spreadsheet.insertSheet
// ============================================================

describe('Spreadsheet.insertSheet', () => {
  it('calls batchUpdate with addSheet request and returns new Sheet', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.batchUpdate', {
      replies: [
        {
          addSheet: {
            properties: { sheetId: 42, title: 'NewSheet', index: 1 },
          },
        },
      ],
    });
    // Also need metadata for other methods
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Test SS' },
      sheets: [
        { properties: { sheetId: 0, title: 'Sheet1', index: 0 } },
      ],
    });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');
    const sheet = ss.insertSheet('NewSheet');

    assert.ok(sheet instanceof Sheet);
    assert.equal(sheet.getName(), 'NewSheet');
    assert.equal(sheet.getSheetId(), 42);

    // Verify batchUpdate was called
    const batchCalls = mock.callsFor('spreadsheets.batchUpdate');
    assert.equal(batchCalls.length, 1);
    const body = batchCalls[0].params.requestBody as any;
    assert.equal(body.requests[0].addSheet.properties.title, 'NewSheet');
  });

  it('works without a name (default sheet name)', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.batchUpdate', {
      replies: [
        {
          addSheet: {
            properties: { sheetId: 99, title: 'Sheet2', index: 1 },
          },
        },
      ],
    });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');
    const sheet = ss.insertSheet();

    assert.equal(sheet.getName(), 'Sheet2');
    assert.equal(sheet.getSheetId(), 99);

    // Verify no title was sent in the request
    const body = mock.callsFor('spreadsheets.batchUpdate')[0].params
      .requestBody as any;
    const props = body.requests[0].addSheet.properties;
    assert.equal(props.title, undefined);
  });

  it('invalidates metadata cache after insert', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Test' },
      sheets: [
        { properties: { sheetId: 0, title: 'Sheet1', index: 0 } },
      ],
    });
    mock.onMethod('spreadsheets.batchUpdate', {
      replies: [
        {
          addSheet: {
            properties: { sheetId: 7, title: 'Added', index: 1 },
          },
        },
      ],
    });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');

    // Trigger metadata cache
    ss.getActiveSheet();
    const getCalls1 = mock.callsFor('spreadsheets.get').length;

    // Insert sheet (should invalidate cache)
    ss.insertSheet('Added');

    // Next metadata access should fetch again
    ss.getActiveSheet();
    const getCalls2 = mock.callsFor('spreadsheets.get').length;
    assert.equal(getCalls2, getCalls1 + 1, 'metadata should be re-fetched after insertSheet');
  });
});

// ============================================================
// Spreadsheet.deleteSheet
// ============================================================

describe('Spreadsheet.deleteSheet', () => {
  it('calls batchUpdate with deleteSheet request', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Test' },
      sheets: [
        { properties: { sheetId: 0, title: 'Sheet1', index: 0 } },
        { properties: { sheetId: 5, title: 'ToDelete', index: 1 } },
      ],
    });
    mock.onMethod('spreadsheets.batchUpdate', { replies: [] });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');
    const sheet = ss.getSheetByName('ToDelete')!;

    assert.ok(sheet);
    mock.reset(); // Clear calls from getMetadata

    ss.deleteSheet(sheet);

    const batchCalls = mock.callsFor('spreadsheets.batchUpdate');
    assert.equal(batchCalls.length, 1);
    const body = batchCalls[0].params.requestBody as any;
    assert.equal(body.requests[0].deleteSheet.sheetId, 5);
  });

  it('invalidates metadata cache after delete', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Test' },
      sheets: [
        { properties: { sheetId: 0, title: 'Sheet1', index: 0 } },
        { properties: { sheetId: 1, title: 'Sheet2', index: 1 } },
      ],
    });
    mock.onMethod('spreadsheets.batchUpdate', { replies: [] });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');

    // Trigger metadata cache
    const sheet2 = ss.getSheetByName('Sheet2')!;
    const getCalls1 = mock.callsFor('spreadsheets.get').length;

    // Delete sheet
    ss.deleteSheet(sheet2);

    // Next metadata access should fetch again
    ss.getActiveSheet();
    const getCalls2 = mock.callsFor('spreadsheets.get').length;
    assert.equal(getCalls2, getCalls1 + 1, 'metadata should be re-fetched after deleteSheet');
  });
});

// ============================================================
// Spreadsheet.getSheets
// ============================================================

describe('Spreadsheet.getSheets', () => {
  it('returns all sheets as Sheet objects', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Test' },
      sheets: [
        { properties: { sheetId: 0, title: 'Alpha', index: 0 } },
        { properties: { sheetId: 1, title: 'Beta', index: 1 } },
        { properties: { sheetId: 2, title: 'Gamma', index: 2 } },
      ],
    });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');
    const sheets = ss.getSheets();

    assert.equal(sheets.length, 3);
    assert.equal(sheets[0].getName(), 'Alpha');
    assert.equal(sheets[1].getName(), 'Beta');
    assert.equal(sheets[2].getName(), 'Gamma');
    assert.ok(sheets[0] instanceof Sheet);
  });

  it('returns empty array when spreadsheet has no sheets', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.get', {
      properties: { title: 'Empty' },
      sheets: [],
    });

    const runtime = new Runtime(mock);
    const ss = new Spreadsheet(runtime, 'ss-id-1');
    const sheets = ss.getSheets();
    assert.equal(sheets.length, 0);
  });
});

// ============================================================
// Sheet.getLastRow
// ============================================================

describe('Sheet.getLastRow', () => {
  it('returns last row with data (1-based)', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [
        ['A', 'B'],
        ['C', ''],
        ['', ''],
      ],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastRow(), 2);
  });

  it('returns 0 for empty sheet', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', { values: [] });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastRow(), 0);
  });

  it('returns 0 when API returns no values key', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {});

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastRow(), 0);
  });

  it('skips trailing empty rows', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [
        ['X'],
        ['Y'],
        ['Z'],
        ['', ''],
        ['', ''],
      ],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastRow(), 3);
  });

  it('detects data in non-first column', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [
        ['', 'B1'],
        [''],
        ['', '', 'C3'],
        ['', ''],
      ],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastRow(), 3);
  });
});

// ============================================================
// Sheet.getLastColumn
// ============================================================

describe('Sheet.getLastColumn', () => {
  it('returns last column with data (1-based)', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [
        ['A', 'B', 'C'],
        ['X'],
      ],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastColumn(), 3);
  });

  it('returns 0 for empty sheet', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', { values: [] });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastColumn(), 0);
  });

  it('ignores trailing empty cells in rows', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [
        ['A', '', '', ''],
        ['', 'B', '', ''],
      ],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastColumn(), 2);
  });

  it('returns 0 when all cells are empty', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.get', {
      values: [['', ''], ['', '']],
    });

    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    assert.equal(sheet.getLastColumn(), 0);
  });
});

// ============================================================
// Sheet.clear
// ============================================================

describe('Sheet.clear', () => {
  it('calls SyncBridge immediately with a clear operation', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.clear', {});
    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    sheet.clear();

    // Should be executed immediately via SyncBridge, NOT queued
    const clearCalls = mock.callsFor('spreadsheets.values.clear');
    assert.equal(clearCalls.length, 1);
    assert.equal(clearCalls[0].params.range, "'Sheet1'");
    assert.equal(clearCalls[0].params.spreadsheetId, 'ss-1');
    assert.equal(runtime.operationQueue.length, 0);
  });

  it('returns this for method chaining', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.clear', {});
    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    const result = sheet.clear();
    assert.equal(result, sheet);
  });

  it('invalidates value cache for the sheet', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.clear', {});
    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    // Pre-populate cache with values for this sheet
    runtime.valueCache.set('ss-1', "'Sheet1'!A1", 'hello');
    runtime.valueCache.set('ss-1', "'Sheet1'!B2", 'world');
    runtime.valueCache.set('ss-1', "'OtherSheet'!A1", 'keep');

    assert.equal(runtime.valueCache.size, 3);

    sheet.clear();

    // Sheet1 entries should be gone
    assert.equal(runtime.valueCache.get('ss-1', "'Sheet1'!A1").hit, false);
    assert.equal(runtime.valueCache.get('ss-1', "'Sheet1'!B2").hit, false);

    // OtherSheet entry should remain
    const other = runtime.valueCache.get('ss-1', "'OtherSheet'!A1");
    assert.equal(other.hit, true);
    if (other.hit) assert.equal(other.value, 'keep');
  });

  it('multiple clear() calls make multiple SyncBridge calls', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('spreadsheets.values.clear', {});
    const runtime = new Runtime(mock);
    const sheet = new Sheet(runtime, 'ss-1', 0, 'Sheet1');

    sheet.clear();
    sheet.clear();

    const clearCalls = mock.callsFor('spreadsheets.values.clear');
    assert.equal(clearCalls.length, 2);
  });
});

// ============================================================
// ValueCache.clearByPrefix
// ============================================================

describe('ValueCache.clearByPrefix', () => {
  it('clears only entries matching the prefix', () => {
    const mock = new MockSyncExecutor();
    const runtime = new Runtime(mock);

    runtime.valueCache.set('ss-1', "'Sheet1'!A1", 'a');
    runtime.valueCache.set('ss-1', "'Sheet1'!B2", 'b');
    runtime.valueCache.setValues('ss-1', "'Sheet1'!A1:B2", [['a', 'b']]);
    runtime.valueCache.set('ss-1', "'Sheet2'!A1", 'c');
    runtime.valueCache.set('ss-2', "'Sheet1'!A1", 'd');

    // 6 entries: A1, B2, __values__:A1:B2, top-left-of-range (A1:B2), Sheet2!A1, ss-2's A1
    assert.equal(runtime.valueCache.size, 6);

    runtime.valueCache.clearByPrefix('ss-1', "'Sheet1'");

    // Only Sheet2!A1 from ss-1 and ss-2's Sheet1!A1 should remain
    assert.equal(runtime.valueCache.get('ss-1', "'Sheet1'!A1").hit, false);
    assert.equal(runtime.valueCache.get('ss-1', "'Sheet1'!B2").hit, false);
    assert.equal(runtime.valueCache.getValues('ss-1', "'Sheet1'!A1:B2").hit, false);
    assert.equal(runtime.valueCache.get('ss-1', "'Sheet2'!A1").hit, true);
    assert.equal(runtime.valueCache.get('ss-2', "'Sheet1'!A1").hit, true);
  });
});
