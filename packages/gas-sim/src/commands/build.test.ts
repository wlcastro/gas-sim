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

describe('buildManifest with files/appsscript.json', () => {
  const base = {
    timeZone: 'America/Sao_Paulo',
    oauthScopes: ['https://www.googleapis.com/auth/spreadsheets'],
    webapp: { access: 'ANYONE', executeAs: 'USER_DEPLOYING' },
    exceptionLogging: 'NONE',
    dependencies: {
      enabledAdvancedServices: [{ userSymbol: 'Drive', serviceId: 'drive', version: 'v3' }],
      libraries: [{ userSymbol: 'Dates', libraryId: '1Dates', version: '7' }],
    },
  };

  it('keeps every key of the base and its time zone', () => {
    const { manifest, warnings } = buildManifest(config({ libraries: { Dates: './dates' } }), base);
    assert.deepEqual(manifest, {
      timeZone: 'America/Sao_Paulo',
      dependencies: base.dependencies,
      exceptionLogging: 'NONE',
      runtimeVersion: 'V8',
      oauthScopes: base.oauthScopes,
      webapp: base.webapp,
    });
    assert.deepEqual(warnings, []);
  });

  it('accepts the same time zone in both places', () => {
    const { manifest } = buildManifest(config({ timeZone: 'America/Sao_Paulo' }), base);
    assert.equal(manifest.timeZone, 'America/Sao_Paulo');
  });

  it('rejects a time zone that differs from the base', () => {
    assert.throws(
      () => buildManifest(config({ timeZone: 'Asia/Tokyo' }), base),
      /timeZone 'Asia\/Tokyo' but files\/appsscript.json has 'America\/Sao_Paulo'/
    );
  });

  it('warns about the fallback naming both places', () => {
    const { manifest, warnings } = buildManifest(config(), {});
    assert.equal(manifest.timeZone, FALLBACK_TIME_ZONE);
    assert.match(warnings[0], /Neither gas.config.js nor files\/appsscript.json has a timeZone/);
  });

  it('takes scriptId and version from the base for a path-only library', () => {
    const { manifest } = buildManifest(config({ libraries: { Dates: { path: './dates' } } }), base);
    assert.deepEqual(manifest.dependencies.libraries, base.dependencies.libraries);
  });

  it('accepts a library that matches the base, with a numeric version', () => {
    const { manifest } = buildManifest(
      config({ libraries: { Dates: { path: './dates', scriptId: '1Dates', version: 7, developmentMode: false } } }),
      base
    );
    assert.deepEqual(manifest.dependencies.libraries, base.dependencies.libraries);
  });

  it('adds config libraries that the base does not have', () => {
    const { manifest } = buildManifest(
      config({
        libraries: {
          Dates: './dates',
          Strings: { path: './strings', scriptId: '1Str', version: 'stable' },
        },
      }),
      base
    );
    assert.deepEqual(manifest.dependencies.libraries, [
      { userSymbol: 'Dates', libraryId: '1Dates', version: '7' },
      { userSymbol: 'Strings', libraryId: '1Str', version: 'stable' },
    ]);
  });

  it('rejects a library that names another script or version than the base', () => {
    assert.throws(
      () => buildManifest(
        config({ libraries: { Dates: { path: './dates', scriptId: '1Other', version: 8 } } }),
        base
      ),
      /Dates: gas.config.js has libraryId 1Other, version 8; files\/appsscript.json has libraryId 1Dates, version 7/
    );
  });

  it('keeps a library only in the base and warns that run cannot load it', () => {
    const { manifest, warnings } = buildManifest(config(), base);
    assert.deepEqual(manifest.dependencies.libraries, base.dependencies.libraries);
    assert.match(warnings.join('\n'), /Library "Dates" is in files\/appsscript.json but not in gas.config.js/);
  });

  it('warns when the base runtime is not V8', () => {
    const { manifest, warnings } = buildManifest(
      config({ timeZone: 'Etc/GMT' }),
      { runtimeVersion: 'DEPRECATED_ES5' }
    );
    assert.equal(manifest.runtimeVersion, 'DEPRECATED_ES5');
    assert.match(warnings[0], /runtimeVersion 'DEPRECATED_ES5'/);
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

  it('builds the manifest on files/appsscript.json and does not copy it as code', () => {
    withProject(
      {
        'files/Code.js': 'function main() {}\n',
        'files/appsscript.json': JSON.stringify({ timeZone: 'America/Sao_Paulo', oauthScopes: ['s'] }),
      },
      "module.exports = { services: [] };",
      (dir) => {
        const result = buildProject(dir);
        assert.deepEqual(result.files.map((f) => f.name), ['Code.gs']);
        assert.equal(result.manifest.timeZone, 'America/Sao_Paulo');
        assert.deepEqual(result.manifest.oauthScopes, ['s']);
        assert.deepEqual(result.warnings, []);
      }
    );
  });

  it('copies .html files as they are, next to the .gs files', () => {
    withProject(
      {
        'files/Code.js': 'function main() {}\n',
        'files/Sidebar.html': '<p><?= name ?></p>\n',
        'files/ui/Dialog.html': '<div></div>\n',
      },
      "module.exports = { services: [], timeZone: 'Etc/GMT' };",
      (dir) => {
        const result = buildProject(dir);
        assert.deepEqual(result.files, [
          { name: 'Code.gs', source: 'function main() {}\n' },
          { name: 'Sidebar.html', source: '<p><?= name ?></p>\n' },
          { name: 'ui/Dialog.html', source: '<div></div>\n' },
        ]);
        assert.deepEqual(result.warnings, []);
      }
    );
  });

  it('warns about files that are neither .js nor .html', () => {
    withProject(
      {
        'files/Code.js': 'function main() {}\n',
        'files/Old.gs': 'function old() {}\n',
        'files/notes.txt': 'todo\n',
        'files/.clasp.json': '{}',
      },
      "module.exports = { services: [], timeZone: 'Etc/GMT' };",
      (dir) => {
        const result = buildProject(dir);
        assert.deepEqual(result.files.map((f) => f.name), ['Code.gs']);
        assert.equal(result.warnings.length, 1);
        assert.match(result.warnings[0], /Left out 2 file\(s\) that are neither \.js nor \.html: Old\.gs, notes\.txt/);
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
