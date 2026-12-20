// ============================================================
// Tests: process time zone — apply and restore TZ
// ============================================================

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { applyProcessTimeZone } from './processTimeZone';

const original = process.env.TZ;

afterEach(() => {
  if (original === undefined) delete process.env.TZ;
  else process.env.TZ = original;
});

describe('applyProcessTimeZone', () => {
  it('makes local time follow the zone and restores the previous TZ', () => {
    process.env.TZ = 'America/Sao_Paulo';
    const restore = applyProcessTimeZone('Asia/Kolkata');
    assert.equal(new Date(0).getTimezoneOffset(), -330);
    restore();
    assert.equal(process.env.TZ, 'America/Sao_Paulo');
    assert.equal(new Date(Date.UTC(2026, 0, 15)).getTimezoneOffset(), 180);
  });

  it('removes TZ on restore when it was not set', () => {
    delete process.env.TZ;
    applyProcessTimeZone('Asia/Tokyo')();
    assert.equal('TZ' in process.env, false);
  });

  it('throws and leaves TZ unchanged when Node cannot apply the zone', () => {
    process.env.TZ = 'Asia/Tokyo';
    assert.throws(() => applyProcessTimeZone('+03:00'), /could not apply the time zone '\+03:00'/);
    assert.equal(process.env.TZ, 'Asia/Tokyo');
  });
});
