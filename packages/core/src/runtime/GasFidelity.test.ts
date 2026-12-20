// ============================================================
// Tests: GAS Fidelity — validates gas-sim matches GAS behavior
// ============================================================
// These tests verify the 4 scenarios from the fidelity audit:
//   1. Read-after-write returns written value
//   2. Multiple writes to same range → only last is sent
//   3. Error during execution → flush still happens
//   4. Read cache — repeated getValue() doesn't call API twice
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Runtime } from './Runtime';
import { loadConfig } from '../config/ConfigLoader';
import { loadUserCode, buildContext } from './ContextBuilder';
import { runInVm } from './VmRunner';
import type { SyncExecutor, SyncOperation, Operation } from '../types';

// === Mock SyncExecutor that tracks calls ===
class MockSyncExecutor implements SyncExecutor {
  calls: SyncOperation[] = [];
  returnValue: unknown = { values: [['api-value']] };

  execute<T>(operation: SyncOperation): T {
    this.calls.push(operation);
    return this.returnValue as T;
  }
}

// === Helper: create temp project ===
function createTempProject(
  files: Record<string, string>,
  config?: { services?: string[] }
): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-fidelity-'));
  const filesDir = path.join(tmpDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(filesDir, name), content);
  }

  const gasConfig = {
    files: './files',
    entry: null,
    services: config?.services ?? [],
  };
  fs.writeFileSync(
    path.join(tmpDir, 'gas.config.js'),
    `module.exports = ${JSON.stringify(gasConfig, null, 2)};`
  );

  return tmpDir;
}

function cleanupTempProject(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

// ============================================================
// Scenario 1: Read-after-write
// ============================================================

describe('GAS Fidelity — Read-after-write', () => {
  it('getValue() returns written value after setValue()', () => {
    const mockExecutor = new MockSyncExecutor();
    const runtime = new Runtime(mockExecutor);

    // Simulate what SpreadsheetApp does internally:
    // Set up the valueCache and operationQueue on the runtime

    // 1. setValue("X") — stores in cache
    runtime.valueCache.set('ss-1', 'A1', 'X');
    runtime.operationQueue.enqueue({
      service: 'sheets',
      method: 'spreadsheets.values.update',
      params: {
        spreadsheetId: 'ss-1',
        range: 'A1',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [['X']] },
      },
      meta: { spreadsheetId: 'ss-1', range: 'A1' },
    });

    // 2. getValue() — should return "X" from cache, NOT call SyncBridge
    const cached = runtime.valueCache.get('ss-1', 'A1');
    assert.equal(cached.hit, true);
    if (cached.hit) {
      assert.equal(cached.value, 'X');
    }

    // SyncExecutor should NOT have been called
    assert.equal(mockExecutor.calls.length, 0);
  });

  it('getValue() on uncached range calls SyncBridge then caches result', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['from-api']] };
    const runtime = new Runtime(mockExecutor);

    // First read — cache miss → calls SyncBridge
    const miss = runtime.valueCache.get('ss-1', 'A1');
    assert.equal(miss.hit, false);

    // Simulate what Range.getValue() does:
    const result = mockExecutor.execute<{ values: unknown[][] }>({
      service: 'sheets',
      method: 'spreadsheets.values.get',
      params: { spreadsheetId: 'ss-1', range: 'A1' },
    });
    runtime.valueCache.set('ss-1', 'A1', result.values[0][0]);

    assert.equal(mockExecutor.calls.length, 1);

    // Second read — cache hit → no SyncBridge call
    const hit = runtime.valueCache.get('ss-1', 'A1');
    assert.equal(hit.hit, true);
    if (hit.hit) assert.equal(hit.value, 'from-api');
    // Still only 1 call
    assert.equal(mockExecutor.calls.length, 1);
  });

  it('end-to-end: Range.setValue then Range.getValue returns written value', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['old-api-value']] };
    const runtime = new Runtime(mockExecutor);

    // Import Range to test the actual class
    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1');

    // Set a value — now executes immediately via SyncBridge
    range.setValue('new-value');

    // SyncBridge should have been called once (for the write)
    const writeCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.update'
    );
    assert.equal(writeCalls.length, 1);

    // Read it back — should return 'new-value' from cache, NOT call API again
    const value = range.getValue();
    assert.equal(value, 'new-value');

    // No extra read calls (value came from cache)
    const readCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.get'
    );
    assert.equal(readCalls.length, 0);
  });
});

// ============================================================
// Scenario 2: Multiple writes deduplication
// ============================================================

