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
      source: 'config',
    });
  });

  it('uses the manifest time zone when the config has none', () => {
    assert.deepEqual(resolveScriptTimeZone({}, { timeZone: 'Asia/Tokyo' }), {
      timeZone: 'Asia/Tokyo',
      isFallback: false,
      source: 'manifest',
    });
  });

  it('prefers the config and reports a different manifest time zone', () => {
    assert.deepEqual(
      resolveScriptTimeZone({ timeZone: 'America/Sao_Paulo' }, { timeZone: 'Asia/Tokyo' }),
      {
        timeZone: 'America/Sao_Paulo',
        isFallback: false,
        source: 'config',
        conflict: { config: 'America/Sao_Paulo', manifest: 'Asia/Tokyo' },
      }
    );
  });

  it('reports no conflict when both name the same zone', () => {
    const resolved = resolveScriptTimeZone({ timeZone: 'Asia/Tokyo' }, { timeZone: 'Asia/Tokyo' });
    assert.equal(resolved.conflict, undefined);
  });

  it('falls back to Etc/GMT when config.timeZone is not set', () => {
    assert.equal(FALLBACK_TIME_ZONE, 'Etc/GMT');
    assert.deepEqual(resolveScriptTimeZone({}), {
      timeZone: FALLBACK_TIME_ZONE,
      isFallback: true,
      source: 'fallback',
    });
    assert.equal(resolveScriptTimeZone({}, {}).source, 'fallback');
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
