// ============================================================
// Tests: ConfigLoader — logStyle
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, LOG_STYLES } from './ConfigLoader';

function withConfig(body: string, fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-config-'));
  try {
    fs.writeFileSync(path.join(dir, 'gas.config.js'), body);
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('loadConfig — logStyle', () => {
  it('leaves logStyle undefined when it is not set', () => {
    withConfig('module.exports = { services: [] };', (dir) => {
      assert.equal(loadConfig(dir).logStyle, undefined);
    });
  });

  it('accepts every known style', () => {
    for (const style of LOG_STYLES) {
      withConfig(`module.exports = { services: [], logStyle: '${style}' };`, (dir) => {
        assert.equal(loadConfig(dir).logStyle, style);
      });
    }
  });

  it('rejects an unknown style and lists the valid ones', () => {
    withConfig("module.exports = { services: [], logStyle: 'fancy' };", (dir) => {
      assert.throws(
        () => loadConfig(dir),
        /config\.logStyle must be one of: box, lines, bar, rail, plain/
      );
    });
  });
});
