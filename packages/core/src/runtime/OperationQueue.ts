// ============================================================
// OperationQueue — Queues write operations for batch execution
// ============================================================
// Write methods (e.g., Range.setValue) enqueue operations here.
// After user function completes, Runtime calls flush() to
// execute all pending operations via Google APIs.
//
// Deduplication (GAS fidelity):
//   When multiple writes target the same range within one
//   execution, only the LAST write is kept. This matches GAS
//   behavior where the in-memory model overwrites prior values.
//   The dedup key is "spreadsheetId:range" from meta.
// ============================================================

import type { Operation } from '../types';

export class OperationQueue {
  /**
   * Ordered list of unique range keys, preserving insertion order
   * of the *first* write to each range.
   */
  private order: string[] = [];

  /**
   * Map from dedup key → latest operation for that key.
   * Key format: "spreadsheetId:a1Notation" (from meta.spreadsheetId + meta.range).
   * Operations without dedup info use a unique sequential key.
   */
  private ops = new Map<string, Operation>();

  /** Counter for operations that lack dedup metadata. */
  private seqCounter = 0;

  /**
   * Build the dedup key for an operation.
   * Returns a unique sequential key if the operation lacks range metadata.
   */
  private dedupKey(operation: Operation): string {
    const ssId = operation.meta?.spreadsheetId as string | undefined;
    const range = operation.meta?.range as string | undefined;
    if (ssId && range) {
      return `${ssId}:${range}`;
    }
    // No dedup info — use unique key so it's never deduplicated
    return `__seq_${this.seqCounter++}`;
  }

  /**
   * Add a write operation to the queue.
   * If an operation for the same range already exists, it is replaced
   * (last-write-wins), matching GAS's internal behavior.
   */
  enqueue(operation: Operation): void {
    const key = this.dedupKey(operation);

    if (!this.ops.has(key)) {
      // First write to this range — record insertion order
      this.order.push(key);
    }
    // Always store the latest operation (overwrites prior if exists)
    this.ops.set(key, operation);
  }

  /**
   * Get all pending operations in insertion order (deduplicated).
   */
  getPending(): ReadonlyArray<Operation> {
    return this.order.map((key) => this.ops.get(key)!);
  }

  /**
   * Get the number of pending (deduplicated) operations.
   */
  get length(): number {
    return this.ops.size;
  }

  /**
   * Group pending operations by spreadsheetId for efficient batching.
   * Operations without a spreadsheetId are grouped under '__ungrouped__'.
   */
  groupBySpreadsheet(): Map<string, Operation[]> {
    const groups = new Map<string, Operation[]>();

    for (const key of this.order) {
      const op = this.ops.get(key)!;
      const groupKey = op.meta?.spreadsheetId as string ?? '__ungrouped__';
      const group = groups.get(groupKey) ?? [];
      group.push(op);
      groups.set(groupKey, group);
    }

    return groups;
  }

  /**
   * Process all queued operations.
   * Groups by spreadsheetId and delegates to the executor.
   * Deduplication ensures only the last write per range is sent.
   *
   * @param executor - Async function that processes a batch of operations
   * @returns Number of operations processed
   */
  async flush(
    executor: (operations: Operation[]) => Promise<void>
  ): Promise<number> {
    const total = this.ops.size;

    if (total === 0) return 0;

    const groups = this.groupBySpreadsheet();

    // Execute each group in parallel (different spreadsheets are independent)
    const promises = Array.from(groups.values()).map((ops) => executor(ops));
    await Promise.all(promises);

    this.order = [];
    this.ops.clear();
    this.seqCounter = 0;
    return total;
  }

  /**
   * Remove all queued operations targeting a specific sheet.
   *
   * Called when a sheet is deleted — any pending writes to that sheet
   * are moot and would fail at flush time since the sheet no longer exists.
   *
   * Matches operations where params.range is exactly `'sheetName'`
   * (e.g., Sheet.clear()) or starts with `'sheetName'!`
   * (e.g., Range.setValue on that sheet).
   *
   * @param spreadsheetId - The spreadsheet containing the deleted sheet
   * @param sheetName - The name of the deleted sheet
   * @returns Number of operations removed
   */
  removeBySheet(spreadsheetId: string, sheetName: string): number {
    const quotedName = `'${sheetName}'`;
    const toRemove: string[] = [];

    for (const [key, op] of this.ops.entries()) {
      const opSsId = op.meta?.spreadsheetId as string | undefined;
      if (opSsId !== spreadsheetId) continue;

      const range = (op.params as Record<string, unknown>)?.range as string | undefined;
      if (
        range &&
        (range === quotedName || range.startsWith(quotedName + '!'))
      ) {
        toRemove.push(key);
      }
    }

    for (const key of toRemove) {
      this.ops.delete(key);
      const idx = this.order.indexOf(key);
      if (idx !== -1) this.order.splice(idx, 1);
    }

    return toRemove.length;
  }

  /**
   * Clear all pending operations without executing.
   */
  clear(): void {
    this.order = [];
    this.ops.clear();
    this.seqCounter = 0;
  }
}
