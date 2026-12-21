// ============================================================
// Tests: run command — time zone and manifest warnings
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GasConfig } from '@gas-sim/core';
import { manifestWarnings, timeZoneWarning } from './run';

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

describe('timeZoneWarning with files/appsscript.json', () => {
  it('says nothing when the manifest has the time zone', () => {
    assert.equal(timeZoneWarning(config(), { timeZone: 'Asia/Tokyo' }), undefined);
  });

  it('names both places when neither has a time zone', () => {
    assert.match(
      timeZoneWarning(config(), {}) ?? '',
      /Neither gas.config.js nor files\/appsscript.json has a timeZone, so the run uses Etc\/GMT/
    );
  });

  it('warns that the zones differ and that the run uses the config', () => {
    assert.match(
      timeZoneWarning(config({ timeZone: 'America/Sao_Paulo' }), { timeZone: 'Asia/Tokyo' }) ?? '',
      /The run uses 'America\/Sao_Paulo', and gas-sim build refuses/
    );
  });
});

describe('manifestWarnings', () => {
  it('says nothing without a manifest', () => {
    assert.deepEqual(manifestWarnings(config(), undefined), []);
  });

  it('warns about libraries the config does not load', () => {
    const warnings = manifestWarnings(config({ libraries: { Known: './known' } }), {
      dependencies: {
        libraries: [
          { userSymbol: 'Known', libraryId: '1K', version: '1' },
          { userSymbol: 'Remote', libraryId: '1R', version: '2' },
        ],
      },
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Library "Remote" is in files\/appsscript.json but not in gas.config.js/);
  });

  it('warns about advanced services', () => {
    const warnings = manifestWarnings(config(), {
      dependencies: {
        enabledAdvancedServices: [
          { userSymbol: 'Drive', serviceId: 'drive', version: 'v3' },
          { userSymbol: 'Gmail', serviceId: 'gmail', version: 'v1' },
        ],
      },
    });
    assert.deepEqual(warnings.length, 1);
    assert.match(warnings[0], /advanced services that gas-sim does not simulate: Drive, Gmail/);
  });
});