describe('GAS Fidelity — Immediate writes', () => {
  it('setValue calls SyncBridge immediately', () => {
    const mockExecutor = new MockSyncExecutor();
    const runtime = new Runtime(mockExecutor);
    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1');

    range.setValue('A');

    // Write executed immediately — 1 SyncBridge call
    const writeCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.update'
    );
    assert.equal(writeCalls.length, 1);

    // Nothing in the queue (writes are immediate, not queued)
    assert.equal(runtime.operationQueue.length, 0);
  });

  it('multiple setValue on same range makes multiple API calls', () => {
    const mockExecutor = new MockSyncExecutor();
    const runtime = new Runtime(mockExecutor);
    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1');

    range.setValue('A');
    range.setValue('B');
    range.setValue('C');

    // 3 immediate writes to the API
    const writeCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.update'
    );
    assert.equal(writeCalls.length, 3);

    // Cache has the latest value
    const cached = runtime.valueCache.get('ss-1', 'Sheet1!A1');
    assert.equal(cached.hit, true);
    if (cached.hit) assert.equal(cached.value, 'C');
  });

  it('setValues also calls SyncBridge immediately', () => {
    const mockExecutor = new MockSyncExecutor();
    const runtime = new Runtime(mockExecutor);
    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1:B2');

    range.setValues([['a', 'b'], ['c', 'd']]);

    const writeCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.update'
    );
    assert.equal(writeCalls.length, 1);
    assert.equal(runtime.operationQueue.length, 0);
  });
});

// ============================================================
// Scenario 3: Error during execution — flush still happens
// ============================================================

describe('GAS Fidelity — Flush on error', () => {
  it('flushes operations even when user code throws', async () => {
    const flushedOps: Operation[][] = [];

    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          FakeService.write("should-be-flushed");
          throw new Error("user error");
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);

      // Override execute to inject FakeService and custom flush
      const originalExecute = runtime.execute.bind(runtime);
      runtime.execute = async (dir: string, fn: string) => {
        const config = loadConfig(dir);
        const fakeService = {
          write: (value: string) => {
            runtime.operationQueue.enqueue({
              service: 'fake',
              method: 'write',
              params: { value },
              meta: { spreadsheetId: 'test-ss' },
            });
          },
        };

        const context = buildContext(runtime, { FakeService: fakeService });
        const sourceCode = loadUserCode(config, dir);

        let userError: Error | null = null;
        try {
          runInVm(sourceCode, context, fn);
        } catch (err) {
          userError = err instanceof Error ? err : new Error(String(err));
        }

        // Flush should still happen
        await runtime.operationQueue.flush(
          async (ops) => { flushedOps.push(ops); }
        );

        runtime.valueCache.clear();

        if (userError) throw userError;

        return {
          returnValue: undefined,
          operationsFlushed: 0,
          executionTimeMs: 0,
          logs: [],
          logEntries: [],
        };
      };

      await assert.rejects(
        runtime.execute(tmpDir, 'main'),
        { message: /user error/ }
      );

      // Operations should have been flushed BEFORE error propagated
      assert.equal(flushedOps.length, 1);
      assert.equal(flushedOps[0].length, 1);
      assert.equal(flushedOps[0][0].params.value, 'should-be-flushed');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('Runtime.execute flushes on error (integration)', async () => {
    // Test the actual Runtime.execute try/finally behavior
    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          throw new Error("boom");
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);

      // Should throw but not crash
      await assert.rejects(
        runtime.execute(tmpDir, 'main'),
        { message: /boom/ }
      );

      // Queue should be empty (already flushed/cleared)
      assert.equal(runtime.operationQueue.length, 0);
      // Value cache should be cleared
      assert.equal(runtime.valueCache.size, 0);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// Scenario 4: Read cache
// ============================================================

describe('GAS Fidelity — Read cache', () => {
  it('repeated getValue() calls SyncBridge only once', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['cached-value']] };
    const runtime = new Runtime(mockExecutor);

    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1');

    // First call — cache miss → SyncBridge
    const val1 = range.getValue();
    assert.equal(val1, 'cached-value');
    assert.equal(mockExecutor.calls.length, 1);

    // Second call — cache hit → NO SyncBridge call
    const val2 = range.getValue();
    assert.equal(val2, 'cached-value');
    assert.equal(mockExecutor.calls.length, 1); // Still just 1 call

    // Third call — still cached
    const val3 = range.getValue();
    assert.equal(val3, 'cached-value');
    assert.equal(mockExecutor.calls.length, 1);
  });

  it('repeated getValues() calls SyncBridge only once', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['a', 'b'], ['c', 'd']] };
    const runtime = new Runtime(mockExecutor);

    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1:B2');

    const vals1 = range.getValues();
    assert.deepEqual(vals1, [['a', 'b'], ['c', 'd']]);
    assert.equal(mockExecutor.calls.length, 1);

    const vals2 = range.getValues();
    assert.deepEqual(vals2, [['a', 'b'], ['c', 'd']]);
    assert.equal(mockExecutor.calls.length, 1);
  });

  it('different ranges each call SyncBridge independently', () => {
    const mockExecutor = new MockSyncExecutor();
    let callCount = 0;
    mockExecutor.execute = function <T>(op: SyncOperation): T {
      mockExecutor.calls.push(op);
      callCount++;
      return { values: [[`val-${callCount}`]] } as T;
    };
    const runtime = new Runtime(mockExecutor);

    const { Range } = require('../services/SpreadsheetApp/Range');
    const rangeA1 = new Range(runtime, 'ss-1', 'Sheet1!A1');
    const rangeB2 = new Range(runtime, 'ss-1', 'Sheet1!B2');

    const v1 = rangeA1.getValue();
    const v2 = rangeB2.getValue();

    assert.equal(v1, 'val-1');
    assert.equal(v2, 'val-2');
    assert.equal(mockExecutor.calls.length, 2);

    // Re-read — both cached now
    const v1b = rangeA1.getValue();
    const v2b = rangeB2.getValue();
    assert.equal(v1b, 'val-1');
    assert.equal(v2b, 'val-2');
    assert.equal(mockExecutor.calls.length, 2); // No new calls
  });

  it('setValue() invalidates read cache (write-through)', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['from-api']] };
    const runtime = new Runtime(mockExecutor);

    const { Range } = require('../services/SpreadsheetApp/Range');
    const range = new Range(runtime, 'ss-1', 'Sheet1!A1');

    // Read from API
    const v1 = range.getValue();
    assert.equal(v1, 'from-api');
    assert.equal(mockExecutor.calls.length, 1);

    // Write — overwrites cache (and calls SyncBridge for the write)
    range.setValue('new-value');

    // Read again — should return written value, NOT call API for a read
    const v2 = range.getValue();
    assert.equal(v2, 'new-value');
    // 1 read call + 1 write call = 2 total
    assert.equal(mockExecutor.calls.length, 2);
    // But only 1 was a read
    const readCalls = mockExecutor.calls.filter(
      c => c.method === 'spreadsheets.values.get'
    );
    assert.equal(readCalls.length, 1);
  });
});

