// ============================================================
// Tests: run command — time zone fallback warning
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GasConfig } from '@gas-sim/core';
import { timeZoneWarning } from './run';

const config = (extra: Partial<GasConfig> = {}): GasConfig => ({
  files: './files',
  entry: null,
  services: [],
  libraries: {},
  ...extra,
});

describe('timeZoneWarning', () => {
  it('warns that the run uses Etc/GMT when timeZone is not set', () => {
    assert.match(timeZoneWarning(config()) ?? '', /no timeZone, so the run uses Etc\/GMT/);
  });

  it('says nothing when timeZone is set', () => {
    assert.equal(timeZoneWarning(config({ timeZone: 'America/Sao_Paulo' })), undefined);
  });

  it('says nothing when there is no config to read', () => {
    assert.equal(timeZoneWarning(undefined), undefined);
  });
});
