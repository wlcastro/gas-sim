// ============================================================
// Tests: Runtime (integration — plain JS mode + flush + GAS fidelity)
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Runtime } from './Runtime';
import type { SyncExecutor, SyncOperation, Operation } from '../types';

// === Stub SyncExecutor ===
const stubSyncExecutor: SyncExecutor = {
  execute<T>(_op: SyncOperation): T {
    throw new Error('SyncExecutor should not be called in plain JS tests');
  },
};

// === Helper: create temp project ===
function createTempProject(
  files: Record<string, string>,
  config?: {
    services?: string[];
    entry?: string | null;
    activeSpreadsheetId?: string;
    timeZone?: string;
  }
): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-runtime-'));
  const filesDir = path.join(tmpDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(filesDir, name), content);
  }

  // Write gas.config.js
  const gasConfig: Record<string, unknown> = {
    files: './files',
    entry: config?.entry ?? null,
    services: config?.services ?? [],
  };
  if (config?.activeSpreadsheetId !== undefined) {
    gasConfig.activeSpreadsheetId = config.activeSpreadsheetId;
  }
  if (config?.timeZone !== undefined) {
    gasConfig.timeZone = config.timeZone;
  }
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
// Plain JS mode (services: [])
// ============================================================

describe('Runtime — Plain JS mode', () => {
  it('executes a simple function without any services', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { return 42; }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.returnValue, 42);
      assert.equal(result.operationsFlushed, 0);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('captures Logger output in plain JS mode', async () => {
    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          Logger.log("hello from JS");
          Logger.log("second line");
          return "done";
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'done');
      assert.equal(result.logs.length, 2);
      assert.equal(result.logs[0], 'hello from JS');
      assert.equal(result.logs[1], 'second line');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('always exposes UrlFetchApp even when services is empty', async () => {
    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          return [typeof UrlFetchApp, typeof SpreadsheetApp];
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      const types = result.returnValue as [string, string];
      assert.equal(types[0], 'object');
      assert.equal(types[1], 'undefined');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('only exposes SpreadsheetApp when configured', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': `
          function main() {
            return [typeof UrlFetchApp, typeof SpreadsheetApp];
          }
        `,
      },
      { services: ['SpreadsheetApp'] }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      const types = result.returnValue as [string, string];
      assert.equal(types[0], 'object');
      assert.equal(types[1], 'object');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('functions across files share scope', async () => {
    const tmpDir = createTempProject({
      'A_Utils.js': 'function add(a, b) { return a + b; }',
      'B_Code.js': 'function main() { return add(3, 4); }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.returnValue, 7);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('throws when entry function does not exist', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function foo() { return 1; }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(
        runtime.execute(tmpDir, 'nonexistent'),
        /Function "nonexistent" not found/
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('keeps the type and stack of errors thrown by user code', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() {\n  range.setValue("x");\n}',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'main'), (err: unknown) => {
        assert.ok(err instanceof ReferenceError);
        assert.equal(err.name, 'ReferenceError');
        assert.equal(err.message, 'range is not defined');
        assert.match(err.stack ?? '', /at main \(Code\.js:2:3\)/);
        return true;
      });
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('names each user file in stack traces', async () => {
    const tmpDir = createTempProject({
      'A.js': 'var shared = 1;\nfunction helper() {\n  return missing;\n}',
      'Code.js': 'function main() {\n  return helper() + shared;\n}',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'main'), (err: unknown) => {
        assert.ok(err instanceof ReferenceError);
        assert.match(err.stack ?? '', /at helper \(A\.js:3:3\)/);
        assert.match(err.stack ?? '', /at main \(Code\.js:2:10\)/);
        return true;
      });
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('runs no top-level code when any file has a syntax error', async () => {
    const tmpDir = createTempProject({
      'A.js': 'Logger.log("top-level ran");\nfunction main() {}',
      'B.js': 'function broken( {',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'main'), SyntaxError);
      assert.deepEqual(runtime.getLogs(), []);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('wraps non-Error values thrown by user code', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { throw "boom"; }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'main'), (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, 'boom');
        return true;
      });
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('reports execution time', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { return true; }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.ok(result.executionTimeMs >= 0);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('handles complex pure JS logic', async () => {
    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          var data = [1, 2, 3, 4, 5];
          var sum = 0;
          for (var i = 0; i < data.length; i++) {
            sum += data[i];
          }
          Logger.log("Sum is " + sum);
          return sum;
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.returnValue, 15);
      assert.equal(result.logs[0], 'Sum is 15');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('prevents access to Node.js internals', async () => {
    const tmpDir = createTempProject({
      'Code.js': `
        function main() {
          return {
            hasRequire: typeof require !== 'undefined',
            hasProcess: typeof process !== 'undefined',
            hasGlobal: typeof global !== 'undefined',
          };
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      const value = result.returnValue as Record<string, boolean>;
      assert.equal(value.hasRequire, false);
      assert.equal(value.hasProcess, false);
      assert.equal(value.hasGlobal, false);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// Execution log (logEntries)
// ============================================================

// ============================================================
// Script time zone (GAS: Date follows the project's time zone)
// ============================================================

describe('Runtime — Script time zone', () => {
  const DATE_PROBE = `
    function probe() {
      var d = new Date(Date.UTC(2026, 0, 15, 13, 5, 9));
      return {
        hours: d.getHours(),
        offset: d.getTimezoneOffset(),
        localCtor: new Date(2026, 0, 15, 10).toISOString(),
        intlZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        string: d.toString().slice(0, 33),
      };
    }`;

  async function runProbe(timeZone?: string): Promise<Record<string, unknown>> {
    const tmpDir = createTempProject({ 'Code.js': DATE_PROBE }, { timeZone });
    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'probe');
      // Copy out of the sandbox realm so deepEqual compares values only.
      return JSON.parse(JSON.stringify(result.returnValue));
    } finally {
      cleanupTempProject(tmpDir);
    }
  }

  it('runs Date and Intl in the configured time zone', async () => {
    assert.deepEqual(await runProbe('Asia/Kolkata'), {
      hours: 18,
      offset: -330,
      localCtor: '2026-01-15T04:30:00.000Z',
      intlZone: 'Asia/Calcutta',
      string: 'Thu Jan 15 2026 18:35:09 GMT+0530',
    });
  });

  it('follows daylight saving time of the configured zone', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': `function probe() {
          return [new Date(Date.UTC(2026, 0, 15, 12)).getTimezoneOffset(),
                  new Date(Date.UTC(2026, 6, 15, 12)).getTimezoneOffset()];
        }`,
      },
      { timeZone: 'America/New_York' }
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'probe');
      assert.deepEqual([...(result.returnValue as number[])], [300, 240]);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('uses Etc/GMT when gas.config.js has no timeZone', async () => {
    const probe = await runProbe();
    assert.equal(probe.hours, 13);
    assert.equal(probe.offset, 0);
  });

  it('applies the zone to library code too', async () => {
    const tmpDir = createTempProject({ 'Code.js': 'function main() { return MyLib.hours(); }' }, {
      timeZone: 'Asia/Tokyo',
    });
    const libDir = path.join(tmpDir, 'lib');
    fs.mkdirSync(libDir);
    fs.writeFileSync(
      path.join(libDir, 'Lib.js'),
      'function hours() { return new Date(Date.UTC(2026, 0, 15, 13)).getHours(); }'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'gas.config.js'),
      `module.exports = { files: './files', services: [], timeZone: 'Asia/Tokyo', libraries: { MyLib: './lib' } };`
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 22);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('uses the timeZone of files/appsscript.json when gas.config.js has none', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { return [Session.getScriptTimeZone(), new Date(Date.UTC(2026, 0, 15, 13)).getHours()]; }',
      'appsscript.json': JSON.stringify({ timeZone: 'Asia/Tokyo' }),
    });
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.deepEqual([...(result.returnValue as unknown[])], ['Asia/Tokyo', 22]);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('prefers the timeZone of gas.config.js over files/appsscript.json', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': 'function main() { return Session.getScriptTimeZone(); }',
        'appsscript.json': JSON.stringify({ timeZone: 'Asia/Tokyo' }),
      },
      { timeZone: 'America/Sao_Paulo' }
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'America/Sao_Paulo');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('exposes Session.getScriptTimeZone() even when services is empty', async () => {
    const tmpDir = createTempProject(
      { 'Code.js': 'function main() { return Session.getScriptTimeZone(); }' },
      { timeZone: 'America/Sao_Paulo', services: [] }
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'America/Sao_Paulo');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('gives Session.getScriptTimeZone() the fallback when timeZone is not set', async () => {
    const tmpDir = createTempProject({ 'Code.js': 'function main() { return Session.getScriptTimeZone(); }' });
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'Etc/GMT');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('exposes Session to library code', async () => {
    const tmpDir = createTempProject({ 'Code.js': 'function main() { return MyLib.zone(); }' });
    const libDir = path.join(tmpDir, 'lib');
    fs.mkdirSync(libDir);
    fs.writeFileSync(path.join(libDir, 'Lib.js'), 'function zone() { return Session.getScriptTimeZone(); }');
    fs.writeFileSync(
      path.join(tmpDir, 'gas.config.js'),
      `module.exports = { files: './files', services: [], timeZone: 'Asia/Kolkata', libraries: { MyLib: './lib' } };`
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'Asia/Kolkata');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('exposes Utilities.formatDate() even when services is empty', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js':
          'function main() { return Utilities.formatDate(new Date("2026-07-04T23:59:59Z"), "Europe/London", "yyyy-MM-dd HH:mm z"); }',
      },
      { services: [] }
    );
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, '2026-07-05 00:59 BST');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('lets user code catch a Utilities exception as an Error', async () => {
    const tmpDir = createTempProject({
      'Code.js': `function main() {
        try { Utilities.formatDate(new Date(), 'UTC', 'q'); }
        catch (e) { return [e instanceof Error, e.name].join(' '); }
      }`,
    });
    try {
      const result = await new Runtime(stubSyncExecutor).execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'true Exception');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('puts the process TZ back after the execution, also when it throws', async () => {
    const previous = process.env.TZ;
    process.env.TZ = 'America/Sao_Paulo';
    const tmpDir = createTempProject(
      { 'Code.js': 'function boom() { throw new Error("boom"); }' },
      { timeZone: 'Asia/Kolkata' }
    );
    try {
      await assert.rejects(new Runtime(stubSyncExecutor).execute(tmpDir, 'boom'), /boom/);
      assert.equal(process.env.TZ, 'America/Sao_Paulo');
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
      cleanupTempProject(tmpDir);
    }
  });
});

describe('Runtime — Execution log', () => {
  it('records each log with its time and GAS level, without console prefixes', async () => {
    const tmpDir = createTempProject({
      'Code.js': `function main() {
        Logger.log("from Logger");
        console.log("from console.log");
        console.info("from console.info");
        console.warn("from console.warn");
        console.error("from console.error");
      }`,
    });

    try {
      const before = Date.now();
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');

      assert.deepEqual(
        result.logEntries.map(({ level, message }) => ({ level, message })),
        [
          { level: 'Info', message: 'from Logger' },
          { level: 'Info', message: 'from console.log' },
          { level: 'Info', message: 'from console.info' },
          { level: 'Warning', message: 'from console.warn' },
          { level: 'Error', message: 'from console.error' },
        ]
      );
      for (const entry of result.logEntries) {
        assert.ok(entry.time instanceof Date);
        assert.ok(entry.time.getTime() >= before);
      }
      // logs keeps its existing format
      assert.deepEqual(result.logs, [
        'from Logger',
        '[console] from console.log',
        '[console.info] from console.info',
        '[console.warn] from console.warn',
        '[console.error] from console.error',
      ]);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('keeps the entries written before user code throws', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { Logger.log("before"); missing(); }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'main'), ReferenceError);
      assert.deepEqual(
        runtime.getLogEntries().map((e) => e.message),
        ['before']
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('keeps entries after Logger.clear(), like the GAS execution log', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { Logger.log("a"); Logger.clear(); Logger.log("b"); }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.deepEqual(result.logs, ['b']);
      assert.deepEqual(result.logEntries.map((e) => e.message), ['a', 'b']);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('starts each execution with an empty execution log', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { Logger.log("run"); }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await runtime.execute(tmpDir, 'main');
      const second = await runtime.execute(tmpDir, 'main');
      assert.equal(second.logEntries.length, 1);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// Runtime flush with mock services
// ============================================================

describe('Runtime — Operation Queue Flush', () => {
  it('flushes operations enqueued during execution', async () => {
    const flushedOps: Operation[][] = [];

    const tmpDir = createTempProject(
      {
        'Code.js': `
          function main() {
            FakeService.write("hello");
            FakeService.write("world");
          }
        `,
      },
      { services: [] }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);

      // Manually inject a fake service that enqueues operations
      const originalExecute = runtime.execute.bind(runtime);

      // Override execute to inject our fake service
      runtime.execute = async (dir: string, fn: string) => {
        const startTime = Date.now();
        const { loadConfig } = await import('../config/ConfigLoader');
        const { loadUserCode, buildContext } = await import('./ContextBuilder');
        const { runInVm } = await import('./VmRunner');

        const config = loadConfig(dir);

        const fakeService = {
          write: (value: string) => {
            runtime.operationQueue.enqueue({
              service: 'fake',
              method: 'write',
              params: { value },
              meta: { spreadsheetId: 'test-spreadsheet' },
            });
          },
        };

        const context = buildContext(runtime, { FakeService: fakeService });
        const sourceCode = loadUserCode(config, dir);
        const { returnValue } = runInVm(sourceCode, context, fn);

        const operationsFlushed = await runtime.operationQueue.flush(
          async (ops) => { flushedOps.push(ops); }
        );

        return {
          returnValue,
          operationsFlushed,
          executionTimeMs: Date.now() - startTime,
          logs: runtime.getLogs(),
          logEntries: runtime.getLogEntries(),
        };
      };

      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.operationsFlushed, 2);
      assert.equal(flushedOps.length, 1); // same spreadsheetId → 1 group
      assert.equal(flushedOps[0].length, 2);
      assert.equal(flushedOps[0][0].params.value, 'hello');
      assert.equal(flushedOps[0][1].params.value, 'world');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('handles zero operations (no flush needed)', async () => {
    const tmpDir = createTempProject({
      'Code.js': 'function main() { return "no writes"; }',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.operationsFlushed, 0);
      assert.equal(result.returnValue, 'no writes');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});

// ============================================================
// ExecutionContext — getActiveSpreadsheet
// ============================================================

describe('Runtime — ExecutionContext / getActiveSpreadsheet', () => {
  it('getActiveSpreadsheet returns a Spreadsheet when activeSpreadsheetId is configured', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': `
          function main() {
            var ss = SpreadsheetApp.getActiveSpreadsheet();
            return ss.getId();
          }
        `,
      },
      { services: ['SpreadsheetApp'], activeSpreadsheetId: 'test-ss-id-123' }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      assert.equal(result.returnValue, 'test-ss-id-123');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('getActiveSpreadsheet throws when no activeSpreadsheetId is configured', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': `
          function main() {
            var ss = SpreadsheetApp.getActiveSpreadsheet();
            return ss.getId();
          }
        `,
      },
      { services: ['SpreadsheetApp'] }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(
        runtime.execute(tmpDir, 'main'),
        /No active spreadsheet in current execution context/
      );
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('openById still works alongside getActiveSpreadsheet', async () => {
    const tmpDir = createTempProject(
      {
        'Code.js': `
          function main() {
            var active = SpreadsheetApp.getActiveSpreadsheet();
            var other = SpreadsheetApp.openById("other-id-456");
            return {
              activeId: active.getId(),
              otherId: other.getId(),
            };
          }
        `,
      },
      { services: ['SpreadsheetApp'], activeSpreadsheetId: 'active-id-123' }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'main');
      const value = result.returnValue as { activeId: string; otherId: string };
      assert.equal(value.activeId, 'active-id-123');
      assert.equal(value.otherId, 'other-id-456');
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('execution context is isolated per execute() call', async () => {
    const tmpDir1 = createTempProject(
      {
        'Code.js': `
          function main() {
            return SpreadsheetApp.getActiveSpreadsheet().getId();
          }
        `,
      },
      { services: ['SpreadsheetApp'], activeSpreadsheetId: 'id-run-1' }
    );

    const tmpDir2 = createTempProject(
      {
        'Code.js': `
          function main() {
            return SpreadsheetApp.getActiveSpreadsheet().getId();
          }
        `,
      },
      { services: ['SpreadsheetApp'], activeSpreadsheetId: 'id-run-2' }
    );

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result1 = await runtime.execute(tmpDir1, 'main');
      const result2 = await runtime.execute(tmpDir2, 'main');
      assert.equal(result1.returnValue, 'id-run-1');
      assert.equal(result2.returnValue, 'id-run-2');
    } finally {
      cleanupTempProject(tmpDir1);
      cleanupTempProject(tmpDir2);
    }
  });
});

// ============================================================
// Playground
// ============================================================

describe('Runtime — Playground', () => {
  function createPlaygroundProject(playground: Record<string, string>): string {
    const tmpDir = createTempProject({
      'Lib.js': `
        function add(a, b) { return check_(a) + check_(b); }
        function answer() { return 42; }
        function check_(n) {
          if (typeof n !== 'number') throw new Error('not a number');
          return n;
        }
      `,
    });
    fs.writeFileSync(
      path.join(tmpDir, 'gas.config.js'),
      `module.exports = { files: './files', playground: './playground', services: [] };`
    );
    const playgroundDir = path.join(tmpDir, 'playground');
    fs.mkdirSync(playgroundDir);
    for (const [name, content] of Object.entries(playground)) {
      fs.writeFileSync(path.join(playgroundDir, name), content);
    }
    return tmpDir;
  }

  it('runs a playground function that calls public and private project functions', async () => {
    const tmpDir = createPlaygroundProject({
      'try.js': `
        function tryAdd() {
          Logger.log(check_(5));
          return add(2, 3);
        }
      `,
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'tryAdd');
      assert.equal(result.returnValue, 5);
      assert.deepEqual(result.logs, ['5']);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('still runs project functions when a playground is set', async () => {
    const tmpDir = createPlaygroundProject({ 'try.js': 'function tryAdd() {}' });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      const result = await runtime.execute(tmpDir, 'answer');
      assert.equal(result.returnValue, 42);
    } finally {
      cleanupTempProject(tmpDir);
    }
  });

  it('names playground files by their project path in stack traces', async () => {
    const tmpDir = createPlaygroundProject({
      'try.js': 'function tryFail() {\n  add("x", 1);\n}',
    });

    try {
      const runtime = new Runtime(stubSyncExecutor);
      await assert.rejects(runtime.execute(tmpDir, 'tryFail'), (err: Error) => {
        assert.match(err.stack ?? '', /playground\/try\.js:2/);
        return true;
      });
    } finally {
      cleanupTempProject(tmpDir);
    }
  });
});