// === Stub SyncExecutor for Runtime integration tests ===
const stubSyncExecutor: SyncExecutor = {
  execute<T>(_op: SyncOperation): T {
    throw new Error('SyncExecutor should not be called');
  },
};

// ============================================================
// Scenario 5: Local Libraries — script calls library that uses
//             SpreadsheetApp (GAS fidelity for library isolation)
// ============================================================

/**
 * Create a temp project that references a local library.
 * Returns { projectDir, libDir } for cleanup.
 */
function createProjectWithLibrary(
  mainFiles: Record<string, string>,
  libFiles: Record<string, string>,
  libIdentifier: string,
  libEntry: (libDir: string) => unknown = (dir) => dir
): { projectDir: string; libDir: string } {
  // Create library directory with files/
  const libDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-fidlib-'));
  const libFilesDir = path.join(libDir, 'files');
  fs.mkdirSync(libFilesDir, { recursive: true });
  for (const [name, content] of Object.entries(libFiles)) {
    fs.writeFileSync(path.join(libFilesDir, name), content);
  }

  // Create main project with reference to library
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-fidmain-'));
  const mainFilesDir = path.join(projectDir, 'files');
  fs.mkdirSync(mainFilesDir, { recursive: true });
  for (const [name, content] of Object.entries(mainFiles)) {
    fs.writeFileSync(path.join(mainFilesDir, name), content);
  }

  const gasConfig = {
    files: './files',
    entry: null,
    services: [],
    libraries: { [libIdentifier]: libEntry(libDir) },
  };
  fs.writeFileSync(
    path.join(projectDir, 'gas.config.js'),
    `module.exports = ${JSON.stringify(gasConfig, null, 2)};`
  );

  return { projectDir, libDir };
}

