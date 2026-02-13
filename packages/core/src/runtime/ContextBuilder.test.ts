// ============================================================
// Tests: ContextBuilder & VM Isolation
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadUserCode, buildContext } from './ContextBuilder';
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
