// ============================================================
// Tests: ValueCache
// ============================================================

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ValueCache } from './ValueCache';

describe('ValueCache', () => {
  let cache: ValueCache;

  beforeEach(() => {
    cache = new ValueCache();
  });

  // ----------------------------------------------------------
  // Single values
  // ----------------------------------------------------------

  it('starts empty', () => {
    assert.equal(cache.size, 0);
  });

  it('set and get a single value', () => {
    cache.set('ss-1', 'A1', 'hello');
    const result = cache.get('ss-1', 'A1');
    assert.equal(result.hit, true);
    if (result.hit) {
      assert.equal(result.value, 'hello');
    }
  });

  it('returns miss for uncached key', () => {
    const result = cache.get('ss-1', 'A1');
    assert.equal(result.hit, false);
  });

  it('distinguishes different ranges in same spreadsheet', () => {
    cache.set('ss-1', 'A1', 'val-A1');
    cache.set('ss-1', 'B2', 'val-B2');

    const a1 = cache.get('ss-1', 'A1');
    const b2 = cache.get('ss-1', 'B2');
    assert.equal(a1.hit, true);
    assert.equal(b2.hit, true);
    if (a1.hit) assert.equal(a1.value, 'val-A1');
    if (b2.hit) assert.equal(b2.value, 'val-B2');
  });

  it('distinguishes same range in different spreadsheets', () => {
    cache.set('ss-1', 'A1', 'from-ss1');
    cache.set('ss-2', 'A1', 'from-ss2');

    const ss1 = cache.get('ss-1', 'A1');
    const ss2 = cache.get('ss-2', 'A1');
    if (ss1.hit) assert.equal(ss1.value, 'from-ss1');
    if (ss2.hit) assert.equal(ss2.value, 'from-ss2');
  });

  it('overwrites previous value for same key', () => {
    cache.set('ss-1', 'A1', 'first');
    cache.set('ss-1', 'A1', 'second');

    const result = cache.get('ss-1', 'A1');
    assert.equal(result.hit, true);
    if (result.hit) assert.equal(result.value, 'second');
  });

  it('caches falsy values correctly (0, null, empty string)', () => {
    cache.set('ss-1', 'A1', 0);
    cache.set('ss-1', 'A2', null);
    cache.set('ss-1', 'A3', '');

    const r1 = cache.get('ss-1', 'A1');
    const r2 = cache.get('ss-1', 'A2');
    const r3 = cache.get('ss-1', 'A3');

    assert.equal(r1.hit, true);
    assert.equal(r2.hit, true);
    assert.equal(r3.hit, true);
    if (r1.hit) assert.equal(r1.value, 0);
    if (r2.hit) assert.equal(r2.value, null);
    if (r3.hit) assert.equal(r3.value, '');
  });

  // ----------------------------------------------------------
  // 2D values (setValues/getValues)
  // ----------------------------------------------------------

  it('set and get 2D values', () => {
    const values = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    cache.setValues('ss-1', 'A1:B2', values);

    const result = cache.getValues('ss-1', 'A1:B2');
    assert.equal(result.hit, true);
    if (result.hit) {
      assert.deepEqual(result.values, values);
    }
  });

  it('setValues also caches top-left cell for getValue', () => {
    const values = [
      ['top-left', 'b'],
      ['c', 'd'],
    ];
    cache.setValues('ss-1', 'A1:B2', values);

    // The top-left cell should be available via get()
    const single = cache.get('ss-1', 'A1:B2');
    assert.equal(single.hit, true);
    if (single.hit) assert.equal(single.value, 'top-left');
  });

  it('getValues returns miss for uncached range', () => {
    const result = cache.getValues('ss-1', 'A1:B2');
    assert.equal(result.hit, false);
  });

  // ----------------------------------------------------------
  // Clear
  // ----------------------------------------------------------

  it('clear removes all cached values', () => {
    cache.set('ss-1', 'A1', 'hello');
    cache.setValues('ss-1', 'A1:B2', [['a']]);
    assert.ok(cache.size > 0);

    cache.clear();
    assert.equal(cache.size, 0);
    assert.equal(cache.get('ss-1', 'A1').hit, false);
    assert.equal(cache.getValues('ss-1', 'A1:B2').hit, false);
  });

  // ----------------------------------------------------------
  // Static key
  // ----------------------------------------------------------

  it('generates deterministic keys', () => {
    const key1 = ValueCache.key('ss-1', 'A1');
    const key2 = ValueCache.key('ss-1', 'A1');
    assert.equal(key1, key2);
    assert.equal(key1, 'ss-1:A1');
  });
});
