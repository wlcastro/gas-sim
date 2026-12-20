// ============================================================
// Tests: build command — manifest, files and output folder
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GasConfig } from '@gas-sim/core';
import {
  buildManifest,
  buildProject,
  checkOutDir,
  writeBuild,
  FALLBACK_TIME_ZONE,
} from './build';

function config(overrides: Partial<GasConfig> = {}): GasConfig {
  return { files: './files', entry: null, services: [], libraries: {}, ...overrides };
}

function withProject(
  files: Record<string, string>,
  configBody: string,
  fn: (dir: string) => void
): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-build-'));
  try {
    fs.writeFileSync(path.join(dir, 'gas.config.js'), configBody);
    for (const [name, source] of Object.entries(files)) {
      const target = path.join(dir, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, source);
    }
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('buildManifest', () => {
  it('writes the time zone, V8 and Stackdriver logging', () => {
    const { manifest, warnings } = buildManifest(config({ timeZone: 'America/Sao_Paulo' }));
    assert.deepEqual(manifest, {
      timeZone: 'America/Sao_Paulo',
      dependencies: {},
      exceptionLogging: 'STACKDRIVER',
      runtimeVersion: 'V8',
    });
    assert.deepEqual(warnings, []);
  });

  it('falls back to a fixed time zone and warns when timeZone is unset', () => {
    const { manifest, warnings } = buildManifest(config());
    assert.equal(manifest.timeZone, FALLBACK_TIME_ZONE);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /no timeZone/);
  });

  it('writes each library as a dependencies.libraries entry', () => {
    const { manifest } = buildManifest(config({
      timeZone: 'Etc/GMT',
      libraries: {
        MyLib: { path: './lib', scriptId: '1AbC', version: 3 },
        Dev: { path: './dev', scriptId: '1XyZ', version: 'stable', developmentMode: true },
      },
    }));
    assert.deepEqual(manifest.dependencies.libraries, [
      { userSymbol: 'MyLib', libraryId: '1AbC', version: '3' },
      { userSymbol: 'Dev', libraryId: '1XyZ', version: 'stable', developmentMode: true },
    ]);
  });

  it('rejects libraries without scriptId and names them all', () => {
    assert.throws(
      () => buildManifest(config({
        libraries: { Utils: './utils', Dates: { path: './dates' } },
      })),
      /Library "Utils", "Dates" has no scriptId/
    );
  });
});

describe('buildProject', () => {
  it('turns every .js file into a .gs file with the same path', () => {
    withProject(
      {
        'files/Code.js': 'function main() {}\n',
        'files/utils/date.js': 'function today() {}\n',
      },
      "module.exports = { services: [], timeZone: 'Etc/GMT' };",
      (dir) => {
        const result = buildProject(dir);
        assert.deepEqual(result.files, [
          { name: 'Code.gs', source: 'function main() {}\n' },
          { name: 'utils/date.gs', source: 'function today() {}\n' },
        ]);
      }
    );
  });

  it('leaves the playground out', () => {
    withProject(
      {
        'files/Code.js': 'function main() {}\n',
        'playground/try.js': 'function tryIt() { main(); }\n',
      },
      "module.exports = { services: [], timeZone: 'Etc/GMT', playground: './playground' };",
      (dir) => {
        const names = buildProject(dir).files.map((f) => f.name);
        assert.deepEqual(names, ['Code.gs']);
      }
    );
  });
});

describe('checkOutDir and writeBuild', () => {
  const projectDir = path.join(os.tmpdir(), 'gas-sim-build-check');

  it('rejects the project folder and its parents', () => {
    assert.throws(() => checkOutDir(projectDir, projectDir, config()), /must not be the project folder/);
    assert.throws(() => checkOutDir(os.tmpdir(), projectDir, config()), /must not be the project folder/);
  });

  it('rejects a folder that overlaps files or the playground', () => {
    assert.throws(
      () => checkOutDir(path.join(projectDir, 'files', 'out'), projectDir, config()),
      /must not overlap the source folder/
    );
    assert.throws(
      () => checkOutDir(path.join(projectDir, 'play'), projectDir, config({ playground: './play' })),
      /must not overlap the source folder/
    );
  });

  it('leaves a non-empty folder alone unless it holds an earlier build', () => {
    withProject({ 'files/Code.js': '', 'dist/notes.txt': 'mine' }, 'module.exports = {};', (dir) => {
      const outDir = path.join(dir, 'dist');
      assert.throws(() => checkOutDir(outDir, dir, config()), /holds no earlier build/);

      fs.writeFileSync(path.join(outDir, 'appsscript.json'), '{}');
      assert.doesNotThrow(() => checkOutDir(outDir, dir, config()));
    });
  });

  it('replaces an earlier build', () => {
    withProject({ 'dist/appsscript.json': '{}', 'dist/Old.gs': 'old' }, 'module.exports = {};', (dir) => {
      const outDir = path.join(dir, 'dist');
      const { manifest } = buildManifest(config({ timeZone: 'Etc/GMT' }));
      writeBuild(outDir, { files: [{ name: 'sub/New.gs', source: 'new' }], manifest, warnings: [] });

      assert.equal(fs.existsSync(path.join(outDir, 'Old.gs')), false);
      assert.equal(fs.readFileSync(path.join(outDir, 'sub', 'New.gs'), 'utf8'), 'new');
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(outDir, 'appsscript.json'), 'utf8')),
        manifest
      );
    });
  });
});
