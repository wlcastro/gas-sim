// ============================================================
// Tests: OperationQueue
// ============================================================

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { OperationQueue } from './OperationQueue';
import type { Operation } from '../types';

describe('OperationQueue', () => {
  let queue: OperationQueue;

  beforeEach(() => {
    queue = new OperationQueue();
  });

  // ----------------------------------------------------------
  // Basic enqueue/length
  // ----------------------------------------------------------

  it('starts empty', () => {
    assert.equal(queue.length, 0);
    assert.deepEqual(queue.getPending(), []);
  });

  it('enqueues operations and tracks length', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    assert.equal(queue.length, 1);

    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A2'));
    assert.equal(queue.length, 2);
  });

  it('getPending returns copies (not mutable references)', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    const pending = queue.getPending();
    assert.equal(pending.length, 1);

    // Mutating the returned array should not affect the queue
    (pending as Operation[]).push(makeOp('sheets', 'update', 'id-2', 'A1'));
    assert.equal(queue.length, 1);
  });

  // ----------------------------------------------------------
  // Deduplication (GAS fidelity)
  // ----------------------------------------------------------

  it('deduplicates writes to the same range (last-write-wins)', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1', 'first'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1', 'second'));

    assert.equal(queue.length, 1);
    const pending = queue.getPending();
    assert.equal(pending[0].params.values, 'second');
  });

  it('keeps operations for different ranges', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'B2'));

    assert.equal(queue.length, 2);
  });

  it('keeps operations for same range in different spreadsheets', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'id-2', 'A1'));

    assert.equal(queue.length, 2);
  });

  it('does not deduplicate operations without range metadata', () => {
    queue.enqueue({
      service: 'sheets',
      method: 'update',
      params: {},
    });
    queue.enqueue({
      service: 'sheets',
      method: 'update',
      params: {},
    });

    assert.equal(queue.length, 2);
  });

  // ----------------------------------------------------------
  // Grouping by spreadsheetId
  // ----------------------------------------------------------

  it('groups operations by spreadsheetId', () => {
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-A', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-B', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-A', 'B2'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-B', 'B2'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-A', 'C3'));

    const groups = queue.groupBySpreadsheet();
    assert.equal(groups.size, 2);
    assert.equal(groups.get('spreadsheet-A')!.length, 3);
    assert.equal(groups.get('spreadsheet-B')!.length, 2);
  });

  it('groups operations without spreadsheetId under __ungrouped__', () => {
    queue.enqueue({
      service: 'sheets',
      method: 'update',
      params: {},
      // no meta → no spreadsheetId
    });

    const groups = queue.groupBySpreadsheet();
    assert.equal(groups.size, 1);
    assert.ok(groups.has('__ungrouped__'));
    assert.equal(groups.get('__ungrouped__')!.length, 1);
  });

  it('handles mixed grouped and ungrouped operations', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    queue.enqueue({
      service: 'sheets',
      method: 'update',
      params: {},
    });
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'B2'));

    const groups = queue.groupBySpreadsheet();
    assert.equal(groups.size, 2);
    assert.equal(groups.get('id-1')!.length, 2);
    assert.equal(groups.get('__ungrouped__')!.length, 1);
  });

  // ----------------------------------------------------------
  // Flush
  // ----------------------------------------------------------

  it('returns 0 when flushing an empty queue', async () => {
    let executed = false;
    const result = await queue.flush(async () => {
      executed = true;
    });
    assert.equal(result, 0);
    assert.equal(executed, false);
  });

  it('flushes all operations and resets the queue', async () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'B2'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'C3'));

    const batches: Operation[][] = [];
    const result = await queue.flush(async (ops) => {
      batches.push(ops);
    });

    assert.equal(result, 3);
    assert.equal(queue.length, 0);
    // All 3 ops in the same spreadsheet → 1 batch
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 3);
  });

  it('flushes only last write per range (dedup)', async () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1', 'first'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1', 'second'));
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1', 'third'));

    const batches: Operation[][] = [];
    const result = await queue.flush(async (ops) => {
      batches.push(ops);
    });

    // 3 writes to same range → deduplicated to 1
    assert.equal(result, 1);
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 1);
    assert.equal(batches[0][0].params.values, 'third');
  });

  it('flushes groups in parallel (different spreadsheets)', async () => {
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-A', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-B', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'spreadsheet-A', 'B2'));

    const batches: Operation[][] = [];
    const result = await queue.flush(async (ops) => {
      batches.push(ops);
    });

    assert.equal(result, 3);
    assert.equal(batches.length, 2); // 2 groups → 2 executor calls

    // Verify correct grouping (order of groups is map insertion order)
    const groupA = batches.find((b) =>
      b[0].meta?.spreadsheetId === 'spreadsheet-A'
    );
    const groupB = batches.find((b) =>
      b[0].meta?.spreadsheetId === 'spreadsheet-B'
    );
    assert.equal(groupA!.length, 2);
    assert.equal(groupB!.length, 1);
  });

  it('propagates executor errors', async () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));

    await assert.rejects(
      queue.flush(async () => {
        throw new Error('API error');
      }),
      { message: 'API error' }
    );
  });

  // ----------------------------------------------------------
  // Clear
  // ----------------------------------------------------------

  it('clears all operations without executing', () => {
    queue.enqueue(makeOp('sheets', 'update', 'id-1', 'A1'));
    queue.enqueue(makeOp('sheets', 'update', 'id-2', 'B2'));
    assert.equal(queue.length, 2);

    queue.clear();
    assert.equal(queue.length, 0);
    assert.deepEqual(queue.getPending(), []);
  });

  // ----------------------------------------------------------
  // Preserves insertion order within a group
  // ----------------------------------------------------------

  it('preserves insertion order within a group', () => {
    queue.enqueue(makeOp('sheets', 'write-1', 'id-1', 'A1'));
    queue.enqueue(makeOp('sheets', 'write-2', 'id-1', 'B2'));
    queue.enqueue(makeOp('sheets', 'write-3', 'id-1', 'C3'));

    const groups = queue.groupBySpreadsheet();
    const ops = groups.get('id-1')!;
    assert.equal(ops[0].method, 'write-1');
    assert.equal(ops[1].method, 'write-2');
    assert.equal(ops[2].method, 'write-3');
  });

  // ----------------------------------------------------------
  // removeBySheet
  // ----------------------------------------------------------

  it('removeBySheet removes operations for a specific sheet', () => {
    // Range operations: 'SheetName'!A1:B1
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'MySheet'!A1"));
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'MySheet'!A2:B2"));
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'OtherSheet'!A1"));

    const removed = queue.removeBySheet('ss-1', 'MySheet');

    assert.equal(removed, 2);
    assert.equal(queue.length, 1);
    assert.equal(queue.getPending()[0].params.range, "'OtherSheet'!A1");
  });

  it('removeBySheet removes clear operations (range = sheetName only)', () => {
    // Sheet.clear() enqueues with range = 'SheetName' (no cell ref)
    queue.enqueue({
      service: 'sheets',
      method: 'spreadsheets.values.clear',
      params: { spreadsheetId: 'ss-1', range: "'MySheet'" },
      meta: { spreadsheetId: 'ss-1' },
    });
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'MySheet'!A1"));

    const removed = queue.removeBySheet('ss-1', 'MySheet');
    assert.equal(removed, 2);
    assert.equal(queue.length, 0);
  });

  it('removeBySheet does not affect other spreadsheets', () => {
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'MySheet'!A1"));
    queue.enqueue(makeOp('sheets', 'update', 'ss-2', "'MySheet'!A1"));

    const removed = queue.removeBySheet('ss-1', 'MySheet');
    assert.equal(removed, 1);
    assert.equal(queue.length, 1);
    // The operation from ss-2 is untouched
    assert.equal(
      (queue.getPending()[0].meta as Record<string, unknown>).spreadsheetId,
      'ss-2'
    );
  });

  it('removeBySheet returns 0 when no match', () => {
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'OtherSheet'!A1"));
    const removed = queue.removeBySheet('ss-1', 'NoSuchSheet');
    assert.equal(removed, 0);
    assert.equal(queue.length, 1);
  });

  it('removeBySheet does not match partial sheet name prefix', () => {
    // 'My' should NOT match 'MySheet'
    queue.enqueue(makeOp('sheets', 'update', 'ss-1', "'MySheet'!A1"));
    const removed = queue.removeBySheet('ss-1', 'My');
    assert.equal(removed, 0);
    assert.equal(queue.length, 1);
  });
});

// === Helpers ===

function makeOp(
  service: string,
  method: string,
  spreadsheetId: string,
  range: string,
  values?: string
): Operation {
  return {
    service,
    method,
    params: { spreadsheetId, range, values: values ?? 'test' },
    meta: { spreadsheetId, range },
  };
}
