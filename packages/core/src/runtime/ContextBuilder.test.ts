// ============================================================
// Tests: ContextBuilder & VM Isolation
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadUserCode, listProjectFiles, loadPlaygroundFiles, buildContext, loadLibraryCode, buildLibraryNamespace } from './ContextBuilder';
import { Runtime } from './Runtime';
import type { SyncExecutor, SyncOperation } from '../types';

// === Stub SyncExecutor (never called in these tests) ===
const stubSyncExecutor: SyncExecutor = {
  execute<T>(_op: SyncOperation): T {
    throw new Error('SyncExecutor should not be called in these tests');
  },
};

function createTestRuntime(): Runtime {
  return new Runtime(stubSyncExecutor);
}

// === Helper: create temp project with files ===
function createTempProject(files: Record<string, string>): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-test-'));
  const filesDir = path.join(tmpDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  for (const [name, content] of Object.entries(files)) {
    const filePath = path.join(filesDir, name);
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, content);
  }

  return tmpDir;
}

/**
 * Create a temp library directory with files/ subdirectory.
 * Optionally writes a gas.config.js if gasConfig is provided.
 */
function createTempLibrary(
  files: Record<string, string>,
  gasConfig?: Record<string, unknown>
): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-lib-'));
  const filesDir = path.join(tmpDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  for (const [name, content] of Object.entries(files)) {
    const filePath = path.join(filesDir, name);
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, content);
  }

  if (gasConfig) {
    fs.writeFileSync(
      path.join(tmpDir, 'gas.config.js'),
      `module.exports = ${JSON.stringify(gasConfig, null, 2)};`
    );
  }

  return tmpDir;
}

