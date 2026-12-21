// ============================================================
// Tests: project manifest — files/appsscript.json
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getProjectManifestPath, loadProjectManifest } from './manifest';

function withManifest(contents: string | undefined, fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-manifest-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    if (contents !== undefined) fs.writeFileSync(path.join(dir, 'src', 'appsscript.json'), contents);
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const config = { files: './src' };

describe('loadProjectManifest', () => {
  it('looks for appsscript.json inside config.files', () => {
    assert.equal(getProjectManifestPath(config, '/p'), path.join('/p', 'src', 'appsscript.json'));
  });

  it('returns undefined when the project has no manifest', () => {
    withManifest(undefined, (dir) => {
      assert.equal(loadProjectManifest(config, dir), undefined);
    });
  });

  it('returns every key of the manifest', () => {
    const manifest = {
      timeZone: 'America/Sao_Paulo',
      oauthScopes: ['https://www.googleapis.com/auth/spreadsheets'],
      webapp: { access: 'ANYONE', executeAs: 'USER_DEPLOYING' },
      dependencies: {
        libraries: [{ userSymbol: 'Lib', libraryId: '1AbC', version: '3' }],
        enabledAdvancedServices: [{ userSymbol: 'Drive', serviceId: 'drive', version: 'v3' }],
      },
    };
    withManifest(JSON.stringify(manifest), (dir) => {
      assert.deepEqual(loadProjectManifest(config, dir), manifest);
    });
  });

  it('rejects a file that is not JSON', () => {
    withManifest('{ timeZone: ', (dir) => {
      assert.throws(() => loadProjectManifest(config, dir), /is not valid JSON/);
    });
  });

  it('rejects a time zone that is not IANA', () => {
    withManifest(JSON.stringify({ timeZone: 'GMT-3' }), (dir) => {
      assert.throws(() => loadProjectManifest(config, dir), /"timeZone" must be an IANA time zone/);
    });
  });

  it('rejects a library entry without libraryId', () => {
    withManifest(JSON.stringify({ dependencies: { libraries: [{ userSymbol: 'Lib', version: '1' }] } }), (dir) => {
      assert.throws(() => loadProjectManifest(config, dir), /libraries\[0\] needs a "libraryId"/);
    });
  });
});