describe('GAS Fidelity — Local Libraries', () => {
  it('main script calls library function that uses SpreadsheetApp', () => {
    const mockExecutor = new MockSyncExecutor();
    mockExecutor.returnValue = { values: [['sheet-data']] };
    const runtime = new Runtime(mockExecutor);

    // Library code that uses SpreadsheetApp
    const libSourceCode = `
      function readCell(ssId, range) {
        var ss = SpreadsheetApp.openById(ssId);
        return ss.getSheetName() + ":" + range;
      }
    `;

    // Create a fake SpreadsheetApp for the library
    const fakeSpreadsheetApp = {
      openById: (id: string) => ({
        getSheetName: () => 'Sheet1',
      }),
    };

    // Build library namespace with shared services
    const { buildLibraryNamespace, buildContext } = require('./ContextBuilder');
    const namespace = buildLibraryNamespace(
      runtime,
      { SpreadsheetApp: fakeSpreadsheetApp },
      'SheetUtils',
      libSourceCode
    );

    // Build main context with library injected
    const ctx = buildContext(
      runtime,
      { SpreadsheetApp: fakeSpreadsheetApp },
      { SheetUtils: namespace }
    );

    // Main script calls library function
    const vm = require('node:vm');
    const script = new vm.Script(`
      var result = SheetUtils.readCell("ss-123", "A1");
    `);
    script.runInContext(ctx);

    assert.equal(ctx.result, 'Sheet1:A1');
  });

  it('library functions are isolated from main script globals', () => {
    const runtime = new Runtime(stubSyncExecutor);

    const { buildLibraryNamespace, buildContext, loadUserCode } = require('./ContextBuilder');
    const { runInVm } = require('./VmRunner');

    // Library defines a function that tries to read main globals
    const libSource = `
      function checkIsolation() {
        return typeof mainOnlyVar;
      }
    `;
    const namespace = buildLibraryNamespace(runtime, {}, 'IsoLib', libSource);

    // Main context has a global var and the library
    const ctx = buildContext(runtime, {}, { IsoLib: namespace });

    const vm = require('node:vm');
    const script = new vm.Script(`
      var mainOnlyVar = 42;
      var isolation = IsoLib.checkIsolation();
    `);
    script.runInContext(ctx);

    // Library should NOT see mainOnlyVar
    assert.equal(ctx.isolation, 'undefined');
  });

  it('end-to-end: Runtime.execute loads library from gas.config.js', async () => {
    const { projectDir, libDir } = createProjectWithLibrary(
      {
        'Code.js': `
          function main() {
            var greeting = Greeter.hello("World");
            Logger.log(greeting);
            return greeting;
          }
        `,
      },
      {
        'Greetings.js': `
          function hello(name) {
            Logger.log("Greeter.hello called with: " + name);
            return "Hello, " + name + "!";
          }
        `,
      },
      'Greeter'
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(projectDir, 'main');

      assert.equal(result.returnValue, 'Hello, World!');
      // Verify logs from both main script and library
      assert.ok(result.logs.some(l => l.includes('Greeter.hello called with: World')));
      assert.ok(result.logs.some(l => l.includes('Hello, World!')));
    } finally {
      cleanupTempProject(projectDir);
      cleanupTempProject(libDir);
    }
  });

  it('end-to-end: private library functions (ending in _) are not visible', async () => {
    const { projectDir, libDir } = createProjectWithLibrary(
      {
        'Code.js': `
          function main() {
            return [typeof Greeter.hello, typeof Greeter.format_, Greeter.hello("World")].join('|');
          }
        `,
      },
      {
        'Greetings.js': `
          function hello(name) { return format_(name); }
          function format_(name) { return "Hello, " + name + "!"; }
        `,
      },
      'Greeter'
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(projectDir, 'main');
      assert.equal(result.returnValue, 'function|undefined|Hello, World!');
    } finally {
      cleanupTempProject(projectDir);
      cleanupTempProject(libDir);
    }
  });

  it('end-to-end: a library in object form runs from its path', async () => {
    const { projectDir, libDir } = createProjectWithLibrary(
      {
        'Code.js': `
          function main() {
            return Greeter.hello("World");
          }
        `,
      },
      {
        'Greetings.js': `
          function hello(name) {
            return "Hello, " + name + "!";
          }
        `,
      },
      'Greeter',
      (dir) => ({ path: dir, scriptId: '1AbC', version: 3 })
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(projectDir, 'main');

      assert.equal(result.returnValue, 'Hello, World!');
    } finally {
      cleanupTempProject(projectDir);
      cleanupTempProject(libDir);
    }
  });

  it('library has access to shared Logger across execution', async () => {
    const { projectDir, libDir } = createProjectWithLibrary(
      {
        'Code.js': `
          function main() {
            Logger.log("main: before lib call");
            var result = LogLib.process("data");
            Logger.log("main: after lib call, got " + result);
            return result;
          }
        `,
      },
      {
        'Logger.js': `
          function process(input) {
            Logger.log("lib: processing " + input);
            return input.toUpperCase();
          }
        `,
      },
      'LogLib'
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(projectDir, 'main');

      assert.equal(result.returnValue, 'DATA');
      // Logs should be interleaved — library logs appear when called
      assert.equal(result.logs.length, 3);
      assert.equal(result.logs[0], 'main: before lib call');
      assert.equal(result.logs[1], 'lib: processing data');
      assert.equal(result.logs[2], 'main: after lib call, got DATA');
    } finally {
      cleanupTempProject(projectDir);
      cleanupTempProject(libDir);
    }
  });
});
