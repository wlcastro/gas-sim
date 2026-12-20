// ============================================================
// Tests: Utilities.formatDate against real Apps Script output
// ============================================================
// The fixture holds what Apps Script returned for the probe scripts
// run on 2026-12-20 (fixtures/gas-probe-formatDate.json).
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createUtilitiesFactory } from './Utilities';

interface ProbeCase {
  source: string;
  date: string;
  timeZone: string;
  format: string;
  expected?: string;
  error?: string;
}

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'gas-probe-formatDate.json'), 'utf8')
) as { cases: ProbeCase[] };

describe('GAS Fidelity — Utilities.formatDate', () => {
  const utilities = createUtilitiesFactory('en_GB');

  for (const c of fixture.cases) {
    const title = `${c.source}: ${c.date} in ${c.timeZone} with "${c.format}"`;
    it(title, () => {
      const run = () => utilities.formatDate(new Date(c.date), c.timeZone, c.format);
      if (c.error !== undefined) {
        assert.throws(run, { name: 'Exception', message: c.error });
      } else {
        assert.equal(run(), c.expected);
      }
    });
  }
});
