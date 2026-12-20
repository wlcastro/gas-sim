// ============================================================
// Tests: formatDate — SimpleDateFormat rules not covered by the probes
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compilePattern, formatJavaDate, InvalidPatternError } from './formatDate';
import { getJavaTimeZone, isIntlTimeZone } from './javaTimeZone';
import { JAVA_ZONES } from './javaTimeZoneData';

const at = (iso: string) => new Date(iso).getTime();

describe('compilePattern', () => {
  it('splits fields and literals', () => {
    assert.deepEqual(compilePattern("yyyy-MM 'at' h"), [
      { letter: 'y', count: 4 },
      { literal: '-' },
      { letter: 'M', count: 2 },
      { literal: ' at ' },
      { letter: 'h', count: 1 },
    ]);
  });

  it('rejects more than three X', () => {
    assert.throws(() => compilePattern('XXXX'), InvalidPatternError);
  });

  it('rejects letters SimpleDateFormat does not know', () => {
    for (const p of ['x', 'o', 'T', 'q', 'B']) {
      assert.throws(() => compilePattern(p), InvalidPatternError, p);
    }
  });

  it('passes digits, punctuation and non-ASCII letters through', () => {
    assert.equal(formatJavaDate(0, 'UTC', '2026 é ç/'), '2026 é ç/');
  });
});

describe('formatJavaDate fields', () => {
  it('prints midnight as 24 with k and 12 with h', () => {
    assert.equal(formatJavaDate(at('2026-01-15T00:30:00Z'), 'UTC', 'k h K H a'), '24 12 0 0 AM');
  });

  it('prints noon as 12 with h and 0 with K', () => {
    assert.equal(formatJavaDate(at('2026-01-15T12:00:00Z'), 'UTC', 'k h K H a'), '12 12 0 12 PM');
  });

  it('counts weeks of the month from Sunday', () => {
    // 2026-08-01 is a Saturday, so the 2nd starts week 2.
    assert.equal(formatJavaDate(at('2026-08-02T12:00:00Z'), 'UTC', 'W F'), '2 1');
  });

  it('keeps EST at -05:00 all year', () => {
    assert.equal(formatJavaDate(at('2026-07-15T12:00:00Z'), 'EST', 'Z z'), '-0500 EST');
  });
});

describe('Java time zones', () => {
  it('normalizes custom IDs', () => {
    assert.equal(getJavaTimeZone('GMT+0530').id, 'GMT+05:30');
    assert.equal(getJavaTimeZone('GMT-3').id, 'GMT-03:00');
    assert.equal(getJavaTimeZone('GMT+24').id, 'GMT');
    assert.equal(getJavaTimeZone('GMT+5:3').id, 'GMT');
  });

  it('falls back to GMT for unknown IDs, case-sensitively', () => {
    for (const id of ['Mars/Olympus', 'america/sao_paulo', 'UTC+3', 'BRT', 'Z', '']) {
      assert.equal(getJavaTimeZone(id).id, 'GMT', id);
    }
  });

  it('can compute offsets for every zone Java knows', () => {
    const missing = Object.entries(JAVA_ZONES)
      .filter(([, [iana]]) => !isIntlTimeZone(iana))
      .map(([id]) => id);
    assert.deepEqual(missing, []);
  });
});
