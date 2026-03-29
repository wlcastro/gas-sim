// ============================================================
// ValueCache — Intra-execution cache for cell values
// ============================================================
// Replicates GAS's internal write-through cache behavior:
//   - setValue() stores the value here AND enqueues the operation
//   - getValue() checks here first; only calls SyncBridge on miss
//   - Lifetime: one execution cycle (cleared after flush)
//
// Keys are formatted as "spreadsheetId:a1Notation"
// ============================================================

export class ValueCache {
  private readonly cache = new Map<string, unknown>();

  /**
   * Build a cache key from spreadsheet ID and range notation.
   */
  static key(spreadsheetId: string, a1Notation: string): string {
    return `${spreadsheetId}:${a1Notation}`;
  }

  /**
   * Store a single cell value.
   */
  set(spreadsheetId: string, a1Notation: string, value: unknown): void {
    this.cache.set(ValueCache.key(spreadsheetId, a1Notation), value);
  }

  /**
   * Store a 2D array of values for a range.
   * Stored with a `__values__` prefix to distinguish from single-cell cache.
   */
  setValues(
    spreadsheetId: string,
    a1Notation: string,
    values: unknown[][]
  ): void {
    this.cache.set(
      `__values__:${ValueCache.key(spreadsheetId, a1Notation)}`,
      values
    );
    // Also cache the top-left cell for single getValue() calls
    if (values.length > 0 && values[0].length > 0) {
      this.set(spreadsheetId, a1Notation, values[0][0]);
    }
  }

  /**
   * Get a single cell value from cache.
   * Returns { hit: true, value } if found, { hit: false } if not cached.
   */
  get(
    spreadsheetId: string,
    a1Notation: string
  ): { hit: true; value: unknown } | { hit: false } {
    const key = ValueCache.key(spreadsheetId, a1Notation);
    if (this.cache.has(key)) {
      return { hit: true, value: this.cache.get(key) };
    }
    return { hit: false };
  }

  /**
   * Get a 2D array of values from cache.
   * Returns { hit: true, values } if found, { hit: false } if not cached.
   */
  getValues(
    spreadsheetId: string,
    a1Notation: string
  ): { hit: true; values: unknown[][] } | { hit: false } {
    const key = `__values__:${ValueCache.key(spreadsheetId, a1Notation)}`;
    if (this.cache.has(key)) {
      return { hit: true, values: this.cache.get(key) as unknown[][] };
    }
    return { hit: false };
  }

  /**
   * Clear all cached entries whose key starts with a given prefix.
   * Used when a sheet is cleared — all ranges in that sheet are invalidated.
   *
   * @param spreadsheetId - The spreadsheet ID
   * @param rangePrefix - The range prefix to match (e.g., "'Sheet1'")
   */
  clearByPrefix(spreadsheetId: string, rangePrefix: string): void {
    const fullPrefix = `${spreadsheetId}:${rangePrefix}`;
    const valuesPrefix = `__values__:${fullPrefix}`;

    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(fullPrefix) || key.startsWith(valuesPrefix)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Number of cached entries.
   */
  get size(): number {
    return this.cache.size;
  }

  /**
   * Clear the entire cache (called after flush or at end of execution).
   */
  clear(): void {
    this.cache.clear();
  }
}