function cleanupTempProject(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

// ============================================================
// loadUserCode
// ============================================================

describe('loadUserCode', () => {
  it('loads and concatenates all .js files from the files directory', () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { return 1; }',
      'Utils.js': 'function helper() { return 2; }',
    });

    try {
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      assert.ok(code.includes('function main()'));
      assert.ok(code.includes('function helper()'));
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('sorts files alphabetically', () => {
    const tmpDir = createTempProject({
      'Zebra.js': '// zebra',
      'Alpha.js': '// alpha',
      'Middle.js': '// middle',
    });

    try {
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      const alphaPos = code.indexOf('// alpha');
      const middlePos = code.indexOf('// middle');
      const zebraPos = code.indexOf('// zebra');
      assert.ok(alphaPos < middlePos, 'Alpha should come before Middle');
      assert.ok(middlePos < zebraPos, 'Middle should come before Zebra');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('loads .js files from nested directories and skips dot-files and non-.js files', () => {
    const tmpDir = createTempProject({
      'Code.js': '// root',
      'lib/deep/Helper.js': '// nested',
      'notes.txt': '// not-js',
      '.hidden.js': '// hidden-file',
      '.cache/Ignored.js': '// hidden-dir',
    });

    try {
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      assert.ok(code.includes('// root'));
      assert.ok(code.includes('// nested'));
      assert.ok(!code.includes('// not-js'));
      assert.ok(!code.includes('// hidden-file'));
      assert.ok(!code.includes('// hidden-dir'));
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('throws if files directory does not exist', () => {
    assert.throws(
      () => loadUserCode({ files: './nonexistent', entry: null, services: [] }, '/tmp/fake'),
      /Files directory not found/
    );
  });

  it('throws if no .js files found', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-empty-'));
    const filesDir = path.join(tmpDir, 'files');
    fs.mkdirSync(filesDir);

    try {
      assert.throws(
        () => loadUserCode({ files: './files', entry: null, services: [] }, tmpDir),
        /No .js files found/
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('includes source markers for debugging', () => {
    const tmpDir = createTempProject({
      'Code.js': 'var x = 1;',
    });

    try {
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      assert.ok(code.includes('// --- Code.js ---'));
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// buildContext — VM Isolation
// ============================================================

describe('buildContext — VM Isolation', () => {
  it('provides standard JS globals', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    // Run code in the context that uses standard globals
    const script = new vm.Script(`
      var result = {
        hasJSON: typeof JSON !== 'undefined',
        hasMath: typeof Math !== 'undefined',
        hasDate: typeof Date !== 'undefined',
        hasArray: typeof Array !== 'undefined',
        hasMap: typeof Map !== 'undefined',
        hasSet: typeof Set !== 'undefined',
        hasParseInt: typeof parseInt !== 'undefined',
      };
    `);
    script.runInContext(ctx);

    assert.equal(ctx.result.hasJSON, true);
    assert.equal(ctx.result.hasMath, true);
    assert.equal(ctx.result.hasDate, true);
    assert.equal(ctx.result.hasArray, true);
    assert.equal(ctx.result.hasMap, true);
    assert.equal(ctx.result.hasSet, true);
    assert.equal(ctx.result.hasParseInt, true);
  });

  it('does NOT expose require', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script('var hasRequire = typeof require !== "undefined";');
    script.runInContext(ctx);
    assert.equal(ctx.hasRequire, false);
  });

  it('does NOT expose process', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script('var hasProcess = typeof process !== "undefined";');
    script.runInContext(ctx);
    assert.equal(ctx.hasProcess, false);
  });

  it('does NOT expose fs/path/child_process modules', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      var hasFs = typeof fs !== 'undefined';
      var hasPath = typeof path !== 'undefined';
      var hasCp = typeof child_process !== 'undefined';
    `);
    script.runInContext(ctx);
    assert.equal(ctx.hasFs, false);
    assert.equal(ctx.hasPath, false);
    assert.equal(ctx.hasCp, false);
  });

  it('does NOT expose __dirname or __filename', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      var hasDirname = typeof __dirname !== 'undefined';
      var hasFilename = typeof __filename !== 'undefined';
    `);
    script.runInContext(ctx);
    assert.equal(ctx.hasDirname, false);
    assert.equal(ctx.hasFilename, false);
  });

  it('does NOT expose global or globalThis at top level', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      var hasGlobal = typeof global !== 'undefined';
    `);
    script.runInContext(ctx);
    assert.equal(ctx.hasGlobal, false);
  });

  it('injects services into the context', () => {
    const runtime = createTestRuntime();
    const fakeService = {
      openById: () => ({ id: 'test' }),
    };
    const ctx = buildContext(runtime, { SpreadsheetApp: fakeService });

    const script = new vm.Script(`
      var hasSSApp = typeof SpreadsheetApp !== 'undefined';
      var result = SpreadsheetApp.openById('test-id');
    `);
    script.runInContext(ctx);

    assert.equal(ctx.hasSSApp, true);
    assert.deepEqual(ctx.result, { id: 'test' });
  });

  it('does NOT inject services when services object is empty', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      var hasSSApp = typeof SpreadsheetApp !== 'undefined';
    `);
    script.runInContext(ctx);
    assert.equal(ctx.hasSSApp, false);
  });

  it('provides Logger that captures logs', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      Logger.log("hello");
      Logger.log("world", 42);
      var logContent = Logger.getLog();
    `);
    script.runInContext(ctx);

    assert.equal(runtime.getLogs().length, 2);
    assert.equal(runtime.getLogs()[0], 'hello');
    assert.equal(runtime.getLogs()[1], 'world 42');
    assert.ok(ctx.logContent.includes('hello'));
    assert.ok(ctx.logContent.includes('world 42'));
  });

  it('provides console that captures logs', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      console.log("info message");
      console.warn("warning");
      console.error("error");
    `);
    script.runInContext(ctx);

    const logs = runtime.getLogs();
    assert.equal(logs.length, 3);
    assert.ok(logs[0].includes('info message'));
    assert.ok(logs[1].includes('warning'));
    assert.ok(logs[2].includes('error'));
  });

  it('Logger.clear() clears all logs', () => {
    const runtime = createTestRuntime();
    const ctx = buildContext(runtime, {});

    const script = new vm.Script(`
      Logger.log("first");
      Logger.log("second");
      Logger.clear();
      Logger.log("after clear");
    `);
    script.runInContext(ctx);

    assert.equal(runtime.getLogs().length, 1);
    assert.equal(runtime.getLogs()[0], 'after clear');
  });
});

// ============================================================
// Global scope sharing (GAS behavior)
// ============================================================

describe('Global scope sharing', () => {
  it('functions from different files share the same scope', () => {
    const tmpDir = createTempProject({
      'A_Code.js': 'function getValue() { return 42; }',
      'B_Utils.js': 'function doubleIt() { return getValue() * 2; }',
    });

    try {
      const runtime = createTestRuntime();
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      const ctx = buildContext(runtime, {});

      const script = new vm.Script(code);
      script.runInContext(ctx);

      // doubleIt() should be able to call getValue() from a different file
      assert.equal(typeof ctx.getValue, 'function');
      assert.equal(typeof ctx.doubleIt, 'function');
      assert.equal(ctx.doubleIt(), 84);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('global variables from one file are accessible in another', () => {
    const tmpDir = createTempProject({
      'A_Globals.js': 'var MAGIC_NUMBER = 7;',
      'B_User.js': 'function getMagic() { return MAGIC_NUMBER; }',
    });

    try {
      const runtime = createTestRuntime();
      const code = loadUserCode({ files: './files', entry: null, services: [] }, tmpDir);
      const ctx = buildContext(runtime, {});

      const script = new vm.Script(code);
      script.runInContext(ctx);

      assert.equal(ctx.getMagic(), 7);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// loadLibraryCode
// ============================================================

describe('loadLibraryCode', () => {
  it('loads .js files from a library with files/ subdirectory', () => {
    const libDir = createTempLibrary({
      'Helpers.js': 'function libHelper() { return "from-lib"; }',
    });

    try {
      const code = loadLibraryCode('MyLib', libDir, '/');
      assert.ok(code.includes('function libHelper()'));
      assert.ok(code.includes('[MyLib]'));
    } finally {
      cleanupTempProject(libDir);
    }
  });

  it('respects library own gas.config.js for files path', () => {
    const libDir = createTempLibrary(
      { 'Code.js': 'function configuredLib() { return true; }' },
      { files: './files', entry: null, services: [] }
    );

    try {
      const code = loadLibraryCode('ConfigLib', libDir, '/');
      assert.ok(code.includes('function configuredLib()'));
    } finally {
      cleanupTempProject(libDir);
    }
  });

  it('throws if library directory does not exist', () => {
    assert.throws(
      () => loadLibraryCode('Bad', '/tmp/nonexistent-lib-dir-xyz', '/'),
      /Library "Bad": directory not found/
    );
  });

  it('throws if library has no .js files', () => {
    const libDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-emptylib-'));
    const filesDir = path.join(libDir, 'files');
    fs.mkdirSync(filesDir);

    try {
      assert.throws(
        () => loadLibraryCode('Empty', libDir, '/'),
        /Library "Empty": no .js files found/
      );
    } finally {
      cleanupTempProject(libDir);
    }
  });

  it('includes source markers with library identifier', () => {
    const libDir = createTempLibrary({
      'Utils.js': 'var x = 1;',
    });

    try {
      const code = loadLibraryCode('MyUtils', libDir, '/');
      assert.ok(code.includes('// --- [MyUtils] Utils.js ---'));
    } finally {
      cleanupTempProject(libDir);
    }
  });
});

// ============================================================
// buildLibraryNamespace
// ============================================================

describe('buildLibraryNamespace', () => {
  it('extracts top-level functions into namespace', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      function greet(name) { return "Hello, " + name; }
      function add(a, b) { return a + b; }
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'TestLib', sourceCode);

    assert.equal(typeof ns.greet, 'function');
    assert.equal(typeof ns.add, 'function');
    assert.equal((ns.greet as Function)('World'), 'Hello, World');
    assert.equal((ns.add as Function)(2, 3), 5);
  });

  it('leaves private functions (ending in _) out of the namespace', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      function add(a, b) { return check_(a) + check_(b); }
      function check_(n) { return n; }
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'TestLib', sourceCode);

    assert.equal(ns.check_, undefined);
    assert.ok(!Object.prototype.hasOwnProperty.call(ns, 'check_'));
    assert.equal((ns.add as Function)(2, 3), 5, 'library code still calls its private functions');
  });

  it('still exposes variables whose name ends in _', () => {
    const runtime = createTestRuntime();
    const ns = buildLibraryNamespace(runtime, {}, 'Config', 'var cache_ = 1;');
    assert.equal(ns.cache_, 1);
  });

  it('extracts top-level variables into namespace', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      var VERSION = "1.0.0";
      var MAX_RETRIES = 3;
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'Config', sourceCode);

    assert.equal(ns.VERSION, '1.0.0');
    assert.equal(ns.MAX_RETRIES, 3);
  });

  it('library has access to injected services', () => {
    const runtime = createTestRuntime();
    const fakeSpreadsheetApp = {
      openById: (id: string) => ({ id, name: 'TestSheet' }),
    };
    const sourceCode = `
      function getSheetName(id) {
        var ss = SpreadsheetApp.openById(id);
        return ss.name;
      }
    `;

    const ns = buildLibraryNamespace(
      runtime,
      { SpreadsheetApp: fakeSpreadsheetApp },
      'SheetLib',
      sourceCode
    );

    assert.equal((ns.getSheetName as Function)('ss-1'), 'TestSheet');
  });

  it('library has access to Logger', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      function logAndReturn(msg) {
        Logger.log(msg);
        return "logged";
      }
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'LogLib', sourceCode);
    const result = (ns.logAndReturn as Function)('test message');

    assert.equal(result, 'logged');
    assert.ok(runtime.getLogs().includes('test message'));
  });

  it('library cannot access main script globals', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      function tryAccessMain() {
        return typeof mainFunction;
      }
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'Isolated', sourceCode);
    assert.equal((ns.tryAccessMain as Function)(), 'undefined');
  });

  it('does NOT expose Node.js internals to library', () => {
    const runtime = createTestRuntime();
    const sourceCode = `
      var hasRequire = typeof require !== 'undefined';
      var hasProcess = typeof process !== 'undefined';
      var hasFs = typeof fs !== 'undefined';
    `;

    const ns = buildLibraryNamespace(runtime, {}, 'Safe', sourceCode);
    assert.equal(ns.hasRequire, false);
    assert.equal(ns.hasProcess, false);
    assert.equal(ns.hasFs, false);
  });
});

// ============================================================
// buildContext — Library injection
// ============================================================

describe('buildContext — Library injection', () => {
  it('injects library namespaces into the main context', () => {
    const runtime = createTestRuntime();
    const libraries = {
      MathLib: {
        double: (x: number) => x * 2,
        triple: (x: number) => x * 3,
      },
    };

    const ctx = buildContext(runtime, {}, libraries);

    const script = new vm.Script(`
      var doubled = MathLib.double(5);
      var tripled = MathLib.triple(5);
    `);
    script.runInContext(ctx);

    assert.equal(ctx.doubled, 10);
    assert.equal(ctx.tripled, 15);
  });

  it('multiple libraries coexist in context', () => {
    const runtime = createTestRuntime();
    const libraries = {
      LibA: { getValue: () => 'A' },
      LibB: { getValue: () => 'B' },
    };

    const ctx = buildContext(runtime, {}, libraries);

    const script = new vm.Script(`
      var a = LibA.getValue();
      var b = LibB.getValue();
    `);
    script.runInContext(ctx);

    assert.equal(ctx.a, 'A');
    assert.equal(ctx.b, 'B');
  });

  it('libraries and services coexist without conflict', () => {
    const runtime = createTestRuntime();
    const services = {
      SpreadsheetApp: { openById: () => ({ id: 'test' }) },
    };
    const libraries = {
      Utils: { format: (v: string) => `[${v}]` },
    };

    const ctx = buildContext(runtime, services, libraries);

    const script = new vm.Script(`
      var ss = SpreadsheetApp.openById('id');
      var formatted = Utils.format(ss.id);
    `);
    script.runInContext(ctx);

    assert.equal(ctx.formatted, '[test]');
  });
});

// ============================================================
// loadPlaygroundFiles
// ============================================================

describe('loadPlaygroundFiles', () => {
  function writeFiles(root: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      const filePath = path.join(root, name);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content);
    }
  }

  it('returns no files when playground is not set', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code' });
    try {
      assert.deepEqual(
        loadPlaygroundFiles({ files: './files', entry: null, services: [] }, tmpDir),
        []
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('ignores a playground folder that the config does not name', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code' });
    writeFiles(tmpDir, { 'playground/try.js': '// try', 'test/unit.js': '// unit' });
    try {
      assert.deepEqual(
        loadPlaygroundFiles({ files: './files', entry: null, services: [] }, tmpDir),
        []
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('loads .js files sorted, named by their path from the project root', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code' });
    writeFiles(tmpDir, {
      'playground/b.js': '// b',
      'playground/a.js': '// a',
      'playground/nested/c.js': '// c',
      'playground/notes.txt': '// not-js',
      'playground/.hidden.js': '// hidden',
    });
    try {
      const files = loadPlaygroundFiles(
        { files: './files', playground: './playground', entry: null, services: [] },
        tmpDir
      );
      assert.deepEqual(
        files.map((f) => f.name),
        ['playground/a.js', 'playground/b.js', 'playground/nested/c.js']
      );
      assert.equal(files[0].source, '// a');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('allows an empty playground', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code' });
    fs.mkdirSync(path.join(tmpDir, 'playground'));
    try {
      assert.deepEqual(
        loadPlaygroundFiles(
          { files: './files', playground: './playground', entry: null, services: [] },
          tmpDir
        ),
        []
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('throws if the playground directory does not exist', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code' });
    try {
      assert.throws(
        () => loadPlaygroundFiles(
          { files: './files', playground: './playground', entry: null, services: [] },
          tmpDir
        ),
        /Playground directory not found/
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('throws if the playground is inside the files directory, or contains it', () => {
    const tmpDir = createTempProject({ 'Code.js': '// code', 'play/try.js': '// try' });
    try {
      for (const playground of ['./files/play', './files', '.']) {
        assert.throws(
          () => loadPlaygroundFiles(
            { files: './files', playground, entry: null, services: [] },
            tmpDir
          ),
          /must not contain each other/,
          playground
        );
      }
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('is not read when the project is loaded as a library', () => {
    const libDir = createTempLibrary(
      { 'Lib.js': 'function add(a, b) { return a + b; }' },
      { files: './files', playground: './playground' }
    );
    writeFiles(libDir, { 'playground/try.js': 'function tryAdd() { return add(1, 2); }' });
    try {
      const code = loadLibraryCode('MyLib', libDir, '/');
      assert.ok(code.includes('function add('));
      assert.ok(!code.includes('tryAdd'));
    } finally {
      cleanupTempProject(libDir);
    }
  });
});

describe('listProjectFiles', () => {
  it('lists every file of files/ by path, without dot-files', () => {
    const tmpDir = createTempProject({
      'Code.js': '',
      'Sidebar.html': '',
      'ui/Dialog.html': '',
      'appsscript.json': '{}',
      '.clasp.json': '{}',
    });
    try {
      assert.deepEqual(listProjectFiles({ files: './files' }, tmpDir), [
        'Code.js',
        'Sidebar.html',
        'appsscript.json',
        'ui/Dialog.html',
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
