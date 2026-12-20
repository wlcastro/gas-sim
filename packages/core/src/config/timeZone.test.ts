// ============================================================
// Tests: script time zone — fallback and validation
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK_TIME_ZONE, isValidTimeZone, resolveScriptTimeZone } from './timeZone';

describe('resolveScriptTimeZone', () => {
  it('uses config.timeZone when it is set', () => {
    assert.deepEqual(resolveScriptTimeZone({ timeZone: 'America/Sao_Paulo' }), {
      timeZone: 'America/Sao_Paulo',
      isFallback: false,
    });
  });

  it('falls back to Etc/GMT when config.timeZone is not set', () => {
    assert.equal(FALLBACK_TIME_ZONE, 'Etc/GMT');
    assert.deepEqual(resolveScriptTimeZone({}), {
      timeZone: FALLBACK_TIME_ZONE,
      isFallback: true,
    });
  });
});

describe('isValidTimeZone', () => {
  for (const zone of ['America/Sao_Paulo', 'Asia/Kolkata', 'UTC', 'Etc/GMT', 'Etc/GMT+3']) {
    it(`accepts ${zone}`, () => {
      assert.equal(isValidTimeZone(zone), true);
    });
  }

  for (const value of ['Mars/Olympus', '', ' ', 3, undefined, '+03:00', '-0300', 'america/sao_paulo', 'Asia/kolkata']) {
    it(`rejects ${JSON.stringify(value)}`, () => {
      assert.equal(isValidTimeZone(value), false);
    });
  }
});
